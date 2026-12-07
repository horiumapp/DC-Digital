import React, { Component, ErrorInfo, ReactNode } from 'react';
import { reportError } from '../../utils/errorReporting';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    // FIX #20: Usar módulo centralizado de telemetria em vez de console.error direto.
    // Facilita integração futura com Sentry/Datadog sem alterar este arquivo.
    reportError({
      error,
      errorInfo: { componentStack: errorInfo.componentStack },
      context: { boundary: 'global' },
    });
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null });
    window.location.href = '/';
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[var(--dd-canvas)] text-[var(--dd-ink)] flex items-center justify-center p-6">
          <div className="dd-card p-8 text-center max-w-md w-full shadow-[var(--dd-shadow-lg)]">
            <div className="text-5xl font-extrabold text-[var(--dd-status-pending)] mb-3">Oops!</div>
            <h2 className="text-xl font-bold text-[var(--dd-ink)] mb-2">Algo deu errado</h2>
            <p className="text-[var(--dd-ink-muted)] mb-6 text-sm leading-relaxed">
              Ocorreu um erro inesperado no aplicativo. Tente recarregar a página ou voltar para o início.
            </p>
            {/* FIX #4: Ocultar detalhes do erro em produção para não expor informações internas */}
            {import.meta.env.DEV && this.state.error && (
              <pre className="mb-6 p-4 bg-[var(--dd-surface-subtle)] rounded-xl text-left text-xs text-[var(--dd-ink-secondary)] overflow-auto max-h-40 border border-[var(--dd-border)]">
                {this.state.error.message}
              </pre>
            )}
            <button
              onClick={this.handleReset}
              className="dd-btn-primary w-full !py-3"
            >
              Recarregar e Ir para o Início
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
