import { APP_CONFIG, type PeriodoLetivo } from '../config/appConfig';
import { db, type LocalCalendarioLetivo, type LocalCalendarioPeriodo } from '../lib/db';
import { supabase } from '../lib/supabase';
import { filtrarPeriodosPorRegra, type RegraAvaliacao } from '../utils/regrasEnsino';
import { readAllRows } from './pagination';
const bundled = APP_CONFIG.PERIODOS.map(p => ({...p}));
type CalendarRow = {escola_id: string | null; periodo: string; data_inicio: string; data_fim: string};

export function isoParaDataLocal(isoStr: string): Date {
  const [y, m, d] = isoStr.split('T')[0].split('-').map(Number);
  return new Date(y, m - 1, d);
}
/** Calendar data is presentation/validation guidance; the database enforces closures. */
export async function loadAcademicCalendar(escolaId?: string): Promise<void> {
  const key = `dc_calendar_${APP_CONFIG.YEAR}_${escolaId || 'global'}`;
  let periods: PeriodoLetivo[] = APP_CONFIG.YEAR === 2026 ? bundled.map(p => ({...p})) : [];
  try {
    const cached = JSON.parse(localStorage.getItem(key) || 'null') as PeriodoLetivo[] | null;
    if (Array.isArray(cached) && cached.every(p => typeof p.id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.dataInicio) && /^\d{4}-\d{2}-\d{2}$/.test(p.dataFim))) periods=cached;
  } catch { /* A corrupt cache does not replace the bundled calendar. */ }
  try {
    let query = supabase.from('periodos_letivos').select('escola_id, periodo, data_inicio, data_fim').eq('ano', APP_CONFIG.YEAR);
    const q = query as unknown as Record<string, unknown>;
    query = (escolaId && typeof q.or === 'function')
      ? (q.or as (arg: string) => typeof query)(`escola_id.is.null,escola_id.eq.${escolaId}`)
      : (typeof q.is === 'function' ? (q.is as (col: string, val: unknown) => typeof query)('escola_id', null) : query);
    const orderedQuery = typeof (query as unknown as Record<string, unknown>).order === 'function'
      ? query.order('periodo').order('id')
      : query;
    const qObj = orderedQuery as unknown as Record<string, unknown>;
    if (typeof qObj?.range === 'function') {
      const { data } = await readAllRows<CalendarRow>(orderedQuery);
      if (data.length) {
        const byPeriod = new Map<string, CalendarRow>();
        for (const row of data.filter(r => !r.escola_id)) byPeriod.set(row.periodo, row);
        for (const row of data.filter(r => r.escola_id === escolaId)) byPeriod.set(row.periodo, row);
        periods = [...byPeriod.values()].map(row => ({
          id: row.periodo, label: row.periodo, nome: bundled.find(p => p.id === row.periodo)?.nome || row.periodo,
          dataInicio: row.data_inicio, dataFim: row.data_fim,
        })).sort((a, b) => Number(!a.id.includes('BIMESTRE')) - Number(!b.id.includes('BIMESTRE')) || a.dataInicio.localeCompare(b.dataInicio) || a.id.localeCompare(b.id));
        localStorage.setItem(key, JSON.stringify(periods));
      }
    }
  } catch (error) { console.warn('[Calendário] Usando calendário local:',error); }
  APP_CONFIG.PERIODOS = periods;
  void sincronizarCalendariosLetivos(String(APP_CONFIG.YEAR)).catch(() => {});
}

export interface CalendarPeriodItem {
  id?: string;
  periodo: string;
  nome: string;
  dataInicio: string;
  dataFim: string;
  escolaId?: string | null;
  ano?: number;
}

