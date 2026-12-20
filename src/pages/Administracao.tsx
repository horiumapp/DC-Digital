import { PageHeading } from '../components/common/PortalUI';
import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { SEMEC_ROLE } from '../constants/authConstants';
import { Building2, Users, User, GraduationCap, ShieldAlert, CalendarDays, Loader2, SlidersHorizontal, Globe2 } from 'lucide-react';
import { listarRedesEnsino, type RedeEnsino } from '../services/redesEnsinoService';

const ADMIN_REDE_STORAGE_KEY = 'dc_admin_rede_id';

const TabEscolas = React.lazy(() => import('./administracao/TabEscolas'));
const TabAlunos = React.lazy(() => import('./administracao/TabAlunos'));
const TabTurmas = React.lazy(() => import('./administracao/TabTurmas'));
const TabProfessores = React.lazy(() => import('./administracao/TabProfessores'));
const TabUsuarios = React.lazy(() => import('./administracao/TabUsuarios'));
const TabLgpd = React.lazy(() => import('./administracao/TabLgpd'));
const TabCalendario = React.lazy(() => import('./administracao/TabCalendario'));
const TabFeriados = React.lazy(() => import('./administracao/TabFeriados'));
const TabConfiguracoesPedagogicas = React.lazy(() => import('./administracao/TabConfiguracoesPedagogicas'));
const TabRedes = React.lazy(() => import('./administracao/TabRedes'));

function TabLoading() {
  return (
    <div className="flex items-center justify-center gap-2.5 py-16 text-[var(--dd-ink-muted)]" role="status">
      <Loader2 className="h-5 w-5 animate-spin text-[var(--dd-primary)]" aria-hidden />
      <span className="text-sm font-medium">Carregando módulo…</span>
    </div>
  );
}

