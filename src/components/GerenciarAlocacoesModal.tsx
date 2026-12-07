import React, { useState, useEffect } from 'react';
import { Building2, Clock, Plus, Trash2, MapPin } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useToast } from './common/Toast';
import { Modal } from './ui/UIPrimitives';

interface EscolaItem {
  id: string;
  nome: string;
}

interface AlocacaoRow {
  id: string;
  escola_id: string;
  turno: string;
  escolas?: { nome: string } | { nome: string }[];
}

interface GerenciarAlocacoesModalProps {
  isOpen: boolean;
  onClose: () => void;
  professor: { id: string; nome: string } | null;
  onAlocacoesChanged: () => void;
}

const GerenciarAlocacoesModal = React.memo(function GerenciarAlocacoesModal({
  isOpen,
  onClose,
  professor,
  onAlocacoesChanged,
}: GerenciarAlocacoesModalProps) {
  const { showError, showSuccess, showWarning } = useToast();
  const [escolas, setEscolas] = useState<EscolaItem[]>([]);
  const [alocacoes, setAlocacoes] = useState<AlocacaoRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [novaAlocacao, setNovaAlocacao] = useState({
    escola_id: '',
    turno: 'Manhã',
  });

  const fetchEscolas = React.useCallback(async () => {
    const { data } = await supabase.from('escolas').select('id, nome').eq('status', 'Ativa').order('nome');
    if (data) setEscolas(data);
  }, []);

  const fetchAlocacoes = React.useCallback(async () => {
    if (!professor?.id) return;
    setLoading(true);
    const { data, error } = await supabase
      .from('professor_alocacoes')
      .select('id, escola_id, turno, escolas(nome)')
      .eq('professor_id', professor.id)
      .order('turno');

    if (error) {
      console.error('Erro ao buscar alocações', error);
    } else if (data) {
      setAlocacoes(data);
    }
    setLoading(false);
  }, [professor?.id]);

  useEffect(() => {
    if (isOpen && professor) {
      fetchEscolas();
      fetchAlocacoes();
    }
  }, [isOpen, professor, fetchEscolas, fetchAlocacoes]);

  const handleAddAlocacao = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!novaAlocacao.escola_id) {
      showWarning('Selecione uma escola.');
      return;
    }

    const jaExiste = alocacoes.find(
      (a) => a.escola_id === novaAlocacao.escola_id && a.turno === novaAlocacao.turno,
    );

    if (jaExiste) {
      showWarning('Este professor já está alocado nessa escola nesse mesmo turno.');
      return;
    }

    if (!professor?.id) return;

    setLoading(true);
    const { error } = await supabase.from('professor_alocacoes').insert([
      {
        professor_id: professor.id,
        escola_id: novaAlocacao.escola_id,
        turno: novaAlocacao.turno,
      },
    ]);

    if (error) {
      console.error(error);
      showError('Erro ao adicionar alocação: ' + error.message);
    } else {
      setNovaAlocacao({ escola_id: '', turno: 'Manhã' });
      showSuccess('Alocação adicionada com sucesso!');
      await fetchAlocacoes();
      onAlocacoesChanged();
    }
    setLoading(false);
  };

  const handleDeleteAlocacao = async (id: string) => {
    setLoading(true);
    const { error } = await supabase.from('professor_alocacoes').delete().eq('id', id);
    if (error) {
      showError('Erro ao remover alocação.');
    } else {
      showSuccess('Alocação removida com sucesso!');
      await fetchAlocacoes();
      onAlocacoesChanged();
    }
    setLoading(false);
  };

  if (!professor) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Gerenciar Alocações"
      description={`Professor(a): ${professor.nome}`}
      icon={<MapPin size={18} />}
      size="lg"
      footer={
        <button type="button" onClick={onClose} className="dd-btn-secondary">
          Fechar janela
        </button>
      }
    >
      <div className="space-y-6">
        <form onSubmit={handleAddAlocacao} className="bg-[var(--dd-surface-subtle)] p-4 sm:p-5 rounded-xl border border-[var(--dd-border)] space-y-4">
          <h3 className="text-sm font-bold text-[var(--dd-ink)] flex items-center gap-2">
            <Plus className="w-4 h-4 text-[var(--dd-primary)]" />
            Nova alocação
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
                Escola
              </label>
              <select
                required
                value={novaAlocacao.escola_id}
                onChange={(e) => setNovaAlocacao({ ...novaAlocacao, escola_id: e.target.value })}
                className="dd-select"
              >
                <option value="" disabled>Selecione uma escola</option>
                {escolas.map((escola) => (
                  <option key={escola.id} value={escola.id}>{escola.nome}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--dd-ink-secondary)] flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[var(--dd-ink-muted)]" />
                Turno
              </label>
              <select
                required
                value={novaAlocacao.turno}
                onChange={(e) => setNovaAlocacao({ ...novaAlocacao, turno: e.target.value })}
                className="dd-select"
              >
                <option value="Manhã">Manhã</option>
                <option value="Tarde">Tarde</option>
                <option value="Noite">Noite</option>
                <option value="Integral">Integral</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end">
            <button type="submit" disabled={loading} className="dd-btn-primary">
              {loading ? 'Adicionando...' : 'Adicionar vínculo'}
            </button>
          </div>
        </form>

        <div className="space-y-3">
          <h3 className="text-sm font-bold text-[var(--dd-ink)] border-b border-[var(--dd-border)] pb-2">
            Lotações atuais (<span className="dd-tabular">{alocacoes.length}</span>)
          </h3>

          {alocacoes.length === 0 ? (
            <div className="text-center py-8 bg-[var(--dd-surface-subtle)] border border-dashed border-[var(--dd-border-strong)] rounded-xl">
              <MapPin className="w-7 h-7 text-[var(--dd-ink-muted)] mx-auto mb-2" />
              <p className="text-sm text-[var(--dd-ink-muted)]">Este professor ainda não possui escolas vinculadas.</p>
            </div>
          ) : (
            <div className="grid gap-2.5">
              {alocacoes.map((aloc) => (
                <div
                  key={aloc.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-[var(--dd-surface)] border border-[var(--dd-border)] rounded-xl"
                >
                  <div className="flex items-start gap-3">
                    <div className="bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] p-2 rounded-lg shrink-0">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-[var(--dd-ink)]">
                        {Array.isArray(aloc.escolas) ? aloc.escolas[0]?.nome : aloc.escolas?.nome || 'Escola Desconhecida'}
                      </h4>
                      <div className="flex items-center gap-1.5 mt-0.5 text-xs text-[var(--dd-ink-muted)] font-medium">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Turno: {aloc.turno}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteAlocacao(aloc.id)}
                    disabled={loading}
                    className="dd-icon-button self-end sm:self-auto text-[var(--dd-ink-muted)] hover:text-[var(--dd-status-pending)]"
                    title="Remover alocação"
                    aria-label="Remover alocação"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
});

export default GerenciarAlocacoesModal;
