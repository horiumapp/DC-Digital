import React from 'react';
import { Eye } from 'lucide-react';
import { formatarDataParaExibicao } from '../../../utils/dateUtils';
import { Avaliacao } from '../../../contexts/TurmaContext';

interface AvaliacaoDetailsViewProps {
  selectedAvaliacao: Avaliacao | null;
  onBack: () => void;
}

const AvaliacaoDetailsView = React.memo(function AvaliacaoDetailsView({
  selectedAvaliacao,
  onBack,
}: AvaliacaoDetailsViewProps) {
  if (!selectedAvaliacao) return null;

  return (
    <div className="space-y-5">
      <div className="dd-card p-5 sm:p-6">
        <h3 className="text-lg font-bold text-[var(--dd-ink)] flex items-center gap-3 mb-6">
          <span className="w-9 h-9 bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] rounded-xl flex items-center justify-center">
            <Eye className="w-4 h-4" />
          </span>
          Identificação da Avaliação
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          <div className="space-y-1">
            <span className="block text-xs font-medium text-[var(--dd-ink-muted)]">Código</span>
            <div className="bg-[var(--dd-surface-subtle)] border border-[var(--dd-border)] rounded-xl px-4 py-3 text-sm font-bold text-[var(--dd-ink)]">
              {selectedAvaliacao.tipo}
            </div>
          </div>
          <div className="space-y-1">
            <span className="block text-xs font-medium text-[var(--dd-ink-muted)]">Data</span>
            <div className="bg-[var(--dd-surface-subtle)] border border-[var(--dd-border)] rounded-xl px-4 py-3 text-sm font-bold text-[var(--dd-ink)] dd-tabular">
              {formatarDataParaExibicao(selectedAvaliacao.data)}
            </div>
          </div>
          <div className="space-y-1">
            <span className="block text-xs font-medium text-[var(--dd-ink-muted)]">Valor máximo</span>
            <div className="bg-[var(--dd-surface-subtle)] border border-[var(--dd-border)] rounded-xl px-4 py-3 text-sm font-bold text-[var(--dd-ink)] dd-tabular">
              {selectedAvaliacao.valorMaximo ? Number(selectedAvaliacao.valorMaximo).toFixed(2).replace('.', ',') : '10,00'}
            </div>
          </div>
          <div className="space-y-1">
            <span className="block text-xs font-medium text-[var(--dd-ink-muted)]">Instrumento</span>
            <div className="bg-[var(--dd-surface-subtle)] border border-[var(--dd-border)] rounded-xl px-4 py-3 text-sm font-bold text-[var(--dd-ink)]">
              {selectedAvaliacao.instrumento}
            </div>
          </div>
        </div>

        <h4 className="text-sm font-bold text-[var(--dd-ink)] mb-3">Objetos de conhecimento da avaliação</h4>
        <div className="dd-table-wrap">
          <table className="dd-table min-w-[360px]">
            <thead>
              <tr>
                <th>Unidade didática</th>
                <th>Objeto de conhecimento</th>
              </tr>
            </thead>
            <tbody>
              {!selectedAvaliacao.objetos || selectedAvaliacao.objetos.length === 0 ? (
                <tr>
                  <td colSpan={2} className="text-center text-[var(--dd-ink-muted)] py-6">
                    Nenhum objeto de conhecimento vinculado
                  </td>
                </tr>
              ) : (
                selectedAvaliacao.objetos.map((obj: { unidade?: string; objeto?: string }, idx: number) => (
                  <tr key={idx}>
                    <td className="font-semibold text-[var(--dd-ink)] text-xs">{obj.unidade || '-'}</td>
                    <td className="text-[var(--dd-ink-secondary)] text-xs">{obj.objeto || '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <button type="button" onClick={onBack} className="dd-btn-primary w-full sm:w-auto !px-6">
        Voltar para a listagem
      </button>
    </div>
  );
});

export default AvaliacaoDetailsView;
