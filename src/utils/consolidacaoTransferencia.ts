import type { Avaliacao } from '../contexts/TurmaContext';
import { calcularNotaRecuperacaoFinal } from './recuperacaoPeriodo';
import { avaliacaoNoPeriodo } from './relatorioFiltro';

export interface AvaliacaoConsolidada {
  id: string | number;
  tipo: string;
  disciplina?: string;
  bimestre?: string;
  valor_maximo?: number;
  turma_id?: string;
  parent_id?: string | number | null;
  data?: string;
  escola_nome?: string;
  turma_nome?: string;
  origem_transferida?: boolean;
}

export interface NotaConsolidadaItem {
  valor: number;
  aluno_id: string;
  avaliacao_id: string | number;
  avaliacoes?: AvaliacaoConsolidada | null;
}

export interface FrequenciaConsolidadaItem {
  data: string;
  tempo?: string;
  disciplina: string;
  status: string;
  participacao?: string;
  aluno_id: string;
  turma_id?: string;
  escola_nome?: string;
  turma_nome?: string;
  origem_transferida?: boolean;
}

function normalizarTexto(valor?: string | null): string {
  return String(valor || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function isSecondCall(tipo?: string): boolean {
  if (!tipo) return false;
  const t = tipo.toUpperCase();
  return (t.includes('2CH') || t.includes('CH') || t.includes('CHAMADA')) && !t.includes('RP') && !t.includes('RECUPERA');
}

function isRecuperacao(tipo?: string): boolean {
  if (!tipo) return false;
  const t = tipo.toUpperCase();
  return t.includes('RP') || t.includes('RECUPERA');
}

function normalizarTipoAv(tipo?: string): string {
  return normalizarTexto(tipo).replace(/\s+/g, '');
}

/**
 * Calcula a soma do bimestre usando apenas as notas vindas da escola de origem
 * (transferência recebida) para o mesmo componente e bimestre.
 */
export function calcularSomaBimestreTransferido(
  alunoId: string,
  bimestre: string,
  componente: string,
  notasConsolidadas: NotaConsolidadaItem[]
): { soma: number; escolaOrigem?: string } | null {
  const compNorm = normalizarTexto(componente);
  const doAluno = notasConsolidadas.filter((n) => {
    const av = n.avaliacoes;
    if (!av || !av.origem_transferida) return false;
    if (String(n.aluno_id) !== String(alunoId)) return false;
    if (compNorm && compNorm !== 'TODAS' && compNorm !== 'GERAL' && normalizarTexto(av.disciplina) !== compNorm) {
      return false;
    }
    return avaliacaoNoPeriodo(String(av.bimestre || ''), bimestre);
  });

  if (doAluno.length === 0) return null;

  const avsMap = new Map<string, AvaliacaoConsolidada>();
  const notasPorAv = new Map<string, number>();

  for (const item of doAluno) {
    const av = item.avaliacoes;
    if (!av) continue;
    const key = String(av.id);
    avsMap.set(key, av);
    notasPorAv.set(key, Number(item.valor) || 0);
  }

  const avs = Array.from(avsMap.values());
  const principais = avs.filter(
    (a) => !a.parent_id && normalizarTexto(a.tipo).startsWith('AV') && !isRecuperacao(a.tipo) && !isSecondCall(a.tipo)
  );

  if (principais.length === 0) {
    // Caso a origem tenha só recuperação ou avaliação sem prefixo AV
    const somaSimples = doAluno.reduce((acc, item) => acc + (Number(item.valor) || 0), 0);
    return {
      soma: somaSimples,
      escolaOrigem: doAluno[0]?.avaliacoes?.escola_nome,
    };
  }

  let soma = 0;
  for (const av of principais) {
    const rp = avs.find((a) => String(a.parent_id) === String(av.id) && isRecuperacao(a.tipo));
    const ch = avs.find((a) => String(a.parent_id) === String(av.id) && isSecondCall(a.tipo));
    const valAv = notasPorAv.get(String(av.id)) ?? 0;
    const valCh = ch ? (notasPorAv.get(String(ch.id)) ?? 0) : 0;
    const valRp = rp ? (notasPorAv.get(String(rp.id)) ?? 0) : 0;
    soma += Math.max(valAv, valCh, valRp);
  }

  const isRec = normalizarTexto(bimestre).includes('RECUPERA');
  const bimNum = parseInt(bimestre[0], 10);
  const maxLimit = isRec ? soma : (bimNum === 1 || bimNum === 2 ? 20 : 30);

  return {
    soma: Math.min(soma, maxLimit),
    escolaOrigem: principais[0]?.escola_nome || doAluno[0]?.avaliacoes?.escola_nome,
  };
}

/**
 * Calcula a nota de Recuperação Final vinda da escola de origem
 * (transferência recebida) para o mesmo componente.
 */
export function calcularRecuperacaoFinalTransferida(
  alunoId: string,
  componente: string,
  notasConsolidadas: NotaConsolidadaItem[]
): { nota: number | null; maximo: number } {
  const compNorm = normalizarTexto(componente);
  const doAluno = notasConsolidadas.filter((n) => {
    const av = n.avaliacoes;
    if (!av || !av.origem_transferida) return false;
    if (String(n.aluno_id) !== String(alunoId)) return false;
    if (compNorm && compNorm !== 'TODAS' && compNorm !== 'GERAL' && normalizarTexto(av.disciplina) !== compNorm) {
      return false;
    }
    return true;
  });

  if (doAluno.length === 0) return { nota: null, maximo: 10 };

  const avsMap = new Map<string, Avaliacao>();
  const notasMap = new Map<string, number>();

  for (const item of doAluno) {
    const av = item.avaliacoes;
    if (!av) continue;
    const key = String(av.id);
    if (!avsMap.has(key)) {
      avsMap.set(key, {
        id: key,
        tipo: av.tipo,
        disciplina: av.disciplina || '',
        bimestre: av.bimestre || '',
        valorMaximo: Number(av.valor_maximo) || 10,
        parent_id: av.parent_id ? String(av.parent_id) : null,
        data: av.data || '',
      } as Avaliacao);
    }
    notasMap.set(key, Number(item.valor) || 0);
  }

  return calcularNotaRecuperacaoFinal(
    alunoId,
    Array.from(avsMap.values()),
    (_aid, avId) => (notasMap.has(String(avId)) ? notasMap.get(String(avId))! : null)
  );
}

/**
 * Busca a nota transferida da escola de origem correspondente à coluna de avaliação
 * da escola de destino (ex.: AV01 ↔ AV01, 2CH/RP vinculadas ao mesmo AV pai).
 */
export function buscarNotaTransferidaParaColuna(
  alunoId: string,
  avaliacaoDestino: { id: string; tipo: string; parent_id?: string | null },
  avaliacoesDestino: Array<{ id: string; tipo: string; parent_id?: string | null }>,
  periodo: string,
  componente: string,
  notasConsolidadas: NotaConsolidadaItem[]
): { valor: number; escolaOrigem?: string } | null {
  const compNorm = normalizarTexto(componente);
  const doAluno = notasConsolidadas.filter((n) => {
    const av = n.avaliacoes;
    if (!av || !av.origem_transferida) return false;
    if (String(n.aluno_id) !== String(alunoId)) return false;
    if (compNorm && compNorm !== 'TODAS' && compNorm !== 'GERAL' && normalizarTexto(av.disciplina) !== compNorm) {
      return false;
    }
    return avaliacaoNoPeriodo(String(av.bimestre || ''), periodo);
  });

  if (doAluno.length === 0) return null;

  const avsMap = new Map<string, AvaliacaoConsolidada>();
  for (const n of doAluno) {
    if (n.avaliacoes) avsMap.set(String(n.avaliacoes.id), n.avaliacoes);
  }

  const tipoDestNorm = normalizarTipoAv(avaliacaoDestino.tipo);
  const isChildDest = Boolean(avaliacaoDestino.parent_id);

  if (!isChildDest) {
    const match = doAluno.find(
      (n) => !n.avaliacoes?.parent_id && normalizarTipoAv(n.avaliacoes?.tipo) === tipoDestNorm
    );
    if (!match) return null;
    return { valor: Number(match.valor), escolaOrigem: match.avaliacoes?.escola_nome };
  }

  const paiDest = avaliacoesDestino.find((a) => String(a.id) === String(avaliacaoDestino.parent_id));
  const tipoPaiDestNorm = normalizarTipoAv(paiDest?.tipo);
  const wantRp = isRecuperacao(avaliacaoDestino.tipo);
  const wantCh = isSecondCall(avaliacaoDestino.tipo);

  const match = doAluno.find((n) => {
    const av = n.avaliacoes;
    if (!av || !av.parent_id) return false;
    const paiOrigem = avsMap.get(String(av.parent_id));
    if (normalizarTipoAv(paiOrigem?.tipo) !== tipoPaiDestNorm) return false;
    if (wantRp) return isRecuperacao(av.tipo);
    if (wantCh) return isSecondCall(av.tipo);
    return normalizarTipoAv(av.tipo) === tipoDestNorm;
  });

  if (!match) return null;
  return { valor: Number(match.valor), escolaOrigem: match.avaliacoes?.escola_nome };
}