/** Retorna a lista de anos com calendário já cadastrado no banco */
export async function fetchAvailableCalendarYears(): Promise<number[]> {
  try {
    const { data } = await supabase.from('periodos_letivos').select('ano');
    const dbYears = (data || []).map(r => r.ano);
    const yearsSet = new Set<number>([
      APP_CONFIG.YEAR - 1,
      APP_CONFIG.YEAR,
      APP_CONFIG.YEAR + 1,
      ...dbYears
    ]);
    return Array.from(yearsSet).sort((a, b) => a - b);
  } catch {
    return [APP_CONFIG.YEAR - 1, APP_CONFIG.YEAR, APP_CONFIG.YEAR + 1];
  }
}

/** Busca os períodos cadastrados no banco para o ano letivo especificado */
export async function fetchCalendarPeriods(
  escolaId?: string | null,
  ano: number = APP_CONFIG.YEAR
): Promise<CalendarPeriodItem[]> {
  try {
    let query = supabase
      .from('periodos_letivos')
      .select('id, escola_id, periodo, data_inicio, data_fim, ano')
      .eq('ano', ano);

    query = escolaId ? query.eq('escola_id', escolaId) : query.is('escola_id', null);

    const { data, error } = await query;
    if (error) throw error;

    const dbMap = new Map<string, { id: string; data_inicio: string; data_fim: string }>();
    (data || []).forEach(row => {
      dbMap.set(row.periodo, { id: row.id, data_inicio: row.data_inicio, data_fim: row.data_fim });
    });

    // Mescla com os períodos base do sistema, adaptando o ano caso seja diferente
    return bundled.map(bp => {
      const dbEntry = dbMap.get(bp.id);
      const defaultStart = bp.dataInicio.replace(/^\d{4}/, String(ano));
      const defaultEnd = bp.dataFim.replace(/^\d{4}/, String(ano));

      return {
        id: dbEntry?.id,
        periodo: bp.id,
        nome: bp.nome,
        dataInicio: dbEntry?.data_inicio || defaultStart,
        dataFim: dbEntry?.data_fim || defaultEnd,
        escolaId: escolaId || null,
        ano: ano,
      };
    });
  } catch (err) {
    console.warn(`[Calendário] Erro ao buscar períodos do ano ${ano} do banco, usando padrão:`, err);
    return bundled.map(bp => ({
      periodo: bp.id,
      nome: bp.nome,
      dataInicio: bp.dataInicio.replace(/^\d{4}/, String(ano)),
      dataFim: bp.dataFim.replace(/^\d{4}/, String(ano)),
      escolaId: escolaId || null,
      ano: ano,
    }));
  }
}

/** Salva as alterações de datas no Supabase para o ano especificado */
export async function saveAcademicCalendar(
  items: CalendarPeriodItem[],
  escolaId?: string | null,
  ano: number = APP_CONFIG.YEAR
): Promise<void> {
  for (const item of items) {
    if (item.id) {
      const { error } = await supabase
        .from('periodos_letivos')
        .update({
          data_inicio: item.dataInicio,
          data_fim: item.dataFim,
          ano: ano,
        })
        .eq('id', item.id);
      if (error) throw error;
    } else {
      const { data, error } = await supabase
        .from('periodos_letivos')
        .insert({
          escola_id: escolaId || null,
          ano: ano,
          periodo: item.periodo,
          data_inicio: item.dataInicio,
          data_fim: item.dataFim,
        })
        .select('id')
        .single();
      if (error) throw error;
      if (data?.id) item.id = data.id;
    }
  }

  // Recarrega o calendário ativo em memória e atualiza cache local se for o ano vigente
  if (ano === APP_CONFIG.YEAR) {
    await loadAcademicCalendar(escolaId || undefined);
  }
}

export interface TurmaCalendarioInput {
  calendario_id?: string | null;
  escola_id?: string | null;
  modalidade_id?: string | null;
}

