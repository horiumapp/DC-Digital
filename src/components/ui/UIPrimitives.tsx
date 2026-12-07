import React, { useEffect, useId, type ReactNode } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';

const modalSizeMap = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  size?: keyof typeof modalSizeMap;
  footer?: ReactNode;
  children: ReactNode;
  disableBackdropClose?: boolean;
  hideHeader?: boolean;
  zIndexClass?: string;
}

/**
 * Contêiner de diálogo acessível e padronizado com suporte completo a Light/Dark mode e mobile.
 */
export function Modal({
  isOpen,
  onClose,
  title,
  description,
  icon,
  size = 'md',
  footer,
  children,
  disableBackdropClose = false,
  hideHeader = false,
  zIndexClass = 'z-[100]',
}: ModalProps) {
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !disableBackdropClose) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose, disableBackdropClose]);

  if (!isOpen) return null;

  return (
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/60 backdrop-blur-[3px]`}
      onClick={() => {
        if (!disableBackdropClose) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descId : undefined}
        onClick={(e) => e.stopPropagation()}
        style={{ animation: 'modalIn 180ms cubic-bezier(0.22, 1, 0.36, 1)' }}
        className={`w-full ${modalSizeMap[size]} max-h-[92dvh] flex flex-col bg-[var(--dd-surface-elevated)] text-[var(--dd-ink)] border border-[var(--dd-border)] rounded-t-2xl sm:rounded-2xl shadow-[var(--dd-shadow-lg)] overflow-hidden`}
      >
        {!hideHeader && (
          <div className="flex items-start justify-between gap-4 px-5 py-4 sm:px-6 border-b border-[var(--dd-border)] bg-[var(--dd-surface)] shrink-0">
            <div className="flex items-start gap-3 min-w-0">
              {icon && (
                <div className="h-9 w-9 rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] grid place-items-center shrink-0 mt-0.5">
                  {icon}
                </div>
              )}
              <div className="min-w-0">
                {title && (
                  <h2 id={titleId} className="text-base sm:text-lg font-bold text-[var(--dd-ink)] leading-snug">
                    {title}
                  </h2>
                )}
                {description && (
                  <p id={descId} className="text-xs sm:text-sm text-[var(--dd-ink-muted)] mt-0.5">
                    {description}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar janela"
              className="h-8 w-8 rounded-lg grid place-items-center text-[var(--dd-ink-muted)] hover:text-[var(--dd-ink)] hover:bg-[var(--dd-surface-subtle)] transition-colors shrink-0"
            >
              <X size={18} />
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5">{children}</div>

        {footer && (
          <div className="px-5 py-3.5 sm:px-6 border-t border-[var(--dd-border)] bg-[var(--dd-surface-subtle)] shrink-0 flex flex-wrap items-center justify-end gap-2.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

const badgeClassMap: Record<Tone, string> = {
  neutral: 'dd-pill dd-pill-neutral',
  primary: 'dd-pill dd-pill-primary',
  success: 'dd-pill dd-pill-success',
  warning: 'dd-pill dd-pill-warning',
  danger: 'dd-pill dd-pill-danger',
  info: 'dd-pill dd-pill-info',
};

export function StatusBadge({
  tone = 'neutral',
  children,
  className = '',
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return <span className={`${badgeClassMap[tone]} ${className}`}>{children}</span>;
}

const alertStyleMap: Record<Exclude<Tone, 'neutral' | 'primary'>, { wrap: string; icon: typeof Info }> = {
  info: {
    wrap: 'bg-sky-500/10 border-sky-500/25 text-sky-900 dark:text-sky-200',
    icon: Info,
  },
  success: {
    wrap: 'bg-emerald-500/10 border-emerald-500/25 text-emerald-900 dark:text-emerald-200',
    icon: CheckCircle2,
  },
  warning: {
    wrap: 'bg-amber-500/10 border-amber-500/28 text-amber-950 dark:text-amber-200',
    icon: AlertTriangle,
  },
  danger: {
    wrap: 'bg-rose-500/10 border-rose-500/25 text-rose-900 dark:text-rose-200',
    icon: AlertCircle,
  },
};

export function AlertBanner({
  tone = 'info',
  title,
  children,
  action,
  role,
  className = '',
}: {
  tone?: Exclude<Tone, 'neutral' | 'primary'>;
  title?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
  role?: 'alert' | 'status';
  className?: string;
}) {
  const { wrap, icon: Icon } = alertStyleMap[tone];
  return (
    <div
      role={role}
      className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-xs sm:text-sm ${wrap} ${className}`}
    >
      <Icon size={17} className="shrink-0 mt-0.5" aria-hidden="true" />
      <div className="min-w-0 flex-1 leading-relaxed">
        {title && <strong className="font-semibold mr-1">{title}</strong>}
        {children}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function Skeleton({ className = 'h-4 w-full' }: { className?: string }) {
  return <div className={`dd-skeleton ${className}`} aria-hidden="true" />;
}

export function TableSkeleton({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="dd-table-wrap" role="status" aria-label="Carregando registros">
      <div className="p-4 space-y-3">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div key={rIdx} className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {Array.from({ length: cols }).map((__, cIdx) => (
              <Skeleton key={cIdx} className="h-5 w-full" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function EmptyPanel({
  icon,
  title,
  description,
  action,
  className = '',
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center py-12 px-6 rounded-2xl border border-dashed border-[var(--dd-border-strong)] bg-[var(--dd-surface)] ${className}`}
    >
      {icon && (
        <div className="h-12 w-12 rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] grid place-items-center mb-3.5">
          {icon}
        </div>
      )}
      <h3 className="text-base font-bold text-[var(--dd-ink)]">{title}</h3>
      {description && (
        <p className="text-sm text-[var(--dd-ink-muted)] mt-1.5 max-w-md leading-relaxed">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
