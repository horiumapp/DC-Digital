import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { 
  CalendarDays, 
  Save, 
  RotateCcw, 
  CheckCircle2, 
  AlertTriangle, 
  Clock, 
  Building2, 
  ChevronDown, 
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Calendar,
  Copy,
  Sun
} from 'lucide-react';
import { useToast } from '../../components/common/Toast';
import { APP_CONFIG } from '../../config/appConfig';
import {
  fetchCalendarPeriods,
  saveAcademicCalendar,
  fetchAvailableCalendarYears,
  type CalendarPeriodItem
} from '../../services/academicCalendar';
import { AlertBanner, Skeleton, StatusBadge } from '../../components/ui/UIPrimitives';

interface EscolaSimple {
  id: string;
  nome: string;
}

export default function TabCalendario() {
  const { showSuccess, showError, showWarning } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [escolas, setEscolas] = useState<EscolaSimple[]>([]);
  const [selectedEscolaId, setSelectedEscolaId] = useState<string>(''); // '' = Geral da Rede
  
  // Controle de Ano Selecionado
  const [selectedYear, setSelectedYear] = useState<number>(APP_CONFIG.YEAR);
  const [availableYears, setAvailableYears] = useState<number[]>([
    APP_CONFIG.YEAR - 1, 
    APP_CONFIG.YEAR, 
    APP_CONFIG.YEAR + 1
  ]);

  const [periodos, setPeriodos] = useState<CalendarPeriodItem[]>([]);
  const [hasChanges, setHasChanges] = useState(false);
  const [showOtherPeriods, setShowOtherPeriods] = useState(false);

  // Carrega escolas e lista de anos existentes
  useEffect(() => {
    async function initMetadata() {
      const { data: escData } = await supabase.from('escolas').select('id, nome').order('nome');
      if (escData) setEscolas(escData);

      const years = await fetchAvailableCalendarYears();
      if (years.length) setAvailableYears(years);
    }
    initMetadata();
  }, []);

  const loadData = useCallback(async (ano: number, escolaId?: string) => {
    setLoading(true);
    try {
      const data = await fetchCalendarPeriods(escolaId ? escolaId : null, ano);
      setPeriodos(data);
      setHasChanges(false);
    } catch (err) {
      console.error(err);
      showError(`Não foi possível carregar os períodos letivos do ano ${ano}.`);
    } finally {
      setLoading(false);
    }
  }, [showError]);

  useEffect(() => {
    loadData(selectedYear, selectedEscolaId);
  }, [selectedYear, selectedEscolaId, loadData]);

  const handleYearChange = (newYear: number) => {
    if (newYear < 2000 || newYear > 2100) return;
    if (hasChanges) {
      const confirmChange = window.confirm(
        'Você possui alterações não salvas no ano atual. Deseja trocar de ano e descartar as alterações?'
      );
      if (!confirmChange) return;
    }
    setSelectedYear(newYear);
    if (!availableYears.includes(newYear)) {
      setAvailableYears(prev => [...prev, newYear].sort((a, b) => a - b));
    }
  };

  const handleDateChange = (periodoId: string, field: 'dataInicio' | 'dataFim', value: string) => {
    setPeriodos(prev => prev.map(p => {
      if (p.periodo === periodoId) {
        return { ...p, [field]: value };
      }
      return p;
    }));
    setHasChanges(true);
  };

  const handleResetToDefault = () => {
    setPeriodos(prev => prev.map(p => {
      const bundled = APP_CONFIG.PERIODOS.find(bp => bp.id === p.periodo);
      if (bundled) {
        return { 
          ...p, 
          dataInicio: bundled.dataInicio.replace(/^\d{4}/, String(selectedYear)), 
          dataFim: bundled.dataFim.replace(/^\d{4}/, String(selectedYear)) 
        };
      }
      return p;
    }));
    setHasChanges(true);
    showWarning(`Datas adaptadas para o padrão do ano ${selectedYear}. Clique em "Salvar" para confirmar.`);
  };

  const handleCopyFromPreviousYear = async () => {
    const prevYear = selectedYear - 1;
    try {
      const prevData = await fetchCalendarPeriods(selectedEscolaId ? selectedEscolaId : null, prevYear);
      if (prevData && prevData.length) {
        setPeriodos(prev => prev.map(p => {
          const match = prevData.find(pd => pd.periodo === p.periodo);
          if (match) {
            return {
              ...p,
              dataInicio: match.dataInicio.replace(/^\d{4}/, String(selectedYear)),
              dataFim: match.dataFim.replace(/^\d{4}/, String(selectedYear))
            };
          }
          return p;
        }));
        setHasChanges(true);
        showSuccess(`Datas copiadas do ano ${prevYear} com os meses preservados para ${selectedYear}! Clique em "Salvar".`);
      }
    } catch {
      showError(`Não foi possível carregar as datas do ano ${prevYear}.`);
    }
  };

  const handleSave = async () => {
    // 1. Validação de consistência de datas
    for (const p of periodos) {
      if (!p.dataInicio || !p.dataFim) {
        showError(`Preencha a data de início e término de ${p.nome}.`);
        return;
      }
      if (p.dataInicio > p.dataFim) {
        showError(`A data de início de ${p.nome} não pode ser posterior à data de término.`);
        return;
      }
    }

    setSaving(true);
    try {
      await saveAcademicCalendar(periodos, selectedEscolaId ? selectedEscolaId : null, selectedYear);
      setHasChanges(false);
      showSuccess(`Calendário do ano letivo ${selectedYear} salvo com sucesso!`);
      
      // Atualiza lista de anos disponíveis caso seja um novo ano
      if (!availableYears.includes(selectedYear)) {
        setAvailableYears(prev => [...prev, selectedYear].sort((a, b) => a - b));
      }
    } catch (err: unknown) {
      console.error(err);
      const msg = err instanceof Error ? err.message : 'Erro ao salvar no banco.';
      showError(`Falha ao salvar calendário: ${msg}`);
    } finally {
      setSaving(false);
    }
  };

  // Separação entre Bimestres, Férias, Recuperação e outros períodos (Semestrais/Único)
  const bimestres = useMemo(() => {
    return periodos.filter(p => p.periodo.includes('BIMESTRE'));
  }, [periodos]);

  const feriasPeriodo = useMemo(() => {
    return periodos.find(p => {
      const upper = p.periodo.toUpperCase();
      return upper.includes('FÉRIAS') || upper.includes('FERIAS');
    }) || null;
  }, [periodos]);

  const recuperacaoPeriodo = useMemo(() => {
    return periodos.find(p => p.periodo.toUpperCase().includes('RECUPERA')) || null;
  }, [periodos]);

  const outrosPeriodos = useMemo(() => {
    return periodos.filter(p => {
      const upper = p.periodo.toUpperCase();
      return !upper.includes('BIMESTRE') && !upper.includes('RECUPERA') && !upper.includes('FÉRIAS') && !upper.includes('FERIAS');
    });
  }, [periodos]);

  // Função para identificar o status do período em relação à data de hoje
  const getPeriodoStatus = (dataInicio: string, dataFim: string) => {
    const hojeStr = new Date().toISOString().split('T')[0];
    if (hojeStr >= dataInicio && hojeStr <= dataFim) {
      return { label: 'Bimestre vigente', tone: 'success' as const };
    }
    if (hojeStr < dataInicio) {
      return { label: 'Futuro', tone: 'info' as const };
    }
    return { label: 'Encerrado', tone: 'neutral' as const };
  };

  // Cálculo de dias úteis aproximados / duração
  const calculateDays = (inicio: string, fim: string) => {
    if (!inicio || !fim) return 0;
    const d1 = new Date(inicio);
    const d2 = new Date(fim);
    const diff = Math.ceil((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    return diff > 0 ? diff : 0;
  };

  const isCurrentActiveYear = selectedYear === APP_CONFIG.YEAR;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--dd-border)] pb-5 xl:flex-row xl:items-center">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)]">
            <CalendarDays className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-[var(--dd-ink)]">
                Calendário letivo
              </h3>
              <StatusBadge tone={isCurrentActiveYear ? 'primary' : 'neutral'}>
                {isCurrentActiveYear ? `Ano vigente (${selectedYear})` : `Ano ${selectedYear}`}
              </StatusBadge>
            </div>
            <p className="mt-0.5 text-xs text-[var(--dd-ink-muted)]">
              Selecione o ano letivo para consultar ou alterar as datas oficiais de cada bimestre.
            </p>
            <div className="mt-2">
              <Link to="/virada-ano-letivo" className="dd-btn-secondary !min-h-8 !px-3 !text-xs">
                Assistente de Encerramento e Virada de Ano Letivo
              </Link>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface)] p-1">
            <button
              type="button"
              onClick={() => handleYearChange(selectedYear - 1)}
              className="rounded-lg p-1.5 text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-surface-alt)] hover:text-[var(--dd-ink)]"
              title="Ano anterior"
              aria-label="Ano anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-1.5 px-2">
              <Calendar className="h-4 w-4 text-[var(--dd-primary)]" />
              <select
                aria-label="Selecionar ano letivo"
                value={selectedYear}
                onChange={(e) => handleYearChange(parseInt(e.target.value, 10))}
                className="cursor-pointer bg-transparent py-1 text-sm font-semibold text-[var(--dd-ink)] focus:outline-none"
              >
                {availableYears.map(yr => (
                  <option key={yr} value={yr}>
                    Ano letivo {yr} {yr === APP_CONFIG.YEAR ? '★' : ''}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => handleYearChange(selectedYear + 1)}
              className="rounded-lg p-1.5 text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-surface-alt)] hover:text-[var(--dd-ink)]"
              title="Próximo ano"
              aria-label="Próximo ano"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {escolas.length > 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface)] px-3 py-2">
              <Building2 className="h-4 w-4 shrink-0 text-[var(--dd-ink-subtle)]" />
              <select
                aria-label="Escopo do calendário"
                value={selectedEscolaId}
                onChange={(e) => setSelectedEscolaId(e.target.value)}
                className="max-w-[220px] truncate bg-transparent text-xs font-medium text-[var(--dd-ink)] focus:outline-none"
              >
                <option value="">Geral da Rede (Padrão Municipal)</option>
                {escolas.map(esc => (
                  <option key={esc.id} value={esc.id}>
                    Escola: {esc.nome}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={handleCopyFromPreviousYear}
            disabled={saving}
            className="dd-btn-secondary h-9 gap-1.5 px-3 text-xs"
            title={`Copiar datas do ano ${selectedYear - 1} ajustando para ${selectedYear}`}
          >
            <Copy className="h-3.5 w-3.5" />
            Copiar de {selectedYear - 1}
          </button>

          <button
            type="button"
            onClick={handleResetToDefault}
            disabled={saving}
            className="dd-btn-secondary h-9 gap-1.5 px-3 text-xs"
            title="Redefinir para as datas sugeridas da aplicação"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Padrão
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={saving || !hasChanges}
            className="dd-btn-primary h-9 gap-1.5 px-4 text-xs"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Salvando...' : `Salvar ano ${selectedYear}`}
          </button>
        </div>
      </div>

      <AlertBanner tone="info" title={`Gerenciamento multi-ano (${selectedYear})`}>
        Você pode planejar o calendário de anos futuros ou consultar o histórico de anos anteriores. Ao salvar, as datas ficam registradas especificamente para o ano letivo <strong>{selectedYear}</strong>.
      </AlertBanner>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-44 w-full rounded-2xl" />
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="space-y-4">
            <h4 className="flex items-center gap-2 text-sm font-semibold text-[var(--dd-ink)]">
              <span>Bimestres de {selectedYear}</span>
              <span className="text-xs font-normal text-[var(--dd-ink-subtle)]">({bimestres.length} períodos)</span>
            </h4>

            {(() => {
              const renderBimestreCard = (item: CalendarPeriodItem, numeroBimestre: number) => {
                const status = getPeriodoStatus(item.dataInicio, item.dataFim);
                const dias = calculateDays(item.dataInicio, item.dataFim);
                const isInvalid = item.dataInicio && item.dataFim && item.dataInicio > item.dataFim;

                return (
                  <div
                    key={item.periodo}
                    className="dd-card space-y-4 p-5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--dd-primary-solid)] text-xs font-bold dd-tabular text-[var(--dd-primary-fg)]">
                          {numeroBimestre}
                        </span>
                        <div>
                          <h5 className="text-sm font-semibold text-[var(--dd-ink)]">{item.nome}</h5>
                          <span className="font-mono text-xs dd-tabular text-[var(--dd-ink-subtle)]">{item.periodo} · {selectedYear}</span>
                        </div>
                      </div>

                      <StatusBadge tone={status.tone}>
                        {status.label}
                      </StatusBadge>
                    </div>

                    <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">
                          Data de início
                        </label>
                        <input
                          type="date"
                          value={item.dataInicio}
                          onChange={(e) => handleDateChange(item.periodo, 'dataInicio', e.target.value)}
                          className="dd-input h-9 text-sm dd-tabular"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">
                          Data de término
                        </label>
                        <input
                          type="date"
                          value={item.dataFim}
                          onChange={(e) => handleDateChange(item.periodo, 'dataFim', e.target.value)}
                          className="dd-input h-9 text-sm dd-tabular"
                        />
                      </div>
                    </div>

                    {isInvalid ? (
                      <div className="flex items-center gap-1.5 pt-1 text-xs font-medium text-[var(--dd-danger)]">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        Data de término deve ser posterior à data de início.
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--dd-border)] pt-2.5 text-xs text-[var(--dd-ink-muted)]">
                        <span className="flex items-center gap-1.5 dd-tabular">
                          <Clock className="h-3.5 w-3.5 text-[var(--dd-ink-subtle)]" />
                          Duração: {dias} dias corridos
                        </span>
                        <span className="dd-tabular text-[var(--dd-ink-subtle)]">
                          {new Date(item.dataInicio + 'T12:00:00').toLocaleDateString('pt-BR')} até {new Date(item.dataFim + 'T12:00:00').toLocaleDateString('pt-BR')}
                        </span>
                      </div>
                    )}
                  </div>
                );
              };

              const segundoBim = bimestres[1];
              const terceiroBim = bimestres[2];
              const diasFerias = feriasPeriodo ? calculateDays(feriasPeriodo.dataInicio, feriasPeriodo.dataFim) : 0;
              const feriasInvalidOrder = Boolean(feriasPeriodo && feriasPeriodo.dataFim < feriasPeriodo.dataInicio);
              const feriasOverlaps = Boolean(
                feriasPeriodo &&
                !feriasInvalidOrder &&
                ((segundoBim?.dataFim && feriasPeriodo.dataInicio <= segundoBim.dataFim) ||
                  (terceiroBim?.dataInicio && feriasPeriodo.dataFim >= terceiroBim.dataInicio)),
              );

              return (
                <>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {bimestres.slice(0, 2).map((item, idx) => renderBimestreCard(item, idx + 1))}
                  </div>

                  {feriasPeriodo && (
                    <div className="dd-card space-y-4 border-amber-500/30 bg-amber-500/5 p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300">
                            <Sun className="h-4 w-4" />
                          </span>
                          <div>
                            <h5 className="text-sm font-semibold text-[var(--dd-ink)]">
                              {feriasPeriodo.nome}
                            </h5>
                            <p className="text-xs text-[var(--dd-ink-muted)]">
                              Recesso escolar entre o 2º e o 3º Bimestre · {feriasPeriodo.periodo} · {selectedYear}
                            </p>
                          </div>
                        </div>
                        <StatusBadge tone="warning">
                          {diasFerias} {diasFerias === 1 ? 'dia' : 'dias'}
                        </StatusBadge>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">
                            Data de início
                          </label>
                          <input
                            type="date"
                            value={feriasPeriodo.dataInicio}
                            onChange={(e) => handleDateChange(feriasPeriodo.periodo, 'dataInicio', e.target.value)}
                            className="dd-input h-9 text-sm dd-tabular"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">
                            Data de término
                          </label>
                          <input
                            type="date"
                            value={feriasPeriodo.dataFim}
                            onChange={(e) => handleDateChange(feriasPeriodo.periodo, 'dataFim', e.target.value)}
                            className="dd-input h-9 text-sm dd-tabular"
                          />
                        </div>
                      </div>

                      {feriasInvalidOrder ? (
                        <div className="flex items-center gap-1.5 pt-1 text-xs font-medium text-[var(--dd-danger)]">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          Data de término deve ser posterior ou igual à data de início.
                        </div>
                      ) : (
                        <>
                          {feriasOverlaps && (
                            <div className="flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              Recomenda-se definir as férias entre o término do 2º Bimestre ({segundoBim?.dataFim.split('-').reverse().join('/')}) e o início do 3º Bimestre ({terceiroBim?.dataInicio.split('-').reverse().join('/')}).
                            </div>
                          )}
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--dd-border)] pt-2.5 text-xs text-[var(--dd-ink-muted)]">
                            <span className="flex items-center gap-1.5 dd-tabular">
                              <Clock className="h-3.5 w-3.5 text-[var(--dd-ink-subtle)]" />
                              Duração: {diasFerias} dias corridos
                            </span>
                            <span className="dd-tabular text-[var(--dd-ink-subtle)]">
                              {new Date(feriasPeriodo.dataInicio + 'T12:00:00').toLocaleDateString('pt-BR')} até {new Date(feriasPeriodo.dataFim + 'T12:00:00').toLocaleDateString('pt-BR')}
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {bimestres.slice(2).map((item, idx) => renderBimestreCard(item, idx + 3))}
                  </div>
                </>
              );
            })()}
          </div>

          {recuperacaoPeriodo && (() => {
            const diasRec = calculateDays(recuperacaoPeriodo.dataInicio, recuperacaoPeriodo.dataFim);
            const quartoBim = bimestres.find(b => b.periodo.startsWith('4')) || bimestres[bimestres.length - 1];
            const isInvalidOrder = recuperacaoPeriodo.dataFim < recuperacaoPeriodo.dataInicio;
            const overlapsBimestre = Boolean(quartoBim?.dataFim && recuperacaoPeriodo.dataInicio <= quartoBim.dataFim);
            return (
              <div className="space-y-3">
                <h4 className="text-xs font-semibold text-[var(--dd-ink-muted)]">
                  Recuperação final ({selectedYear})
                </h4>
                <div className="dd-card space-y-4 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h5 className="text-base font-semibold text-[var(--dd-ink)]">
                        {recuperacaoPeriodo.nome}
                      </h5>
                      <p className="text-xs text-[var(--dd-ink-muted)]">
                        Define os dias exibidos na Grade de Recuperação e no Diário de Classe após o 4º Bimestre.
                      </p>
                    </div>
                    <StatusBadge tone="primary">
                      {diasRec} {diasRec === 1 ? 'dia' : 'dias'}
                    </StatusBadge>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">
                        Data de início
                      </label>
                      <input
                        type="date"
                        value={recuperacaoPeriodo.dataInicio}
                        onChange={(e) => handleDateChange(recuperacaoPeriodo.periodo, 'dataInicio', e.target.value)}
                        className="dd-input h-9 text-sm dd-tabular"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">
                        Data de término
                      </label>
                      <input
                        type="date"
                        value={recuperacaoPeriodo.dataFim}
                        onChange={(e) => handleDateChange(recuperacaoPeriodo.periodo, 'dataFim', e.target.value)}
                        className="dd-input h-9 text-sm dd-tabular"
                      />
                    </div>
                  </div>

                  {isInvalidOrder && (
                    <div className="flex items-center gap-1.5 pt-1 text-xs font-medium text-[var(--dd-danger)]">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Data de término deve ser posterior ou igual à data de início.
                    </div>
                  )}
                  {!isInvalidOrder && overlapsBimestre && (
                    <div className="flex items-center gap-1.5 pt-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Recomenda-se iniciar a Recuperação após o término do 4º Bimestre ({quartoBim?.dataFim.split('-').reverse().join('/')}).
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowOtherPeriods(!showOtherPeriods)}
              className="flex items-center gap-2 py-2 text-xs font-semibold text-[var(--dd-ink-muted)] transition-colors hover:text-[var(--dd-ink)]"
            >
              {showOtherPeriods ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              {showOtherPeriods ? 'Ocultar outros períodos' : `Ver outros períodos de ${selectedYear} (Semestres e Período Único)`}
            </button>

            {showOtherPeriods && (
              <div className="mt-3 grid grid-cols-1 gap-4 border-t border-[var(--dd-border)] pt-4 md:grid-cols-2">
                {outrosPeriodos.map((item) => {
                  const dias = calculateDays(item.dataInicio, item.dataFim);
                  return (
                    <div
                      key={item.periodo}
                      className="dd-card space-y-3 bg-[var(--dd-surface-alt)] p-4"
                    >
                      <div className="flex items-center justify-between">
                        <h5 className="text-sm font-semibold text-[var(--dd-ink)]">{item.nome}</h5>
                        <span className="text-xs dd-tabular text-[var(--dd-ink-subtle)]">{dias} dias</span>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">
                            Início
                          </label>
                          <input
                            type="date"
                            value={item.dataInicio}
                            onChange={(e) => handleDateChange(item.periodo, 'dataInicio', e.target.value)}
                            className="dd-input h-9 text-xs dd-tabular"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">
                            Término
                          </label>
                          <input
                            type="date"
                            value={item.dataFim}
                            onChange={(e) => handleDateChange(item.periodo, 'dataFim', e.target.value)}
                            className="dd-input h-9 text-xs dd-tabular"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {hasChanges && (
            <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--dd-primary)] bg-[var(--dd-surface-elevated)] p-4 shadow-lg">
              <div className="flex items-center gap-2.5 text-sm font-medium text-[var(--dd-ink)]">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--dd-success)]" />
                <span>
                  Você possui alterações de datas não salvas no ano letivo {selectedYear}.
                </span>
              </div>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="dd-btn-primary h-9 px-4 text-xs"
              >
                {saving ? 'Gravando...' : `Salvar ano ${selectedYear}`}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
