import React, { useState, useEffect } from 'react';
import { Loader2, ArrowLeft } from 'lucide-react';
import { useNavigate, Link } from 'react-router-dom';
import Background from '../components/Background';
import { PortalBrand } from '../components/common/PortalUI';
import ThemeToggle from '../components/common/ThemeToggle';
import { supabase } from '../lib/supabase';
import { clearKeyCache } from '../lib/crypto';
import { clearAllLocalData } from '../services/offlineStorage';
import { clearLocalSessaoAtivaId } from '../services/sessionGuard';
import { APP_CONFIG } from '../config/appConfig';
import { translateSupabaseError } from '../utils/supabaseErrors';
import CampoSenha from '../components/CampoSenha';

/** SEC-05 FIX: mesma validação de força usada no Cadastro */
function validarForcaSenha(senha: string): string | null {
  if (senha.length < 8) return 'A senha deve ter no mínimo 8 caracteres.';
  if (!/[A-Z]/.test(senha)) return 'A senha deve conter pelo menos uma letra maiúscula.';
  if (!/[0-9]/.test(senha)) return 'A senha deve conter pelo menos um número.';
  return null;
}

export default function RedefinirSenha() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isVerifyingSession, setIsVerifyingSession] = useState(true);
  const [isSessionValid, setIsSessionValid] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const verifySessionAndCode = async () => {
      try {
        const searchParams = new URLSearchParams(window.location.search);
        const code = searchParams.get('code');

        if (code) {
          // Remove o código PKCE da barra de endereços antes de trocar pela sessão
          window.history.replaceState({}, document.title, window.location.pathname);
          const { data: exchangeData, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
          if (exchangeError || !exchangeData?.session) {
            console.error('[RedefinirSenha] Erro ao trocar código:', exchangeError);
            if (isMounted) {
              setError('O link de redefinição de senha é inválido ou expirou. Solicite um novo link de recuperação.');
              setIsSessionValid(false);
            }
            return;
          }
          if (isMounted) {
            setIsSessionValid(true);
            setError(null);
          }
          return;
        }

        // Sem código PKCE na URL: só permite se o fluxo veio de evento PASSWORD_RECOVERY (ex: hash/redirect)
        const hasRecoveryHash = window.location.hash.includes('type=recovery');
        if (hasRecoveryHash) {
          const { data: { session } } = await supabase.auth.getSession();
          if (isMounted && session) {
            setIsSessionValid(true);
            setError(null);
            return;
          }
        }

        if (isMounted) {
          setError('O link de redefinição de senha é inválido ou expirou. Solicite um novo link de recuperação.');
          setIsSessionValid(false);
        }
      } catch (err) {
        console.error('[RedefinirSenha] Erro na verificação da sessão:', err);
        if (isMounted) {
          setError('Ocorreu um erro ao validar seu link de recuperação. Tente novamente.');
          setIsSessionValid(false);
        }
      } finally {
        if (isMounted) {
          setIsVerifyingSession(false);
        }
      }
    };

    verifySessionAndCode();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' && session) {
        if (isMounted) {
          setIsSessionValid(true);
          setError(null);
        }
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const handleRedefinir = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    const formData = new FormData(e.currentTarget);
    const password = formData.get('password') as string;
    const confirmPassword = formData.get('confirmPassword') as string;

    if (password !== confirmPassword) {
      setError('As senhas não coincidem. Tente novamente.');
      setIsLoading(false);
      return;
    }

    // SEC-05 FIX: validar força da nova senha antes de atualizar
    const forcaError = validarForcaSenha(password);
    if (forcaError) {
      setError(forcaError);
      setIsLoading(false);
      return;
    }

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        throw new Error('Auth session missing');
      }

      const { error: resetError } = await supabase.auth.updateUser({ password });

      if (resetError) throw resetError;

      // Sai, limpa caches locais e manda pro login
      clearKeyCache();
      clearLocalSessaoAtivaId();
      await clearAllLocalData(false, true).catch(() => {});
      await supabase.auth.signOut();
      
      // Passa uma mensagem de sucesso para a página de Login via state
      navigate('/', { state: { successMessage: 'Senha atualizada com sucesso! Faça login com a nova senha.' } });

    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      setError(translateSupabaseError(errMsg));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="dd-auth-shell min-h-dvh flex flex-col justify-between p-4 sm:p-6 relative overflow-hidden">
      <Background />
      <div className="relative z-10 w-full max-w-6xl mx-auto flex items-center justify-between">
        <PortalBrand />
        <ThemeToggle />
      </div>

      <main className="relative w-full max-w-md mx-auto my-auto z-10 py-6">
        <section className="dd-card p-6 sm:p-8 shadow-lg">
          <div className="mb-6">
            <span className="portal-eyebrow">REDEFINIÇÃO DE SENHA</span>
            <h1 className="text-2xl font-bold text-[var(--dd-ink)] mt-1">Criar nova senha</h1>
            <p className="text-[var(--dd-ink-muted)] mt-1.5 text-sm">
              Sua redefinição foi validada. Escolha uma nova senha segura para sua conta.
            </p>
          </div>

          {isVerifyingSession ? (
            <div className="flex flex-col items-center justify-center py-8 gap-3 text-[var(--dd-ink-muted)]">
              <Loader2 className="w-7 h-7 animate-spin text-[var(--dd-primary)]" />
              <p className="text-sm font-medium">Validando link de recuperação…</p>
            </div>
          ) : (
            <>
              {error && (
                <div className="mb-5 p-3.5 bg-rose-500/10 text-rose-700 dark:text-rose-300 rounded-xl text-sm font-medium border border-rose-500/25 text-center">
                  {error}
                </div>
              )}

              {!isSessionValid ? (
                <div className="space-y-4 text-center">
                  <p className="text-[var(--dd-ink-muted)] text-sm">
                    Para sua segurança, solicite um novo e-mail de recuperação de senha.
                  </p>
                  <Link
                    to="/recuperar-senha"
                    className="portal-button w-full"
                  >
                    Solicitar novo link
                  </Link>
                </div>
              ) : (
                <form onSubmit={handleRedefinir} className="space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor="password" className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">Nova senha</label>
                    <CampoSenha
                      id="password"
                      name="password"
                      placeholder="••••••••"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-canvas)] text-[var(--dd-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--dd-primary)]/20 focus:border-[var(--dd-primary)] transition-all placeholder-[var(--dd-ink-muted)] text-sm font-medium"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="confirmPassword" className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">Confirmar nova senha</label>
                    <CampoSenha
                      id="confirmPassword"
                      name="confirmPassword"
                      placeholder="••••••••"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-canvas)] text-[var(--dd-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--dd-primary)]/20 focus:border-[var(--dd-primary)] transition-all placeholder-[var(--dd-ink-muted)] text-sm font-medium"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="portal-button w-full !py-3 !text-sm mt-2"
                  >
                    {isLoading ? (
                      <><Loader2 className="w-4 h-4 animate-spin" /> Atualizando…</>
                    ) : (
                      'Salvar nova senha'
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
            </>
          )}
        </section>
      </main>

      <footer className="relative z-10 text-center text-[var(--dd-ink-muted)] text-xs">
        © {APP_CONFIG.YEAR} DC Digital. Todos os direitos reservados.
      </footer>
    </div>
  );
}
