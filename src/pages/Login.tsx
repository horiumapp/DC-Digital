import { PortalBrand } from '../components/common/PortalUI';
import ThemeToggle from '../components/common/ThemeToggle';
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { Loader2, GraduationCap, Briefcase, Eye, EyeOff, ShieldCheck, WifiOff, BookOpenCheck, Sparkles, ArrowRight, HelpCircle } from 'lucide-react';
import { useCaptcha } from '../hooks/useCaptcha';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { translateSupabaseError } from '../utils/supabaseErrors';
import PrivacyLinksFooter from '../components/PrivacyLinksFooter';
import { logSecurityEvent } from '../services/securityLogService';
import { validarCPF } from '../utils/cpfUtils';
import { ADMIN_ROLES, SEMEC_ROLE } from '../constants/authConstants';
import { claimActiveSession } from '../services/sessionGuard';

const ALUNO_EMAIL_DOMAIN = 'aluno.dcdigital.local';

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const successMessage = location.state?.successMessage;
  const { user } = useAuth();

  // Redireciona automaticamente se o usuário já estiver logado
  useEffect(() => {
    if (user) {
      navigate(
        user.role === 'ALUNO'
          ? '/portal-aluno'
          : user.role === SEMEC_ROLE || ADMIN_ROLES.includes(user.role)
          ? '/administracao'
          : '/turmas',
        { replace: true }
      );
    }
  }, [user, navigate]);
  
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loginMode, setLoginMode] = useState<'servidor' | 'aluno'>('servidor');
  const [showPassword, setShowPassword] = useState(false);

  // UX LOCAL de tentativas e lockout timer
  const [failedAttempts, setFailedAttempts] = useState(() => {
    const stored = localStorage.getItem('dc_failed_attempts');
    return stored ? parseInt(stored, 10) : 0;
  });
  
  const [lockoutSeconds, setLockoutSeconds] = useState(() => {
    const until = localStorage.getItem('dc_lockout_until');
    if (until) {
      const remaining = Math.ceil((parseInt(until, 10) - Date.now()) / 1000);
      return remaining > 0 ? remaining : 0;
    }
    return 0;
  });

  const lockoutTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const captcha = useCaptcha();
  const showCaptcha = failedAttempts >= 3;

  const startLockout = useCallback((duration = 60) => {
    const until = Date.now() + duration * 1000;
    localStorage.setItem('dc_lockout_until', until.toString());
    setLockoutSeconds(duration);
  }, []);

  useEffect(() => {
    if (lockoutSeconds > 0) {
      lockoutTimer.current = setInterval(() => {
        setLockoutSeconds(prev => {
          if (prev <= 1) {
            clearInterval(lockoutTimer.current!);
            lockoutTimer.current = null;
            localStorage.removeItem('dc_lockout_until');
            setFailedAttempts(0);
            localStorage.setItem('dc_failed_attempts', '0');
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => {
      if (lockoutTimer.current) clearInterval(lockoutTimer.current);
    };
  }, [lockoutSeconds]);

  const handleRealLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (lockoutSeconds > 0) return;

    if (showCaptcha) {
      if (!captcha.validateCaptcha()) {
        setError('Código de verificação (Captcha) incorreto.');
        captcha.generateNewCaptcha();
        return;
      }
    }

    setError(null);
    setIsLoading(true);

    const formData = new FormData(e.currentTarget);
    let email: string;
    const password = formData.get('password') as string;

    if (loginMode === 'aluno') {
      const matricula = (formData.get('matricula') as string).trim().replace(/\D/g, '');
      if (!matricula || matricula.length !== 11) {
        setError('Informe o CPF completo (11 dígitos).');
        setIsLoading(false);
        return;
      }
      if (!validarCPF(matricula)) {
        setError('CPF inválido. Verifique os dígitos informados.');
        setIsLoading(false);
        return;
      }
      email = `${matricula}@${ALUNO_EMAIL_DOMAIN}`;
    } else {
      email = ((formData.get('email') as string) || '').trim().toLowerCase();
    }

    try {
      const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (signInError) throw signInError;

      // Invalida refresh tokens de outros navegadores/dispositivos.
      const { error: othersError } = await supabase.auth.signOut({ scope: 'others' });
      if (othersError) {
        console.warn('[Login] Não foi possível encerrar outras sessões:', othersError.message);
      }

      // Carimbo no banco para derrubar clientes que ainda tenham access token válido.
      let claimedSession = await claimActiveSession();
      if (!claimedSession) {
        claimedSession = await claimActiveSession();
      }
      if (!claimedSession) {
        console.warn('[Login] Falha ao registrar carimbo de sessão ativa.');
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        setError('Não foi possível validar sua sessão ativa. Tente entrar novamente.');
        return;
      }
      
      if (signInData?.user) {
        await logSecurityEvent({
          userId: signInData.user.id,
          userEmail: email,
          action: 'LOGIN',
          metadata: { tipo_login: loginMode },
        });
      }

      setFailedAttempts(0);
      localStorage.setItem('dc_failed_attempts', '0');
      localStorage.removeItem('dc_lockout_until');

      const role = signInData?.user?.app_metadata?.role;
      if (role === 'ALUNO') {
        navigate('/portal-aluno');
      } else if (role && (ADMIN_ROLES as readonly string[]).includes(role)) {
        navigate('/administracao');
      } else if (role) {
        navigate('/turmas');
      } else {
        navigate(loginMode === 'aluno' ? '/portal-aluno' : '/turmas');
      }

    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      
      await logSecurityEvent({
        userEmail: email,
        action: 'LOGIN_FAILED',
        metadata: { tipo_login: loginMode, erro: errMsg },
      });

      const nextAttempts = failedAttempts + 1;
      setFailedAttempts(nextAttempts);
      localStorage.setItem('dc_failed_attempts', nextAttempts.toString());

      if (nextAttempts >= 5) {
        startLockout(60);
        setError('Muitas tentativas falhas. Aguarde 60 segundos antes de tentar novamente.');
      } else {
        if (nextAttempts >= 3) {
          captcha.generateNewCaptcha();
        }
        if (loginMode === 'aluno' && errMsg.includes('Invalid login')) {
          setError('Matrícula ou senha incorreta. Verifique seus dados.');
        } else {
          setError(translateSupabaseError(errMsg));
        }
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[var(--dd-canvas)] text-[var(--dd-ink)] flex flex-col justify-between p-4 sm:p-6 lg:p-8 dd-auth-shell">
      <div className="w-full max-w-6xl mx-auto flex items-center justify-between">
        <PortalBrand />
        <ThemeToggle />
      </div>

      <main className="w-full max-w-6xl mx-auto my-auto py-8 grid gap-10 lg:grid-cols-[1.15fr_0.85fr] items-center">
        {/* Coluna Esquerda: Apresentação SaaS */}
        <section className="hidden lg:flex flex-col gap-6 pr-6">
          <div className="inline-flex items-center gap-2 self-start px-3 py-1 rounded-full border border-[var(--dd-primary-border)] bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] text-xs font-semibold">
            <Sparkles size={13} />
            Plataforma Educacional & Diário Digital
          </div>

          <h1 className="text-4xl xl:text-5xl font-extrabold tracking-tight text-[var(--dd-ink)] leading-[1.12]">
            Gestão escolar e diário de classe{' '}
            <span className="text-[var(--dd-primary)]">em um só lugar.</span>
          </h1>

          <p className="text-base text-[var(--dd-ink-muted)] leading-relaxed max-w-lg">
            Planeje aulas, lance frequências e notas mesmo sem internet, acompanhe indicadores em tempo real e conecte escola, professores e estudantes.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 max-w-xl pt-2">
            <div className="dd-card p-4 flex items-start gap-3">
              <span className="h-9 w-9 rounded-lg bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] grid place-items-center shrink-0">
                <BookOpenCheck size={18} />
              </span>
              <div>
                <strong className="block text-sm font-semibold text-[var(--dd-ink)]">Diário integrado</strong>
                <span className="text-xs text-[var(--dd-ink-muted)]">Frequência, conteúdos e avaliações alinhados à BNCC.</span>
              </div>
            </div>

            <div className="dd-card p-4 flex items-start gap-3">
              <span className="h-9 w-9 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 grid place-items-center shrink-0">
                <WifiOff size={18} />
              </span>
              <div>
                <strong className="block text-sm font-semibold text-[var(--dd-ink)]">Modo offline-first</strong>
                <span className="text-xs text-[var(--dd-ink-muted)]">Continue registrando aulas mesmo sem conexão estável.</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-[var(--dd-ink-muted)] pt-1">
            <ShieldCheck size={15} className="text-emerald-500 shrink-0" />
            <span>Ambiente protegido com controle de acesso por perfil e conformidade LGPD.</span>
          </div>
        </section>

        {/* Coluna Direita: Card de Acesso */}
        <section className="w-full max-w-md mx-auto lg:ml-auto lg:mr-0">
          <div className="dd-card p-6 sm:p-8 shadow-lg">
            <div className="mb-6">
              <span className="portal-eyebrow">ACESSO AO SISTEMA</span>
              <h2 className="text-2xl font-bold text-[var(--dd-ink)] mt-1">Entrar na conta</h2>
              <p className="text-sm text-[var(--dd-ink-muted)] mt-1">
                Selecione seu perfil e informe suas credenciais.
              </p>
            </div>

            {/* Seletor Servidor / Estudante */}
            <div className="grid grid-cols-2 bg-[var(--dd-surface-subtle)] rounded-xl p-1 mb-6 border border-[var(--dd-border)]">
              <button
                type="button"
                aria-pressed={loginMode === 'servidor'}
                onClick={() => { setLoginMode('servidor'); setError(null); }}
                className={`flex items-center justify-center gap-2 py-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  loginMode === 'servidor'
                    ? 'bg-[var(--dd-surface)] text-[var(--dd-primary)] shadow-sm'
                    : 'text-[var(--dd-ink-muted)] hover:text-[var(--dd-ink)]'
                }`}
              >
                <Briefcase className="w-4 h-4" />
                Servidor
              </button>
              <button
                type="button"
                aria-pressed={loginMode === 'aluno'}
                onClick={() => { setLoginMode('aluno'); setError(null); }}
                className={`flex items-center justify-center gap-2 py-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  loginMode === 'aluno'
                    ? 'bg-[var(--dd-surface)] text-[var(--dd-primary)] shadow-sm'
                    : 'text-[var(--dd-ink-muted)] hover:text-[var(--dd-ink)]'
                }`}
              >
                <GraduationCap className="w-4 h-4" />
                Estudante
              </button>
            </div>

            {successMessage && (
              <div className="mb-5 p-3.5 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 rounded-xl text-xs sm:text-sm font-medium border border-emerald-500/25 text-center">
                {successMessage}
              </div>
            )}

            {error && (
              <div className="mb-5 p-3.5 bg-rose-500/10 text-rose-700 dark:text-rose-300 rounded-xl text-xs sm:text-sm font-medium border border-rose-500/25 text-center">
                {error}
              </div>
            )}

            <form onSubmit={handleRealLogin} className="space-y-4">
              {loginMode === 'servidor' ? (
                <div className="space-y-1.5">
                  <label htmlFor="email" className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
                    E-mail institucional
                  </label>
                  <input
                    type="email"
                    id="email"
                    name="email"
                    placeholder="professor@escola.gov.br"
                    required
                    autoComplete="username"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-canvas)] text-[var(--dd-ink)] placeholder-[var(--dd-ink-muted)] text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[var(--dd-primary)]/20 focus:border-[var(--dd-primary)] transition-all"
                  />
                  <p className="text-[11px] leading-4 text-[var(--dd-ink-muted)]">Informe o e-mail vinculado à sua escola.</p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label htmlFor="matricula" className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
                    CPF do estudante
                  </label>
                  <input
                    type="text"
                    id="matricula"
                    name="matricula"
                    placeholder="000.000.000-00"
                    maxLength={14}
                    required
                    autoComplete="username"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-canvas)] text-[var(--dd-ink)] placeholder-[var(--dd-ink-muted)] text-sm font-medium dd-tabular focus:outline-none focus:ring-2 focus:ring-[var(--dd-primary)]/20 focus:border-[var(--dd-primary)] transition-all"
                  />
                  <p className="text-[11px] leading-4 text-[var(--dd-ink-muted)]">Informe os 11 dígitos do CPF cadastrado.</p>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between min-h-4">
                  <label htmlFor="password" className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
                    Senha de acesso
                  </label>
                  {loginMode === 'servidor' && (
                    <Link
                      to="/recuperar-senha"
                      className="text-xs leading-4 font-semibold text-[var(--dd-primary)] hover:underline"
                    >
                      Esqueceu a senha?
                    </Link>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    id="password"
                    name="password"
                    placeholder="••••••••"
                    required
                    minLength={8}
                    autoComplete="current-password"
                    className="w-full px-3.5 py-2.5 pr-11 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-canvas)] text-[var(--dd-ink)] placeholder-[var(--dd-ink-muted)] text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[var(--dd-primary)]/20 focus:border-[var(--dd-primary)] transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-[var(--dd-ink-muted)] hover:text-[var(--dd-ink)] transition-colors"
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    title={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {showCaptcha && (
                <div className="space-y-2 border border-[var(--dd-border)] p-3.5 rounded-xl bg-[var(--dd-surface-subtle)]">
                  <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
                    Código de verificação
                  </label>
                  <div className="flex gap-2.5 items-center">
                    <div
                      onClick={captcha.generateNewCaptcha}
                      className="cursor-pointer select-none bg-[var(--dd-surface)] text-[var(--dd-ink)] px-3.5 py-2 rounded-lg font-mono font-bold tracking-widest text-base border border-[var(--dd-border)] hover:border-[var(--dd-primary)] transition-colors flex items-center justify-center min-w-[80px]"
                      title="Clique para gerar outro código"
                    >
                      {captcha.generatedCaptcha}
                    </div>
                    <input
                      type="text"
                      required
                      placeholder="Digite o código"
                      value={captcha.captchaInput}
                      onChange={(e) => captcha.setCaptchaInput(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface)] text-[var(--dd-ink)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--dd-primary)]/20 focus:border-[var(--dd-primary)] transition-all"
                    />
                  </div>
                  <p className="text-[11px] text-[var(--dd-ink-muted)]">
                    Clique no código para gerar um novo.
                  </p>
                  {captcha.captchaError && (
                    <p className="text-xs text-rose-600 dark:text-rose-400 font-semibold">Código incorreto. Tente novamente.</p>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading || lockoutSeconds > 0}
                className="portal-button w-full !py-3 !text-sm mt-2"
              >
                {isLoading ? (
                  <><Loader2 className="w-4 h-4 animate-spin" /> Entrando no sistema…</>
                ) : lockoutSeconds > 0 ? (
                  `Aguarde ${lockoutSeconds}s para nova tentativa`
                ) : (
                  <>Entrar no sistema <ArrowRight className="w-4 h-4" /></>
                )}
              </button>
            </form>

            <div className="flex items-center gap-2 mt-6 pt-4 border-t border-[var(--dd-border)] text-xs text-[var(--dd-ink-muted)]">
              <HelpCircle size={15} className="shrink-0" />
              <span>Problemas no acesso? Procure a secretaria da sua escola.</span>
            </div>
          </div>
        </section>
      </main>

      <footer className="w-full max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 text-xs text-[var(--dd-ink-muted)]">
        <span>DC Digital · Educação em Movimento</span>
        <PrivacyLinksFooter />
      </footer>
    </div>
  );
}
