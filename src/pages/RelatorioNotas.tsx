import React, { useState, useEffect } from 'react';
import { ChevronDown, Printer, Search } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { APP_CONFIG } from '../config/appConfig';
import {
  chaveTurmaRelatorio,
  labelBimestreAtual,
  escolherTurmaRelatorio,
  avaliacaoNoPeriodo,
  escolaTrabalhoRelatorio,
  extrairEscolasRelatorio,
  filtrarTurmasRelatorioEscolaAtiva,
  filtrarTurmasRelatorioPorEscola,
  nomeProfessorRelatorio,
  nomeSecretarioRelatorio,
  nomeDiretorRelatorio,
} from '../utils/relatorioFiltro';
import FiltroEscolaRelatorio from '../components/common/FiltroEscolaRelatorio';
import { Aluno, Avaliacao, useTurma } from '../contexts/TurmaContext';
import type { NotaRecord, TurmaRelatorioInfo } from '../services/turmaService';
import * as OfflineTurmaService from '../services/turmaServiceOffline';
import { obterHistoricoConsolidadoTurma } from '../services/transferenciasService';
import {
  buscarNotaTransferidaParaColuna,
  calcularSomaBimestreTransferido,
  type NotaConsolidadaItem,
} from '../utils/consolidacaoTransferencia';

import { useToast } from '../components/common/Toast';
import { classeElipseNota, corNota, maximoDaAvaliacao, limitePontosBimestre } from '../utils/corNota';
import { getEscolaLogo, LOGO_PADRAO_SEMED } from '../utils/escolaUtils';
import { imprimirRelatorio, PRINT_RELATORIO_MEDIA_CSS } from '../utils/printRelatorio';
import { EmptyPanel, StatusBadge, TableSkeleton } from '../components/ui/UIPrimitives';

function formatDiaMes(dateStr: string) {
  if (!dateStr) return '';
  if (dateStr.includes('-')) {
    return dateStr.split('-').slice(1).reverse().join('/');
  }
  if (dateStr.includes('/')) {
    const parts = dateStr.split('/');
    if (parts.length >= 2) return `${parts[0]}/${parts[1]}`;
  }
  return dateStr;
}

