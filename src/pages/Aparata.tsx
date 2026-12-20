import { useState, useEffect, useCallback, useMemo } from 'react';
import { ArrowLeft, GraduationCap, Building2, Clock, BookOpen, Search, Eye, Unlock, AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTurma } from '../contexts/TurmaContext';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../components/common/Toast';
import * as OfflineTurmaService from '../services/turmaServiceOffline';
import { APP_CONFIG, getBimestreAtual } from '../config/appConfig';
import { AlertBanner, EmptyPanel, Modal, Skeleton, StatusBadge } from '../components/ui/UIPrimitives';
import { SolicitacoesReaberturaPanel } from '../components/SolicitacoesReaberturaPanel';
import { isReaberturaAtiva } from '../services/reaberturaService';

const PERIODOS = [
  { value: '1. BIMESTRE', label: '1. BIMESTRE' },
  { value: '2. BIMESTRE', label: '2. BIMESTRE' },
  { value: '3. BIMESTRE', label: '3. BIMESTRE' },
  { value: '4. BIMESTRE', label: '4. BIMESTRE' },
  { value: 'RECUPERAÇÃO', label: 'RECUPERAÇÃO' },
];

export default function Aparata() {
  const { turmaAtiva, salvarFechamento } = useTurma();
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();

  const isDocente = user?.role === 'PROFESSOR';
  const disciplinaProfessor = (isDocente && turmaAtiva?.componente && turmaAtiva.componente !== 'POLIVALENTE')
    ? turmaAtiva.componente
    : null;

  const [periodoSelecionado, setPeriodoSelecionado] = useState(() => getBimestreAtual()?.id || '4. BIMESTRE');
  const [disciplinaSelecionada, setDisciplinaSelecionada] = useState<string>(
    disciplinaProfessor || 'TODAS'
  );

  // Sincronizar disciplina caso a turma ativa ou alocação do professor mude
  useEffect(() => {
    if (disciplinaProfessor) {
      setDisciplinaSelecionada(disciplinaProfessor);
    }
  }, [disciplinaProfessor]);

  const disciplinaAlvo = disciplinaProfessor || disciplinaSelecionada;
  const [disciplinas, setDisciplinas] = useState<string[]>([]);
  const [fechamentosRaw, setFechamentosRaw] = useState<{ id?: string; bimestre: string; status: string; disciplina: string; data_fechamento?: string; created_at?: string; usuario_fechamento_id?: string }[]>([]);
  const [showDados, setShowDados] = useState(true);
  const [searchMovimentacao, setSearchMovimentacao] = useState('');
  const [loading, setLoading] = useState(false);

  // Modal de Reabertura
  const [isReabrirModalOpen, setIsReabrirModalOpen] = useState(false);
  const [tipoReabertura, setTipoReabertura] = useState<'ESPECIFICA' | 'TODAS'>('ESPECIFICA');
  const [disciplinaEscolhida, setDisciplinaEscolhida] = useState<string>('');
  const [reabrindo, setReabrindo] = useState(false);

  const rawTurmaId = turmaAtiva?.id ? turmaAtiva.id.toString().split('||')[0] : '';

  const carregarDadosTurma = useCallback(async () => {
    if (!rawTurmaId) return;
    try {
      setLoading(true);
      const [discs, fechs] = await Promise.all([
        OfflineTurmaService.fetchDisciplinasDaTurma(rawTurmaId),
        OfflineTurmaService.fetchFechamentosRaw(rawTurmaId)
      ]);
      setDisciplinas(discs);
      setFechamentosRaw(fechs);
    } catch (err) {
      console.error('Erro ao carregar dados de aparata:', err);
    } finally {
      setLoading(false);
    }
  }, [rawTurmaId]);

  useEffect(() => {
    carregarDadosTurma();
  }, [carregarDadosTurma]);

  // Permissão de reabertura (ADMIN/GESTOR_SEMEC da rede ou GESTOR/SECRETARIO da mesma escola)
  const canReabrir =
    user?.role === 'ADMIN' ||
    user?.role === 'GESTOR_SEMEC' ||
    ((user?.role === 'GESTOR' || user?.role === 'SECRETARIO') &&
      Boolean(user?.escola_id && turmaAtiva?.escola_id && user.escola_id === turmaAtiva.escola_id));

  // Fechamentos do período selecionado
  const fechamentosDoPeriodo = useMemo(() => {
    return fechamentosRaw.filter(
      f => f.bimestre === periodoSelecionado && f.status === 'FECHADO' && !isReaberturaAtiva((f as { reaberto_ate?: string | null }).reaberto_ate)
    );
  }, [fechamentosRaw, periodoSelecionado]);

  const reabertoAteSelecionado = useMemo(() => {
    const match = fechamentosRaw.find(
      (f) =>
        f.bimestre === periodoSelecionado &&
        (disciplinaAlvo === 'TODAS' || f.disciplina === disciplinaAlvo) &&
        isReaberturaAtiva((f as { reaberto_ate?: string | null }).reaberto_ate)
    ) as { reaberto_ate?: string | null } | undefined;
    return match?.reaberto_ate ?? null;
  }, [fechamentosRaw, periodoSelecionado, disciplinaAlvo]);

  const disciplinasFechadasNoPeriodo = useMemo(() => {
    return fechamentosDoPeriodo.map(f => f.disciplina);
  }, [fechamentosDoPeriodo]);

  // Se a turma inteira ou alguma disciplina está fechada
  const isPeriodoFechadoGeral = disciplinasFechadasNoPeriodo.length > 0;

  // Situação para a disciplina atualmente selecionada
  const isDisciplinaSelecionadaFechada = useMemo(() => {
    if (disciplinaAlvo === 'TODAS') {
      return isPeriodoFechadoGeral;
    }
    return disciplinasFechadasNoPeriodo.includes(disciplinaAlvo);
  }, [disciplinaAlvo, isPeriodoFechadoGeral, disciplinasFechadasNoPeriodo]);

  // Sincronizar disciplina escolhida no modal quando abre
  useEffect(() => {
    if (disciplinasFechadasNoPeriodo.length > 0) {
      if (disciplinaAlvo !== 'TODAS' && disciplinasFechadasNoPeriodo.includes(disciplinaAlvo)) {
        setDisciplinaEscolhida(disciplinaAlvo);
      } else {
        setDisciplinaEscolhida(disciplinasFechadasNoPeriodo[0]);
      }
    } else if (disciplinas.length > 0) {
      setDisciplinaEscolhida(disciplinaProfessor || disciplinas[0]);
    }
  }, [disciplinasFechadasNoPeriodo, disciplinaAlvo, disciplinaProfessor, disciplinas]);

  const handleExibir = () => {
    setShowDados(true);
  };

  const handleConfirmarReabertura = async () => {
    if (!turmaAtiva) return;
    setReabrindo(true);
    try {
      const escopo = tipoReabertura === 'TODAS' ? 'TODAS' : disciplinaEscolhida;
      const gravado = await salvarFechamento(periodoSelecionado, 'ABERTO', escopo);
      if (!gravado) return;
      showSuccess(
        tipoReabertura === 'TODAS'
          ? `Todas as disciplinas do ${periodoSelecionado} foram reabertas com sucesso!`
          : `A disciplina ${disciplinaEscolhida} foi reaberta com sucesso no ${periodoSelecionado}!`
      );
      setIsReabrirModalOpen(false);
      await carregarDadosTurma();
    } catch (err) {
      console.error('Erro ao reabrir aparata:', err);
      showError('Não foi possível reabrir a aparata. Tente novamente.');
    } finally {
      setReabrindo(false);
    }
  };

  // Movimentações reais da aparata
  const movimentacoes = useMemo(() => {
    if (!showDados) return [];

    const filtrados = fechamentosRaw.filter(f => {
      if (f.bimestre !== periodoSelecionado) return false;
      if (disciplinaAlvo && disciplinaAlvo !== 'TODAS' && f.disciplina !== disciplinaAlvo) {
        return false;
      }
      return true;
    });

    if (filtrados.length === 0) {
      return [];
    }

    return filtrados.map((f, idx) => ({
      seq: idx + 1,
      data: (f.data_fechamento || f.created_at) ? new Date(f.data_fechamento || f.created_at!).toLocaleDateString('pt-BR') : new Date().toLocaleDateString('pt-BR'),
      operacao: f.status === 'FECHADO' ? 'FECHAMENTO' : 'ABERTURA',
      componente: f.disciplina,
      usuario: user?.name?.toUpperCase() || 'SECRETARIA',
    }));
  }, [showDados, fechamentosRaw, periodoSelecionado, disciplinaAlvo, user?.name]);

  const movimentacoesFiltradas = movimentacoes.filter(m =>
    searchMovimentacao === '' ||
    m.operacao.toLowerCase().includes(searchMovimentacao.toLowerCase()) ||
    m.componente.toLowerCase().includes(searchMovimentacao.toLowerCase()) ||
    m.usuario.toLowerCase().includes(searchMovimentacao.toLowerCase()) ||
    m.data.includes(searchMovimentacao)
  );

  if (!turmaAtiva) {
    return (
      <div className="portal-data-module flex min-h-[60vh] items-center justify-center p-6">
        <div className="dd-card w-full max-w-md p-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)]">
            <BookOpen className="h-7 w-7" />
          </div>
          <h2 className="mb-2 text-lg font-semibold text-[var(--dd-ink)]">Nenhuma turma selecionada</h2>
          <p className="mb-6 text-sm text-[var(--dd-ink-muted)]">Por favor, volte e selecione uma turma.</p>
          <Link to="/administracao" className="dd-btn-primary h-10 w-full gap-2 px-5 text-sm">
            <ArrowLeft className="h-4 w-4" />
            Voltar ao painel
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-[family-name:var(--font-display)] text-lg font-semibold text-[var(--dd-ink)] sm:text-xl">
            Aparatas da turma
          </h2>
          <p className="text-xs text-[var(--dd-ink-muted)]">
            Consulte a situação dos períodos, fechamentos e movimentações do diário.
          </p>
        </div>
        <StatusBadge tone="success">Ano: {APP_CONFIG.YEAR}</StatusBadge>
      </div>

      {/* Main Info Card */}
      <div className="dd-card space-y-6 p-5 sm:p-6">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex items-center gap-3 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-3.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)]">
              <GraduationCap className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--dd-ink-subtle)]">Turma / Fase</p>
              <p className="truncate text-sm font-semibold text-[var(--dd-ink)]" title={turmaAtiva.fase}>
                {turmaAtiva.fase}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-3.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)]">
              <Building2 className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--dd-ink-subtle)]">Escola</p>
              <p className="truncate text-sm font-semibold text-[var(--dd-ink)]">{turmaAtiva.escola}</p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-3.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)]">
              <Clock className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--dd-ink-subtle)]">Turno</p>
              <p className="truncate text-sm font-semibold text-[var(--dd-ink)]">{turmaAtiva.turno}</p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-3.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)]">
              <BookOpen className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--dd-ink-subtle)]">Componente atual</p>
              <p className="truncate text-sm font-semibold text-[var(--dd-ink)]">
                {disciplinaAlvo === 'TODAS' ? 'Todas as disciplinas' : disciplinaAlvo}
              </p>
            </div>
          </div>
        </div>

        {/* Filtros: Seletor de Período e Componente Curricular */}
        <div className="border-t border-[var(--dd-border)] pt-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
            <div className="w-full sm:w-56">
              <label htmlFor="periodo-select" className="mb-1.5 block text-xs font-medium text-[var(--dd-ink-muted)]">
                Período
              </label>
              <select
                id="periodo-select"
                value={periodoSelecionado}
                onChange={(e) => { setPeriodoSelecionado(e.target.value); }}
                className="dd-select h-10 text-sm font-medium"
              >
                {PERIODOS.map(p => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </select>
            </div>

            <div className="w-full sm:min-w-[260px] sm:flex-1 sm:max-w-sm">
              <label htmlFor="componente-curricular-select" className="mb-1.5 block text-xs font-medium text-[var(--dd-ink-muted)]">
                Componente Curricular
              </label>
              <select
                id="componente-curricular-select"
                value={disciplinaAlvo}
                onChange={(e) => { setDisciplinaSelecionada(e.target.value); }}
                disabled={Boolean(disciplinaProfessor)}
                className="dd-select h-10 text-sm font-medium"
              >
                {disciplinaProfessor ? (
                  <option value={disciplinaProfessor}>{disciplinaProfessor}</option>
                ) : (
                  <>
                    <option value="TODAS">TODAS AS DISCIPLINAS</option>
                    {disciplinas.map(d => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </>
                )}
              </select>
            </div>

            <button
              type="button"
              onClick={handleExibir}
              className="dd-btn-primary h-10 px-6 text-sm"
            >
              Exibir
            </button>
          </div>
        </div>

        {/* Área de conteúdo */}
        <div className="pt-1">
          {loading ? (
            <div className="space-y-3 py-4">
              <Skeleton className="h-10 w-full rounded-xl" />
              <Skeleton className="h-32 w-full rounded-xl" />
            </div>
          ) : !showDados ? (
            <EmptyPanel
              icon={<BookOpen className="h-5 w-5" />}
              title="Selecione um período"
              description="Escolha o período e o componente acima para exibir as aparas."
            />
          ) : (
            <div className="space-y-6">
              <div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="text-base font-semibold text-[var(--dd-ink)]">Dados da aparata</h3>
                    <StatusBadge tone={isDisciplinaSelecionadaFechada ? 'danger' : 'success'}>
                      {disciplinaAlvo === 'TODAS'
                        ? (isPeriodoFechadoGeral
                            ? `FECHADO (${disciplinasFechadasNoPeriodo.length} de ${disciplinas.length} disciplinas)`
                            : 'ABERTO')
                        : (isDisciplinaSelecionadaFechada ? 'FECHADO' : 'ABERTO')
                      }
                    </StatusBadge>
                  </div>

                  {canReabrir && isPeriodoFechadoGeral && (
                    <button
                      type="button"
                      onClick={() => setIsReabrirModalOpen(true)}
                      className="dd-btn-secondary h-9 gap-2 border-[var(--dd-success)]/40 bg-[var(--dd-success-soft)] px-4 text-xs text-[var(--dd-success)]"
                    >
                      <Unlock className="h-3.5 w-3.5" />
                      Reabrir aparata
                    </button>
                  )}
                </div>

                <div className="mb-4">
                  <SolicitacoesReaberturaPanel
                    turmaId={rawTurmaId}
                    disciplina={disciplinaAlvo}
                    periodo={periodoSelecionado}
                    isFechado={isDisciplinaSelecionadaFechada}
                    reabertoAteAtual={reabertoAteSelecionado}
                    canGerenciar={canReabrir}
                    userId={user?.id}
                    onUpdated={() => { void carregarDadosTurma(); }}
                    onNotify={{ showSuccess, showError }}
                  />
                </div>

                <div className="dd-table-wrap">
                  <div className="overflow-x-auto">
                    <table className="dd-table w-full text-left text-sm">
                      <thead>
                        <tr>
                          <th>Período</th>
                          <th>Componente</th>
                          <th>Situação</th>
                          <th>Turma</th>
                          <th className="text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody>
                        {disciplinaAlvo === 'TODAS' ? (
                          disciplinas.map(disc => {
                            const fechado = disciplinasFechadasNoPeriodo.includes(disc);
                            return (
                              <tr key={disc}>
                                <td className="font-medium text-[var(--dd-ink)]">{periodoSelecionado}</td>
                                <td className="font-semibold text-[var(--dd-ink)]">{disc}</td>
                                <td>
                                  <StatusBadge tone={fechado ? 'danger' : 'success'}>
                                    {fechado ? 'FECHADO' : 'ABERTO'}
                                  </StatusBadge>
                                </td>
                                <td className="text-[var(--dd-ink-muted)]">{turmaAtiva.fase} - {turmaAtiva.turno.toUpperCase()}</td>
                                <td className="text-right">
                                  <Link
                                    to={`/aparata-detalhes?periodo=${encodeURIComponent(periodoSelecionado)}&disciplina=${encodeURIComponent(disc)}`}
                                    className="dd-btn-primary inline-flex h-8 gap-1.5 px-3 text-xs"
                                  >
                                    <Eye className="h-3.5 w-3.5" />
                                    Detalhes
                                  </Link>
                                </td>
                              </tr>
                            );
                          })
                        ) : (
                          <tr>
                            <td className="font-medium text-[var(--dd-ink)]">{periodoSelecionado}</td>
                            <td className="font-semibold text-[var(--dd-ink)]">{disciplinaAlvo}</td>
                            <td>
                              <StatusBadge tone={isDisciplinaSelecionadaFechada ? 'danger' : 'success'}>
                                {isDisciplinaSelecionadaFechada ? 'FECHADO' : 'ABERTO'}
                              </StatusBadge>
                            </td>
                            <td className="text-[var(--dd-ink-muted)]">{turmaAtiva.fase} - {turmaAtiva.turno.toUpperCase()}</td>
                            <td className="text-right">
                              <Link
                                to={`/aparata-detalhes?periodo=${encodeURIComponent(periodoSelecionado)}&disciplina=${encodeURIComponent(disciplinaAlvo)}`}
                                className="dd-btn-primary inline-flex h-8 gap-1.5 px-3 text-xs"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                Detalhes
                              </Link>
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div>
                <h3 className="mb-3 text-base font-semibold text-[var(--dd-ink)]">Movimentações da Aparata</h3>

                <div className="relative mb-3">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
                  <input
                    type="text"
                    placeholder="Pesquisar registros..."
                    value={searchMovimentacao}
                    onChange={(e) => setSearchMovimentacao(e.target.value)}
                    className="dd-input h-10 pl-9 text-sm"
                  />
                </div>

                <div className="dd-table-wrap">
                  <div className="overflow-x-auto">
                    <table className="dd-table w-full text-left text-sm">
                      <thead>
                        <tr>
                          <th>Seq</th>
                          <th>Data</th>
                          <th>Operação</th>
                          <th>Componente</th>
                          <th>Usuário</th>
                          <th className="text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody>
                        {movimentacoesFiltradas.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-6 text-center text-sm text-[var(--dd-ink-muted)]">
                              {searchMovimentacao ? (
                                'Nenhum registro encontrado na busca.'
                              ) : (disciplinaAlvo !== 'TODAS' ? isDisciplinaSelecionadaFechada : isPeriodoFechadoGeral) ? (
                                'Nenhuma movimentação registrada.'
                              ) : (
                                'Nenhum fechamento registrado para este período (Aparata aberta).'
                              )}
                            </td>
                          </tr>
                        ) : movimentacoesFiltradas.map((mov) => (
                          <tr key={mov.seq}>
                            <td className="font-semibold dd-tabular text-[var(--dd-primary)]">{String(mov.seq).padStart(2, '0')}</td>
                            <td className="font-medium dd-tabular text-[var(--dd-ink)]">{mov.data}</td>
                            <td>
                              <StatusBadge tone="danger">{mov.operacao}</StatusBadge>
                            </td>
                            <td className="font-semibold text-[var(--dd-ink)]">{mov.componente}</td>
                            <td className="text-[var(--dd-ink-muted)]">{mov.usuario}</td>
                            <td className="text-right">
                              <Link
                                to={`/aparata-detalhes?periodo=${encodeURIComponent(periodoSelecionado)}&disciplina=${encodeURIComponent(mov.componente)}`}
                                className="dd-btn-primary inline-flex h-8 gap-1.5 px-3 text-xs"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                Detalhes
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <Modal
        isOpen={isReabrirModalOpen}
        onClose={() => !reabrindo && setIsReabrirModalOpen(false)}
        title="Reabrir Aparata Fechada"
        description={`${turmaAtiva.fase} · ${periodoSelecionado}`}
        icon={<Unlock className="h-5 w-5" />}
        size="md"
        footer={
          <div className="flex w-full items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setIsReabrirModalOpen(false)}
              disabled={reabrindo}
              className="dd-btn-secondary h-9 px-4 text-xs"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmarReabertura}
              disabled={reabrindo}
              className="dd-btn-primary h-9 px-5 text-xs"
            >
              {reabrindo ? 'Reabrindo...' : 'Confirmar e Reabrir'}
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-sm">
          <p className="text-[var(--dd-ink-muted)]">
            Selecione o escopo da reabertura para permitir novos lançamentos e correções:
          </p>

          <label
            className={`flex cursor-pointer flex-col gap-2 rounded-xl border p-3.5 transition-colors ${
              tipoReabertura === 'ESPECIFICA'
                ? 'border-[var(--dd-primary)] bg-[var(--dd-primary-soft)]'
                : 'border-[var(--dd-border)] hover:border-[var(--dd-border-strong)]'
            }`}
          >
            <div className="flex items-start gap-3">
              <input
                type="radio"
                name="tipoReabertura"
                value="ESPECIFICA"
                checked={tipoReabertura === 'ESPECIFICA'}
                onChange={() => setTipoReabertura('ESPECIFICA')}
                className="mt-1 h-4 w-4 text-[var(--dd-primary)]"
              />
              <div>
                <span className="font-semibold text-[var(--dd-ink)]">Apenas uma disciplina específica (Recomendado)</span>
                <p className="text-xs text-[var(--dd-ink-muted)]">
                  Reabre apenas a disciplina selecionada, mantendo as demais travadas com segurança.
                </p>
              </div>
            </div>

            {tipoReabertura === 'ESPECIFICA' && (
              <div className="ml-7 mt-1">
                <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">
                  Qual disciplina deseja reabrir?
                </label>
                <select
                  value={disciplinaEscolhida}
                  onChange={(e) => setDisciplinaEscolhida(e.target.value)}
                  className="dd-select h-9 text-sm"
                >
                  {disciplinasFechadasNoPeriodo.length > 0 ? (
                    disciplinasFechadasNoPeriodo.map(d => (
                      <option key={d} value={d}>{d} (FECHADO)</option>
                    ))
                  ) : (
                    disciplinas.map(d => (
                      <option key={d} value={d}>{d}</option>
                    ))
                  )}
                </select>
              </div>
            )}
          </label>

          <label
            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors ${
              tipoReabertura === 'TODAS'
                ? 'border-[var(--dd-warning)] bg-[var(--dd-warning-soft)]'
                : 'border-[var(--dd-border)] hover:border-[var(--dd-border-strong)]'
            }`}
          >
            <input
              type="radio"
              name="tipoReabertura"
              value="TODAS"
              checked={tipoReabertura === 'TODAS'}
              onChange={() => setTipoReabertura('TODAS')}
              className="mt-1 h-4 w-4 text-[var(--dd-warning)]"
            />
            <div>
              <span className="font-semibold text-[var(--dd-ink)]">Todas as disciplinas da turma</span>
              <p className="text-xs text-[var(--dd-ink-muted)]">
                Reabrirá todos os componentes curriculares desta turma no {periodoSelecionado}.
              </p>
            </div>
          </label>

          <AlertBanner tone="warning">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Ao reabrir, os professores poderão retificar notas, faltas e conteúdos ministrados até que a aparata seja novamente fechada.
              </span>
            </div>
          </AlertBanner>
        </div>
      </Modal>
    </div>
  );
}
