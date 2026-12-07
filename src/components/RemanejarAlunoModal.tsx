import { useEffect, useState } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useToast } from './common/Toast';
import { Modal } from './ui/UIPrimitives';

type Aluno = { id: string; nome: string; turma_id: string; escola_id?: string };
type Turma = { id: string; nome: string; turno: string; ano_letivo: string };

export default function RemanejarAlunoModal({
  aluno,
  onClose,
  onSuccess,
}: {
  aluno: Aluno | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { showError, showSuccess } = useToast();
  const [turmas, setTurmas] = useState<Turma[]>([]);
  const [destino, setDestino] = useState('');
  const [motivo, setMotivo] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!aluno?.escola_id) return;
    supabase
      .from('turmas')
      .select('id,nome,turno,ano_letivo')
      .eq('escola_id', aluno.escola_id)
      .order('nome')
      .then(({ data }) => setTurmas((data || []).filter((t) => t.id !== aluno.turma_id)));
  }, [aluno]);

  if (!aluno) return null;

  const confirmar = async () => {
    if (!destino) {
      showError('Selecione a turma de destino.');
      return;
    }
    setSaving(true);
    const { error } = await supabase.rpc('remanejar_aluno', {
      p_aluno_id: aluno.id,
      p_turma_destino_id: destino,
      p_motivo: motivo || null,
    });
    setSaving(false);
    if (error) {
      showError(error.message);
      return;
    }
    showSuccess('Aluno remanejado com sucesso.');
    onSuccess();
    onClose();
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="Remanejar aluno"
      description={aluno.nome}
      icon={<ArrowRightLeft size={18} />}
      size="sm"
      zIndexClass="z-[120]"
      footer={
        <>
          <button type="button" onClick={onClose} className="dd-btn-secondary">
            Cancelar
          </button>
          <button type="button" disabled={saving} onClick={confirmar} className="dd-btn-primary">
            {saving ? 'Remanejando...' : 'Confirmar remanejamento'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">Turma de destino</label>
          <select value={destino} onChange={(e) => setDestino(e.target.value)} className="dd-select">
            <option value="">Selecione a turma</option>
            {turmas.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nome} — {t.turno}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">Motivo (opcional)</label>
          <textarea
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            className="dd-textarea"
            rows={3}
            placeholder="Descreva o motivo do remanejamento..."
          />
        </div>
      </div>
    </Modal>
  );
}
