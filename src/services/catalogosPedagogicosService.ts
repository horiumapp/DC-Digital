import { supabase } from '../lib/supabase';
import { translateSupabaseError } from '../utils/supabaseErrors';
import {
  ETAPAS_PADRAO_FALLBACK,
  FASES_PADRAO_FALLBACK,
  MODALIDADES_PADRAO_FALLBACK,
  SERIES_PADRAO_FALLBACK,
  type EtapaEnsino,
  type FaseEnsino,
  type ModalidadeEnsino,
  type SerieAno,
} from '../utils/regrasEnsino';

export interface CatalogosPedagogicosCompletos {
  etapas: EtapaEnsino[];
  fases: FaseEnsino[];
  series: SerieAno[];
  modalidades: ModalidadeEnsino[];
}

export function normalizarCodigoCatalogo(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export async function carregarCatalogosPedagogicos(options?: { incluirInativos?: boolean }): Promise<CatalogosPedagogicosCompletos> {
  const incluirInativos = Boolean(options?.incluirInativos);

  const etapasQuery = supabase
    .from('etapas_ensino')
    .select('id, nome, ordem, ativa, descricao, etapa_pai_id')
    .order('ordem');
  const fasesQuery = supabase
    .from('fases_ensino')
    .select('id, etapa_id, nome, codigo_legado, ordem, ativa')
    .order('ordem');
  const seriesQuery = supabase
    .from('series_anos')
    .select('id, etapa_id, fase_id, nome, sigla, ordem, ativa')
    .order('ordem');
  const modalidadesQuery = supabase
    .from('modalidades_ensino')
    .select('id, nome, ordem, ativa, descricao')
    .order('ordem');

  const [etapasRes, fasesRes, seriesRes, modalidadesRes] = await Promise.all([
    incluirInativos ? etapasQuery : etapasQuery.eq('ativa', true),
    incluirInativos ? fasesQuery : fasesQuery.eq('ativa', true),
    incluirInativos ? seriesQuery : seriesQuery.eq('ativa', true),
    incluirInativos ? modalidadesQuery : modalidadesQuery.eq('ativa', true),
  ]);

  return {
    etapas: !etapasRes.error && Array.isArray(etapasRes.data) && etapasRes.data.length > 0
      ? (etapasRes.data as EtapaEnsino[])
      : ETAPAS_PADRAO_FALLBACK,
    fases: !fasesRes.error && Array.isArray(fasesRes.data) && fasesRes.data.length > 0
      ? (fasesRes.data as FaseEnsino[])
      : FASES_PADRAO_FALLBACK,
    series: !seriesRes.error && Array.isArray(seriesRes.data) && seriesRes.data.length > 0
      ? (seriesRes.data as SerieAno[])
      : SERIES_PADRAO_FALLBACK,
    modalidades: !modalidadesRes.error && Array.isArray(modalidadesRes.data) && modalidadesRes.data.length > 0
      ? (modalidadesRes.data as ModalidadeEnsino[])
      : MODALIDADES_PADRAO_FALLBACK,
  };
}

export async function salvarEtapaGlobal(etapa: EtapaEnsino): Promise<EtapaEnsino> {
  const id = normalizarCodigoCatalogo(etapa.id || etapa.nome);
  if (!id) throw new Error('Informe um identificador ou nome válido para a etapa.');

  const { data, error } = await supabase
    .from('etapas_ensino')
    .upsert([{
      id,
      nome: etapa.nome.trim(),
      ordem: etapa.ordem ?? 0,
      ativa: etapa.ativa ?? true,
      descricao: etapa.descricao?.trim() || null,
      etapa_pai_id: etapa.etapa_pai_id || null,
    }], { onConflict: 'id' })
    .select('id, nome, ordem, ativa, descricao, etapa_pai_id')
    .single();

  if (error) throw new Error(translateSupabaseError(error));
  return data as EtapaEnsino;
}

export async function salvarFaseGlobal(fase: FaseEnsino): Promise<FaseEnsino> {
  const id = normalizarCodigoCatalogo(fase.id || fase.nome);
  if (!id) throw new Error('Informe um identificador ou nome válido para a fase.');

  const { data, error } = await supabase
    .from('fases_ensino')
    .upsert([{
      id,
      etapa_id: fase.etapa_id,
      nome: fase.nome.trim(),
      codigo_legado: fase.codigo_legado?.trim() || null,
      ordem: fase.ordem ?? 0,
      ativa: fase.ativa ?? true,
    }], { onConflict: 'id' })
    .select('id, etapa_id, nome, codigo_legado, ordem, ativa')
    .single();

  if (error) throw new Error(translateSupabaseError(error));
  return data as FaseEnsino;
}

export async function salvarSerieGlobal(serie: SerieAno): Promise<SerieAno> {
  const id = normalizarCodigoCatalogo(serie.id || serie.nome);
  if (!id) throw new Error('Informe um identificador ou nome válido para a série/ano.');

  const { data, error } = await supabase
    .from('series_anos')
    .upsert([{
      id,
      etapa_id: serie.etapa_id,
      fase_id: serie.fase_id,
      nome: serie.nome.trim(),
      sigla: serie.sigla?.trim() || null,
      ordem: serie.ordem ?? 0,
      ativa: serie.ativa ?? true,
    }], { onConflict: 'id' })
    .select('id, etapa_id, fase_id, nome, sigla, ordem, ativa')
    .single();

  if (error) throw new Error(translateSupabaseError(error));
  return data as SerieAno;
}

export async function salvarModalidadeGlobal(modalidade: ModalidadeEnsino): Promise<ModalidadeEnsino> {
  const id = normalizarCodigoCatalogo(modalidade.id || modalidade.nome);
  if (!id) throw new Error('Informe um identificador ou nome válido para a modalidade.');

  const { data, error } = await supabase
    .from('modalidades_ensino')
    .upsert([{
      id,
      nome: modalidade.nome.trim(),
      ordem: modalidade.ordem ?? 0,
      ativa: modalidade.ativa ?? true,
      descricao: modalidade.descricao?.trim() || null,
    }], { onConflict: 'id' })
    .select('id, nome, ordem, ativa, descricao')
    .single();

  if (error) throw new Error(translateSupabaseError(error));
  return data as ModalidadeEnsino;
}
