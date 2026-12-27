import React from 'react';
import { RefreshCw } from 'lucide-react';

interface CaptchaProps {
  generatedCaptcha: string;
  captchaInput: string;
  setCaptchaInput: (v: string) => void;
  captchaError: boolean;
  generateNewCaptcha: () => void;
  className?: string;
}

export default function Captcha({
  generatedCaptcha,
  captchaInput,
  setCaptchaInput,
  captchaError,
  generateNewCaptcha,
  className = '',
}: CaptchaProps) {
  return (
    <div className={`border border-[var(--dd-border)] rounded-xl p-4 w-full max-w-xs bg-[var(--dd-surface)] ${className}`}>
      <div className="flex items-center gap-3">
        <div className="relative flex-1 h-14 rounded-lg bg-[var(--dd-surface-subtle)] border border-[var(--dd-border)] overflow-hidden flex items-center justify-center select-none">
          <div
            className="absolute inset-0 opacity-20 dark:opacity-15"
            style={{
              backgroundImage: 'radial-gradient(circle, currentColor 1px, transparent 1px)',
              backgroundSize: '8px 8px',
            }}
          />
          <div
            className="absolute inset-0 opacity-20 dark:opacity-15"
            style={{
              backgroundImage: 'linear-gradient(45deg, currentColor 1px, transparent 1px)',
              backgroundSize: '12px 12px',
            }}
          />
          <span
            className="text-2xl font-bold text-[var(--dd-primary)] tracking-[0.22em] relative z-10 dd-tabular"
            style={{ transform: 'rotate(-2deg)' }}
          >
            {generatedCaptcha}
          </span>
        </div>
        <button
          type="button"
          onClick={generateNewCaptcha}
          className="dd-icon-button shrink-0"
          aria-label="Gerar novo código de verificação"
          title="Gerar novo código"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>
      <div className="mt-3">
        <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)] mb-1">
          Código de verificação
        </label>
        <input
          type="text"
          inputMode="numeric"
          pattern="\d{4}"
          maxLength={4}
          value={captchaInput}
          onChange={(e) => setCaptchaInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
          placeholder="Digite os 4 números exibidos acima"
          className={`dd-input ${captchaError ? '!border-[var(--dd-status-pending)]' : ''}`}
        />
      </div>
    </div>
  );
}
