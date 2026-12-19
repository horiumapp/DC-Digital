import type { PeriodoLetivo } from '../config/appConfig';
import { classificarEtapaFrequencia, type EtapaFrequencia } from './regraFrequenciaLdb';

export type TipoPeriodoEnsino = 'BIMESTRAL' | 'SEMESTRAL' | 'ANUAL';
export type TipoAvaliacaoEnsino = 'NOTA' | 'PARECER' | 'MISTA';

export interface EtapaEnsino {
  id: string;
  nome: string;
  ordem: number;
  ativa: boolean;
}

export interface ModalidadeEnsino {
  id: string;
  nome: string;
  ativa: boolean;
}

export interface RegraAvaliacao {
  id: string;
  etapa_id: string;
  modalidade_id: string;
  tipo_periodo: TipoPeriodoEnsino;
  tipo_avaliacao: TipoAvaliacaoEnsino;
  limites_periodo: Record<string, number>;
  media_aprovacao: number;
  frequencia_minima: number;
  permite_retencao: boolean;
  permite_recuperacao: boolean;
}

export interface TurmaRegraInput {
  id?: string;
  nome?: string | null;
  fase?: string | null;
  ensino?: string | null;
  etapa_id?: string | null;
  modalidade_id?: string | null;
  regra_avaliacao_id?: string | null;
  regime_multisseriado?: boolean | null;
}

export const ETAPAS_PADRAO_FALLBACK: EtapaEnsino[] = [
  { id: 'CRECHE', nome: 'Creche', ordem: 1, ativa: true },
  { id: 'PRE_ESCOLA', nome: 'Pré-escola', ordem: 2, ativa: true },
  { id: 'FUNDAMENTAL_I', nome: 'Fundamental Anos Iniciais (1° ao 5° ANO)', ordem: 3, ativa: true },
  { id: 'FUNDAMENTAL_II', nome: 'Fundamental Anos Finais (6° ao 9° ANO)', ordem: 4, ativa: true },
  { id: 'MEDIO', nome: 'Ensino Médio', ordem: 5, ativa: true },
];

export const MODALIDADES_PADRAO_FALLBACK: ModalidadeEnsino[] = [
  { id: 'REGULAR', nome: 'Ensino Regular', ativa: true },
  { id: 'EJA', nome: 'EJA (Educação de Jovens e Adultos)', ativa: true },
  { id: 'EDUCACAO_CAMPO', nome: 'Educação do Campo', ativa: true },
  { id: 'EDUCACAO_ESPECIAL', nome: 'Educação Especial / AEE', ativa: true },
];

export const REGRAS_PADRAO_FALLBACK: RegraAvaliacao[] = [
  {
    id: 'REGRA_CRECHE',
    etapa_id: 'CRECHE',
    modalidade_id: 'REGULAR',
    tipo_periodo: 'ANUAL',
    tipo_avaliacao: 'PARECER',
    limites_periodo: {},
    media_aprovacao: 0,
    frequencia_minima: 0,
    permite_retencao: false,
    permite_recuperacao: false,
  },
  {
    id: 'REGRA_PRE_ESCOLA',
    etapa_id: 'PRE_ESCOLA',
    modalidade_id: 'REGULAR',
    tipo_periodo: 'BIMESTRAL',
    tipo_avaliacao: 'PARECER',
    limites_periodo: {},
    media_aprovacao: 0,
    frequencia_minima: 60,
    permite_retencao: false,
    permite_recuperacao: false,
  },
  {
    id: 'REGRA_FUNDAMENTAL_I',
    etapa_id: 'FUNDAMENTAL_I',
    modalidade_id: 'REGULAR',
    tipo_periodo: 'BIMESTRAL',
    tipo_avaliacao: 'NOTA',
    limites_periodo: { '1': 20, '2': 20, '3': 30, '4': 30 },
    media_aprovacao: 50,
    frequencia_minima: 75,
    permite_retencao: true,
    permite_recuperacao: true,
  },
  {
    id: 'REGRA_FUNDAMENTAL_II',
    etapa_id: 'FUNDAMENTAL_II',
    modalidade_id: 'REGULAR',
    tipo_periodo: 'BIMESTRAL',
    tipo_avaliacao: 'NOTA',
    limites_periodo: { '1': 20, '2': 20, '3': 30, '4': 30 },
    media_aprovacao: 50,
    frequencia_minima: 75,
    permite_retencao: true,
    permite_recuperacao: true,
  },
  {
    id: 'REGRA_EJA',
    etapa_id: 'FUNDAMENTAL_I',
    modalidade_id: 'EJA',
    tipo_periodo: 'SEMESTRAL',
    tipo_avaliacao: 'NOTA',
    limites_periodo: { '1': 20, '2': 20 },
    media_aprovacao: 20,
    frequencia_minima: 75,
    permite_retencao: true,
    permite_recuperacao: true,
  },
  {
    id: 'REGRA_EJA_FUND_II',
    etapa_id: 'FUNDAMENTAL_II',
    modalidade_id: 'EJA',
    tipo_periodo: 'SEMESTRAL',
    tipo_avaliacao: 'NOTA',
    limites_periodo: { '1': 20, '2': 20 },
    media_aprovacao: 20,
    frequencia_minima: 75,
    permite_retencao: true,
    permite_recuperacao: true,
  },
  {
    id: 'REGRA_EDUCACAO_CAMPO',
    etapa_id: 'FUNDAMENTAL_I',
    modalidade_id: 'EDUCACAO_CAMPO',
    tipo_periodo: 'BIMESTRAL',
    tipo_avaliacao: 'NOTA',
    limites_periodo: { '1': 20, '2': 20, '3': 30, '4': 30 },
    media_aprovacao: 50,
    frequencia_minima: 75,
    permite_retencao: true,
    permite_recuperacao: true,
  },
  {
    id: 'REGRA_EDUCACAO_CAMPO_II',
    etapa_id: 'FUNDAMENTAL_II',
    modalidade_id: 'EDUCACAO_CAMPO',
    tipo_periodo: 'BIMESTRAL',
    tipo_avaliacao: 'NOTA',
    limites_periodo: { '1': 20, '2': 20, '3': 30, '4': 30 },
    media_aprovacao: 50,
    frequencia_minima: 75,
    permite_retencao: true,
    permite_recuperacao: true,
  },
];

