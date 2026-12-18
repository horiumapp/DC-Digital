import type { PeriodoLetivo } from '../config/appConfig';
import type { Aluno, Avaliacao } from '../contexts/TurmaContext';
import { formatarDataParaISO, getBimestreNumero, getPeriodoInfoPorData } from './dateUtils';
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

/**
 * Calcula a nota da Recuperação Final para um aluno a partir das avaliações lançadas no período.
 */
export function calcularNotaRecuperacaoFinal(
  alunoId: string,
  avaliacoes: Avaliacao[],
  getNota: (alunoId: string, avaliacaoId: string) => string | number | null | undefined,
): { nota: number | null; maximo: number } {
  const avsRecuperacao = (avaliacoes || []).filter(
    (av) =>
      (av.bimestre || '').toUpperCase().includes('RECUPERA') ||
      getPeriodoInfoPorData(av.data || '')?.id === 'RECUPERAÇÃO',
  );
  const principalAvs = avsRecuperacao.filter((av) => !isAvaliacaoRecuperacaoOu2Ch(av));
  if (principalAvs.length === 0) return { nota: null, maximo: 10 };

  const maximo = principalAvs.reduce((acc, av) => {
    const val = Number(av.valorMaximo);
    return acc + (Number.isFinite(val) && val > 0 ? val : 10);
  }, 0);

  const temNota = avsRecuperacao.some((av) => notaFoiLancada(getNota(alunoId, String(av.id))));
  if (!temNota) return { nota: null, maximo };

  let soma = 0;
  for (const av of principalAvs) {
    const rp = avsRecuperacao.find(
      (item) =>
        String(item.parent_id) === String(av.id) &&
        ((item.tipo || '').toUpperCase().includes('RP') ||
          (item.tipo || '').toLowerCase().includes('recupera')),
    );
    const ch = avsRecuperacao.find(
      (item) =>
        String(item.parent_id) === String(av.id) &&
        ((item.tipo || '').toUpperCase().includes('2CH') ||
          (item.tipo || '').toUpperCase().includes('CH') ||
          (item.tipo || '').toLowerCase().includes('chamada')),
    );

    const valAv = parseNota(getNota(alunoId, String(av.id)));
    const valCh = ch ? parseNota(getNota(alunoId, String(ch.id))) : 0;
    const valRp = rp ? parseNota(getNota(alunoId, String(rp.id))) : 0;
    soma += Math.max(valAv, valCh, valRp);
  }

  return { nota: Math.min(soma, maximo), maximo };
}

export interface NotaBoletimCalculavel {
  disciplina: string;
  tipo: string;
  valor: number;
  valor_maximo: number;
  bimestre: string;
  avaliacao_id?: string | number;
  parent_id?: string | number | null;
  data?: string;
}

function isTipoRecuperacaoOu2Ch(tipo?: string): boolean {
  const t = (tipo || '').toLowerCase();
  return t.startsWith('rp') || t.includes('2ch') || t.includes('recupera') || t.includes('chamada');
}

function calcularGrupoNotasBoletim(
  itens: NotaBoletimCalculavel[],
  limiteFixo?: number,
): { nota: number | null; maximo: number } {
  if (!itens || itens.length === 0) {
    return { nota: null, maximo: limiteFixo ?? 10 };
  }

  const todosTemAvaliacaoId = itens.every(
    (item) => item.avaliacao_id !== undefined && item.avaliacao_id !== null && String(item.avaliacao_id) !== '',
  );

  let soma = 0;
  let maximoCalculado = 0;

  if (todosTemAvaliacaoId) {
    const grupos = new Map<string, NotaBoletimCalculavel[]>();
    for (const item of itens) {
      const rootId = parentIdVinculado(item.parent_id)
        ? String(item.parent_id)
        : String(item.avaliacao_id);
      const lista = grupos.get(rootId) || [];
      lista.push(item);
      grupos.set(rootId, lista);
    }

    grupos.forEach((grupo) => {
      const principal = grupo.find((g) => !parentIdVinculado(g.parent_id)) || grupo[0];
      const maxGrupo = Number(principal?.valor_maximo);
      maximoCalculado += Number.isFinite(maxGrupo) && maxGrupo > 0 ? maxGrupo : 10;
      const maiorNota = grupo.reduce((max, g) => Math.max(max, Number(g.valor) || 0), 0);
      soma += maiorNota;
    });
  } else {
    const principais = itens.filter((item) => !parentIdVinculado(item.parent_id) && !isTipoRecuperacaoOu2Ch(item.tipo));
    const baseMax = principais.length > 0 ? principais : itens;
    maximoCalculado = baseMax.reduce((acc, item) => {
      const valMax = Number(item.valor_maximo);
      return acc + (Number.isFinite(valMax) && valMax > 0 ? valMax : 10);
    }, 0);
    soma = itens.reduce((acc, item) => acc + (Number(item.valor) || 0), 0);
  }

  const maximoFinal = limiteFixo ?? (maximoCalculado > 0 ? maximoCalculado : 10);
  return {
    nota: Math.min(soma, maximoFinal),
    maximo: maximoFinal,
  };
}

/**
 * Calcula as notas dos 4 bimestres, da Recuperação Final e o Total Final (4 bimestres + Recuperação)
 * para exibição em Boletins e Portal do Aluno.
 */
export function calcularNotasDisciplinaBoletim(notasDisciplina: NotaBoletimCalculavel[]): {
  bimestresNotas: Record<string, number | null>;
  somaBimestres: number;
  bimestresComNota: number;
  recupFinal: number | null;
  recupMaximo: number;
  totalFinal: number | null;
} {
  const bimestres = ['1º', '2º', '3º', '4º'];
  const bimestresNotas: Record<string, number | null> = {};
  let somaBimestres = 0;
  let bimestresComNota = 0;

  for (const bim of bimestres) {
    const notasBim = notasDisciplina.filter((n) => (n.bimestre || '').startsWith(bim[0]));
    const numeroBim = parseInt(bim[0], 10);
    const limite = numeroBim <= 2 ? 20 : 30;
    const { nota } = calcularGrupoNotasBoletim(notasBim, limite);
    bimestresNotas[bim] = nota;
    if (nota !== null) {
      somaBimestres += nota;
      bimestresComNota += 1;
    }
  }

  const notasRecup = notasDisciplina.filter(
    (n) =>
      (n.bimestre || '').toUpperCase().includes('RECUPERA') ||
      (n.data ? getPeriodoInfoPorData(n.data)?.id === 'RECUPERAÇÃO' : false),
  );
  const { nota: recupFinal, maximo: recupMaximo } = calcularGrupoNotasBoletim(notasRecup);

  const totalFinal = bimestresComNota >= 4 ? somaBimestres + (recupFinal ?? 0) : null;

  return {
    bimestresNotas,
    somaBimestres,
    bimestresComNota,
    recupFinal,
    recupMaximo,
    totalFinal,
  };
}
