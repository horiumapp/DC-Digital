import { db, type LocalAnoLetivo } from '../lib/db';
import { supabase } from '../lib/supabase';
import { readAllRows } from './pagination';

export interface PendenciaVirada {
  turma_id: string;
  turma_nome: string;
  escola_id: string;
  escola_nome: string;
  diretor_nome?: string | null;
  professor_nome?: string | null;
  disciplina: string;
  bimestre: string;
  status: string;
  tipo: 'APARATA_ABERTA' | 'SEM_NOTAS' | 'NOTAS_INCOMPLETAS';
  detalhe: string;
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

export const PERFIS_EDICAO_ANO_ENCERRADO = [
  'GESTOR_SEMEC',
  'GESTOR',
  'SECRETARIO',
  'PROFESSOR',
] as const;

export type PerfilEdicaoAnoEncerrado = (typeof PERFIS_EDICAO_ANO_ENCERRADO)[number];

export function usuarioPodeEditarAnoEncerrado(
  role?: string | null,
  perfisLiberados?: string[] | null,
): boolean {
  const normalizado = String(role || '').trim().toUpperCase();
  if (!normalizado) return false;
  if (normalizado === 'ADMIN') return true;
  if (!Array.isArray(perfisLiberados) || perfisLiberados.length === 0) return false;
  return perfisLiberados.some((p) => String(p).trim().toUpperCase() === normalizado);
}

export async function sincronizarAnosLetivos(): Promise<LocalAnoLetivo[]> {
  if (typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      const { data, error } = await supabase
        .from('anos_letivos')
        .select('ano, status, encerrado_em, perfis_edicao_liberada')
        .order('ano', { ascending: false });
      if (!error && Array.isArray(data) && data.length > 0) {
        const nowIso = new Date().toISOString();
        const rows = (data as LocalAnoLetivo[]).map((r) => ({
          ...r,
          perfis_edicao_liberada: Array.isArray(r.perfis_edicao_liberada) ? r.perfis_edicao_liberada : [],
        }));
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

export async function turmaEstaEmAnoEncerrado(
  turmaId?: string | null,
  anoLetivo?: string | null,
  userRole?: string | null,
): Promise<boolean> {
  try {
    if (anoLetivo) {
      const anoRow = await db.anos_letivos.get(String(anoLetivo));
      if (anoRow?.status === 'ENCERRADO') {
        if (userRole && usuarioPodeEditarAnoEncerrado(userRole, anoRow.perfis_edicao_liberada)) {
          return false;
        }
        return true;
      }
    }
    if (turmaId) {
      const tid = String(turmaId).split('||')[0];
      const localTurma = await db.turmas.get(tid);
      if (localTurma?.ano_letivo) {
        const anoRow = await db.anos_letivos.get(String(localTurma.ano_letivo));
        if (anoRow?.status === 'ENCERRADO') {
          if (userRole && usuarioPodeEditarAnoEncerrado(userRole, anoRow.perfis_edicao_liberada)) {
            return false;
          }
          return true;
        }
      }
      if (localTurma?.ano_encerrado) {
        if (userRole && usuarioPodeEditarAnoEncerrado(userRole, [])) {
          return false;
        }
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

export async function atualizarPermissaoEdicaoAnoEncerrado(
  ano: string,
  perfis: string[],
): Promise<LocalAnoLetivo> {
  const { data, error } = await supabase.rpc('atualizar_permissao_edicao_ano_encerrado', {
    p_ano: ano,
    p_perfis: perfis,
  });
  if (error) throw error;
  const row = data as LocalAnoLetivo;
  const normalizado: LocalAnoLetivo = {
    ano: row.ano,
    status: row.status,
    encerrado_em: row.encerrado_em ?? null,
    perfis_edicao_liberada: Array.isArray(row.perfis_edicao_liberada) ? row.perfis_edicao_liberada : [],
    updatedAt: new Date().toISOString(),
  };
  await db.anos_letivos.put(normalizado).catch(() => {});
  return normalizado;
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
    .select('id, nome, turno, ano_letivo, escola_id, etapa_id, modalidade_id, escolas(nome, diretor)')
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
    escolas?: { nome?: string; diretor?: string | null } | Array<{ nome?: string; diretor?: string | null }> | null;
  }>(turmaQuery);
  if (turmasErr) throw turmasErr;

  const turmaIds = turmasRaw.map((t) => t.id);
  if (turmaIds.length === 0) {
    return { turmas: [], alunos: [], pendencias: [] };
  }

  const [alunosRes, horariosRes, fechRes, avRes] = await Promise.all([
    readAllRows<{ id: string; nome: string; matricula?: string | null; turma_id: string; escola_id: string; status?: string | null }>(
      supabase
        .from('alunos')
        .select('id, nome, matricula, turma_id, escola_id, status')
        .in('turma_id', turmaIds)
        .order('nome'),
    ),
    readAllRows<{
      turma_id: string;
      componente?: string | null;
      professores?: { nome?: string | null } | Array<{ nome?: string | null }> | null;
    }>(
      supabase
        .from('professor_horarios')
        .select('turma_id, componente, professores(nome)')
        .in('turma_id', turmaIds),
    ),
    readAllRows<{ turma_id: string; disciplina: string; bimestre: string; status: string }>(
      supabase
        .from('fechamentos_bimestres')
        .select('turma_id, disciplina, bimestre, status')
        .in('turma_id', turmaIds),
    ),
    readAllRows<{ id: string; turma_id: string; disciplina: string; bimestre: string }>(
      supabase
        .from('avaliacoes')
        .select('id, turma_id, disciplina, bimestre')
        .in('turma_id', turmaIds),
    ),
  ]);

  const avIds = (avRes.data || []).map((a) => a.id);
  const notasRows: Array<{ avaliacao_id: string; aluno_id: string; valor: number | null }> = [];
  if (avIds.length > 0) {
    const chunkSize = 200;
    for (let i = 0; i < avIds.length; i += chunkSize) {
      const batch = avIds.slice(i, i + chunkSize);
      const { data: nBatch } = await readAllRows<{ avaliacao_id: string; aluno_id: string; valor: number | null }>(
        supabase
          .from('notas')
          .select('avaliacao_id, aluno_id, valor')
          .in('avaliacao_id', batch),
      );
      if (nBatch) notasRows.push(...nBatch);
    }
  }

  const countByTurma = new Map<string, number>();
  const alunosAtivosPorTurma = new Map<string, Set<string>>();
  const turmaNomeMap = new Map<string, string>();
  const turmaEscolaMap = new Map<string, { escola_id: string; escola_nome: string; diretor_nome: string | null }>();
  turmasRaw.forEach((t) => {
    turmaNomeMap.set(t.id, t.nome);
    const esc = Array.isArray(t.escolas) ? t.escolas[0] : t.escolas;
    turmaEscolaMap.set(t.id, {
      escola_id: t.escola_id,
      escola_nome: esc?.nome || 'Escola',
      diretor_nome: esc?.diretor ?? null,
    });
  });

  const alunos: AlunoViradaItem[] = (alunosRes.data || [])
    .filter((a) => {
      const s = (a.status || 'Ativo').toLowerCase();
      return s === 'ativo' || s === 'cursando' || s === '';
    })
    .map((a) => {
      countByTurma.set(a.turma_id, (countByTurma.get(a.turma_id) || 0) + 1);
      if (!alunosAtivosPorTurma.has(a.turma_id)) {
        alunosAtivosPorTurma.set(a.turma_id, new Set());
      }
      alunosAtivosPorTurma.get(a.turma_id)!.add(a.id);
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
    const escInfo = turmaEscolaMap.get(t.id);
    return {
      id: t.id,
      nome: t.nome,
      turno: t.turno,
      ano_letivo: t.ano_letivo,
      escola_id: t.escola_id,
      escola_nome: escInfo?.escola_nome || 'Escola',
      etapa_id: t.etapa_id ?? null,
      modalidade_id: t.modalidade_id ?? null,
      total_alunos: countByTurma.get(t.id) || 0,
    };
  });

  // Mapear disciplinas e professores responsáveis por turma
  const disciplinasPorTurma = new Map<string, Map<string, Set<string>>>();
  const addDisc = (tid: string, rawDisc?: string | null, prof?: string | null) => {
    const disc = (rawDisc || '').trim();
    if (!disc || disc.toUpperCase() === 'GERAL') return;
    if (!disciplinasPorTurma.has(tid)) disciplinasPorTurma.set(tid, new Map());
    const mapDisc = disciplinasPorTurma.get(tid)!;
    const key = disc.toUpperCase();
    if (!mapDisc.has(key)) mapDisc.set(key, new Set());
    if (prof) mapDisc.get(key)!.add(prof.trim());
  };

  (horariosRes.data || []).forEach((h) => {
    const pObj = Array.isArray(h.professores) ? h.professores[0] : h.professores;
    addDisc(h.turma_id, h.componente, pObj?.nome || null);
  });
  (avRes.data || []).forEach((a) => addDisc(a.turma_id, a.disciplina, null));

  // Indexar avaliações e notas por (turma_id, DISC_UPPER, bimDigit)
  const extrairBimDigit = (bim?: string | null): string => {
    const m = String(bim || '').match(/^[1-4]/);
    return m ? m[0] : '';
  };

  const notasPorAv = new Map<string, Set<string>>();
  notasRows.forEach((n) => {
    if (n.valor === null || n.valor === undefined) return;
    if (!notasPorAv.has(n.avaliacao_id)) notasPorAv.set(n.avaliacao_id, new Set());
    notasPorAv.get(n.avaliacao_id)!.add(n.aluno_id);
  });

  const alunosComNotaPorChave = new Map<string, Set<string>>();
  const avsPorChave = new Map<string, number>();
  (avRes.data || []).forEach((av) => {
    const dKey = (av.disciplina || '').trim().toUpperCase();
    const bDigit = extrairBimDigit(av.bimestre);
    if (!dKey || !bDigit) return;
    const chave = `${av.turma_id}||${dKey}||${bDigit}`;
    avsPorChave.set(chave, (avsPorChave.get(chave) || 0) + 1);
    const setAlunosAv = notasPorAv.get(av.id);
    if (setAlunosAv) {
      if (!alunosComNotaPorChave.has(chave)) alunosComNotaPorChave.set(chave, new Set());
      const dest = alunosComNotaPorChave.get(chave)!;
      setAlunosAv.forEach((aid) => dest.add(aid));
    }
  });

  const fechamentosMap = new Map<string, string>();
  const pendencias: PendenciaVirada[] = [];

  (fechRes.data || []).forEach((f) => {
    const dKey = (f.disciplina || '').trim().toUpperCase();
    const bDigit = extrairBimDigit(f.bimestre);
    const st = String(f.status || '').toUpperCase();
    if (bDigit) {
      fechamentosMap.set(`${f.turma_id}||${dKey}||${bDigit}`, st);
    } else if (st !== 'FECHADO') {
      const esc = turmaEscolaMap.get(f.turma_id);
      const profs = Array.from(disciplinasPorTurma.get(f.turma_id)?.get(dKey) || []);
      pendencias.push({
        turma_id: f.turma_id,
        turma_nome: turmaNomeMap.get(f.turma_id) || 'Turma',
        escola_id: esc?.escola_id || '',
        escola_nome: esc?.escola_nome || 'Escola',
        diretor_nome: esc?.diretor_nome ?? null,
        professor_nome: profs.length > 0 ? profs.join(', ') : null,
        disciplina: f.disciplina,
        bimestre: f.bimestre,
        status: f.status,
        tipo: 'APARATA_ABERTA',
        detalhe: `Aparata em status ${f.status}`,
      });
    }
  });

  const BIMESTRES_OFICIAIS = [
    { digit: '1', label: '1º Bimestre' },
    { digit: '2', label: '2º Bimestre' },
    { digit: '3', label: '3º Bimestre' },
    { digit: '4', label: '4º Bimestre' },
  ];

  turmasRaw.forEach((t) => {
    const ativosSet = alunosAtivosPorTurma.get(t.id);
    const totalAtivos = ativosSet ? ativosSet.size : 0;
    if (totalAtivos === 0) return;

    const esc = turmaEscolaMap.get(t.id);
    const discMap = disciplinasPorTurma.get(t.id);
    if (!discMap || discMap.size === 0) return;

    discMap.forEach((profsSet, dKey) => {
      const professorNome = profsSet.size > 0 ? Array.from(profsSet).join(', ') : null;
      BIMESTRES_OFICIAIS.forEach(({ digit, label }) => {
        const chave = `${t.id}||${dKey}||${digit}`;

        // 1) Checar lançamento de notas
        const qtdAvs = avsPorChave.get(chave) || 0;
        const alunosComNota = alunosComNotaPorChave.get(chave);
        let comNotaAtivos = 0;
        if (alunosComNota && ativosSet) {
          ativosSet.forEach((aid) => {
            if (alunosComNota.has(aid)) comNotaAtivos += 1;
          });
        }

        if (qtdAvs === 0 || comNotaAtivos === 0) {
          pendencias.push({
            turma_id: t.id,
            turma_nome: t.nome,
            escola_id: t.escola_id,
            escola_nome: esc?.escola_nome || 'Escola',
            diretor_nome: esc?.diretor_nome ?? null,
            professor_nome: professorNome,
            disciplina: dKey,
            bimestre: label,
            status: 'PENDENTE',
            tipo: 'SEM_NOTAS',
            detalhe: 'Sem notas lançadas no bimestre',
          });
        } else if (comNotaAtivos < totalAtivos) {
          pendencias.push({
            turma_id: t.id,
            turma_nome: t.nome,
            escola_id: t.escola_id,
            escola_nome: esc?.escola_nome || 'Escola',
            diretor_nome: esc?.diretor_nome ?? null,
            professor_nome: professorNome,
            disciplina: dKey,
            bimestre: label,
            status: 'PENDENTE',
            tipo: 'NOTAS_INCOMPLETAS',
            detalhe: `Notas incompletas (${comNotaAtivos}/${totalAtivos} alunos)`,
          });
        }

        // 2) Checar fechamento de aparata
        const fechStatus = fechamentosMap.get(chave);
        if (fechStatus !== 'FECHADO') {
          pendencias.push({
            turma_id: t.id,
            turma_nome: t.nome,
            escola_id: t.escola_id,
            escola_nome: esc?.escola_nome || 'Escola',
            diretor_nome: esc?.diretor_nome ?? null,
            professor_nome: professorNome,
            disciplina: dKey,
            bimestre: label,
            status: fechStatus || 'NAO_FECHADA',
            tipo: 'APARATA_ABERTA',
            detalhe: fechStatus ? `Aparata em status ${fechStatus}` : 'Aparata não fechada',
          });
        }
      });
    });
  });

  pendencias.sort((a, b) =>
    a.escola_nome.localeCompare(b.escola_nome, 'pt-BR') ||
    a.turma_nome.localeCompare(b.turma_nome, 'pt-BR') ||
    a.disciplina.localeCompare(b.disciplina, 'pt-BR') ||
    a.bimestre.localeCompare(b.bimestre, 'pt-BR'),
  );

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
