import React, { useEffect, useMemo, useState } from 'react';
import { Globe2, Plus, Edit2, Power, ArrowRight } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../components/common/Toast';
import { EmptyPanel, Skeleton, StatusBadge } from '../../components/ui/UIPrimitives';
import ConfirmActionModal from '../../components/ConfirmActionModal';
import {
  alterarStatusRedeEnsino,
  atualizarRedeEnsino,
  criarRedeEnsino,
  listarRedesEnsino,
  type RedeEnsino,
  type RedeEnsinoInput,
} from '../../services/redesEnsinoService';

const EMPTY_FORM: RedeEnsinoInput = {
  nome: '',
  municipio: '',
  uf: '',
  codigo_ibge: '',
  cnpj: '',
  ativa: true,
};

interface TabRedesProps {
  redeAtivaId?: string;
  onSelecionarRede?: (redeId: string) => void;
}

export default function TabRedes({ redeAtivaId, onSelecionarRede }: TabRedesProps = {}) {
  const { user } = useAuth();
  const { showError, showSuccess } = useToast();
  const [redes, setRedes] = useState<RedeEnsino[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [redeParaAlternar, setRedeParaAlternar] = useState<RedeEnsino | null>(null);
  const [alternandoStatus, setAlternandoStatus] = useState(false);
  const [form, setForm] = useState<RedeEnsinoInput>(EMPTY_FORM);

  const redesOrdenadas = useMemo(() => {
    return [...redes].sort((a, b) => {
      if (a.ativa !== b.ativa) return a.ativa ? -1 : 1;
      return (a.nome || '').localeCompare(b.nome || '', 'pt-BR', { sensitivity: 'base' });
    });
  }, [redes]);

  useEffect(() => {
    let cancelled = false;
    async function carregar() {
      setLoading(true);
      try {
        const list = await listarRedesEnsino();
        if (!cancelled) setRedes(list);
      } catch (err) {
        if (!cancelled) {
          showError(err instanceof Error ? err.message : 'Erro ao carregar redes municipais.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void carregar();
    return () => {
      cancelled = true;
    };
  }, [showError]);

  if (user?.role !== 'ADMIN') return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingId) {
        const updated = await atualizarRedeEnsino(editingId, form);
        setRedes((prev) => prev.map((r) => (r.id === editingId ? updated : r)));
        showSuccess('Rede municipal atualizada com sucesso.');
      } else {
        const created = await criarRedeEnsino(form);
        setRedes((prev) => [...prev, created]);
        showSuccess('Rede municipal cadastrada com sucesso.');
      }
      setEditingId(null);
      setForm(EMPTY_FORM);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Não foi possível salvar a rede.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmToggleAtiva = async () => {
    if (!redeParaAlternar) return;
    setAlternandoStatus(true);
    try {
      const updated = await alterarStatusRedeEnsino(redeParaAlternar.id, !redeParaAlternar.ativa);
      setRedes((prev) => prev.map((r) => (r.id === redeParaAlternar.id ? updated : r)));
      showSuccess(`Rede "${updated.nome}" ${updated.ativa ? 'habilitada' : 'desabilitada'} com sucesso.`);
      setRedeParaAlternar(null);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Não foi possível alterar o status da rede.');
    } finally {
      setAlternandoStatus(false);
    }
  };

  const handleEdit = (rede: RedeEnsino) => {
    setEditingId(rede.id);
    setForm({
      nome: rede.nome,
      municipio: rede.municipio,
      uf: rede.uf,
      codigo_ibge: rede.codigo_ibge || '',
      cnpj: rede.cnpj || '',
      ativa: rede.ativa,
    });
  };

  return (
    <div className="flex flex-col gap-5">
      <form onSubmit={handleSubmit} className="dd-card space-y-4 p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[var(--dd-ink)]">
            {editingId ? 'Editar rede municipal' : 'Cadastrar rede municipal'}
          </h3>
          {editingId && (
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setForm(EMPTY_FORM);
              }}
              className="dd-btn-secondary h-8 px-3 text-xs"
            >
              Cancelar edição
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
          <input
            type="text"
            required
            placeholder="Nome da rede (ex: SEMED Belém)"
            value={form.nome}
            onChange={(e) => setForm({ ...form, nome: e.target.value })}
            className="dd-input h-9 text-sm xl:col-span-2"
          />
          <input
            type="text"
            required
            placeholder="Município"
            value={form.municipio}
            onChange={(e) => setForm({ ...form, municipio: e.target.value })}
            className="dd-input h-9 text-sm"
          />
          <input
            type="text"
            required
            maxLength={2}
            placeholder="UF (ex: PA)"
            value={form.uf}
            onChange={(e) => setForm({ ...form, uf: e.target.value.toUpperCase() })}
            className="dd-input h-9 text-sm"
          />
          <input
            type="text"
            maxLength={7}
            placeholder="IBGE (7 dígitos)"
            value={form.codigo_ibge || ''}
            onChange={(e) => setForm({ ...form, codigo_ibge: e.target.value.replace(/\D/g, '') })}
            className="dd-input h-9 text-sm dd-tabular"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            type="text"
            placeholder="CNPJ (opcional)"
            value={form.cnpj || ''}
            onChange={(e) => setForm({ ...form, cnpj: e.target.value })}
            className="dd-input h-9 w-full text-sm sm:w-64"
          />
          <button type="submit" disabled={saving} className="dd-btn-primary h-9 gap-2 px-4 text-xs">
            <Plus className="h-3.5 w-3.5" />
            {saving ? 'Salvando...' : editingId ? 'Salvar alterações' : 'Adicionar rede'}
          </button>
        </div>
      </form>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : redes.length === 0 ? (
        <EmptyPanel
          icon={<Globe2 className="h-5 w-5" />}
          title="Nenhuma rede cadastrada"
          description="Cadastre acima as redes municipais atendidas pelo DC Digital."
        />
      ) : (
        <div className="dd-card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--dd-border)] bg-[var(--dd-surface-alt)] text-xs text-[var(--dd-ink-muted)]">
              <tr>
                <th className="px-4 py-3 font-semibold">Rede</th>
                <th className="px-4 py-3 font-semibold">Município / UF</th>
                <th className="px-4 py-3 font-semibold">IBGE</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dd-border)]">
              {redesOrdenadas.map((rede) => (
                <tr key={rede.id}>
                  <td className="px-4 py-3 font-medium text-[var(--dd-ink)]">{rede.nome}</td>
                  <td className="px-4 py-3 text-[var(--dd-ink-muted)]">
                    {rede.municipio} / {rede.uf}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--dd-ink-subtle)]">
                    {rede.codigo_ibge || '—'}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge tone={rede.ativa ? 'success' : 'neutral'}>
                      {rede.ativa ? 'Ativa' : 'Inativa'}
                    </StatusBadge>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      {onSelecionarRede && (
                        <button
                          type="button"
                          onClick={() => onSelecionarRede(rede.id)}
                          className={
                            redeAtivaId === rede.id
                              ? 'dd-btn-primary h-8 gap-1.5 px-3 text-xs'
                              : 'dd-btn-secondary h-8 gap-1.5 px-3 text-xs'
                          }
                          title={`Abrir escolas, turmas e dados de ${rede.nome}`}
                        >
                          {redeAtivaId === rede.id ? 'Em uso' : 'Gerenciar'}
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setRedeParaAlternar(rede)}
                        className={
                          rede.ativa
                            ? 'dd-btn-secondary h-8 gap-1.5 px-3 text-xs text-[var(--dd-danger)]'
                            : 'dd-btn-primary h-8 gap-1.5 px-3 text-xs'
                        }
                        title={rede.ativa ? 'Desabilitar rede' : 'Habilitar rede'}
                        aria-label={`${rede.ativa ? 'Desabilitar' : 'Habilitar'} rede ${rede.nome}`}
                      >
                        <Power className="h-3.5 w-3.5" />
                        {rede.ativa ? 'Desabilitar' : 'Habilitar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEdit(rede)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-primary-soft)] hover:text-[var(--dd-primary)]"
                        title="Editar rede"
                        aria-label={`Editar rede ${rede.nome}`}
                      >
                        <Edit2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmActionModal
        isOpen={Boolean(redeParaAlternar)}
        onClose={() => !alternandoStatus && setRedeParaAlternar(null)}
        onConfirm={handleConfirmToggleAtiva}
        title={redeParaAlternar?.ativa ? 'Desabilitar rede municipal' : 'Habilitar rede municipal'}
        message={
          redeParaAlternar?.ativa ? (
            <>
              Deseja desabilitar a rede <strong>{redeParaAlternar.nome}</strong>? Os dados serão preservados e você poderá habilitá-la novamente quando quiser.
            </>
          ) : (
            <>
              Deseja habilitar novamente a rede <strong>{redeParaAlternar?.nome}</strong>?
            </>
          )
        }
        confirmLabel={redeParaAlternar?.ativa ? 'Sim, desabilitar' : 'Sim, habilitar'}
        variant="warning"
        loading={alternandoStatus}
      />
    </div>
  );
}
