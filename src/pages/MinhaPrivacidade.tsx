import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Shield, User, AlertTriangle, ShieldCheck, Loader2, KeyRound, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { logSecurityEvent } from '../services/securityLogService';
import { saveUserConsent } from '../services/lgpdService';
import { getSavedConsent, saveConsentLocal } from '../utils/lgpdConsent';
import { translateSupabaseError } from '../utils/supabaseErrors';
import { APP_CONFIG } from '../config/appConfig';
import DataExportButton from '../components/DataExportButton';
import ConsentToggle from '../components/ConsentToggle';
import DataSaverToggle from '../components/DataSaverToggle';
import { Skeleton, StatusBadge } from '../components/ui/UIPrimitives';

interface RelationWithName {
  nome: string;
}

interface PersonalProfile {
  nome: string;
  email: string;
  documento?: string;
  perfil: string;
  outrosDados: Record<string, string | string[]>;
}

const LABELS_CAMPO: Record<string, string> = {
  data_nascimento: 'Data de nascimento',
  sexo: 'Sexo',
  nome_responsavel: 'Responsável legal',
  telefone: 'Telefone',
  endereco: 'Endereço',
  escola: 'Unidade escolar',
  turma: 'Turma',
  cargo_sistema: 'Cargo no sistema',
  vinculo: 'Vínculo',
  departamento: 'Departamento',
  disciplinas: 'Componentes',
};

function mascararDocumento(valor?: string): string {
  if (!valor || valor === '---') return '---';
  const digitos = valor.replace(/\D/g, '');
  if (digitos.length === 11) {
    return `***.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-**`;
  }
  if (valor.length <= 4) return '****';
  return `${'*'.repeat(Math.max(valor.length - 2, 3))}${valor.slice(-2)}`;
}

function mascararTelefone(valor?: string): string {
  if (!valor || valor === '---') return '---';
  const digitos = valor.replace(/\D/g, '');
  if (digitos.length < 4) return '****';
  return `(**) *****-${digitos.slice(-4)}`;
}

