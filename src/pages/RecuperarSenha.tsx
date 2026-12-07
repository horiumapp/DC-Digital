import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Loader2, ArrowLeft, ShieldAlert, Clock } from 'lucide-react';
import { Link } from 'react-router-dom';
import Background from '../components/Background';
import { PortalBrand } from '../components/common/PortalUI';
import { supabase } from '../lib/supabase';
import { APP_CONFIG } from '../config/appConfig';
import { translateSupabaseError } from '../utils/supabaseErrors';

const COOLDOWN_SECONDS = 60;
const MAX_ATTEMPTS = 3;
const LOCKOUT_DURATION_SECONDS = 300; // 5 minutos
const ATTEMPTS_WINDOW_MS = 15 * 60 * 1000; // 15 minutos

export default function RecuperarSenha() {
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Armazenamento de tentativas e bloqueios para proteção contra spam/abuso
  const [attempts, setAttempts] = useState<number>(() => {
    try {
      const stored = localStorage.getItem('dc_pwd_reset_attempts');
      const timestamp = localStorage.getItem('dc_pwd_reset_time');
      if (stored && timestamp && Date.now() - parseInt(timestamp, 10) < ATTEMPTS_WINDOW_MS) {
        return parseInt(stored, 10);
      }
    } catch {
      // Falha silenciosa se localStorage não estiver disponível
    }
    return 0;
  });

  const [lockoutSeconds, setLockoutSeconds] = useState<number>(() => {
    try {
      const until = localStorage.getItem('dc_pwd_reset_lockout_until');
      if (until) {
        const remaining = Math.ceil((parseInt(until, 10) - Date.now()) / 1000);
        return remaining > 0 ? remaining : 0;
      }
    } catch {
      // Ignorar erro
    }
    return 0;
  });

  const [cooldownSeconds, setCooldownSeconds] = useState<number>(() => {
    try {
      const until = localStorage.getItem('dc_pwd_reset_cooldown_until');
      if (until) {
        const remaining = Math.ceil((parseInt(until, 10) - Date.now()) / 1000);
        return remaining > 0 ? remaining : 0;
      }
    } catch {
      // Ignorar erro
    }
    return 0;
  });

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Efeito para decrementar os cronômetros de bloqueio/espera a cada segundo
  useEffect(() => {
    if (lockoutSeconds > 0 || cooldownSeconds > 0) {
      timerRef.current = setInterval(() => {
        setLockoutSeconds((prevLockout) => {
          if (prevLockout <= 1) return 0;
          return prevLockout - 1;
        });

        setCooldownSeconds((prevCooldown) => {
          if (prevCooldown <= 1) return 0;
          return prevCooldown - 1;
        });
      }, 1000);
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [lockoutSeconds, cooldownSeconds]);

  const registrarTentativa = useCallback(() => {
    const nextAttempts = attempts + 1;
    setAttempts(nextAttempts);

    try {
      localStorage.setItem('dc_pwd_reset_attempts', nextAttempts.toString());
      localStorage.setItem('dc_pwd_reset_time', Date.now().toString());

      if (nextAttempts >= MAX_ATTEMPTS) {
        const lockoutUntil = Date.now() + LOCKOUT_DURATION_SECONDS * 1000;
        localStorage.setItem('dc_pwd_reset_lockout_until', lockoutUntil.toString());
        setLockoutSeconds(LOCKOUT_DURATION_SECONDS);
      } else {
        const cooldownUntil = Date.now() + COOLDOWN_SECONDS * 1000;
        localStorage.setItem('dc_pwd_reset_cooldown_until', cooldownUntil.toString());
        setCooldownSeconds(COOLDOWN_SECONDS);
      }
    } catch {
      // Ignorar exceção de storage
    }
  }, [attempts]);

  const handleRecuperar = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (lockoutSeconds > 0) {
      setError(`Muitas tentativas consecutivas. Aguarde ${Math.ceil(lockoutSeconds / 60)} minuto(s) antes de solicitar novamente.`);
      return;
    }

    if (cooldownSeconds > 0) {
      setError(`Aguarde ${cooldownSeconds} segundo(s) antes de enviar nova solicitação.`);
      return;
    }

    setError(null);
    setSuccess(null);
    setIsLoading(true);

    const formData = new FormData(e.currentTarget);
    const email = (formData.get('email') as string || '').trim().toLowerCase();

    if (!email || !email.includes('@')) {
      setError('Por favor, informe um endereço de e-mail válido.');
      setIsLoading(false);
      return;
    }

    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/redefinir-senha`,
      });

      if (resetError) {
        // Tratar erro nativo de rate limit do Supabase
        const isRateLimit = resetError.status === 429 || 
          resetError.message.toLowerCase().includes('rate') || 
          resetError.message.toLowerCase().includes('over_email_send_rate_limit');

        if (isRateLimit) {
          registrarTentativa();
          setError('Limite de solicitações de e-mail atingido no momento. Por favor, aguarde alguns minutos antes de tentar novamente.');
          return;
        }

        throw resetError;
      }

      // Registro da tentativa e ativação de cooldown/lockout para segurança
      registrarTentativa();

      // Mensagem neutra anti-enumeração (não revela se o e-mail existe no banco)
      setSuccess('Se o e-mail informado estiver cadastrado no sistema, enviamos um link seguro de recuperação para a sua caixa de entrada. Por favor, verifique também a pasta de spam.');

    } catch (err: unknown) {
      registrarTentativa();
      const errMsg = err instanceof Error ? err.message : String(err);
      setError(translateSupabaseError(errMsg));
    } finally {
      setIsLoading(false);
    }
  };

  const isBlocked = lockoutSeconds > 0 || cooldownSeconds > 0;
  const activeWaitSeconds = lockoutSeconds > 0 ? lockoutSeconds : cooldownSeconds;

  return (
    <div className="dd-auth-shell min-h-dvh flex flex-col justify-between p-4 sm:p-6 relative overflow-hidden">
      <Background />
      <div className="relative z-10 w-full max-w-6xl mx-auto flex items-center justify-between">
        <PortalBrand />
      </div>

      <main className="relative w-full max-w-md mx-auto my-auto z-10 py-6">
        <section className="dd-card p-6 sm:p-8 shadow-lg">
          <div className="mb-6">
            <span className="portal-eyebrow">SEGURANÇA DA CONTA</span>
            <h1 className="text-2xl font-bold text-[var(--dd-ink)] mt-1">Recuperar senha</h1>
            <p className="text-[var(--dd-ink-muted)] mt-1.5 text-sm">
              Informe seu e-mail institucional para receber um link seguro de redefinição.
            </p>
          </div>

          {lockoutSeconds > 0 && (
            <div className="mb-5 p-3.5 bg-amber-500/10 text-amber-700 dark:text-amber-300 rounded-xl text-sm font-medium border border-amber-500/25 flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <strong className="block font-semibold">Proteção contra tentativas repetidas</strong>
                Aguarde {Math.ceil(lockoutSeconds / 60)} minuto(s) ({lockoutSeconds}s) antes de tentar novamente.
              </div>
            </div>
          )}

          {success && (
            <div className="mb-5 p-3.5 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 rounded-xl text-sm font-medium border border-emerald-500/25 text-center space-y-2">
              <p>{success}</p>
              {cooldownSeconds > 0 && (
                <div className="text-xs flex items-center justify-center gap-1 opacity-85">
                  <Clock className="w-3.5 h-3.5" />
                  Próximo reenvio disponível em {cooldownSeconds}s
                </div>
              )}
            </div>
          )}

          {error && !lockoutSeconds && (
            <div className="mb-5 p-3.5 bg-rose-500/10 text-rose-700 dark:text-rose-300 rounded-xl text-sm font-medium border border-rose-500/25 text-center">
              {error}
            </div>
          )}

          {!success && (
            <form onSubmit={handleRecuperar} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="email" className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">E-mail</label>
                <input
                  type="email"
                  id="email"
                  name="email"
                  placeholder="seu@email.com"
                  required
                  autoComplete="email"
                  disabled={isLoading || isBlocked}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-canvas)] text-[var(--dd-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--dd-primary)]/20 focus:border-[var(--dd-primary)] transition-all placeholder-[var(--dd-ink-muted)] text-sm font-medium disabled:opacity-50"
                />
              </div>

              <button
                type="submit"
                disabled={isLoading || isBlocked}
                className="portal-button w-full !py-3 !text-sm"
              >
                {isLoading ? (
                  <><Loader2 className="w-4 h-4 animate-spin" /> Processando…</>
                ) : isBlocked ? (
                  <><Clock className="w-4 h-4" /> Aguarde {activeWaitSeconds}s</>
                ) : (
                  'Enviar link de recuperação'
                )}
              </button>
            </form>
          )}

          <div className="mt-6 pt-5 border-t border-[var(--dd-border)] text-center">
            <Link to="/" className="text-sm text-[var(--dd-primary)] font-semibold hover:underline inline-flex items-center justify-center gap-1.5">
              <ArrowLeft className="w-4 h-4" />
              Voltar ao Login
            </Link>
          </div>
        </section>
      </main>

      <footer className="relative z-10 text-center text-[var(--dd-ink-muted)] text-xs">
        © {APP_CONFIG.YEAR} DC Digital. Todos os direitos reservados.
      </footer>
    </div>
  );
}

