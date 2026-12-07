import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { translateSupabaseError } from '../utils/supabaseErrors';
import CampoSenha from './CampoSenha';

function validarSenha(senha: string, aluno: boolean): string | null {
  const minimo = aluno ? 10 : 8;
  if (senha.length < minimo) return `A senha deve ter no mínimo ${minimo} caracteres.`;
  if (!/[A-Za-z]/.test(senha) || !/[0-9]/.test(senha)) {
    return 'A senha deve incluir letras e números.';
  }
  return null;
}

export default function TrocaSenhaObrigatoria() {
  const { user, logout, refreshUser } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const password = String(formData.get('password') || '');
    const confirmPassword = String(formData.get('confirmPassword') || '');
    if (password !== confirmPassword) {
      setError('As senhas não coincidem.');
      return;
    }
    const forca = validarSenha(password, user?.role === 'ALUNO');
    if (forca) {
      setError(forca);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('admin-create-user', {
        body: { action: 'change-own-password', senha: password },
      });
      if (invokeError || data?.error) {
        throw new Error(data?.error || invokeError?.message || 'Não foi possível alterar a senha.');
      }
      const { error: refreshError } = await supabase.auth.refreshSession();
      if (refreshError) throw refreshError;
      await refreshUser();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      setError(translateSupabaseError(message));
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen dd-auth-shell flex items-center justify-center p-6">
      <form onSubmit={handleSubmit} className="dd-card p-7 sm:p-8 max-w-md w-full space-y-4 shadow-[var(--dd-shadow-lg)]">
        <div>
          <h1 className="text-xl font-bold text-[var(--dd-ink)]">Defina sua senha</h1>
          <p className="text-sm text-[var(--dd-ink-muted)] mt-1">
            A senha temporária precisa ser trocada antes de entrar no diário.
          </p>
        </div>
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]" htmlFor="password">Nova senha</label>
          <CampoSenha id="password" name="password" autoComplete="new-password" required className="dd-input" />
        </div>
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]" htmlFor="confirmPassword">Confirmar senha</label>
          <CampoSenha id="confirmPassword" name="confirmPassword" autoComplete="new-password" required className="dd-input" />
        </div>
        {error && (
          <p className="text-xs sm:text-sm font-medium text-[var(--dd-status-pending)] bg-rose-500/10 border border-rose-500/25 rounded-xl px-3.5 py-2.5">
            {error}
          </p>
        )}
        <button type="submit" disabled={loading} className="dd-btn-primary w-full !py-3">
          {loading ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : 'Salvar senha'}
        </button>
        <button type="button" onClick={() => logout()} className="dd-btn-ghost w-full !text-xs">
          Sair
        </button>
      </form>
    </div>
  );
}
