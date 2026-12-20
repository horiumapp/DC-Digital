import { supabase } from '../lib/supabase';
import { translateSupabaseError } from '../utils/supabaseErrors';

export type JornadaOferta = 'PARCIAL' | 'INTEGRAL' | 'MISTA';
export type OrganizacaoPedagogica = 'SERIADA' | 'MULTISSERIADA' | 'CICLOS' | 'ALTERNANCIA' | 'EJA';

export interface OfertaEscola {
  id: string;
  rede_id: string | null;
  escola_id: string;
  etapa_id: string;
  fase_id: string | null;
  modalidade_id: string;
  jornada: JornadaOferta;
  organizacao_pedagogica: OrganizacaoPedagogica;
  permite_multisseriada: boolean;
  alternancia: boolean;
  calendario_diferenciado: boolean;
  ativa: boolean;
  observacoes: string | null;
  created_at: string;
  updated_at: string;
}

export interface OfertaEscolaInput {
  id?: string;
  rede_id?: string | null;
  escola_id: string;
  etapa_id: string;
  fase_id?: string | null;
  modalidade_id: string;
  jornada?: JornadaOferta;
  organizacao_pedagogica?: OrganizacaoPedagogica;
  permite_multisseriada?: boolean;
  alternancia?: boolean;
  calendario_diferenciado?: boolean;
  ativa?: boolean;
  observacoes?: string | null;
}

const OFERTA_COLUMNS =
  'id, rede_id, escola_id, etapa_id, fase_id, modalidade_id, jornada, organizacao_pedagogica, permite_multisseriada, alternancia, calendario_diferenciado, ativa, observacoes, created_at, updated_at';

export async function listarOfertasEscola(params?: {
  escolaId?: string;
  redeId?: string;
  apenasAtivas?: boolean;
}): Promise<OfertaEscola[]> {
  let query = supabase
    .from('ofertas_escola')
    .select(OFERTA_COLUMNS)
    .order('created_at', { ascending: true });

  if (params?.escolaId) {
    query = query.eq('escola_id', params.escolaId);
  }
  if (params?.redeId) {
    query = query.eq('rede_id', params.redeId);
  }
  if (params?.apenasAtivas) {
    query = query.eq('ativa', true);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(translateSupabaseError(error));
  }
  return (data ?? []) as OfertaEscola[];
}

export async function salvarOfertaEscola(input: OfertaEscolaInput): Promise<OfertaEscola> {
  if (!input.escola_id || !input.etapa_id || !input.modalidade_id) {
    throw new Error('Escola, etapa e modalidade são obrigatórias para cadastrar uma oferta.');
  }

  const payload = {
    rede_id: input.rede_id ?? null,
    escola_id: input.escola_id,
    etapa_id: input.etapa_id,
    fase_id: input.fase_id || null,
    modalidade_id: input.modalidade_id,
    jornada: input.jornada ?? 'PARCIAL',
    organizacao_pedagogica: input.organizacao_pedagogica ?? 'SERIADA',
    permite_multisseriada: Boolean(input.permite_multisseriada),
    alternancia: Boolean(input.alternancia),
    calendario_diferenciado: Boolean(input.calendario_diferenciado),
    ativa: input.ativa ?? true,
    observacoes: input.observacoes?.trim() || null,
  };

  if (input.id) {
    const { data, error } = await supabase
      .from('ofertas_escola')
      .update(payload)
      .eq('id', input.id)
      .select(OFERTA_COLUMNS)
      .single();
    if (error) throw new Error(translateSupabaseError(error));
    return data as OfertaEscola;
  }

  const { data, error } = await supabase
    .from('ofertas_escola')
    .insert([payload])
    .select(OFERTA_COLUMNS)
    .single();

  if (error) throw new Error(translateSupabaseError(error));
  return data as OfertaEscola;
}

export async function alterarStatusOfertaEscola(id: string, ativa: boolean): Promise<OfertaEscola> {
  const { data, error } = await supabase
    .from('ofertas_escola')
    .update({ ativa })
    .eq('id', id)
    .select(OFERTA_COLUMNS)
    .single();

  if (error) throw new Error(translateSupabaseError(error));
  return data as OfertaEscola;
}

export async function excluirOfertaEscola(id: string): Promise<void> {
  const { error } = await supabase
    .from('ofertas_escola')
    .delete()
    .eq('id', id);

  if (error) throw new Error(translateSupabaseError(error));
}
