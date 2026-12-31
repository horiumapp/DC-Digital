import SchoolIdentity from './common/SchoolIdentity';
import { ModuleWorkspace } from './common/ModuleWorkspace';
import ReportsWorkspace from './common/ReportsWorkspace';
import { PortalBrand } from './common/PortalUI';
import ThemeToggle from './common/ThemeToggle';
import { useState, useEffect, useRef, type MouseEvent as ReactMouseEvent } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  BookOpenCheck,
  CalendarDays,
  ClipboardCheck,
  FileBarChart,
  GraduationCap,
  Home,
  LogOut,
  Menu,
  Shield,
  Users,
  X,
  ChevronRight,
  RefreshCw,
  WifiOff,
  CheckCircle2,
  AlertTriangle,
  ArrowRightLeft,
  Printer,
  Search,
  ArrowUpRight,
  PanelLeftClose,
  PanelLeftOpen,
  Lock,
} from 'lucide-react';
import ScheduleModal from './ScheduleModal';
import ConnectionStatus from './common/ConnectionStatus';
import PrivacyLinksFooter from './PrivacyLinksFooter';
import { useAuth } from '../contexts/AuthContext';
import { useTurma } from '../contexts/TurmaContext';
import { useToast } from './common/Toast';
import { useOffline } from '../contexts/OfflineContext';
import { ADMIN_ROLES, SEMEC_ROLE } from '../constants/authConstants';
import { useAnoLetivo } from '../contexts/AnoLetivoContext';
import { nomeFeriado } from '../services/feriados';
import {
  buildFrequenciaUltimaAulaUrl,
  resolverUltimaAulaBimestreAberto,
} from '../utils/entradaFrequencia';

type Item = { label: string; to: string; icon: typeof Home; end?: boolean };

const reports: Item[] = [
  { label: 'Boletins escolares', to: '/relatorio-boletins', icon: Printer },
  { label: 'Lista de alunos', to: '/relatorio-lista-alunos', icon: Users },
  { label: 'Transferências', to: '/relatorio-transferencias', icon: ArrowRightLeft },
  { label: 'Conteúdos ministrados', to: '/relatorio-conteudos', icon: BookOpenCheck },
  { label: 'Frequência da turma', to: '/relatorio-frequencia', icon: ClipboardCheck },
  { label: 'Médias do componente', to: '/relatorio-medias', icon: BarChart3 },
  { label: 'Notas da turma', to: '/relatorio-notas', icon: FileBarChart },
];

const SIDEBAR_STORAGE_KEY = 'dc-sidebar-collapsed';