export async function sincronizarCalendariosLetivos(
  anoLetivo: string = String(APP_CONFIG.YEAR),
): Promise<{ calendarios: LocalCalendarioLetivo[]; periodos: LocalCalendarioPeriodo[] }> {
  if (typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      const { data: calData, error: calErr } = await supabase
        .from('calendarios_letivos')
        .select('id, nome, ano_letivo, escola_id, modalidade_id, ativo, padrao, created_at')
        .eq('ano_letivo', anoLetivo)
        .eq('ativo', true);

      if (!calErr && Array.isArray(calData) && calData.length > 0) {
        const calendarios = calData as LocalCalendarioLetivo[];
        const calIds = calendarios.map((c) => c.id);
        const { data: perData, error: perErr } = await supabase
          .from('calendario_periodos')
          .select('id, calendario_id, codigo, nome, tipo, ordem, data_inicio, data_fim')
          .in('calendario_id', calIds)
          .order('ordem');

        const periodos = !perErr && Array.isArray(perData) ? (perData as LocalCalendarioPeriodo[]) : [];
        const nowIso = new Date().toISOString();
        void Promise.allSettled([
          db.calendarios_letivos.bulkPut(calendarios.map((c) => ({ ...c, updatedAt: nowIso }))),
          periodos.length > 0
            ? db.calendario_periodos.bulkPut(periodos.map((p) => ({ ...p, updatedAt: nowIso })))
            : Promise.resolve(),
        ]);

        return { calendarios, periodos };
      }
    } catch {
      // Fallback para IndexedDB abaixo
    }
  }

  try {
    const calendarios = (await db.calendarios_letivos.where('ano_letivo').equals(anoLetivo).toArray())
      .filter((c) => c.ativo !== false);
    const calIds = new Set(calendarios.map((c) => c.id));
    const periodos = (await db.calendario_periodos.orderBy('ordem').toArray())
      .filter((p) => calIds.has(p.calendario_id));
    return { calendarios, periodos };
  } catch {
    return { calendarios: [], periodos: [] };
  }
}

/**
 * Resolve o calendário letivo aplicável à turma na ordem de prioridade:
 * turma.calendario_id -> escola_id + modalidade_id -> escola_id -> padrao = true -> null.
 */
export function resolverCalendarioDaTurma(
  turma: TurmaCalendarioInput | null | undefined,
  calendarios: LocalCalendarioLetivo[],
): LocalCalendarioLetivo | null {
  const ativos = (calendarios || []).filter((c) => c.ativo !== false);
  if (ativos.length === 0) return null;

  if (turma?.calendario_id) {
    const porTurma = ativos.find((c) => c.id === turma.calendario_id);
    if (porTurma) return porTurma;
  }

  if (turma?.escola_id && turma?.modalidade_id) {
    const porEscolaMod = ativos.find(
      (c) => c.escola_id === turma.escola_id && c.modalidade_id === turma.modalidade_id,
    );
    if (porEscolaMod) return porEscolaMod;
  }

  if (turma?.escola_id) {
    const porEscolaGeral = ativos.find(
      (c) => c.escola_id === turma.escola_id && !c.modalidade_id,
    );
    if (porEscolaGeral) return porEscolaGeral;

    const porEscolaQualquer = ativos.find((c) => c.escola_id === turma.escola_id);
    if (porEscolaQualquer) return porEscolaQualquer;
  }

  const padraoRede = ativos.find((c) => c.padrao && !c.escola_id) || ativos.find((c) => c.padrao);
  return padraoRede || null;
}

/**
 * Resolve os períodos efetivos de uma turma (com fallback para APP_CONFIG.PERIODOS)
 * e aplica o filtro por regra de avaliação (bimestral, semestral, anual).
 */
