import { PageHeading } from '../components/common/PortalUI';
import React, { Suspense, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { SEMEC_ROLE } from '../constants/authConstants';
import { Building2, Users, User, GraduationCap, ShieldAlert, CalendarDays, Loader2, SlidersHorizontal, Globe2 } from 'lucide-react';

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
      <PageHeading
        title={isSemec ? 'Rede de ensino' : 'Administração escolar'}
        description={
          isSemec
            ? 'Consulte unidades escolares, turmas, docentes e estudantes da rede.'
            : 'Gerencie escolas, turmas, professores, alunos e configurações do ano letivo.'
        }
      />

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
              {isAdmin && activeTab === 'redes' && <TabRedes />}
              {seesAllSchools && activeTab === 'escolas' && <TabEscolas />}
              {user?.role === 'ADMIN' && activeTab === 'calendario' && <TabCalendario />}
              {seesAllSchools && activeTab === 'pedagogia' && <TabConfiguracoesPedagogicas />}
              {seesAllSchools && activeTab === 'feriados' && <TabFeriados />}
              {user?.role === 'ADMIN' && activeTab === 'usuarios' && <TabUsuarios />}
              {user?.role === 'ADMIN' && activeTab === 'lgpd' && <TabLgpd />}
              {activeTab === 'alunos' && <TabAlunos />}
              {activeTab === 'turmas' && <TabTurmas />}
              {activeTab === 'professores' && <TabProfessores />}
            </Suspense>
          </section>
        </div>
      )}
    </div>
  );
}
