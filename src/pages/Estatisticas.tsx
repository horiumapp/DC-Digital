import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Building2,
  CalendarDays,
  ClipboardCheck,
  FileBarChart,
  GraduationCap,
  Layers,
  Printer,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { APP_CONFIG } from '../config/appConfig';

type Totals = {
  escolas: number | null;
  turmas: number | null;
  alunos: number | null;
  usuarios: number | null;
  professores: number | null;
  turnos: Record<string, number>;
};

const initialTotals: Totals = {
  escolas: null,
  turmas: null,
  alunos: null,
  usuarios: null,
  professores: null,
  turnos: {},
};

export default function Estatisticas() {
  const { user } = useAuth();
  const [totals, setTotals] = useState<Totals>(initialTotals);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const [escolas, turmas, alunos, usuarios, professores] = await Promise.all([
      supabase.from('escolas').select('*', { count: 'exact', head: true }).eq('status', 'Ativa'),
      supabase.from('turmas').select('turno', { count: 'exact' }),
      supabase.from('alunos').select('id', { count: 'exact', head: true }),
      supabase.from('usuarios').select('*', { count: 'exact', head: true }),
      supabase.from('professores').select('id', { count: 'exact', head: true }),
    ]);

    const turnos: Record<string, number> = {};
    if (!turmas.error && Array.isArray(turmas.data)) {
      for (const row of turmas.data) {
        const key = (row as { turno?: string | null }).turno?.trim() || 'Não informado';
        turnos[key] = (turnos[key] || 0) + 1;
      }
    }

    setTotals({
      escolas: escolas.error ? null : escolas.count ?? 0,
      turmas: turmas.error ? null : turmas.count ?? 0,
      alunos: alunos.error ? null : alunos.count ?? 0,
      usuarios: usuarios.error ? null : usuarios.count ?? 0,
      professores: professores.error ? null : professores.count ?? 0,
      turnos,
    });
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const cards = [
    {
      label: 'Escolas ativas',
      value: totals.escolas,
      icon: Building2,
      detail: 'Unidades escolares em operação',
      tone: 'bg-[var(--dd-primary-soft)] text-[var(--dd-primary)]',
    },
    {
      label: 'Turmas ativas',
      value: totals.turmas,
      icon: GraduationCap,
      detail: `Ano letivo ${APP_CONFIG.YEAR}`,
      tone: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
    },
    {
      label: 'Estudantes',
      value: totals.alunos,
      icon: Users,
      detail: 'Matrículas visíveis no perfil',
      tone: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    },
    {
      label: 'Professores',
      value: totals.professores,
      icon: Layers,
      detail: 'Docentes vinculados',
      tone: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    },
  ];

  const totalTurmasTurno = Object.values(totals.turnos).reduce((acc, n) => acc + n, 0);
  const turnosList = Object.entries(totals.turnos).sort((a, b) => b[1] - a[1]);
  const mediaAlunosTurma =
    totals.alunos !== null && totals.turmas !== null && totals.turmas > 0
      ? Math.round((totals.alunos / totals.turmas) * 10) / 10
      : null;

  return (
    <div className="portal-page">
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <span className="portal-eyebrow">ACOMPANHAMENTO DA REDE · {APP_CONFIG.YEAR}</span>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--dd-ink)] mt-1">
            Painel administrativo
          </h1>
          <p className="mt-1 text-sm text-[var(--dd-ink-muted)]">
            Visão consolidada da estrutura escolar, distribuição de turmas e pendências de lançamento.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="dd-secondary-button"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Atualizar dados
          </button>
          <Link to="/administracao" className="portal-button">
            Gestão escolar <ArrowRight size={15} />
          </Link>
        </div>
      </header>

      {/* KPIs Principais */}
      <section aria-label="Indicadores da rede" className="grid grid-cols-2 gap-3 lg:grid-cols-4 mb-6">
        {cards.map(({ label, value, icon: Icon, detail, tone }) => (
          <article key={label} className="dd-card p-4 sm:p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-semibold text-[var(--dd-ink-muted)]">{label}</span>
              <span className={`h-8 w-8 rounded-lg grid place-items-center ${tone}`}>
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            {loading ? (
              <div className="h-8 w-20 dd-skeleton my-1" />
            ) : (
              <p className="text-2xl sm:text-3xl font-bold dd-tabular text-[var(--dd-ink)]">
                {value === null ? 'N/D' : value.toLocaleString('pt-BR')}
              </p>
            )}
            <p className="mt-1 text-[11px] text-[var(--dd-ink-muted)]">
              {value === null && !loading ? 'Indisponível para este perfil' : detail}
            </p>
          </article>
        ))}
      </section>

      {/* Grid Principal: Prioridades + Distribuição por Turno */}
      <section className="grid gap-5 lg:grid-cols-[1.35fr_1fr] mb-6">
        <article className="dd-card p-5 sm:p-6">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <span className="portal-eyebrow">MONITORAMENTO PEDAGÓGICO</span>
              <h2 className="text-lg font-bold text-[var(--dd-ink)] mt-0.5">Prioridades de lançamento</h2>
              <p className="mt-1 text-xs text-[var(--dd-ink-muted)]">
                Audite registros pendentes por escola, turma e componente curricular.
              </p>
            </div>
            <span className="h-9 w-9 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 grid place-items-center shrink-0">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </span>
          </div>

          <div className="space-y-2.5">
            <Link
              to="/pendencias-lancamento"
              className="group flex items-center justify-between rounded-xl border border-[var(--dd-border)] bg-[var(--dd-canvas)] p-4 transition-all hover:border-[var(--dd-primary)] hover:bg-[var(--dd-primary-soft)]"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <span className="h-9 w-9 rounded-lg bg-[var(--dd-surface)] border border-[var(--dd-border)] text-[var(--dd-primary)] grid place-items-center shrink-0">
                  <CalendarDays size={17} />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--dd-ink)]">Diário de classe</p>
                  <p className="text-xs text-[var(--dd-ink-muted)] truncate">
                    Conteúdos ministrados e lançamentos pendentes
                  </p>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-[var(--dd-ink-muted)] group-hover:text-[var(--dd-primary)] shrink-0" aria-hidden="true" />
            </Link>

            <Link
              to="/pendencias-frequencia"
              className="group flex items-center justify-between rounded-xl border border-[var(--dd-border)] bg-[var(--dd-canvas)] p-4 transition-all hover:border-[var(--dd-primary)] hover:bg-[var(--dd-primary-soft)]"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <span className="h-9 w-9 rounded-lg bg-[var(--dd-surface)] border border-[var(--dd-border)] text-emerald-600 dark:text-emerald-400 grid place-items-center shrink-0">
                  <ClipboardCheck size={17} />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--dd-ink)]">Frequência e BNCC</p>
                  <p className="text-xs text-[var(--dd-ink-muted)] truncate">
                    Chamadas não registradas e objetos de conhecimento
                  </p>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-[var(--dd-ink-muted)] group-hover:text-[var(--dd-primary)] shrink-0" aria-hidden="true" />
            </Link>
          </div>
        </article>

        {/* Distribuição Real por Turno + Resumo */}
        <article className="dd-card p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <span className="portal-eyebrow">ESTRUTURA OPERACIONAL</span>
            <h2 className="text-lg font-bold text-[var(--dd-ink)] mt-0.5">Turmas por turno</h2>
            <p className="mt-1 text-xs text-[var(--dd-ink-muted)]">
              Distribuição real das turmas cadastradas.
            </p>

            <div className="mt-4 space-y-3">
              {loading ? (
                <>
                  <div className="h-6 w-full dd-skeleton" />
                  <div className="h-6 w-4/5 dd-skeleton" />
                  <div className="h-6 w-3/5 dd-skeleton" />
                </>
              ) : turnosList.length > 0 ? (
                turnosList.map(([turnoName, count]) => {
                  const pct = totalTurmasTurno > 0 ? Math.round((count / totalTurmasTurno) * 100) : 0;
                  return (
                    <div key={turnoName}>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-semibold text-[var(--dd-ink)]">{turnoName}</span>
                        <span className="text-[var(--dd-ink-muted)] dd-tabular">
                          {count} turma{count !== 1 ? 's' : ''} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[var(--dd-surface-subtle)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--dd-primary)] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              ) : (
                <p className="text-xs text-[var(--dd-ink-muted)] py-4">
                  Nenhuma turma encontrada para exibir distribuição.
                </p>
              )}
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-[var(--dd-border)] grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg bg-[var(--dd-surface-subtle)] px-3 py-2">
              <span className="text-[var(--dd-ink-muted)] block">Média alunos/turma</span>
              <strong className="text-sm font-bold text-[var(--dd-ink)] dd-tabular">
                {loading ? '—' : mediaAlunosTurma !== null ? mediaAlunosTurma : 'N/D'}
              </strong>
            </div>
            <div className="rounded-lg bg-[var(--dd-surface-subtle)] px-3 py-2">
              <span className="text-[var(--dd-ink-muted)] block">Usuários cadastrados</span>
              <strong className="text-sm font-bold text-[var(--dd-ink)] dd-tabular">
                {loading ? '—' : totals.usuarios !== null ? totals.usuarios.toLocaleString('pt-BR') : 'N/D'}
              </strong>
            </div>
          </div>
        </article>
      </section>

      {/* Atalhos Rápidos de Gestão e Relatórios */}
      <section aria-label="Acesso rápido">
        <span className="portal-eyebrow mb-3">AÇÕES RÁPIDAS</span>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Link
            to="/administracao"
            className="dd-card p-4 flex items-center justify-between gap-3 hover:border-[var(--dd-border-strong)] transition-colors group"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="h-9 w-9 rounded-lg bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] grid place-items-center shrink-0">
                <Building2 size={17} />
              </span>
              <div className="min-w-0">
                <strong className="block text-sm font-semibold text-[var(--dd-ink)]">Cadastros</strong>
                <small className="block text-xs text-[var(--dd-ink-muted)] truncate">Escolas, turmas e alunos</small>
              </div>
            </div>
            <ArrowUpRight size={15} className="text-[var(--dd-ink-muted)] group-hover:text-[var(--dd-primary)] shrink-0" />
          </Link>

          <Link
            to="/relatorio-boletins"
            className="dd-card p-4 flex items-center justify-between gap-3 hover:border-[var(--dd-border-strong)] transition-colors group"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="h-9 w-9 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 grid place-items-center shrink-0">
                <Printer size={17} />
              </span>
              <div className="min-w-0">
                <strong className="block text-sm font-semibold text-[var(--dd-ink)]">Boletins</strong>
                <small className="block text-xs text-[var(--dd-ink-muted)] truncate">Emissão e impressão</small>
              </div>
            </div>
            <ArrowUpRight size={15} className="text-[var(--dd-ink-muted)] group-hover:text-[var(--dd-primary)] shrink-0" />
          </Link>

          <Link
            to="/relatorio-frequencia"
            className="dd-card p-4 flex items-center justify-between gap-3 hover:border-[var(--dd-border-strong)] transition-colors group"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="h-9 w-9 rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400 grid place-items-center shrink-0">
                <FileBarChart size={17} />
              </span>
              <div className="min-w-0">
                <strong className="block text-sm font-semibold text-[var(--dd-ink)]">Relatórios</strong>
                <small className="block text-xs text-[var(--dd-ink-muted)] truncate">Notas, médias e frequência</small>
              </div>
            </div>
            <ArrowUpRight size={15} className="text-[var(--dd-ink-muted)] group-hover:text-[var(--dd-primary)] shrink-0" />
          </Link>

          {user?.role === 'ADMIN' ? (
            <Link
              to="/curriculo"
              className="dd-card p-4 flex items-center justify-between gap-3 hover:border-[var(--dd-border-strong)] transition-colors group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="h-9 w-9 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 grid place-items-center shrink-0">
                  <Layers size={17} />
                </span>
                <div className="min-w-0">
                  <strong className="block text-sm font-semibold text-[var(--dd-ink)]">Currículo BNCC</strong>
                  <small className="block text-xs text-[var(--dd-ink-muted)] truncate">Habilidades e objetos</small>
                </div>
              </div>
              <ArrowUpRight size={15} className="text-[var(--dd-ink-muted)] group-hover:text-[var(--dd-primary)] shrink-0" />
            </Link>
          ) : (
            <Link
              to="/minha-privacidade"
              className="dd-card p-4 flex items-center justify-between gap-3 hover:border-[var(--dd-border-strong)] transition-colors group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="h-9 w-9 rounded-lg bg-slate-500/10 text-[var(--dd-ink-secondary)] grid place-items-center shrink-0">
                  <ShieldCheck size={17} />
                </span>
                <div className="min-w-0">
                  <strong className="block text-sm font-semibold text-[var(--dd-ink)]">Privacidade</strong>
                  <small className="block text-xs text-[var(--dd-ink-muted)] truncate">LGPD e segurança</small>
                </div>
              </div>
              <ArrowUpRight size={15} className="text-[var(--dd-ink-muted)] group-hover:text-[var(--dd-primary)] shrink-0" />
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}
