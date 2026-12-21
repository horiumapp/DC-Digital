 
/* eslint-disable react-hooks/exhaustive-deps */
import React, { useState, useEffect, useMemo } from 'react';
import { ChevronDown, Printer, Search } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { formatarDataParaISO, formatarDiaMes } from '../utils/dateUtils';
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
import {
  calcularFrequenciaLdb,
  classificarEtapaFrequencia,
  hojeLocalIso,
  momentoDoAnoLetivo,
  type AvaliacaoFrequencia,
  type MomentoFrequencia,
} from '../utils/regraFrequenciaLdb';
import { registrarDecisoesFechamento } from '../services/decisaoFrequencia';
import { useTurma } from '../contexts/TurmaContext';
import * as OfflineTurmaService from '../services/turmaServiceOffline';
import { obterHistoricoConsolidadoTurma } from '../services/transferenciasService';
import type { FrequenciaConsolidadaItem } from '../utils/consolidacaoTransferencia';
import * as OfflineStorage from '../services/offlineStorage';
import { readAllRows } from '../services/pagination';

import { useToast } from '../components/common/Toast';
import type { TurmaRelatorioInfo } from '../services/turmaService';
import { getEscolaLogo, LOGO_PADRAO_SEMED } from '../utils/escolaUtils';
import { imprimirRelatorio, PRINT_RELATORIO_MEDIA_CSS } from '../utils/printRelatorio';
import { StatusBadge, TableSkeleton } from '../components/ui/UIPrimitives';

interface AlunoFrequencia {
  id: string;
  nome: string;
  matricula: string;
  frequencias: Record<string, string>; // "DD/MM-T" -> "P"|"F"|"FJ"
  totalFaltas: number;
  avaliacao: AvaliacaoFrequencia;
}

