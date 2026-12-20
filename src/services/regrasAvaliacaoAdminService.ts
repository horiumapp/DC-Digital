import { supabase } from '../lib/supabase';
import { translateSupabaseError } from '../utils/supabaseErrors';
import type { RegraAvaliacao, TipoAvaliacaoEnsino, TipoPeriodoEnsino } from '../utils/regrasEnsino';

export interface RegraAvaliacaoInput {
  id: string;
  rede_id?: string | null;
  etapa_id: string;
  modalidade_id: string;
  tipo_periodo: TipoPeriodoEnsino;
  tipo_avaliacao: TipoAvaliacaoEnsino;
  limites_periodo: Record<string, number>;
  media_aprovacao: number;
  escala_maxima?: number | null;
  frequencia_minima: number;
  permite_retencao: boolean;
  permite_recuperacao: boolean;
  aprovacao_por_ciclo?: boolean;
  versao: number;
  vigencia_inicio?: string | null;
  vigencia_fim?: string | null;
  ativa?: boolean;
  regra_origem_id?: string | null;
}

const REGRA_COLUMNS =
  'id, rede_id, etapa_id, modalidade_id, tipo_periodo, tipo_avaliacao, limites_periodo, media_aprovacao, escala_maxima, frequencia_minima, permite_retencao, permite_recuperacao, aprovacao_por_ciclo, versao, vigencia_inicio, vigencia_fim, ativa, regra_origem_id';

export async function listarRegrasAvaliacao(options?: {
  redeId?: string | null;
  apenasAtivas?: boolean;
}): Promise<RegraAvaliacao[]> {
  let query = supabase
    .from('regras_avaliacao')
    .select(REGRA_COLUMNS)
    .order('etapa_id', { ascending: true })
    .order('versao', { ascending: false });

  if (options?.redeId) {
    query = query.or(`rede_id.is.null,rede_id.eq.${options.redeId}`);
  }
  if (options?.apenasAtivas) {
    query = query.eq('ativa', true);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(translateSupabaseError(error));
  }
  return (data ?? []) as RegraAvaliacao[];
}

export async function criarNovaVersaoRegra(input: RegraAvaliacaoInput): Promise<RegraAvaliacao> {
  if (!input.id || !input.etapa_id || !input.modalidade_id) {
    throw new Error('Identificador, etapa e modalidade são obrigatórios.');
  }

  const { data, error } = await supabase
    .from('regras_avaliacao')
    .insert([{
      id: input.id.trim().toUpperCase().replace(/[^A-Z0-9_]+/g, '_'),
      rede_id: input.rede_id ?? null,
      etapa_id: input.etapa_id,
      modalidade_id: input.modalidade_id,
      tipo_periodo: input.tipo_periodo,
      tipo_avaliacao: input.tipo_avaliacao,
      limites_periodo: input.limites_periodo,
      media_aprovacao: input.media_aprovacao,
      escala_maxima: input.escala_maxima ?? null,
      frequencia_minima: input.frequencia_minima,
      permite_retencao: input.permite_retencao,
      permite_recuperacao: input.permite_recuperacao,
      aprovacao_por_ciclo: Boolean(input.aprovacao_por_ciclo),
      versao: input.versao,
      vigencia_inicio: input.vigencia_inicio || null,
      vigencia_fim: input.vigencia_fim || null,
      ativa: input.ativa ?? true,
      regra_origem_id: input.regra_origem_id || null,
    }])
    .select(REGRA_COLUMNS)
    .single();

  if (error) {
    throw new Error(translateSupabaseError(error));
  }
  return data as RegraAvaliacao;
}
