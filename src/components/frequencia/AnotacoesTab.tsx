import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { useToast } from '../common/Toast';
import { formatarDataParaExibicao } from '../../utils/dateUtils';
import { listarAnotacoes, removerAnotacao, salvarAnotacao } from '../../services/turmaServiceOffline';
import type { LocalAnotacao } from '../../lib/db';
import { useAsyncLock } from '../../hooks/useAsyncLock';
import { useUnsavedChangesWarning } from '../../hooks/useUnsavedChangesWarning';
import { translateSupabaseError } from '../../utils/supabaseErrors';
import { AlertBanner, StatusBadge } from '../ui/UIPrimitives';

interface AnotacoesTabProps {
  turmaAtiva: { id: string | number; componente?: string } | null;
  selectedDate: string;
  tempoAula: string;
  setTempoAula: (v: string) => void;
  disponiveisTempos: string[];
  disabled?: boolean;
}

export default function AnotacoesTab({
  turmaAtiva,
  selectedDate,
  tempoAula,
  setTempoAula,
  disponiveisTempos,
  disabled,
}: AnotacoesTabProps) {
  const [isAddingAnotacao, setIsAddingAnotacao] = useState(false);
  const [anotacoes, setAnotacoes] = useState<LocalAnotacao[]>([]);
  const [textoAnotacao, setTextoAnotacao] = useState('');
  const [carregando, setCarregando] = useState(false);

  const { showWarning, showSuccess, showError } = useToast();
  const { locked: isSaving, runLocked } = useAsyncLock();
  const disciplina = turmaAtiva?.componente || '';
  useUnsavedChangesWarning(isAddingAnotacao && textoAnotacao.trim().length > 0);

  const carregar = useCallback(async () => {
    if (!turmaAtiva || !selectedDate || !tempoAula || !disciplina) {
      setAnotacoes([]);
      return;
    }
    setCarregando(true);
    try {
      const lista = await listarAnotacoes(turmaAtiva.id, selectedDate, tempoAula, disciplina);
      setAnotacoes(lista);
    } catch {
      showError('Não foi possível carregar as anotações desta aula.');
    } finally {
      setCarregando(false);
    }
  }, [turmaAtiva, selectedDate, tempoAula, disciplina, showError]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const handleSave = async () => {
    if (!turmaAtiva || !disciplina) {
      showWarning('Escolha uma turma antes de anotar.');
      return;
    }
    if (!textoAnotacao.trim()) {
      showWarning('Por favor, descreva a anotação.');
      return;
    }
    await runLocked(async () => {
      try {
        await salvarAnotacao(turmaAtiva.id, selectedDate, tempoAula, disciplina, textoAnotacao);
        setIsAddingAnotacao(false);
        setTextoAnotacao('');
        showSuccess('Anotação guardada neste aparelho e enviada para sincronizar.');
        await carregar();
      } catch (err) {
        showError(translateSupabaseError(err));
      }
    });
  };

  const handleRemove = async (localId?: number) => {
    if (localId == null || isSaving) return;
    await runLocked(async () => {
      try {
        await removerAnotacao(localId);
        await carregar();
      } catch (err) {
        showError(translateSupabaseError(err));
      }
    });
  };

  return (
    <div className="space-y-5">
      {!isAddingAnotacao ? (
        <>
          <div className="bg-[var(--dd-surface-subtle)] border border-[var(--dd-border)] rounded-xl p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="w-full sm:w-64">
              <label className="block text-xs font-semibold text-[var(--dd-ink-muted)] mb-1">Tempo de aula</label>
              <select
                className="dd-select"
                value={tempoAula}
                onChange={(e) => setTempoAula(e.target.value)}
              >
                {disponiveisTempos.map((t: string) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            {!disabled && (
              <button
                type="button"
                onClick={() => setIsAddingAnotacao(true)}
                className="dd-btn-primary"
              >
                <Plus className="w-4 h-4" /> Adicionar anotação
              </button>
            )}
          </div>

          <p role="note" className="text-xs text-[var(--dd-ink-muted)]">
            A anotação fica ligada a esta turma, à data {formatarDataParaExibicao(selectedDate)} e ao {tempoAula || 'tempo selecionado'}.
          </p>

          {carregando && (
            <div role="status" className="text-sm text-[var(--dd-ink-muted)]">Carregando anotações…</div>
          )}

          {!carregando && anotacoes.length === 0 && (
            <AlertBanner tone="info" role="status">
              Nenhuma anotação para o {tempoAula || 'tempo selecionado'}.
            </AlertBanner>
          )}

          {anotacoes.length > 0 && (
            <div className="dd-table-wrap">
              <table className="dd-table min-w-[540px]">
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Tempo</th>
                    <th>Anotação</th>
                    <th>Estado</th>
                    {!disabled && <th className="w-16 text-center"><span className="sr-only">Ações</span></th>}
                  </tr>
                </thead>
                <tbody>
                  {anotacoes.map((anot) => (
                    <tr key={anot.localId ?? anot.id}>
                      <td className="text-[var(--dd-ink-muted)] dd-tabular">{formatarDataParaExibicao(anot.data)}</td>
                      <td className="text-[var(--dd-ink-muted)]">{anot.tempo}</td>
                      <td className="text-[var(--dd-ink)] font-medium">{anot.texto}</td>
                      <td>
                        <StatusBadge tone={anot.syncStatus === 'synced' ? 'success' : 'warning'}>
                          {anot.syncStatus === 'synced' ? 'Sincronizada' : 'Aguardando envio'}
                        </StatusBadge>
                      </td>
                      {!disabled && (
                        <td className="text-center">
                          <button
                            type="button"
                            onClick={() => void handleRemove(anot.localId)}
                            className="dd-icon-button !w-8 !min-h-8 text-[var(--dd-ink-muted)] hover:text-[var(--dd-status-pending)]"
                            aria-label="Excluir anotação"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <div className="space-y-5">
          <div className="w-full sm:w-64">
            <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)] mb-1.5">Tempo de aula</label>
            <input
              type="text"
              value={tempoAula}
              disabled
              className="dd-input opacity-70 cursor-not-allowed"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)] mb-1.5">Anotação</label>
            <textarea
              className="dd-textarea min-h-[120px] resize-y"
              value={textoAnotacao}
              onChange={(e) => setTextoAnotacao(e.target.value)}
              maxLength={4000}
              placeholder="Descreva aqui sua anotação pedagógica..."
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button type="button" onClick={() => void handleSave()} disabled={isSaving || disabled} className="dd-btn-primary">
              <Save className="w-4 h-4" /> Salvar anotação
            </button>
            <button type="button" onClick={() => setIsAddingAnotacao(false)} className="dd-btn-secondary">
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
