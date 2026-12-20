import { supabase } from '../lib/supabase';

export type StatusSolicitacaoReabertura =
  | 'PENDENTE'
  | 'APROVADA'
  | 'RECUSADA'
  | 'EXPIRADA'
  | 'CANCELADA';

export interface SolicitacaoReabertura {
  id: string;
  turma_id: string;
  disciplina: string;
  periodo: string;
  solicitante_id: string;
  motivo: string;
  status: StatusSolicitacaoReabertura;
  aprovado_por: string | null;
  decisao_observacao: string | null;
  reaberto_ate: string | null;
  decidido_em: string | null;
  created_at: string;
  turma_nome?: string;
  escola_id?: string | null;
}

export function isReaberturaAtiva(reabertoAte?: string | null, agoraMs = Date.now()): boolean {
  if (!reabertoAte) return false;
  const ts = Date.parse(reabertoAte);
  return Number.isFinite(ts) && ts > agoraMs;
}

export function formatarPrazoReabertura(reabertoAte?: string | null): string {
  if (!reabertoAte) return '';
  const d = new Date(reabertoAte);
  if (Number.isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} às ${hh}:${min}`;
}

export async function expirarReaberturasVencidas(): Promise<number> {
  try {
    const { data, error } = await supabase.rpc('expirar_reaberturas_vencidas');
    if (error) return 0;
    return Number(data || 0);
  } catch {
    return 0;
  }
}

export async function listarSolicitacoesReabertura(filtros?: {
  turmaId?: string;
  disciplina?: string;
  status?: StatusSolicitacaoReabertura;
}): Promise<SolicitacaoReabertura[]> {
  await expirarReaberturasVencidas();

  let query = supabase
    .from('solicitacoes_reabertura')
    .select('id, turma_id, disciplina, periodo, solicitante_id, motivo, status, aprovado_por, decisao_observacao, reaberto_ate, decidido_em, created_at, turmas(nome, escola_id)')
    .order('created_at', { ascending: false });

  if (filtros?.turmaId) {
    query = query.eq('turma_id', filtros.turmaId);
  }
  if (filtros?.disciplina && !['TODAS', 'GERAL'].includes(filtros.disciplina.toUpperCase())) {
    query = query.eq('disciplina', filtros.disciplina);
  }
  if (filtros?.status) {
    query = query.eq('status', filtros.status);
  }

  const { data, error } = await query;
  if (error) throw error;

  return (data || []).map((row: Record<string, unknown>) => {
    const turmaInfo = (Array.isArray(row.turmas) ? row.turmas[0] : row.turmas) as
      | { nome?: string; escola_id?: string | null }
      | null
      | undefined;
    return {
      id: String(row.id),
      turma_id: String(row.turma_id),
      disciplina: String(row.disciplina),
      periodo: String(row.periodo),
      solicitante_id: String(row.solicitante_id),
      motivo: String(row.motivo),
      status: row.status as StatusSolicitacaoReabertura,
      aprovado_por: row.aprovado_por ? String(row.aprovado_por) : null,
      decisao_observacao: row.decisao_observacao ? String(row.decisao_observacao) : null,
      reaberto_ate: row.reaberto_ate ? String(row.reaberto_ate) : null,
      decidido_em: row.decidido_em ? String(row.decidido_em) : null,
      created_at: String(row.created_at),
      turma_nome: turmaInfo?.nome,
      escola_id: turmaInfo?.escola_id ?? null,
    };
  });
}

export async function solicitarReaberturaPeriodo(params: {
  turmaId: string;
  disciplina: string;
  periodo: string;
  solicitanteId: string;
  motivo: string;
}): Promise<SolicitacaoReabertura> {
  const motivoLimpo = params.motivo.trim();
  if (motivoLimpo.length < 10 || motivoLimpo.length > 500) {
    throw new Error('A justificativa deve ter entre 10 e 500 caracteres.');
  }

  const { data, error } = await supabase
    .from('solicitacoes_reabertura')
    .insert({
      turma_id: params.turmaId,
      disciplina: params.disciplina,
      periodo: params.periodo,
      solicitante_id: params.solicitanteId,
      motivo: motivoLimpo,
      status: 'PENDENTE',
    })
    .select('id, turma_id, disciplina, periodo, solicitante_id, motivo, status, aprovado_por, decisao_observacao, reaberto_ate, decidido_em, created_at')
    .single();

  if (error) {
    if ((error as { code?: string }).code === '23505') {
      throw new Error('Já existe uma solicitação pendente para esta turma, disciplina e período.');
    }
    throw error;
  }

  return data as SolicitacaoReabertura;
}

export async function decidirSolicitacaoReabertura(params: {
  solicitacaoId: string;
  aprovar: boolean;
  horasValidade?: number;
  observacao?: string;
}): Promise<{
  id: string;
  status: StatusSolicitacaoReabertura;
  reaberto_ate: string | null;
  decidido_em: string;
}> {
  if (!params.aprovar && !params.observacao?.trim()) {
    throw new Error('Informe uma observação obrigatória ao recusar a solicitação.');
  }

  const { data, error } = await supabase.rpc('decidir_solicitacao_reabertura', {
    p_solicitacao_id: params.solicitacaoId,
    p_aprovar: params.aprovar,
    p_horas_validade: params.horasValidade ?? 48,
    p_observacao: params.observacao?.trim() || null,
  });

  if (error) throw error;
  return data as {
    id: string;
    status: StatusSolicitacaoReabertura;
    reaberto_ate: string | null;
    decidido_em: string;
  };
}
