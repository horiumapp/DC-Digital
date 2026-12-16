export type TipoGradeHorario = 'REGULAR' | 'RECUPERACAO';

export interface DiaRecuperacao {
  diaSemana: number;
  nomeDia: string;
  dataIso: string;
  dataCurta: string;
}

export interface SlotGradeLike {
  id?: string;
  nome?: string;
  componente_horario?: string;
}

export interface ContagemTurmaComponente {
  turmaId: string;
  turmaNome: string;
  componente: string;
  count: number;
}

export interface ResumoValidacaoRecuperacao {
  turmaId: string;
  turmaNome: string;
  componente: string;
  esperado: number;
  atual: number;
  ok: boolean;
}

const DIAS_SEMANA_LABELS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'] as const;

export function obterDiasDaRecuperacao(dataInicio: string, dataFim: string): DiaRecuperacao[] {
  if (!dataInicio || !dataFim) return [];
  const [sy, sm, sd] = dataInicio.split('-').map(Number);
  const [ey, em, ed] = dataFim.split('-').map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) return [];

  const inicio = new Date(sy, sm - 1, sd);
  const fim = new Date(ey, em - 1, ed);
  if (inicio > fim) return [];

  const dias: DiaRecuperacao[] = [];
  const cursor = new Date(inicio);
  while (cursor <= fim && dias.length < 14) {
    const dow = cursor.getDay();
    const y = cursor.getFullYear();
    const m = String(cursor.getMonth() + 1).padStart(2, '0');
    const d = String(cursor.getDate()).padStart(2, '0');
    dias.push({
      diaSemana: dow,
      nomeDia: DIAS_SEMANA_LABELS[dow] || '',
      dataIso: `${y}-${m}-${d}`,
      dataCurta: `${d}/${m}`,
    });
    cursor.setDate(cursor.getDate() + 1);
  }
  return dias;
}

export function contarAulasPorTurmaComponente(
  schedule: Record<string, SlotGradeLike>,
  fallbackDisciplina = '',
): Map<string, ContagemTurmaComponente> {
  const map = new Map<string, ContagemTurmaComponente>();

  Object.values(schedule).forEach((item) => {
    if (!item?.id) return;
    const comp = (item.componente_horario || fallbackDisciplina || '').trim();
    if (!comp) return;

    const key = `${item.id}||${comp.toUpperCase()}`;
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(key, {
        turmaId: item.id,
        turmaNome: item.nome || 'Turma',
        componente: comp,
        count: 1,
      });
    }
  });

  return map;
}

export function validarQuantidadeAulasRecuperacao(
  regularSchedule: Record<string, SlotGradeLike>,
  recuperacaoSchedule: Record<string, SlotGradeLike>,
  fallbackDisciplina = '',
): {
  valido: boolean;
  divergencias: ResumoValidacaoRecuperacao[];
  resumo: ResumoValidacaoRecuperacao[];
} {
  const regMap = contarAulasPorTurmaComponente(regularSchedule, fallbackDisciplina);
  const recMap = contarAulasPorTurmaComponente(recuperacaoSchedule, fallbackDisciplina);

  const resumo: ResumoValidacaoRecuperacao[] = [];
  regMap.forEach((reg, key) => {
    const rec = recMap.get(key);
    const atual = rec?.count ?? 0;
    resumo.push({
      turmaId: reg.turmaId,
      turmaNome: reg.turmaNome,
      componente: reg.componente,
      esperado: reg.count,
      atual,
      ok: atual === reg.count,
    });
  });

  if (Object.keys(recuperacaoSchedule).length === 0) {
    return { valido: true, divergencias: [], resumo };
  }

  const divergencias: ResumoValidacaoRecuperacao[] = [];
  resumo.forEach((item) => {
    if (item.atual > 0 && !item.ok) {
      divergencias.push(item);
    }
  });

  recMap.forEach((rec, key) => {
    if (!regMap.has(key)) {
      divergencias.push({
        turmaId: rec.turmaId,
        turmaNome: rec.turmaNome,
        componente: rec.componente,
        esperado: 0,
        atual: rec.count,
        ok: false,
      });
    }
  });

  return {
    valido: divergencias.length === 0,
    divergencias,
    resumo,
  };
}

export function filtrarHorarioParaPeriodo<T extends { tipo_grade?: string }>(
  horarios: T[],
  isRecuperacao: boolean,
): T[] {
  if (!isRecuperacao) {
    return horarios.filter((h) => (h.tipo_grade || 'REGULAR') === 'REGULAR');
  }
  const recuperacao = horarios.filter((h) => h.tipo_grade === 'RECUPERACAO');
  if (recuperacao.length > 0) {
    return recuperacao;
  }
  return horarios.filter((h) => (h.tipo_grade || 'REGULAR') === 'REGULAR');
}
