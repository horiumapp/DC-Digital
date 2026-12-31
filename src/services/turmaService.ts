import { readAllRows, readRowsInBatches } from './pagination';
import { supabase } from '../lib/supabase';
import { getAnoLetivoSelecionadoAtual } from '../contexts/AnoLetivoContext';
import { getBimestrePorData } from '../utils/dateUtils';
import { Aluno, Avaliacao, Conteudo, Horario, Lancamento } from '../contexts/TurmaContext';
import { isAlunoAtivo } from '../constants/authConstants';
import { isNomeValido, obterEquipeEscolar } from '../utils/escolaUtils';

/** Registro de frequência retornado pelo banco */
export interface FrequenciaRecord {
  serverRevision?: number;
  sync_revision?: number;
  aluno_id: string;
  status: string;
  participacao?: string;
  data?: string;
  disciplina?: string;
  tempo?: string;
}

/** Registro de nota retornado pelo banco */
export interface NotaRecord {
  serverRevision?: number;
  sync_revision?: number;
  avaliacao_id: string;
  aluno_id: string;
  valor: number;
}

/** Estrutura de turma e componente para relatórios */
export interface TurmaRelatorioInfo {
  id: string;
  nome: string;
  turno: string;
  componente: string;
  ensino: string;
  fase: string;
  numero: string;
  escolaId: string;
  escolaNome: string;
  /** URL/caminho do logo cadastrado em escolas.logo_url (quando existir). */
  escolaLogoUrl?: string | null;
  /** Nome do professor responsável pelo componente na turma (resolvido para relatórios). */
  professorNome?: string | null;
  /** Nome do diretor(a) da escola (resolvido para assinaturas de relatórios). */
  diretorNome?: string | null;
  /** Nome do secretário(a) da escola (resolvido para assinaturas de relatórios). */
  secretarioNome?: string | null;
}

function extrairEscolaJoin(escolas: unknown): {
  nome: string;
  logo_url: string | null;
  diretor: string | null;
  secretario: string | null;
} {
  const row = Array.isArray(escolas) ? escolas[0] : escolas;
  const obj =
    row && typeof row === 'object'
      ? (row as {
          nome?: string | null;
          logo_url?: string | null;
          diretor?: string | null;
          secretario?: string | null;
        })
      : null;
  return {
    nome: (obj?.nome || '').trim() || 'ESCOLA NÃO IDENTIFICADA',
    logo_url: obj?.logo_url ?? null,
    diretor: obj?.diretor ?? null,
    secretario: obj?.secretario ?? null,
  };
}

async function resolverEquipePorEscola(
  turmasRaw: Array<{ escola_id?: string; escolas?: unknown }>,
): Promise<Map<string, { diretorNome: string; secretarioNome: string }>> {
  const escolaFallbacks = new Map<string, { diretor?: string | null; secretario?: string | null }>();
  turmasRaw.forEach(t => {
    if (!t.escola_id || escolaFallbacks.has(t.escola_id)) return;
    const esc = extrairEscolaJoin(t.escolas);
    escolaFallbacks.set(t.escola_id, { diretor: esc.diretor, secretario: esc.secretario });
  });

  const equipePorEscola = new Map<string, { diretorNome: string; secretarioNome: string }>();
  await Promise.all(
    Array.from(escolaFallbacks.entries()).map(async ([escolaId, fb]) => {
      try {
        const equipe = await obterEquipeEscolar(supabase, escolaId, fb.diretor, fb.secretario);
        equipePorEscola.set(escolaId, equipe);
      } catch {
        equipePorEscola.set(escolaId, {
          diretorNome: isNomeValido(fb.diretor) ? fb.diretor!.trim() : '',
          secretarioNome: isNomeValido(fb.secretario) ? fb.secretario!.trim() : '',
        });
      }
    }),
  );
  return equipePorEscola;
}

function extrairProfessorNomeJoin(professores: unknown): string | null {
  const row = Array.isArray(professores) ? professores[0] : professores;
  const obj = row && typeof row === 'object' ? (row as { nome?: string | null }) : null;
  const nome = (obj?.nome || '').trim();
  return nome || null;
}