export function resolverPeriodosEfetivosDaTurma(
  turma: TurmaCalendarioInput | null | undefined,
  calendarios: LocalCalendarioLetivo[],
  periodosCalendario: LocalCalendarioPeriodo[],
  regra?: RegraAvaliacao | null,
): PeriodoLetivo[] {
  const calendario = resolverCalendarioDaTurma(turma, calendarios);
  let base: PeriodoLetivo[] = [];

  if (calendario) {
    const doCal = (periodosCalendario || [])
      .filter((p) => p.calendario_id === calendario.id)
      .sort((a, b) => a.ordem - b.ordem)
      .map((p) => ({
        id: p.codigo,
        label: p.codigo,
        nome: p.nome,
        dataInicio: p.data_inicio,
        dataFim: p.data_fim,
      }));
    if (doCal.length > 0) {
      base = doCal;
    }
  }

  if (base.length === 0) {
    base = APP_CONFIG.PERIODOS.map((p) => ({ ...p }));
  }

  return regra ? filtrarPeriodosPorRegra(base, regra) : base;
}

export function dataEstaNoPeriodoLocal(dataIso: string, periodo: Pick<PeriodoLetivo, 'dataInicio' | 'dataFim'>): boolean {
  const ref = isoParaDataLocal(dataIso);
  return ref >= isoParaDataLocal(periodo.dataInicio) && ref <= isoParaDataLocal(periodo.dataFim);
}

/** Salva apenas as datas de início e término do período de Recuperação para um ano letivo. */
export async function salvarPeriodoRecuperacao(
  dataInicio: string,
  dataFim: string,
  escolaId?: string | null,
  ano: number = APP_CONFIG.YEAR,
): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataInicio) || !/^\d{4}-\d{2}-\d{2}$/.test(dataFim)) {
    throw new Error('Informe datas válidas de início e término da Recuperação.');
  }
  if (dataFim < dataInicio) {
    throw new Error('A data de término da Recuperação deve ser igual ou posterior à data de início.');
  }

  let query = supabase
    .from('periodos_letivos')
    .select('id')
    .eq('ano', ano)
    .eq('periodo', 'RECUPERAÇÃO');

  query = escolaId ? query.eq('escola_id', escolaId) : query.is('escola_id', null);

  const { data: existing, error: selectError } = await query.maybeSingle();
  if (selectError) throw selectError;

  if (existing?.id) {
    const { error: updateError } = await supabase
      .from('periodos_letivos')
      .update({
        data_inicio: dataInicio,
        data_fim: dataFim,
      })
      .eq('id', existing.id);
    if (updateError) throw updateError;
  } else {
    const { error: insertError } = await supabase
      .from('periodos_letivos')
      .insert({
        escola_id: escolaId || null,
        ano,
        periodo: 'RECUPERAÇÃO',
        data_inicio: dataInicio,
        data_fim: dataFim,
      });
    if (insertError) throw insertError;
  }

  if (ano === APP_CONFIG.YEAR) {
    await loadAcademicCalendar(escolaId || undefined);
  }
}

export interface TurmaCalendarioInput {
  calendario_id?: string | null;
  escola_id?: string | null;
  modalidade_id?: string | null;
}

export async function sincronizarCalendariosLetivos(
  anoLetivo: string = String(APP_CONFIG.YEAR),
): Promise<{ calendarios: LocalCalendarioLetivo[]; periodos: LocalCalendarioPeriodo[] }> {
  if (typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      const { data: calData, error: calErr } = await supabase
        .from('calendarios_letivos')
        .select('id, nome, ano_letivo, escola_id, modalidade_id, ativo, padrao, created_at')
        .eq('ano_letivo', anoLetivo)
        .eq('ativo', true);

      if (!calErr && Array.isArray(calData) && calData.length > 0) {
        const calendarios = calData as LocalCalendarioLetivo[];
        const calIds = calendarios.map((c) => c.id);
        const { data: perData, error: perErr } = await supabase
          .from('calendario_periodos')
          .select('id, calendario_id, codigo, nome, tipo, ordem, data_inicio, data_fim')
          .in('calendario_id', calIds)
          .order('ordem');

        const periodos = !perErr && Array.isArray(perData) ? (perData as LocalCalendarioPeriodo[]) : [];
        const nowIso = new Date().toISOString();
        void Promise.allSettled([
          db.calendarios_letivos.bulkPut(calendarios.map((c) => ({ ...c, updatedAt: nowIso }))),
          periodos.length > 0
            ? db.calendario_periodos.bulkPut(periodos.map((p) => ({ ...p, updatedAt: nowIso })))
            : Promise.resolve(),
        ]);

        return { calendarios, periodos };
      }
    } catch {
      // Fallback para IndexedDB abaixo
    }
  }

  try {
    const calendarios = (await db.calendarios_letivos.where('ano_letivo').equals(anoLetivo).toArray())
      .filter((c) => c.ativo !== false);
    const calIds = new Set(calendarios.map((c) => c.id));
    const periodos = (await db.calendario_periodos.orderBy('ordem').toArray())
      .filter((p) => calIds.has(p.calendario_id));
    return { calendarios, periodos };
  } catch {
    return { calendarios: [], periodos: [] };
  }
}

