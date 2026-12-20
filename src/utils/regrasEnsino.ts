import type { PeriodoLetivo } from '../config/appConfig';
import { classificarEtapaFrequencia, type EtapaFrequencia } from './regraFrequenciaLdb';

export type TipoPeriodoEnsino = 'BIMESTRAL' | 'TRIMESTRAL' | 'SEMESTRAL' | 'ANUAL';
export type TipoAvaliacaoEnsino = 'NOTA' | 'CONCEITO' | 'PARECER' | 'MISTA';

export interface EtapaEnsino {
  id: string;
  nome: string;
  ordem: number;
  ativa: boolean;
  descricao?: string | null;
  etapa_pai_id?: string | null;
}

export interface FaseEnsino {
  id: string;
  etapa_id: string;
  nome: string;
  codigo_legado?: string | null;
  ordem: number;
  ativa: boolean;
}

export interface SerieAno {
  id: string;
  etapa_id: string;
  fase_id: string;
  nome: string;
  sigla?: string | null;
  ordem: number;
  ativa: boolean;
}

export interface ModalidadeEnsino {
  id: string;
  nome: string;
  ativa: boolean;
  ordem?: number;
  descricao?: string | null;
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
  rede_id?: string | null;
  versao?: number;
  escala_maxima?: number | null;
  aprovacao_por_ciclo?: boolean;
  vigencia_inicio?: string | null;
  vigencia_fim?: string | null;
  ativa?: boolean;
  regra_origem_id?: string | null;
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
  { id: 'EDUCACAO_INFANTIL', nome: 'Educação Infantil', ordem: 0, ativa: true },
  { id: 'CRECHE', nome: 'Creche', ordem: 1, ativa: true, etapa_pai_id: 'EDUCACAO_INFANTIL' },
  { id: 'PRE_ESCOLA', nome: 'Pré-escola', ordem: 2, ativa: true, etapa_pai_id: 'EDUCACAO_INFANTIL' },
  { id: 'FUNDAMENTAL_I', nome: 'Fundamental Anos Iniciais (1° ao 5° ANO)', ordem: 3, ativa: true, etapa_pai_id: 'ENSINO_FUNDAMENTAL' },
  { id: 'FUNDAMENTAL_II', nome: 'Fundamental Anos Finais (6° ao 9° ANO)', ordem: 4, ativa: true, etapa_pai_id: 'ENSINO_FUNDAMENTAL' },
  { id: 'MEDIO', nome: 'Ensino Médio', ordem: 5, ativa: true },
  { id: 'ENSINO_FUNDAMENTAL', nome: 'Ensino Fundamental', ordem: 10, ativa: true },
  { id: 'EJA_ETAPA', nome: 'Educação de Jovens e Adultos (EJA)', ordem: 20, ativa: true },
];

export const FASES_PADRAO_FALLBACK: FaseEnsino[] = [
  { id: 'FASE_CRECHE', etapa_id: 'EDUCACAO_INFANTIL', nome: 'Creche', codigo_legado: 'CRECHE', ordem: 1, ativa: true },
  { id: 'FASE_PRE_ESCOLA', etapa_id: 'EDUCACAO_INFANTIL', nome: 'Pré-escola', codigo_legado: 'PRE_ESCOLA', ordem: 2, ativa: true },
  { id: 'FASE_FUND_INICIAIS', etapa_id: 'ENSINO_FUNDAMENTAL', nome: 'Anos Iniciais', codigo_legado: 'FUNDAMENTAL_I', ordem: 3, ativa: true },
  { id: 'FASE_FUND_FINAIS', etapa_id: 'ENSINO_FUNDAMENTAL', nome: 'Anos Finais', codigo_legado: 'FUNDAMENTAL_II', ordem: 4, ativa: true },
  { id: 'FASE_MEDIO', etapa_id: 'MEDIO', nome: 'Ensino Médio', codigo_legado: 'MEDIO', ordem: 5, ativa: true },
  { id: 'FASE_EJA_SEGMENTO_I', etapa_id: 'EJA_ETAPA', nome: '1º Segmento (Anos Iniciais)', ordem: 6, ativa: true },
  { id: 'FASE_EJA_SEGMENTO_II', etapa_id: 'EJA_ETAPA', nome: '2º Segmento (Anos Finais)', ordem: 7, ativa: true },
];

