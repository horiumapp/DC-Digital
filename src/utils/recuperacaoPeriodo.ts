import type { PeriodoLetivo } from '../config/appConfig';
import type { Aluno, Avaliacao } from '../contexts/TurmaContext';
import { formatarDataParaISO, getBimestreNumero } from './dateUtils';
import { parentIdVinculado } from './parentId';

function addDaysIso(isoDate: string, days: number): string {
  const [ano, mes, dia] = isoDate.split('-').map(Number);
  const date = new Date(ano, mes - 1, dia + days);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isAvaliacaoRecuperacaoOu2Ch(av: Avaliacao): boolean {
  if (parentIdVinculado(av.parent_id)) return true;
  const tipo = (av.tipo || '').toLowerCase();
  return (
    tipo.startsWith('rp') ||
    tipo.includes('2ch') ||
    tipo.includes('recupera') ||
    tipo.includes('chamada')
  );
}

function parseNota(valor: string | number | null | undefined): number {
  if (valor === null || valor === undefined) return 0;
  const parsed = parseFloat(String(valor).replace(',', '.'));
  return Number.isNaN(parsed) ? 0 : parsed;
}

function notaFoiLancada(valor: string | number | null | undefined): boolean {
  if (valor === null || valor === undefined) return false;
  const trimmed = String(valor).trim();
  if (!trimmed) return false;
  return !Number.isNaN(parseFloat(trimmed.replace(',', '.')));
}

/**
 * Constrói o período de Recuperação iniciando no dia seguinte ao término do 4º Bimestre.
 */
export function obterPeriodoRecuperacao(periodos: PeriodoLetivo[]): PeriodoLetivo | null {
  const bimestres = periodos.filter((p) => p.id.toUpperCase().includes('BIMESTRE'));
  if (bimestres.length === 0) return null;

  const quartoBim =
    bimestres.find((p) => p.id.trim().startsWith('4')) || bimestres[bimestres.length - 1];
  if (!quartoBim?.dataFim) return null;

  const diaSeguinte = addDaysIso(quartoBim.dataFim, 1);
  const existing = periodos.find((p) => p.id.toUpperCase().includes('RECUPERA'));

  const dataInicio =
    existing?.dataInicio && existing.dataInicio > quartoBim.dataFim
      ? existing.dataInicio
      : diaSeguinte;
  const dataFim =
    existing?.dataFim && existing.dataFim >= dataInicio
      ? existing.dataFim
      : addDaysIso(dataInicio, 3);

  return {
    id: existing?.id || 'RECUPERAÇÃO',
    nome: 'Recuperação',
    label: existing?.label || 'RECUPERAÇÃO',
    dataInicio,
    dataFim,
  };
}

/**
 * Soma os pontos anuais do aluno nos 4 bimestres (teto 20 no 1º/2º e 30 no 3º/4º).
 */
export function calcularTotalAnualAluno(
  aluno: Aluno,
  avaliacoesBimestrais: Avaliacao[],
): number {
  const principais = avaliacoesBimestrais.filter((av) => !isAvaliacaoRecuperacaoOu2Ch(av));
  let total = 0;

  for (const bimestre of [1, 2, 3, 4]) {
    const avsBimestre = principais.filter((av) => {
      const num = getBimestreNumero(av.bimestre || '') ?? getBimestreNumero(av.data || '');
      return num === bimestre;
    });

    let somaBimestre = 0;
    for (const av of avsBimestre) {
      const rp = avaliacoesBimestrais.find(
        (item) =>
          String(item.parent_id) === String(av.id) &&
          ((item.tipo || '').toUpperCase().includes('RP') ||
            (item.tipo || '').toLowerCase().includes('recupera')),
      );
      const ch = avaliacoesBimestrais.find(
        (item) =>
          String(item.parent_id) === String(av.id) &&
          ((item.tipo || '').toUpperCase().includes('2CH') ||
            (item.tipo || '').toUpperCase().includes('CH') ||
            (item.tipo || '').toLowerCase().includes('chamada')),
      );

      const notaPrincipal = parseNota(aluno.notas?.[av.id] ?? aluno.notas?.[String(av.id)]);
      const notaCh = ch ? parseNota(aluno.notas?.[ch.id] ?? aluno.notas?.[String(ch.id)]) : 0;
      const notaRp = rp ? parseNota(aluno.notas?.[rp.id] ?? aluno.notas?.[String(rp.id)]) : 0;

      somaBimestre += Math.max(notaPrincipal, notaCh, notaRp);
    }

    const limite = bimestre <= 2 ? 20 : 30;
    total += Math.min(somaBimestre, limite);
  }

  return total;
}

/**
 * Retorna os alunos da turma com total anual abaixo de 50,00 pontos.
 */
export function listarAlunosEmRecuperacao(
  alunos: Aluno[],
  avaliacoes: Avaliacao[],
  activeTurmaId: string,
  dataFimQuartoBimestre?: string,
): Aluno[] {
  if (!alunos || alunos.length === 0) return [];

  const avaliacoesBimestrais = (avaliacoes || []).filter((av) => {
    const avTurmaId = String(av.turmaId).split('||')[0];
    if (activeTurmaId && avTurmaId !== activeTurmaId) return false;
    if ((av.bimestre || '').toUpperCase().includes('RECUPERA')) return false;
    if (dataFimQuartoBimestre && av.data) {
      const dataIso = formatarDataParaISO(av.data);
      if (dataIso > dataFimQuartoBimestre) return false;
    }
    return true;
  });

  const temAvaliacaoPrincipal = avaliacoesBimestrais.some(
    (av) => !isAvaliacaoRecuperacaoOu2Ch(av),
  );
  if (!temAvaliacaoPrincipal) return [];

  const temNotaLancada = alunos.some((aluno) =>
    avaliacoesBimestrais.some((av) => notaFoiLancada(aluno.notas?.[av.id] ?? aluno.notas?.[String(av.id)])),
  );
  if (!temNotaLancada) return [];

  return alunos.filter((aluno) => calcularTotalAnualAluno(aluno, avaliacoesBimestrais) < 50);
}