export default function RelatorioNotas() {
  const { user } = useAuth();
  const { turmaAtiva } = useTurma();
  const { showError } = useToast();
  const [turmas, setTurmas] = useState<TurmaRelatorioInfo[]>([]);
  const [escolaFiltro, setEscolaFiltro] = useState('');
  const [selectedTurma, setSelectedTurma] = useState('');
  const [loading, setLoading] = useState(true);
  const [periodo, setPeriodo] = useState(labelBimestreAtual);
  
  const [dataLoading, setDataLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [buscaAluno, setBuscaAluno] = useState('');
  const [alunos, setAlunos] = useState<Aluno[]>([]);
  const [avaliacoes, setAvaliacoes] = useState<Avaliacao[]>([]);
  const [notas, setNotas] = useState<NotaRecord[]>([]);
  const [notasConsolidadas, setNotasConsolidadas] = useState<NotaConsolidadaItem[]>([]);
  const [componenteAtivo, setComponenteAtivo] = useState('');

  const fetchTurmasProfessor = React.useCallback(async () => {
    setLoading(true);
    try {
      if (!user) return;
      const escolaId = escolaTrabalhoRelatorio(user, turmaAtiva);
      const aplicarTurmas = (lista: TurmaRelatorioInfo[]) => {
        const turmasVisiveis = filtrarTurmasRelatorioEscolaAtiva(
          lista,
          escolaId,
          user.escolaAtivaTurno,
        );
        setTurmas(turmasVisiveis);
        setSelectedTurma((prev) =>
          prev && turmasVisiveis.some((t) => chaveTurmaRelatorio(t.id, t.componente) === prev)
            ? prev
            : turmasVisiveis.length > 0
            ? escolherTurmaRelatorio(turmasVisiveis, turmaAtiva, escolaId)
            : ''
        );
      };

      const cachedLocal = await OfflineTurmaService.getCachedTurmasRelatorio(user);
      if (cachedLocal.length > 0) {
        aplicarTurmas(cachedLocal);
        setLoading(false);
      }

      const finalTurmas = await OfflineTurmaService.fetchTurmasRelatorio(user);
      aplicarTurmas(finalTurmas);
    } catch (err) {
      console.error('Erro ao buscar turmas para o relatório:', err);
      showError('Não foi possível carregar as turmas para o relatório.');
    } finally {
      setLoading(false);
    }
  }, [user, showError, turmaAtiva]);

  const escolasDisponiveis = React.useMemo(() => extrairEscolasRelatorio(turmas), [turmas]);
  const mostrarFiltroEscola = user?.role === 'ADMIN' || escolasDisponiveis.length > 1;
  const turmasVisiveis = React.useMemo(
    () => filtrarTurmasRelatorioPorEscola(turmas, escolaFiltro),
    [turmas, escolaFiltro],
  );

  const handleMudarEscola = (novaEscolaId: string) => {
    setEscolaFiltro(novaEscolaId);
    setHasSearched(false);
    setAlunos([]);
    setAvaliacoes([]);
    setNotas([]);
    const candidatas = filtrarTurmasRelatorioPorEscola(turmas, novaEscolaId);
    setSelectedTurma(candidatas[0] ? chaveTurmaRelatorio(candidatas[0].id, candidatas[0].componente) : '');
  };

  useEffect(() => {
    if (user?.email) {
      fetchTurmasProfessor();
    }
  }, [user, user?.escolaAtivaId, user?.escolaAtivaTurno, fetchTurmasProfessor]);


  const handleExibir = async () => {
    if (!selectedTurma) return;
    setDataLoading(true);
    setHasSearched(true);
    try {
      const [turmaId, rawComp] = selectedTurma.split('|');
      const turmaObj = turmas.find(t => `${t.id}|${t.componente}` === selectedTurma) || turmas.find(t => t.id === turmaId);
      const componente = (rawComp || turmaObj?.componente || '').trim();
      const tid = turmaId.split('||')[0];
      
      setComponenteAtivo(componente);

      const alunosPromise = OfflineTurmaService.fetchAlunos(tid).then(async (alunosData) => {
        setAlunos(alunosData);
        const consolidado = await obterHistoricoConsolidadoTurma(tid, alunosData.map(a => a.id)).catch(() => null);
        return consolidado;
      });
      const avPromise = OfflineTurmaService.fetchAvaliacoes(tid, componente);

      const [consolidado, avRes] = await Promise.all([alunosPromise, avPromise]);
      const filteredAvs = avRes.avaliacoes.filter(a => avaliacaoNoPeriodo(a.bimestre, periodo));
      setAvaliacoes(filteredAvs);
      setNotas(avRes.notasData);
      setNotasConsolidadas((consolidado?.notas || []) as NotaConsolidadaItem[]);
    } catch (err) {
      console.error(err);
      showError('Erro ao buscar dados do relatório.');
    } finally {
      setDataLoading(false);
    }
  };

  const isSecondCall = (tipo?: string) => {
    if (!tipo) return false;
    return (tipo.includes('2CH') || tipo.includes('CH') || tipo.toLowerCase().includes('chamada')) && !tipo.includes('RP') && !tipo.toLowerCase().includes('recupera');
  };

  const isRecuperacao = (tipo?: string) => {
    if (!tipo) return false;
    return tipo.includes('RP') || tipo.toLowerCase().includes('recupera');
  };

  const principalAvs = avaliacoes
    .filter(a => !a.parent_id && a.tipo.startsWith('AV') && !isRecuperacao(a.tipo) && !isSecondCall(a.tipo))
    .sort((a,b) => a.tipo.localeCompare(b.tipo));
  const hasAnySecondCall = avaliacoes.some(a => isSecondCall(a.tipo));

  const isPeriodoRecuperacao = periodo.toUpperCase().includes('RECUPERA');
  const maxLimitPeriodo = isPeriodoRecuperacao
    ? (principalAvs.length > 0
        ? principalAvs.reduce((acc, av) => acc + maximoDaAvaliacao(av), 0)
        : 10)
    : limitePontosBimestre(periodo);

  const getNota = (alunoId: string, avaliacaoId: string) => {
    const notaRow = notas.find(n => n.aluno_id?.toString() === alunoId?.toString() && n.avaliacao_id?.toString() === avaliacaoId?.toString());
    if (notaRow) return notaRow.valor;

    if (notasConsolidadas.length > 0) {
      const avDestino = avaliacoes.find(a => String(a.id) === String(avaliacaoId));
      if (avDestino) {
        const transferida = buscarNotaTransferidaParaColuna(
          alunoId,
          avDestino,
          avaliacoes,
          periodo,
          componenteAtivo,
          notasConsolidadas
        );
        if (transferida !== null) return transferida.valor;
      }
    }

    return null;
  };

  const calcularSomaBimestre = (alunoId: string) => {
    if (principalAvs.length === 0) {
      const transferido = calcularSomaBimestreTransferido(alunoId, periodo, componenteAtivo, notasConsolidadas);
      return transferido !== null ? transferido.soma : null;
    }
    let temAlgumaNota = false;
    let soma = 0;
    principalAvs.forEach(av => {
      const rp = avaliacoes.find(a => String(a.parent_id) === String(av.id) && isRecuperacao(a.tipo));
      const ch = avaliacoes.find(a => String(a.parent_id) === String(av.id) && isSecondCall(a.tipo));
      const valAv = getNota(alunoId, av.id);
      const valCh = ch ? getNota(alunoId, ch.id) : null;
      const valRp = rp ? getNota(alunoId, rp.id) : null;

      if (valAv !== null || valCh !== null || valRp !== null) {
        temAlgumaNota = true;
      }

      const numAv = valAv !== null ? Number(valAv) : 0;
      const numCh = valCh !== null ? Number(valCh) : 0;
      const numRp = valRp !== null ? Number(valRp) : 0;

      soma += Math.max(numAv, numCh, numRp);
    });

    if (!temAlgumaNota && notasConsolidadas.length > 0) {
      const transferido = calcularSomaBimestreTransferido(alunoId, periodo, componenteAtivo, notasConsolidadas);
      if (transferido !== null) return Math.min(transferido.soma, maxLimitPeriodo);
    }

    return Math.min(soma, maxLimitPeriodo);
  };

  const selectedTurmaObj = turmas.find(t => `${t.id}|${t.componente}` === selectedTurma) || turmas.find(t => t.id === selectedTurma);
  const logoEscola = getEscolaLogo({
    nome: selectedTurmaObj?.escolaNome,
    logo_url: selectedTurmaObj?.escolaLogoUrl,
  });

  const alunosFiltrados = React.useMemo(() => {
    const termo = buscaAluno.trim().toLowerCase();
    if (!termo) return alunos;
    return alunos.filter((a) => a.nome.toLowerCase().includes(termo));
  }, [alunos, buscaAluno]);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <div className="dd-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--dd-border)] px-5 py-4">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-[var(--dd-ink)]">Pesquisa de notas</h2>
            <StatusBadge tone="success">Ano: {APP_CONFIG.YEAR}</StatusBadge>
          </div>
          <button
            type="button"
            onClick={() => imprimirRelatorio()}
            disabled={!hasSearched || alunos.length === 0 || dataLoading}
            className="dd-btn-secondary h-9 gap-2 px-4 text-xs"
          >
            <Printer className="h-4 w-4 text-[var(--dd-primary)]" />
            Imprimir
          </button>
        </div>

        <div className="border-b border-[var(--dd-border)] p-5">
          <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-12">
            {mostrarFiltroEscola && (
              <FiltroEscolaRelatorio
                escolas={escolasDisponiveis}
                value={escolaFiltro}
                onChange={handleMudarEscola}
                incluirTodasAtivas={user?.role === 'ADMIN'}
                disabled={loading}
                className="md:col-span-4"
                id="filtro-escola-notas"
              />
            )}

            <div className={mostrarFiltroEscola ? 'md:col-span-4' : 'md:col-span-5'}>
              <label className="mb-1.5 block text-xs font-medium text-[var(--dd-ink-muted)]">Turma</label>
              <div className="relative">
                <select
                  value={selectedTurma}
                  onChange={(e) => setSelectedTurma(e.target.value)}
                  disabled={loading}
                  className="dd-select appearance-none h-10 pr-10 text-sm font-medium"
                >
                  {loading ? (
                    <option>Carregando turmas...</option>
                  ) : turmasVisiveis.length > 0 ? (
                    turmasVisiveis.map((t) => (
                      <option key={`${t.id}-${t.componente}`} value={`${t.id}|${t.componente}`}>
                        {t.ensino} - {t.fase} {t.numero} - {t.componente}
                        {!escolaFiltro && mostrarFiltroEscola && t.escolaNome ? ` (${t.escolaNome})` : ''}
                      </option>
                    ))
                  ) : (
                    <option>Nenhuma turma encontrada</option>
                  )}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" aria-hidden="true" />
              </div>
            </div>

            <div className={mostrarFiltroEscola ? 'md:col-span-2' : 'md:col-span-5'}>
              <label className="mb-1.5 block text-xs font-medium text-[var(--dd-ink-muted)]">Período</label>
              <div className="relative">
                <select
                  value={periodo}
                  onChange={(e) => setPeriodo(e.target.value)}
                  className="dd-select appearance-none h-10 pr-10 text-sm font-medium"
                >
                  {APP_CONFIG.PERIODOS.filter(p => !p.id.includes('SEMESTRE') && p.id !== 'ÚNICO').map(p => (
                    <option key={p.id} value={p.label}>{p.label}</option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" aria-hidden="true" />
              </div>
            </div>

            <div className="md:col-span-2">
              <button
                type="button"
                onClick={handleExibir}
                disabled={dataLoading}
                className="dd-btn-primary h-10 w-full gap-2 px-4 text-sm"
              >
                <Search className="h-4 w-4" />
                {dataLoading ? 'Buscando...' : 'Exibir'}
              </button>
            </div>
          </div>
        </div>

        <div className="p-5">
          {dataLoading ? (
            <TableSkeleton rows={6} cols={6} />
          ) : !hasSearched ? (
            <EmptyPanel
              icon={<Search className="h-5 w-5" />}
              title="Selecione uma turma e período"
              description="Clique em Exibir para consultar o consolidado de notas e avaliações."
            />
          ) : alunos.length === 0 ? (
            <EmptyPanel
              icon={<Search className="h-5 w-5" />}
              title="Nenhum aluno encontrado para esta turma"
            />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <h4 className="text-base font-semibold text-[var(--dd-ink)]">Alunos ({alunosFiltrados.length})</h4>
                <div className="relative w-full sm:w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
                  <input
                    type="text"
                    value={buscaAluno}
                    onChange={(e) => setBuscaAluno(e.target.value)}
                    placeholder="Pesquisar aluno por nome..."
                    className="dd-input h-9 pl-9 text-sm"
                  />
                </div>
              </div>

              <div className="dd-table-wrap overflow-x-auto">
                <table className="dd-table w-full text-left text-sm">
                  <thead>
                    <tr>
                      <th className="w-14 text-center">Nº</th>
                      <th className="min-w-[230px]">Nome do aluno</th>
                      {principalAvs.map(av => {
                        const rp = avaliacoes.find(a => String(a.parent_id) === String(av.id) && isRecuperacao(a.tipo));
                        const ch = avaliacoes.find(a => String(a.parent_id) === String(av.id) && isSecondCall(a.tipo));
                        const diaMesAv = formatDiaMes(av.data);
                        const diaMesCh = ch ? formatDiaMes(ch.data) : '';
                        const diaMesRp = rp ? formatDiaMes(rp.data) : '';
                        return (
                          <React.Fragment key={av.id}>
                            <th className="min-w-[84px] text-center">
                              <div className="flex flex-col items-center">
                                {diaMesAv && <span className="text-[11px] font-semibold dd-tabular text-[var(--dd-primary)]">{diaMesAv}</span>}
                                <span className="text-xs font-semibold text-[var(--dd-ink)]">{av.tipo}</span>
                              </div>
                            </th>
                            {hasAnySecondCall && (
                              <th className="min-w-[84px] text-center">
                                {ch ? (
                                  <div className="flex flex-col items-center">
                                    {diaMesCh && <span className="text-[11px] font-semibold dd-tabular text-[var(--dd-primary)]">{diaMesCh}</span>}
                                    <span className="text-xs font-semibold text-[var(--dd-ink)]">2ª CH</span>
                                  </div>
                                ) : (
                                  <span className="text-xs text-[var(--dd-ink-subtle)]">—</span>
                                )}
                              </th>
                            )}
                            <th className="min-w-[84px] text-center">
                              {rp ? (
                                <div className="flex flex-col items-center">
                                  {diaMesRp && <span className="text-[11px] font-semibold dd-tabular text-[var(--dd-primary)]">{diaMesRp}</span>}
                                  <span className="text-xs font-semibold text-[var(--dd-ink)]">{rp.tipo}</span>
                                </div>
                              ) : (
                                <span className="text-xs text-[var(--dd-ink-subtle)]">—</span>
                              )}
                            </th>
                          </React.Fragment>
                        );
                      })}
                      <th className="min-w-[120px] text-center">Soma parcial</th>
                      <th className="min-w-[120px] text-center">Soma processada</th>
                    </tr>
                  </thead>
                  <tbody>
                    {alunosFiltrados.map((aluno, index) => {
                      const somaVal = calcularSomaBimestre(aluno.id);
                      const numStr = (index + 1).toString().padStart(2, '0');

                      return (
                        <tr key={aluno.id}>
                          <td className="text-center text-xs font-semibold dd-tabular text-[var(--dd-ink-subtle)]">{numStr}</td>
                          <td className="font-medium text-[var(--dd-ink)]">{aluno.nome}</td>
                          {principalAvs.map(av => {
                            const rp = avaliacoes.find(a => String(a.parent_id) === String(av.id) && isRecuperacao(a.tipo));
                            const ch = avaliacoes.find(a => String(a.parent_id) === String(av.id) && isSecondCall(a.tipo));
                            const vAv = getNota(aluno.id, av.id);
                            const vCh = ch ? getNota(aluno.id, ch.id) : null;
                            const vRp = rp ? getNota(aluno.id, rp.id) : null;

                            return (
                              <React.Fragment key={av.id}>
                                <td className="text-center">
                                  {vAv !== null ? (
                                    <span className={`inline-flex min-w-[50px] justify-center rounded-full px-2.5 py-0.5 text-xs font-bold text-white dd-tabular ${classeElipseNota(Number(vAv), maximoDaAvaliacao(av))}`}>
                                      {Number(vAv).toFixed(2).replace('.', ',')}
                                    </span>
                                  ) : (
                                    <span className="inline-flex min-w-[50px] justify-center rounded-full bg-[var(--dd-surface-alt)] px-2.5 py-0.5 text-xs font-semibold text-[var(--dd-ink-subtle)]">S/N</span>
                                  )}
                                </td>
                                {hasAnySecondCall && (
                                  <td className="text-center">
                                    {ch && vCh !== null ? (
                                      <span className={`inline-flex min-w-[50px] justify-center rounded-full px-2.5 py-0.5 text-xs font-bold text-white dd-tabular ${classeElipseNota(Number(vCh), maximoDaAvaliacao(ch.valorMaximo ? ch : av))}`}>
                                        {Number(vCh).toFixed(2).replace('.', ',')}
                                      </span>
                                    ) : (
                                      <span className="inline-flex min-w-[50px] justify-center rounded-full bg-[var(--dd-surface-alt)] px-2.5 py-0.5 text-xs font-semibold text-[var(--dd-ink-subtle)]">
                                        {ch ? 'S/N' : '—'}
                                      </span>
                                    )}
                                  </td>
                                )}
                                <td className="text-center">
                                  {rp && vRp !== null ? (
                                    <span className={`inline-flex min-w-[50px] justify-center rounded-full px-2.5 py-0.5 text-xs font-bold text-white dd-tabular ${classeElipseNota(Number(vRp), maximoDaAvaliacao(rp.valorMaximo ? rp : av))}`}>
                                      {Number(vRp).toFixed(2).replace('.', ',')}
                                    </span>
                                  ) : (
                                    <span className="inline-flex min-w-[50px] justify-center rounded-full bg-[var(--dd-surface-alt)] px-2.5 py-0.5 text-xs font-semibold text-[var(--dd-ink-subtle)]">S/N</span>
                                  )}
                                </td>
                              </React.Fragment>
                            );
                          })}

                          <td className="text-center">
                            {somaVal !== null ? (
                              <span className={`inline-flex min-w-[50px] justify-center rounded-full px-2.5 py-0.5 text-xs font-bold text-white dd-tabular ${classeElipseNota(somaVal, maxLimitPeriodo)}`}>
                                {Number(somaVal).toFixed(2).replace('.', ',')}
                              </span>
                            ) : (
                              <span className="text-xs text-[var(--dd-ink-subtle)]">—</span>
                            )}
                          </td>
                          <td className="text-center" />
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between border-t border-[var(--dd-border)] pt-3 text-xs text-[var(--dd-ink-muted)]">
                <span className="dd-tabular">Exibindo {alunosFiltrados.length} de {alunos.length} alunos</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Área de Impressão (invisível na tela, visível apenas na impressão) */}
      {selectedTurmaObj && (
        <div id="printable-relatorio" aria-hidden="true" style={{ display: 'none' }}>
          <style dangerouslySetInnerHTML={{ __html: `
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
          `}} />

          <table className="print-layout-table">
            <tbody>
              <tr>
                <td className="print-layout-cell">
                  <div className="bg-white text-black">
            {/* Cabeçalho Oficial */}
            <div className="doc-header flex border border-black overflow-hidden">
              {/* Lado Esquerdo: SEMED */}
              <div className="w-[20%] border-r border-black p-4 flex flex-col items-center justify-center text-center">
                <img src="/semed.png" alt="Logo SEMED" className="w-16 h-16 mb-1 object-contain" />
                <div className="font-bold text-[8px] leading-tight uppercase">
                  Secretaria Municipal de Educação<br />
                  Lábrea - AM
                </div>
              </div>

              {/* Centro: Tabela de Metadados */}
              <table className="flex-1 header-grid border-none">
                <tbody>
                  <tr className="h-8">
                    <td colSpan={3} className="border-t-0 border-r-0">
                      <div className="label">Escola:</div>
                      <div className="value shadow-none">{selectedTurmaObj.escolaNome}</div>
                    </td>
                  </tr>
                  <tr className="h-8">
                    <td width="55%" className="border-r border-black">
                      <div className="label">Ensino:</div>
                      <div className="value">{selectedTurmaObj.ensino}</div>
                    </td>
                    <td width="25%" className="border-r border-black">
                      <div className="label">Turno:</div>
                      <div className="value">{selectedTurmaObj.turno}</div>
                    </td>
                    <td width="20%" className="border-r-0">
                      <div className="label">Turma:</div>
                      <div className="value">{selectedTurmaObj.numero}</div>
                    </td>
                  </tr>
                  <tr className="h-8">
                    <td className="border-r border-black">
                      <div className="label">Fase:</div>
                      <div className="value">{selectedTurmaObj.fase}</div>
                    </td>
                    <td className="border-r border-black">
                      <div className="label">Componente:</div>
                      <div className="value">{selectedTurmaObj.componente?.toUpperCase()}</div>
                    </td>
                    <td className="border-r-0">
                      <div className="label">Período Letivo:</div>
                      <div className="value">{periodo?.toUpperCase()}</div>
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

              {/* Lado Direito: Escola */}
              <div className="w-[20%] border-l border-black p-4 flex flex-col items-center justify-center text-center">
                <img
                  src={logoEscola}
                  alt={`Logo da ${selectedTurmaObj.escolaNome}`}
                  className="w-16 h-16 mb-1 object-contain"
                  onError={(e) => {
                    if (e.currentTarget.src.endsWith(LOGO_PADRAO_SEMED)) return;
                    e.currentTarget.src = LOGO_PADRAO_SEMED;
                  }}
                />
                <div className="font-bold text-[8px] leading-tight uppercase">
                  {selectedTurmaObj.escolaNome}
                </div>
              </div>
            </div>

            {/* Title Bar */}
            <div className="title-bar">
              RELATÓRIO DE NOTAS DA TURMA
            </div>

            {/* Tabela de Dados */}
            <table className="content-table">
              <thead>
                <tr>
                  <th style={{ width: '4%', textAlign: 'center' }}>Nº</th>
                  <th style={{ width: '12%', textAlign: 'center' }}>FASE</th>
                  <th style={{ width: '6%', textAlign: 'center' }}>TURMA</th>
                  <th style={{ width: '38%' }}>NOME DO ALUNO</th>
                  {principalAvs.map((av) => (
                    <React.Fragment key={av.id}>
                      <th style={{ textAlign: 'center' }}>{av.tipo?.toUpperCase()}</th>
                      {hasAnySecondCall && (
                        <th style={{ textAlign: 'center' }}>2ª CH {av.tipo?.toUpperCase()}</th>
                      )}
                      <th style={{ textAlign: 'center' }}>REC. {av.tipo?.toUpperCase()}</th>
                    </React.Fragment>
                  ))}
                  <th style={{ width: '10%', textAlign: 'center' }}>{isPeriodoRecuperacao ? 'RECUP.' : `NOTA ${periodo[0]}º B`}</th>
                  <th style={{ width: '8%', textAlign: 'center' }}>STATUS</th>
                </tr>
              </thead>
              <tbody>
                {alunos.map((aluno, index) => {
                  const somaVal = calcularSomaBimestre(aluno.id);
                  return (
                    <tr key={aluno.id}>
                      <td style={{ textAlign: 'center' }}>{(index + 1).toString().padStart(2, '0')}</td>
                      <td style={{ textAlign: 'center' }}>{selectedTurmaObj.fase}</td>
                      <td style={{ textAlign: 'center' }}>{selectedTurmaObj.numero}</td>
                      <td style={{ textTransform: 'uppercase', fontWeight: 'bold' }}>{aluno.nome}</td>
                      {principalAvs.map(av => {
                        const rp = avaliacoes.find(a => String(a.parent_id) === String(av.id) && isRecuperacao(a.tipo));
                        const ch = avaliacoes.find(a => String(a.parent_id) === String(av.id) && isSecondCall(a.tipo));
                        const vAv = getNota(aluno.id, av.id);
                        const vCh = ch ? getNota(aluno.id, ch.id) : null;
                        const vRp = rp ? getNota(aluno.id, rp.id) : null;
                        return (
                          <React.Fragment key={av.id}>
                            <td style={{ textAlign: 'center', color: vAv !== null ? corNota(Number(vAv), maximoDaAvaliacao(av)) : undefined }}>
                              {vAv !== null ? Number(vAv).toFixed(1).replace('.', ',') : '-'}
                            </td>
                            {hasAnySecondCall && (
                              <td style={{ textAlign: 'center', color: ch && vCh !== null ? corNota(Number(vCh), maximoDaAvaliacao(ch.valorMaximo ? ch : av)) : undefined }}>
                                {ch && vCh !== null ? Number(vCh).toFixed(1).replace('.', ',') : '-'}
                              </td>
                            )}
                            <td style={{ textAlign: 'center', color: rp && vRp !== null ? corNota(Number(vRp), maximoDaAvaliacao(rp.valorMaximo ? rp : av)) : undefined }}>
                              {rp && vRp !== null ? Number(vRp).toFixed(1).replace('.', ',') : '-'}
                            </td>
                          </React.Fragment>
                        );
                      })}
                      <td style={{ textAlign: 'center', fontWeight: 'bold', color: somaVal !== null ? corNota(somaVal, maxLimitPeriodo) : undefined }}>
                        {somaVal !== null ? Number(somaVal).toFixed(1).replace('.', ',') : '-'}
                      </td>
                      <td style={{ textAlign: 'center' }}>ATIVA</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
                  </div>
                </td>
              </tr>
              <tr>
                <td className="print-signatures-cell">
                  <div className="signatures">
                    <div className="sig-line">
                      {nomeSecretarioRelatorio(selectedTurmaObj, user) || 'SECRETÁRIO(A)'}<br />
                      <span className="text-[7px] text-gray-500 font-normal uppercase">
                        {nomeSecretarioRelatorio(selectedTurmaObj, user) ? 'Secretário(a)' : 'Assinatura'}
                      </span>
                    </div>
                    <div className="sig-line">
                      {nomeDiretorRelatorio(selectedTurmaObj, user) || 'DIRETOR(A)'}<br />
                      <span className="text-[7px] text-gray-500 font-normal uppercase">
                        {nomeDiretorRelatorio(selectedTurmaObj, user) ? 'Diretor(a)' : 'Assinatura'}
                      </span>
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
            <div>Relatório de Notas da Turma - SEMED - Lábrea/AM</div>
          </div>
        </div>
      )}
    </div>
  );
}

function _SearchIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      {...props}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}
