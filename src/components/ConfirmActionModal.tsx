import React from 'react';
import { Trash2, AlertTriangle, Loader2 } from 'lucide-react';

interface ConfirmActionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: React.ReactNode;
  /** Ícone customizado (padrão: Trash2) */
  icon?: React.ReactNode;
  /** Texto do botão de confirmação (padrão: "Sim, excluir") */
  confirmLabel?: string;
  /** Variante de cor do botão (padrão: "danger") */
  variant?: 'danger' | 'warning';
  /** Mostra spinner no botão de confirmação */
  loading?: boolean;
  /** Desabilita o botão de confirmação por travas extras */
  confirmDisabled?: boolean;
  /** Conteúdo extra exibido entre a mensagem e os botões */
  children?: React.ReactNode;
}

export default function ConfirmActionModal({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  icon,
  confirmLabel = 'Sim, excluir',
  variant = 'danger',
  loading = false,
  confirmDisabled = false,
  children,
}: ConfirmActionModalProps) {
  if (!isOpen) return null;

  const colors = variant === 'danger'
    ? {
        bg: 'bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30',
        text: 'text-rose-600 dark:text-rose-400',
        btn: 'bg-rose-600 hover:bg-rose-700 focus-visible:ring-rose-500',
      }
    : {
        bg: 'bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30',
        text: 'text-amber-600 dark:text-amber-400',
        btn: 'bg-amber-600 hover:bg-amber-700 focus-visible:ring-amber-500',
      };

  const defaultIcon = variant === 'danger'
    ? <Trash2 className="w-5 h-5" />
    : <AlertTriangle className="w-5 h-5" />;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="bg-[var(--dd-surface)] border border-[var(--dd-border)] rounded-2xl shadow-2xl w-full max-w-sm flex flex-col p-6 text-center">
        <div className={`w-12 h-12 rounded-xl ${colors.bg} flex items-center justify-center mx-auto mb-4 ${colors.text}`}>
          {icon || defaultIcon}
        </div>
        <h3 id="confirm-modal-title" className="text-base font-bold text-[var(--dd-ink)] mb-1.5">{title}</h3>
        <p className="text-sm text-[var(--dd-ink-muted)] leading-relaxed mb-4">{message}</p>
        {children && <div className="mb-5 text-left">{children}</div>}
        <div className="flex gap-2.5 justify-center">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="flex-1 px-4 py-2.5 text-sm font-semibold text-[var(--dd-ink-secondary)] bg-[var(--dd-surface-subtle)] hover:bg-[var(--dd-border)] rounded-xl transition-colors disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading || confirmDisabled}
            className={`flex-1 px-4 py-2.5 text-sm font-semibold text-white ${colors.btn} rounded-xl transition-colors shadow-sm disabled:opacity-50 flex items-center justify-center gap-2`}
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
