import type { ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { BarChart3, ClipboardCheck, BookOpen, FileText, Printer, Users } from 'lucide-react';
import { PageHeading } from './PortalUI';
import { useAuth } from '../../contexts/AuthContext';
import { ADMIN_ROLES } from '../../constants/authConstants';

export default function ReportsWorkspace({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();
  const isAdminRole = Boolean(user && ADMIN_ROLES.includes(user.role));

  const items = [
    { path: '/relatorio-notas', label: 'Notas da turma', icon: FileText },
    { path: '/relatorio-medias', label: 'Médias', icon: BarChart3 },
    { path: '/relatorio-conteudos', label: 'Conteúdos', icon: BookOpen },
    { path: '/relatorio-frequencia', label: 'Frequência', icon: ClipboardCheck },
    ...(isAdminRole
      ? [
          { path: '/relatorio-boletins', label: 'Boletins', icon: Printer },
          { path: '/relatorio-lista-alunos', label: 'Lista de alunos', icon: Users },
        ]
      : []),
  ];

  return (
    <div className="portal-reports">
      <div className="portal-page portal-report-heading">
        <PageHeading
          title="Central de relatórios"
          description="Consulte e imprima registros de notas, médias, conteúdos, frequência e boletins escolares."
        />
        <nav className="portal-module-tabs" aria-label="Tipos de relatório">
          {items.map(({ path, label, icon: Icon }) => (
            <NavLink key={path} to={path} className="inline-flex items-center gap-1.5">
              <Icon size={15} aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </div>
      <div className="portal-report-body" key={location.pathname}>
        {children}
      </div>
    </div>
  );
}
