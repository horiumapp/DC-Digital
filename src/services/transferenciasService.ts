import { supabase } from '../lib/supabase';

export type StatusTransferencia = 'AGUARDANDO_RECEBIMENTO' | 'RECEBIDA' | 'CANCELADA';

export interface TransferenciaResumo {
  id: string;
  protocolo: string;
  aluno_id: string;
  aluno_nome: string;
  aluno_matricula: string | null;
  aluno_data_nascimento?: string | null;
  escola_origem_id: string;
  escola_origem_nome: string;
  turma_origem_id: string | null;
  turma_origem_nome: string | null;
  escola_destino_id: string | null;
  escola_destino_nome: string | null;
  turma_destino_id: string | null;
  turma_destino_nome: string | null;
  data_transferencia: string;
  motivo: string | null;
  status: StatusTransferencia;
  recebido_em: string | null;
  created_at: string;
}

export interface LiberarTransferenciaResult {
  protocolo: string;
  data_transferencia: string;
}

export interface TransferenciaHistoricoBoletim {
  aluno_id: string;
  protocolo: string;
  data_transferencia: string;
  escola_origem_nome: string;
  escola_destino_nome: string | null;
  turma_origem_nome: string | null;
  turma_destino_nome: string | null;
}

export interface HistoricoConsolidadoTurma {
  notas: unknown[];
  frequencias: unknown[];
  transferencias: TransferenciaHistoricoBoletim[];
}

export async function liberarTransferenciaAluno(
  alunoId: string,
  motivo?: string
): Promise<LiberarTransferenciaResult> {
  const { data, error } = await supabase.rpc('liberar_transferencia_aluno', {
    p_aluno_id: alunoId,
    p_motivo: motivo?.trim() || null,
  });

  if (error) throw error;

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || !row.protocolo) {
    throw new Error('Não foi possível obter o protocolo de transferência.');
  }

  return {
    protocolo: String(row.protocolo),
    data_transferencia: String(row.data_transferencia),
  };
}

export function normalizarProtocolo(valor: string): string {
  return valor
    .trim()
    .replace(/\s+/g, '')
    .replace(/[‐‑‒–—]/g, '-')
    .toUpperCase();
}

export function normalizarMatricula(valor: string): string {
  return valor.trim().replace(/\s+/g, '');
}

export function extrairMensagemErroTransferencia(err: unknown): string | null {
  if (!err || typeof err !== 'object') return null;
  const { code, message } = err as { code?: string; message?: string };
  if (typeof message === 'string' && message.trim()) {
    // Repassa mensagens de regra de negócio em português vindas das RPCs de transferência
    if (code === 'P0001' || code === '42501') {
      return message.trim();
    }
  }
  return null;
}

export async function receberTransferenciaAluno(params: {
  protocolo: string;
  matricula: string;
  dataNascimento: string;
  turmaDestinoId: string;
}): Promise<string> {
  const { data, error } = await supabase.rpc('receber_transferencia_aluno', {
    p_protocolo: normalizarProtocolo(params.protocolo),
    p_matricula: normalizarMatricula(params.matricula),
    p_data_nascimento: params.dataNascimento.trim(),
    p_turma_destino_id: params.turmaDestinoId,
  });

  if (error) throw error;
  return String(data);
}

export async function cancelarTransferenciaAluno(transferenciaId: string): Promise<void> {
  const { error } = await supabase.rpc('cancelar_transferencia_aluno', {
    p_transferencia_id: transferenciaId,
  });

  if (error) throw error;
}

export async function listarTransferenciasAluno(params?: {
  escolaId?: string | null;
  status?: StatusTransferencia | null;
}): Promise<TransferenciaResumo[]> {
  const { data, error } = await supabase.rpc('listar_transferencias_aluno', {
    p_escola_id: params?.escolaId || null,
    p_status: params?.status || null,
  });

  if (error) throw error;
  return (data || []) as TransferenciaResumo[];
}

export async function obterHistoricoConsolidadoTurma(
  turmaId: string,
  alunoIds: string[]
): Promise<HistoricoConsolidadoTurma | null> {
  if (!turmaId || alunoIds.length === 0) {
    return { notas: [], frequencias: [], transferencias: [] };
  }

  const { data, error } = await supabase.rpc('obter_historico_consolidado_turma', {
    p_turma_id: turmaId,
    p_aluno_ids: alunoIds,
  });

  if (error) {
    // Fallback gracioso caso a migration ainda não tenha sido aplicada em algum ambiente
    const code = (error as { code?: string }).code;
    if (code === '42883' || code === 'PGRST202') {
      return null;
    }
    throw error;
  }

  const payload = (data || {}) as Partial<HistoricoConsolidadoTurma>;
  return {
    notas: Array.isArray(payload.notas) ? payload.notas : [],
    frequencias: Array.isArray(payload.frequencias) ? payload.frequencias : [],
    transferencias: Array.isArray(payload.transferencias) ? payload.transferencias : [],
  };
}
