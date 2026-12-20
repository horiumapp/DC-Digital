import { supabase } from '../lib/supabase';
import { translateSupabaseError } from '../utils/supabaseErrors';

export interface RedeEtapaConfig {
  id: string;
  rede_id: string;
  etapa_id: string;
  habilitada: boolean;
  ordem: number;
  observacoes: string | null;
  created_at: string;
  updated_at: string;
}

export interface RedeModalidadeConfig {
  id: string;
  rede_id: string;
  modalidade_id: string;
  habilitada: boolean;
  observacoes: string | null;
  created_at: string;
  updated_at: string;
}

export async function listarEtapasDaRede(redeId: string): Promise<RedeEtapaConfig[]> {
  if (!redeId) return [];
  const { data, error } = await supabase
    .from('rede_etapas_ensino')
    .select('id, rede_id, etapa_id, habilitada, ordem, observacoes, created_at, updated_at')
    .eq('rede_id', redeId)
    .order('ordem', { ascending: true });

  if (error) {
    throw new Error(translateSupabaseError(error));
  }
  return (data ?? []) as RedeEtapaConfig[];
}

export async function definirEtapaDaRede(params: {
  redeId: string;
  etapaId: string;
  habilitada: boolean;
  ordem?: number;
  observacoes?: string | null;
}): Promise<RedeEtapaConfig> {
  if (!params.redeId || !params.etapaId) {
    throw new Error('Rede e etapa são obrigatórias.');
  }

  const { data, error } = await supabase
    .from('rede_etapas_ensino')
    .upsert(
      [{
        rede_id: params.redeId,
        etapa_id: params.etapaId,
        habilitada: params.habilitada,
        ordem: params.ordem ?? 0,
        observacoes: params.observacoes?.trim() || null,
      }],
      { onConflict: 'rede_id,etapa_id' },
    )
    .select('id, rede_id, etapa_id, habilitada, ordem, observacoes, created_at, updated_at')
    .single();

  if (error) {
    throw new Error(translateSupabaseError(error));
  }
  return data as RedeEtapaConfig;
}

export async function listarModalidadesDaRede(redeId: string): Promise<RedeModalidadeConfig[]> {
  if (!redeId) return [];
  const { data, error } = await supabase
    .from('rede_modalidades_ensino')
    .select('id, rede_id, modalidade_id, habilitada, observacoes, created_at, updated_at')
    .eq('rede_id', redeId);

  if (error) {
    throw new Error(translateSupabaseError(error));
  }
  return (data ?? []) as RedeModalidadeConfig[];
}

export async function definirModalidadeDaRede(params: {
  redeId: string;
  modalidadeId: string;
  habilitada: boolean;
  observacoes?: string | null;
}): Promise<RedeModalidadeConfig> {
  if (!params.redeId || !params.modalidadeId) {
    throw new Error('Rede e modalidade são obrigatórias.');
  }

  const { data, error } = await supabase
    .from('rede_modalidades_ensino')
    .upsert(
      [{
        rede_id: params.redeId,
        modalidade_id: params.modalidadeId,
        habilitada: params.habilitada,
        observacoes: params.observacoes?.trim() || null,
      }],
      { onConflict: 'rede_id,modalidade_id' },
    )
    .select('id, rede_id, modalidade_id, habilitada, observacoes, created_at, updated_at')
    .single();

  if (error) {
    throw new Error(translateSupabaseError(error));
  }
  return data as RedeModalidadeConfig;
}
