/**
 * SWUpdatePrompt.tsx — Prompt de atualização do Service Worker
 * 
 * Exibe um banner quando uma nova versão do app é detectada,
 * permitindo ao usuário recarregar para a versão mais recente.
 */
import { X, RefreshCw } from 'lucide-react';

interface SWUpdatePromptProps {
  onUpdate: () => void;
  onDismiss: () => void;
}

export default function SWUpdatePrompt({ onUpdate, onDismiss }: SWUpdatePromptProps) {
  return (
    <div
      className="fixed bottom-20 lg:bottom-6 left-4 right-4 sm:left-auto sm:right-6 sm:w-96 z-[9998]
        bg-[var(--dd-surface-elevated)] rounded-2xl shadow-[var(--dd-shadow-lg)] border border-[var(--dd-border)]
        p-5 animate-[slideIn_0.25s_ease-out]"
      role="alert"
      id="sw-update-prompt"
    >
      <div className="flex items-start gap-4">
        <div className="flex-shrink-0 w-10 h-10 rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] flex items-center justify-center">
          <RefreshCw className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-bold text-[var(--dd-ink)] mb-1">
            Nova versão disponível!
          </h3>
          <p className="text-xs text-[var(--dd-ink-muted)] mb-3">
            Uma atualização do Diário Digital está pronta. Atualize para a versão mais recente.
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={onUpdate}
              className="dd-btn-primary !min-h-8 !px-3.5 !text-xs"
            >
              Atualizar agora
            </button>
            <button
              onClick={onDismiss}
              className="dd-btn-secondary !min-h-8 !px-3.5 !text-xs"
            >
              Depois
            </button>
          </div>
        </div>
        <button
          onClick={onDismiss}
          className="flex-shrink-0 text-[var(--dd-ink-muted)] hover:text-[var(--dd-ink)] transition-colors"
          aria-label="Fechar"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
