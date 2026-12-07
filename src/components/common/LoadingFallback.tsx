import { useState, useEffect } from 'react';
import { RefreshCw, LogIn } from 'lucide-react';
import { clearAllLocalData } from '../../services/offlineStorage';

export default function LoadingFallback() {
  const [tookTooLong, setTookTooLong] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setTookTooLong(true);
    }, 5000);
    return () => clearTimeout(timer);
  }, []);

  const handleGoToLogin = async () => {
    const confirmed = window.confirm(
      'Isso limpará os dados locais em cache e voltará para a tela de login. Deseja continuar?'
    );
    if (!confirmed) return;
    try {
      await clearAllLocalData(true, false);
    } catch {
      // Ignore purge errors during emergency recovery
    }
    window.location.href = '/';
  };

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <div className="flex flex-col items-center gap-4 text-center max-w-sm">
        <div className="relative h-10 w-10">
          <div className="absolute inset-0 rounded-full border-2 border-[var(--dd-border)]" />
          <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-[var(--dd-primary)] animate-spin" />
        </div>

        <p className="text-xs font-medium text-[var(--dd-ink-muted)] tracking-wide">
          Carregando módulo…
        </p>

        {tookTooLong && (
          <div className="mt-2 dd-card p-4 w-full space-y-3 text-center">
            <p className="text-xs text-[var(--dd-ink-muted)]">
              O carregamento está demorando mais que o esperado.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="dd-secondary-button flex-1 !text-xs"
              >
                <RefreshCw size={13} /> Recarregar
              </button>
              <button
                type="button"
                onClick={() => void handleGoToLogin()}
                className="portal-button flex-1 !min-h-9 !text-xs"
              >
                <LogIn size={13} /> Ir para o Login
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
