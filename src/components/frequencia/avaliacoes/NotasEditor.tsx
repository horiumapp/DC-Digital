import React from 'react';
import { List, Check, AlertCircle } from 'lucide-react';
import Captcha from '../../common/Captcha';
import { formatarDataParaISO, formatarDataParaExibicao } from '../../../utils/dateUtils';
import { classeTextoNota, maximoDaAvaliacao } from '../../../utils/corNota';
import { StatusBadge } from '../../ui/UIPrimitives';

interface AvaliacaoSelect {
  id?: string | number;
  tipo?: string;
  instrumento?: string;
  data?: string;
  bimestre?: string;
  valor_maximo?: number;
  valorMaximo?: number;
}

interface AlunoNotaItem {
  id: string;
  nome: string;
  matricula?: string;
}

interface NotasEditorProps {
  selectedAvaliacao: AvaliacaoSelect | null;
  alunosParaNotas: AlunoNotaItem[];
  localNotas: Record<string, string>;
  faltasPorData: Record<string, Set<string>>;
  atestadosPorData?: Record<string, Set<string>>;
  generatedCaptcha: string;
  captchaInput: string;
  captchaError: boolean;
  onNotaChange: (alunoId: string, val: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
  onSetCaptchaInput: (val: string) => void;
  onGenerateNewCaptcha: () => void;
  disabled?: boolean;
}

const NotasEditor = React.memo(function NotasEditor({
  selectedAvaliacao,
  alunosParaNotas,
  localNotas,
  faltasPorData,
  atestadosPorData = {},
  generatedCaptcha,
  captchaInput,
  captchaError,
  onNotaChange,
  onConfirm,
  onCancel,
  onSetCaptchaInput,
  onGenerateNewCaptcha,
  disabled,
}: NotasEditorProps) {
  if (!selectedAvaliacao) return null;

  const escala = selectedAvaliacao.valorMaximo ? Number(selectedAvaliacao.valorMaximo).toFixed(2).replace('.', ',') : '10,00';

  return (
    <div className="space-y-5 text-left">
      <div className="dd-card p-5 sm:p-6 border-l-4 border-l-[var(--dd-primary)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <span className="w-11 h-11 rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] grid place-items-center shrink-0">
            <List className="w-5 h-5" />
          </span>
          <div>
            <h3 className="text-lg sm:text-xl font-bold text-[var(--dd-ink)]">Lançamento de Notas</h3>
            <p className="text-xs sm:text-sm text-[var(--dd-ink-muted)] font-medium mt-0.5">
              {selectedAvaliacao.tipo} · {selectedAvaliacao.instrumento}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <StatusBadge tone="neutral" className="dd-tabular">
            Data: {formatarDataParaExibicao(selectedAvaliacao.data || '')}
          </StatusBadge>
          <StatusBadge tone="primary" className="dd-tabular">
            Escala: 0 a {escala}
          </StatusBadge>
        </div>
      </div>

      <div className="dd-table-wrap">
        <table className="dd-table min-w-[320px]">
          <thead>
            <tr>
              <th className="w-14">Nº</th>
              <th>Aluno</th>
              <th className="w-40 sm:w-52 text-center">Nota (0 a {escala})</th>
            </tr>
          </thead>
          <tbody>
            {alunosParaNotas.map((aluno, index) => {
              const dataIso = formatarDataParaISO(selectedAvaliacao.data || '');
              const bloqueiaNota = !selectedAvaliacao.tipo?.includes('2CH');
              const comAtestado = bloqueiaNota && Boolean(atestadosPorData[dataIso]?.has(aluno.id));
              const comFalta = bloqueiaNota && Boolean(faltasPorData[dataIso]?.has(aluno.id));
              return (
                <tr key={aluno.id}>
                  <td className="text-[var(--dd-ink-muted)] font-semibold dd-tabular">
                    {String(index + 1).padStart(2, '0')}
                  </td>
                  <td>
                    <p className="text-sm font-semibold text-[var(--dd-ink)]">{aluno.nome}</p>
                    <p className="text-xs text-[var(--dd-ink-muted)] dd-tabular">Matrícula: {aluno.matricula}</p>
                  </td>
                  <td>
                    <div className="max-w-[160px] mx-auto">
                      {comAtestado ? (
                        <StatusBadge tone="warning" className="w-full justify-center py-1.5">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" /> Atestado
                        </StatusBadge>
                      ) : comFalta ? (
                        <StatusBadge tone="danger" className="w-full justify-center py-1.5">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" /> Falta
                        </StatusBadge>
                      ) : (
                        <input
                          type="text"
                          placeholder="0,00"
                          value={localNotas[aluno.id] || ''}
                          onChange={(e) => onNotaChange(aluno.id, e.target.value)}
                          disabled={disabled}
                          className={`dd-input text-center text-base font-bold dd-tabular disabled:opacity-50 ${classeTextoNota(
                            parseFloat(String(localNotas[aluno.id] || '').replace(',', '.')),
                            maximoDaAvaliacao(selectedAvaliacao),
                          )}`}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="dd-card p-5 sm:p-6 space-y-5">
        {!disabled && (
          <Captcha
            generatedCaptcha={generatedCaptcha}
            captchaInput={captchaInput}
            setCaptchaInput={onSetCaptchaInput}
            captchaError={captchaError}
            generateNewCaptcha={onGenerateNewCaptcha}
          />
        )}
        <div className="flex flex-col sm:flex-row gap-3">
          {!disabled && (
            <button type="button" onClick={onConfirm} className="dd-btn-primary flex-1 !py-3">
              <Check className="w-4 h-4" /> Confirmar Notas
            </button>
          )}
          <button
            type="button"
            onClick={onCancel}
            className={`dd-btn-secondary sm:px-8 !py-3 ${disabled ? 'flex-1' : ''}`}
          >
            Voltar
          </button>
        </div>
      </div>
    </div>
  );
});

export default NotasEditor;