export default function RelatorioFrequencia() {
  const { user } = useAuth();
  const { turmaAtiva } = useTurma();
  const { showError, showWarning, showSuccess } = useToast();
  const [momentoRelatorio, setMomentoRelatorio] = useState<MomentoFrequencia>('acompanhamento');
  const [registrandoDecisao, setRegistrandoDecisao] = useState(false);
  const [turmas, setTurmas] = useState<TurmaRelatorioInfo[]>([]);
  const [escolaFiltro, setEscolaFiltro] = useState('');
  const [selectedTurmaId, setSelectedTurmaId] = useState('');
  const [loadingTurmas, setLoadingTurmas] = useState(true);
  const [dataLoading, setDataLoading] = useState(false);
  const [alunosRelatorio, setAlunosRelatorio] = useState<AlunoFrequencia[]>([]);
  const [colunasDatas, setColunasDatas] = useState<string[]>([]);

  const [opcaoFiltro, setOpcaoFiltro] = useState('Período');
  const [periodoSelecionado, setPeriodoSelecionado] = useState(labelBimestreAtual);
  const [buscaAluno, setBuscaAluno] = useState('');

  const alunosFiltrados = useMemo(() => {
    if (!buscaAluno.trim()) return alunosRelatorio;
    const term = buscaAluno.toLowerCase();
    return alunosRelatorio.filter(a => a.nome.toLowerCase().includes(term));
  }, [alunosRelatorio, buscaAluno]);

  useEffect(() => {
    if (opcaoFiltro === 'Período') {
      setPeriodoSelecionado(labelBimestreAtual());
    } else {
      setPeriodoSelecionado(mesAtualRelatorio());
    }
  }, [opcaoFiltro]);

  const fetchTurmasProfessor = async () => {
    setLoadingTurmas(true);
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
        setSelectedTurmaId((prev) =>
          prev && turmasVisiveis.some((t) => chaveTurmaRelatorio(t.id, t.componente) === prev)
            ? prev
            : turmasVisiveis.length > 0
            ? escolherTurmaRelatorio(turmasVisiveis, turmaAtiva, escolaId)
            : ''
        );
      };

      // Pintura imediata a partir do cache local (IndexedDB) enquanto atualiza do servidor
      const cachedLocal = await OfflineTurmaService.getCachedTurmasRelatorio(user);
      if (cachedLocal.length > 0) {
        aplicarTurmas(cachedLocal);
        setLoadingTurmas(false);
      }

      const finalTurmas = await OfflineTurmaService.fetchTurmasRelatorio(user);
      aplicarTurmas(finalTurmas);
    } catch (err) {
      console.error('Erro ao buscar turmas:', err);
      showError('Não foi possível carregar as turmas.');
    } finally {
      setLoadingTurmas(false);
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
      let dateStart = '';
      let dateEnd = '';
      const hojeISO = hojeLocalIso();

      const fimAnoLetivo = APP_CONFIG.PERIODOS.find(p => p.id === 'ÚNICO')?.dataFim || hojeISO;
      const momento: MomentoFrequencia = periodoSelecionado === 'ANO LETIVO'
        ? momentoDoAnoLetivo(hojeISO, fimAnoLetivo)
        : 'acompanhamento';
      setMomentoRelatorio(momento);

      if (opcaoFiltro === 'Período') {
        const period = periodoSelecionado === 'ANO LETIVO'
          ? APP_CONFIG.PERIODOS.find(p => p.id === 'ÚNICO')
          : APP_CONFIG.PERIODOS.find(p => p.label === periodoSelecionado);
        if (period) {
          dateStart = period.dataInicio;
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
          dateEnd = `${APP_CONFIG.YEAR}-${mes.toString().padStart(2, '0')}-${lastDay}`;
          if (dateEnd > hojeISO) dateEnd = hojeISO;
        }
      }



      // 1. Buscar Alunos (suporte online/offline)
      const tid = turmaId.split('||')[0];
      const alunosList = await OfflineTurmaService.fetchAlunos(tid);

      // 2. Buscar Frequências (com fallback para cache local offline)
      let rawFreqs: Array<{ turma_id: string; aluno_id: string; data: string; tempo: string; status: string; participacao?: string; disciplina: string }> = [];

      if (navigator.onLine) {
        try {
          let freqQuery = supabase
            .from('frequencias')
            .select('turma_id, aluno_id, data, tempo, status, participacao, disciplina', { count: 'exact' })
            .eq('turma_id', tid)
            .gte('data', dateStart)
            .lte('data', dateEnd);

          if (componente && componente.toUpperCase() !== 'TODAS' && componente.toUpperCase() !== 'GERAL') {
            freqQuery = freqQuery.eq('disciplina', componente);
          }

          const [{ data }, consolidadoRes] = await Promise.all([
            readAllRows<typeof rawFreqs[0]>(freqQuery.order('id')),
            obterHistoricoConsolidadoTurma(tid, alunosList.map(a => a.id)).catch(() => null),
          ]);
          rawFreqs = (data || []) as typeof rawFreqs;

          // Mescla frequências de alunos transferidos vindas da escola de origem no mesmo ano letivo
          const freqsOrigem = ((consolidadoRes?.frequencias || []) as FrequenciaConsolidadaItem[]).filter(
            f => f.origem_transferida && f.tempo
          );
          if (freqsOrigem.length > 0) {
            const chavesExistentes = new Set(
              rawFreqs.map(f => `${f.aluno_id}|${formatarDataParaISO(f.data)}|${f.tempo}`)
            );
            for (const f of freqsOrigem) {
              const chave = `${f.aluno_id}|${formatarDataParaISO(f.data)}|${f.tempo}`;
              if (!chavesExistentes.has(chave)) {
                chavesExistentes.add(chave);
                rawFreqs.push({
                  turma_id: f.turma_id || tid,
                  aluno_id: f.aluno_id,
                  data: f.data,
                  tempo: f.tempo || '',
                  status: f.status,
                  participacao: f.participacao,
                  disciplina: f.disciplina,
                });
              }
            }
          }
        } catch (netErr) {
          console.warn('[RelatorioFrequencia] Falha ao consultar Supabase, usando dados locais:', netErr);
          const localFreqs = await OfflineStorage.getAllFrequenciasLocal(tid, componente);
          rawFreqs = localFreqs;
        }
      } else {
        const localFreqs = await OfflineStorage.getAllFrequenciasLocal(tid, componente);
        rawFreqs = localFreqs;
      }

      // Filtragem em Memória (JS)
      const finalFreqs = (rawFreqs || []).filter(f => {
        const fDateISO = formatarDataParaISO(f.data);
        if (!fDateISO || fDateISO === 'Invalid Date') return false;

        // Comparação robusta de disciplina e período
        const matchProp = !componente || String(f.disciplina || '').trim().toUpperCase() === componente.toUpperCase();
        const matchDate = fDateISO >= dateStart && fDateISO <= dateEnd;
        return matchProp && matchDate;
      });

      if (finalFreqs.length === 0) {
        showWarning('Nenhuma frequência encontrada para os critérios selecionados.');
        setDataLoading(false);
        return;
      }

      // 3. Processar Colunas (Datas/Tempos)
      const colunasUnicas = new Set<string>();
      finalFreqs.forEach(f => {
        // Garantir que temos data e tempo
        if (f.data && f.tempo) {
          colunasUnicas.add(`${f.data}|${f.tempo}`);
        }
      });

      const colunasSorted = [...colunasUnicas].sort((a, b) => {
        const dateA = formatarDataParaISO(a.split('|')[0]);
        const dateB = formatarDataParaISO(b.split('|')[0]);
        if (dateA !== dateB) return dateA.localeCompare(dateB);
        return a.split('|')[1].localeCompare(b.split('|')[1]);
      });

      setColunasDatas(colunasSorted);

      // 4. Mapear Alunos e Frequências
      const etapa = classificarEtapaFrequencia(turmaObj?.ensino, turmaObj?.fase, turmaObj?.nome);
      const mappedAlunos: AlunoFrequencia[] = alunosList.map(a => {
        const freqsAlun: Record<string, string> = {};

        colunasSorted.forEach(colKey => {
          const [data, tempo] = colKey.split('|');
          const f = finalFreqs.find(fr => fr.aluno_id.toString() === a.id && fr.data === data && fr.tempo === tempo);
          if (f) freqsAlun[colKey] = f.status;
        });

        const avaliacao = calcularFrequenciaLdb({
          etapa,
          momento,
          registros: Object.values(freqsAlun).map(status => ({ cargaHoraria: 1, status })),
        });

        return {
          id: a.id,
          nome: a.nome,
          matricula: a.matricula,
          frequencias: freqsAlun,
          totalFaltas: avaliacao.cargaFaltas,
          avaliacao,
        };
      });

      setAlunosRelatorio(mappedAlunos);
      setDataLoading(false);

    } catch (err) {
      console.error(err);
      showError('Erro ao carregar dados.');
      setDataLoading(false);
    }
  };

  const handleImprimir = () => {
    if (alunosRelatorio.length === 0) return;
    const oldTitle = document.title;
    const turmaNome = selectedTurmaObj?.nome?.replace(/\s+/g, '_') || 'Turma';
    const disciplinaNome = (selectedTurmaObj?.componente || 'Disciplina').replace(/\s+/g, '_');
    document.title = `FREQ_${periodoSelecionado.replace(/\s+/g, '')}_${turmaNome}_${disciplinaNome}`;
    setTimeout(() => {
      imprimirRelatorio();
      document.title = oldTitle;
    }, 100);
  };

  const escolasDisponiveis = useMemo(() => extrairEscolasRelatorio(turmas), [turmas]);
  const mostrarFiltroEscola = user?.role === 'ADMIN' || escolasDisponiveis.length > 1;
  const turmasVisiveis = useMemo(
    () => filtrarTurmasRelatorioPorEscola(turmas, escolaFiltro),
    [turmas, escolaFiltro],
  );

  const handleMudarEscola = (novaEscolaId: string) => {
    setEscolaFiltro(novaEscolaId);
    setAlunosRelatorio([]);
    setColunasDatas([]);
    const candidatas = filtrarTurmasRelatorioPorEscola(turmas, novaEscolaId);
    setSelectedTurmaId(candidatas[0] ? chaveTurmaRelatorio(candidatas[0].id, candidatas[0].componente) : '');
  };

  const selectedTurmaObj = turmas.find(t => `${t.id}|${t.componente}` === selectedTurmaId) || turmas.find(t => t.id === selectedTurmaId);
  const logoEscola = getEscolaLogo({
    nome: selectedTurmaObj?.escolaNome,
    logo_url: selectedTurmaObj?.escolaLogoUrl,
  });
  const podeRegistrarFechamento = momentoRelatorio === 'fechamento'
    && !!user
    && ['ADMIN', 'GESTOR', 'GESTOR_SEMEC', 'SECRETARIO'].includes(user.role);

  const registrarFechamento = async () => {
    if (!selectedTurmaObj || alunosRelatorio.length === 0) return;
    setRegistrandoDecisao(true);
    try {
      await registrarDecisoesFechamento(alunosRelatorio.map(aluno => ({
        turmaId: selectedTurmaObj.id,
        alunoId: aluno.id,
        disciplina: selectedTurmaObj.componente || 'GERAL',
        periodo: 'ANO LETIVO',
        avaliacao: aluno.avaliacao,
      })));
      showSuccess('Decisão de frequência registrada no histórico do fechamento.');
    } catch (err) {
      console.error(err);
      showError('Não foi possível registrar a decisão de frequência.');
    } finally {
      setRegistrandoDecisao(false);
    }
  };

  return (
    <div className="space-y-6 pb-10">
      <div className="no-print mx-auto max-w-[1400px] space-y-6 px-4 pt-4 sm:px-6">
        <div className="dd-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--dd-border)] px-5 py-4">
            <div className="flex items-center gap-3">
              <h2 className="text-base font-semibold text-[var(--dd-ink)]">Filtros de frequência</h2>
              <StatusBadge tone="success">Ano: {APP_CONFIG.YEAR}</StatusBadge>
            </div>
            <button
              type="button"
              onClick={handleImprimir}
              disabled={alunosRelatorio.length === 0 || dataLoading}
              className="dd-btn-primary h-9 gap-2 px-4 text-xs"
            >
              <Printer className="h-4 w-4" />
              Imprimir
            </button>
          </div>

          <div className="p-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
              {mostrarFiltroEscola && (
                <FiltroEscolaRelatorio
                  escolas={escolasDisponiveis}
                  value={escolaFiltro}
                  onChange={handleMudarEscola}
                  incluirTodasAtivas={user?.role === 'ADMIN'}
                  disabled={dataLoading}
                  className="md:col-span-4"
                  id="filtro-escola-frequencia"
                />
              )}

              <div className={`space-y-1.5 ${mostrarFiltroEscola ? 'md:col-span-4' : 'md:col-span-6'}`}>
                <label className="block text-xs font-medium text-[var(--dd-ink-muted)]">Turma</label>
                <div className="relative">
                  <select
                    value={selectedTurmaId}
                    onChange={(e) => setSelectedTurmaId(e.target.value)}
                    disabled={loadingTurmas}
                    className="dd-select appearance-none h-10 pr-10 text-sm font-medium"
                  >
                    {loadingTurmas ? (
                      <option value="">Carregando turmas...</option>
                    ) : turmasVisiveis.length > 0 ? (
                      turmasVisiveis.map(t => (
                        <option key={`${t.id}-${t.componente}`} value={`${t.id}|${t.componente}`}>
                          {t.ensino} - {t.fase} {t.numero} - {t.componente}
                          {!escolaFiltro && mostrarFiltroEscola && t.escolaNome ? ` (${t.escolaNome})` : ''}
                        </option>
                      ))
                    ) : (
                      <option value="">Nenhuma turma encontrada</option>
                    )}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" aria-hidden="true" />
                </div>
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <label className="block text-xs font-medium text-[var(--dd-ink-muted)]">Opção</label>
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

              <div className={`space-y-1.5 ${mostrarFiltroEscola ? 'md:col-span-2' : 'md:col-span-4'}`}>
                <label className="block text-xs font-medium text-[var(--dd-ink-muted)]">Período</label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative min-w-0 flex-1">
                    <select
                      value={periodoSelecionado}
                      onChange={(e) => setPeriodoSelecionado(e.target.value)}
                      className="dd-select appearance-none h-10 pr-9 text-sm font-medium"
                    >
                      {opcaoFiltro === 'Período' ? (
                        <>
                          <option value="ANO LETIVO">Ano letivo</option>
                          {APP_CONFIG.PERIODOS.filter(p => p.id.includes('BIMESTRE')).map(p => <option key={p.label} value={p.label}>{p.label}</option>)}
                        </>
                      ) : (
                        ['JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'].map(m => <option key={m} value={m}>{m}</option>)
                      )}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" aria-hidden="true" />
                  </div>
                  <button
                    type="button"
                    onClick={handleExibir}
                    disabled={dataLoading}
                    className="dd-btn-primary h-10 shrink-0 justify-center gap-2 px-5 text-sm"
                  >
                    <Search className="h-4 w-4" /> Exibir
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="dd-card overflow-hidden">
          <div className="space-y-5 p-5">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2.5">
                <h3 className="text-base font-semibold text-[var(--dd-ink)]">Alunos</h3>
                <StatusBadge tone="neutral">
                  <span className="dd-tabular">{alunosFiltrados.length}</span>
                </StatusBadge>
              </div>
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3.5 py-2 text-xs text-[var(--dd-ink-muted)]">
                <span className="font-semibold text-[var(--dd-ink-subtle)]">Legenda:</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--dd-border-strong)]" /> Sem freq.</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--dd-danger)]" /> Falta</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--dd-success)]" /> Presença</span>
              </div>
            </div>

            {alunosRelatorio.length > 0 && (
              <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-4 py-3 text-sm text-[var(--dd-ink-muted)]">
                <p className="font-semibold text-[var(--dd-ink)]">
                  {momentoRelatorio === 'fechamento' ? 'Fechamento do período letivo' : 'Acompanhamento da carga horária já realizada'}
                </p>
                <p className="mt-1 text-xs">
                  {alunosRelatorio[0].avaliacao.observacao}
                  {' '}Cada tempo de aula entra na carga horária. Falta justificada não é abonada automaticamente.
                </p>
                {podeRegistrarFechamento && (
                  <button
                    type="button"
                    onClick={registrarFechamento}
                    disabled={registrandoDecisao}
                    className="dd-btn-primary mt-3 h-9 px-4 text-xs"
                  >
                    {registrandoDecisao ? 'Registrando...' : 'Registrar decisão de fechamento'}
                  </button>
                )}
              </div>
            )}

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
              <input
                type="text"
                value={buscaAluno}
                onChange={(e) => setBuscaAluno(e.target.value)}
                placeholder="Pesquisar aluno por nome..."
                className="dd-input h-10 pl-9 text-sm"
              />
            </div>

            {dataLoading ? (
              <TableSkeleton rows={6} cols={6} />
            ) : (
              <div className="dd-table-wrap overflow-x-auto">
                <table className="dd-table w-full min-w-[700px] text-left sm:min-w-[1000px]">
                  <thead>
                    <tr>
                      <th className="sticky left-0 z-20 w-12 border-r border-[var(--dd-border)] bg-[var(--dd-surface-alt)] text-center">Nº</th>
                      <th className="sticky left-12 z-20 min-w-[140px] border-r border-[var(--dd-border)] bg-[var(--dd-surface-alt)] shadow-[3px_0_6px_-2px_rgba(0,0,0,0.12)] sm:w-80">Nome</th>
                      {colunasDatas.map(col => {
                        const [data] = col.split('|');
                        return (
                          <th key={col} className="w-11 min-w-[2.75rem] border-r border-[var(--dd-border)] px-1.5 text-center text-[11px] dd-tabular leading-tight">
                            {formatarDiaMes(data)}
                          </th>
                        );
                      })}
                      <th className="w-20 border-r border-[var(--dd-border)] bg-[var(--dd-primary-soft)] text-center sm:w-24">FALTAS</th>
                      <th className="w-20 border-r border-[var(--dd-border)] bg-[var(--dd-primary-soft)] text-center sm:w-24">FREQ.</th>
                      <th className="w-20 bg-[var(--dd-primary-soft)] text-center sm:w-24">AUSÊNCIA</th>
                    </tr>
                  </thead>
                  <tbody>
                    {alunosFiltrados.map((aluno, idx) => (
                      <tr key={aluno.id} className="group">
                        <td className="sticky left-0 z-10 border-r border-[var(--dd-border)] bg-[var(--dd-surface)] text-center font-semibold dd-tabular text-[var(--dd-ink-subtle)] group-hover:bg-[var(--dd-surface-alt)]">
                          {String(idx + 1).padStart(2, '0')}
                        </td>
                        <td className="sticky left-12 z-10 max-w-[150px] truncate border-r border-[var(--dd-border)] bg-[var(--dd-surface)] font-medium text-[var(--dd-ink)] shadow-[3px_0_6px_-2px_rgba(0,0,0,0.12)] group-hover:bg-[var(--dd-surface-alt)] sm:max-w-none" title={aluno.nome}>
                          {aluno.nome}
                        </td>
                        {colunasDatas.map(col => {
                          const status = aluno.frequencias[col];
                          return (
                            <td key={col} className="w-11 min-w-[2.75rem] border-r border-[var(--dd-border)] px-1 text-center">
                              <div className={`mx-auto flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                                status === 'P'
                                  ? 'bg-[var(--dd-success)] text-white'
                                  : status === 'F'
                                    ? 'bg-[var(--dd-danger)] text-white'
                                    : 'bg-[var(--dd-surface-alt)] text-[var(--dd-ink-subtle)]'
                              }`}>
                                {status || ''}
                              </div>
                            </td>
                          );
                        })}
                        <td className="border-r border-[var(--dd-border)] bg-[var(--dd-primary-soft)]/50 text-center">
                          <StatusBadge tone="primary"><span className="dd-tabular">{aluno.totalFaltas}</span></StatusBadge>
                        </td>
                        <td className="bg-[var(--dd-primary-soft)]/50 text-center">
                          <StatusBadge tone={aluno.avaliacao.alerta ? 'danger' : 'success'}>
                            <span className="dd-tabular">{aluno.avaliacao.frequenciaExibicao}</span>
                          </StatusBadge>
                        </td>
                        <td className="text-center text-xs font-semibold dd-tabular text-[var(--dd-ink-muted)]">
                          {aluno.avaliacao.ausenciaExibicao}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ÁREA DE IMPRESSÃO OFICIAL */}
      <div id="printable-relatorio" aria-hidden="true" style={{ display: 'none' }}>
        <style>{`
          ${PRINT_RELATORIO_MEDIA_CSS}
          #printable-relatorio .doc-container { padding: 0; font-family: Arial, sans-serif; color: black; }
          #printable-relatorio table { width: 100%; border-collapse: collapse; table-layout: fixed; }
          #printable-relatorio th, #printable-relatorio td { border: 1px solid black; padding: 4px; text-align: left; font-size: 8px; font-family: Arial, sans-serif; }
          #printable-relatorio .header-grid { width: 100%; border: 1px solid black; border-collapse: collapse; }
          #printable-relatorio .header-grid td { border: 1px solid black; padding: 2px 6px; }
          #printable-relatorio .label { font-size: 6px; text-transform: uppercase; font-weight: normal; margin-bottom: 1px; color: #333; }
          #printable-relatorio .value { font-size: 9px; font-weight: bold; text-transform: uppercase; }
          #printable-relatorio .title-bar { border: 1px solid black; border-top: none; padding: 6px; text-align: center; font-weight: bold; font-size: 14px; text-transform: uppercase; }
          #printable-relatorio .data-table { width: 100%; border-collapse: collapse; margin-top: 12px; border: 1px solid black; table-layout: fixed; }
          #printable-relatorio .data-table th, #printable-relatorio .data-table td { border: 1px solid black; font-size: 7px; text-align: center; padding: 2px 1px; vertical-align: middle; }
          #printable-relatorio .data-table th { background: #eee; font-weight: bold; }
          #printable-relatorio .data-table .col-num { width: 3%; }
          #printable-relatorio .data-table .col-aluno { width: 22%; }
          #printable-relatorio .data-table .col-meta { width: 5.5%; }
          #printable-relatorio .data-table .col-data {
            padding: 4px 0;
            font-size: 7px;
            font-variant-numeric: tabular-nums;
            letter-spacing: 0;
            white-space: nowrap;
            overflow: hidden;
            line-height: 1.05;
            vertical-align: bottom;
          }
          #printable-relatorio .data-table .col-data .date-label {
            display: inline-block;
            writing-mode: vertical-rl;
            transform: rotate(180deg);
            font-size: 7.5px;
            font-weight: bold;
            line-height: 1;
            padding: 2px 0;
          }
          #printable-relatorio .data-table .name-col { text-align: left; padding-left: 5px; font-size: 8px; font-weight: bold; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
          #printable-relatorio .status-circle { width: 11px; height: 11px; border: 1px solid #777; border-radius: 50%; margin: 0 auto; line-height: 10px; font-size: 6.5px; font-weight: bold; }
          #printable-relatorio .status-P { background: #e6fffa; color: #234e52; border-color: #38b2ac; }
          #printable-relatorio .status-F { background: #fff5f5; color: #742a2a; border-color: #e53e3e; }
          #printable-relatorio .signatures { margin-top: 0; padding-top: 16px; padding-bottom: 6px; display: flex; justify-content: space-around; break-inside: avoid; page-break-inside: avoid; }
          #printable-relatorio .sig-line { border-top: 1px solid black; width: 250px; text-align: center; padding-top: 4px; font-size: 8px; font-weight: bold; margin-top: 25px; }
        `}</style>

        <div className="doc-container">
          <table className="print-layout-table">
            <tbody>
              <tr>
                <td className="print-layout-cell">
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
          <div className="title-bar">
            RELATÓRIO DE FREQUÊNCIA
          </div>

          <table className="data-table">
            <colgroup>
              <col className="col-num" />
              <col className="col-aluno" />
              {colunasDatas.map(col => (
                <col
                  key={`col-${col}`}
                  style={{ width: `${Math.max(1.4, 61.5 / Math.max(colunasDatas.length, 1))}%` }}
                />
              ))}
              <col className="col-meta" />
              <col className="col-meta" />
              <col className="col-meta" />
            </colgroup>
            <thead>
              <tr>
                <th className="col-num">Nº</th>
                <th className="col-aluno">ALUNO</th>
                {colunasDatas.map(col => {
                  const [data] = col.split('|');
                  return (
                    <th key={col} className="col-data">
                      <span className="date-label">{formatarDiaMes(data)}</span>
                    </th>
                  );
                })}
                <th className="col-meta">FALTAS</th>
                <th className="col-meta">FREQ.</th>
                <th className="col-meta">AUSÊNCIA</th>
              </tr>
            </thead>
            <tbody>
              {alunosRelatorio.map((aluno, i) => (
                <tr key={aluno.id}>
                  <td>{String(i + 1).padStart(2, '0')}</td>
                  <td className="name-col">{aluno.nome.toUpperCase()}</td>
                  {colunasDatas.map(col => (
                    <td key={col} className="col-data">
                      <div className={`status-circle status-${aluno.frequencias[col]}`}>
                        {aluno.frequencias[col] || ''}
                      </div>
                    </td>
                  ))}
                  <td className="font-bold">{aluno.totalFaltas}</td>
                  <td className="font-bold">{aluno.avaliacao.frequenciaExibicao}</td>
                  <td className="font-bold">{aluno.avaliacao.ausenciaExibicao}</td>
                </tr>
              ))}
            </tbody>
          </table>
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
            <div>Folha de Registro Individual de Frequência - SEMED - Lábrea/AM</div>
          </div>
        </div>
      </div>
    </div>
  );
}
