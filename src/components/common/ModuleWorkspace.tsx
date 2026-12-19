import type { ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ArrowUpRight, BookOpen, ShieldCheck } from 'lucide-react';
import { PageHeading, PortalBrand } from './PortalUI';
import ThemeToggle from './ThemeToggle';

const modules: Record<string, { title: string; description: string }> = {
  '/aparata': {
    title: 'Fechamento de período',
    description: 'Confira os registros lançados e acompanhe o status de encerramento de cada bimestre.',
  },
  '/aparata-detalhes': {
    title: 'Detalhes do fechamento',
    description: 'Revise as notas, faltas e pendências que compõem o fechamento da turma.',
  },
  '/curriculo': {
    title: 'Currículo BNCC',
    description: 'Organize áreas, componentes, objetos de conhecimento e habilidades por etapa.',
  },
  '/estatisticas': {
    title: 'Indicadores da rede',
    description: 'Acompanhe a estrutura escolar, distribuição de turmas e prioridades de lançamento.',
  },
  '/pendencias-lancamento': {
    title: 'Pendências de lançamento',
    description: 'Monitore registros de conteúdos e avaliações em aberto por unidade e docente.',
  },
  '/pendencias-frequencia': {
    title: 'Pendências de frequência',
    description: 'Consulte chamadas ainda não registradas nas turmas e alocações da escola.',
  },
  '/busca-ativa': {
    title: 'Busca ativa e alertas de evasão',
    description: 'Monitore faltas consecutivas e queda de frequência antes do fechamento do período.',
  },
  '/virada-ano-letivo': {
    title: 'Encerramento e virada de ano letivo',
    description: 'Conduza o encerramento do ano vigente em modo somente leitura e a enturmação do próximo ano.',
  },
};

export function ModuleWorkspace({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const meta = modules[pathname];
  if (!meta) return <>{children}</>;

  const isSchoolAnalytics = ['/estatisticas', '/pendencias-lancamento', '/pendencias-frequencia', '/busca-ativa'].includes(pathname);

  return (
    <div className="portal-module-workspace">
      <div className="portal-page portal-module-heading">
        <PageHeading title={meta.title} description={meta.description} />
        {isSchoolAnalytics ? (
          <nav className="portal-module-tabs" aria-label="Acompanhamento escolar">
            <NavLink to="/estatisticas">Visão geral</NavLink>
            <NavLink to="/pendencias-lancamento">Lançamentos</NavLink>
            <NavLink to="/pendencias-frequencia">Frequência</NavLink>
            <NavLink to="/busca-ativa">Busca ativa</NavLink>
          </nav>
        ) : (
          <div className="portal-module-note">
            <BookOpen size={17} className="text-[var(--dd-primary)] shrink-0" />
            <span>Fluxo integrado ao diário de classe e às regras do período letivo.</span>
            <Link to={pathname === '/curriculo' ? '/administracao' : '/diario'}>
              Voltar ao espaço de trabalho <ArrowUpRight size={15} />
            </Link>
          </div>
        )}
      </div>
      <div className="portal-module-body">{children}</div>
    </div>
  );
}

export function PublicDocumentLayout({ children }: { children: ReactNode }) {
  return (
    <div className="portal-document">
      <header>
        <Link to="/">
          <PortalBrand />
        </Link>
        <div className="flex items-center gap-2.5">
          <ThemeToggle />
          <Link to="/" className="portal-button secondary">
            Voltar ao início <ArrowUpRight size={16} />
          </Link>
        </div>
      </header>

      <div className="portal-document-layout">
        <aside>
          <ShieldCheck size={28} />
          <h2>Transparência e privacidade</h2>
          <p>Consulte os termos, políticas de tratamento de dados e canais de atendimento LGPD do DC Digital.</p>
          <nav aria-label="Documentos legais">
            <NavLink to="/politica-de-privacidade">Política de privacidade</NavLink>
            <NavLink to="/termos-de-uso">Termos de uso</NavLink>
            <NavLink to="/solicitacao-lgpd">Solicitar atendimento</NavLink>
          </nav>
        </aside>
        <div className="portal-document-content">{children}</div>
      </div>
    </div>
  );
}