/**
 * Resolve o calendário letivo aplicável à turma na ordem de prioridade:
 * turma.calendario_id -> escola_id + modalidade_id -> escola_id -> padrao = true -> null.
 */
export function resolverCalendarioDaTurma(
  turma: TurmaCalendarioInput | null | undefined,
  calendarios: LocalCalendarioLetivo[],
): LocalCalendarioLetivo | null {
  const ativos = (calendarios || []).filter((c) => c.ativo !== false);
  if (ativos.length === 0) return null;

  if (turma?.calendario_id) {
    const porTurma = ativos.find((c) => c.id === turma.calendario_id);
    if (porTurma) return porTurma;
  }

  if (turma?.escola_id && turma?.modalidade_id) {
    const porEscolaMod = ativos.find(
      (c) => c.escola_id === turma.escola_id && c.modalidade_id === turma.modalidade_id,
    );
    if (porEscolaMod) return porEscolaMod;
  }

  if (turma?.escola_id) {
    const porEscolaGeral = ativos.find(
      (c) => c.escola_id === turma.escola_id && !c.modalidade_id,
    );
    if (porEscolaGeral) return porEscolaGeral;

    const porEscolaQualquer = ativos.find((c) => c.escola_id === turma.escola_id);
    if (porEscolaQualquer) return porEscolaQualquer;
  }

  const padraoRede = ativos.find((c) => c.padrao && !c.escola_id) || ativos.find((c) => c.padrao);
  return padraoRede || null;
}

/**
 * Resolve os períodos efetivos de uma turma (com fallback para APP_CONFIG.PERIODOS)
 * e aplica o filtro por regra de avaliação (bimestral, semestral, anual).
 */
export function resolverPeriodosEfetivosDaTurma(
  turma: TurmaCalendarioInput | null | undefined,
  calendarios: LocalCalendarioLetivo[],
  periodosCalendario: LocalCalendarioPeriodo[],
  regra?: RegraAvaliacao | null,
): PeriodoLetivo[] {
  const calendario = resolverCalendarioDaTurma(turma, calendarios);
  let base: PeriodoLetivo[] = [];

  if (calendario) {
    const doCal = (periodosCalendario || [])
      .filter((p) => p.calendario_id === calendario.id)
      .sort((a, b) => a.ordem - b.ordem)
      .map((p) => ({
        id: p.codigo,
        label: p.codigo,
        nome: p.nome,
        dataInicio: p.data_inicio,
        dataFim: p.data_fim,
      }));
    if (doCal.length > 0) {
      base = doCal;
    }
  }

  if (base.length === 0) {
    base = APP_CONFIG.PERIODOS.map((p) => ({ ...p }));
  }

  return regra ? filtrarPeriodosPorRegra(base, regra) : base;
}

export function dataEstaNoPeriodoLocal(dataIso: string, periodo: Pick<PeriodoLetivo, 'dataInicio' | 'dataFim'>): boolean {
  const ref = isoParaDataLocal(dataIso);
  return ref >= isoParaDataLocal(periodo.dataInicio) && ref <= isoParaDataLocal(periodo.dataFim);
}


