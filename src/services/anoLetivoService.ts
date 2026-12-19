import { db, type LocalAnoLetivo } from '../lib/db';
import { supabase } from '../lib/supabase';
import { readAllRows } from './pagination';

export interface PendenciaVirada {
  turma_id: string;
  turma_nome: string;
  escola_id: string;
  disciplina: string;
  bimestre: string;
  status: string;
}

export interface TurmaViradaDiagnostico {
  id: string;
  nome: string;
  turno: string;
  ano_letivo: string;
  escola_id: string;
  escola_nome: string;
  etapa_id?: string | null;
  modalidade_id?: string | null;
  total_alunos: number;
}

export interface AlunoViradaItem {
  id: string;
  nome: string;
  matricula?: string | null;
  turma_id: string;
  turma_nome: string;
  escola_id: string;
  decisao: 'PROMOVIDO' | 'RETIDO' | 'CONCLUINTE' | 'TRANSFERIDO';
  turma_destino_id?: string;
}

export interface ResultadoViradaAno {
  ok: boolean;
  bloqueado_por_pendencias: boolean;
  pendencias?: PendenciaVirada[];
  ano_origem?: string;
  ano_destino?: string;
  turmas_criadas?: number;
  turmas_ignoradas?: number;
  alunos_promovidos?: number;
  alunos_retidos?: number;
  alunos_concluintes?: number;
  alunos_transferidos?: number;
}

export function sugerirProximaTurma(nomeTurma: string): { nomeDestino: string; concluinte: boolean } {
  const match = nomeTurma.match(/^(\d+)\s*([º°ª]?)\s*(Ano|Série)(.*)$/i);
  if (!match) {
    return { nomeDestino: nomeTurma, concluinte: false };
  }
  const num = parseInt(match[1], 10);
  const suf = match[2] || 'º';
  const label = match[3];
  const resto = match[4] || '';
  if (num === 9 || (label.toLowerCase().includes('série') && num >= 3)) {
    return { nomeDestino: nomeTurma, concluinte: true };
  }
  return { nomeDestino: `${num + 1}${suf} ${label}${resto}`, concluinte: false };
}

export async function sincronizarAnosLetivos(): Promise<LocalAnoLetivo[]> {
  if (typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      const { data, error } = await supabase
        .from('anos_letivos')
        .select('ano, status, encerrado_em')
        .order('ano', { ascending: false });
      if (!error && Array.isArray(data) && data.length > 0) {
        const nowIso = new Date().toISOString();
        const rows = data as LocalAnoLetivo[];
        void db.anos_letivos.bulkPut(rows.map((r) => ({ ...r, updatedAt: nowIso }))).catch(() => {});
        return rows;
      }
    } catch {
      // Fallback para cache local
    }
  }

  try {
    return await db.anos_letivos.toArray();
  } catch {
    return [];
  }
}

