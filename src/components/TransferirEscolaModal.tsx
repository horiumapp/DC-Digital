import { useState } from 'react';
import { Check, Copy, Send } from 'lucide-react';
import { useToast } from './common/Toast';
import { Modal } from './ui/UIPrimitives';
import {
  extrairMensagemErroTransferencia,
  liberarTransferenciaAluno,
  type LiberarTransferenciaResult,
} from '../services/transferenciasService';
import { translateSupabaseError } from '../utils/supabaseErrors';

interface TransferirEscolaModalProps {
  aluno: {
    id: string;
    nome: string;
    matricula?: string | null;
    data_nascimento?: string | null;
    escola_nome?: string;
    turma_nome?: string;
  } | null;
  onClose: () => void;
  onSuccess: () => void;
}

function formatarDataBr(data?: string | null): string {
  if (!data) return '—';
  const partes = data.split('T')[0].split('-');
  if (partes.length === 3) return `${partes[2]}/${partes[1]}/${partes[0]}`;
  return data;
}

export default function TransferirEscolaModal({
  aluno,
  onClose,
  onSuccess,
}: TransferirEscolaModalProps) {
  const { showError, showSuccess } = useToast();
  const [motivo, setMotivo] = useState('');
  const [saving, setSaving] = useState(false);
  const [resultado, setResultado] = useState<LiberarTransferenciaResult | null>(null);
  const [copiado, setCopiado] = useState<'protocolo' | 'tudo' | null>(null);

  if (!aluno) return null;

  const confirmar = async () => {
    setSaving(true);
    try {
      const res = await liberarTransferenciaAluno(aluno.id, motivo);
      setResultado(res);
      showSuccess(`Transferência liberada. Protocolo: ${res.protocolo}`);
      onSuccess();
    } catch (err) {
      console.error('[Transferencias] Falha ao liberar transferência:', err);
      showError(extrairMensagemErroTransferencia(err) || translateSupabaseError(err));
    } finally {
      setSaving(false);
    }
  };

  const copiarProtocolo = async () => {
    if (!resultado) return;
    try {
      await navigator.clipboard.writeText(resultado.protocolo);
      setCopiado('protocolo');
      setTimeout(() => setCopiado(null), 2000);
    } catch {
      showError('Não foi possível copiar o protocolo.');
    }
  };

  const copiarDadosCompletos = async () => {
    if (!resultado) return;
    const texto = [
      `Aluno: ${aluno.nome}`,
      `Protocolo: ${resultado.protocolo}`,
      `Matrícula: ${aluno.matricula || '—'}`,
      `Data de nascimento: ${formatarDataBr(aluno.data_nascimento)}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado('tudo');
      setTimeout(() => setCopiado(null), 2000);
    } catch {
      showError('Não foi possível copiar os dados.');
    }
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={resultado ? 'Transferência liberada' : 'Transferir para outra escola'}
      description={aluno.nome}
      icon={<Send size={18} />}
      size="sm"
      zIndexClass="z-[120]"
      footer={
        resultado ? (
          <button type="button" onClick={onClose} className="dd-btn-primary">
            Concluir
          </button>
        ) : (
          <>
            <button type="button" onClick={onClose} className="dd-btn-secondary" disabled={saving}>
              Cancelar
            </button>
            <button type="button" onClick={confirmar} className="dd-btn-primary" disabled={saving}>
              {saving ? 'Liberando...' : 'Liberar transferência'}
            </button>
          </>
        )
      }
    >
      {resultado ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--dd-success)]/30 bg-[var(--dd-success-soft)] p-4 text-sm text-[var(--dd-ink)]">
            <p className="font-semibold text-[var(--dd-success)]">Protocolo gerado com sucesso</p>
            <p className="mt-1 text-xs text-[var(--dd-ink-secondary)]">
              Informe este protocolo à escola de destino junto com a matrícula e a data de nascimento do estudante.
            </p>
            <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-[var(--dd-border)] bg-[var(--dd-surface)] px-3 py-2">
              <span className="font-mono text-base font-bold tracking-wider dd-tabular text-[var(--dd-ink)]">
                {resultado.protocolo}
              </span>
              <button
                type="button"
                onClick={copiarProtocolo}
                className="dd-btn-secondary h-8 gap-1.5 px-2.5 text-xs"
              >
                {copiado === 'protocolo' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiado === 'protocolo' ? 'Copiado' : 'Copiar'}
              </button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-[var(--dd-border)] bg-[var(--dd-surface)] p-3 text-xs">
              <div>
                <span className="block text-[var(--dd-ink-muted)]">Matrícula</span>
                <span className="font-semibold dd-tabular text-[var(--dd-ink)]">{aluno.matricula || '—'}</span>
              </div>
              <div>
                <span className="block text-[var(--dd-ink-muted)]">Data de nascimento</span>
                <span className="font-semibold dd-tabular text-[var(--dd-ink)]">{formatarDataBr(aluno.data_nascimento)}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={copiarDadosCompletos}
              className="dd-btn-secondary mt-3 w-full h-9 gap-1.5 text-xs"
            >
              {copiado === 'tudo' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiado === 'tudo' ? 'Dados copiados!' : 'Copiar protocolo, matrícula e nascimento'}
            </button>
          </div>
          <p className="text-xs text-[var(--dd-ink-muted)] leading-relaxed">
            As notas e frequências já lançadas nesta escola permanecem preservadas e serão consolidadas no boletim da escola de destino para o mesmo ano letivo.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-3.5 text-xs text-[var(--dd-ink-secondary)] space-y-1">
            <p>
              <strong>Situação atual:</strong> {aluno.turma_nome || 'Turma atual'}
              {aluno.escola_nome ? ` — ${aluno.escola_nome}` : ''}
            </p>
            <p className="text-[var(--dd-ink-muted)] leading-relaxed">
              O aluno ficará com status <strong>Aguardando transferência</strong> até ser recebido pela escola de destino. Todas as notas e frequências lançadas até hoje serão preservadas.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="motivo-transferencia" className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
              Motivo da transferência (opcional)
            </label>
            <textarea
              id="motivo-transferencia"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              className="dd-textarea"
              rows={3}
              placeholder="Ex.: mudança de endereço, solicitação do responsável..."
            />
          </div>
        </div>
      )}
    </Modal>
  );
}
