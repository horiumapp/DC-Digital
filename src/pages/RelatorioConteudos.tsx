 
/* eslint-disable react-hooks/exhaustive-deps */
/* eslint-disable @typescript-eslint/no-unused-vars */
import React, { useState, useEffect } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { formatarDataParaISO, getBimestrePorData, getDayOfWeek } from '../utils/dateUtils';
import { APP_CONFIG } from '../config/appConfig';
import {
  chaveTurmaRelatorio,
  labelBimestreAtual,
  mesAtualRelatorio,
  escolherTurmaRelatorio,
  escolaTrabalhoRelatorio,
  extrairEscolasRelatorio,
  filtrarTurmasRelatorioEscolaAtiva,
  filtrarTurmasRelatorioPorEscola,
  nomeProfessorRelatorio,
  nomeSecretarioRelatorio,
  nomeDiretorRelatorio,
} from '../utils/relatorioFiltro';
import FiltroEscolaRelatorio from '../components/common/FiltroEscolaRelatorio';
import { useTurma } from '../contexts/TurmaContext';
import * as OfflineTurmaService from '../services/turmaServiceOffline';
import * as OfflineStorage from '../services/offlineStorage';
import { readAllRows } from '../services/pagination';

import { useToast } from '../components/common/Toast';
import type { TurmaRelatorioInfo } from '../services/turmaService';
import { getEscolaLogo, LOGO_PADRAO_SEMED } from '../utils/escolaUtils';
import { imprimirRelatorio, PRINT_RELATORIO_MEDIA_CSS } from '../utils/printRelatorio';
import { StatusBadge, TableSkeleton } from '../components/ui/UIPrimitives';

interface ConteudoLinha {
  data: string;
  tempo: string;
  descricao: string;
}

