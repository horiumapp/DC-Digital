import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Calendar, CalendarCheck, ChevronDown, ChevronRight, Loader2, BarChart3 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { classeElipseNota } from '../../utils/corNota';
import type { FrequenciaBoletimItem, NotaBoletimItem } from '../boletim/BoletimDocumento';
import type { AvaliacaoFrequencia } from '../../utils/regraFrequenciaLdb';

export type DiarioAba = 'conteudo' | 'avaliacao' | 'frequencia';

interface ConteudoItem {
  data: string;
  tempo: string;
  disciplina: string;
  descricao: string;
  objetos: string[];
}

interface DiarioTabProps {
  aba: DiarioAba;
  notas: NotaBoletimItem[];
  frequencias: FrequenciaBoletimItem[];
  avaliacaoFrequencia: AvaliacaoFrequencia;
  frequenciaEmAlerta: boolean;
  totalAulas: number;
  presencas: number;
  faltas: number;
  faltasJustificadas: number;
}

const NOMES_MESES = [
  'JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO',
  'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO',
];

function getBimestreEstilo(bimestre: string) {
  if (bimestre.startsWith('1')) return { badge: 'bg-sky-100 text-sky-700', rowBg: 'hover:bg-sky-50/40' };
  if (bimestre.startsWith('2')) return { badge: 'bg-violet-100 text-violet-700', rowBg: 'hover:bg-violet-50/40' };
  if (bimestre.startsWith('3')) return { badge: 'bg-amber-100 text-amber-700', rowBg: 'hover:bg-amber-50/40' };
  return { badge: 'bg-emerald-100 text-emerald-700', rowBg: 'hover:bg-emerald-50/40' };
}

function textoObjeto(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim();
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const texto = obj.descricao || obj.titulo_oc || obj.nome;
    if (typeof texto === 'string') return texto.trim();
  }
  return '';
}

function tituloAba(aba: DiarioAba) {
  if (aba === 'conteudo') return 'Conteúdo';
  if (aba === 'avaliacao') return 'Avaliação';
  return 'Frequência';
}

