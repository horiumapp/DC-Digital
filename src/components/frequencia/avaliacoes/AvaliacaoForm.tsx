import React from 'react';
import { Pencil, Calendar as CalendarIcon, X, List, Plus, Trash2, Check } from 'lucide-react';
import Captcha from '../../common/Captcha';
import { getBimestrePorData } from '../../../utils/dateUtils';
import CustomDatePicker from './CustomDatePicker';
import { StatusBadge } from '../../ui/UIPrimitives';
import { Avaliacao } from '../../../contexts/TurmaContext';

interface AvaliacaoFormProps {
  selectedAvaliacao: Avaliacao | null;
  selectedDate: string;
  instrumentoAvaliacao: string;
  objetosAvaliacao: { unidade?: string; objeto?: string }[];
  periodoLetivo: string;
  unidadeDidatica: string;
  objetoConhecimento: string;
  valorMaximo: string;
  unidadesOpcoes: string[];
  objetosOpcoes: string[];
  generatedCaptcha: string;
  captchaInput: string;
  captchaError: boolean;
  isDatePickerOpen: boolean;
  calendarMonth: number;
  calendarYear: number;
  PERIODOS_LABELS: Record<string, string>;
  onSave: () => void;
  onCancel: () => void;
  onAddObjeto: () => void;
  onRemoveObjeto: (index: number) => void;
  onSetSelectedDate: (date: string) => void;
  onSetIsDatePickerOpen: (open: boolean) => void;
  onSetInstrumentoAvaliacao: (val: string) => void;
  onSetPeriodoLetivo: (val: string) => void;
  onSetUnidadeDidatica: (val: string) => void;
  onSetObjetoConhecimento: (val: string) => void;
  onSetValorMaximo: (val: string) => void;
  onSetCaptchaInput: (val: string) => void;
  onGenerateNewCaptcha: () => void;
  onSetCalendarMonth: (val: number) => void;
  onSetCalendarYear: (val: number) => void;
  isSaving?: boolean;
}

