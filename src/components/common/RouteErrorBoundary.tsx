import React, { Component, ErrorInfo, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { reportError } from '../../utils/errorReporting';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

/**
 * ErrorBoundary por rota — isola crashes de páginas individuais
 * sem derrubar toda a aplicação. O usuário pode voltar ao início
 * sem precisar recarregar a aba.
 */
export default class RouteErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    reportError({
      error,
      errorInfo: { componentStack: errorInfo.componentStack },
      context: { boundary: 'route' },
    });
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="flex items-center justify-center p-6 min-h-[60vh]">
          <div className="dd-card p-6 sm:p-8 text-center max-w-md w-full shadow-[var(--dd-shadow-md)]">
            <div className="h-12 w-12 rounded-xl bg-amber-500/12 text-[var(--dd-status-partial)] grid place-items-center mx-auto mb-4">
              <AlertTriangle size={24} aria-hidden="true" />
            </div>
            <h2 className="text-xl font-bold text-[var(--dd-ink)] mb-2">
              Erro nesta página
            </h2>
            <p className="text-[var(--dd-ink-muted)] mb-6 text-sm leading-relaxed">
              Ocorreu um erro ao carregar esta página. As demais funcionalidades do sistema continuam disponíveis.
            </p>
            {import.meta.env.DEV && this.state.error && (
              <pre className="mb-6 p-4 bg-[var(--dd-surface-subtle)] rounded-xl text-left text-xs text-[var(--dd-ink-secondary)] overflow-auto max-h-40 border border-[var(--dd-border)]">
                {this.state.error.message}
              </pre>
            )}
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                onClick={this.handleReset}
                className="dd-btn-secondary flex-1 !py-2.5"
              >
                Tentar novamente
              </button>
              <Link
                to="/turmas"
                onClick={this.handleReset}
                className="dd-btn-primary flex-1 !py-2.5"
              >
                Ir ao Início
              </Link>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
