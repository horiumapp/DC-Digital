import { supabase } from '../lib/supabase';
import { translateSupabaseError } from '../utils/supabaseErrors';

export interface TurmaSerieAno {
  id: string;
  turma_id: string;
  serie_ano_id: string;
  created_at: string;
}

export async function listarSeriesDaTurma(turmaId: string): Promise<string[]> {
  if (!turmaId) return [];
  const { data, error } = await supabase
    .from('turma_series_anos')
    .select('serie_ano_id')
    .eq('turma_id', turmaId);

  if (error) {
    throw new Error(translateSupabaseError(error));
  }
  return (data ?? []).map((row: { serie_ano_id: string }) => row.serie_ano_id);
}

export async function sincronizarSeriesDaTurma(turmaId: string, seriesIds: string[]): Promise<void> {
  if (!turmaId) return;
  const desejadas = Array.from(new Set(seriesIds.filter(Boolean)));
  const atuais = await listarSeriesDaTurma(turmaId);

  const paraRemover = atuais.filter((id) => !desejadas.includes(id));
  const paraAdicionar = desejadas.filter((id) => !atuais.includes(id));

  if (paraRemover.length > 0) {
    const { error } = await supabase
      .from('turma_series_anos')
      .delete()
      .eq('turma_id', turmaId)
      .in('serie_ano_id', paraRemover);
    if (error) {
      throw new Error(translateSupabaseError(error));
    }
  }

  if (paraAdicionar.length > 0) {
    const rows = paraAdicionar.map((serieId) => ({
      turma_id: turmaId,
      serie_ano_id: serieId,
    }));
    const { error } = await supabase
      .from('turma_series_anos')
      .insert(rows);
    if (error) {
      throw new Error(translateSupabaseError(error));
    }
  }
}
