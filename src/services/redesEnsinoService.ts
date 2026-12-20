import { supabase } from '../lib/supabase';
import { translateSupabaseError } from '../utils/supabaseErrors';

export interface RedeEnsino {
  id: string;
  nome: string;
  municipio: string;
  uf: string;
  codigo_ibge: string | null;
  cnpj: string | null;
  ativa: boolean;
  created_at: string;
  updated_at: string;
}

export interface RedeEnsinoInput {
  nome: string;
  municipio: string;
  uf: string;
  codigo_ibge?: string | null;
  cnpj?: string | null;
  ativa?: boolean;
}

const REDE_COLUMNS = 'id, nome, municipio, uf, codigo_ibge, cnpj, ativa, created_at, updated_at';

export function validarRedeEnsinoInput(input: RedeEnsinoInput): string | null {
  const nome = (input.nome || '').trim();
  const municipio = (input.municipio || '').trim();
  const uf = (input.uf || '').trim().toUpperCase();
  const ibge = (input.codigo_ibge || '').trim();

  if (nome.length < 2 || nome.length > 160) {
    return 'O nome da rede de ensino deve ter entre 2 e 160 caracteres.';
  }
  if (municipio.length < 2 || municipio.length > 120) {
    return 'O nome do município deve ter entre 2 e 120 caracteres.';
  }
  if (!/^[A-Z]{2}$/.test(uf)) {
    return 'A UF deve conter exatamente 2 letras maiúsculas (ex.: PA, MA, CE).';
  }
  if (ibge && !/^[0-9]{7}$/.test(ibge)) {
    return 'O código IBGE do município deve conter exatamente 7 dígitos numéricos.';
  }
  return null;
}

function normalizarRedePayload(input: RedeEnsinoInput) {
  const codigoIbgeLimpo = (input.codigo_ibge || '').replace(/\D/g, '');
  const cnpjLimpo = (input.cnpj || '').trim();
  return {
    nome: input.nome.trim(),
    municipio: input.municipio.trim(),
    uf: input.uf.trim().toUpperCase(),
    codigo_ibge: codigoIbgeLimpo.length > 0 ? codigoIbgeLimpo : null,
    cnpj: cnpjLimpo.length > 0 ? cnpjLimpo : null,
    ativa: input.ativa ?? true,
  };
}

export async function listarRedesEnsino(options?: { apenasAtivas?: boolean }): Promise<RedeEnsino[]> {
  let query = supabase
    .from('redes_ensino')
    .select(REDE_COLUMNS)
    .order('uf', { ascending: true })
    .order('municipio', { ascending: true })
    .order('nome', { ascending: true });

  if (options?.apenasAtivas) {
    query = query.eq('ativa', true);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(translateSupabaseError(error));
  }
  return (data ?? []) as RedeEnsino[];
}

export async function obterRedeEnsinoPorId(id: string): Promise<RedeEnsino | null> {
  const { data, error } = await supabase
    .from('redes_ensino')
    .select(REDE_COLUMNS)
    .eq('id', id)
    .maybeSingle();

  if (error) {
    throw new Error(translateSupabaseError(error));
  }
  return (data as RedeEnsino | null) ?? null;
}

export async function criarRedeEnsino(input: RedeEnsinoInput): Promise<RedeEnsino> {
  const erroValidacao = validarRedeEnsinoInput(input);
  if (erroValidacao) {
    throw new Error(erroValidacao);
  }

  const { data, error } = await supabase
    .from('redes_ensino')
    .insert([normalizarRedePayload(input)])
    .select(REDE_COLUMNS)
    .single();

  if (error) {
    throw new Error(translateSupabaseError(error));
  }
  return data as RedeEnsino;
}

export async function atualizarRedeEnsino(id: string, input: RedeEnsinoInput): Promise<RedeEnsino> {
  const erroValidacao = validarRedeEnsinoInput(input);
  if (erroValidacao) {
    throw new Error(erroValidacao);
  }

  const { data, error } = await supabase
    .from('redes_ensino')
    .update(normalizarRedePayload(input))
    .eq('id', id)
    .select(REDE_COLUMNS)
    .single();

  if (error) {
    throw new Error(translateSupabaseError(error));
  }
  return data as RedeEnsino;
}

export async function alterarStatusRedeEnsino(id: string, ativa: boolean): Promise<RedeEnsino> {
  const { data, error } = await supabase
    .from('redes_ensino')
    .update({ ativa })
    .eq('id', id)
    .select(REDE_COLUMNS)
    .single();

  if (error) {
    throw new Error(translateSupabaseError(error));
  }
  return data as RedeEnsino;
}

export async function excluirRedeEnsino(id: string): Promise<void> {
  const { error } = await supabase
    .from('redes_ensino')
    .delete()
    .eq('id', id);

  if (error) {
    throw new Error(translateSupabaseError(error));
  }
}
