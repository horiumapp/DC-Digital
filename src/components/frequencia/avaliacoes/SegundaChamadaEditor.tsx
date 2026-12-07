import React from 'react';
import { X, Save, Loader2 } from 'lucide-react';
import Captcha from '../../common/Captcha';
import { classeTextoNota, maximoDaAvaliacao } from '../../../utils/corNota';

interface AvaliacaoItem {
  id?: string | number;
  tipo?: string;
  instrumento?: string;
  data?: string;
  bimestre?: string;
  valor_maximo?: number;
  valorMaximo?: number;
}

interface AlunoItem {
  id: string;
  nome: string;
  matricula?: string;
}

export type SecondCallRowsState = Record<string, { selected: boolean; date: string; grade: string }>;

interface SegundaChamadaEditorProps {
  selectedAvaliacao: AvaliacaoItem | null;
  alunos: AlunoItem[];
  secondCallRows: SecondCallRowsState;
  isSaving: boolean;
  generatedCaptcha: string;
  captchaInput: string;
  captchaError: boolean;
  onSetSecondCallRows: React.Dispatch<React.SetStateAction<SecondCallRowsState>>;
  onSave: () => void;
  onCancel: () => void;
  onSetCaptchaInput: (val: string) => void;
  onGenerateNewCaptcha: () => void;
}

const SegundaChamadaEditor = React.memo(function SegundaChamadaEditor({
  selectedAvaliacao,
  alunos,
  secondCallRows,
  isSaving,
  generatedCaptcha,
  captchaInput,
  captchaError,
  onSetSecondCallRows,
  onSave,
  onCancel,
  onSetCaptchaInput,
  onGenerateNewCaptcha,
}: SegundaChamadaEditorProps) {
  if (!selectedAvaliacao) return null;

  const handleSelectAll = (checked: boolean) => {
    const newRows = { ...secondCallRows };
    const visibleIds = new Set(alunos.map((a) => a.id));
    Object.keys(newRows).forEach((id) => {
      if (visibleIds.has(id)) {
        newRows[id].selected = checked;
      }
    });
    onSetSecondCallRows(newRows);
  };

  const handleRowChange = (alunoId: string, field: 'selected' | 'date' | 'grade', value: boolean | string) => {
    onSetSecondCallRows((prev) => ({
      ...prev,
      [alunoId]: { ...prev[alunoId], [field]: value },
    }));
  };

  return (
    <div className="dd-card overflow-hidden text-left">
      <div className="px-5 py-4 sm:px-6 bg-[var(--dd-surface-subtle)] border-b border-[var(--dd-border)] flex items-center justify-between gap-4">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-[var(--dd-ink)]">
            Avaliação de 2ª Chamada
          </h2>
          <p className="text-xs text-[var(--dd-ink-muted)] mt-0.5">
            Vinculada a: <strong className="text-[var(--dd-primary)]">{selectedAvaliacao.tipo} · {selectedAvaliacao.instrumento}</strong>
          </p>
        </div>
        <button type="button" onClick={onCancel} aria-label="Fechar" className="dd-icon-button !w-8 !min-h-8">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="dd-table min-w-[540px]">
          <thead>
            <tr>
              <th className="w-10">
                <input
                  type="checkbox"
                  aria-label="Selecionar todos os alunos"
                  onChange={(e) => handleSelectAll(e.target.checked)}
                  className="rounded border-[var(--dd-border-strong)] h-4 w-4"
                />
              </th>
              <th className="w-14">Nº</th>
              <th>Aluno</th>
              <th>Data da avaliação</th>
              <th>
                Nota (0,00 a {selectedAvaliacao.valorMaximo ? Number(selectedAvaliacao.valorMaximo).toFixed(2).replace('.', ',') : '10,00'})
              </th>
            </tr>
          </thead>
          <tbody>
            {alunos.map((aluno, index) => (
              <tr
                key={aluno.id}
                className={secondCallRows[aluno.id]?.selected ? 'bg-[var(--dd-primary-soft)]' : undefined}
              >
                <td>
                  <input
                    type="checkbox"
                    checked={Boolean(secondCallRows[aluno.id]?.selected)}
                    onChange={(e) => handleRowChange(aluno.id, 'selected', e.target.checked)}
                    className="rounded border-[var(--dd-border-strong)] h-4 w-4"
                  />
                </td>
                <td className="text-[var(--dd-ink-muted)] font-semibold dd-tabular">
                  {String(index + 1).padStart(2, '0')}
                </td>
                <td>
                  <div className="font-semibold text-[var(--dd-ink)]">{aluno.nome}</div>
                  <div className="text-xs text-[var(--dd-ink-muted)] dd-tabular">Matrícula: {aluno.matricula || '---'}</div>
                </td>
                <td>
                  <input
                    type="date"
                    value={secondCallRows[aluno.id]?.date || ''}
                    disabled={!secondCallRows[aluno.id]?.selected}
                    onChange={(e) => handleRowChange(aluno.id, 'date', e.target.value)}
                    className="dd-input max-w-[165px] dd-tabular disabled:opacity-50"
                  />
                </td>
                <td>
                  <input
                    type="text"
                    value={secondCallRows[aluno.id]?.grade || ''}
                    disabled={!secondCallRows[aluno.id]?.selected}
                    onChange={(e) => {
                      let val = e.target.value.replace(/\D/g, '');
                      if (val) {
                        const numVal = parseInt(val, 10);
                        const maxVal = selectedAvaliacao?.valorMaximo ? Number(selectedAvaliacao.valorMaximo) : 10;
                        const maxPermitido = Math.round(maxVal * 100);
                        if (numVal > maxPermitido) return;
                        val = (numVal / 100).toFixed(2).replace('.', ',');
                      }
                      handleRowChange(aluno.id, 'grade', val);
                    }}
                    placeholder="0,00"
                    className={`dd-input w-24 text-center font-bold dd-tabular disabled:opacity-50 ${classeTextoNota(
                      parseFloat(String(secondCallRows[aluno.id]?.grade || '').replace(',', '.')),
                      maximoDaAvaliacao(selectedAvaliacao),
                    )}`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="p-5 sm:p-6 bg-[var(--dd-surface-subtle)] border-t border-[var(--dd-border)]">
        <div className="flex flex-col md:flex-row items-start md:items-end justify-between gap-6">
          <Captcha
            generatedCaptcha={generatedCaptcha}
            captchaInput={captchaInput}
            setCaptchaInput={onSetCaptchaInput}
            captchaError={captchaError}
            generateNewCaptcha={onGenerateNewCaptcha}
          />

          <div className="flex items-center gap-3 w-full md:w-auto">
            <button type="button" onClick={onCancel} className="dd-btn-secondary flex-1 md:flex-none !px-6">
              Cancelar
            </button>
            <button type="button" onClick={onSave} disabled={isSaving} className="dd-btn-primary flex-1 md:flex-none !px-8">
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Salvar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});

export default SegundaChamadaEditor;
