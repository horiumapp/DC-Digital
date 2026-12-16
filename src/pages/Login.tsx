import { PortalBrand } from '../components/common/PortalUI';
import ThemeToggle from '../components/common/ThemeToggle';
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { Loader2, GraduationCap, Briefcase, Eye, EyeOff, ShieldCheck, WifiOff, BookOpenCheck, ArrowRight, HelpCircle } from 'lucide-react';
import { useCaptcha } from '../hooks/useCaptcha';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { translateSupabaseError } from '../utils/supabaseErrors';
import PrivacyLinksFooter from '../components/PrivacyLinksFooter';
import { logSecurityEvent } from '../services/securityLogService';
import { validarCPF } from '../utils/cpfUtils';
import { ADMIN_ROLES, SEMEC_ROLE } from '../constants/authConstants';
import { beginSessionClaim, claimActiveSession } from '../services/sessionGuard';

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

    const finishSessionClaim = beginSessionClaim();
    try {
      const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (signInError) throw signInError;

      // Invalida refresh tokens de outros navegadores/dispositivos em paralelo com o carimbo de sessão.
      const [{ error: othersError }, firstClaim] = await Promise.all([
        supabase.auth.signOut({ scope: 'others' }),
        claimActiveSession(),
      ]);
      if (othersError) {
        console.warn('[Login] Não foi possível encerrar outras sessões:', othersError.message);
      }

      // Carimbo no banco para derrubar clientes que ainda tenham access token válido.
      let claimedSession = firstClaim;
      if (!claimedSession) {
        claimedSession = await claimActiveSession();
      }
      if (!claimedSession) {
        console.warn('[Login] Falha ao registrar carimbo de sessão ativa.');
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        setError('Não foi possível validar sua sessão ativa. Tente entrar novamente.');
        return;
      }

      finishSessionClaim();
      
      if (signInData?.user) {
        void logSecurityEvent({
          userId: signInData.user.id,
          userEmail: email,
          action: 'LOGIN',
          metadata: { tipo_login: loginMode },
        }).catch(() => {});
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
      
      void logSecurityEvent({
        userEmail: email,
        action: 'LOGIN_FAILED',
        metadata: { tipo_login: loginMode, erro: errMsg },
      }).catch(() => {});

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
      finishSessionClaim();
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[var(--dd-canvas)] text-[var(--dd-ink)] grid lg:grid-cols-[1.08fr_0.92fr]">
      {/* Coluna Esquerda: Painel Arquitetural Dark Brand */}
      <aside className="hidden lg:flex flex-col justify-between p-10 xl:p-14 bg-[#10121C] text-[#F2F4F8] relative overflow-hidden border-r border-white/10">
        <div
          className="pointer-events-none absolute inset-0 opacity-35"
          style={{
            backgroundImage:
              'radial-gradient(circle at 18% 18%, rgba(101, 86, 227, 0.34), transparent 52%), radial-gradient(circle at 82% 84%, rgba(14, 147, 110, 0.2), transparent 50%), linear-gradient(to right, rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.035) 1px, transparent 1px)',
            backgroundSize: '100% 100%, 100% 100%, 48px 48px, 48px 48px',
          }}
          aria-hidden="true"
        />

        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src="/brand/dc-digital-icon.svg" alt="" width={38} height={38} className="rounded-xl" />
            <div>
              <span className="font-bold text-lg tracking-tight block leading-none" style={{ fontFamily: 'var(--font-display)' }}>
                DC <span className="text-[#9E95FA]">Digital</span>
              </span>
              <span className="text-[11px] text-slate-400 font-medium tracking-wide">Educação em Movimento</span>
            </div>
          </div>
        </div>

        <div className="relative z-10 max-w-xl my-auto py-10">
          <h1 className="text-4xl xl:text-[2.85rem] font-extrabold tracking-tight text-white leading-[1.1] mb-5">
            Gestão escolar e diário de classe em um só lugar.
          </h1>
          <p className="text-base text-slate-300 leading-relaxed max-w-lg mb-10">
            Planeje aulas, registre frequências e avaliações mesmo sem internet e acompanhe o desempenho de cada turma em tempo real.
          </p>

          <div className="divide-y divide-white/10 border-t border-b border-white/10">
            <div className="py-4 flex items-start gap-3.5">
              <span className="h-9 w-9 rounded-lg bg-[#6556E3]/20 text-[#A79EFA] grid place-items-center shrink-0 mt-0.5">
                <BookOpenCheck size={18} />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-white">Diário integrado à BNCC</h2>
                <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                  Chamada, objetos de conhecimento, avaliações e fechamento bimestral alinhados em um fluxo contínuo.
                </p>
              </div>
            </div>

            <div className="py-4 flex items-start gap-3.5">
              <span className="h-9 w-9 rounded-lg bg-emerald-500/15 text-emerald-400 grid place-items-center shrink-0 mt-0.5">
                <WifiOff size={18} />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-white">Operação offline-first</h2>
                <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                  Os registros ficam salvos localmente no dispositivo e sincronizam automaticamente quando a conexão retorna.
                </p>
              </div>
            </div>

            <div className="py-4 flex items-start gap-3.5">
              <span className="h-9 w-9 rounded-lg bg-sky-500/15 text-sky-400 grid place-items-center shrink-0 mt-0.5">
                <ShieldCheck size={18} />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-white">Controle por perfil e conformidade LGPD</h2>
                <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                  Acesso segmentado para gestão escolar, secretaria, docentes e portal do estudante.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-slate-400">
          <span>Secretaria, gestão escolar, professores e estudantes</span>
          <span>Conformidade LGPD</span>
        </div>
      </aside>

      {/* Coluna Direita: Autenticação */}
      <div className="dd-auth-shell flex flex-col justify-between p-4 sm:p-8 lg:p-10">
        <div className="w-full max-w-md mx-auto flex items-center justify-between lg:justify-end">
          <div className="lg:hidden">
            <PortalBrand />
          </div>
          <ThemeToggle />
        </div>

        <main className="w-full max-w-md mx-auto my-auto py-8">
          <div className="dd-card p-6 sm:p-8 shadow-[var(--dd-shadow-lg)]">
            <div className="mb-6">
              <h1 className="text-2xl font-bold text-[var(--dd-ink)]">Entrar na conta</h1>
              <p className="text-sm text-[var(--dd-ink-muted)] mt-1">
                Selecione seu perfil e informe suas credenciais de acesso.
              </p>
            </div>

            {/* Seletor Servidor / Estudante */}
            <div className="grid grid-cols-2 bg-[var(--dd-surface-subtle)] rounded-xl p-1 mb-6 border border-[var(--dd-border)]">
              <button
                type="button"
                aria-pressed={loginMode === 'servidor'}
                onClick={() => { setLoginMode('servidor'); setError(null); }}
                className={`flex items-center justify-center gap-2 py-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  loginMode === 'servidor'
                    ? 'bg-[var(--dd-surface)] text-[var(--dd-primary)] shadow-[var(--dd-shadow-xs)]'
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
                className={`flex items-center justify-center gap-2 py-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  loginMode === 'aluno'
                    ? 'bg-[var(--dd-surface)] text-[var(--dd-primary)] shadow-[var(--dd-shadow-xs)]'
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
                    className="dd-input"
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
                    className="dd-input dd-tabular"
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
                    className="dd-input pr-11"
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
                      className="cursor-pointer select-none bg-[var(--dd-surface)] text-[var(--dd-ink)] px-3.5 py-2 rounded-lg font-bold tracking-widest text-base border border-[var(--dd-border)] hover:border-[var(--dd-primary)] transition-colors flex items-center justify-center min-w-[80px] dd-tabular"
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
                      className="dd-input flex-1"
                    />
                  </div>
                  <p className="text-[11px] text-[var(--dd-ink-muted)]">
                    Clique no código para gerar um novo.
                  </p>
                  {captcha.captchaError && (
                    <p className="text-xs text-[var(--dd-status-pending)] font-semibold">Código incorreto. Tente novamente.</p>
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
        </main>

        <footer className="w-full max-w-md mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 pt-4 text-xs text-[var(--dd-ink-muted)]">
          <span>DC Digital · Educação em Movimento</span>
          <PrivacyLinksFooter />
        </footer>
      </div>
    </div>
  );
}