export default function MinhaPrivacidade() {
  const { user } = useAuth();

  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<PersonalProfile | null>(null);
  const [cookieConsent, setCookieConsent] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const fetchProfileData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      if (user.role === 'ALUNO') {
        const { data: sessao } = await supabase.rpc('aluno_da_sessao');
        const proprio = (Array.isArray(sessao) ? sessao[0] : sessao) as { id: string; cpf: string | null } | undefined;

        const { data: alunos } = proprio?.id
          ? await supabase
              .from('alunos')
              .select('nome, data_nascimento, sexo, nome_responsavel, telefone, endereco, escolas(nome), turmas(nome)')
              .eq('id', proprio.id)
              .limit(1)
          : { data: null };

        if (alunos && alunos.length > 0) {
          const a = { ...alunos[0], cpf: proprio?.cpf || '' };
          setProfile({
            nome: a.nome,
            email: user.email,
            documento: a.cpf || '---',
            perfil: 'Aluno',
            outrosDados: {
              data_nascimento: a.data_nascimento || '---',
              sexo: a.sexo || '---',
              nome_responsavel: a.nome_responsavel || '---',
              telefone: a.telefone || '---',
              endereco: a.endereco || '---',
              escola: (Array.isArray(a.escolas) ? a.escolas[0]?.nome : (a.escolas as unknown as RelationWithName | null)?.nome) || '---',
              turma: (Array.isArray(a.turmas) ? a.turmas[0]?.nome : (a.turmas as unknown as RelationWithName | null)?.nome) || '---',
            },
          });
        }
      } else {
        const { data: usuarios } = await supabase
          .from('usuarios')
          .select('nome_completo, cargo, escolas(nome)')
          .eq('id', user.id)
          .limit(1);

        const { data: professores } = await supabase
          .from('professores')
          .select('id, nome, telefone, vinculo, departamento, disciplinas')
          .eq('email', user.email)
          .limit(1);

        const u = usuarios && usuarios.length > 0 ? usuarios[0] : null;
        const p = professores && professores.length > 0 ? professores[0] : null;
        let documento = '---';
        if (p?.id) {
          const { data: cpfs } = await supabase.rpc('cpfs_de_professores', { p_ids: [p.id] });
          documento = cpfs?.[0]?.cpf || '---';
        }

        setProfile({
          nome: u?.nome_completo || p?.nome || user.name,
          email: user.email,
          documento,
          perfil: user.role,
          outrosDados: {
            escola: (Array.isArray(u?.escolas) ? u?.escolas[0]?.nome : (u?.escolas as unknown as RelationWithName | null)?.nome) || '---',
            cargo_sistema: u?.cargo || '---',
            telefone: p?.telefone || '---',
            vinculo: p?.vinculo || '---',
            departamento: p?.departamento || '---',
            disciplinas: p?.disciplinas || [],
          },
        });
      }
    } catch (err) {
      console.error('Erro ao buscar dados do perfil de privacidade:', err);
    } finally {
      setLoading(false);
    }
  }, [user]);

  const backUrl = user?.role === 'ALUNO' ? '/portal-aluno' : '/turmas';

  useEffect(() => {
    if (user?.id) {
      fetchProfileData();
      const saved = getSavedConsent();
      if (saved) {
        setCookieConsent(saved.status === 'accepted');
      }
      const savedMarketing = localStorage.getItem('dc_digital_marketing_consent') === 'true';
      setMarketingConsent(savedMarketing);
    }
  }, [user, fetchProfileData]);

  const handleCookieConsentChange = async (checked: boolean) => {
    setCookieConsent(checked);
    const status = checked ? 'accepted' : 'declined';
    saveConsentLocal(status);

    await saveUserConsent({
      userId: user?.id,
      finalidade: 'Uso de cookies do sistema e termos legais',
      status: checked ? 'aceito' : 'recusado',
    });

    await logSecurityEvent({
      userId: user?.id,
      userEmail: user?.email,
      action: 'PERSONAL_DATA_CHANGE',
      entity: 'consentimento',
      metadata: { tipo_consentimento: 'cookies', aceito: checked },
    });
  };

  const handleMarketingConsentChange = async (checked: boolean) => {
    setMarketingConsent(checked);
    localStorage.setItem('dc_digital_marketing_consent', String(checked));

    await saveUserConsent({
      userId: user?.id,
      finalidade: 'Recebimento de notificações pedagógicas não obrigatórias',
      status: checked ? 'aceito' : 'revogado',
    });

    await logSecurityEvent({
      userId: user?.id,
      userEmail: user?.email,
      action: 'PERSONAL_DATA_CHANGE',
      entity: 'consentimento',
      metadata: { tipo_consentimento: 'marketing', aceito: checked },
    });
  };

  const prepareExportData = async () => {
    return {
      sistema: 'Diário Digital',
      data_exportacao: new Date().toISOString(),
      versao_politica: '1.0',
      titular: {
        id: user?.id,
        nome: profile?.nome || user?.name,
        email: profile?.email || user?.email,
        perfil: profile?.perfil || user?.role,
        documento: profile?.documento,
        detalhes: profile?.outrosDados || {},
      },
    };
  };

  const handleExportSuccess = async () => {
    await logSecurityEvent({
      userId: user?.id,
      userEmail: user?.email,
      action: 'DATA_EXPORT',
      entity: 'usuarios',
      entityId: user?.id,
      metadata: { formato: 'JSON', origem: 'Minha Privacidade' },
    });
  };

  const validarForcaSenha = (senha: string): string | null => {
    const minLen = user?.role === 'ALUNO' ? 10 : 8;
    if (senha.length < minLen) return `A senha deve ter no mínimo ${minLen} caracteres.`;
    if (!/[A-Z]/.test(senha)) return 'A senha deve conter pelo menos uma letra maiúscula.';
    if (!/[0-9]/.test(senha)) return 'A senha deve conter pelo menos um número.';
    return null;
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword) {
      setPasswordError('Informe sua senha atual para confirmar a alteração.');
      return;
    }

    if (password !== confirmPassword) {
      setPasswordError('As senhas não coincidem. Tente novamente.');
      return;
    }

    if (password === currentPassword) {
      setPasswordError('A nova senha deve ser diferente da senha atual.');
      return;
    }

    const forcaError = validarForcaSenha(password);
    if (forcaError) {
      setPasswordError(forcaError);
      return;
    }

    setPasswordLoading(true);
    try {
      const { error: reAuthError } = await supabase.auth.signInWithPassword({
        email: user?.email || '',
        password: currentPassword,
      });

      if (reAuthError) {
        setPasswordError('Senha atual incorreta. Verifique e tente novamente.');
        return;
      }

      const { error } = await supabase.auth.updateUser({
        password,
        current_password: currentPassword,
      });

      if (error) throw error;

      await logSecurityEvent({
        userId: user?.id,
        userEmail: user?.email || undefined,
        action: 'PERSONAL_DATA_CHANGE',
        entity: 'usuarios',
        entityId: user?.id,
        metadata: { descricao: 'Alteração de senha realizada pelo próprio usuário no Centro de Privacidade.' },
      });

      setPasswordSuccess('Senha alterada com sucesso!');
      setCurrentPassword('');
      setPassword('');
      setConfirmPassword('');
    } catch (err: unknown) {
      setPasswordError(translateSupabaseError(err));
    } finally {
      setPasswordLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 py-4" role="status" aria-label="Carregando dados de privacidade">
        <Skeleton className="h-16 w-full" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Skeleton className="h-64 md:col-span-2" />
          <Skeleton className="h-64" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 text-[var(--dd-ink)]">
      {/* Cabeçalho */}
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center pb-5 border-b border-[var(--dd-border)]">
        <div className="flex items-center gap-3.5">
          <Link to={backUrl} className="dd-icon-button shrink-0" title="Voltar" aria-label="Voltar">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] grid place-items-center shrink-0">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[var(--dd-ink)] leading-tight">Centro de Privacidade</h1>
              <p className="text-xs text-[var(--dd-ink-muted)] mt-0.5">Gerencie seus dados pessoais, senha e preferências LGPD</p>
            </div>
          </div>
        </div>
        <StatusBadge tone="success">Acesso seguro</StatusBadge>
      </div>

      {/* Grid de Seções */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Dados Pessoais Cadastrados */}
        <section className="md:col-span-2 dd-card p-5 sm:p-6 space-y-4">
          <h2 className="text-sm font-bold text-[var(--dd-ink)] flex items-center gap-2 border-b border-[var(--dd-border)] pb-3">
            <User className="w-4 h-4 text-[var(--dd-primary)]" />
            Dados cadastrados no sistema
          </h2>
          {profile ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div className="space-y-0.5">
                <span className="text-xs font-medium text-[var(--dd-ink-muted)] block">Nome</span>
                <p className="font-semibold text-[var(--dd-ink)]">{profile.nome}</p>
              </div>
              <div className="space-y-0.5">
                <span className="text-xs font-medium text-[var(--dd-ink-muted)] block">E-mail</span>
                <p className="font-semibold text-[var(--dd-ink)] break-all">{profile.email}</p>
              </div>
              <div className="space-y-0.5">
                <span className="text-xs font-medium text-[var(--dd-ink-muted)] block">Cargo / Perfil</span>
                <p className="font-semibold text-[var(--dd-ink)]">{profile.perfil}</p>
              </div>
              <div className="space-y-0.5">
                <span className="text-xs font-medium text-[var(--dd-ink-muted)] block">CPF / Matrícula</span>
                <p className="font-semibold text-[var(--dd-ink)] dd-tabular">{mascararDocumento(profile.documento)}</p>
              </div>

              {Object.entries(profile.outrosDados).map(([key, val]) => {
                const label = LABELS_CAMPO[key] || key.replace(/_/g, ' ');
                if (typeof val === 'object' && Array.isArray(val)) {
                  if (val.length === 0) return null;
                  return (
                    <div key={key} className="space-y-0.5 sm:col-span-2">
                      <span className="text-xs font-medium text-[var(--dd-ink-muted)] block">{label}</span>
                      <p className="font-semibold text-[var(--dd-ink)]">{val.join(', ')}</p>
                    </div>
                  );
                }
                return (
                  <div key={key} className="space-y-0.5">
                    <span className="text-xs font-medium text-[var(--dd-ink-muted)] block">{label}</span>
                    <p className="font-semibold text-[var(--dd-ink)]">
                      {key === 'telefone' ? mascararTelefone(String(val)) : String(val)}
                    </p>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-[var(--dd-ink-muted)]">Nenhum dado cadastrado localizado.</p>
          )}
        </section>

        {/* Ações Rápidas de Privacidade */}
        <section className="dd-card p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3.5">
            <h2 className="text-sm font-bold text-[var(--dd-ink)] flex items-center gap-2 border-b border-[var(--dd-border)] pb-3">
              <ShieldCheck className="w-4 h-4 text-[var(--dd-primary)]" />
              Portabilidade e direitos
            </h2>
            <p className="text-xs text-[var(--dd-ink-muted)] leading-relaxed">
              Solicite uma cópia estruturada dos seus dados ou peça alterações junto aos operadores.
            </p>

            <div className="flex flex-col gap-2 pt-1">
              <DataExportButton
                getData={prepareExportData}
                fileName={`dados_${(user?.id || 'usuario').slice(0, 8)}_diario_digital.json`}
                onExportSuccess={handleExportSuccess}
              />

              <Link
                to="/solicitacao-lgpd"
                state={{ tipo: 'correcao' }}
                className="dd-btn-secondary w-full !text-xs"
              >
                Solicitar correção de dados
              </Link>
            </div>
          </div>

          <div className="p-3.5 bg-rose-500/8 rounded-xl border border-rose-500/20 space-y-1.5">
            <h3 className="text-xs font-bold text-[var(--dd-status-pending)] flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Exclusão de conta
            </h3>
            <p className="text-[11px] text-[var(--dd-ink-muted)] leading-relaxed">
              A exclusão definitiva depende de obrigações legais de guarda acadêmica.
            </p>
            <Link
              to="/solicitacao-lgpd"
              state={{ tipo: 'exclusao' }}
              className="inline-block text-xs font-semibold text-[var(--dd-status-pending)] hover:underline pt-0.5"
            >
              Solicitar exclusão definitiva
            </Link>
          </div>
        </section>
      </div>

      {/* Economia de Internet */}
      <section className="dd-card p-5 sm:p-6 space-y-3">
        <h2 className="text-sm font-bold text-[var(--dd-ink)] border-b border-[var(--dd-border)] pb-3">
          Conexão e dados
        </h2>
        <p className="text-xs text-[var(--dd-ink-muted)]">
          Em regiões com internet lenta ou limitada, ative a economia para priorizar o essencial do diário e da sincronização.
        </p>
        <DataSaverToggle />
      </section>

      {/* Alterar Senha */}
      <section className="dd-card p-5 sm:p-6 space-y-4">
        <h2 className="text-sm font-bold text-[var(--dd-ink)] flex items-center gap-2 border-b border-[var(--dd-border)] pb-3">
          <KeyRound className="w-4 h-4 text-[var(--dd-primary)]" />
          Alterar senha de acesso
        </h2>
        <p className="text-xs text-[var(--dd-ink-muted)]">
          Defina uma nova senha forte com letra maiúscula e número para proteger sua conta.
        </p>

        {passwordError && (
          <div role="alert" className="p-3.5 bg-rose-500/10 text-[var(--dd-status-pending)] text-xs font-semibold rounded-xl border border-rose-500/25">
            {passwordError}
          </div>
        )}

        {passwordSuccess && (
          <div role="status" className="p-3.5 bg-emerald-500/10 text-[var(--dd-status-done)] text-xs font-semibold rounded-xl border border-emerald-500/25">
            {passwordSuccess}
          </div>
        )}

        <form onSubmit={handlePasswordChange} className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl pt-1">
          <div className="space-y-1.5 sm:col-span-2">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] block">Senha atual</label>
            <div className="relative max-w-sm">
              <input
                type={showCurrentPassword ? 'text' : 'password'}
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Digite sua senha atual"
                autoComplete="current-password"
                className="dd-input pr-11"
              />
              <button
                type="button"
                onClick={() => setShowCurrentPassword((visible) => !visible)}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-[var(--dd-ink-muted)] hover:text-[var(--dd-primary)]"
                aria-label={showCurrentPassword ? 'Ocultar senha' : 'Mostrar senha'}
                title={showCurrentPassword ? 'Ocultar senha' : 'Mostrar senha'}
              >
                {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] block">Nova senha</label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={user?.role === 'ALUNO' ? 10 : 8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={user?.role === 'ALUNO' ? 'Mínimo 10 caracteres' : 'Mínimo 8 caracteres'}
                autoComplete="new-password"
                className="dd-input pr-11"
              />
              <button
                type="button"
                onClick={() => setShowPassword((visible) => !visible)}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-[var(--dd-ink-muted)] hover:text-[var(--dd-primary)]"
                aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                title={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] block">Confirmar nova senha</label>
            <div className="relative">
              <input
                type={showConfirmPassword ? 'text' : 'password'}
                required
                minLength={user?.role === 'ALUNO' ? 10 : 8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repita a nova senha"
                autoComplete="new-password"
                className="dd-input pr-11"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((visible) => !visible)}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-[var(--dd-ink-muted)] hover:text-[var(--dd-primary)]"
                aria-label={showConfirmPassword ? 'Ocultar senha' : 'Mostrar senha'}
                title={showConfirmPassword ? 'Ocultar senha' : 'Mostrar senha'}
              >
                {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={passwordLoading}
              className="portal-button !px-5 !text-xs"
            >
              {passwordLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Salvando...
                </>
              ) : (
                'Salvar nova senha'
              )}
            </button>
          </div>
        </form>
      </section>

      {/* Gerenciamento de Consentimentos */}
      <section className="dd-card p-5 sm:p-6 space-y-4">
        <h2 className="text-sm font-bold text-[var(--dd-ink)] flex items-center gap-2 border-b border-[var(--dd-border)] pb-3">
          <Shield className="w-4 h-4 text-[var(--dd-primary)]" />
          Controle de consentimentos
        </h2>
        <p className="text-xs text-[var(--dd-ink-muted)]">
          Visualize e gerencie consentimentos opcionais concedidos nesta conta.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          <ConsentToggle
            label="Cookies Essenciais & Funcionalidades (Obrigatório)"
            description="Guarda o acesso à sua conta e uma cópia das aulas neste aparelho, para o diário funcionar sem internet e enviar os registros quando a conexão voltar. Não pode ser desativado."
            initialChecked={true}
            onChange={() => {}}
          />

          <ConsentToggle
            label="Cookies não essenciais / Analíticos"
            description="Permite que o sistema registre como as telas são usadas, para melhorar o desempenho. A escolha fica guardada neste aparelho."
            initialChecked={cookieConsent}
            onChange={handleCookieConsentChange}
          />

          <ConsentToggle
            label="Notificações pedagógicas opcionais"
            description="Permite o envio de alertas sobre pendências e relatórios curriculares não mandatórios. Você pode desativar a qualquer momento."
            initialChecked={marketingConsent}
            onChange={handleMarketingConsentChange}
          />
        </div>
      </section>

      <footer className="pt-2 text-center text-xs text-[var(--dd-ink-muted)]">
        © {APP_CONFIG.YEAR} DC Digital. Recursos de conformidade legal.
      </footer>
    </div>
  );
}
