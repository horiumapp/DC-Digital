import React from 'react';
import { Trash2 } from 'lucide-react';
import { Modal } from '../../ui/UIPrimitives';

interface DeleteAvaliacaoModalProps {
  onConfirm: () => void;
  onCancel: () => void;
}

const DeleteAvaliacaoModal = React.memo(function DeleteAvaliacaoModal({
  onConfirm,
  onCancel,
}: DeleteAvaliacaoModalProps) {
  return (
    <Modal
      isOpen={true}
      onClose={onCancel}
      title="Remover avaliação?"
      icon={<Trash2 size={18} className="text-[var(--dd-status-pending)]" />}
      size="sm"
      footer={
        <>
          <button type="button" onClick={onCancel} className="dd-btn-secondary">
            Voltar
          </button>
          <button type="button" onClick={onConfirm} className="dd-btn-danger">
            <Trash2 className="w-4 h-4" /> Sim, Remover
          </button>
        </>
      }
    >
      <p className="text-sm text-[var(--dd-ink-secondary)] leading-relaxed">
        As notas lançadas nesta avaliação também serão apagadas permanentemente. Deseja continuar?
      </p>
    </Modal>
  );
});

export default DeleteAvaliacaoModal;