export default function RelatorioConteudos() {
  const { user } = useAuth();
  const { turmaAtiva } = useTurma();
  const { showError, showWarning } = useToast();
  const [turmas, setTurmas] = useState<TurmaRelatorioInfo[]>([]);
  const [escolaFiltro, setEscolaFiltro] = useState('');
  const [selectedTurmaId, setSelectedTurmaId] = useState('');
  const [buscaTurma, setBuscaTurma] = useState('');
  const [loading, setLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(false);
  const [conteudosRelatorio, setConteudosRelatorio] = useState<ConteudoLinha[]>([]);

  const [opcaoFiltro, setOpcaoFiltro] = useState('Período');
  const [periodoSelecionado, setPeriodoSelecionado] = useState(labelBimestreAtual);

  useEffect(() => {
    if (opcaoFiltro === 'Período') {
      setPeriodoSelecionado(labelBimestreAtual());
    } else {
      setPeriodoSelecionado(mesAtualRelatorio());
    }
  }, [opcaoFiltro]);

  const fetchTurmasProfessor = async () => {
    setLoading(true);
    try {
      if (!user) return;
      const finalTurmas = await OfflineTurmaService.fetchTurmasRelatorio(user);
      const escolaId = escolaTrabalhoRelatorio(user, turmaAtiva);
      const turmasVisiveis = filtrarTurmasRelatorioEscolaAtiva(
        finalTurmas,
        escolaId,
        user.escolaAtivaTurno,
      );
      setTurmas(turmasVisiveis);
      if (turmasVisiveis.length > 0) {
        setSelectedTurmaId(escolherTurmaRelatorio(turmasVisiveis, turmaAtiva, escolaId));
      } else {
        setSelectedTurmaId('');
      }
    } catch (err) {
      console.error('Erro ao buscar turmas para o relatório:', err);
      showError('Não foi possível carregar as turmas.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.email) {
      fetchTurmasProfessor();
    }
  }, [user, user?.escolaAtivaId, user?.escolaAtivaTurno, turmaAtiva?.id, turmaAtiva?.escola_id]);

  const handleExibir = async () => {
    if (!selectedTurmaId) {
      showWarning('Por favor, selecione uma turma.');
      return;
    }

    setDataLoading(true);
    try {
      const [turmaId, rawComp] = selectedTurmaId.split('|');
      const turmaObj = turmas.find(t => `${t.id}|${t.componente}` === selectedTurmaId) || turmas.find(t => t.id === turmaId);
      const componente = (rawComp || turmaObj?.componente || '').trim();
      const tid = turmaId.split('||')[0];

      let dateStart = '';
      let dateEnd = '';

      const hojeISO = new Date().toISOString().split('T')[0];

      if (opcaoFiltro === 'Período') {
        const period = APP_CONFIG.PERIODOS.find(p => p.label === periodoSelecionado);
        if (period) {
          dateStart = period.dataInicio;
          // Se o fim do bimestre for depois de hoje, limitamos a hoje para o relatório ser atual
          dateEnd = period.dataFim > hojeISO ? hojeISO : period.dataFim;
        }
      } else {
        const mesesMap: Record<string, number> = {
          'JANEIRO': 1, 'FEVEREIRO': 2, 'MARÇO': 3, 'ABRIL': 4, 'MAIO': 5, 'JUNHO': 6,
          'JULHO': 7, 'AGOSTO': 8, 'SETEMBRO': 9, 'OUTUBRO': 10, 'NOVEMBRO': 11, 'DEZEMBRO': 12
        };
        const mes = mesesMap[periodoSelecionado];
        if (mes) {
          dateStart = `${APP_CONFIG.YEAR}-${mes.toString().padStart(2, '0')}-01`;
          const lastDay = new Date(APP_CONFIG.YEAR, mes, 0).getDate();
          const mesEndISO = `${APP_CONFIG.YEAR}-${mes.toString().padStart(2, '0')}-${lastDay}`;
          dateEnd = mesEndISO > hojeISO ? hojeISO : mesEndISO;
        }
      }

      // Busca Primária por UUID (com suporte online / fallback local offline)
      let rawContents: Array<{ id?: string | number; turma_id?: string; data: string; tempo: string; disciplina?: string; descricao?: string; objetos?: string[] }> = [];
      if (navigator.onLine) {
        try {
          let contQuery = supabase
            .from('conteudos')
            .select('id, turma_id, data, tempo, disciplina, descricao, objetos')
            .eq('turma_id', tid)
            .gte('data', dateStart)
            .lte('data', dateEnd);

          if (componente && componente.toUpperCase() !== 'TODAS' && componente.toUpperCase() !== 'GERAL') {
            contQuery = contQuery.eq('disciplina', componente);
          }

          const { data } = await readAllRows<typeof rawContents[0]>(contQuery.order('id'));
          rawContents = (data || []) as typeof rawContents;
        } catch (netErr) {
          console.warn('[RelatorioConteudos] Falha ao consultar Supabase, usando dados locais:', netErr);
          rawContents = await OfflineStorage.getAllConteudosLocal(tid, componente);
        }
      } else {
        rawContents = await OfflineStorage.getAllConteudosLocal(tid, componente);
      }

      // Filtragem Inteligente em Memória (JS) usando normalização de datas
      const filtered = (rawContents || []).filter(c => {
        const cDateISO = formatarDataParaISO(c.data);
        if (!cDateISO || cDateISO === 'Invalid Date') return false;

        const matchDate = cDateISO >= dateStart && cDateISO <= dateEnd;
        const matchComp = !componente || String(c.disciplina || '').trim().toUpperCase() === componente.toUpperCase();
        return matchDate && matchComp;
      });

      let contentsRes = filtered;

      // Fallback: Se não achou nada pelo ID e estiver online, tentamos buscar pelo NOME da disciplina
      if (contentsRes.length === 0 && componente && navigator.onLine) {
        try {
          const { data: fallbackData } = await readAllRows<typeof rawContents[0]>(supabase
            .from('conteudos')
            .select('id, turma_id, data, tempo, disciplina, descricao, objetos')
            .eq('disciplina', componente)
            .gte('data', dateStart)
            .lte('data', dateEnd)
            .order('id'));

          const fallbackFiltered = (fallbackData || []).filter(c => {
            const cDateISO = formatarDataParaISO(c.data);
            return cDateISO >= dateStart && cDateISO <= dateEnd;
          });

          if (fallbackFiltered.length > 0) {
            contentsRes = fallbackFiltered;
          }
        } catch (e) {
          console.warn('[RelatorioConteudos] Falha no fallback online:', e);
        }
      }

      if (contentsRes.length === 0) {
        showWarning('Nenhum conteúdo encontrado para os critérios selecionados no diário.');
        setDataLoading(false);
        return;
      }

      // Ordenar por data cronológica antes de formatar para exibição
      const sorted = [...contentsRes].sort((a, b) => {
        const dateA = formatarDataParaISO(a.data);
        const dateB = formatarDataParaISO(b.data);
        return dateA.localeCompare(dateB);
      });

      const formatted = sorted.map(c => {
        let dataExibicao = '---';

        if (c.data && c.data !== 'Invalid Date') {
          // Detectar e converter ISO (YYYY-MM-DD) para BR (DD/MM/YYYY)
          if (/^\d{4}-\d{2}-\d{2}/.test(c.data)) {
            const parts = c.data.split('T')[0].split('-');
            dataExibicao = `${parts[2]}/${parts[1]}/${parts[0]}`;
          } else if (c.data.includes('/')) {
            // Se já tem barras, apenas limpa extras (Ex: 09/02/2026 00:00 -> 09/02/2026)
            dataExibicao = c.data.substring(0, 10);
          }
        }

        return {
          data: dataExibicao,
          tempo: c.tempo,
          descricao: c.descricao || (c.objetos ? c.objetos.join(', ') : '')
        };
      });

      setConteudosRelatorio(formatted);

      // Definir o nome do arquivo PDF (via título do documento)
      const oldTitle = document.title;
      const turmaNome = selectedTurmaObj?.nome?.replace(/\s+/g, '_') || 'Turma';
      const disciplinaNome = (componente || 'Disciplina').replace(/\s+/g, '_');
      const periodoLimpo = periodoSelecionado.replace(/\s+/g, '');
       
      document.title = `CM_${periodoLimpo}_${turmaNome}_${disciplinaNome}`;

      // Pequeno timeout para garantir que o componente de impressão renderizou
      setTimeout(() => {
        imprimirRelatorio();
        document.title = oldTitle; // Restaurar título original
        setDataLoading(false);
      }, 500);

    } catch (err) {
      console.error(err);
      showError('Erro ao gerar relatório.');
      setDataLoading(false);
    }
  };

  const selectedTurmaObj = turmas.find(t => `${t.id}|${t.componente}` === selectedTurmaId) || turmas.find(t => t.id === selectedTurmaId);
  const logoEscola = getEscolaLogo({
    nome: selectedTurmaObj?.escolaNome,
    logo_url: selectedTurmaObj?.escolaLogoUrl,
  });

  const escolasDisponiveis = React.useMemo(() => extrairEscolasRelatorio(turmas), [turmas]);
  const mostrarFiltroEscola = user?.role === 'ADMIN' || escolasDisponiveis.length > 1;
  const turmasDaEscola = React.useMemo(
    () => filtrarTurmasRelatorioPorEscola(turmas, escolaFiltro),
    [turmas, escolaFiltro],
  );

  const handleMudarEscola = (novaEscolaId: string) => {
    setEscolaFiltro(novaEscolaId);
    setConteudosRelatorio([]);
    const candidatas = filtrarTurmasRelatorioPorEscola(turmas, novaEscolaId);
    setSelectedTurmaId(candidatas[0] ? chaveTurmaRelatorio(candidatas[0].id, candidatas[0].componente) : '');
  };

  const filteredTurmas = turmasDaEscola.filter(t =>
    t.nome.toLowerCase().includes(buscaTurma.toLowerCase()) ||
    t.componente.toLowerCase().includes(buscaTurma.toLowerCase()) ||
    (t.escolaNome || '').toLowerCase().includes(buscaTurma.toLowerCase())
  );

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 p-4 sm:p-6">
      <div className="dd-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--dd-border)] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--dd-ink)]">Turmas e componentes</h2>
            <p className="text-xs text-[var(--dd-ink-muted)]">Selecione a turma e o período para emitir o relatório de conteúdo ministrado.</p>
          </div>
          <StatusBadge tone="success">Ano: {APP_CONFIG.YEAR}</StatusBadge>
        </div>

        <div className="space-y-5 p-5">
          <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-12">
            {mostrarFiltroEscola && (
              <FiltroEscolaRelatorio
                escolas={escolasDisponiveis}
                value={escolaFiltro}
                onChange={handleMudarEscola}
                incluirTodasAtivas={user?.role === 'ADMIN'}
                disabled={loading}
                className="md:col-span-5"
                id="filtro-escola-conteudos"
              />
            )}
            <div className={`relative ${mostrarFiltroEscola ? 'md:col-span-7' : 'md:col-span-12'}`}>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
              <input
                type="text"
                placeholder="Pesquisar turma ou componente..."
                value={buscaTurma}
                onChange={(e) => setBuscaTurma(e.target.value)}
                className="dd-input h-10 pl-9 text-sm"
              />
            </div>
          </div>

          {loading ? (
            <TableSkeleton rows={4} cols={4} />
          ) : (
            <div className="dd-table-wrap">
              <div className="overflow-x-auto">
                <table className="dd-table w-full text-left text-sm">
                  <thead>
                    <tr>
                      {!escolaFiltro && mostrarFiltroEscola && <th>Escola</th>}
                      <th>Ensino / Projeto</th>
                      <th>Fase / Turma</th>
                      <th>Componente</th>
                      <th className="text-center">Selecione</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTurmas.length === 0 ? (
                      <tr>
                        <td colSpan={!escolaFiltro && mostrarFiltroEscola ? 5 : 4} className="px-4 py-8 text-center text-sm text-[var(--dd-ink-muted)]">
                          Nenhuma turma encontrada.
                        </td>
                      </tr>
                    ) : (
                      filteredTurmas.map((t) => {
                        const rowKey = `${t.id}|${t.componente}`;
                        const isSelected = selectedTurmaId === rowKey || (Boolean(selectedTurmaId) && selectedTurmaId === t.id);
                        return (
                          <tr
                            key={`${t.id}-${t.componente}`}
                            className={`cursor-pointer ${isSelected ? 'bg-[var(--dd-primary-soft)]' : ''}`}
                            onClick={() => setSelectedTurmaId(rowKey)}
                          >
                            {!escolaFiltro && mostrarFiltroEscola && (
                              <td className="text-xs font-medium text-[var(--dd-ink-secondary)]">{t.escolaNome || '—'}</td>
                            )}
                            <td className="text-[var(--dd-ink-muted)]">{t.ensino}</td>
                            <td className="font-semibold text-[var(--dd-ink)]">{t.fase} {t.numero}</td>
                            <td className="text-xs font-semibold uppercase text-[var(--dd-primary)]">{t.componente}</td>
                            <td className="text-center">
                              <div className="flex justify-center">
                                <input
                                  type="radio"
                                  name="turma-select"
                                  checked={isSelected}
                                  onChange={() => setSelectedTurmaId(rowKey)}
                                  className="h-4 w-4 border-[var(--dd-border-strong)] text-[var(--dd-primary)] focus:ring-[var(--dd-primary)]"
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {!loading && filteredTurmas.length > 0 && (
            <p className="text-xs font-medium dd-tabular text-[var(--dd-ink-muted)]">
              Exibindo {filteredTurmas.length} {filteredTurmas.length === 1 ? 'registro' : 'registros'}
            </p>
          )}

          <div className="flex flex-wrap items-end gap-4 border-t border-[var(--dd-border)] pt-4">
            <div className="w-full space-y-1.5 sm:w-60">
              <label className="block text-xs font-medium text-[var(--dd-ink-muted)]">Selecione opção</label>
              <div className="relative">
                <select
                  value={opcaoFiltro}
                  onChange={(e) => setOpcaoFiltro(e.target.value)}
                  className="dd-select appearance-none h-10 pr-9 text-sm font-medium"
                >
                  <option value="Período">Período</option>
                  <option value="Mensal">Mensal</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" aria-hidden="true" />
              </div>
            </div>

            <div className="w-full space-y-1.5 sm:w-72">
              <label className="block text-xs font-medium text-[var(--dd-ink-muted)]">Selecione o período</label>
              <div className="relative">
                <select
                  value={periodoSelecionado}
                  onChange={(e) => setPeriodoSelecionado(e.target.value)}
                  className="dd-select appearance-none h-10 pr-9 text-sm font-medium"
                >
                  {opcaoFiltro === 'Período' ? (
                    APP_CONFIG.PERIODOS.filter(p => !p.id.includes('SEMESTRE') && p.id !== 'ÚNICO').map(p => (
                      <option key={p.id} value={p.label}>{p.label}</option>
                    ))
                  ) : (
                    <>
                      <option value="JANEIRO">JANEIRO</option>
                      <option value="FEVEREIRO">FEVEREIRO</option>
                      <option value="MARÇO">MARÇO</option>
                      <option value="ABRIL">ABRIL</option>
                      <option value="MAIO">MAIO</option>
                      <option value="JUNHO">JUNHO</option>
                      <option value="JULHO">JULHO</option>
                      <option value="AGOSTO">AGOSTO</option>
                      <option value="SETEMBRO">SETEMBRO</option>
                      <option value="OUTUBRO">OUTUBRO</option>
                      <option value="NOVEMBRO">NOVEMBRO</option>
                      <option value="DEZEMBRO">DEZEMBRO</option>
                    </>
                  )}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" aria-hidden="true" />
              </div>
            </div>

            <button
              type="button"
              onClick={handleExibir}
              disabled={dataLoading}
              className="dd-btn-primary h-10 px-6 text-sm"
            >
              {dataLoading ? 'Gerando...' : 'Exibir relatório'}
            </button>
          </div>
        </div>
      </div>

      {/* ÁREA DE IMPRESSÃO (Oculta na tela, visível no PDF) */}
      <div id="printable-relatorio" aria-hidden="true" style={{ display: 'none' }}>
        <style>{`
          ${PRINT_RELATORIO_MEDIA_CSS}
          #printable-relatorio table { width: 100%; border-collapse: collapse; table-layout: fixed; }
          #printable-relatorio th, #printable-relatorio td { border: 1px solid black; padding: 4px; text-align: left; font-size: 8px; font-family: Arial, sans-serif; }
          #printable-relatorio .header-grid { width: 100%; border: 1px solid black; border-collapse: collapse; }
          #printable-relatorio .header-grid td { border: 1px solid black; padding: 2px 6px; }
          #printable-relatorio .label { font-size: 6px; text-transform: uppercase; font-weight: normal; margin-bottom: 1px; color: #333; }
          #printable-relatorio .value { font-size: 9px; font-weight: bold; text-transform: uppercase; }
          #printable-relatorio .title-bar { border: 1px solid black; border-top: none; padding: 6px; text-align: center; font-weight: bold; font-size: 14px; text-transform: uppercase; }
          #printable-relatorio .content-table { margin-top: 15px; border: 1px solid black; width: 100%; border-collapse: collapse; }
          #printable-relatorio .content-table th { background: #eee; text-align: center; font-weight: bold; padding: 6px; border: 1px solid black; font-size: 8px; }
          #printable-relatorio .content-table td { border: 1px solid black; padding: 4px; font-size: 8px; }
          #printable-relatorio .signatures { margin-top: 0; padding-top: 16px; padding-bottom: 6px; display: flex; justify-content: space-around; break-inside: avoid; page-break-inside: avoid; }
          #printable-relatorio .sig-line { border-top: 1px solid black; width: 250px; text-align: center; padding-top: 4px; font-size: 8px; font-weight: bold; margin-top: 25px; }
        `}</style>

        <table className="print-layout-table">
          <tbody>
            <tr>
              <td className="print-layout-cell">
                <div className="bg-white text-black">
          {/* Header Area Oficial */}
          <div className="doc-header flex border border-black overflow-hidden">
            {/* Logo Box */}
            <div className="w-[20%] border-r border-black p-4 flex flex-col items-center justify-center text-center">
              <img src="/semed.png" alt="Logo SEMED" className="w-16 h-16 mb-1 object-contain" />
              <div className="font-bold text-[8px] leading-tight uppercase">
                Secretaria Municipal de Educação<br />
                Lábrea - AM
              </div>
            </div>

            {/* Metadata Grid */}
            <table className="flex-1 header-grid border-none">
              <tbody>
                <tr className="h-8">
                  <td colSpan={3} className="border-t-0 border-r-0">
                    <div className="label">Escola:</div>
                    <div className="value shadow-none">{selectedTurmaObj?.escolaNome}</div>
                  </td>
                </tr>
                <tr className="h-8">
                  <td width="55%" className="border-r border-black">
                    <div className="label">Ensino:</div>
                    <div className="value">{selectedTurmaObj?.ensino}</div>
                  </td>
                  <td width="25%" className="border-r border-black">
                    <div className="label">Turno:</div>
                    <div className="value">{selectedTurmaObj?.turno}</div>
                  </td>
                  <td width="20%" className="border-r-0">
                    <div className="label">Turma:</div>
                    <div className="value">{selectedTurmaObj?.numero}</div>
                  </td>
                </tr>
                <tr className="h-8">
                  <td className="border-r border-black">
                    <div className="label">Fase:</div>
                    <div className="value">{selectedTurmaObj?.fase}</div>
                  </td>
                  <td className="border-r border-black">
                    <div className="label">Componente:</div>
                    <div className="value">{selectedTurmaObj?.componente?.toUpperCase()}</div>
                  </td>
                  <td className="border-r-0">
                    <div className="label">Período Letivo:</div>
                    <div className="value">{periodoSelecionado}</div>
                  </td>
                </tr>
                <tr className="h-8">
                  <td colSpan={3} className="border-b-0 border-r-0">
                    <div className="label">Professor:</div>
                    <div className="value">{nomeProfessorRelatorio(selectedTurmaObj, user)}</div>
                  </td>
                </tr>
              </tbody>
            </table>

            {/* School Logo Box */}
            <div className="w-[20%] border-l border-black p-4 flex flex-col items-center justify-center text-center">
              <img
                src={logoEscola}
                alt={`Logo da ${selectedTurmaObj?.escolaNome || 'escola'}`}
                className="w-16 h-16 mb-1 object-contain"
                onError={(e) => {
                  if (e.currentTarget.src.endsWith(LOGO_PADRAO_SEMED)) return;
                  e.currentTarget.src = LOGO_PADRAO_SEMED;
                }}
              />
              <div className="font-bold text-[8px] leading-tight uppercase">
                {selectedTurmaObj?.escolaNome}
              </div>
            </div>
          </div>

          {/* Title Bar */}
          <div className="title-bar">
            RELATÓRIO DE CONTEÚDO MINISTRADO
          </div>

          {/* Table Area */}
          <table className="content-table">
            <thead>
              <tr>
                <th style={{ width: '10%' }}>DATA</th>
                <th style={{ width: '12%' }}>TEMPO DE AULA</th>
                <th style={{ width: '48%' }}>CONTEÚDO</th>
                <th style={{ width: '15%' }}>OBSERVAÇÃO</th>
                <th style={{ width: '15%' }}>CONTEÚDO MÍNIMO</th>
              </tr>
            </thead>
            <tbody>
              {conteudosRelatorio.map((c, i) => (
                <tr key={i}>
                  <td className="text-center font-bold px-2 py-3">{c.data}</td>
                  <td className="text-center uppercase">{c.tempo}</td>
                  <td className="p-2 uppercase leading-tight">{c.descricao}</td>
                  <td></td>
                  <td></td>
                </tr>
              ))}
              {[...Array(Math.max(0, 10 - conteudosRelatorio.length))].map((_, i) => (
                <tr key={`empty-${i}`} className="h-10">
                  <td></td><td></td><td></td><td></td><td></td>
                </tr>
              ))}
            </tbody>
          </table>
                </div>
              </td>
            </tr>
            <tr>
              <td className="print-signatures-cell">
                <div className="signatures">
                  <div>
                    <div className="sig-line">SECRETÁRIO(A)</div>
                    {nomeSecretarioRelatorio(selectedTurmaObj, user) && (
                      <div className="text-[7px] text-center mt-0.5">{nomeSecretarioRelatorio(selectedTurmaObj, user)}</div>
                    )}
                  </div>
                  <div>
                    <div className="sig-line">DIRETOR(A)</div>
                    {nomeDiretorRelatorio(selectedTurmaObj, user) && (
                      <div className="text-[7px] text-center mt-0.5">{nomeDiretorRelatorio(selectedTurmaObj, user)}</div>
                    )}
                  </div>
                </div>
              </td>
            </tr>
          </tbody>
          <tfoot className="print-layout-tfoot">
            <tr>
              <td className="print-footer-space">&nbsp;</td>
            </tr>
          </tfoot>
        </table>

        <div className="print-footer">
          <div>Gerado pelo Sistema DDigital em {new Date().toLocaleString('pt-BR')}</div>
          <div>Registro Individual de Conteúdo - SEMED - Lábrea/AM</div>
        </div>
      </div>
    </div>
  );
}