export async function turmaEstaEmAnoEncerrado(turmaId?: string | null, anoLetivo?: string | null): Promise<boolean> {
  try {
    if (anoLetivo) {
      const anoRow = await db.anos_letivos.get(String(anoLetivo));
      if (anoRow?.status === 'ENCERRADO') return true;
    }
    if (turmaId) {
      const tid = String(turmaId).split('||')[0];
      const localTurma = await db.turmas.get(tid);
      if (localTurma?.ano_encerrado) return true;
      if (localTurma?.ano_letivo) {
        const anoRow = await db.anos_letivos.get(String(localTurma.ano_letivo));
        if (anoRow?.status === 'ENCERRADO') return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

export async function carregarDiagnosticoVirada(
  anoOrigem: string,
  escolaId?: string | null,
): Promise<{
  turmas: TurmaViradaDiagnostico[];
  alunos: AlunoViradaItem[];
  pendencias: PendenciaVirada[];
}> {
  let turmaQuery = supabase
    .from('turmas')
    .select('id, nome, turno, ano_letivo, escola_id, etapa_id, modalidade_id, escolas(nome)')
    .eq('ano_letivo', anoOrigem)
    .order('nome');
  if (escolaId) turmaQuery = turmaQuery.eq('escola_id', escolaId);

  const { data: turmasRaw, error: turmasErr } = await readAllRows<{
    id: string;
    nome: string;
    turno: string;
    ano_letivo: string;
    escola_id: string;
    etapa_id?: string | null;
    modalidade_id?: string | null;
    escolas?: { nome?: string } | Array<{ nome?: string }> | null;
  }>(turmaQuery);
  if (turmasErr) throw turmasErr;

  const turmaIds = turmasRaw.map((t) => t.id);
  if (turmaIds.length === 0) {
    return { turmas: [], alunos: [], pendencias: [] };
  }

  const [alunosRes, fechRes] = await Promise.all([
    readAllRows<{ id: string; nome: string; matricula?: string | null; turma_id: string; escola_id: string; status?: string | null }>(
      supabase
        .from('alunos')
        .select('id, nome, matricula, turma_id, escola_id, status')
        .in('turma_id', turmaIds)
        .order('nome'),
    ),
    readAllRows<{ turma_id: string; disciplina: string; bimestre: string; status: string }>(
      supabase
        .from('fechamentos_bimestres')
        .select('turma_id, disciplina, bimestre, status')
        .in('turma_id', turmaIds),
    ),
  ]);

  const countByTurma = new Map<string, number>();
  const turmaNomeMap = new Map<string, string>();
  turmasRaw.forEach((t) => turmaNomeMap.set(t.id, t.nome));

  const alunos: AlunoViradaItem[] = (alunosRes.data || [])
    .filter((a) => {
      const s = (a.status || 'Ativo').toLowerCase();
      return s === 'ativo' || s === 'cursando' || s === '';
    })
    .map((a) => {
      countByTurma.set(a.turma_id, (countByTurma.get(a.turma_id) || 0) + 1);
      const tNome = turmaNomeMap.get(a.turma_id) || 'Turma';
      const sug = sugerirProximaTurma(tNome);
      return {
        id: a.id,
        nome: a.nome,
        matricula: a.matricula,
        turma_id: a.turma_id,
        turma_nome: tNome,
        escola_id: a.escola_id,
        decisao: sug.concluinte ? 'CONCLUINTE' : 'PROMOVIDO',
      };
    });

  const turmas: TurmaViradaDiagnostico[] = turmasRaw.map((t) => {
    const esc = Array.isArray(t.escolas) ? t.escolas[0] : t.escolas;
    return {
      id: t.id,
      nome: t.nome,
      turno: t.turno,
      ano_letivo: t.ano_letivo,
      escola_id: t.escola_id,
      escola_nome: esc?.nome || 'Escola',
      etapa_id: t.etapa_id ?? null,
      modalidade_id: t.modalidade_id ?? null,
      total_alunos: countByTurma.get(t.id) || 0,
    };
  });

  const pendencias: PendenciaVirada[] = (fechRes.data || [])
    .filter((f) => String(f.status || '').toUpperCase() !== 'FECHADO')
    .map((f) => ({
      turma_id: f.turma_id,
      turma_nome: turmaNomeMap.get(f.turma_id) || 'Turma',
      escola_id: turmasRaw.find((t) => t.id === f.turma_id)?.escola_id || '',
      disciplina: f.disciplina,
      bimestre: f.bimestre,
      status: f.status,
    }));

  return { turmas, alunos, pendencias };
}

export async function executarViradaAnoLetivo(params: {
  anoOrigem: string;
  anoDestino: string;
  escolaId?: string | null;
  mapeamentoTurmas: Array<{
    turma_origem_id: string;
    nome_destino: string;
    turno_destino: string;
    pular: boolean;
  }>;
  decisoesAlunos: Array<{
    aluno_id: string;
    turma_origem_id: string;
    decisao: string;
  }>;
  ignorarPendencias?: boolean;
}): Promise<ResultadoViradaAno> {
  const { data, error } = await supabase.rpc('executar_virada_ano_letivo', {
    p_ano_origem: params.anoOrigem,
    p_ano_destino: params.anoDestino,
    p_escola_id: params.escolaId || null,
    p_mapeamento_turmas: params.mapeamentoTurmas,
    p_decisoes_alunos: params.decisoesAlunos,
    p_ignorar_pendencias: Boolean(params.ignorarPendencias),
  });
  if (error) throw error;
  await sincronizarAnosLetivos();
  return data as ResultadoViradaAno;
}
