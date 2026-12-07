import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { Search, ShieldAlert, Eye, RefreshCw, Mail, MessageSquare, Calendar } from 'lucide-react';
import { useToast } from '../../components/common/Toast';
import { listLgpdRequests, updateLgpdRequest, LgpdRequest } from '../../services/lgpdService';
import { logSecurityEvent } from '../../services/securityLogService';
import { EmptyPanel, Modal, StatusBadge, TableSkeleton, type Tone } from '../../components/ui/UIPrimitives';

export default function TabLgpd() {
  const { user } = useAuth();
  const { showSuccess, showError } = useToast();

  const [requests, setRequests] = useState<LgpdRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useState('');
  const [filtroStatus, setFiltroStatus] = useState<string>('TODAS');
  
  const [selectedRequest, setSelectedRequest] = useState<LgpdRequest | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [respostaAdmin, setRespostaAdmin] = useState('');
  const [novoStatus, setNovoStatus] = useState<'recebida' | 'em_analise' | 'concluida' | 'recusada'>('recebida');
  const [isSaving, setIsSaving] = useState(false);

  const STATUSES = ['TODAS', 'recebida', 'em_analise', 'concluida', 'recusada'];

  const fetchRequests = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await listLgpdRequests();
      if (error) throw error;
      setRequests(data);
    } catch (err) {
      console.error(err);
      showError('Erro ao carregar solicitações LGPD.');
    } finally {
      setLoading(false);
    }
  }, [showError]);

  // Log administrative access on mount
  useEffect(() => {
     
    fetchRequests();
    logSecurityEvent({
      userId: user?.id,
      userEmail: user?.email,
      action: 'ADMIN_ACCESS',
      entity: 'lgpd_requests',
      metadata: { acao: 'Leitura da lista de solicitacoes LGPD' },
    });
  }, [fetchRequests, user]);

  const requestsFiltrados = requests.filter(r => {
    const searchString = `${r.nome || ''} ${r.email || ''} ${r.mensagem || ''}`.toLowerCase();
    const matchBusca = searchString.includes(busca.toLowerCase());
    const matchStatus = filtroStatus === 'TODAS' || r.status === filtroStatus;
    return matchBusca && matchStatus;
  });

  const getStatusConfig = (status: string): { text: string; tone: Tone } => {
    switch (status) {
      case 'recebida':
        return { text: 'Recebida', tone: 'info' };
      case 'em_analise':
        return { text: 'Em análise', tone: 'warning' };
      case 'concluida':
        return { text: 'Concluída', tone: 'success' };
      case 'recusada':
        return { text: 'Recusada', tone: 'danger' };
      default:
        return { text: status, tone: 'neutral' };
    }
  };

  const getTipoLabel = (tipo: string) => {
    switch (tipo) {
      case 'acesso': return 'Acesso aos Dados';
      case 'correcao': return 'Correção de Dados';
      case 'exclusao': return 'Exclusão de Dados';
      case 'revogacao': return 'Revogação de Consentimento';
      case 'compartilhamento': return 'Info Compartilhamento';
      default: return 'Outro';
    }
  };

  const handleOpenTratar = (req: LgpdRequest) => {
    setSelectedRequest(req);
    setRespostaAdmin(req.resposta_admin || '');
    setNovoStatus(req.status);
    setModalOpen(true);
  };

  const handleSalvarTratamento = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRequest) return;

    setIsSaving(true);
    try {
      const { error } = await updateLgpdRequest(selectedRequest.id, novoStatus, respostaAdmin);
      if (error) throw error;

      showSuccess('Solicitação LGPD atualizada com sucesso!');
      setModalOpen(false);
      setSelectedRequest(null);
      fetchRequests();

      // Log security event for modification
      await logSecurityEvent({
        userId: user?.id,
        userEmail: user?.email,
        action: 'PERSONAL_DATA_CHANGE',
        entity: 'lgpd_requests',
        entityId: selectedRequest.id,
        metadata: {
          novo_status: novoStatus,
          solicitacao_id: selectedRequest.id,
          solicitante_email: selectedRequest.email,
        },
      });
    } catch {
      showError('Erro ao atualizar solicitação.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--dd-border)] pb-4 xl:flex-row xl:items-center">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold text-[var(--dd-ink)]">
            <ShieldAlert className="h-4 w-4 text-[var(--dd-primary)]" />
            Solicitações LGPD / Direitos do titular
          </h3>
          <p className="mt-0.5 text-xs text-[var(--dd-ink-muted)]">
            Gerencie, responda e altere o status de solicitações de privacidade enviadas pelos titulares.
          </p>
        </div>
        <div className="flex flex-col items-stretch gap-2.5 sm:flex-row sm:items-center">
          <div className="flex overflow-x-auto rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-1 no-scrollbar">
            {STATUSES.map(status => (
              <button
                key={status}
                type="button"
                onClick={() => setFiltroStatus(status)}
                className={`cursor-pointer whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  filtroStatus === status
                    ? 'bg-[var(--dd-surface)] text-[var(--dd-primary)] shadow-xs'
                    : 'text-[var(--dd-ink-muted)] hover:text-[var(--dd-ink)]'
                }`}
              >
                {status === 'TODAS' ? 'Todas' : getStatusConfig(status).text}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
            <input
              type="text"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar solicitante ou e-mail..."
              className="dd-input h-9 pl-9 text-sm"
            />
          </div>
        </div>
      </div>

      <div>
        {loading ? (
          <TableSkeleton rows={5} cols={6} />
        ) : requestsFiltrados.length === 0 ? (
          <EmptyPanel
            icon={<ShieldAlert className="h-5 w-5" />}
            title="Nenhuma solicitação encontrada"
            description="Nenhuma solicitação de privacidade corresponde aos filtros selecionados."
          />
        ) : (
          <div className="dd-table-wrap">
            <div className="overflow-x-auto">
              <table className="dd-table w-full text-left">
                <thead>
                  <tr>
                    <th>Titular</th>
                    <th>E-mail</th>
                    <th>Tipo de solicitação</th>
                    <th>Status</th>
                    <th>Data da solicitação</th>
                    <th className="text-center">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {requestsFiltrados.map((r) => {
                    const statusCfg = getStatusConfig(r.status);
                    return (
                      <tr key={r.id}>
                        <td>
                          <span className="font-medium text-[var(--dd-ink)]">{r.nome}</span>
                        </td>
                        <td className="text-xs text-[var(--dd-ink-muted)]">
                          <div className="flex items-center gap-1.5">
                            <Mail className="h-3.5 w-3.5 shrink-0 text-[var(--dd-ink-subtle)]" />
                            {r.email}
                          </div>
                        </td>
                        <td>
                          <StatusBadge tone="primary">
                            {getTipoLabel(r.tipo)}
                          </StatusBadge>
                        </td>
                        <td>
                          <StatusBadge tone={statusCfg.tone}>
                            {statusCfg.text}
                          </StatusBadge>
                        </td>
                        <td className="text-xs dd-tabular text-[var(--dd-ink-muted)]">
                          {new Date(r.created_at).toLocaleDateString('pt-BR') + ' às ' + new Date(r.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td className="text-center">
                          <button
                            onClick={() => handleOpenTratar(r)}
                            type="button"
                            className="dd-btn-secondary h-8 gap-1.5 px-3 text-xs"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Tratar
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      <Modal
        isOpen={modalOpen && !!selectedRequest}
        onClose={() => { setModalOpen(false); setSelectedRequest(null); }}
        title="Processar solicitação LGPD"
        description={selectedRequest ? `Titular: ${selectedRequest.nome}` : undefined}
        icon={<ShieldAlert className="h-5 w-5" />}
        size="lg"
        footer={
          <div className="flex w-full items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => { setModalOpen(false); setSelectedRequest(null); }}
              className="dd-btn-secondary h-9 px-4 text-xs"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="form-tratar-lgpd"
              disabled={isSaving}
              className="dd-btn-primary h-9 gap-1.5 px-4 text-xs"
            >
              {isSaving ? (
                'Salvando...'
              ) : (
                <>
                  <RefreshCw className="h-3.5 w-3.5" />
                  Salvar alterações
                </>
              )}
            </button>
          </div>
        }
      >
        {selectedRequest && (
          <form id="form-tratar-lgpd" onSubmit={handleSalvarTratamento} className="space-y-4">
            <div className="max-h-40 space-y-2 overflow-y-auto rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-4 text-xs leading-relaxed">
              <div className="flex items-center gap-1.5 font-semibold text-[var(--dd-primary)]">
                <MessageSquare className="h-4 w-4" />
                Mensagem enviada pelo titular:
              </div>
              <p className="italic text-[var(--dd-ink-muted)]">"{selectedRequest.mensagem}"</p>
              <div className="flex items-center gap-1.5 pt-1 font-medium dd-tabular text-[var(--dd-ink-subtle)]">
                <Calendar className="h-3.5 w-3.5" />
                Solicitado em: {new Date(selectedRequest.created_at).toLocaleString('pt-BR')}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="modal_status" className="block text-xs font-medium text-[var(--dd-ink-muted)]">
                Alterar status do pedido
              </label>
              <select
                id="modal_status"
                value={novoStatus}
                onChange={(e) => setNovoStatus(e.target.value as 'recebida' | 'em_analise' | 'concluida' | 'recusada')}
                className="dd-select h-10 text-sm"
              >
                <option value="recebida">Recebida</option>
                <option value="em_analise">Em Análise</option>
                <option value="concluida">Concluída (Atendida)</option>
                <option value="recusada">Recusada</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="modal_resposta" className="block text-xs font-medium text-[var(--dd-ink-muted)]">
                Resposta administrativa / justificativa
              </label>
              <textarea
                id="modal_resposta"
                value={respostaAdmin}
                onChange={(e) => setRespostaAdmin(e.target.value)}
                placeholder="Escreva a resposta formal ou justificativa legal para o titular..."
                rows={4}
                className="dd-textarea resize-none text-sm"
                required
              />
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
