import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  BookOpen,
  Search,
  LayoutGrid,
  List,
  Building2,
  ArrowRight,
  GraduationCap,
  Star,
  CalendarDays,
  ClipboardCheck,
  FileBarChart,
  Layers,
  Clock,
  Users,
} from 'lucide-react';
import type { Turma } from '../../contexts/TurmaContext';

/** `full` = logo horizontal (login/entrada); `mark` = ícone + wordmark (menu/chrome). */
export function PortalBrand({ variant = 'mark' }: { variant?: 'mark' | 'full' }) {
  if (variant === 'full') {
    return (
      <span className="portal-brand portal-brand-full">
        <img
          src="/brand/dc-digital-logo.svg"
          alt="DC Digital — Educação em Movimento"
          className="portal-brand-logo"
          width={280}
          height={65}
          decoding="async"
        />
      </span>
    );
  }

  return (
    <span className="portal-brand">
      <span className="portal-brand-mark" aria-hidden="true">
        <img src="/brand/dc-digital-icon.svg" alt="" width={36} height={36} decoding="async" />
      </span>
      <span className="portal-brand-copy">
        <span className="portal-brand-name">
          DC <span className="portal-brand-light">Digital</span>
        </span>
        <small>EDUCAÇÃO EM MOVIMENTO</small>
      </span>
    </span>
  );
}

export function PageHeading({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="portal-page-heading">
      <div>
        <span className="portal-eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="portal-heading-actions">{actions}</div>}
    </header>
  );
}

