import { useCallback, useEffect, useMemo, useState } from 'react';
import { Clock, CheckCircle2, XCircle, Send, History, AlertCircle } from 'lucide-react';
import { AlertBanner, Modal, StatusBadge } from './ui/UIPrimitives';
import {
  decidirSolicitacaoReabertura,
  formatarPrazoReabertura,
  isReaberturaAtiva,
  listarSolicitacoesReabertura,
  solicitarReaberturaPeriodo,
  type SolicitacaoReabertura,
} from '../services/reaberturaService';

interface SolicitacoesReaberturaPanelProps {
  turmaId: string;
  disciplina: string;
  periodo: string;
  isFechado: boolean;
  reabertoAteAtual?: string | null;
  canGerenciar: boolean;
  userId?: string;
  onUpdated?: () => void;
  onNotify?: {
    showSuccess: (msg: string) => void;
    showError: (msg: string) => void;
  };
}

const OPCOES_PRAZO_HORAS = [
  { label: '24 horas', value: 24 },
  { label: '48 horas', value: 48 },
  { label: '72 horas', value: 72 },
  { label: '7 dias', value: 168 },
];

export function SolicitacoesReaberturaPanel({
  turmaId,
  disciplina,
  periodo,
  isFechado,
  reabertoAteAtual,
  canGerenciar,
  userId,
  onUpdated,
  onNotify,
}: SolicitacoesReaberturaPanelProps) {
  const showError = (msg: string) => onNotify?.showError(msg);
  const showSuccess = (msg: string) => onNotify?.showSuccess(msg);
  const [solicitacoes, setSolicitacoes] = useState<SolicitacaoReabertura[]>([]);
  const [loading, setLoading] = useState(false);

  // Modal de solicitação (Professor)
  const [modalSolicitarAberto, setModalSolicitarAberto] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);

  // Decisão (Gestão)
  const [horasPorId, setHorasPorId] = useState<Record<string, number>>({});
  const [recusaAlvo, setRecusaAlvo] = useState<SolicitacaoReabertura | null>(null);
  const [observacaoRecusa, setObservacaoRecusa] = useState('');
  const [processandoId, setProcessandoId] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    if (!turmaId) return;
    setLoading(true);
    try {
      const lista = await listarSolicitacoesReabertura({
        turmaId,
        disciplina: disciplina === 'TODAS' ? undefined : disciplina,
      });
      setSolicitacoes(lista);
    } catch {
      // Silencioso offline: lista fica vazia sem quebrar tela
    } finally {
      setLoading(false);
    }
  }, [turmaId, disciplina]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const solicitacoesDoPeriodo = useMemo(
    () => solicitacoes.filter((s) => s.periodo === periodo),
    [solicitacoes, periodo]
  );

  const pendentes = useMemo(
    () => solicitacoesDoPeriodo.filter((s) => s.status === 'PENDENTE'),
    [solicitacoesDoPeriodo]
  );

  const aprovadaAtiva = useMemo(
    () => solicitacoesDoPeriodo.find((s) => s.status === 'APROVADA' && isReaberturaAtiva(s.reaberto_ate)),
    [solicitacoesDoPeriodo]
  );

  const prazoAtivo = isReaberturaAtiva(reabertoAteAtual)
    ? reabertoAteAtual
    : aprovadaAtiva?.reaberto_ate || null;

  const temPendente = pendentes.length > 0;
  const disciplinaParaSolicitar = disciplina === 'TODAS' ? 'GERAL' : disciplina;

  const handleSolicitar = async () => {
    if (!userId) {
      showError('Usuário não identificado para enviar solicitação.');
      return;
    }
    const texto = motivo.trim();
    if (texto.length < 10) {
      showError('Descreva a justificativa com pelo menos 10 caracteres.');
      return;
    }
    setEnviando(true);
    try {
      await solicitarReaberturaPeriodo({
        turmaId,
        disciplina: disciplinaParaSolicitar,
        periodo,
        solicitanteId: userId,
        motivo: texto,
      });
      showSuccess('Solicitação de reabertura enviada para análise da gestão.');
      setMotivo('');
      setModalSolicitarAberto(false);
      await carregar();
      onUpdated?.();
    } catch (err) {
      showError((err as Error)?.message || 'Não foi possível enviar a solicitação.');
    } finally {
      setEnviando(false);
    }
  };

  const handleAprovar = async (sol: SolicitacaoReabertura) => {
    const horas = horasPorId[sol.id] ?? 48;
    setProcessandoId(sol.id);
    try {
      const res = await decidirSolicitacaoReabertura({
        solicitacaoId: sol.id,
        aprovar: true,
        horasValidade: horas,
      });
      showSuccess(
        `Reabertura aprovada até ${formatarPrazoReabertura(res.reaberto_ate)}.`
      );
      await carregar();
      onUpdated?.();
    } catch (err) {
      showError((err as Error)?.message || 'Erro ao aprovar solicitação.');
    } finally {
      setProcessandoId(null);
    }
  };

  const handleConfirmarRecusa = async () => {
    if (!recusaAlvo) return;
    if (!observacaoRecusa.trim()) {
      showError('Informe o motivo da recusa.');
      return;
    }
    setProcessandoId(recusaAlvo.id);
    try {
      await decidirSolicitacaoReabertura({
        solicitacaoId: recusaAlvo.id,
        aprovar: false,
        observacao: observacaoRecusa.trim(),
      });
      showSuccess('Solicitação recusada.');
      setRecusaAlvo(null);
      setObservacaoRecusa('');
      await carregar();
      onUpdated?.();
    } catch (err) {
      showError((err as Error)?.message || 'Erro ao recusar solicitação.');
    } finally {
      setProcessandoId(null);
    }
  };

  const historico = useMemo(
    () => solicitacoesDoPeriodo.filter((s) => s.status !== 'PENDENTE'),
    [solicitacoesDoPeriodo]
  );

  if (!isFechado && !prazoAtivo && solicitacoesDoPeriodo.length === 0) {
    return null;
  }

  return (
    <div className="space-y-4 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)]/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-[var(--dd-primary)]" />
          <h4 className="text-sm font-semibold text-[var(--dd-ink)]">
            Reabertura temporária — {periodo}
          </h4>
          {temPendente && <StatusBadge tone="warning">Solicitação pendente</StatusBadge>}
          {prazoAtivo && (
            <StatusBadge tone="info">
              Reaberto para edição até {formatarPrazoReabertura(prazoAtivo)}
            </StatusBadge>
          )}
        </div>

        {!canGerenciar && isFechado && !prazoAtivo && !temPendente && (
          <button
            type="button"
            onClick={() => setModalSolicitarAberto(true)}
            className="dd-btn-primary h-9 gap-2 px-4 text-xs"
          >
            <Send className="h-3.5 w-3.5" />
            Solicitar reabertura
          </button>
        )}
      </div>

      {prazoAtivo && (
        <AlertBanner tone="info">
          <div className="flex items-center gap-2 text-xs">
            <Clock className="h-4 w-4 shrink-0" />
            <span>
              <strong>Reaberto para edição até {formatarPrazoReabertura(prazoAtivo)}</strong>. Após esse horário, o período será travado automaticamente.
            </span>
          </div>
        </AlertBanner>
      )}

      {!canGerenciar && temPendente && (
        <AlertBanner tone="warning">
          <div className="flex items-center gap-2 text-xs">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              Sua solicitação de reabertura está aguardando análise da secretaria/gestão.
            </span>
          </div>
        </AlertBanner>
      )}

      {canGerenciar && pendentes.length > 0 && (
        <div className="space-y-2.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--dd-ink-muted)]">
            Solicitações pendentes ({pendentes.length})
          </p>
          {pendentes.map((sol) => (
            <div
              key={sol.id}
              className="flex flex-col gap-3 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface)] p-3.5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="space-y-1 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[var(--dd-ink)]">{sol.disciplina}</span>
                  <span className="text-[var(--dd-ink-subtle)]">
                    • {new Date(sol.created_at).toLocaleString('pt-BR')}
                  </span>
                </div>
                <p className="text-[var(--dd-ink-muted)]">{sol.motivo}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Prazo de validade da reabertura"
                  value={horasPorId[sol.id] ?? 48}
                  onChange={(e) =>
                    setHorasPorId((prev) => ({ ...prev, [sol.id]: Number(e.target.value) }))
                  }
                  className="dd-select h-8 w-28 text-xs"
                >
                  {OPCOES_PRAZO_HORAS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={processandoId === sol.id}
                  onClick={() => void handleAprovar(sol)}
                  className="dd-btn-primary h-8 gap-1.5 px-3 text-xs"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Aprovar
                </button>

                <button
                  type="button"
                  disabled={processandoId === sol.id}
                  onClick={() => {
                    setRecusaAlvo(sol);
                    setObservacaoRecusa('');
                  }}
                  className="dd-btn-secondary h-8 gap-1.5 border-[var(--dd-danger)]/40 px-3 text-xs text-[var(--dd-danger)]"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Recusar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {historico.length > 0 && (
        <div className="space-y-2 pt-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--dd-ink-muted)]">
            <History className="h-3.5 w-3.5" />
            <span>Histórico de solicitações ({historico.length})</span>
          </div>
          <div className="space-y-1.5">
            {historico.slice(0, 5).map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--dd-border)] bg-[var(--dd-surface)] px-3 py-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <span className="font-medium text-[var(--dd-ink)]">{item.disciplina}</span>
                  <span className="mx-1.5 text-[var(--dd-ink-subtle)]">—</span>
                  <span className="text-[var(--dd-ink-muted)]">{item.motivo}</span>
                  {item.decisao_observacao && (
                    <span className="block text-[11px] text-[var(--dd-ink-subtle)]">
                      Obs. gestão: {item.decisao_observacao}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {item.reaberto_ate && (
                    <span className="text-[11px] text-[var(--dd-ink-subtle)]">
                      Até {formatarPrazoReabertura(item.reaberto_ate)}
                    </span>
                  )}
                  <StatusBadge
                    tone={
                      item.status === 'APROVADA'
                        ? 'success'
                        : item.status === 'RECUSADA'
                        ? 'danger'
                        : 'neutral'
                    }
                  >
                    {item.status}
                  </StatusBadge>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {loading && solicitacoes.length === 0 && (
        <p className="text-xs text-[var(--dd-ink-subtle)]">Carregando solicitações...</p>
      )}

      {/* Modal: Professor solicita reabertura */}
      <Modal
        isOpen={modalSolicitarAberto}
        onClose={() => setModalSolicitarAberto(false)}
        title={`Solicitar reabertura temporária — ${periodo}`}
        size="md"
        footer={
          <div className="flex w-full justify-end gap-2">
            <button
              type="button"
              onClick={() => setModalSolicitarAberto(false)}
              disabled={enviando}
              className="dd-btn-secondary h-9 px-4 text-xs"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void handleSolicitar()}
              disabled={enviando || motivo.trim().length < 10}
              className="dd-btn-primary h-9 px-4 text-xs"
            >
              {enviando ? 'Enviando...' : 'Enviar solicitação'}
            </button>
          </div>
        }
      >
        <div className="space-y-3 text-sm">
          <p className="text-xs text-[var(--dd-ink-muted)]">
            Descreva o motivo da solicitação de reabertura. A gestão definirá um prazo limite e o período voltará a fechar automaticamente após o vencimento.
          </p>
          <div>
            <label htmlFor="motivo-reabertura" className="mb-1 block text-xs font-medium text-[var(--dd-ink)]">
              Justificativa obrigatória (mín. 10 caracteres)
            </label>
            <textarea
              id="motivo-reabertura"
              rows={4}
              maxLength={500}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ex.: Correção de nota da avaliação de recuperação do aluno..."
              className="dd-input w-full py-2 text-sm"
            />
            <p className="mt-1 text-right text-[11px] text-[var(--dd-ink-subtle)]">
              {motivo.trim().length}/500
            </p>
          </div>
        </div>
      </Modal>

      {/* Modal: Gestão recusa solicitação */}
      <Modal
        isOpen={Boolean(recusaAlvo)}
        onClose={() => setRecusaAlvo(null)}
        title="Recusar solicitação de reabertura"
        size="sm"
        footer={
          <div className="flex w-full justify-end gap-2">
            <button
              type="button"
              onClick={() => setRecusaAlvo(null)}
              className="dd-btn-secondary h-9 px-4 text-xs"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmarRecusa()}
              disabled={!observacaoRecusa.trim() || processandoId === recusaAlvo?.id}
              className="dd-btn-primary h-9 bg-[var(--dd-danger)] px-4 text-xs text-white"
            >
              Confirmar recusa
            </button>
          </div>
        }
      >
        <div className="space-y-3 text-sm">
          <label htmlFor="observacao-recusa" className="block text-xs font-medium text-[var(--dd-ink)]">
            Observação obrigatória
          </label>
          <textarea
            id="observacao-recusa"
            rows={3}
            value={observacaoRecusa}
            onChange={(e) => setObservacaoRecusa(e.target.value)}
            placeholder="Explique o motivo da recusa..."
            className="dd-input w-full py-2 text-sm"
          />
        </div>
      </Modal>
    </div>
  );
}
