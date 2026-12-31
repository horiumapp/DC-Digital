import { PublicDocumentLayout } from './components/common/ModuleWorkspace';
import React, { Suspense, useState } from 'react';
import { createBrowserRouter, RouterProvider, Outlet, Link } from 'react-router-dom';
import { getSavedConsent } from './utils/lgpdConsent';
import Layout from './components/Layout';
import UnsavedNavigationGuard from './components/UnsavedNavigationGuard';
import LoadingFallback from './components/common/LoadingFallback';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { OfflineProvider } from './contexts/OfflineContext';
import { TurmaProvider } from './contexts/TurmaContext';
import { AnoLetivoProvider } from './contexts/AnoLetivoContext';
import ProtectedRoute from './components/ProtectedRoute';
import { ToastProvider } from './components/common/Toast';
import { ADMIN_ROLES, REPORT_ROLES, SEMEC_ROLE, STAFF_ROLES } from './constants/authConstants';
import ErrorBoundary from './components/common/ErrorBoundary';
import RouteErrorBoundary from './components/common/RouteErrorBoundary';
import MissingEnvScreen from './components/common/MissingEnvScreen';
import { isSupabaseConfigured } from './lib/supabase';

const Login = React.lazy(() => import('./pages/Login'));
const RecuperarSenha = React.lazy(() => import('./pages/RecuperarSenha'));
const RedefinirSenha = React.lazy(() => import('./pages/RedefinirSenha'));

const Turmas = React.lazy(() => import('./pages/Turmas'));
const Diario = React.lazy(() => import('./pages/Diario'));
const RelatorioNotas = React.lazy(() => import('./pages/RelatorioNotas'));
const RelatorioMedias = React.lazy(() => import('./pages/RelatorioMedias'));
const RelatorioConteudos = React.lazy(() => import('./pages/RelatorioConteudos'));
const RelatorioFrequencia = React.lazy(() => import('./pages/RelatorioFrequencia'));
const RelatorioBoletins = React.lazy(() => import('./pages/RelatorioBoletins'));
const RelatorioListaAlunos = React.lazy(() => import('./pages/RelatorioListaAlunos'));
const RelatorioTransferencias = React.lazy(() => import('./pages/RelatorioTransferencias'));
const Frequencia = React.lazy(() => import('./pages/Frequencia'));
const Estatisticas = React.lazy(() => import('./pages/Estatisticas'));
const PendenciasLancamento = React.lazy(() => import('./pages/PendenciasLancamento'));
const PendenciasFrequencia = React.lazy(() => import('./pages/PendenciasFrequencia'));
const BuscaAtiva = React.lazy(() => import('./pages/BuscaAtiva'));
const Administracao = React.lazy(() => import('./pages/Administracao'));
const Aparata = React.lazy(() => import('./pages/Aparata'));
const AparataDetalhes = React.lazy(() => import('./pages/AparataDetalhes'));
const PortalAluno = React.lazy(() => import('./pages/PortalAluno'));
const Curriculo = React.lazy(() => import('./pages/Curriculo'));
const ViradaAnoLetivo = React.lazy(() => import('./pages/administracao/ViradaAnoLetivo'));

const PoliticaPrivacidade = React.lazy(() => import('./pages/PoliticaPrivacidade'));
const TermosUso = React.lazy(() => import('./pages/TermosUso'));
const SolicitacaoLgpd = React.lazy(() => import('./pages/SolicitacaoLgpd'));
const MinhaPrivacidade = React.lazy(() => import('./pages/MinhaPrivacidade'));

const CookieBanner = React.lazy(() => import('./components/CookieBanner'));

/** FIX #17: Página 404 com redirect por role para evitar loop ALUNO → /turmas → redirect */
function NotFoundPage() {
  const { user } = useAuth();
  const homeUrl = user?.role === 'ALUNO'
    ? '/portal-aluno'
    : user?.role === SEMEC_ROLE || (user?.role && ADMIN_ROLES.includes(user.role))
    ? '/administracao'
    : '/turmas';
  return (
    <div className="min-h-screen bg-[var(--dd-canvas)] flex items-center justify-center p-6">
      <div className="bg-[var(--dd-surface)] p-8 rounded-2xl shadow-sm border border-[var(--dd-border)] text-center max-w-md w-full">
        <div className="text-6xl font-black tracking-tight text-slate-200 dark:text-slate-700 mb-3 tabular-nums">404</div>
        <h2 className="text-xl font-bold text-[var(--dd-ink)] mb-2">Página não encontrada</h2>
        <p className="text-sm text-[var(--dd-ink-muted)] mb-6">A página que você procura não existe ou foi movida.</p>
        <Link to={homeUrl} className="inline-flex items-center justify-center gap-2 w-full px-5 py-3 bg-[var(--dd-primary)] text-white text-sm font-semibold rounded-xl hover:bg-[var(--dd-primary-hover)] transition-colors">
          Voltar ao Início
        </Link>
      </div>
    </div>
  );
}

function StaffProvidersWrapper() {
  return (
    <AnoLetivoProvider>
      <OfflineProvider>
        <TurmaProvider>
          <Outlet />
        </TurmaProvider>
      </OfflineProvider>
    </AnoLetivoProvider>
  );
}