export function Metric({
  label,
  value,
  detail,
  tone = 'violet',
}: {
  label: string;
  value: ReactNode;
  detail: string;
  tone?: string;
}) {
  const percent =
    typeof value === 'string' && /^\d+(\.\d+)?%$/.test(value)
      ? Math.min(100, Math.max(0, parseFloat(value)))
      : null;

  return (
    <article className={`portal-metric tone-${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
      {percent !== null && (
        <div
          className="portal-metric-track"
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <i style={{ width: `${percent}%` }} />
        </div>
      )}
    </article>
  );
}

export function EmptyState({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="portal-empty">
      <span>
        <GraduationCap size={28} />
      </span>
      <h2>{title}</h2>
      <p>{description}</p>
      {children}
    </div>
  );
}

interface ClassWorkspaceProps {
  name: string;
  year: number;
  school: string;
  classes: Turma[];
  search: string;
  onSearch: (value: string) => void;
  view: 'cards' | 'table';
  onView: (view: 'cards' | 'table') => void;
  onOpen: (turma: Turma) => void;
  schoolAction?: ReactNode;
  activeClass?: Turma | null;
  preferenceKey?: string;
}

function FavoriteButton({
  turma,
  selected,
  onToggle,
}: {
  turma: Turma;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      aria-pressed={selected}
      aria-label={`${selected ? 'Remover dos favoritos' : 'Favoritar'} ${turma.fase}, ${turma.componente}`}
      title={selected ? 'Remover dos favoritos' : 'Favoritar turma'}
      className={`h-8 w-8 rounded-lg grid place-items-center border transition-colors ${
        selected
          ? 'bg-amber-50 border-amber-200 text-amber-500 dark:bg-amber-500/15 dark:border-amber-500/30 dark:text-amber-400'
          : 'bg-[var(--dd-surface)] border-[var(--dd-border)] text-[var(--dd-ink-muted)] hover:text-[var(--dd-ink)]'
      }`}
    >
      <Star size={15} fill={selected ? 'currentColor' : 'none'} />
    </button>
  );
}

export function ClassWorkspace({
  name,
  year,
  school,
  classes,
  search,
  onSearch,
  view,
  onView,
  onOpen,
  schoolAction,
  activeClass,
  preferenceKey = 'default',
}: ClassWorkspaceProps) {
  const storageKey = `dc-portal-favorites:${preferenceKey}:${year}`;
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
      return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  });
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [turn, setTurn] = useState('all');

  const turns = [...new Set(classes.map((t) => t.turno).filter(Boolean))];
  const visible = classes.filter(
    (t) => (turn === 'all' || t.turno === turn) && (!onlyFavorites || favorites.includes(t.id))
  );
  const active = activeClass && classes.find((t) => t.id === activeClass.id);

  const toggleFavorite = (id: string) => {
    const next = favorites.includes(id) ? favorites.filter((value) => value !== id) : [...favorites, id];
    setFavorites(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  };

  const resetFilters = () => {
    setTurn('all');
    setOnlyFavorites(false);
    onSearch('');
  };

  const uniqueComponentes = new Set(classes.map((c) => c.componente)).size;

  return (
    <div className="portal-page portal-classes">
      <PageHeading
        eyebrow={`PAINEL DO PROFESSOR · ${year}`}
        title={`Olá, ${name.split(' ')[0]}`}
        description="Acompanhe suas turmas, retome o diário de classe ou lance frequências e notas."
        actions={schoolAction}
      />

      {/* Resumo Operacional + Retomar Turma */}
      <section className="grid gap-4 lg:grid-cols-[1.5fr_1fr] mb-6" aria-label="Resumo do professor">
        <div className="dd-card p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="portal-pill mb-2">
                <span className="portal-dot" />
                Unidade ativa
              </span>
              <h2 className="text-lg font-bold text-[var(--dd-ink)] flex items-center gap-2 mt-1">
                <Building2 size={18} className="text-[var(--dd-primary)] shrink-0" />
                <span className="truncate">{school}</span>
              </h2>
              <p className="text-xs text-[var(--dd-ink-muted)] mt-1">
                Selecione uma turma abaixo para abrir o calendário letivo, frequência e avaliações.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 pt-3 border-t border-[var(--dd-border)]">
            <div className="rounded-xl bg-[var(--dd-surface-subtle)] px-3 py-2.5">
              <span className="text-[11px] font-medium text-[var(--dd-ink-muted)] flex items-center gap-1">
                <Users size={12} /> Turmas
              </span>
              <strong className="block text-lg font-bold text-[var(--dd-ink)] dd-tabular mt-0.5">
                {classes.length}
              </strong>
            </div>
            <div className="rounded-xl bg-[var(--dd-surface-subtle)] px-3 py-2.5">
              <span className="text-[11px] font-medium text-[var(--dd-ink-muted)] flex items-center gap-1">
                <Layers size={12} /> Componentes
              </span>
              <strong className="block text-lg font-bold text-[var(--dd-ink)] dd-tabular mt-0.5">
                {uniqueComponentes}
              </strong>
            </div>
            <div className="rounded-xl bg-[var(--dd-surface-subtle)] px-3 py-2.5">
              <span className="text-[11px] font-medium text-[var(--dd-ink-muted)] flex items-center gap-1">
                <Star size={12} /> Favoritas
              </span>
              <strong className="block text-lg font-bold text-[var(--dd-ink)] dd-tabular mt-0.5">
                {favorites.filter((id) => classes.some((c) => c.id === id)).length}
              </strong>
            </div>
          </div>
        </div>

        <div className="dd-card p-5 flex flex-col justify-between bg-gradient-to-br from-[var(--dd-surface)] to-[var(--dd-primary-soft)]">
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="portal-eyebrow">{active ? 'RETOMAR ATIVIDADE' : 'INÍCIO RÁPIDO'}</span>
              <span className="h-8 w-8 rounded-lg bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] grid place-items-center">
                <CalendarDays size={16} />
              </span>
            </div>
            <h3 className="text-lg font-bold text-[var(--dd-ink)]">
              {active ? active.fase || active.ensino : 'Seu diário de classe'}
            </h3>
            <p className="text-xs text-[var(--dd-ink-muted)] mt-1">
              {active
                ? `${active.componente} · Turno ${active.turno}`
                : 'Frequência, conteúdos ministrados e avaliações integrados.'}
            </p>
          </div>
          <div className="mt-4">
            {active ? (
              <button type="button" className="portal-button w-full" onClick={() => onOpen(active)}>
                Abrir diário da turma <ArrowRight size={16} />
              </button>
            ) : (
              <a className="portal-button w-full" href="#minhas-turmas">
                Escolher turma <ArrowRight size={16} />
              </a>
            )}
          </div>
        </div>
      </section>

      {/* Ações Rápidas */}
      <nav className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-7" aria-label="Atalhos do professor">
        <Link
          to="/frequencia"
          className="dd-card p-4 flex items-center gap-3.5 hover:border-[var(--dd-border-strong)] transition-colors group"
        >
          <span className="h-10 w-10 rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] grid place-items-center shrink-0">
            <ClipboardCheck size={19} />
          </span>
          <div className="min-w-0 flex-1">
            <strong className="block text-sm font-semibold text-[var(--dd-ink)]">Registrar aula</strong>
            <small className="block text-xs text-[var(--dd-ink-muted)]">Chamada, conteúdo e notas</small>
          </div>
          <ArrowUpRight size={16} className="text-[var(--dd-ink-muted)] group-hover:text-[var(--dd-primary)] transition-colors" />
        </Link>

        <Link
          to="/relatorio-frequencia"
          className="dd-card p-4 flex items-center gap-3.5 hover:border-[var(--dd-border-strong)] transition-colors group"
        >
          <span className="h-10 w-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 grid place-items-center shrink-0">
            <FileBarChart size={19} />
          </span>
          <div className="min-w-0 flex-1">
            <strong className="block text-sm font-semibold text-[var(--dd-ink)]">Relatório de frequência</strong>
            <small className="block text-xs text-[var(--dd-ink-muted)]">Presenças e faltas da turma</small>
          </div>
          <ArrowUpRight size={16} className="text-[var(--dd-ink-muted)] group-hover:text-[var(--dd-primary)] transition-colors" />
        </Link>

        <Link
          to="/relatorio-notas"
          className="dd-card p-4 flex items-center gap-3.5 hover:border-[var(--dd-border-strong)] transition-colors group"
        >
          <span className="h-10 w-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 grid place-items-center shrink-0">
            <GraduationCap size={19} />
          </span>
          <div className="min-w-0 flex-1">
            <strong className="block text-sm font-semibold text-[var(--dd-ink)]">Consultar notas</strong>
            <small className="block text-xs text-[var(--dd-ink-muted)]">Resultados das avaliações</small>
          </div>
          <ArrowUpRight size={16} className="text-[var(--dd-ink-muted)] group-hover:text-[var(--dd-primary)] transition-colors" />
        </Link>
      </nav>

      {/* Lista / Grade de Turmas */}
      <section id="minhas-turmas" className="portal-class-section">
        <div className="portal-section-toolbar">
          <div>
            <span className="portal-eyebrow">TURMAS VINCULADAS</span>
            <h2>
              Minhas turmas <span>{visible.length}</span>
            </h2>
          </div>

          <div className="portal-toolbar-controls">
            <label className="portal-search">
              <Search size={16} />
              <input
                value={search}
                onChange={(e) => onSearch(e.target.value)}
                placeholder="Buscar turma ou componente…"
                aria-label="Buscar turmas"
              />
            </label>
            <div className="portal-segment" role="group" aria-label="Modo de visualização das turmas">
              <button
                type="button"
                aria-label="Visualizar em cartões"
                title="Visualizar em cartões"
                aria-pressed={view === 'cards'}
                onClick={() => onView('cards')}
                className="relative group/view"
              >
                <LayoutGrid size={16} />
                <span className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-900 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity duration-150 group-hover/view:opacity-100 group-focus-visible/view:opacity-100 z-20">
                  Visualizar em cartões
                </span>
              </button>
              <button
                type="button"
                aria-label="Visualizar em lista"
                title="Visualizar em lista"
                aria-pressed={view === 'table'}
                onClick={() => onView('table')}
                className="relative group/view"
              >
                <List size={16} />
                <span className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-900 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity duration-150 group-hover/view:opacity-100 group-focus-visible/view:opacity-100 z-20">
                  Visualizar em lista
                </span>
              </button>
            </div>
          </div>
        </div>

        <div className="portal-course-filters">
          <div className="portal-filter-pills">
            <button type="button" aria-pressed={!onlyFavorites} onClick={() => setOnlyFavorites(false)}>
              Todas as turmas
            </button>
            <button type="button" aria-pressed={onlyFavorites} onClick={() => setOnlyFavorites(true)}>
              <Star size={14} /> Favoritas
            </button>
          </div>
          <label>
            Turno
            <select aria-label="Filtrar turmas por turno" value={turn} onChange={(e) => setTurn(e.target.value)}>
              <option value="all">Todos os turnos</option>
              {turns.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          {(onlyFavorites || turn !== 'all' || search) && (
            <button type="button" className="portal-text-button" onClick={resetFilters}>
              Limpar filtros
            </button>
          )}
        </div>

        {visible.length ? (
          <div className={`portal-course-collection ${view === 'table' ? 'is-list' : ''}`}>
            {visible.map((turma, index) => {
              const tone = ['violet', 'apricot', 'mint', 'sky'][index % 4];
              const isFavorite = favorites.includes(turma.id);
              const isActive = active?.id === turma.id;

              if (view === 'table') {
                return (
                  <article
                    key={turma.id}
                    className={`portal-course tone-${tone} px-4 py-3 sm:px-5 gap-3 sm:gap-4`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <span
                        className="h-10 w-10 rounded-xl grid place-items-center shrink-0 font-bold text-xs"
                        style={{ background: 'var(--tone-bg)', color: 'var(--tone-ink)' }}
                      >
                        <BookOpen size={17} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => onOpen(turma)}
                            className="text-sm font-bold text-[var(--dd-ink)] hover:text-[var(--dd-primary)] text-left"
                          >
                            {turma.fase || turma.ensino}
                          </button>
                          <span
                            className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold"
                            style={{ background: 'var(--tone-bg)', color: 'var(--tone-ink)' }}
                          >
                            {turma.componente}
                          </span>
                          {isActive && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--dd-primary-soft)] text-[var(--dd-primary)]">
                              Ativa
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[var(--dd-ink-muted)] mt-0.5 truncate">
                          {turma.ensino} · {turma.turno}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 shrink-0">
                      <FavoriteButton turma={turma} selected={isFavorite} onToggle={() => toggleFavorite(turma.id)} />
                      <button
                        type="button"
                        onClick={() => onOpen(turma)}
                        aria-label={`Abrir diário de ${turma.fase}, ${turma.componente}`}
                        className="portal-button !min-h-9 !px-3.5 !text-xs"
                      >
                        Abrir <ArrowRight size={14} />
                      </button>
                    </div>
                  </article>
                );
              }

              return (
                <article
                  key={turma.id}
                  className={`portal-course tone-${tone} p-4 justify-between gap-4 ${
                    isActive ? 'ring-2 ring-[var(--dd-primary)]/40' : ''
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <span
                        className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold"
                        style={{ background: 'var(--tone-bg)', color: 'var(--tone-ink)' }}
                      >
                        {turma.componente}
                      </span>
                      <FavoriteButton turma={turma} selected={isFavorite} onToggle={() => toggleFavorite(turma.id)} />
                    </div>

                    <h3 className="text-base font-bold text-[var(--dd-ink)] leading-snug">
                      <button
                        type="button"
                        onClick={() => onOpen(turma)}
                        className="text-left hover:text-[var(--dd-primary)] transition-colors"
                      >
                        {turma.fase || turma.ensino}
                      </button>
                    </h3>
                    <p className="text-xs text-[var(--dd-ink-muted)] mt-1">{turma.ensino}</p>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-[var(--dd-border)] gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--dd-ink-muted)]">
                      <Clock size={13} /> {turma.turno}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpen(turma)}
                      aria-label={`Abrir diário de ${turma.fase}, ${turma.componente}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] hover:bg-[var(--dd-primary)] hover:text-white dark:hover:text-[#090b10] transition-colors"
                    >
                      Abrir diário <ArrowRight size={14} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState
            title={onlyFavorites ? 'Suas favoritas aparecem aqui' : 'Nenhuma turma encontrada'}
            description={
              onlyFavorites
                ? 'Toque na estrela de uma turma para fixá-la neste navegador.'
                : 'Ajuste a busca ou o filtro de turno para localizar sua turma.'
            }
          >
            <button type="button" className="portal-button secondary" onClick={resetFilters}>
              Limpar filtros
            </button>
          </EmptyState>
        )}

        <p className="portal-collection-note">
          Exibindo {visible.length} de {classes.length} componentes curriculares · Favoritos salvos neste navegador.
        </p>
      </section>
    </div>
  );
}
