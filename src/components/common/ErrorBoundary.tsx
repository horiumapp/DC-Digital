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
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 font-sans">
          <div className="bg-white p-8 rounded-2xl shadow-xl border border-slate-100 text-center max-w-md w-full">
            <div className="text-6xl font-black text-rose-500 mb-4">Oops!</div>
            <h2 className="text-xl font-bold text-slate-800 mb-2">Algo deu errado</h2>
            <p className="text-slate-500 mb-6 text-sm">
              Ocorreu um erro inesperado no aplicativo. Tente recarregar a página ou voltar para o início.
            </p>
            {/* FIX #4: Ocultar detalhes do erro em produção para não expor informações internas */}
            {import.meta.env.DEV && this.state.error && (
              <pre className="mb-6 p-4 bg-slate-50 rounded-xl text-left text-xs font-mono text-slate-600 overflow-auto max-h-40 border border-slate-100">
                {this.state.error.message}
              </pre>
            )}
            <button
              onClick={this.handleReset}
              className="inline-flex items-center justify-center gap-2 w-full px-6 py-3.5 bg-[var(--dd-primary)] text-white font-bold rounded-xl hover:bg-[var(--dd-primary-hover)] transition shadow-lg shadow-[var(--dd-primary)]/20 active:scale-95"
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