export const SERIES_PADRAO_FALLBACK: SerieAno[] = [
  { id: 'BERCARIO', etapa_id: 'EDUCACAO_INFANTIL', fase_id: 'FASE_CRECHE', nome: 'Berçário', sigla: 'BER', ordem: 1, ativa: true },
  { id: 'MATERNAL_I', etapa_id: 'EDUCACAO_INFANTIL', fase_id: 'FASE_CRECHE', nome: 'Maternal I', sigla: 'MAT I', ordem: 2, ativa: true },
  { id: 'MATERNAL_II', etapa_id: 'EDUCACAO_INFANTIL', fase_id: 'FASE_CRECHE', nome: 'Maternal II', sigla: 'MAT II', ordem: 3, ativa: true },
  { id: 'PRE_I', etapa_id: 'EDUCACAO_INFANTIL', fase_id: 'FASE_PRE_ESCOLA', nome: 'Pré I', sigla: 'PRÉ I', ordem: 4, ativa: true },
  { id: 'PRE_II', etapa_id: 'EDUCACAO_INFANTIL', fase_id: 'FASE_PRE_ESCOLA', nome: 'Pré II', sigla: 'PRÉ II', ordem: 5, ativa: true },
  { id: 'FUND_1', etapa_id: 'ENSINO_FUNDAMENTAL', fase_id: 'FASE_FUND_INICIAIS', nome: '1º ano', sigla: '1º ANO', ordem: 10, ativa: true },
  { id: 'FUND_2', etapa_id: 'ENSINO_FUNDAMENTAL', fase_id: 'FASE_FUND_INICIAIS', nome: '2º ano', sigla: '2º ANO', ordem: 11, ativa: true },
  { id: 'FUND_3', etapa_id: 'ENSINO_FUNDAMENTAL', fase_id: 'FASE_FUND_INICIAIS', nome: '3º ano', sigla: '3º ANO', ordem: 12, ativa: true },
  { id: 'FUND_4', etapa_id: 'ENSINO_FUNDAMENTAL', fase_id: 'FASE_FUND_INICIAIS', nome: '4º ano', sigla: '4º ANO', ordem: 13, ativa: true },
  { id: 'FUND_5', etapa_id: 'ENSINO_FUNDAMENTAL', fase_id: 'FASE_FUND_INICIAIS', nome: '5º ano', sigla: '5º ANO', ordem: 14, ativa: true },
  { id: 'FUND_6', etapa_id: 'ENSINO_FUNDAMENTAL', fase_id: 'FASE_FUND_FINAIS', nome: '6º ano', sigla: '6º ANO', ordem: 15, ativa: true },
  { id: 'FUND_7', etapa_id: 'ENSINO_FUNDAMENTAL', fase_id: 'FASE_FUND_FINAIS', nome: '7º ano', sigla: '7º ANO', ordem: 16, ativa: true },
  { id: 'FUND_8', etapa_id: 'ENSINO_FUNDAMENTAL', fase_id: 'FASE_FUND_FINAIS', nome: '8º ano', sigla: '8º ANO', ordem: 17, ativa: true },
  { id: 'FUND_9', etapa_id: 'ENSINO_FUNDAMENTAL', fase_id: 'FASE_FUND_FINAIS', nome: '9º ano', sigla: '9º ANO', ordem: 18, ativa: true },
  { id: 'MEDIO_1', etapa_id: 'MEDIO', fase_id: 'FASE_MEDIO', nome: '1ª série', sigla: '1ª SÉR', ordem: 20, ativa: true },
  { id: 'MEDIO_2', etapa_id: 'MEDIO', fase_id: 'FASE_MEDIO', nome: '2ª série', sigla: '2ª SÉR', ordem: 21, ativa: true },
  { id: 'MEDIO_3', etapa_id: 'MEDIO', fase_id: 'FASE_MEDIO', nome: '3ª série', sigla: '3ª SÉR', ordem: 22, ativa: true },
  { id: 'EJA_1_ETAPA', etapa_id: 'EJA_ETAPA', fase_id: 'FASE_EJA_SEGMENTO_I', nome: '1ª Etapa EJA', sigla: 'EJA I', ordem: 30, ativa: true },
  { id: 'EJA_2_ETAPA', etapa_id: 'EJA_ETAPA', fase_id: 'FASE_EJA_SEGMENTO_I', nome: '2ª Etapa EJA', sigla: 'EJA II', ordem: 31, ativa: true },
  { id: 'EJA_3_ETAPA', etapa_id: 'EJA_ETAPA', fase_id: 'FASE_EJA_SEGMENTO_II', nome: '3ª Etapa EJA', sigla: 'EJA III', ordem: 32, ativa: true },
  { id: 'EJA_4_ETAPA', etapa_id: 'EJA_ETAPA', fase_id: 'FASE_EJA_SEGMENTO_II', nome: '4ª Etapa EJA', sigla: 'EJA IV', ordem: 33, ativa: true },
];

