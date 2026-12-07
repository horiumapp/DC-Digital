import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Calendar, CalendarCheck, ChevronDown, ChevronRight, BarChart3 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { classeElipseNota } from '../../utils/corNota';
import type { FrequenciaBoletimItem, NotaBoletimItem } from '../boletim/BoletimDocumento';
import type { AvaliacaoFrequencia } from '../../utils/regraFrequenciaLdb';
import { EmptyPanel, Skeleton, StatusBadge, type Tone } from '../ui/UIPrimitives';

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

function getBimestreTone(bimestre: string): Tone {
  if (bimestre.startsWith('1')) return 'info';
  if (bimestre.startsWith('2')) return 'primary';
  if (bimestre.startsWith('3')) return 'warning';
  return 'success';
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
    <div className="aluno-diario space-y-5">
      <div className="aluno-diario-toolbar">
        <div>
          <span className="block text-xs font-medium text-[var(--dd-ink-subtle)]">Diário digital</span>
          <h2>{tituloAba(aba)}</h2>
        </div>
      </div>

      {aba === 'conteudo' && (
        <div className="aluno-diario-panel">
          {loadingConteudo ? (
            <div className="space-y-3 py-4">
              <Skeleton className="h-14 w-full rounded-2xl" />
              <Skeleton className="h-14 w-full rounded-2xl" />
            </div>
          ) : erroConteudo ? (
            <p className="text-sm font-medium text-[var(--dd-danger)]">{erroConteudo}</p>
          ) : mesesConteudo.length === 0 ? (
            <EmptyPanel
              icon={<BookOpen className="h-5 w-5" />}
              title="Nenhum conteúdo registrado"
              description="Nenhum conteúdo ministrado registrado para a turma até o momento."
            />
          ) : (
            <div className="space-y-3">
              {mesesConteudo.map(mesKey => {
                const [_ano, mesIdx] = mesKey.split('-').map(Number);
                const mesNome = Number.isFinite(mesIdx) && mesIdx >= 1 && mesIdx <= 12
                  ? NOMES_MESES[mesIdx - 1]
                  : 'SEM DATA';
                const itens = conteudosPorMes[mesKey];
                const aberto = expandedConteudoMes.has(mesKey);
                return (
                  <div key={mesKey} className="space-y-2">
                    <button
                      type="button"
                      onClick={() => toggleConteudoMes(mesKey)}
                      className={`dd-card flex w-full items-center justify-between p-4 transition-colors ${
                        aberto ? 'border-[var(--dd-primary)] bg-[var(--dd-surface-elevated)]' : 'hover:border-[var(--dd-border-strong)]'
                      }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                          aberto ? 'bg-[var(--dd-primary-solid)] text-[var(--dd-primary-fg)]' : 'bg-[var(--dd-surface-alt)] text-[var(--dd-ink-muted)]'
                        }`}>
                          <BookOpen className="h-5 w-5" />
                        </div>
                        <div className="text-left">
                          <h4 className="text-sm font-semibold text-[var(--dd-ink)]">{mesNome}</h4>
                          <p className="mt-0.5 text-xs dd-tabular text-[var(--dd-ink-muted)]">
                            {itens.length.toString().padStart(2, '0')} registros
                          </p>
                        </div>
                      </div>
                      <ChevronRight className={`h-5 w-5 transition-transform ${aberto ? 'rotate-90 text-[var(--dd-primary)]' : 'text-[var(--dd-ink-subtle)]'}`} />
                    </button>
                    {aberto && (
                      <div className="dd-table-wrap">
                        <div className="overflow-x-auto">
                          <table className="dd-table w-full text-left">
                            <thead>
                              <tr>
                                <th>Data</th>
                                <th>Tempo</th>
                                <th>Disciplina</th>
                                <th>Objeto / Conteúdo</th>
                              </tr>
                            </thead>
                            <tbody>
                              {itens.map((item, i) => (
                                <tr key={`${item.data}-${item.tempo}-${item.disciplina}-${i}`}>
                                  <td className="whitespace-nowrap font-medium dd-tabular text-[var(--dd-ink)]">
                                    {item.data ? new Date(`${item.data}T00:00:00`).toLocaleDateString('pt-BR') : '—'}
                                  </td>
                                  <td className="text-[var(--dd-ink-muted)]">{item.tempo}</td>
                                  <td className="font-semibold text-[var(--dd-ink)]">{item.disciplina}</td>
                                  <td className="text-[var(--dd-ink-muted)]">
                                    {item.objetos.length > 0 ? item.objetos.join(' · ') : (item.descricao || '—')}
                                    {item.objetos.length > 0 && item.descricao ? (
                                      <span className="mt-1 block text-xs text-[var(--dd-ink-subtle)]">{item.descricao}</span>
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
        <div className="aluno-diario-panel space-y-3">
          {Object.keys(notasPorDisciplina).length > 0 ? (
            Object.entries(notasPorDisciplina).map(([disciplina, notasDisc]) => {
              const aberta = expandedDisciplinas.has(disciplina);
              return (
                <div key={disciplina} className="dd-card overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleDisciplina(disciplina)}
                    aria-expanded={aberta}
                    className={`flex w-full cursor-pointer items-center justify-between gap-3 bg-[var(--dd-surface-alt)] px-5 py-4 text-left ${aberta ? 'border-b border-[var(--dd-border)]' : ''}`}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <BookOpen className="h-4 w-4 shrink-0 text-[var(--dd-primary)]" />
                      <h3 className="truncate text-sm font-semibold text-[var(--dd-ink)]">{disciplina}</h3>
                      <StatusBadge tone="neutral">
                        <span className="dd-tabular">{notasDisc.length} {notasDisc.length === 1 ? 'nota' : 'notas'}</span>
                      </StatusBadge>
                    </span>
                    <ChevronDown className={`h-4 w-4 shrink-0 text-[var(--dd-ink-subtle)] transition-transform ${aberta ? 'rotate-180' : ''}`} />
                  </button>
                  {aberta && (
                    <div className="overflow-x-auto p-3 sm:p-4">
                      <table className="dd-table w-full text-left">
                        <thead>
                          <tr>
                            <th>Avaliação</th>
                            <th>Bimestre</th>
                            <th className="text-right">Nota</th>
                          </tr>
                        </thead>
                        <tbody>
                          {notasDisc.map((nota, i) => (
                            <tr key={i}>
                              <td className="font-medium text-[var(--dd-ink)]">{nota.tipo}</td>
                              <td>
                                <StatusBadge tone={getBimestreTone(nota.bimestre)}>{nota.bimestre}</StatusBadge>
                              </td>
                              <td className="text-right">
                                <span className={`inline-flex min-w-[44px] justify-center rounded-full px-2.5 py-0.5 text-xs font-bold text-white dd-tabular ${classeElipseNota(nota.valor, nota.valor_maximo)}`}>
                                  {nota.valor.toFixed(1)}
                                </span>
                                <span className="ml-1 text-xs dd-tabular text-[var(--dd-ink-subtle)]"> / {nota.valor_maximo}</span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <EmptyPanel
              icon={<BarChart3 className="h-5 w-5" />}
              title="Nenhuma avaliação lançada"
              description="As notas lançadas pelos professores aparecerão aqui."
            />
          )}
        </div>
      )}

      {aba === 'frequencia' && (
        <div className="aluno-diario-panel space-y-5">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <div className="dd-card p-4 text-center">
              <span className="text-xs font-medium text-[var(--dd-ink-subtle)]">Total</span>
              <p className="mt-1 text-2xl font-bold dd-tabular text-[var(--dd-ink)]">{totalAulas}</p>
            </div>
            <div className="rounded-2xl border border-[var(--dd-success)]/30 bg-[var(--dd-success-soft)] p-4 text-center">
              <span className="text-xs font-medium text-[var(--dd-success)]">Presenças</span>
              <p className="mt-1 text-2xl font-bold dd-tabular text-[var(--dd-success)]">{presencas}</p>
            </div>
            <div className="rounded-2xl border border-[var(--dd-danger)]/30 bg-[var(--dd-danger-soft)] p-4 text-center">
              <span className="text-xs font-medium text-[var(--dd-danger)]">Faltas</span>
              <p className="mt-1 text-2xl font-bold dd-tabular text-[var(--dd-danger)]">{faltas}</p>
            </div>
            <div className="rounded-2xl border border-[var(--dd-warning)]/30 bg-[var(--dd-warning-soft)] p-4 text-center">
              <span className="text-xs font-medium text-[var(--dd-warning)]">Justificadas</span>
              <p className="mt-1 text-2xl font-bold dd-tabular text-[var(--dd-warning)]">{faltasJustificadas}</p>
            </div>
            <div className={`col-span-2 rounded-2xl border p-4 text-center md:col-span-1 ${
              !avaliacaoFrequencia.calculada
                ? 'border-[var(--dd-border)] bg-[var(--dd-surface-alt)]'
                : frequenciaEmAlerta
                  ? 'border-[var(--dd-warning)]/30 bg-[var(--dd-warning-soft)]'
                  : 'border-[var(--dd-primary)]/30 bg-[var(--dd-primary-soft)]'
            }`}>
              <span className={`text-xs font-medium ${
                !avaliacaoFrequencia.calculada
                  ? 'text-[var(--dd-ink-subtle)]'
                  : frequenciaEmAlerta
                    ? 'text-[var(--dd-warning)]'
                    : 'text-[var(--dd-primary)]'
              }`}>
                Frequência
              </span>
              <p className={`mt-1 font-bold dd-tabular ${
                !avaliacaoFrequencia.calculada
                  ? 'text-sm text-[var(--dd-ink-muted)]'
                  : frequenciaEmAlerta
                    ? 'text-2xl text-[var(--dd-warning)]'
                    : 'text-2xl text-[var(--dd-primary)]'
              }`}>
                {avaliacaoFrequencia.frequenciaExibicao}
              </p>
              {avaliacaoFrequencia.alerta && (
                <p className="mt-1.5 text-[11px] font-medium leading-snug text-[var(--dd-warning)]">{avaliacaoFrequencia.alerta}</p>
              )}
              {avaliacaoFrequencia.calculada && (
                <p className="mt-1.5 text-[11px] font-medium dd-tabular text-[var(--dd-ink-subtle)]">
                  Ausência {avaliacaoFrequencia.ausenciaExibicao}
                </p>
              )}
            </div>
          </div>

          {mesesOrdenados.length > 0 ? (
            <div className="space-y-3">
              {mesesOrdenados.map(mesKey => {
                const [_ano, mesIdx] = mesKey.split('-').map(Number);
                const mesNome = Number.isFinite(mesIdx) && mesIdx >= 1 && mesIdx <= 12
                  ? NOMES_MESES[mesIdx - 1]
                  : 'SEM DATA';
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
                      className={`dd-card flex w-full items-center justify-between p-4 transition-colors ${
                        isExpanded ? 'border-[var(--dd-primary)] bg-[var(--dd-surface-elevated)]' : 'hover:border-[var(--dd-border-strong)]'
                      }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                          isExpanded ? 'bg-[var(--dd-primary-solid)] text-[var(--dd-primary-fg)]' : 'bg-[var(--dd-surface-alt)] text-[var(--dd-ink-muted)]'
                        }`}>
                          <Calendar className="h-5 w-5" />
                        </div>
                        <div className="text-left">
                          <h4 className="text-sm font-semibold text-[var(--dd-ink)]">{mesNome}</h4>
                          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs dd-tabular">
                            <span className="font-medium text-[var(--dd-primary)]">{freqsDoMes.length.toString().padStart(2, '0')} aulas</span>
                            <span className="text-[var(--dd-ink-subtle)]">·</span>
                            <span className="font-medium text-[var(--dd-success)]">{presencasMes.toString().padStart(2, '0')} presenças</span>
                            <span className="text-[var(--dd-ink-subtle)]">·</span>
                            <span className="font-medium text-[var(--dd-danger)]">{faltasMes.toString().padStart(2, '0')} faltas</span>
                            {justificadasMes > 0 && (
                              <>
                                <span className="text-[var(--dd-ink-subtle)]">·</span>
                                <span className="font-medium text-[var(--dd-warning)]">{justificadasMes.toString().padStart(2, '0')} justificadas</span>
                              </>
                            )}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className={`h-5 w-5 shrink-0 transition-transform ${isExpanded ? 'rotate-90 text-[var(--dd-primary)]' : 'text-[var(--dd-ink-subtle)]'}`} />
                    </button>
                    {isExpanded && (
                      <div className="dd-table-wrap">
                        <div className="overflow-x-auto">
                          <table className="dd-table w-full text-left">
                            <thead>
                              <tr>
                                <th>Data</th>
                                <th>Disciplina</th>
                                <th className="text-center">Status</th>
                              </tr>
                            </thead>
                            <tbody>
                              {freqsDoMes.map((freq, i) => (
                                <tr key={i}>
                                  <td className="font-medium dd-tabular text-[var(--dd-ink)]">
                                    {freq.data ? new Date(`${freq.data}T00:00:00`).toLocaleDateString('pt-BR') : '—'}
                                  </td>
                                  <td className="text-[var(--dd-ink-muted)]">{freq.disciplina || '—'}</td>
                                  <td className="text-center">
                                    <StatusBadge
                                      tone={
                                        freq.status === 'P'
                                          ? 'success'
                                          : freq.status === 'F'
                                            ? 'danger'
                                            : freq.status === 'FJ'
                                              ? 'warning'
                                              : 'neutral'
                                      }
                                    >
                                      {freq.status || '—'}
                                    </StatusBadge>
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
            <EmptyPanel
              icon={<CalendarCheck className="h-5 w-5" />}
              title="Nenhum registro de frequência"
              description="Os registros de chamada aparecerão aqui conforme as aulas forem lançadas."
            />
          )}
        </div>
      )}
    </div>
  );
}