export default function Administracao() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const isSemec = user?.role === SEMEC_ROLE;
  const seesAllSchools = isAdmin || isSemec;
  const defaultTab = isAdmin ? 'redes' : isSemec ? 'escolas' : user?.role === 'GESTOR' ? 'professores' : 'turmas';
  const [activeTab, setActiveTab] = useState(defaultTab);
  const [redes, setRedes] = useState<RedeEnsino[]>([]);
  const [redeAtivaId, setRedeAtivaId] = useState<string>(() => {
    try {
      return isAdmin ? (sessionStorage.getItem(ADMIN_REDE_STORAGE_KEY) || '') : '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    void listarRedesEnsino()
      .then((list) => {
        if (cancelled) return;
        const ordenadas = [...list].sort((a, b) => {
          if (a.ativa !== b.ativa) return a.ativa ? -1 : 1;
          return (a.nome || '').localeCompare(b.nome || '', 'pt-BR', { sensitivity: 'base' });
        });
        setRedes(ordenadas);
        setRedeAtivaId((prev) => {
          if (prev && ordenadas.some((r) => r.id === prev)) return prev;
          const primeiraAtiva = ordenadas.find((r) => r.ativa) || ordenadas[0];
          const next = primeiraAtiva?.id || '';
          try {
            if (next) sessionStorage.setItem(ADMIN_REDE_STORAGE_KEY, next);
          } catch {
            /* ignore */
          }
          return next;
        });
      })
      .catch(() => {
        /* silencia se tabela ainda indisponível */
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  const selecionarRedeAtiva = (id: string) => {
    setRedeAtivaId(id);
    try {
      if (id) sessionStorage.setItem(ADMIN_REDE_STORAGE_KEY, id);
      else sessionStorage.removeItem(ADMIN_REDE_STORAGE_KEY);
    } catch {
      /* ignore */
    }
  };

  const redeAtivaObj = useMemo(
    () => redes.find((r) => r.id === redeAtivaId) || null,
    [redes, redeAtivaId],
  );
  const redeFiltroEfetivo = isAdmin ? redeAtivaId : '';

  const sections = [
    ...(isAdmin ? [{ id: 'redes', label: 'Redes de Ensino', description: 'Municípios e tenants', icon: Globe2 }] : []),
    ...(seesAllSchools ? [{ id: 'escolas', label: 'Escolas', description: 'Unidades da rede', icon: Building2 }] : []),
    { id: 'turmas', label: 'Turmas', description: 'Organização das classes', icon: Users },
    { id: 'professores', label: 'Professores', description: 'Equipe pedagógica', icon: GraduationCap },
    { id: 'alunos', label: 'Alunos', description: 'Matrículas e histórico', icon: User },
    ...(user?.role === 'ADMIN'
      ? [
          { id: 'usuarios', label: 'Usuários', description: 'Acessos e perfis', icon: Users },
          { id: 'calendario', label: 'Calendário', description: 'Ano letivo e bimestres', icon: CalendarDays },
        ]
      : []),
    ...(seesAllSchools ? [{ id: 'pedagogia', label: 'Config. Pedagógicas', description: 'Etapas, modalidades e séries', icon: SlidersHorizontal }] : []),
    ...(seesAllSchools ? [{ id: 'feriados', label: 'Feriados', description: 'Datas da rede', icon: CalendarDays }] : []),
    ...(user?.role === 'ADMIN' ? [{ id: 'lgpd', label: 'LGPD', description: 'Privacidade e dados', icon: ShieldAlert }] : []),
  ];

  const activeSection = sections.find((s) => s.id === activeTab) || sections[0];
  const compactMode = sections.length <= 3;

  return (
    <div className="portal-page portal-admin">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <PageHeading
          title={isSemec ? 'Rede de ensino' : 'Administração escolar'}
          description={
            isSemec
              ? 'Consulte unidades escolares, turmas, docentes e estudantes da rede.'
              : redeAtivaObj
                ? `Visualizando dados da rede: ${redeAtivaObj.nome} (${redeAtivaObj.municipio}/${redeAtivaObj.uf}).`
                : 'Gerencie escolas, turmas, professores, alunos e configurações do ano letivo.'
          }
        />
        {isAdmin && redes.length > 0 && (
          <div className="w-full shrink-0 sm:w-96 sm:min-w-[24rem]">
            <label htmlFor="admin-rede-ativa" className="mb-1 block text-[11px] font-semibold text-[var(--dd-ink-muted)]">
              Rede de ensino ativa
            </label>
            <select
              id="admin-rede-ativa"
              value={redeAtivaId}
              onChange={(e) => selecionarRedeAtiva(e.target.value)}
              className="dd-select h-10 w-full pr-10 text-sm font-medium"
            >
              <option value="">Todas as redes</option>
              {redes.map((rede) => (
                <option key={rede.id} value={rede.id}>
                  {rede.nome} ({rede.municipio}/{rede.uf}){rede.ativa ? '' : ' — Inativa'}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {compactMode ? (
        <>
          <nav className="portal-admin-shortcuts" aria-label="Atalhos da gestão">
            {sections.map(({ id, label, description, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                aria-label={`Gerenciar ${label.toLowerCase()}`}
                aria-pressed={activeTab === id}
              >
                <span>
                  <Icon size={20} />
                </span>
                <div>
                  <strong>{label}</strong>
                  <small>{description}</small>
                </div>
              </button>
            ))}
          </nav>

          <section className="portal-admin-content">
            <header className="flex flex-wrap items-baseline justify-between gap-3">
              <h2>{activeSection?.label}</h2>
              {activeSection?.description && (
                <span className="text-xs text-[var(--dd-ink-muted)]">
                  {activeSection.description}
                </span>
              )}
            </header>
            <Suspense fallback={<TabLoading />}>
              {activeTab === 'alunos' && <TabAlunos />}
              {activeTab === 'turmas' && <TabTurmas />}
              {activeTab === 'professores' && <TabProfessores />}
            </Suspense>
          </section>
        </>
      ) : (
        <div className="portal-admin-workspace">
          <aside className="portal-admin-rail" aria-label="Módulos administrativos">
            <span className="px-3 pb-1 text-xs font-medium text-[var(--dd-ink-subtle)]">
              Módulos
            </span>
            {sections.map(({ id, label, description, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                aria-pressed={activeTab === id}
              >
                <Icon size={17} />
                <span>
                  <strong>{label}</strong>
                  <small>{description}</small>
                </span>
              </button>
            ))}
          </aside>

          <section className="portal-admin-content">
            <header className="flex flex-wrap items-baseline justify-between gap-3">
              <h2>{activeSection?.label}</h2>
              {activeSection?.description && (
                <span className="text-xs text-[var(--dd-ink-muted)]">
                  {activeSection.description}
                </span>
              )}
            </header>
            <Suspense fallback={<TabLoading />}>
              {isAdmin && activeTab === 'redes' && (
                <TabRedes
                  redeAtivaId={redeAtivaId}
                  onSelecionarRede={(id) => {
                    selecionarRedeAtiva(id);
                    setActiveTab('escolas');
                  }}
                />
              )}
              {seesAllSchools && activeTab === 'escolas' && <TabEscolas redeId={redeFiltroEfetivo} />}
              {user?.role === 'ADMIN' && activeTab === 'calendario' && <TabCalendario />}
              {seesAllSchools && activeTab === 'pedagogia' && <TabConfiguracoesPedagogicas redeIdInicial={redeFiltroEfetivo} />}
              {seesAllSchools && activeTab === 'feriados' && <TabFeriados />}
              {user?.role === 'ADMIN' && activeTab === 'usuarios' && <TabUsuarios redeId={redeFiltroEfetivo} />}
              {user?.role === 'ADMIN' && activeTab === 'lgpd' && <TabLgpd />}
              {activeTab === 'alunos' && <TabAlunos redeId={redeFiltroEfetivo} />}
              {activeTab === 'turmas' && <TabTurmas redeId={redeFiltroEfetivo} />}
              {activeTab === 'professores' && <TabProfessores redeId={redeFiltroEfetivo} />}
            </Suspense>
          </section>
        </div>
      )}
    </div>
  );
}
