import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import {
  ArrowLeft, Building2, ClipboardList,
  Plus, Edit2, Trash2, Mail,
  Crown
} from 'lucide-react';
import NovoUsuarioEscolarModal from '../../components/NovoUsuarioEscolarModal';
import ConfirmActionModal from '../../components/ConfirmActionModal';
import NovaEscolaModal from '../../components/NovaEscolaModal';
import { useToast } from '../../components/common/Toast';
import { getEscolaLogo } from '../../utils/escolaUtils';
import { translateSupabaseError } from '../../utils/supabaseErrors';
import { EmptyPanel, Skeleton, StatusBadge } from '../../components/ui/UIPrimitives';

import { type EscolaRow, type EscolaFormData } from './TabEscolas';

interface EscolaDetalhesProps {
  escola: EscolaRow;
  onVoltar: () => void;
  onEscolaAtualizada: () => void;
}

interface UsuarioEscolar {
  id: string;
  email: string;
  nome_completo: string;
  cargo: string;
  criado_em: string;
}

export default function EscolaDetalhes({ escola, onVoltar, onEscolaAtualizada }: EscolaDetalhesProps) {
  const { showError, showSuccess } = useToast();
  const [gestores, setGestores] = useState<UsuarioEscolar[]>([]);
  const [secretarios, setSecretarios] = useState<UsuarioEscolar[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal de novo usuário
  const [isUsuarioModalOpen, setIsUsuarioModalOpen] = useState(false);
  const [cargoParaCadastrar, setCargoParaCadastrar] = useState<'GESTOR' | 'SECRETARIO'>('GESTOR');
  const [_usuarioParaEditar, setUsuarioParaEditar] = useState<UsuarioEscolar | null>(null);

  // Modal de confirmação de exclusão
  const [usuarioParaExcluir, setUsuarioParaExcluir] = useState<UsuarioEscolar | null>(null);

  // Modal de edição da escola
  const [isEditEscolaModalOpen, setIsEditEscolaModalOpen] = useState(false);

  const fetchUsuarios = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('usuarios')
      .select('id, email, nome_completo, cargo, criado_em')
      .eq('escola_id', escola.id)
      .in('cargo', ['GESTOR', 'SECRETARIO'])
      .order('cargo')
      .order('nome_completo');

    if (error) {
      console.error('Erro ao buscar usuários da escola:', error);
      showError('Erro ao carregar equipe da escola.');
    } else if (data) {
      setGestores(data.filter(u => u.cargo === 'GESTOR'));
      setSecretarios(data.filter(u => u.cargo === 'SECRETARIO'));
    }
    setLoading(false);
  }, [escola.id, showError]);

   
  useEffect(() => {
    fetchUsuarios();
  }, [fetchUsuarios]);
   

  const handleCadastrarGestor = () => {
    setCargoParaCadastrar('GESTOR');
    setUsuarioParaEditar(null);
    setIsUsuarioModalOpen(true);
  };

  const handleCadastrarSecretario = () => {
    setCargoParaCadastrar('SECRETARIO');
    setUsuarioParaEditar(null);
    setIsUsuarioModalOpen(true);
  };

  const handleUsuarioCriado = () => {
    setIsUsuarioModalOpen(false);
    setUsuarioParaEditar(null);
    fetchUsuarios();
  };

  const handleConfirmDelete = async () => {
    if (!usuarioParaExcluir) return;

    try {
      // Remover vínculo com a escola (não deleta a conta)
      const { error } = await supabase
        .from('usuarios')
        .update({ escola_id: null, cargo: 'PROFESSOR' })
        .eq('id', usuarioParaExcluir.id);

      if (error) {
        showError(translateSupabaseError(error));
      } else {
        showSuccess(`${usuarioParaExcluir.nome_completo} foi desvinculado(a) desta escola.`);
        fetchUsuarios();
      }
    } catch {
      showError('Erro inesperado ao remover vínculo.');
    }
    setUsuarioParaExcluir(null);
  };

  const handleSaveEscola = async (dadosEscola: EscolaFormData) => {
    const { error } = await supabase
      .from('escolas')
      .update({
        nome: dadosEscola.nome,
        distrito: dadosEscola.localizacao,
        inep: dadosEscola.inep,
        diretor: dadosEscola.gestor,
        secretario: dadosEscola.secretario || null,
        status: dadosEscola.ativo ? 'Ativa' : 'Inativa',
        logo_url: dadosEscola.logo_url
      })
      .eq('id', escola.id);

    if (error) {
      showError(translateSupabaseError(error));
    } else {
      showSuccess('Dados da escola atualizados!');
      onEscolaAtualizada();
    }
    setIsEditEscolaModalOpen(false);
  };

  const escolaParaModal = {
    ...escola,
    localizacao: escola.distrito,
    gestor: escola.diretor,
    secretario: escola.secretario,
    ativo: escola.status === 'Ativa',
    logo_url: escola.logo_url
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="dd-card p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3 sm:items-center sm:gap-4">
            <button
              type="button"
              onClick={onVoltar}
              className="dd-btn-secondary h-10 w-10 shrink-0 p-0"
              aria-label="Voltar para a lista de escolas"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="text-lg font-semibold text-[var(--dd-ink)] sm:text-xl">
                  {escola.nome}
                </h3>
                <StatusBadge tone={escola.status === 'Ativa' ? 'success' : 'neutral'}>
                  {escola.status || 'Ativa'}
                </StatusBadge>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--dd-ink-muted)]">
                {escola.inep && (
                  <span className="font-mono font-medium dd-tabular">
                    INEP: {escola.inep}
                  </span>
                )}
                {escola.distrito && <span>{escola.distrito}</span>}
              </div>
            </div>
          </div>

          <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--dd-border)] bg-white p-1.5 self-start sm:self-center">
            <img
              src={getEscolaLogo(escola)}
              alt={`Logo ${escola.nome}`}
              className="max-h-full max-w-full object-contain"
              onError={(e) => {
                if (!e.currentTarget.src.endsWith('/semed.png')) {
                  e.currentTarget.src = '/semed.png';
                }
              }}
            />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-36 w-full rounded-2xl" />
          <Skeleton className="h-36 w-full rounded-2xl" />
          <Skeleton className="h-40 w-full rounded-2xl" />
        </div>
      ) : (
        <div className="space-y-5">
          {/* Bloco: Direção Escolar (Gestor) */}
          <div className="dd-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--dd-warning-soft)] text-[var(--dd-warning)]">
                  <Crown className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-[var(--dd-ink)]">Direção escolar</h4>
                  <p className="text-xs text-[var(--dd-ink-muted)]">Gestor(a) responsável pela unidade</p>
                </div>
              </div>
              {gestores.length === 0 && (
                <button
                  type="button"
                  onClick={handleCadastrarGestor}
                  className="dd-btn-primary h-9 gap-1.5 px-3.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Cadastrar gestor
                </button>
              )}
            </div>

            <div className="p-5">
              {gestores.length > 0 ? (
                <div className="space-y-2.5">
                  {gestores.map(gestor => (
                    <div
                      key={gestor.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-3.5"
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--dd-warning-soft)] text-sm font-semibold text-[var(--dd-warning)]">
                          {gestor.nome_completo?.split(' ').slice(0, 2).map(n => n[0]).join('') || '?'}
                        </div>
                        <div className="min-w-0">
                          <h5 className="truncate text-sm font-semibold text-[var(--dd-ink)]">{gestor.nome_completo}</h5>
                          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--dd-ink-muted)]">
                            <Mail className="h-3 w-3 shrink-0 text-[var(--dd-ink-subtle)]" />
                            <span className="truncate">{gestor.email}</span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setUsuarioParaExcluir(gestor)}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-danger-soft)] hover:text-[var(--dd-danger)]"
                        title="Desvincular gestor"
                        aria-label={`Desvincular gestor ${gestor.nome_completo || ''}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyPanel
                  icon={<Crown className="h-5 w-5" />}
                  title="Nenhum gestor vinculado"
                  description='Clique em "Cadastrar gestor" para vincular um(a) diretor(a).'
                />
              )}
            </div>
          </div>

          {/* Bloco: Secretaria */}
          <div className="dd-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)]">
                  <ClipboardList className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-[var(--dd-ink)]">Secretaria</h4>
                  <p className="text-xs text-[var(--dd-ink-muted)]">Equipe de secretários da escola</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCadastrarSecretario}
                className="dd-btn-primary h-9 gap-1.5 px-3.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Adicionar secretário
              </button>
            </div>

            <div className="p-5">
              {secretarios.length > 0 ? (
                <div className="space-y-2.5">
                  {secretarios.map(sec => (
                    <div
                      key={sec.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-3.5"
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--dd-primary-soft)] text-sm font-semibold text-[var(--dd-primary)]">
                          {sec.nome_completo?.split(' ').slice(0, 2).map(n => n[0]).join('') || '?'}
                        </div>
                        <div className="min-w-0">
                          <h5 className="truncate text-sm font-semibold text-[var(--dd-ink)]">{sec.nome_completo}</h5>
                          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--dd-ink-muted)]">
                            <Mail className="h-3 w-3 shrink-0 text-[var(--dd-ink-subtle)]" />
                            <span className="truncate">{sec.email}</span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setUsuarioParaExcluir(sec)}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-danger-soft)] hover:text-[var(--dd-danger)]"
                        title="Desvincular secretário"
                        aria-label={`Desvincular secretário ${sec.nome_completo || ''}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyPanel
                  icon={<ClipboardList className="h-5 w-5" />}
                  title="Nenhum secretário cadastrado"
                  description="Adicione um secretário escolar para dar suporte administrativo."
                />
              )}
            </div>
          </div>

          {/* Bloco: Dados da Escola */}
          <div className="dd-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--dd-border)] px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--dd-surface-alt)] text-[var(--dd-ink-muted)]">
                  <Building2 className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-[var(--dd-ink)]">Dados da escola</h4>
                  <p className="text-xs text-[var(--dd-ink-muted)]">Informações cadastrais da unidade</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsEditEscolaModalOpen(true)}
                className="dd-btn-secondary h-8 gap-1.5 px-3 text-xs"
              >
                <Edit2 className="h-3.5 w-3.5" />
                Editar
              </button>
            </div>

            <div className="p-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <span className="text-xs font-medium text-[var(--dd-ink-subtle)]">Nome</span>
                  <p className="text-sm font-semibold text-[var(--dd-ink)]">{escola.nome}</p>
                </div>
                <div className="space-y-1">
                  <span className="text-xs font-medium text-[var(--dd-ink-subtle)]">INEP</span>
                  <p className="font-mono text-sm font-semibold dd-tabular text-[var(--dd-ink)]">{escola.inep || '—'}</p>
                </div>
                <div className="space-y-1">
                  <span className="text-xs font-medium text-[var(--dd-ink-subtle)]">Localização</span>
                  <p className="text-sm font-medium text-[var(--dd-ink)]">{escola.distrito || '—'}</p>
                </div>
                <div className="space-y-1">
                  <span className="text-xs font-medium text-[var(--dd-ink-subtle)]">Status</span>
                  <div>
                    <StatusBadge tone={escola.status === 'Ativa' ? 'success' : 'neutral'}>
                      {escola.status || 'Ativa'}
                    </StatusBadge>
                  </div>
                </div>
                <div className="space-y-1">
                  <span className="text-xs font-medium text-[var(--dd-ink-subtle)]">Diretor(a) (registro)</span>
                  <p className="text-sm font-medium text-[var(--dd-ink)]">{escola.diretor || '—'}</p>
                </div>
                <div className="space-y-1">
                  <span className="text-xs font-medium text-[var(--dd-ink-subtle)]">Secretário(a) (registro)</span>
                  <p className="text-sm font-medium text-[var(--dd-ink)]">{escola.secretario || '—'}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modais */}
      <NovoUsuarioEscolarModal
        isOpen={isUsuarioModalOpen}
        onClose={() => {
          setIsUsuarioModalOpen(false);
          setUsuarioParaEditar(null);
        }}
        onSuccess={handleUsuarioCriado}
        cargo={cargoParaCadastrar}
        escolaId={escola.id}
        escolaNome={escola.nome}
      />

      <ConfirmActionModal
        isOpen={!!usuarioParaExcluir}
        onClose={() => setUsuarioParaExcluir(null)}
        onConfirm={handleConfirmDelete}
        title="Desvincular Usuário"
        message={
          <>
            Tem certeza que deseja desvincular <strong>{usuarioParaExcluir?.nome_completo}</strong> desta escola?
            O acesso será rebaixado para Professor.
          </>
        }
      />

      <NovaEscolaModal
        isOpen={isEditEscolaModalOpen}
        onClose={() => setIsEditEscolaModalOpen(false)}
        onSave={handleSaveEscola}
        escolaParaEditar={escolaParaModal}
      />
    </div>
  );
}