export default function Layout() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuth();
  const { turmaAtiva, horarioTurma, verificarPeriodoFechado } = useTurma();
  const { anosDisponiveis, anoSelecionado, anoSelecionadoNum, anoAtivo, ehAnoEncerrado, podeEditarAnoAtual, selecionarAno } = useAnoLetivo();
  const professorTemAnoEncerradoLiberado = Boolean(
    user?.role === 'PROFESSOR' &&
      anosDisponiveis.some(
        (a) =>
          a.status === 'ENCERRADO' &&
          Array.isArray(a.perfis_edicao_liberada) &&
          a.perfis_edicao_liberada.includes('PROFESSOR'),
      ),
  );
  const podeTrocarAno = Boolean(user && (user.role !== 'PROFESSOR' || professorTemAnoEncerradoLiberado));
  const podeEditarAnoEncerrado = podeEditarAnoAtual(user?.role);

  useEffect(() => {
    if (user && !podeTrocarAno && anoSelecionado !== anoAtivo) {
      selecionarAno(anoAtivo);
    }
  }, [user, podeTrocarAno, anoSelecionado, anoAtivo, selecionarAno]);
  const { showInfo, showWarning } = useToast();
  const {
    isOnline,
    connectionState,
    pendingCount,
    deadLetterCount,
    syncNow,
  } = useOffline();

  const [navQuery, setNavQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const drawerRef = useRef<HTMLElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const menuOpenerRef = useRef<HTMLElement | null>(null);

  const openMenu = (event: { currentTarget: HTMLButtonElement }) => {
    menuOpenerRef.current = event.currentTarget;
    setMenuOpen(true);
  };

  useEffect(() => {
    if (!menuOpen) return;
    const opener = menuOpenerRef.current ?? menuTriggerRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    drawerRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
      if (event.key !== 'Tab') return;
      const nodes = Array.from(
        drawerRef.current?.querySelectorAll<HTMLElement>('a[href], button, summary, [tabindex="0"]') || []
      ).filter((el) => el.getClientRects().length > 0);
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKey);
      opener?.focus();
    };
  }, [menuOpen]);

  const [scheduleOpen, setScheduleOpen] = useState(false);
  const isSemec = user?.role === SEMEC_ROLE;
  const canManage = !!user && (ADMIN_ROLES.includes(user.role) || isSemec);
  const close = () => setMenuOpen(false);

  const availableReports = reports.filter((item) => {
    if (item.to === '/relatorio-transferencias') {
      return canManage;
    }
    if (isSemec) return false;
    if (item.to === '/relatorio-boletins' || item.to === '/relatorio-lista-alunos') {
      return canManage;
    }
    return true;
  });

  const isDeepInsideClass = ['/diario', '/frequencia', '/aparata', '/aparata-detalhes'].includes(location.pathname);

  const openQuickAttendance = () => {
    if (!turmaAtiva) {
      showInfo('Escolha a turma para registrar a frequência.');
      navigate('/turmas?destino=frequencia');
      return;
    }

    const diasComAula = [
      ...new Set(
        horarioTurma.length > 0
          ? horarioTurma.map((horario) => Number(horario.dia_semana))
          : turmaAtiva.diasDeAula
      ),
    ];
    const resultado = resolverUltimaAulaBimestreAberto({
      diasComAula,
      verificarPeriodoFechado,
      isFeriado: (data) => Boolean(nomeFeriado(data)),
    });

    if (!resultado.ok) {
      if (resultado.motivo === 'sem-horario') {
        showWarning('Não há horários cadastrados para esta turma. Cadastre os horários antes de lançar a frequência.');
        setScheduleOpen(true);
        return;
      }
      if (resultado.motivo === 'sem-bimestre-aberto') {
        showWarning('Não há bimestre aberto para esta turma.');
        return;
      }
      showWarning(`Não há dia de aula no período ${resultado.periodoNome || 'aberto'} para esta turma.`);
      return;
    }

    const [ano, mes, dia] = resultado.data.split('-').map(Number);
    showInfo(`Abrindo a última aula do ${resultado.periodoNome}: ${new Date(ano, mes - 1, dia).toLocaleDateString('pt-BR')}.`);
    navigate(buildFrequenciaUltimaAulaUrl(String(turmaAtiva.id), resultado));
  };

  const openFrequenciaEntrada = (event: ReactMouseEvent) => {
    event.preventDefault();
    close();
    openQuickAttendance();
  };

  const navClass = ({ isActive }: { isActive: boolean }) => `dd-nav-item ${isActive ? 'dd-nav-item-active' : ''}`;

  const work: Item[] = [
    { label: 'Minhas turmas', to: '/turmas', icon: Users, end: true },
    { label: 'Diário de classe', to: '/diario', icon: BookOpenCheck },
    { label: 'Frequência e notas', to: '/frequencia', icon: ClipboardCheck },
  ];

  const management: Item[] = isSemec
    ? [{ label: 'Gestão escolar', to: '/administracao', icon: GraduationCap }]
    : canManage
      ? [
          { label: 'Gestão escolar', to: '/administracao', icon: GraduationCap },
          ...(user?.role === 'ADMIN' ? [{ label: 'Currículo BNCC', to: '/curriculo', icon: BookOpenCheck }] : []),
          { label: 'Indicadores & Pendências', to: '/estatisticas', icon: BarChart3 },
        ]
      : [];

  const isDocente = user?.role === 'PROFESSOR';
  const homePath = canManage ? '/administracao' : '/turmas';

  const renderNav = (collapsed = false) => (
    <nav className="space-y-5 py-1" aria-label="Navegação principal">
      {isDocente && (
        <section>
          <p className="dd-nav-label">Rotina Docente</p>
          {work
            .filter((item) => item.label.toLocaleLowerCase().includes(navQuery.toLocaleLowerCase()))
            .map(({ label, to, icon: Icon, end }) => (
              <NavLink
                key={label}
                to={to}
                end={end}
                title={collapsed ? label : undefined}
                onClick={label === 'Frequência e notas' ? openFrequenciaEntrada : close}
                className={navClass}
              >
                <Icon aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
        </section>
      )}

      {management.length > 0 && (
        <section>
          <p className="dd-nav-label">Gestão Pedagógica</p>
          {management
            .filter((item) => item.label.toLocaleLowerCase().includes(navQuery.toLocaleLowerCase()))
            .map(({ label, to, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                title={collapsed ? label : undefined}
                onClick={close}
                className={navClass}
              >
                <Icon aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
        </section>
      )}

      <section>
        <p className="dd-nav-label">Consultas & Apoio</p>
        {availableReports.length > 0 && (
          <details
            className="group"
            open={Boolean(navQuery) || location.pathname.startsWith('/relatorio-') || undefined}
          >
            <summary className="dd-nav-item cursor-pointer list-none">
              <FileBarChart aria-hidden="true" />
              <span className="flex-1">Relatórios</span>
              <ChevronRight className="w-3.5 h-3.5 text-[var(--dd-ink-muted)] group-open:rotate-90 transition-transform" />
            </summary>
            <div className="ml-4 border-l border-[var(--dd-border)] pl-2.5 my-1 space-y-0.5">
              {availableReports
                .filter((item) => item.label.toLocaleLowerCase().includes(navQuery.toLocaleLowerCase()))
                .map(({ label, to }) => (
                  <NavLink
                    key={to}
                    to={to}
                    onClick={close}
                    className={({ isActive }) =>
                      `block rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        isActive
                          ? 'bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] font-semibold'
                          : 'text-[var(--dd-ink-muted)] hover:bg-[var(--dd-surface-subtle)] hover:text-[var(--dd-ink)]'
                      }`
                    }
                  >
                    {label}
                  </NavLink>
                ))}
            </div>
          </details>
        )}

        <NavLink
          to="/minha-privacidade"
          title={collapsed ? 'Privacidade & LGPD' : undefined}
          onClick={close}
          className={navClass}
        >
          <Shield aria-hidden="true" />
          <span>Privacidade & LGPD</span>
        </NavLink>
      </section>
    </nav>
  );

  const allocations = user?.alocacoes || [];
  const soleSchool = [...new Set(allocations.map((item) => item.escola_id))];
  const professorAtivo = user?.role === 'PROFESSOR';
  const headerSchoolId = canManage
    ? user?.escola_id
    : professorAtivo && user?.escolaAtivaId
      ? user.escolaAtivaId
      : turmaAtiva?.escola_id || user?.escola_id || (soleSchool.length === 1 ? soleSchool[0] : undefined);
  const turmaDaEscola = turmaAtiva?.escola_id && turmaAtiva.escola_id === headerSchoolId ? turmaAtiva : undefined;
  const headerSchoolName =
    professorAtivo && user?.escolaAtivaId === headerSchoolId && user.escolaAtivaNome
      ? user.escolaAtivaNome
      : turmaDaEscola?.escola
        ? turmaDaEscola.escola
        : allocations.find((item) => item.escola_id === headerSchoolId)?.escolas?.nome ||
          (headerSchoolId ? 'Sua escola' : canManage ? 'Rede de ensino' : 'Selecione uma turma');
  const headerTurn = professorAtivo ? turmaDaEscola?.turno || user?.escolaAtivaTurno : turmaDaEscola?.turno;

  const titles: Record<string, string> = {
    '/turmas': 'Minhas turmas',
    '/diario': 'Diário de classe',
    '/frequencia': 'Registro da aula',
    '/administracao': 'Gestão escolar',
    '/estatisticas': 'Painel administrativo',
    '/pendencias-lancamento': 'Pendências de lançamento',
    '/pendencias-frequencia': 'Pendências de frequência',
    '/curriculo': 'Currículo BNCC',
    '/aparata': 'Fechamento de período',
    '/aparata-detalhes': 'Detalhes do fechamento',
    '/minha-privacidade': 'Privacidade & LGPD',
  };
  const pageTitle = titles[location.pathname] || (location.pathname.startsWith('/relatorio-') ? 'Central de relatórios' : 'Acompanhamento');
  const syncText = !isOnline
    ? 'Offline'
    : connectionState === 'SYNCING'
      ? 'Sincronizando…'
      : deadLetterCount > 0
        ? 'Revisar envios'
        : pendingCount > 0
          ? `${pendingCount} pendente${pendingCount > 1 ? 's' : ''}`
          : 'Sincronizado';

  const searchField = (
    <label className="portal-nav-search">
      <Search size={14} aria-hidden="true" />
      <input
        aria-label="Buscar no menu"
        placeholder="Filtrar módulos…"
        value={navQuery}
        onChange={(e) => setNavQuery(e.target.value)}
      />
    </label>
  );

  const userCard = (
    <div className="portal-user-card">
      <span className="portal-avatar" aria-hidden="true">
        {user?.name?.slice(0, 2).toUpperCase() || 'DC'}
      </span>
      <div className="portal-user-info">
        <strong>{user?.name || 'Usuário'}</strong>
        <small>{user?.title || user?.role}</small>
      </div>
      <button
        type="button"
        aria-label="Sair do sistema"
        title="Sair"
        onClick={async () => {
          close();
          await logout();
          navigate('/');
        }}
      >
        <LogOut size={16} />
      </button>
    </div>
  );

  return (
    <div className={`portal-app ${sidebarCollapsed ? 'is-sidebar-collapsed' : ''}`}>
      <a href="#conteudo-principal" className="dd-skip-link">
        Pular para o conteúdo
      </a>

      <aside className="portal-sidebar" aria-label="Barra lateral">
        <div className="portal-sidebar-top">
          <Link to={homePath} className="portal-brand-link" aria-label="DC Digital, ir para visão geral">
            <PortalBrand />
          </Link>
          <button
            type="button"
            onClick={toggleSidebar}
            className="portal-icon-button"
            aria-label={sidebarCollapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
            title={sidebarCollapsed ? 'Expandir menu' : 'Recolher menu'}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>

        {searchField}
        <div className="portal-navigation">{renderNav(sidebarCollapsed)}</div>

        {!canManage && (
          <button type="button" className="portal-schedule-card" onClick={() => setScheduleOpen(true)}>
            <CalendarDays size={18} aria-hidden="true" />
            <span>
              <strong>Grade de horários</strong>
              <small>Consultar aulas da semana</small>
            </span>
            <ArrowUpRight size={15} aria-hidden="true" />
          </button>
        )}

        {userCard}
      </aside>

      <div className="portal-workspace">
        <header className="portal-topbar portal-school-topbar">
          <div className="portal-topbar-left">
            <button
              type="button"
              className="portal-icon-button portal-mobile-only"
              ref={menuTriggerRef}
              aria-expanded={menuOpen}
              aria-controls="menu-mobile"
              aria-label="Abrir menu de navegação"
              onClick={openMenu}
            >
              <Menu size={20} />
            </button>
            <SchoolIdentity
              schoolId={headerSchoolId}
              name={headerSchoolName}
              year={anoSelecionadoNum}
              turn={headerTurn}
              variant="header"
              anosDisponiveis={podeTrocarAno ? anosDisponiveis : undefined}
              onChangeYear={podeTrocarAno ? selecionarAno : undefined}
              isClosedYear={podeTrocarAno ? ehAnoEncerrado : false}
            />
            <div className="hidden lg:flex items-center gap-2 pl-3 ml-1 border-l border-[var(--dd-border)] min-w-0">
              <nav className="portal-breadcrumb" aria-label="Breadcrumb">
                <Link to={homePath} className="hover:text-[var(--dd-ink)] transition-colors">
                  Início
                </Link>
                <ChevronRight size={13} aria-hidden="true" />
                <strong className="truncate">{pageTitle}</strong>
              </nav>
            </div>
          </div>

          <div className="portal-topbar-actions">
            {isDeepInsideClass && turmaAtiva && (
              <div className="hidden xl:flex items-center gap-2 mr-1">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--dd-surface-subtle)] border border-[var(--dd-border)] px-2.5 py-1 text-xs font-medium text-[var(--dd-ink)]">
                  <BookOpenCheck size={13} className="text-[var(--dd-primary)]" />
                  <span className="max-w-[190px] truncate">{turmaAtiva.fase || turmaAtiva.ensino} · {turmaAtiva.componente}</span>
                </span>
                <Link to="/turmas" className="text-xs font-semibold text-[var(--dd-primary)] hover:underline whitespace-nowrap">
                  Trocar turma
                </Link>
              </div>
            )}

            <button
              type="button"
              className={'portal-sync ' + (!isOnline || pendingCount || deadLetterCount ? 'has-pending' : '')}
              onClick={() => {
                if (isOnline && pendingCount > 0) void syncNow();
              }}
              disabled={!isOnline || pendingCount === 0}
              title={syncText}
              aria-label={syncText}
            >
              {!isOnline ? (
                <WifiOff size={14} />
              ) : connectionState === 'SYNCING' ? (
                <RefreshCw size={14} className="animate-spin" />
              ) : deadLetterCount > 0 ? (
                <AlertTriangle size={14} />
              ) : (
                <CheckCircle2 size={14} />
              )}
              <span className="hidden sm:inline">{syncText}</span>
            </button>

            <ThemeToggle />

            <Link
              className="portal-top-avatar"
              to="/minha-privacidade"
              aria-label="Central de privacidade e conta"
              title="Privacidade & Conta"
            >
              <Shield size={15} aria-hidden="true" />
            </Link>
          </div>
        </header>

        <ConnectionStatus />

        <div className={`portal-class-trail ${isDeepInsideClass && turmaAtiva ? 'xl:hidden' : 'lg:hidden'}`} aria-label="Navegação estrutural">
          <nav className="portal-breadcrumb lg:hidden" aria-label="Breadcrumb">
            <Link to={homePath} className="hover:text-[var(--dd-ink)] transition-colors">
              Início
            </Link>
            <ChevronRight size={13} aria-hidden="true" />
            <strong>{pageTitle}</strong>
          </nav>

          {isDeepInsideClass && turmaAtiva && (
            <div className="ml-auto flex items-center gap-2 text-xs">
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-[var(--dd-surface)] border border-[var(--dd-border)] px-2.5 py-0.5 font-semibold text-[var(--dd-ink)]">
                <BookOpenCheck size={13} className="text-[var(--dd-primary)]" />
                {turmaAtiva.fase || turmaAtiva.ensino} · {turmaAtiva.componente}
              </span>
              <Link to="/turmas" className="inline-flex items-center gap-1 font-semibold text-[var(--dd-primary)] hover:underline">
                Trocar turma <ChevronRight size={14} />
              </Link>
            </div>
          )}
        </div>

        {deadLetterCount > 0 && (
          <div className="portal-system-alert" role="status">
            <AlertTriangle size={16} />
            Há {deadLetterCount} registro(s) com erro no envio. Verifique antes de sair.
          </div>
        )}

        {ehAnoEncerrado && (
          <div
            className={`mx-4 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium ${
              podeEditarAnoEncerrado
                ? 'border-blue-300 bg-blue-50 text-blue-900 dark:border-blue-700/60 dark:bg-blue-950/40 dark:text-blue-200'
                : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200'
            }`}
            role="status"
          >
            <div className="flex items-center gap-2">
              {podeEditarAnoEncerrado ? (
                <Shield size={15} className="shrink-0 text-blue-700 dark:text-blue-400" />
              ) : (
                <Lock size={15} className="shrink-0 text-amber-700 dark:text-amber-400" />
              )}
              <span>
                {podeEditarAnoEncerrado ? (
                  <>
                    <strong>Edição Liberada</strong> — Ano Letivo {anoSelecionado} (Encerrado). Seu perfil está autorizado a editar registros deste ano.
                  </>
                ) : (
                  <>
                    <strong>Modo Somente Leitura</strong> — Ano Letivo {anoSelecionado} (Encerrado). Consultas e impressões liberadas; edições bloqueadas.
                  </>
                )}
              </span>
            </div>
            {anoAtivo !== anoSelecionado && (
              <button
                type="button"
                onClick={() => selecionarAno(anoAtivo)}
                className={`rounded-lg px-3 py-1 text-xs font-semibold text-white transition-colors ${
                  podeEditarAnoEncerrado ? 'bg-blue-700 hover:bg-blue-800' : 'bg-amber-700 hover:bg-amber-800'
                }`}
              >
                Voltar para {anoAtivo}
              </button>
            )}
          </div>
        )}

        <main id="conteudo-principal" tabIndex={-1} className="portal-main">
          {location.pathname.startsWith('/relatorio-') ? (
            <ReportsWorkspace>
              <Outlet />
            </ReportsWorkspace>
          ) : (
            <ModuleWorkspace>
              <Outlet />
            </ModuleWorkspace>
          )}
        </main>

        <PrivacyLinksFooter className="portal-workspace-footer" />
      </div>

      {menuOpen && (
        <div className="portal-drawer-backdrop" onClick={close}>
          <aside
            ref={drawerRef}
            className="portal-drawer"
            id="menu-mobile"
            role="dialog"
            aria-modal="true"
            aria-label="Menu de navegação"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="portal-drawer-heading">
              <PortalBrand />
              <button type="button" className="portal-icon-button" aria-label="Fechar menu" onClick={close}>
                <X size={20} />
              </button>
            </div>
            {searchField}
            <div className="portal-navigation">{renderNav(false)}</div>
            {!canManage && (
              <button
                type="button"
                className="portal-button secondary"
                onClick={() => {
                  close();
                  setScheduleOpen(true);
                }}
              >
                <CalendarDays size={17} />
                Grade de horários
              </button>
            )}
            {userCard}
          </aside>
        </div>
      )}

      <nav className="portal-bottom-nav" aria-label={canManage ? 'Ações principais de gestão' : 'Ações principais do professor'}>
        <NavLink to={homePath} end>
          <Home size={20} />
          <span>Início</span>
        </NavLink>
        {canManage ? (
          <NavLink to={isSemec ? '/administracao' : '/estatisticas'}>
            <BarChart3 size={20} />
            <span>{isSemec ? 'Gestão' : 'Indicadores'}</span>
          </NavLink>
        ) : (
          <NavLink to="/diario">
            <CalendarDays size={20} />
            <span>Diário</span>
          </NavLink>
        )}
        {canManage ? (
          <NavLink to="/minha-privacidade">
            <Shield size={20} />
            <span>Privacidade</span>
          </NavLink>
        ) : (
          <button type="button" onClick={openQuickAttendance}>
            <ClipboardCheck size={20} />
            <span>Chamada</span>
          </button>
        )}
        <button
          type="button"
          aria-label="Mais opções de navegação"
          aria-expanded={menuOpen}
          aria-controls="menu-mobile"
          onClick={openMenu}
        >
          <Menu size={20} />
          <span>Mais</span>
        </button>
      </nav>

      <ScheduleModal isOpen={scheduleOpen} onClose={() => setScheduleOpen(false)} />
    </div>
  );
}
