import React from 'react';
import { Building2, Clock, Check } from 'lucide-react';
import type { Alocacao } from '../contexts/AuthContext';
import { Modal } from './ui/UIPrimitives';

type EscolaAlocacao = Alocacao;

interface SelecionarLotacaoModalProps {
  isOpen: boolean;
  onClose: () => void;
  alocacoes: EscolaAlocacao[];
  alocacaoAtiva: EscolaAlocacao | null;
  onSelect: (aloc: EscolaAlocacao) => void;
  obrigatoria?: boolean;
}

export default function SelecionarLotacaoModal({
  isOpen,
  onClose,
  alocacoes,
  alocacaoAtiva,
  onSelect,
  obrigatoria = false,
}: SelecionarLotacaoModalProps) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={obrigatoria ? 'Onde você vai trabalhar agora?' : 'Alterar Lotação'}
      description={
        obrigatoria
          ? 'Escolha a escola e o turno desta sessão. Você pode trocar depois, sem sair da conta.'
          : 'Selecione a escola e o turno para visualizar suas turmas.'
      }
      icon={<Building2 size={18} />}
      size="md"
      disableBackdropClose={obrigatoria}
      footer={
        !obrigatoria ? (
          <button type="button" onClick={onClose} className="dd-btn-secondary">
            Cancelar
          </button>
        ) : undefined
      }
    >
      <div className="space-y-2.5">
        {alocacoes.map((aloc) => {
          const isSelected = alocacaoAtiva?.id === aloc.id;
          return (
            <button
              key={aloc.id}
              type="button"
              onClick={() => {
                onSelect(aloc);
                onClose();
              }}
              className={`w-full text-left flex items-center justify-between p-4 rounded-xl border transition-colors ${
                isSelected
                  ? 'bg-[var(--dd-primary-soft)] border-[var(--dd-primary)]'
                  : 'bg-[var(--dd-surface)] border-[var(--dd-border)] hover:border-[var(--dd-border-strong)] hover:bg-[var(--dd-surface-subtle)]'
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`p-2 rounded-lg shrink-0 mt-0.5 ${
                    isSelected
                      ? 'bg-[var(--dd-primary-solid)] text-[var(--dd-primary-fg)]'
                      : 'bg-[var(--dd-surface-subtle)] text-[var(--dd-ink-muted)]'
                  }`}
                >
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h4 className={`text-sm font-bold ${isSelected ? 'text-[var(--dd-primary)]' : 'text-[var(--dd-ink)]'}`}>
                    {aloc.escolas?.nome || 'Escola sem nome'}
                  </h4>
                  <div className="flex items-center gap-1.5 mt-1 text-xs text-[var(--dd-ink-muted)] font-medium">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Turno: {aloc.turno}</span>
                  </div>
                </div>
              </div>
              {isSelected && (
                <div className="bg-[var(--dd-primary-solid)] text-[var(--dd-primary-fg)] p-1 rounded-full shrink-0">
                  <Check className="w-4 h-4" />
                </div>
              )}
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
