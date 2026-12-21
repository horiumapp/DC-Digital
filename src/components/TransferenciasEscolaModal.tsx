import { useEffect, useState } from 'react';
import { ArrowRightLeft, Check, Copy, Inbox, RotateCcw } from 'lucide-react';
import { useToast } from './common/Toast';
import { Modal, StatusBadge } from './ui/UIPrimitives';
import {
  cancelarTransferenciaAluno,
  extrairMensagemErroTransferencia,
  listarTransferenciasAluno,
  receberTransferenciaAluno,
  type TransferenciaResumo,
} from '../services/transferenciasService';
import { translateSupabaseError } from '../utils/supabaseErrors';

interface TurmaOption {
  id: string;
  nome: string;
  turno?: string;
}

interface TransferenciasEscolaModalProps {
  isOpen: boolean;
  escola: { id: string; nome: string };
  turmas: TurmaOption[];
  podeGerirTransferencia: boolean;
  onClose: () => void;
  onChanged: () => void;
}

export default function TransferenciasEscolaModal({
  isOpen,
  escola,
  turmas,
  podeGerirTransferencia,
  onClose,
  onChanged,
}: TransferenciasEscolaModalProps) {
  const { showError, showSuccess } = useToast();
  const [aba, setAba] = useState<'receber' | 'historico'>('receber');
  const [protocolo, setProtocolo] = useState('');
  const [matricula, setMatricula] = useState('');
  const [dataNascimento, setDataNascimento] = useState('');
  const [turmaDestinoId, setTurmaDestinoId] = useState('');
  const [salvando, setSalvando] = useState(false);

  const [lista, setLista] = useState<TransferenciaResumo[]>([]);
  const [carregandoLista, setCarregandoLista] = useState(false);
  const [cancelandoId, setCancelandoId] = useState<string | null>(null);
  const [copiadoId, setCopiadoId] = useState<string | null>(null);

  const formatarDataBr = (data?: string | null): string => {
    if (!data) return '—';
    const partes = data.split('T')[0].split('-');
    if (partes.length === 3) return `${partes[2]}/${partes[1]}/${partes[0]}`;
    return data;
  };

  const copiarDados = async (t: TransferenciaResumo) => {
    const texto = [
      `Aluno: ${t.aluno_nome}`,
      `Protocolo: ${t.protocolo}`,
      `Matrícula: ${t.aluno_matricula || '—'}`,
      `Data de nascimento: ${formatarDataBr(t.aluno_data_nascimento)}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(texto);
      setCopiadoId(t.id);
      setTimeout(() => setCopiadoId(null), 2000);
    } catch {
      showError('Não foi possível copiar os dados.');
    }
  };

  const carregarLista = async () => {
    setCarregandoLista(true);
    try {
      const dados = await listarTransferenciasAluno({ escolaId: escola.id });
      setLista(dados);
    } catch (err) {
      console.error('[Transferencias] Operação falhou:', err);
      showError(extrairMensagemErroTransferencia(err) || translateSupabaseError(err));
    } finally {
      setCarregandoLista(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void carregarLista();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, escola.id]);

  if (!isOpen) return null;

  const handleReceber = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!protocolo.trim() || !matricula.trim() || !dataNascimento || !turmaDestinoId) {
      showError('Preencha todos os campos para receber o estudante.');
      return;
    }

    setSalvando(true);
    try {
      await receberTransferenciaAluno({
        protocolo,
        matricula,
        dataNascimento,
        turmaDestinoId,
      });
      showSuccess('Aluno recebido com sucesso! Notas e frequências anteriores serão consolidadas no boletim.');
      setProtocolo('');
      setMatricula('');
      setDataNascimento('');
      setTurmaDestinoId('');
      await carregarLista();
      onChanged();
      setAba('historico');
    } catch (err) {
      console.error('[Transferencias] Operação falhou:', err);
      showError(extrairMensagemErroTransferencia(err) || translateSupabaseError(err));
    } finally {
      setSalvando(false);
    }
  };

  const handleCancelar = async (t: TransferenciaResumo) => {
    setCancelandoId(t.id);
    try {
      await cancelarTransferenciaAluno(t.id);
      showSuccess(`Transferência ${t.protocolo} cancelada. Aluno restaurado à escola de origem.`);
      await carregarLista();
      onChanged();
    } catch (err) {
      console.error('[Transferencias] Operação falhou:', err);
      showError(extrairMensagemErroTransferencia(err) || translateSupabaseError(err));
    } finally {
      setCancelandoId(null);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Transferências entre escolas"
      description={escola.nome}
      icon={<ArrowRightLeft size={18} />}
      size="lg"
      zIndexClass="z-[120]"
      footer={
        <button type="button" onClick={onClose} className="dd-btn-secondary">
          Fechar
        </button>
      }
    >
      <div className="space-y-5">
        <div
          role="tablist"
          className="grid grid-cols-2 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={aba === 'receber'}
            onClick={() => setAba('receber')}
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
              aba === 'receber'
                ? 'bg-[var(--dd-surface)] text-[var(--dd-primary)] shadow-[var(--dd-shadow-xs)]'
                : 'text-[var(--dd-ink-muted)] hover:text-[var(--dd-ink)]'
            }`}
          >
            <Inbox className="h-3.5 w-3.5" />
            Receber aluno
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={aba === 'historico'}
            onClick={() => setAba('historico')}
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
              aba === 'historico'
                ? 'bg-[var(--dd-surface)] text-[var(--dd-primary)] shadow-[var(--dd-shadow-xs)]'
                : 'text-[var(--dd-ink-muted)] hover:text-[var(--dd-ink)]'
            }`}
          >
            <ArrowRightLeft className="h-3.5 w-3.5" />
            Pendentes e histórico ({lista.length})
          </button>
        </div>

        {aba === 'receber' ? (
          podeGerirTransferencia ? (
            <form onSubmit={handleReceber} className="space-y-4">
              <p className="text-xs text-[var(--dd-ink-muted)] leading-relaxed">
                Informe o protocolo gerado pela escola de origem, a matrícula e a data de nascimento do estudante para vinculá-lo a uma turma desta escola.
              </p>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="trf-protocolo" className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
                    Protocolo
                  </label>
                  <input
                    id="trf-protocolo"
                    type="text"
                    required
                    value={protocolo}
                    onChange={(e) => setProtocolo(e.target.value.toUpperCase())}
                    placeholder="TRF-XXXXXXXXXX"
                    className="dd-input font-mono dd-tabular uppercase"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="trf-matricula" className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
                    Matrícula do aluno
                  </label>
                  <input
                    id="trf-matricula"
                    type="text"
                    required
                    value={matricula}
                    onChange={(e) => setMatricula(e.target.value)}
                    placeholder="Ex.: 2026/0000042"
                    className="dd-input dd-tabular"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="trf-nascimento" className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
                    Data de nascimento
                  </label>
                  <input
                    id="trf-nascimento"
                    type="date"
                    required
                    value={dataNascimento}
                    onChange={(e) => setDataNascimento(e.target.value)}
                    className="dd-input dd-tabular"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="trf-turma" className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
                    Turma de destino
                  </label>
                  <select
                    id="trf-turma"
                    required
                    value={turmaDestinoId}
                    onChange={(e) => setTurmaDestinoId(e.target.value)}
                    className="dd-select"
                  >
                    <option value="">Selecione a turma</option>
                    {turmas.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nome}
                        {t.turno ? ` — ${t.turno}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button type="submit" disabled={salvando} className="dd-btn-primary">
                  {salvando ? 'Recebendo...' : 'Confirmar recebimento'}
                </button>
              </div>
            </form>
          ) : (
            <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-4 text-sm text-[var(--dd-ink-muted)]">
              Apenas Administrador, Gestor SEMEC ou Secretário podem receber transferências entre escolas.
            </div>
          )
        ) : carregandoLista ? (
          <p className="py-8 text-center text-sm text-[var(--dd-ink-muted)]">Carregando transferências...</p>
        ) : lista.length === 0 ? (
          <p className="py-8 text-center text-sm text-[var(--dd-ink-muted)]">
            Nenhuma transferência registrada para esta escola.
          </p>
        ) : (
          <div className="max-h-[380px] overflow-y-auto divide-y divide-[var(--dd-border)] rounded-xl border border-[var(--dd-border)]">
            {lista.map((t) => (
              <div key={t.id} className="p-3.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm text-[var(--dd-ink)]">{t.aluno_nome}</span>
                    <span className="font-mono text-xs dd-tabular text-[var(--dd-ink-muted)]">{t.protocolo}</span>
                    <StatusBadge
                      tone={
                        t.status === 'RECEBIDA'
                          ? 'success'
                          : t.status === 'AGUARDANDO_RECEBIMENTO'
                          ? 'warning'
                          : 'neutral'
                      }
                    >
                      {t.status === 'AGUARDANDO_RECEBIMENTO'
                        ? 'Aguardando recebimento'
                        : t.status === 'RECEBIDA'
                        ? 'Recebida'
                        : 'Cancelada'}
                    </StatusBadge>
                  </div>
                  <p className="text-xs text-[var(--dd-ink-muted)]">
                    Origem: {t.escola_origem_nome} ({t.turma_origem_nome || '—'})
                    {t.escola_destino_nome ? ` → Destino: ${t.escola_destino_nome} (${t.turma_destino_nome || '—'})` : ''}
                  </p>
                  <p className="text-xs text-[var(--dd-ink-secondary)] dd-tabular">
                    <strong>Matrícula:</strong> {t.aluno_matricula || '—'} · <strong>Nascimento:</strong> {formatarDataBr(t.aluno_data_nascimento)}
                  </p>
                  {t.motivo && (
                    <p className="text-xs text-[var(--dd-ink-secondary)]">Motivo: {t.motivo}</p>
                  )}
                </div>

                {t.status === 'AGUARDANDO_RECEBIMENTO' &&
                  podeGerirTransferencia &&
                  t.escola_origem_id === escola.id && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0 self-start sm:self-center">
                      <button
                        type="button"
                        onClick={() => void copiarDados(t)}
                        className="dd-btn-secondary h-8 gap-1.5 px-2.5 text-xs"
                        title="Copiar protocolo, matrícula e data de nascimento"
                      >
                        {copiadoId === t.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiadoId === t.id ? 'Copiado' : 'Copiar dados'}
                      </button>
                      <button
                        type="button"
                        disabled={cancelandoId === t.id}
                        onClick={() => void handleCancelar(t)}
                        className="dd-btn-secondary h-8 gap-1.5 px-3 text-xs"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {cancelandoId === t.id ? 'Cancelando...' : 'Cancelar'}
                      </button>
                    </div>
                  )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
