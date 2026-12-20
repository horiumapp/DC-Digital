import { supabase } from '../lib/supabase';
import { translateSupabaseError } from '../utils/supabaseErrors';

export type TipoAtendimentoEducacional =
  | 'AEE'
  | 'SRM'
  | 'ACOMPANHAMENTO_ESPECIALIZADO'
  | 'OUTRO';

export interface AtendimentoEducacional {
  id: string;
  rede_id: string | null;
  aluno_id: string;
  escola_id: string;
  escola_atendimento_id: string;
  tipo_atendimento: TipoAtendimentoEducacional;
  sala_recursos: string | null;
  profissional_responsavel_id: string | null;
  profissional_responsavel_nome: string | null;
  organizacao_atendimento: string | null;
  plano_atendimento: string | null;
  data_inicio: string;
  data_encerramento: string | null;
  ativo: boolean;
  observacoes: string | null;
  created_at: string;
  updated_at: string;
}

export interface AtendimentoEducacionalInput {
  id?: string;
  rede_id?: string | null;
  aluno_id: string;
  escola_id: string;
  escola_atendimento_id: string;
  tipo_atendimento?: TipoAtendimentoEducacional;
  sala_recursos?: string | null;
  profissional_responsavel_id?: string | null;
  profissional_responsavel_nome?: string | null;
  organizacao_atendimento?: string | null;
  plano_atendimento?: string | null;
  data_inicio?: string;
  data_encerramento?: string | null;
  ativo?: boolean;
  observacoes?: string | null;
}

const ATENDIMENTO_COLUMNS =
  'id, rede_id, aluno_id, escola_id, escola_atendimento_id, tipo_atendimento, sala_recursos, profissional_responsavel_id, profissional_responsavel_nome, organizacao_atendimento, plano_atendimento, data_inicio, data_encerramento, ativo, observacoes, created_at, updated_at';

export async function listarAtendimentosEducacionais(params?: {
  escolaId?: string;
  alunoId?: string;
  apenasAtivos?: boolean;
}): Promise<AtendimentoEducacional[]> {
  let query = supabase
    .from('atendimentos_educacionais')
    .select(ATENDIMENTO_COLUMNS)
    .order('data_inicio', { ascending: false });

  if (params?.escolaId) {
    query = query.eq('escola_id', params.escolaId);
  }
  if (params?.alunoId) {
    query = query.eq('aluno_id', params.alunoId);
  }
  if (params?.apenasAtivos) {
    query = query.eq('ativo', true);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(translateSupabaseError(error));
  }
  return (data ?? []) as AtendimentoEducacional[];
}

export async function salvarAtendimentoEducacional(
  input: AtendimentoEducacionalInput,
): Promise<AtendimentoEducacional> {
  if (!input.aluno_id || !input.escola_id || !input.escola_atendimento_id) {
    throw new Error('Aluno, escola de matrícula e escola de atendimento são obrigatórios.');
  }
  if (input.data_encerramento && input.data_inicio && input.data_encerramento < input.data_inicio) {
    throw new Error('A data de encerramento não pode ser anterior à data de início.');
  }

  const payload = {
    rede_id: input.rede_id ?? null,
    aluno_id: input.aluno_id,
    escola_id: input.escola_id,
    escola_atendimento_id: input.escola_atendimento_id,
    tipo_atendimento: input.tipo_atendimento ?? 'AEE',
    sala_recursos: input.sala_recursos?.trim() || null,
    profissional_responsavel_id: input.profissional_responsavel_id || null,
    profissional_responsavel_nome: input.profissional_responsavel_nome?.trim() || null,
    organizacao_atendimento: input.organizacao_atendimento?.trim() || null,
    plano_atendimento: input.plano_atendimento?.trim() || null,
    data_inicio: input.data_inicio || new Date().toISOString().slice(0, 10),
    data_encerramento: input.data_encerramento || null,
    ativo: input.ativo ?? true,
    observacoes: input.observacoes?.trim() || null,
  };

  if (input.id) {
    const { data, error } = await supabase
      .from('atendimentos_educacionais')
      .update(payload)
      .eq('id', input.id)
      .select(ATENDIMENTO_COLUMNS)
      .single();
    if (error) throw new Error(translateSupabaseError(error));
    return data as AtendimentoEducacional;
  }

  const { data, error } = await supabase
    .from('atendimentos_educacionais')
    .insert([payload])
    .select(ATENDIMENTO_COLUMNS)
    .single();

  if (error) throw new Error(translateSupabaseError(error));
  return data as AtendimentoEducacional;
}

export async function encerrarAtendimentoEducacional(
  id: string,
  dataEncerramento?: string,
): Promise<AtendimentoEducacional> {
  const { data, error } = await supabase
    .from('atendimentos_educacionais')
    .update({
      ativo: false,
      data_encerramento: dataEncerramento || new Date().toISOString().slice(0, 10),
    })
    .eq('id', id)
    .select(ATENDIMENTO_COLUMNS)
    .single();

  if (error) throw new Error(translateSupabaseError(error));
  return data as AtendimentoEducacional;
}