function normalizarTexto(valor?: string | null): string {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ºª°]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Fallback para turmas legadas sem etapa_id / modalidade_id explícitos.
 */
export function resolverRegraPorNomeLegado(
  nomeTurma?: string | null,
  ensino?: string | null,
  regrasDisponiveis: RegraAvaliacao[] = REGRAS_PADRAO_FALLBACK,
): RegraAvaliacao {
  const texto = normalizarTexto(`${nomeTurma || ''} ${ensino || ''}`);
  const lista = regrasDisponiveis.length > 0 ? regrasDisponiveis : REGRAS_PADRAO_FALLBACK;
  const buscar = (id: string) => lista.find((r) => r.id === id) || REGRAS_PADRAO_FALLBACK.find((r) => r.id === id)!;

  if (/\b(creche|bercario|maternal)\b/.test(texto)) {
    return buscar('REGRA_CRECHE');
  }
  if (/\bpre[\s-]?escola\b/.test(texto) || /\bpre[\s-]?i{1,3}\b/.test(texto) || /\bjardim\b/.test(texto) || /\binfantil\b/.test(texto)) {
    return buscar('REGRA_PRE_ESCOLA');
  }
  if (/\beja\b/.test(texto)) {
    return buscar('REGRA_EJA');
  }
  if (/\b(campo|rural|ribeirinh)/.test(texto)) {
    return buscar('REGRA_EDUCACAO_CAMPO');
  }

  const matchAno = texto.match(/(\d+)\s*o?\s*ano/);
  if (matchAno && Number(matchAno[1]) >= 6) {
    return buscar('REGRA_FUNDAMENTAL_II');
  }
  if (texto.includes('anos finais') || texto.includes('6 ao 9')) {
    return buscar('REGRA_FUNDAMENTAL_II');
  }

  return buscar('REGRA_FUNDAMENTAL_I');
}

/**
 * Resolve a regra de avaliação da turma usando IDs explícitos quando disponíveis,
 * com fallback automático para inferência legada por nome/ensino.
 */
export function obterRegraDaTurma(
  turma?: TurmaRegraInput | null,
  regrasDisponiveis: RegraAvaliacao[] = REGRAS_PADRAO_FALLBACK,
): RegraAvaliacao {
  const lista = regrasDisponiveis.length > 0 ? regrasDisponiveis : REGRAS_PADRAO_FALLBACK;

  if (turma?.regra_avaliacao_id) {
    const porId = lista.find((r) => r.id === turma.regra_avaliacao_id);
    if (porId) return porId;
  }

  if (turma?.etapa_id) {
    const mod = (turma.modalidade_id || 'REGULAR').trim() || 'REGULAR';
    const exata = lista.find((r) => r.etapa_id === turma.etapa_id && r.modalidade_id === mod);
    if (exata) return exata;

    const regularDaEtapa = lista.find((r) => r.etapa_id === turma.etapa_id && r.modalidade_id === 'REGULAR');
    if (regularDaEtapa) return regularDaEtapa;
  }

  return resolverRegraPorNomeLegado(turma?.nome || turma?.fase, turma?.ensino, lista);
}

