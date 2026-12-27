import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, Send, ShieldCheck, CheckCircle2, AlertCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { submitLgpdRequest } from '../services/lgpdService';
import { useCaptcha } from '../hooks/useCaptcha';
import { APP_CONFIG } from '../config/appConfig';

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: {
        sitekey: string;
        callback: (token: string) => void;
        'expired-callback'?: () => void;
        'error-callback'?: () => void;
      }) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

const TURNSTILE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim();
type TipoSolicitacao = 'acesso' | 'correcao' | 'exclusao' | 'revogacao' | 'compartilhamento' | 'outro';

const TIPOS_VALIDOS: readonly TipoSolicitacao[] = [
  'acesso',
  'correcao',
  'exclusao',
  'revogacao',
  'compartilhamento',
  'outro',
];

export default function SolicitacaoLgpd() {
  const { user } = useAuth();
  const location = useLocation();
  const initialTipo = (location.state as { tipo?: string } | null)?.tipo;

  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [tipo, setTipo] = useState<TipoSolicitacao>(
    initialTipo && TIPOS_VALIDOS.includes(initialTipo as TipoSolicitacao)
      ? (initialTipo as TipoSolicitacao)
      : 'acesso',
  );
  const [mensagem, setMensagem] = useState('');
  const [website, setWebsite] = useState('');
  const [declaracao, setDeclaracao] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileContainerRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string | undefined>(undefined);

  const [isLoading, setIsLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const captcha = useCaptcha();

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || !turnstileContainerRef.current) return;

    const mountWidget = () => {
      if (!window.turnstile || !turnstileContainerRef.current || turnstileWidgetIdRef.current) return;
      turnstileWidgetIdRef.current = window.turnstile.render(turnstileContainerRef.current, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: (token: string) => setTurnstileToken(token),
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => setTurnstileToken(''),
      });
    };

    if (window.turnstile) {
      mountWidget();
    } else if (!document.getElementById('cf-turnstile-script')) {
      const script = document.createElement('script');
      script.id = 'cf-turnstile-script';
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = mountWidget;
      document.head.appendChild(script);
    }

    return () => {
      if (window.turnstile && turnstileWidgetIdRef.current) {
        window.turnstile.remove(turnstileWidgetIdRef.current);
        turnstileWidgetIdRef.current = undefined;
      }
    };
  }, [success]);

  useEffect(() => {
    if (user) {
      setNome(user.name || '');
      setEmail(user.email || '');
    }
  }, [user]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    if (!nome.trim()) {
      setError('Por favor, informe seu nome completo.');
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('Por favor, informe um endereço de e-mail válido.');
      return;
    }
    if (!mensagem.trim()) {
      setError('Por favor, descreva detalhadamente a sua solicitação.');
      return;
    }
    if (!declaracao) {
      setError('Você precisa marcar o termo declarando a veracidade das informações.');
      return;
    }

    if (TURNSTILE_SITE_KEY) {
      if (!turnstileToken) {
        setError('Complete a verificação anti-robô antes de enviar.');
        return;
      }
    } else if (!captcha.validateCaptcha()) {
      setError('Código de verificação incorreto. Tente novamente.');
      captcha.generateNewCaptcha();
      return;
    }

    setIsLoading(true);
    try {
      const { error: submitError } = await submitLgpdRequest({
        nome,
        email,
        tipo,
        mensagem,
        website,
        ...(TURNSTILE_SITE_KEY ? { captchaToken: turnstileToken } : {}),
      });

      if (submitError) throw submitError;

      setSuccess(true);
      setMensagem('');
      setDeclaracao(false);
      setTurnstileToken('');
      if (window.turnstile && turnstileWidgetIdRef.current) {
        window.turnstile.reset(turnstileWidgetIdRef.current);
      }
      captcha.generateNewCaptcha();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erro ao enviar solicitação. Por favor, tente novamente mais tarde.';
      setError(message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-6 text-[var(--dd-ink)]">
      <div className="flex items-center gap-3.5 pb-5 border-b border-[var(--dd-border)]">
        <Link
          to={user ? (user.role === 'ALUNO' ? '/portal-aluno' : '/turmas') : '/'}
          className="dd-icon-button shrink-0"
          title="Voltar"
          aria-label="Voltar"
        >
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] grid place-items-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h1 className="text-xl md:text-2xl font-bold text-[var(--dd-ink)]">
            Solicitação LGPD
          </h1>
        </div>
      </div>

      <p className="text-sm text-[var(--dd-ink-muted)] leading-relaxed max-w-[65ch]">
        Utilize este formulário oficial para solicitar direitos relativos aos seus dados pessoais tratados pelo Diário Digital, em conformidade com a Lei Geral de Proteção de Dados (LGPD).
      </p>

      {success ? (
        <div className="bg-emerald-500/10 border border-emerald-500/25 rounded-2xl p-6 text-center space-y-4">
          <CheckCircle2 className="w-11 h-11 text-[var(--dd-status-done)] mx-auto" />
          <div className="space-y-1.5">
            <h2 className="font-bold text-[var(--dd-ink)] text-base">Solicitação enviada com sucesso!</h2>
            <p className="text-xs sm:text-sm text-[var(--dd-ink-secondary)] leading-relaxed max-w-lg mx-auto">
              Registramos seu pedido no sistema. Nossa equipe administrativa analisará a solicitação e responderá diretamente no endereço de e-mail informado (<strong>{email}</strong>) dentro do prazo legal de até 15 dias.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSuccess(false)}
            className="text-xs font-semibold text-[var(--dd-primary)] hover:underline"
          >
            Enviar outra solicitação
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="relative space-y-5 max-w-2xl">
          {error && (
            <div role="alert" className="p-3.5 bg-rose-500/10 border border-rose-500/25 rounded-xl flex items-start gap-3 text-[var(--dd-status-pending)] text-xs sm:text-sm font-medium">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <p>{error}</p>
            </div>
          )}

          <div className="absolute -left-[10000px] h-0 w-0 overflow-hidden" aria-hidden="true">
            <input
              type="text"
              id="website"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="nome" className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
                Nome completo
              </label>
              <input
                type="text"
                id="nome"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="Seu nome completo"
                className="dd-input"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="email" className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
                E-mail de contato
              </label>
              <input
                type="email"
                id="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu@email.com"
                className="dd-input"
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="tipo" className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
              Tipo de solicitação
            </label>
            <select
              id="tipo"
              value={tipo}
              onChange={(e) => setTipo(e.target.value as TipoSolicitacao)}
              className="dd-select"
            >
              <option value="acesso">Confirmação e acesso simplificado aos meus dados</option>
              <option value="correcao">Correção de dados incompletos, inexatos ou desatualizados</option>
              <option value="exclusao">Exclusão/Eliminação de dados pessoais</option>
              <option value="revogacao">Revogação do consentimento</option>
              <option value="compartilhamento">Informações sobre compartilhamento com terceiros</option>
              <option value="outro">Outro pedido</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="mensagem" className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
              Mensagem detalhada
            </label>
            <textarea
              id="mensagem"
              value={mensagem}
              onChange={(e) => setMensagem(e.target.value)}
              placeholder="Descreva detalhadamente a sua solicitação..."
              rows={4}
              className="dd-textarea resize-none"
              required
            />
          </div>

          <label className="flex items-start gap-3 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={declaracao}
              onChange={(e) => setDeclaracao(e.target.checked)}
              className="mt-0.5 rounded border-[var(--dd-border-strong)] h-4 w-4 cursor-pointer"
            />
            <span className="text-xs text-[var(--dd-ink-muted)] leading-relaxed">
              Declaro que as informações fornecidas neste formulário são verdadeiras e exatas. Autorizo o uso dos dados informados exclusivamente para o atendimento e processamento desta solicitação de privacidade.
            </span>
          </label>

          <div className="space-y-2 border border-[var(--dd-border)] p-4 rounded-xl bg-[var(--dd-surface-subtle)]">
            <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
              Verificação de segurança
            </label>
            {TURNSTILE_SITE_KEY ? (
              <div ref={turnstileContainerRef} className="min-h-[65px] flex items-center" />
            ) : (
              <>
                <div className="flex gap-3 items-center">
                  <button
                    type="button"
                    onClick={captcha.generateNewCaptcha}
                    className="select-none bg-[var(--dd-surface)] text-[var(--dd-ink)] px-4 py-2 rounded-lg font-bold tracking-widest text-base border border-[var(--dd-border)] hover:border-[var(--dd-primary)] transition-colors flex items-center justify-center min-w-[84px] dd-tabular"
                    title="Clique para gerar outro código"
                    aria-label={`Código de verificação ${captcha.generatedCaptcha}. Pressione para gerar outro.`}
                  >
                    {captcha.generatedCaptcha}
                  </button>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="\d{4}"
                    required
                    placeholder="Digite os 4 números"
                    maxLength={4}
                    value={captcha.captchaInput}
                    onChange={(e) => captcha.setCaptchaInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="dd-input flex-1"
                  />
                </div>
                <p className="text-[11px] text-[var(--dd-ink-muted)]">
                  Digite os 4 números exibidos acima. Clique no código para recarregá-lo.
                </p>
                {captcha.captchaError && (
                  <p className="text-xs text-[var(--dd-status-pending)] font-semibold mt-1">Código incorreto. Tente novamente.</p>
                )}
              </>
            )}
          </div>

          <div className="pt-1">
            <button
              type="submit"
              disabled={isLoading}
              className="portal-button w-full !py-3 !text-sm"
            >
              {isLoading ? (
                'Processando...'
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  Enviar solicitação
                </>
              )}
            </button>
          </div>
        </form>
      )}

      <footer className="pt-5 border-t border-[var(--dd-border)] text-xs text-[var(--dd-ink-muted)]">
        © {APP_CONFIG.YEAR} DC Digital. Recursos de conformidade legal.
      </footer>
    </div>
  );
}