function RootLayout() {
  const [showCookieBanner] = useState(() => !getSavedConsent());
  return (
    <Suspense fallback={<LoadingFallback />}>
      <Outlet />
      {showCookieBanner && <CookieBanner />}
    </Suspense>
  );
}

const router = createBrowserRouter([
  {
    element: <RootLayout />,
    children: [
      {
        element: <ProtectedRoute publicOnly />,
        children: [
          { path: '/', element: <Login /> },
          { path: '/recuperar-senha', element: <RecuperarSenha /> },
          { path: '/redefinir-senha', element: <RedefinirSenha /> },
        ],
      },
      {
        path: '/politica-de-privacidade',
        element: <PublicDocumentLayout><PoliticaPrivacidade /></PublicDocumentLayout>,
      },
      {
        path: '/termos-de-uso',
        element: <PublicDocumentLayout><TermosUso /></PublicDocumentLayout>,
      },
      {
        path: '/solicitacao-lgpd',
        element: <PublicDocumentLayout><SolicitacaoLgpd /></PublicDocumentLayout>,
      },
      {
        element: <ProtectedRoute />,
        children: [
          {
            path: '/minha-privacidade',
            element: (
              <RouteErrorBoundary>
                <PublicDocumentLayout><MinhaPrivacidade /></PublicDocumentLayout>
              </RouteErrorBoundary>
            ),
          },
        ],
      },
      {
        element: <ProtectedRoute allowedRoles={['ALUNO']} />,
        children: [
          {
            path: '/portal-aluno',
            element: <RouteErrorBoundary><PortalAluno /></RouteErrorBoundary>,
          },
        ],
      },
      {
        element: <ProtectedRoute allowedRoles={STAFF_ROLES} />,
        children: [
          {
            element: <StaffProvidersWrapper />,
            children: [
              {
                element: <UnsavedNavigationGuard />,
                children: [
                  {
                    element: <Layout />,
                    children: [
                      {
                        element: <ProtectedRoute allowedRoles={REPORT_ROLES} />,
                        children: [
                          { path: '/turmas', element: <RouteErrorBoundary><Turmas /></RouteErrorBoundary> },
                          { path: '/diario', element: <RouteErrorBoundary><Diario /></RouteErrorBoundary> },
                          { path: '/relatorio-notas', element: <RouteErrorBoundary><RelatorioNotas /></RouteErrorBoundary> },
                          { path: '/relatorio-medias', element: <RouteErrorBoundary><RelatorioMedias /></RouteErrorBoundary> },
                          { path: '/relatorio-conteudos', element: <RouteErrorBoundary><RelatorioConteudos /></RouteErrorBoundary> },
                          { path: '/relatorio-frequencia', element: <RouteErrorBoundary><RelatorioFrequencia /></RouteErrorBoundary> },
                          { path: '/frequencia', element: <RouteErrorBoundary><Frequencia /></RouteErrorBoundary> },
                          { path: '/aparata', element: <RouteErrorBoundary><Aparata /></RouteErrorBoundary> },
                          { path: '/aparata-detalhes', element: <RouteErrorBoundary><AparataDetalhes /></RouteErrorBoundary> },
                        ],
                      },
                      {
                        element: <ProtectedRoute allowedRoles={[...ADMIN_ROLES, SEMEC_ROLE]} />,
                        children: [
                          { path: '/administracao', element: <RouteErrorBoundary><Administracao /></RouteErrorBoundary> },
                          { path: '/relatorio-transferencias', element: <RouteErrorBoundary><RelatorioTransferencias /></RouteErrorBoundary> },
                        ],
                      },
                      {
                        element: <ProtectedRoute allowedRoles={ADMIN_ROLES} />,
                        children: [
                          { path: '/relatorio-boletins', element: <RouteErrorBoundary><RelatorioBoletins /></RouteErrorBoundary> },
                          { path: '/relatorio-lista-alunos', element: <RouteErrorBoundary><RelatorioListaAlunos /></RouteErrorBoundary> },
                          { path: '/estatisticas', element: <RouteErrorBoundary><Estatisticas /></RouteErrorBoundary> },
                          { path: '/pendencias-lancamento', element: <RouteErrorBoundary><PendenciasLancamento /></RouteErrorBoundary> },
                          { path: '/pendencias-frequencia', element: <RouteErrorBoundary><PendenciasFrequencia /></RouteErrorBoundary> },
                          { path: '/busca-ativa', element: <RouteErrorBoundary><BuscaAtiva /></RouteErrorBoundary> },
                        ],
                      },
                      {
                        element: <ProtectedRoute allowedRoles={['ADMIN', 'GESTOR_SEMEC']} />,
                        children: [
                          { path: '/virada-ano-letivo', element: <RouteErrorBoundary><ViradaAnoLetivo /></RouteErrorBoundary> },
                        ],
                      },
                      {
                        element: <ProtectedRoute allowedRoles={['ADMIN']} />,
                        children: [
                          { path: '/curriculo', element: <RouteErrorBoundary><Curriculo /></RouteErrorBoundary> },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);

export default function App() {
  if (!isSupabaseConfigured) {
    return <MissingEnvScreen />;
  }

  return (
    <ErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <RouterProvider router={router} />
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
