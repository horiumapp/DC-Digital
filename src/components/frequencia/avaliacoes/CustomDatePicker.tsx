import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface CustomDatePickerProps {
  selectedDate: string;
  calendarMonth: number;
  calendarYear: number;
  onSelectDate: (date: string) => void;
  onSetCalendarMonth: (val: number) => void;
  onSetCalendarYear: (val: number) => void;
}

export default function CustomDatePicker({
  selectedDate,
  calendarMonth,
  calendarYear,
  onSelectDate,
  onSetCalendarMonth,
  onSetCalendarYear,
}: CustomDatePickerProps) {
  const meses = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const diasSemana = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const diasNoMes = new Date(calendarYear, calendarMonth + 1, 0).getDate();
  const primeiroDia = new Date(calendarYear, calendarMonth, 1).getDay();
  const hoje = new Date();

  const handlePrevMonth = () => {
    if (calendarMonth === 0) {
      onSetCalendarMonth(11);
      onSetCalendarYear(calendarYear - 1);
    } else {
      onSetCalendarMonth(calendarMonth - 1);
    }
  };

  const handleNextMonth = () => {
    if (calendarMonth === 11) {
      onSetCalendarMonth(0);
      onSetCalendarYear(calendarYear + 1);
    } else {
      onSetCalendarMonth(calendarMonth + 1);
    }
  };

  return (
    <div className="absolute top-full left-0 mt-2 bg-[var(--dd-surface-elevated)] border border-[var(--dd-border)] rounded-2xl shadow-[var(--dd-shadow-lg)] z-50 w-72 sm:w-80 max-w-[calc(100vw-2rem)] p-4">
      <div className="flex items-center justify-between mb-4">
        <button type="button" onClick={handlePrevMonth} className="dd-icon-button !w-8 !min-h-8" aria-label="Mês anterior">
          <ChevronLeft className="w-4 h-4" />
        </button>
        <div className="flex items-center gap-1.5">
          <select
            value={calendarMonth}
            onChange={(e) => onSetCalendarMonth(Number(e.target.value))}
            className="dd-select !min-h-8 !py-1 !px-2.5 !text-xs font-semibold text-center"
          >
            {meses.map((m, i) => <option key={i} value={i}>{m}</option>)}
          </select>
          <select
            value={calendarYear}
            onChange={(e) => onSetCalendarYear(Number(e.target.value))}
            className="dd-select !min-h-8 !py-1 !px-2.5 !text-xs font-semibold text-center dd-tabular"
          >
            {Array.from({ length: 21 }, (_, i) => 2020 + i).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <button type="button" onClick={handleNextMonth} className="dd-icon-button !w-8 !min-h-8" aria-label="Próximo mês">
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 mb-1.5">
        {diasSemana.map((d, i) => (
          <div key={i} className="text-[11px] font-semibold text-[var(--dd-ink-muted)] text-center py-1">
            {d}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: primeiroDia }, (_, i) => <div key={`empty-${i}`} />)}
        {Array.from({ length: diasNoMes }, (_, i) => {
          const dia = i + 1;
          const dateStr = `${calendarYear}-${String(calendarMonth + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
          const isSelected = selectedDate === dateStr;
          const isToday = dia === hoje.getDate() && calendarMonth === hoje.getMonth() && calendarYear === hoje.getFullYear();
          return (
            <button
              type="button"
              key={dia}
              onClick={() => onSelectDate(dateStr)}
              className={`aspect-square flex items-center justify-center text-xs font-semibold rounded-lg dd-tabular transition-colors ${
                isSelected
                  ? 'bg-[var(--dd-primary-solid)] text-[var(--dd-primary-fg)]'
                  : isToday
                    ? 'bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] ring-1 ring-[var(--dd-primary-border)]'
                    : 'text-[var(--dd-ink-secondary)] hover:bg-[var(--dd-surface-subtle)] hover:text-[var(--dd-ink)]'
              }`}
            >
              {dia}
            </button>
          );
        })}
      </div>
    </div>
  );
}
