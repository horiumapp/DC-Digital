import React, { useState } from 'react';
import { User, Mail, KeyRound, Loader2, Shield, Crown, Plus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useToast } from './common/Toast';
import CampoSenha from './CampoSenha';
import { AlertBanner, Modal } from './ui/UIPrimitives';

interface NovoUsuarioEscolarModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  cargo: 'GESTOR' | 'SECRETARIO';
  escolaId: string;
  escolaNome: string;
}

export default function NovoUsuarioEscolarModal({
  isOpen,
  onClose,
  onSuccess,
  cargo,
  escolaId,
  escolaNome,
}: NovoUsuarioEscolarModalProps) {
  const { showError, showSuccess } = useToast();
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState({
    nome: '',
    email: '',
    senha: '',
  });

  const cargoLabel = cargo === 'GESTOR' ? 'Gestor(a)' : 'Secretário(a)';
  const CargoIcon = cargo === 'GESTOR' ? Crown : Shield;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      if (!formData.nome.trim()) {
        showError('Informe o nome completo.');
        setLoading(false);
        return;
      }
      if (!formData.email.trim()) {
        showError('Informe o e-mail.');
        setLoading(false);
        return;
      }
      const senhaValida = formData.senha.length >= 8 && /[a-zA-Z]/.test(formData.senha) && /\d/.test(formData.senha);
      if (!senhaValida) {
        showError('A senha deve ter no mínimo 8 caracteres, incluindo letras e números.');
        setLoading(false);
        return;
      }

      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        showError('Sessão expirada. Faça login novamente.');
        setLoading(false);
        return;
      }

      const { data, error } = await supabase.functions.invoke('admin-create-user', {
        body: {
          nome: formData.nome.trim(),
          email: formData.email.trim().toLowerCase(),
          senha: formData.senha,
          cargo,
          escola_id: escolaId,
        },
      });

      if (error) {
        let message = 'Não foi possível criar a conta. Tente novamente.';
        if ('context' in error && error.context) {
          try {
            const response = await error.context.json();
            if (typeof response?.error === 'string' && response.error.trim()) message = response.error;
          } catch {
            /* mantém a mensagem padrão */
          }
        }
        console.error('Erro ao chamar admin-create-user:', message);
        showError(message);
        setLoading(false);
        return;
      }

      if (data?.error) {
        showError(data.error);
        setLoading(false);
        return;
      }

      showSuccess(`${cargoLabel} ${formData.nome.trim()} cadastrado(a) com sucesso!`);

      try {
        if (cargo === 'GESTOR') {
          await supabase.from('escolas').update({ diretor: formData.nome.trim() }).eq('id', escolaId);
        } else if (cargo === 'SECRETARIO') {
          await supabase.from('escolas').update({ secretario: formData.nome.trim() }).eq('id', escolaId);
        }
      } catch (syncErr) {
        console.warn('Aviso: Não foi possível atualizar campo em escolas:', syncErr);
      }

      setFormData({ nome: '', email: '', senha: '' });
      onSuccess();
    } catch (err: unknown) {
      console.error('Erro inesperado ao criar usuário:', err);
      showError('Erro inesperado ao criar a conta. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    if (!loading) {
      setFormData({ nome: '', email: '', senha: '' });
      onClose();
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={`Cadastrar ${cargoLabel}`}
      description={escolaNome}
      icon={<CargoIcon size={18} />}
      size="md"
      disableBackdropClose={loading}
      footer={
        <>
          <button type="button" onClick={handleClose} disabled={loading} className="dd-btn-secondary">
            Cancelar
          </button>
          <button type="submit" form="novo-usuario-escolar-form" disabled={loading} className="dd-btn-primary">
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Criando conta...
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                Cadastrar {cargoLabel}
              </>
            )}
          </button>
        </>
      }
    >
      <form id="novo-usuario-escolar-form" onSubmit={handleSubmit} className="space-y-4">
        <AlertBanner tone={cargo === 'GESTOR' ? 'warning' : 'info'}>
          {cargo === 'GESTOR'
            ? 'O gestor terá acesso para cadastrar professores e gerenciar esta escola.'
            : 'O secretário poderá cadastrar alunos e gerenciar turmas desta escola.'}
        </AlertBanner>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
            <User className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
            Nome completo
          </label>
          <input
            type="text"
            required
            disabled={loading}
            value={formData.nome}
            onChange={(e) => setFormData({ ...formData, nome: e.target.value })}
            className="dd-input disabled:opacity-50"
            placeholder="Ex: Maria da Silva"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
            <Mail className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
            E-mail de acesso
          </label>
          <input
            type="email"
            required
            disabled={loading}
            value={formData.email}
            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
            className="dd-input disabled:opacity-50"
            placeholder="email@exemplo.com"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
            Senha de acesso
          </label>
          <CampoSenha
            required
            disabled={loading}
            minLength={8}
            value={formData.senha}
            onChange={(e) => setFormData({ ...formData, senha: e.target.value })}
            autoComplete="new-password"
            className="dd-input disabled:opacity-50"
            placeholder="Mínimo 8 caracteres, com letras e números"
          />
          <p className="text-[11px] text-[var(--dd-ink-muted)]">
            Use pelo menos 8 caracteres, com letras e números. Compartilhe essa senha com o(a) {cargoLabel.toLowerCase()}. Ele(a) poderá alterá-la depois.
          </p>
        </div>
      </form>
    </Modal>
  );
}