const AvaliacaoForm = React.memo(function AvaliacaoForm({
  selectedAvaliacao,
  selectedDate,
  instrumentoAvaliacao,
  objetosAvaliacao,
  periodoLetivo,
  unidadeDidatica,
  objetoConhecimento,
  valorMaximo,
  unidadesOpcoes,
  objetosOpcoes,
  generatedCaptcha,
  captchaInput,
  captchaError,
  isDatePickerOpen,
  calendarMonth,
  calendarYear,
  PERIODOS_LABELS,
  onSave,
  onCancel,
  onAddObjeto,
  onRemoveObjeto,
  onSetSelectedDate,
  onSetIsDatePickerOpen,
  onSetInstrumentoAvaliacao,
  onSetPeriodoLetivo,
  onSetUnidadeDidatica,
  onSetObjetoConhecimento,
  onSetValorMaximo,
  onSetCaptchaInput,
  onGenerateNewCaptcha,
  onSetCalendarMonth,
  onSetCalendarYear,
  isSaving = false,
}: AvaliacaoFormProps) {
  const displayDate = selectedDate.includes('-') ? selectedDate.split('-').reverse().join('/') : selectedDate;
  const [modoManualUnidade, setModoManualUnidade] = React.useState(false);
  const [modoManualObjeto, setModoManualObjeto] = React.useState(false);

  const isManualUnidade = modoManualUnidade || unidadesOpcoes.length === 0;
  const isManualObjeto = modoManualObjeto || isManualUnidade || objetosOpcoes.length === 0;

  return (
    <div className="space-y-5">
      <div className="dd-card p-5 sm:p-6">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
          <h3 className="text-lg font-bold text-[var(--dd-ink)] flex items-center gap-3">
            <span className="w-9 h-9 bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] rounded-xl flex items-center justify-center">
              <Pencil className="w-4 h-4" />
            </span>
            {selectedAvaliacao
              ? selectedAvaliacao.parent_id
                ? 'Agendar Recuperação Paralela (RP)'
                : 'Alterar Avaliação'
              : 'Cadastrar Nova Avaliação'}
          </h3>
          <div className="flex items-center gap-2.5">
            {selectedAvaliacao && <StatusBadge tone="primary">{selectedAvaliacao.tipo}</StatusBadge>}
            <button
              type="button"
              onClick={onCancel}
              aria-label="Cancelar edição"
              className="dd-icon-button !w-8 !min-h-8"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">Data da avaliação</label>
            <div className="relative">
              <input
                type="text"
                value={displayDate}
                readOnly
                onClick={() => onSetIsDatePickerOpen(!isDatePickerOpen)}
                placeholder="DD/MM/AAAA"
                className="dd-input cursor-pointer pr-10 dd-tabular"
              />
              <CalendarIcon className="w-4 h-4 text-[var(--dd-primary)] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />

              {isDatePickerOpen && (
                <CustomDatePicker
                  selectedDate={selectedDate}
                  calendarMonth={calendarMonth}
                  calendarYear={calendarYear}
                  onSelectDate={(date) => {
                    onSetSelectedDate(date);
                    onSetIsDatePickerOpen(false);
                  }}
                  onSetCalendarMonth={onSetCalendarMonth}
                  onSetCalendarYear={onSetCalendarYear}
                />
              )}
            </div>
            {selectedDate && (
              <p className="text-xs font-semibold text-[var(--dd-primary)]">{getBimestrePorData(selectedDate)}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">Instrumento pedagógico</label>
            <select
              value={instrumentoAvaliacao}
              onChange={(e) => onSetInstrumentoAvaliacao(e.target.value)}
              className="dd-select"
            >
              <option value="AVALIACAO ESCRITA">AVALIAÇÃO ESCRITA</option>
              <option value="AVALIACAO ORAL">AVALIAÇÃO ORAL</option>
              <option value="TRABALHO">TRABALHO</option>
              <option value="SEMINÁRIO">SEMINÁRIO</option>
              <option value="EXERCÍCIOS">EXERCÍCIOS</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">Valor máximo</label>
            <input
              type="text"
              value={valorMaximo}
              onChange={(e) => {
                const val = e.target.value.replace(/[^0-9,]/g, '');
                onSetValorMaximo(val);
              }}
              onBlur={() => {
                let val = parseFloat(valorMaximo.replace(',', '.')) || 0;
                if (val > 100) val = 100;
                onSetValorMaximo(val.toFixed(2).replace('.', ','));
              }}
              className="dd-input dd-tabular font-bold"
              placeholder="0,00"
            />
            {!selectedAvaliacao?.parent_id && selectedDate && (
              <p className="text-xs text-[var(--dd-ink-muted)]">
                Meta do {getBimestrePorData(selectedDate)}:{' '}
                <strong className="text-[var(--dd-primary)] dd-tabular">
                  {(getBimestrePorData(selectedDate).includes('3') || getBimestrePorData(selectedDate).includes('4')
                    ? 30
                    : 20
                  )
                    .toFixed(2)
                    .replace('.', ',')}{' '}
                  pts
                </strong>
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Objetos de Conhecimento da Avaliação */}
      <div className="dd-card p-5 sm:p-6">
        <h3 className="text-lg font-bold text-[var(--dd-ink)] flex items-center gap-3 mb-5">
          <span className="w-9 h-9 bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] rounded-xl flex items-center justify-center">
            <List className="w-4 h-4" />
          </span>
          Objetos de Conhecimento da Avaliação
        </h3>

        {!selectedDate ? (
          <div className="bg-[var(--dd-surface-subtle)] border border-[var(--dd-border)] rounded-xl px-4 py-3.5 text-sm text-[var(--dd-ink-muted)]">
            Selecione uma data para mostrar os objetos de conhecimento.
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">Período letivo</label>
                <select
                  value={periodoLetivo}
                  onChange={(e) => {
                    onSetPeriodoLetivo(e.target.value);
                    onSetUnidadeDidatica('');
                    onSetObjetoConhecimento('');
                    setModoManualUnidade(false);
                    setModoManualObjeto(false);
                  }}
                  className="dd-select"
                >
                  <option value="">Selecione...</option>
                  {Object.entries(PERIODOS_LABELS).map(([bim, label]) => (
                    <option key={bim} value={bim}>{label}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">Unidade didática</label>
                  {unidadesOpcoes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setModoManualUnidade(!isManualUnidade);
                        onSetUnidadeDidatica('');
                        onSetObjetoConhecimento('');
                      }}
                      className="text-xs font-semibold text-[var(--dd-primary)] hover:underline"
                    >
                      {isManualUnidade ? '← Escolher da lista' : '+ Digitar manual'}
                    </button>
                  )}
                </div>
                {!isManualUnidade ? (
                  <select
                    value={unidadeDidatica}
                    onChange={(e) => {
                      if (e.target.value === '__MANUAL__') {
                        setModoManualUnidade(true);
                        onSetUnidadeDidatica('');
                        onSetObjetoConhecimento('');
                      } else {
                        onSetUnidadeDidatica(e.target.value);
                        onSetObjetoConhecimento('');
                      }
                    }}
                    className="dd-select"
                  >
                    <option value="">Selecione a unidade...</option>
                    {unidadesOpcoes.map((u) => <option key={u} value={u}>{u}</option>)}
                    <option value="__MANUAL__">-- Outra Unidade (Digitar manual) --</option>
                  </select>
                ) : (
                  <input
                    type="text"
                    value={unidadeDidatica}
                    onChange={(e) => onSetUnidadeDidatica(e.target.value)}
                    placeholder="Digite a unidade didática..."
                    className="dd-input"
                  />
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
              <div className="flex-1 space-y-1.5">
                <div className="flex justify-between items-center">
                  <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">Objeto de conhecimento</label>
                  {objetosOpcoes.length > 0 && !isManualUnidade && (
                    <button
                      type="button"
                      onClick={() => {
                        setModoManualObjeto(!isManualObjeto);
                        onSetObjetoConhecimento('');
                      }}
                      className="text-xs font-semibold text-[var(--dd-primary)] hover:underline"
                    >
                      {isManualObjeto ? '← Escolher da lista' : '+ Digitar manual'}
                    </button>
                  )}
                </div>
                {!isManualObjeto && !isManualUnidade ? (
                  <select
                    value={objetoConhecimento}
                    onChange={(e) => {
                      if (e.target.value === '__MANUAL__') {
                        setModoManualObjeto(true);
                        onSetObjetoConhecimento('');
                      } else {
                        onSetObjetoConhecimento(e.target.value);
                      }
                    }}
                    className="dd-select"
                    disabled={!unidadeDidatica}
                  >
                    <option value="">
                      {unidadeDidatica ? 'Selecione o objeto...' : 'Selecione primeiro a unidade'}
                    </option>
                    {objetosOpcoes.map((o) => <option key={o} value={o}>{o}</option>)}
                    <option value="__MANUAL__">-- Outro Objeto (Digitar manual) --</option>
                  </select>
                ) : (
                  <input
                    type="text"
                    value={objetoConhecimento}
                    onChange={(e) => onSetObjetoConhecimento(e.target.value)}
                    placeholder="Digite o objeto de conhecimento da avaliação..."
                    className="dd-input"
                  />
                )}
              </div>
              <button
                type="button"
                onClick={onAddObjeto}
                disabled={!objetoConhecimento || objetoConhecimento.trim().length === 0}
                className="dd-btn-secondary w-full sm:w-auto"
              >
                <Plus className="w-4 h-4" /> Adicionar
              </button>
            </div>

            <div className="dd-table-wrap">
              <table className="dd-table min-w-[460px]">
                <thead>
                  <tr>
                    <th>Unidade didática</th>
                    <th>Objeto de conhecimento</th>
                    <th className="text-center w-28">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {objetosAvaliacao.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="text-center text-[var(--dd-ink-muted)] py-6">
                        Clique em Adicionar para vincular objetos de conhecimento.
                      </td>
                    </tr>
                  ) : (
                    objetosAvaliacao.map((obj, idx) => (
                      <tr key={idx}>
                        <td className="font-semibold text-[var(--dd-ink)] text-xs">{obj.unidade}</td>
                        <td className="text-[var(--dd-ink-secondary)] text-xs">{obj.objeto}</td>
                        <td className="text-center">
                          <button
                            type="button"
                            onClick={() => onRemoveObjeto(idx)}
                            className="dd-btn-danger !min-h-8 !px-3 !text-xs mx-auto"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Excluir
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      <div className="dd-card p-5 sm:p-6 space-y-5">
        <Captcha
          generatedCaptcha={generatedCaptcha}
          captchaInput={captchaInput}
          setCaptchaInput={onSetCaptchaInput}
          captchaError={captchaError}
          generateNewCaptcha={onGenerateNewCaptcha}
        />
        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={onSave}
            disabled={isSaving}
            className="dd-btn-primary flex-1 !py-3"
          >
            <Check className="w-4 h-4" /> {isSaving ? 'Salvando...' : 'Salvar Avaliação'}
          </button>
          <button type="button" onClick={onCancel} className="dd-btn-secondary sm:px-8 !py-3">
            Sair
          </button>
        </div>
      </div>
    </div>
  );
});

export default AvaliacaoForm;