export default function DiarioTab({
  aba,
  notas,
  frequencias,
  avaliacaoFrequencia,
  frequenciaEmAlerta,
  totalAulas,
  presencas,
  faltas,
  faltasJustificadas,
}: DiarioTabProps) {
  const [conteudos, setConteudos] = useState<ConteudoItem[]>([]);
  const [loadingConteudo, setLoadingConteudo] = useState(false);
  const [erroConteudo, setErroConteudo] = useState('');
  const [expandedDisciplinas, setExpandedDisciplinas] = useState<Set<string>>(new Set());
  const [expandedMonths, setExpandedMonths] = useState<Set<string>>(new Set());
  const [expandedConteudoMes, setExpandedConteudoMes] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (aba !== 'conteudo') return;
    let ativo = true;
    (async () => {
      setLoadingConteudo(true);
      setErroConteudo('');
      const { data, error } = await supabase.rpc('get_conteudos_turma_aluno');
      if (!ativo) return;
      if (error) {
        setErroConteudo('Não foi possível carregar os conteúdos da turma.');
        setConteudos([]);
        setLoadingConteudo(false);
        return;
      }
      const lista = (Array.isArray(data) ? data : []).map((item: {
        data?: string;
        tempo?: string;
        disciplina?: string;
        descricao?: string;
        objetos?: unknown;
      }) => {
        const objetosRaw = Array.isArray(item.objetos) ? item.objetos : [];
        return {
          data: String(item.data || ''),
          tempo: String(item.tempo || '—'),
          disciplina: String(item.disciplina || 'GERAL'),
          descricao: String(item.descricao || ''),
          objetos: objetosRaw.map(textoObjeto).filter(Boolean),
        };
      });
      setConteudos(lista);
      if (lista[0]?.data) {
        const chave = lista[0].data.slice(0, 7);
        if (chave) setExpandedConteudoMes(new Set([chave]));
      }
      setLoadingConteudo(false);
    })();
    return () => { ativo = false; };
  }, [aba]);

  const notasPorDisciplina = useMemo(() => {
    const mapa = notas.reduce((acc, nota) => {
      if (!acc[nota.disciplina]) acc[nota.disciplina] = [];
      acc[nota.disciplina].push(nota);
      return acc;
    }, {} as Record<string, NotaBoletimItem[]>);
    Object.keys(mapa).forEach(disciplina => {
      mapa[disciplina].sort((a, b) => {
        const bimA = parseInt(a.bimestre, 10) || 0;
        const bimB = parseInt(b.bimestre, 10) || 0;
        if (bimA !== bimB) return bimA - bimB;
        return String(a.tipo).localeCompare(String(b.tipo), 'pt-BR');
      });
    });
    return mapa;
  }, [notas]);

  const frequenciasPorMes = useMemo(() => {
    return frequencias.reduce((acc, freq) => {
      const chave = (freq.data || '').slice(0, 7);
      if (!chave) return acc;
      if (!acc[chave]) acc[chave] = [];
      acc[chave].push(freq);
      return acc;
    }, {} as Record<string, FrequenciaBoletimItem[]>);
  }, [frequencias]);

  const mesesOrdenados = Object.keys(frequenciasPorMes).sort((a, b) => b.localeCompare(a));

  const conteudosPorMes = useMemo(() => {
    return conteudos.reduce((acc, item) => {
      const chave = (item.data || '').slice(0, 7) || 'sem-data';
      if (!acc[chave]) acc[chave] = [];
      acc[chave].push(item);
      return acc;
    }, {} as Record<string, ConteudoItem[]>);
  }, [conteudos]);

  const mesesConteudo = Object.keys(conteudosPorMes).sort((a, b) => b.localeCompare(a));

  const toggleDisciplina = (disciplina: string) => {
    setExpandedDisciplinas(atual => {
      const proximo = new Set(atual);
      if (proximo.has(disciplina)) proximo.delete(disciplina);
      else proximo.add(disciplina);
      return proximo;
    });
  };

  const toggleMonth = (monthKey: string) => {
    setExpandedMonths(atual => {
      const proximo = new Set(atual);
      if (proximo.has(monthKey)) proximo.delete(monthKey);
      else proximo.add(monthKey);
      return proximo;
    });
  };

  const toggleConteudoMes = (monthKey: string) => {
    setExpandedConteudoMes(atual => {
      const proximo = new Set(atual);
      if (proximo.has(monthKey)) proximo.delete(monthKey);
      else proximo.add(monthKey);
      return proximo;
    });
  };

  return (
    <div className="aluno-diario">
      <div className="aluno-diario-toolbar">
        <div>
          <span className="portal-eyebrow">DIÁRIO DIGITAL</span>
          <h2>{tituloAba(aba)}</h2>
        </div>
      </div>

      {aba === 'conteudo' && (
        <div className="aluno-diario-panel">
          {loadingConteudo ? (
            <div className="aluno-diario-loading">
              <Loader2 className="w-7 h-7 animate-spin text-[var(--dd-primary)]" />
              <p>Carregando conteúdos…</p>
            </div>
          ) : erroConteudo ? (
            <p className="aluno-diario-erro">{erroConteudo}</p>
          ) : mesesConteudo.length === 0 ? (
            <div className="aluno-diario-empty">
              <BookOpen className="w-12 h-12 text-slate-200 mx-auto mb-3" />
              <p>Nenhum conteúdo ministrado registrado para a turma.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {mesesConteudo.map(mesKey => {
                const [_ano, mesIdx] = mesKey.split('-').map(Number);
                const mesNome = Number.isFinite(mesIdx) ? NOMES_MESES[mesIdx] : 'SEM DATA';
                const itens = conteudosPorMes[mesKey];
                const aberto = expandedConteudoMes.has(mesKey);
                return (
                  <div key={mesKey} className="space-y-2">
                    <button
                      type="button"
                      onClick={() => toggleConteudoMes(mesKey)}
                      className={`w-full flex items-center justify-between p-4 bg-white border rounded-2xl transition-all hover:shadow-md ${
                        aberto ? 'border-[#d9d0f5] shadow-sm ring-1 ring-[#efeaff]' : 'border-slate-100 hover:border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-4">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${aberto ? 'bg-[var(--dd-primary)] text-white' : 'bg-slate-50 text-slate-400'}`}>
                          <BookOpen className="w-5 h-5" />
                        </div>
                        <div className="text-left">
                          <h4 className="font-black text-[var(--dd-primary)] text-sm uppercase tracking-wider">{mesNome}</h4>
                          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mt-0.5">
                            {itens.length.toString().padStart(2, '0')} registros
                          </p>
                        </div>
                      </div>
                      <ChevronRight className={`w-5 h-5 transition-transform ${aberto ? 'rotate-90 text-[var(--dd-primary)]' : 'text-slate-300'}`} />
                    </button>
                    {aberto && (
                      <div className="bg-white rounded-2xl border border-slate-100 overflow-hidden shadow-sm">
                        <div className="overflow-x-auto">
                          <table className="w-full">
                            <thead className="bg-[#faf8ff]">
                              <tr>
                                <th className="px-5 py-3 text-left text-[10px] font-black text-slate-400 uppercase tracking-widest">Data</th>
                                <th className="px-5 py-3 text-left text-[10px] font-black text-slate-400 uppercase tracking-widest">Tempo</th>
                                <th className="px-5 py-3 text-left text-[10px] font-black text-slate-400 uppercase tracking-widest">Disciplina</th>
                                <th className="px-5 py-3 text-left text-[10px] font-black text-slate-400 uppercase tracking-widest">Objeto / Conteúdo</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-50">
                              {itens.map((item, i) => (
                                <tr key={`${item.data}-${item.tempo}-${item.disciplina}-${i}`} className="hover:bg-slate-50/50">
                                  <td className="px-5 py-3 text-sm font-medium text-slate-700 tabular-nums whitespace-nowrap">
                                    {item.data ? new Date(`${item.data}T00:00:00`).toLocaleDateString('pt-BR') : '—'}
                                  </td>
                                  <td className="px-5 py-3 text-sm text-slate-600">{item.tempo}</td>
                                  <td className="px-5 py-3 text-sm font-semibold text-slate-700">{item.disciplina}</td>
                                  <td className="px-5 py-3 text-sm text-slate-600">
                                    {item.objetos.length > 0 ? item.objetos.join(' · ') : (item.descricao || '—')}
                                    {item.objetos.length > 0 && item.descricao ? (
                                      <span className="block text-xs text-slate-400 mt-1">{item.descricao}</span>
                                    ) : null}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {aba === 'avaliacao' && (
        <div className="aluno-diario-panel space-y-4">
          {Object.keys(notasPorDisciplina).length > 0 ? (
            Object.entries(notasPorDisciplina).map(([disciplina, notasDisc]) => {
              const aberta = expandedDisciplinas.has(disciplina);
              return (
                <div key={disciplina} className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                  <button
                    type="button"
                    onClick={() => toggleDisciplina(disciplina)}
                    aria-expanded={aberta}
                    className={`w-full px-5 py-4 bg-gradient-to-r from-[#f7f4ff] to-white flex items-center justify-between gap-3 cursor-pointer text-left ${aberta ? 'border-b border-slate-100' : ''}`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <BookOpen className="w-5 h-5 text-[var(--dd-primary)] shrink-0" />
                      <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider">{disciplina}</h3>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                        {notasDisc.length} {notasDisc.length === 1 ? 'nota' : 'notas'}
                      </span>
                    </span>
                    <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${aberta ? 'rotate-180' : ''}`} />
                  </button>
                  {aberta && (
                    <div className="p-4">
                      <table className="w-full">
                        <thead>
                          <tr>
                            <th className="text-left text-[10px] font-black text-slate-400 uppercase tracking-widest pb-3 px-3">Avaliação</th>
                            <th className="text-left text-[10px] font-black text-slate-400 uppercase tracking-widest pb-3 px-3">Bimestre</th>
                            <th className="text-right text-[10px] font-black text-slate-400 uppercase tracking-widest pb-3 px-3">Nota</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {notasDisc.map((nota, i) => {
                            const estilo = getBimestreEstilo(nota.bimestre);
                            return (
                              <tr key={i} className={`group transition-colors ${estilo.rowBg}`}>
                                <td className="py-2.5 px-3 text-sm font-semibold text-slate-700">{nota.tipo}</td>
                                <td className="py-2.5 px-3">
                                  <span className={`text-xs font-bold px-2.5 py-0.5 rounded-md ${estilo.badge}`}>{nota.bimestre}</span>
                                </td>
                                <td className="py-2.5 px-3 text-right">
                                  <span className={`inline-flex min-w-[44px] justify-center text-white text-sm font-black px-2.5 py-0.5 rounded-full ${classeElipseNota(nota.valor, nota.valor_maximo)}`}>
                                    {nota.valor.toFixed(1)}
                                  </span>
                                  <span className="text-[10px] text-slate-400 font-medium"> / {nota.valor_maximo}</span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <div className="aluno-diario-empty">
              <BarChart3 className="w-12 h-12 text-slate-200 mx-auto mb-3" />
              <p>Nenhuma avaliação lançada ainda.</p>
            </div>
          )}
        </div>
      )}

      {aba === 'frequencia' && (
        <div className="aluno-diario-panel space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 text-center shadow-sm">
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Total</span>
              <p className="text-2xl font-black text-slate-800 mt-1">{totalAulas}</p>
            </div>
            <div className="bg-emerald-50 rounded-2xl border border-emerald-100 p-4 text-center">
              <span className="text-[10px] font-black text-emerald-500 uppercase tracking-widest">Presenças</span>
              <p className="text-2xl font-black text-emerald-600 mt-1">{presencas}</p>
            </div>
            <div className="bg-red-50 rounded-2xl border border-red-100 p-4 text-center">
              <span className="text-[10px] font-black text-red-400 uppercase tracking-widest">Faltas</span>
              <p className="text-2xl font-black text-red-500 mt-1">{faltas}</p>
            </div>
            <div className="bg-amber-50 rounded-2xl border border-amber-100 p-4 text-center">
              <span className="text-[10px] font-black text-amber-500 uppercase tracking-widest">Justificadas</span>
              <p className="text-2xl font-black text-amber-600 mt-1">{faltasJustificadas}</p>
            </div>
            <div className={`rounded-2xl border p-4 text-center ${!avaliacaoFrequencia.calculada ? 'bg-slate-50 border-slate-200' : frequenciaEmAlerta ? 'bg-orange-50 border-orange-100' : 'bg-[#efeaff] border-[#e4defa]'}`}>
              <span className={`text-[10px] font-black uppercase tracking-widest ${!avaliacaoFrequencia.calculada ? 'text-slate-400' : frequenciaEmAlerta ? 'text-orange-500' : 'text-[var(--dd-primary)]'}`}>Frequência</span>
              <p className={`text-2xl font-black mt-1 ${!avaliacaoFrequencia.calculada ? 'text-slate-500 text-sm' : frequenciaEmAlerta ? 'text-orange-600' : 'text-[var(--dd-primary)]'}`}>{avaliacaoFrequencia.frequenciaExibicao}</p>
              {avaliacaoFrequencia.alerta && <p className="mt-2 text-[10px] font-bold leading-snug text-orange-700">{avaliacaoFrequencia.alerta}</p>}
              {avaliacaoFrequencia.calculada && <p className="mt-2 text-[10px] font-bold text-slate-400">Ausência {avaliacaoFrequencia.ausenciaExibicao}</p>}
            </div>
          </div>

          {mesesOrdenados.length > 0 ? (
            <div className="space-y-3">
              {mesesOrdenados.map(mesKey => {
                const [_ano, mesIdx] = mesKey.split('-').map(Number);
                const mesNome = NOMES_MESES[mesIdx];
                const freqsDoMes = frequenciasPorMes[mesKey];
                const isExpanded = expandedMonths.has(mesKey);
                const presencasMes = freqsDoMes.filter(f => f.status === 'P').length;
                const faltasMes = freqsDoMes.filter(f => f.status === 'F').length;
                const justificadasMes = freqsDoMes.filter(f => f.status === 'FJ').length;
                return (
                  <div key={mesKey} className="space-y-2">
                    <button
                      type="button"
                      onClick={() => toggleMonth(mesKey)}
                      className={`w-full flex items-center justify-between p-4 bg-white border rounded-2xl transition-all hover:shadow-md ${
                        isExpanded ? 'border-[#d9d0f5] shadow-sm ring-1 ring-[#efeaff]' : 'border-slate-100 hover:border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-4">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isExpanded ? 'bg-[var(--dd-primary)] text-white' : 'bg-slate-50 text-slate-400'}`}>
                          <Calendar className="w-5 h-5" />
                        </div>
                        <div className="text-left">
                          <h4 className="font-black text-[var(--dd-primary)] text-sm uppercase tracking-wider">{mesNome}</h4>
                          <p className="text-[10px] font-bold uppercase tracking-widest mt-0.5 flex items-center gap-1.5 flex-wrap">
                            <span className="text-[var(--dd-primary)]">{freqsDoMes.length.toString().padStart(2, '0')} Aulas</span>
                            <span className="text-slate-300">•</span>
                            <span className="text-emerald-500">{presencasMes.toString().padStart(2, '0')} Presenças</span>
                            <span className="text-slate-300">•</span>
                            <span className="text-red-400">{faltasMes.toString().padStart(2, '0')} Faltas</span>
                            {justificadasMes > 0 && (
                              <>
                                <span className="text-slate-300">•</span>
                                <span className="text-amber-500">{justificadasMes.toString().padStart(2, '0')} Justificadas</span>
                              </>
                            )}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className={`w-5 h-5 transition-transform ${isExpanded ? 'rotate-90 text-[var(--dd-primary)]' : 'text-slate-300'}`} />
                    </button>
                    {isExpanded && (
                      <div className="bg-white rounded-2xl border border-slate-100 overflow-hidden shadow-sm">
                        <div className="overflow-x-auto">
                          <table className="w-full">
                            <thead className="bg-[#faf8ff]">
                              <tr>
                                <th className="px-5 py-3 text-left text-[10px] font-black text-slate-400 uppercase tracking-widest">Data</th>
                                <th className="px-5 py-3 text-left text-[10px] font-black text-slate-400 uppercase tracking-widest">Disciplina</th>
                                <th className="px-5 py-3 text-center text-[10px] font-black text-slate-400 uppercase tracking-widest">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-50">
                              {freqsDoMes.map((freq, i) => (
                                <tr key={i} className="hover:bg-slate-50/50">
                                  <td className="px-5 py-3 text-sm font-medium text-slate-700 tabular-nums">
                                    {freq.data ? new Date(`${freq.data}T00:00:00`).toLocaleDateString('pt-BR') : '—'}
                                  </td>
                                  <td className="px-5 py-3 text-sm font-medium text-slate-600">{freq.disciplina || '—'}</td>
                                  <td className="px-5 py-3 text-center">
                                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest border ${
                                      freq.status === 'P'
                                        ? 'bg-emerald-50 text-emerald-600 border-emerald-200'
                                        : freq.status === 'F'
                                          ? 'bg-red-50 text-red-500 border-red-200'
                                          : freq.status === 'FJ'
                                            ? 'bg-amber-50 text-amber-600 border-amber-200'
                                            : 'bg-slate-50 text-slate-400 border-slate-200'
                                    }`}>
                                      {freq.status || '-'}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="aluno-diario-empty">
              <CalendarCheck className="w-12 h-12 text-slate-200 mx-auto mb-3" />
              <p>Nenhum registro de frequência encontrado.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