export const MODALIDADES_PADRAO_FALLBACK: ModalidadeEnsino[] = [
  { id: 'REGULAR', nome: 'Ensino Regular', ordem: 1, ativa: true },
  { id: 'EJA', nome: 'Educação de Jovens e Adultos', ordem: 2, ativa: true },
  { id: 'EDUCACAO_CAMPO', nome: 'Educação do Campo', ordem: 3, ativa: true },
  { id: 'EDUCACAO_INDIGENA', nome: 'Educação Escolar Indígena', ordem: 4, ativa: true },
  { id: 'EDUCACAO_QUILOMBOLA', nome: 'Educação Escolar Quilombola', ordem: 5, ativa: true },
  { id: 'EDUCACAO_ESPECIAL', nome: 'Educação Especial', ordem: 6, ativa: true },
  { id: 'EDUCACAO_PROFISSIONAL', nome: 'Educação Profissional e Tecnológica', ordem: 7, ativa: true },
  { id: 'EAD', nome: 'Educação a Distância', ordem: 8, ativa: true },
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
    const ordenadas = [...lista]
      .filter((r) => r.ativa !== false)
      .sort((a, b) => (b.versao ?? 1) - (a.versao ?? 1));
    const exata = ordenadas.find((r) => r.etapa_id === turma.etapa_id && r.modalidade_id === mod);
    if (exata) return exata;

    const regularDaEtapa = ordenadas.find((r) => r.etapa_id === turma.etapa_id && r.modalidade_id === 'REGULAR');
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
 * Respeita proporcionalmente regra.media_aprovacao sobre o total de pontos (soma de limites_periodo)
 * ou sobre regra.escala_maxima quando configurada.
 */
export function obterMediaCorteAvaliacao(
  valorMaximo: number,
  regra?: RegraAvaliacao | null,
): number {
  if (
    regra &&
    (regra.tipo_avaliacao === 'PARECER' ||
      regra.tipo_avaliacao === 'CONCEITO' ||
      (!regra.permite_retencao && regra.media_aprovacao === 0))
  ) {
    return 0;
  }
  const maxVal = Number.isFinite(valorMaximo) && valorMaximo > 0 ? valorMaximo : 10;

  if (regra && Number.isFinite(regra.media_aprovacao) && regra.media_aprovacao > 0) {
    const somaLimites = Object.values(regra.limites_periodo || {}).reduce(
      (acc, v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? acc + v : acc),
      0,
    );
    const baseEscala =
      somaLimites > 0
        ? somaLimites
        : typeof regra.escala_maxima === 'number' && Number.isFinite(regra.escala_maxima) && regra.escala_maxima > 0
          ? regra.escala_maxima
          : 0;

    if (baseEscala > 0) {
      const proporcao = Math.min(1, Math.max(0, regra.media_aprovacao / baseEscala));
      return Number((maxVal * proporcao).toFixed(4));
    }
  }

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
    if (regra.tipo_periodo === 'TRIMESTRAL') {
      return idUpper.includes('TRIMESTRE');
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
  const tipo = String(regra.tipo_avaliacao || '').toUpperCase();
  return tipo !== 'PARECER' && tipo !== 'CONCEITO';
}
