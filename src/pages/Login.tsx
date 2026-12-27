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
    <div className="relative min-h-dvh flex flex-col bg-[var(--dd-canvas)] text-[var(--dd-ink)] overflow-x-clip">
      {/* Camada atmosférica sutil de fundo (Light & Dark) */}
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden"
        aria-hidden="true"
      >
        <div
          className="absolute inset-0 opacity-90 dark:opacity-100"
          style={{
            backgroundImage:
              'radial-gradient(ellipse 68% 55% at 14% 16%, rgb(84 69 201 / 0.13), transparent 62%), radial-gradient(ellipse 52% 48% at 88% 82%, rgb(14 147 110 / 0.09), transparent 60%)',
          }}
        />
        <div
          className="absolute inset-0 opacity-[0.42] dark:opacity-[0.18]"
          style={{
            backgroundImage:
              'linear-gradient(to right, var(--dd-border) 1px, transparent 1px), linear-gradient(to bottom, var(--dd-border) 1px, transparent 1px)',
            backgroundSize: '64px 64px',
            maskImage:
              'radial-gradient(ellipse 85% 75% at 50% 42%, black 20%, transparent 82%)',
            WebkitMaskImage:
              'radial-gradient(ellipse 85% 75% at 50% 42%, black 20%, transparent 82%)',
          }}
        />
      </div>

      {/* Barra superior compacta e sem borda */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-5 sm:px-8 lg:px-10 pt-5 sm:pt-7 pb-2 flex items-center justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="/brand/dc-digital-icon.svg"
            alt=""
            width={40}
            height={40}
            className="rounded-xl shadow-[var(--dd-shadow-xs)] shrink-0 lg:block hidden"
          />
          <div className="hidden lg:block">
            <span
              className="font-extrabold text-[1.2rem] tracking-tight block leading-none text-[var(--dd-ink)]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              DC <span className="text-[var(--dd-primary)]">Digital</span>
            </span>
            <span className="text-[13px] text-[var(--dd-ink-muted)] font-medium leading-tight mt-0.5 block">
              Educação em movimento
            </span>
          </div>
          <div className="lg:hidden">
            <PortalBrand />
          </div>
        </div>

        <ThemeToggle />
      </header>

      {/* Palco principal de autenticação */}
      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-5 sm:px-8 lg:px-10 py-8 sm:py-10 lg:py-12 grid items-center gap-10 lg:grid-cols-[1.12fr_minmax(380px,436px)] xl:gap-16">
        {/* Coluna editorial aberta sobre o canvas */}
        <section className="hidden lg:flex flex-col justify-center max-w-xl">
          <h1
            className="font-extrabold text-[var(--dd-ink)] tracking-[-0.035em] leading-[1.06] mb-5"
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: 'clamp(2.5rem, 4.1vw, 3.65rem)',
            }}
          >
            Gestão escolar e diário de classe em um só lugar.
          </h1>
          <p className="text-[1.0625rem] text-[var(--dd-ink-secondary)] leading-[1.6] max-w-[46ch] mb-10">
            Planeje aulas, registre frequências mesmo offline e acompanhe o desempenho de cada turma com segurança.
          </p>

          {/* Lista editorial limpa com divisórias de 1px */}
          <ul className="divide-y divide-[var(--dd-border)] border-t border-b border-[var(--dd-border)]">
            <li className="py-4 flex items-start gap-4">
              <span className="h-10 w-10 rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] grid place-items-center shrink-0 mt-0.5">
                <BookOpenCheck size={19} aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-[0.9375rem] font-semibold text-[var(--dd-ink)] leading-snug">
                  Diário integrado à BNCC
                </h2>
                <p className="text-[0.875rem] text-[var(--dd-ink-muted)] mt-0.5 leading-relaxed">
                  Chamada, conteúdos, avaliações e fechamento bimestral alinhados em um fluxo contínuo.
                </p>
              </div>
            </li>

            <li className="py-4 flex items-start gap-4">
              <span className="h-10 w-10 rounded-xl bg-[var(--dd-mint-soft)] text-[var(--dd-mint)] grid place-items-center shrink-0 mt-0.5">
                <WifiOff size={19} aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-[0.9375rem] font-semibold text-[var(--dd-ink)] leading-snug">
                  Operação offline-first
                </h2>
                <p className="text-[0.875rem] text-[var(--dd-ink-muted)] mt-0.5 leading-relaxed">
                  Seus registros ficam salvos no dispositivo e sincronizam quando a conexão retorna.
                </p>
              </div>
            </li>

            <li className="py-4 flex items-start gap-4">
              <span className="h-10 w-10 rounded-xl bg-[var(--dd-info-soft)] text-[var(--dd-info)] grid place-items-center shrink-0 mt-0.5">
                <ShieldCheck size={19} aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-[0.9375rem] font-semibold text-[var(--dd-ink)] leading-snug">
                  Acesso por perfil e conformidade LGPD
                </h2>
                <p className="text-[0.875rem] text-[var(--dd-ink-muted)] mt-0.5 leading-relaxed">
                  Permissões isoladas por rede municipal para secretaria, escolas, docentes e estudantes.
                </p>
              </div>
            </li>
          </ul>
        </section>

        {/* Cartão elevado de autenticação */}
        <section
          aria-labelledby="login-heading"
          className="w-full max-w-[440px] mx-auto lg:mx-0 lg:ml-auto"
        >
          <div className="bg-[var(--dd-surface)] border border-[var(--dd-border)] rounded-[1.25rem] p-6 sm:p-8 shadow-[0_24px_60px_-24px_rgba(18,20,29,0.16)] dark:shadow-[0_28px_70px_-20px_rgba(0,0,0,0.72)]">
            <div className="mb-6">
              <h2
                id="login-heading"
                className="text-[1.625rem] font-extrabold tracking-[-0.025em] text-[var(--dd-ink)] leading-tight"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Entrar na conta
              </h2>
              <p className="text-[0.875rem] text-[var(--dd-ink-muted)] mt-1.5 leading-relaxed">
                Selecione seu perfil e informe suas credenciais.
              </p>
            </div>

            {/* Seletor segmentado Servidor / Estudante */}
            <div
              role="group"
              aria-label="Tipo de acesso"
              className="grid grid-cols-2 bg-[var(--dd-surface-subtle)] rounded-xl p-1 mb-6 border border-[var(--dd-border)]"
            >
              <button
                type="button"
                aria-pressed={loginMode === 'servidor'}
                onClick={() => { setLoginMode('servidor'); setError(null); }}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-[0.625rem] text-[0.84375rem] font-semibold cursor-pointer transition-[color,background-color,box-shadow] duration-150 ease-out ${
                  loginMode === 'servidor'
                    ? 'bg-[var(--dd-surface)] text-[var(--dd-primary)] shadow-[var(--dd-shadow-sm)]'
                    : 'text-[var(--dd-ink-muted)] hover:text-[var(--dd-ink)]'
                }`}
              >
                <Briefcase className="w-4 h-4" aria-hidden="true" />
                Servidor
              </button>
              <button
                type="button"
                aria-pressed={loginMode === 'aluno'}
                onClick={() => { setLoginMode('aluno'); setError(null); }}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-[0.625rem] text-[0.84375rem] font-semibold cursor-pointer transition-[color,background-color,box-shadow] duration-150 ease-out ${
                  loginMode === 'aluno'
                    ? 'bg-[var(--dd-surface)] text-[var(--dd-primary)] shadow-[var(--dd-shadow-sm)]'
                    : 'text-[var(--dd-ink-muted)] hover:text-[var(--dd-ink)]'
                }`}
              >
                <GraduationCap className="w-4 h-4" aria-hidden="true" />
                Estudante
              </button>
            </div>

            {successMessage && (
              <div
                role="status"
                className="mb-5 p-3.5 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 rounded-xl text-[0.84375rem] font-medium border border-emerald-500/25 text-center"
              >
                {successMessage}
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mb-5 p-3.5 bg-rose-500/10 text-rose-700 dark:text-rose-300 rounded-xl text-[0.84375rem] font-medium border border-rose-500/25 text-center"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleRealLogin} className="space-y-4">
              {loginMode === 'servidor' ? (
                <div className="space-y-1.5">
                  <label htmlFor="email" className="block text-[0.8125rem] font-semibold text-[var(--dd-ink-secondary)]">
                    E-mail institucional
                  </label>
                  <input
                    type="email"
                    id="email"
                    name="email"
                    placeholder="professor@escola.gov.br"
                    required
                    autoComplete="username"
                    className="dd-input !min-h-[46px] !px-3.5 !text-[0.9375rem]"
                  />
                  <p className="text-[0.8125rem] leading-5 text-[var(--dd-ink-muted)]">
                    Use o e-mail vinculado à sua escola.
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label htmlFor="matricula" className="block text-[0.8125rem] font-semibold text-[var(--dd-ink-secondary)]">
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
                    className="dd-input dd-tabular !min-h-[46px] !px-3.5 !text-[0.9375rem]"
                  />
                  <p className="text-[0.8125rem] leading-5 text-[var(--dd-ink-muted)]">
                    Informe os 11 dígitos do CPF cadastrado.
                  </p>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 min-h-5">
                  <label htmlFor="password" className="block text-[0.8125rem] font-semibold text-[var(--dd-ink-secondary)]">
                    Senha de acesso
                  </label>
                  {loginMode === 'servidor' && (
                    <Link
                      to="/recuperar-senha"
                      className="text-[0.8125rem] leading-5 font-semibold text-[var(--dd-primary)] hover:underline whitespace-nowrap"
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
                    placeholder="Digite sua senha"
                    required
                    minLength={8}
                    autoComplete="current-password"
                    className="dd-input !min-h-[46px] !pl-3.5 !pr-11 !text-[0.9375rem]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-[0.625rem] text-[var(--dd-ink-muted)] hover:text-[var(--dd-ink)] transition-colors duration-150 ease-out"
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    title={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  >
                    {showPassword ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
                  </button>
                </div>
              </div>

              {showCaptcha && (
                <div className="space-y-2.5 border border-[var(--dd-border)] p-3.5 rounded-xl bg-[var(--dd-surface-subtle)]">
                  <label className="block text-[0.8125rem] font-semibold text-[var(--dd-ink-secondary)]">
                    Código de verificação
                  </label>
                  <div className="flex gap-2.5 items-center">
                    <button
                      type="button"
                      onClick={captcha.generateNewCaptcha}
                      className="cursor-pointer select-none bg-[var(--dd-surface)] text-[var(--dd-ink)] px-3.5 py-2.5 rounded-lg font-bold tracking-widest text-base border border-[var(--dd-border)] hover:border-[var(--dd-primary)] transition-colors duration-150 ease-out flex items-center justify-center min-w-[88px] dd-tabular"
                      title="Clique para gerar outro código"
                    >
                      {captcha.generatedCaptcha}
                    </button>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="\d{4}"
                      maxLength={4}
                      required
                      placeholder="Digite os 4 números"
                      value={captcha.captchaInput}
                      onChange={(e) => captcha.setCaptchaInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      className="dd-input flex-1 !min-h-[44px]"
                    />
                  </div>
                  <p className="text-[0.8125rem] text-[var(--dd-ink-muted)]">
                    Clique no código para gerar um novo.
                  </p>
                  {captcha.captchaError && (
                    <p className="text-[0.8125rem] text-[var(--dd-status-pending)] font-semibold">
                      Código incorreto. Tente novamente.
                    </p>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading || lockoutSeconds > 0}
                className="portal-button w-full !min-h-[48px] !py-3 !text-[0.9375rem] !font-semibold !rounded-[0.75rem] mt-2"
              >
                {isLoading ? (
                  <><Loader2 className="w-4 h-4 animate-spin" /> Entrando no sistema…</>
                ) : lockoutSeconds > 0 ? (
                  <span className="dd-tabular">Aguarde {lockoutSeconds}s para nova tentativa</span>
                ) : (
                  <>Entrar no sistema <ArrowRight className="w-4 h-4" /></>
                )}
              </button>
            </form>

            <div className="flex items-start gap-2.5 mt-6 pt-5 border-t border-[var(--dd-border)] text-[0.8125rem] leading-5 text-[var(--dd-ink-muted)]">
              <HelpCircle size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
              <span>Problemas no acesso? Procure a secretaria da sua escola.</span>
            </div>
          </div>
        </section>
      </main>

      {/* Rodapé centralizado e equilibrado */}
      <div className="relative z-10 w-full max-w-6xl mx-auto px-5 sm:px-8 lg:px-10 pb-4">
        <PrivacyLinksFooter className="!py-4" />
      </div>
    </div>
  );
}