/**
 * Retorna o teto de pontos do período (ex.: 20 no 1º/2º e 30 no 3º/4º do Fundamental;
 * 20 por semestre na EJA; 0 para etapas por parecer descritivo).
 */
export function obterLimitePontosPeriodo(
  periodoOuNumero: string | number,
  regra?: RegraAvaliacao | null,
): number {
  const texto = String(periodoOuNumero ?? '').trim();
  const match = texto.match(/\d+/);
  const numero = match ? parseInt(match[0], 10) : NaN;

  if (regra) {
    if (regra.tipo_avaliacao === 'PARECER' && Object.keys(regra.limites_periodo || {}).length === 0) {
      return 0;
    }
    if (!Number.isNaN(numero)) {
      const limiteExplicit = regra.limites_periodo?.[String(numero)];
      if (typeof limiteExplicit === 'number' && Number.isFinite(limiteExplicit)) {
        return limiteExplicit;
      }
    }
    if (regra.tipo_periodo === 'SEMESTRAL') {
      return 20;
    }
  }

  if (numero === 3 || numero === 4) return 30;
  return 20;
}

/**
 * Retorna a nota mínima de corte em uma avaliação individual (0 quando não há retenção/nota).
 */
export function obterMediaCorteAvaliacao(
  valorMaximo: number,
  regra?: RegraAvaliacao | null,
): number {
  if (regra && (regra.tipo_avaliacao === 'PARECER' || (!regra.permite_retencao && regra.media_aprovacao === 0))) {
    return 0;
  }
  const maxVal = Number.isFinite(valorMaximo) && valorMaximo > 0 ? valorMaximo : 10;
  return maxVal / 2;
}

/**
 * Mapeia a turma (preferindo etapa_id explícito) para a etapa de frequência da LDB.
 */
export function obterEtapaFrequenciaLdb(
  turma?: TurmaRegraInput | null,
  regra?: RegraAvaliacao | null,
): EtapaFrequencia {
  const etapaId = regra?.etapa_id || turma?.etapa_id;
  if (etapaId === 'CRECHE') return 'creche';
  if (etapaId === 'PRE_ESCOLA') return 'pre_escola';
  if (etapaId === 'FUNDAMENTAL_I' || etapaId === 'FUNDAMENTAL_II' || etapaId === 'MEDIO') {
    return 'fundamental_medio';
  }
  return classificarEtapaFrequencia(turma?.ensino, turma?.nome, turma?.fase);
}

/**
 * Filtra os períodos letivos aplicáveis de acordo com o tipo_periodo da regra.
 */
export function filtrarPeriodosPorRegra(
  periodos: PeriodoLetivo[],
  regra?: RegraAvaliacao | null,
): PeriodoLetivo[] {
  if (!regra) return periodos;

  return periodos.filter((p) => {
    const idUpper = p.id.toUpperCase();
    if (idUpper.includes('RECUPERA')) {
      return regra.permite_recuperacao;
    }
    if (regra.tipo_periodo === 'SEMESTRAL') {
      return idUpper.includes('SEMESTRE');
    }
    if (regra.tipo_periodo === 'ANUAL') {
      return idUpper === 'ÚNICO' || idUpper.includes('ANUAL');
    }
    return idUpper.includes('BIMESTRE');
  });
}

export function obterNomeEnsinoParaEtapa(
  etapaId?: string | null,
  etapas: EtapaEnsino[] = ETAPAS_PADRAO_FALLBACK,
): string | null {
  if (!etapaId) return null;
  const encontrada = etapas.find((e) => e.id === etapaId) || ETAPAS_PADRAO_FALLBACK.find((e) => e.id === etapaId);
  return encontrada?.nome || null;
}

/**
 * Indica se a regra exige lançamento de nota numérica (false para Creche/Pré-escola por parecer).
 */
export function exigeNotaNumerica(regra?: RegraAvaliacao | null): boolean {
  if (!regra) return true;
  return String(regra.tipo_avaliacao || '').toUpperCase() !== 'PARECER';
}