function normalizarComponenteChave(v?: string | null): string {
  return (v || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

import { getTid, normalizarDataISO } from '../utils/turmaUtils';

const TURMAS_RELATORIO_TTL_MS = 5 * 60_000;
const turmasRelatorioCache = new Map<string, { ts: number; data: TurmaRelatorioInfo[] }>();
const turmasRelatorioInflight = new Map<string, Promise<TurmaRelatorioInfo[]>>();

export function invalidarCacheTurmasRelatorio(): void {
  turmasRelatorioCache.clear();
}

export const TurmaService = {
  fetchHorario: async (turmaId: string | number, disciplina: string): Promise<Horario[]> => {
    const tid = getTid(turmaId);
    // Buscar todos os horários desta turma
    const { data, error } = await readAllRows<{
      dia_semana: number;
      tempo_ordem: number;
      componente?: string | null;
      tipo_grade?: string | null;
    }>(supabase
      .from('professor_horarios')
      .select('dia_semana, tempo_ordem, componente, tipo_grade', { count: 'exact' })
      .eq('turma_id', tid).order('id'));
    if (error) throw error;
    // Filtrar no cliente: incluir quando componente bate com a disciplina OU está vazio/null
    const filtered = (data || []).filter(d => {
      const comp = (d.componente || '').trim();
      return comp === '' || comp.toLowerCase() === disciplina.toLowerCase();
    });
    return filtered.map(d => ({
      dia_semana: d.dia_semana,
      tempo_ordem: d.tempo_ordem,
      tipo_grade: d.tipo_grade === 'RECUPERACAO' ? 'RECUPERACAO' : 'REGULAR',
    }));
  },

  fetchLancamentos: async (turmaId: string | number, disciplina: string): Promise<Lancamento[]> => {
    const tid = getTid(turmaId);
    const discTrimmed = (disciplina || '').trim();
    const isGeral = !discTrimmed || discTrimmed.toUpperCase() === 'TODAS' || discTrimmed.toUpperCase() === 'GERAL';

    // 1. Tentar obter pares únicos (data, tempo) via RPC no PostgreSQL para evitar download massivo
    let freqDatas: Array<{ data: string; tempo: string }> = [];
    try {
      const { data: rpcData, error: rpcError } = await readAllRows<{data:string;tempo:string}>(supabase.rpc('get_lancamentos_datas_frequencias', {
        p_turma_id: tid,
        p_disciplina: isGeral ? null : discTrimmed
      }).order('data').order('tempo'));
      if (!rpcError && rpcData) {
        freqDatas = rpcData;
      } else {
        throw rpcError || new Error('RPC fallback');
      }
    } catch {
      // Fallback resiliente com query direta indexada
      let freqQuery = supabase.from('frequencias')
        .select('data, tempo')
        .eq('turma_id', tid);
      if (!isGeral) freqQuery = freqQuery.eq('disciplina', discTrimmed);
      const { data: fbData } = await readAllRows(freqQuery.order('id'));
      if (fbData) {
        const uniqueFreqs = new Set(fbData.map(f => `${f.data}|${f.tempo}`));
        uniqueFreqs.forEach(val => {
          const [d, t] = val.split('|');
          freqDatas.push({ data: d, tempo: t });
        });
      }
    }

    // 2. Buscar conteúdos já lançados
    let contQuery = supabase.from('conteudos')
      .select('data, tempo', { count: 'exact' })
      .eq('turma_id', tid);
    if (!isGeral) contQuery = contQuery.eq('disciplina', discTrimmed);
    const { data: contData } = await readAllRows(contQuery.order('id'));

    const novosLancamentos: Lancamento[] = [];
    freqDatas.forEach(f => {
      novosLancamentos.push({ turmaId: tid, data: f.data, tempo: f.tempo, tipo: 'frequencia' });
    });
    (contData || []).forEach(c => {
      novosLancamentos.push({ turmaId: tid, data: c.data, tempo: c.tempo, tipo: 'conteudo' });
    });

    return novosLancamentos;
  },

  fetchAlunos: async (turmaId: string | number): Promise<Aluno[]> => {
    const { data, error } = await readAllRows(supabase
      .from('alunos')
      .select('id, nome, matricula, status, telefone, endereco, nome_responsavel, escola_id', { count: 'exact' })
      .eq('turma_id', turmaId.toString())
      .order('nome').order('id'));
      
    if (error) throw error;
    
    // FIX #19: Usar constante centralizada para filtro de status
    const alunosAtivos = (data || []).filter(a => isAlunoAtivo(a.status));
    
    return alunosAtivos.map(a => {
      const matriculaDisplay = (a.matricula && String(a.matricula).trim()) || '—';
      return {
        id: a.id.toString(),
        nome: a.nome,
        matricula: matriculaDisplay,
        freq: 'P',
        part: 'Presencial',
        notas: {},
        telefone: a.telefone || undefined,
        endereco: a.endereco || undefined,
        nome_responsavel: a.nome_responsavel || undefined,
        escola_id: a.escola_id || undefined,
      };
    });
  },

  fetchAvaliacoes: async (turmaId: string | number, disciplina: string): Promise<{ avaliacoes: Avaliacao[], notasData: NotaRecord[] }> => {
    const tid = getTid(turmaId);

    let avQuery = supabase
      .from('avaliacoes')
      .select('id, turma_id, tipo, data, instrumento, objetos, bimestre, valor_maximo, parent_id, disciplina, sync_revision', { count: 'exact' })
      .eq('turma_id', tid)
      .order('data', { ascending: true });
    if (disciplina && disciplina.trim() !== '' && disciplina.trim().toUpperCase() !== 'GERAL' && disciplina.trim().toUpperCase() !== 'TODAS') {
      avQuery = avQuery.eq('disciplina', disciplina.trim());
    }

    const { data: avData, error: avError } = await readAllRows(avQuery.order('id'));
    
    if (avError) throw avError;

    if (!avData || avData.length === 0) return { avaliacoes: [], notasData: [] };

    const avaliacoesFormatadas: Avaliacao[] = avData.map(av => ({
      id: av.id.toString(),
      serverRevision: av.sync_revision,
      disciplina: av.disciplina,
      turmaId: av.turma_id,
      tipo: av.tipo,
      data: av.data,
      instrumento: av.instrumento,
      objetos: av.objetos || [],
      bimestre: av.bimestre || getBimestrePorData(av.data),
      valorMaximo: av.valor_maximo,
      parent_id: av.parent_id
    }));

    const avaliacaoIds = avaliacoesFormatadas.map(av => av.id);
    const { data: notasData, error: notasError } = await readRowsInBatches(avaliacaoIds, batch => supabase
      .from('notas')
      .select('avaliacao_id, aluno_id, valor, sync_revision', { count: 'exact' })
      .in('avaliacao_id', batch).order('id'));

    if (notasError) throw notasError;

    return { avaliacoes: avaliacoesFormatadas, notasData: (notasData || []) as NotaRecord[] };
  },

  salvarAvaliacao: async (av: Avaliacao, turmaId: string | number, disciplina: string): Promise<string> => {
    throw new Error('Gravação acadêmica direta desativada. Use o serviço offline para manter a revisão de sincronização.');
    const tid = getTid(turmaId);
    const payload = {
      turma_id: tid,
      tipo: av.tipo,
      data: av.data,
      instrumento: av.instrumento,
      objetos: av.objetos,
      bimestre: av.bimestre || getBimestrePorData(av.data),
      valor_maximo: av.valorMaximo || 10,
      disciplina: disciplina,
      parent_id: av.parent_id
    };

    let createdId = av.id;
    let error;
    if (!av.id || av.id.startsWith('temp_')) {
      const { data, error: insError } = await supabase.from('avaliacoes').insert([payload]).select().single();
      error = insError;
      if (data) createdId = data.id.toString();
    } else {
      const { error: updError } = await supabase.from('avaliacoes').update(payload).eq('id', av.id).select().single();
      error = updError;
    }

    if (error) throw error;
    return createdId;
  },

  removerAvaliacao: async (id: string): Promise<void> => {
    const { error } = await supabase.from('avaliacoes').delete().eq('id', id);
    if (error) throw error;
  },

  salvarNotas: async (avaliacaoId: string, notas: { alunoId: string, valor: string }[]): Promise<void> => {
    throw new Error('Gravação acadêmica direta desativada. Use o serviço offline para manter a revisão de sincronização.');
    const upserts = notas.map(n => ({
      avaliacao_id: avaliacaoId,
      aluno_id: n.alunoId,
      valor: parseFloat(n.valor.replace(',', '.'))
    }));
    const { error } = await supabase.from('notas').upsert(upserts, { onConflict: 'avaliacao_id,aluno_id' });
    if (error) throw error;
  },

  salvarFrequencia: async (turmaId: string | number, disciplina: string, data: string, tempo: string, alunosFreq: Aluno[]): Promise<void> => {
    throw new Error('Gravação acadêmica direta desativada. Use o serviço offline para manter a revisão de sincronização.');
    const tid = getTid(turmaId);
    // Normalizar data para ISO (YYYY-MM-DD) antes de gravar
    const dataISO = normalizarDataISO(data);
    const upserts = alunosFreq.map(aluno => ({
      turma_id: tid,
      aluno_id: aluno.id,
      data: dataISO,
      tempo,
      status: aluno.freq || 'P',
      participacao: aluno.part || 'Presencial',
      disciplina: disciplina
    }));
    const { error } = await supabase.from('frequencias').upsert(upserts, { onConflict: 'turma_id,aluno_id,data,tempo,disciplina' });
    if (error) throw error;
  },

  salvarConteudo: async (turmaId: string | number, disciplina: string, cont: Conteudo): Promise<void> => {
    throw new Error('Gravação acadêmica direta desativada. Use o serviço offline para manter a revisão de sincronização.');
    const tid = getTid(turmaId);
    // Normalizar data para ISO (YYYY-MM-DD) antes de gravar
    const dataISO = normalizarDataISO(cont.data);
    const payload = {
      turma_id: tid,
      data: dataISO,
      tempo: cont.tempo,
      objetos: cont.objetos,
      habilidades: cont.habilidades,
      descricao: cont.descricao,
      disciplina: disciplina
    };
    const { error } = await supabase.from('conteudos').upsert(payload, { onConflict: 'turma_id,data,tempo,disciplina' });
    if (error) throw error;
  },

  buscarFrequencia: async (turmaId: string | number, disciplina: string, data: string, tempo: string): Promise<FrequenciaRecord[]> => {
    const tid = getTid(turmaId);
    const dataISO = normalizarDataISO(data);
    const { data: freqData, error } = await readAllRows(supabase
      .from('frequencias')
      .select('aluno_id, status, participacao, sync_revision')
      .eq('turma_id', tid)
      .eq('data', dataISO)
      .eq('tempo', tempo)
      .eq('disciplina', disciplina).order('id'));
    if (error) throw error;
    return (freqData || []) as FrequenciaRecord[];
  },

  fetchFaltasPeriodo: async (
    turmaId: string | number,
    disciplina: string,
    dataInicio?: string,
    dataFim?: string,
    statusList: string[] = ['F']
  ): Promise<FrequenciaRecord[]> => {
    const tid = getTid(turmaId);

    let query = supabase
      .from('frequencias')
      .select('data, tempo, aluno_id, status, participacao, disciplina, sync_revision')
      .eq('turma_id', tid)
      .in('status', statusList);

    if (disciplina && disciplina.toUpperCase() !== 'TODAS' && disciplina.toUpperCase() !== 'GERAL') {
      query = query.eq('disciplina', disciplina);
    }
    if (dataInicio) {
      query = query.gte('data', normalizarDataISO(dataInicio));
    }
    if (dataFim) {
      query = query.lte('data', normalizarDataISO(dataFim));
    }

    const { data: freqData, error } = await readAllRows(query.order('id'));
    if (error) throw error;
    return (freqData || []) as FrequenciaRecord[];
  },

  fetchAllFrequencias: async (turmaId: string | number, disciplina: string, apenasFaltas: boolean = true): Promise<FrequenciaRecord[]> => {
    const tid = getTid(turmaId);

    let query = supabase
      .from('frequencias')
      .select('data, tempo, aluno_id, status, participacao, disciplina, sync_revision')
      .eq('turma_id', tid);

    // Otimização Crítica C1: Filtro server-side de faltas por padrão
    if (apenasFaltas) {
      query = query.in('status', ['F', 'FJ']);
    }

    if (disciplina && disciplina.toUpperCase() !== 'TODAS' && disciplina.toUpperCase() !== 'GERAL') {
      query = query.eq('disciplina', disciplina);
    }

    const { data: freqData, error } = await readAllRows(query.order('id'));
    if (error) throw error;
    return (freqData || []) as FrequenciaRecord[];
  },

  buscarFrequenciaPorDia: async (turmaId: string | number, disciplina: string, data: string): Promise<FrequenciaRecord[]> => {
    const tid = getTid(turmaId);
    const dataISO = normalizarDataISO(data);

    let query = supabase
      .from('frequencias')
      .select('aluno_id, status, disciplina')
      .eq('turma_id', tid)
      .eq('data', dataISO);
    if (disciplina) query = query.eq('disciplina', disciplina);

    const { data: freqData, error } = await readAllRows(query.order('id'));
    if (error) throw error;
    return (freqData || []) as FrequenciaRecord[];
  },

  buscarConteudo: async (turmaId: string | number, disciplina: string, data: string, tempo: string): Promise<Conteudo | null> => {
    const tid = getTid(turmaId);
    const dataISO = normalizarDataISO(data);

    let query = supabase
      .from('conteudos')
      .select('id, turma_id, data, tempo, objetos, habilidades, descricao, disciplina, sync_revision')
      .eq('turma_id', tid)
      .eq('data', dataISO)
      .eq('tempo', tempo);
    if (disciplina) query = query.eq('disciplina', disciplina);

    const { data: contData, error } = await readAllRows(query.order('id'));

    if (error) throw error;
    
    const matchedCont = contData && contData.length > 0 ? contData[0] : null;

    if (matchedCont) {
      return {
        id: matchedCont.id.toString(),
        serverRevision: matchedCont.sync_revision,
        turmaId: matchedCont.turma_id,
        data: matchedCont.data,
        tempo: matchedCont.tempo,
        objetos: matchedCont.objetos || [],
        habilidades: matchedCont.habilidades || [],
        descricao: matchedCont.descricao || ''
      };
    }
    return null;
  },

  removerFrequencia: async (turmaId: string | number, disciplina: string, data: string, tempo: string): Promise<void> => {
    const tid = getTid(turmaId);
    // FIX: normalizar data para ISO antes de deletar (consistente com salvarFrequencia)
    const dataISO = normalizarDataISO(data);
    const { error } = await supabase
      .from('frequencias')
      .delete()
      .eq('turma_id', tid)
      .eq('data', dataISO)
      .eq('tempo', tempo)
      .eq('disciplina', disciplina);
    if (error) throw error;
  },

  removerConteudo: async (turmaId: string | number, disciplina: string, data: string, tempo: string): Promise<void> => {
    const tid = getTid(turmaId);
    // FIX: normalizar data para ISO antes de deletar (consistente com salvarConteudo)
    const dataISO = normalizarDataISO(data);
    const { error } = await supabase
    .from('conteudos')
    .delete()
    .eq('turma_id', tid)
    .eq('data', dataISO)
    .eq('tempo', tempo)
    .eq('disciplina', disciplina);
    if (error) throw error;
  },

  fetchConteudosPeriodo: async (
    turmaId: string | number,
    disciplina: string,
    dataInicio?: string,
    dataFim?: string
  ): Promise<Conteudo[]> => {
    const tid = getTid(turmaId);

    let query = supabase
      .from('conteudos')
      .select('id, turma_id, data, tempo, objetos, habilidades, descricao, disciplina, sync_revision')
      .eq('turma_id', tid)
      .order('data', { ascending: false });

    if (disciplina && disciplina.toUpperCase() !== 'TODAS' && disciplina.toUpperCase() !== 'GERAL') {
      query = query.eq('disciplina', disciplina);
    }
    if (dataInicio) {
      query = query.gte('data', normalizarDataISO(dataInicio));
    }
    if (dataFim) {
      query = query.lte('data', normalizarDataISO(dataFim));
    }

    const { data, error } = await readAllRows(query.order('id'));
    if (error) throw error;

    return (data || []).map(c => ({
      id: c.id.toString(),
      serverRevision: c.sync_revision,
      disciplina: c.disciplina,
      turmaId: c.turma_id,
      data: c.data,
      tempo: c.tempo,
      objetos: c.objetos || [],
      habilidades: c.habilidades || [],
      descricao: c.descricao || ''
    }));
  },

  fetchAllConteudos: async (turmaId: string | number, disciplina: string): Promise<Conteudo[]> => {
    const tid = getTid(turmaId);

    let query = supabase
      .from('conteudos')
      .select('id, turma_id, data, tempo, objetos, habilidades, descricao, disciplina, sync_revision')
      .eq('turma_id', tid)
      .order('data', { ascending: false });
    if (disciplina && disciplina.toUpperCase() !== 'TODAS' && disciplina.toUpperCase() !== 'GERAL') {
      query = query.eq('disciplina', disciplina);
    }

    const { data, error } = await readAllRows(query.order('id'));
      
    if (error) throw error;

    return (data || []).map(c => ({
      id: c.id.toString(),
      serverRevision: c.sync_revision,
      disciplina: c.disciplina,
      turmaId: c.turma_id,
      data: c.data,
      tempo: c.tempo,
      objetos: c.objetos || [],
      habilidades: c.habilidades || [],
      descricao: c.descricao || ''
    }));
  },

  fetchDisciplinasDaTurma: async (turmaId: string | number): Promise<string[]> => {
    const tid = getTid(turmaId);
    const [componentesRes, avsRes, fechamentosRes] = await Promise.all([
      supabase.rpc('disciplinas_da_turma', { p_turma_id: tid }),
      readAllRows(supabase.from('avaliacoes').select('disciplina').eq('turma_id', tid).order('id')),
      readAllRows(supabase.from('fechamentos_bimestres').select('disciplina').eq('turma_id', tid).order('id'))
    ]);

    const set = new Set<string>();
    const componentes = Array.isArray(componentesRes.data) ? componentesRes.data : [];
    componentes.forEach((componente: string) => {
      const c = (componente || '').trim();
      if (c && c.toUpperCase() !== 'GERAL') set.add(c);
    });
    (avsRes.data || []).forEach(a => {
      const d = (a.disciplina || '').trim();
      if (d && d.toUpperCase() !== 'GERAL') set.add(d);
    });
    (fechamentosRes.data || []).forEach(f => {
      const d = (f.disciplina || '').trim();
      if (d && d.toUpperCase() !== 'GERAL' && d.toUpperCase() !== 'TODAS') set.add(d);
    });

    if (set.size === 0) return ['POLIVALENTE'];
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  },

  fetchFechamentosRaw: async (
    turmaId: string | number,
    disciplina?: string
  ): Promise<{ id?: string; bimestre: string; status: string; disciplina: string; data_fechamento?: string; created_at?: string; usuario_fechamento_id?: string; sync_revision?: number; reaberto_ate?: string | null }[]> => {
    const tid = getTid(turmaId);
    let query = supabase
      .from('fechamentos_bimestres')
      .select('id, bimestre, status, disciplina, data_fechamento, usuario_fechamento_id, sync_revision, reaberto_ate')
      .eq('turma_id', tid);

    if (disciplina && disciplina.toUpperCase() !== 'TODAS' && disciplina.toUpperCase() !== 'GERAL') {
      query = query.eq('disciplina', disciplina);
    }

    const { data, error } = await readAllRows<{ id?: string; bimestre: string; status: string; disciplina: string; data_fechamento?: string; created_at?: string; usuario_fechamento_id?: string; sync_revision?: number; reaberto_ate?: string | null }>(query.order('id'));
    if (error) throw error;
    return (data || []).map(f => ({
      ...f,
      created_at: f.data_fechamento || f.created_at,
    }));
  },

  fetchFechamentos: async (turmaId: string | number, disciplina?: string): Promise<Record<string, boolean>> => {
    const raw = await TurmaService.fetchFechamentosRaw(turmaId, disciplina);
    const map: Record<string, boolean> = {};
    const agoraMs = Date.now();
    raw.forEach(f => {
      const reaberturaAtiva = Boolean(f.reaberto_ate && new Date(f.reaberto_ate).getTime() > agoraMs);
      const isFechado = f.status === 'FECHADO' && !reaberturaAtiva;
      if (isFechado) {
        map[f.bimestre] = true;
        const match = f.bimestre.match(/^[1-4]/);
        if (match) {
          const n = match[0];
          map[`${n}. BIMESTRE`] = true;
          map[`${n}º Bimestre`] = true;
        }
      }
    });
    return map;
  },

  salvarFechamento: async (
    turmaId: string | number,
    disciplina: string,
    bimestre: string,
    status: 'ABERTO' | 'FECHADO',
    userId: string
  ): Promise<void> => {
    const tid = getTid(turmaId);
    if (status === 'ABERTO') {
      let query = supabase
        .from('fechamentos_bimestres')
        .delete()
        .eq('turma_id', tid)
        .eq('bimestre', bimestre);

      if (disciplina && disciplina.toUpperCase() !== 'TODAS') {
        query = query.eq('disciplina', disciplina);
      }

      const { error } = await query;
      if (error) throw error;
    } else {
      const payload = {
        turma_id: tid,
        disciplina,
        bimestre,
        status,
        usuario_fechamento_id: userId
      };
      const { error } = await supabase
        .from('fechamentos_bimestres')
        .upsert(payload, { onConflict: 'turma_id,disciplina,bimestre' });
      if (error) throw error;
    }
  },

  fetchTurmasRelatorio: async (user: { id: string; role: string; name?: string; email?: string; escola_id?: string }): Promise<TurmaRelatorioInfo[]> => {
    if (!user) return [];

    const anoFiltro = getAnoLetivoSelecionadoAtual();
    const cacheKey = `${user.id || ''}|${user.role || ''}|${user.escola_id || ''}|${anoFiltro}`;
    const cached = turmasRelatorioCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < TURMAS_RELATORIO_TTL_MS) {
      return cached.data;
    }
    const inflight = turmasRelatorioInflight.get(cacheKey);
    if (inflight) {
      return inflight;
    }

    const executar = async (): Promise<TurmaRelatorioInfo[]> => {
    if (user.role === 'ADMIN' || user.role === 'GESTOR' || user.role === 'SECRETARIO') {
      let query = supabase
        .from('turmas')
        .select('id, nome, turno, ano_letivo, ensino, turma_codigo, escola_id, escolas(nome, logo_url, diretor, secretario)', { count: 'exact' })
        .order('nome');

      if (user.role === 'SECRETARIO' || user.role === 'GESTOR') {
        if (!user.escola_id) return [];
        query = query.eq('escola_id', user.escola_id);
      }

      const { data: todasTurmasRaw, error } = await readAllRows<{
        id: string;
        nome: string;
        turno: string;
        ano_letivo?: string | null;
        ensino?: string | null;
        turma_codigo?: string | null;
        escola_id: string;
        escolas?: unknown;
      }>(query.order('id'));
      if (error) throw error;
      const todasTurmas = (todasTurmasRaw || []).filter(t => !t.ano_letivo || String(t.ano_letivo) === anoFiltro);
      if (todasTurmas.length === 0) return [];

      const turmaIds = todasTurmas.map(t => t.id);

      // Buscar componentes reais dos horários (com nome do professor), disciplinas das avaliações e equipe escolar em paralelo
      const [horariosRes, avRowsRes, equipePorEscola] = await Promise.all([
        readRowsInBatches(turmaIds, batch => supabase
          .from('professor_horarios')
          .select('turma_id, componente, professores(nome)', { count: 'exact' })
          .in('turma_id', batch).order('id')),
        readRowsInBatches(turmaIds, batch => supabase
          .from('avaliacoes')
          .select('turma_id, disciplina', { count: 'exact' })
          .in('turma_id', batch).order('id')),
        resolverEquipePorEscola(todasTurmas),
      ]);

      const componentesPorTurma = new Map<string, Set<string>>();
      const professoresPorTurmaComp = new Map<string, Set<string>>();

      (horariosRes.data || []).forEach((h: { turma_id: string; componente?: string | null; professores?: unknown }) => {
        const comp = (h.componente || '').trim();
        if (comp) {
          if (!componentesPorTurma.has(h.turma_id)) {
            componentesPorTurma.set(h.turma_id, new Set());
          }
          componentesPorTurma.get(h.turma_id)!.add(comp);

          const profNome = extrairProfessorNomeJoin(h.professores);
          if (profNome) {
            const chave = `${h.turma_id}||${normalizarComponenteChave(comp)}`;
            if (!professoresPorTurmaComp.has(chave)) {
              professoresPorTurmaComp.set(chave, new Set());
            }
            professoresPorTurmaComp.get(chave)!.add(profNome);
          }
        }
      });

      (avRowsRes.data || []).forEach(a => {
        const disc = (a.disciplina || '').trim();
        if (disc && disc.toUpperCase() !== 'GERAL') {
          if (!componentesPorTurma.has(a.turma_id)) {
            componentesPorTurma.set(a.turma_id, new Set());
          }
          componentesPorTurma.get(a.turma_id)!.add(disc);
        }
      });

      // Fallback para componentes vindos apenas de avaliações (ou sem horário cadastrado):
      // buscar professores alocados na(s) escola(s) e turno(s) correspondentes
      const escolaIdsUnicos = Array.from(new Set(todasTurmas.map(t => t.escola_id).filter(Boolean)));
      const faltaProfessor = todasTurmas.some(t => {
        const comps = Array.from(componentesPorTurma.get(t.id) || []);
        const lista = comps.length > 0 ? comps : ['POLIVALENTE'];
        return lista.some(c => !professoresPorTurmaComp.has(`${t.id}||${normalizarComponenteChave(c)}`));
      });

      const professoresPorEscolaTurnoComp = new Map<string, Set<string>>();
      if (faltaProfessor && escolaIdsUnicos.length > 0) {
        try {
          const { data: alocRows } = await readRowsInBatches(escolaIdsUnicos, batch => supabase
            .from('professor_alocacoes')
            .select('escola_id, turno, professores(nome, status, disciplinas)', { count: 'exact' })
            .in('escola_id', batch)
            .order('id'));

          (alocRows || []).forEach((row: { escola_id?: string; turno?: string; professores?: unknown }) => {
            const profRaw = Array.isArray(row.professores) ? row.professores[0] : row.professores;
            const prof = profRaw && typeof profRaw === 'object'
              ? (profRaw as { nome?: string | null; status?: string | null; disciplinas?: string[] | null })
              : null;
            const nome = (prof?.nome || '').trim();
            if (!nome || (prof?.status || '').toLowerCase() === 'inativo') return;
            const escolaId = row.escola_id || '';
            const turnoNorm = (row.turno || '').trim().toUpperCase();
            const discs = Array.isArray(prof?.disciplinas) && prof.disciplinas.length > 0
              ? prof.disciplinas
              : ['POLIVALENTE'];
            discs.forEach(d => {
              const discNorm = normalizarComponenteChave(d);
              if (!discNorm) return;
              const chave = `${escolaId}||${turnoNorm}||${discNorm}`;
              if (!professoresPorEscolaTurnoComp.has(chave)) {
                professoresPorEscolaTurnoComp.set(chave, new Set());
              }
              professoresPorEscolaTurnoComp.get(chave)!.add(nome);
            });
          });
        } catch {
          // Fallback silencioso caso o ambiente/mock não exponha professor_alocacoes
        }
      }

      const finalTurmas: TurmaRelatorioInfo[] = [];

      todasTurmas.forEach(t => {
        let fase = t.nome;
        let numero = '01';

        const match = t.nome.match(/(.+)\s+([A-Za-z0-9]+)$/);
        if (match) {
          fase = match[1].trim();
          numero = match[2].trim();
        } else {
          const matchNum = t.nome.match(/(\d+)$/);
          if (matchNum) numero = matchNum[1];
        }

        let comps = Array.from(componentesPorTurma.get(t.id) || []);
        if (comps.length === 0) {
          comps = ['POLIVALENTE'];
        }
        comps.sort((a, b) => a.localeCompare(b, 'pt-BR'));

        comps.forEach(comp => {
          const escola = extrairEscolaJoin(t.escolas);
          const equipe = equipePorEscola.get(t.escola_id);
          const compNorm = normalizarComponenteChave(comp);
          const turnoNorm = (t.turno || '').trim().toUpperCase();
          const profsSet =
            professoresPorTurmaComp.get(`${t.id}||${compNorm}`) ??
            professoresPorEscolaTurnoComp.get(`${t.escola_id}||${turnoNorm}||${compNorm}`) ??
            professoresPorTurmaComp.get(`${t.id}||POLIVALENTE`) ??
            professoresPorEscolaTurnoComp.get(`${t.escola_id}||${turnoNorm}||POLIVALENTE`);
          const professorNome = profsSet && profsSet.size > 0
            ? Array.from(profsSet).sort((a, b) => a.localeCompare(b, 'pt-BR')).join(' / ')
            : null;

          finalTurmas.push({
            id: t.id,
            nome: t.nome,
            turno: t.turno,
            componente: comp,
            ensino: t.ensino || 'Fundamental Anos Iniciais (1° ao 5° ANO)',
            fase: fase,
            numero: t.turma_codigo || numero,
            escolaId: t.escola_id,
            escolaNome: escola.nome,
            escolaLogoUrl: escola.logo_url,
            professorNome,
            diretorNome: equipe?.diretorNome || null,
            secretarioNome: equipe?.secretarioNome || null,
          });
        });
      });

      return finalTurmas;
    } else {
      const emailLimpo = (user.email || '').trim();
      let profQuery = supabase
        .from('professores')
        .select('id, nome, disciplinas');
      if (user.id) {
        profQuery = profQuery.or(`usuario_id.eq.${user.id},email.ilike.${emailLimpo}`);
      } else {
        profQuery = profQuery.ilike('email', emailLimpo);
      }

      const { data: profs, error: profError } = await profQuery;
      if (profError) throw profError;

      if (profs && profs.length > 0) {
        let allDisciplinas: string[] = [];
        profs.forEach(p => {
          if (p.disciplinas && Array.isArray(p.disciplinas)) {
            allDisciplinas = [...allDisciplinas, ...p.disciplinas];
          }
        });
        let componentes = [...new Set(allDisciplinas)];
        if (componentes.length === 0) componentes = ['POLIVALENTE'];
        const profNome = ((profs[0] as { nome?: string | null })?.nome || user.name || '').trim() || null;

        const profIds = profs.map(p => p.id);

        const { data: alocs, error: alocError } = await supabase
          .from('professor_alocacoes')
          .select('escola_id, turno')
          .in('professor_id', profIds);

        if (alocError) throw alocError;

        if (alocs && alocs.length > 0) {
          const orConditions = alocs.map(a => `and(escola_id.eq.${a.escola_id},turno.eq.${a.turno})`).join(',');
          const { data: turmasAlocadasRaw, error: turmasError } = await supabase
            .from('turmas')
            .select('id, nome, turno, ano_letivo, ensino, turma_codigo, escola_id, escolas(nome, logo_url, diretor, secretario)')
            .or(orConditions)
            .order('nome');

          if (turmasError) throw turmasError;

          const turmasAlocadas = (turmasAlocadasRaw || []).filter(
            (t: { ano_letivo?: string | null }) => !t.ano_letivo || String(t.ano_letivo) === anoFiltro,
          );
          if (turmasAlocadas.length > 0) {
            const equipePorEscola = await resolverEquipePorEscola(turmasAlocadas);
            const finalTurmas: TurmaRelatorioInfo[] = [];
            turmasAlocadas.forEach(t => {
              componentes.forEach(comp => {
                let fase = t.nome;
                let numero = '01';

                const match = t.nome.match(/(.+)\s+([A-Za-z0-9]+)$/);
                if (match) {
                  fase = match[1].trim();
                  numero = match[2].trim();
                } else {
                  const matchNum = t.nome.match(/(\d+)$/);
                  if (matchNum) numero = matchNum[1];
                }

                const escola = extrairEscolaJoin(t.escolas);
                const equipe = equipePorEscola.get(t.escola_id);
                finalTurmas.push({
                  id: t.id,
                  nome: t.nome,
                  turno: t.turno,
                  componente: comp,
                  ensino: t.ensino || 'Fundamental Anos Iniciais (1° ao 5° ANO)',
                  fase: fase,
                  numero: t.turma_codigo || numero,
                  escolaId: t.escola_id,
                  escolaNome: escola.nome,
                  escolaLogoUrl: escola.logo_url,
                  professorNome: profNome,
                  diretorNome: equipe?.diretorNome || null,
                  secretarioNome: equipe?.secretarioNome || null,
                });
              });
            });
            return finalTurmas;
          }
        }
      }
      return [];
    }
    };

    const promise = executar()
      .then((res) => {
        turmasRelatorioCache.set(cacheKey, { ts: Date.now(), data: res });
        return res;
      })
      .finally(() => {
        turmasRelatorioInflight.delete(cacheKey);
      });
    turmasRelatorioInflight.set(cacheKey, promise);
    return promise;
  }
};

let cacheEscolasAtivas: { ts: number; data: Array<{ id: string; nome: string }> } | null = null;

export async function fetchEscolasAtivasRelatorio(): Promise<Array<{ id: string; nome: string }>> {
  if (cacheEscolasAtivas && Date.now() - cacheEscolasAtivas.ts < 60_000) {
    return cacheEscolasAtivas.data;
  }
  try {
    if (!navigator.onLine) return cacheEscolasAtivas?.data || [];
    const { data, error } = await supabase
      .from('escolas')
      .select('id, nome')
      .eq('status', 'Ativa')
      .order('nome');
    if (error || !Array.isArray(data)) {
      return cacheEscolasAtivas?.data || [];
    }
    const lista = data
      .filter((e): e is { id: string; nome: string } => Boolean(e?.id && e?.nome))
      .map((e) => ({ id: String(e.id), nome: String(e.nome).trim() }));
    cacheEscolasAtivas = { ts: Date.now(), data: lista };
    return lista;
  } catch {
    return cacheEscolasAtivas?.data || [];
  }
}
