import type { User } from '../contexts/AuthContext';
import { db } from '../lib/db';
import { supabase } from '../lib/supabase';
import { readRowsInBatches } from './pagination';
import { fetchTurmasRelatorio } from './turmaServiceOffline';
import { analisarRiscoEvasao, type NivelRiscoEvasao, type RegistroFrequenciaDia } from '../utils/buscaAtivaUtils';
import { obterEtapaFrequenciaLdb, obterRegraDaTurma } from '../utils/regrasEnsino';
import type { EtapaFrequencia } from '../utils/regraFrequenciaLdb';

export interface AlertaBuscaAtiva {
  alunoId: string;
  alunoNome: string;
  matricula: string;
  escolaId: string;
  escolaNome: string;
  turmaId: string;
  turmaNome: string;
  modalidadeNome: string;
  etapa: EtapaFrequencia;
  faltasConsecutivas: number;
  faltasUltimos15Dias: number;
  frequenciaPercentual: number | null;
  nivelRisco: NivelRiscoEvasao;
  apenasInformativo: boolean;
  justificativa: string;
}

interface AlunoSeguroRow {
  id: string;
  nome: string;
  matricula?: string | null;
  turma_id: string;
  status?: string | null;
}

interface FreqSeguraRow {
  aluno_id: string;
  turma_id: string;
  data: string;
  status: string;
  tempo?: string | null;
}

const PESO_RISCO: Record<NivelRiscoEvasao, number> = {
  critico: 3,
  atencao: 2,
  baixo: 1,
};

export async function carregarAlertasBuscaAtiva(user: User): Promise<AlertaBuscaAtiva[]> {
  const turmasRelatorio = await fetchTurmasRelatorio(user);
  if (turmasRelatorio.length === 0) return [];

  // Deduplicar por turmaId (um registro por turma, independente de quantos componentes)
  const turmasMap = new Map<
    string,
    {
      id: string;
      nome: string;
      ensino: string;
      escolaId: string;
      escolaNome: string;
    }
  >();
  for (const t of turmasRelatorio) {
    const tid = String(t.id).split('||')[0];
    if (!turmasMap.has(tid)) {
      turmasMap.set(tid, {
        id: tid,
        nome: t.nome,
        ensino: t.ensino || 'Ensino Fundamental',
        escolaId: t.escolaId,
        escolaNome: t.escolaNome || 'Escola',
      });
    }
  }
  const turmaIds = Array.from(turmasMap.keys());

  let alunosLista: AlunoSeguroRow[] = [];
  let freqLista: FreqSeguraRow[] = [];

  if (typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      const [alunosRes, freqRes] = await Promise.all([
        readRowsInBatches<AlunoSeguroRow>(turmaIds, (batch) =>
          supabase
            .from('alunos')
            .select('id, nome, matricula, turma_id, status')
            .in('turma_id', batch)
            .order('nome'),
        ),
        readRowsInBatches<FreqSeguraRow>(turmaIds, (batch) =>
          supabase
            .from('frequencias')
            .select('aluno_id, turma_id, data, status, tempo')
            .in('turma_id', batch)
            .order('data'),
        ),
      ]);
      alunosLista = alunosRes.data || [];
      freqLista = freqRes.data || [];
    } catch {
      // Fallback para IndexedDB abaixo
    }
  }

  if (alunosLista.length === 0) {
    try {
      const localAlunos = await db.alunos.where('turma_id').anyOf(turmaIds).toArray();
      alunosLista = localAlunos.map((a) => ({
        id: a.id,
        nome: a.nome,
        matricula: a.matricula || '—',
        turma_id: a.turma_id,
        status: a.status,
      }));
    } catch {
      alunosLista = [];
    }
  }

  if (freqLista.length === 0) {
    try {
      const localFreqs = await db.frequencias.where('turma_id').anyOf(turmaIds).toArray();
      freqLista = localFreqs.map((f) => ({
        aluno_id: f.aluno_id,
        turma_id: f.turma_id,
        data: f.data,
        status: f.status,
        tempo: f.tempo,
      }));
    } catch {
      freqLista = [];
    }
  }

  // Buscar metadados de etapa/modalidade das turmas quando online para precisão máxima
  const turmasMeta = new Map<string, { etapa_id?: string | null; modalidade_id?: string | null }>();
  if (typeof navigator !== 'undefined' && navigator.onLine && turmaIds.length > 0) {
    try {
      const { data } = await supabase
        .from('turmas')
        .select('id, etapa_id, modalidade_id')
        .in('id', turmaIds);
      if (Array.isArray(data)) {
        data.forEach((row) => {
          turmasMeta.set(String(row.id), {
            etapa_id: row.etapa_id ?? null,
            modalidade_id: row.modalidade_id ?? null,
          });
        });
      }
    } catch {
      // Fallback silencioso
    }
  }

  // Agrupar frequências por aluno -> data
  const freqPorAluno = new Map<string, Record<string, RegistroFrequenciaDia[]>>();
  for (const f of freqLista) {
    const chaveAluno = `${f.turma_id}|${f.aluno_id}`;
    let mapaDatas = freqPorAluno.get(chaveAluno);
    if (!mapaDatas) {
      mapaDatas = {};
      freqPorAluno.set(chaveAluno, mapaDatas);
    }
    if (!mapaDatas[f.data]) mapaDatas[f.data] = [];
    mapaDatas[f.data].push({
      data: f.data,
      status: f.status,
      tempo: f.tempo || undefined,
    });
  }

  const alertas: AlertaBuscaAtiva[] = [];

  for (const aluno of alunosLista) {
    const statusNorm = (aluno.status || 'Ativo').trim().toLowerCase();
    if (statusNorm && statusNorm !== 'ativo' && statusNorm !== 'cursando') continue;

    const turma = turmasMap.get(aluno.turma_id);
    if (!turma) continue;

    const meta = turmasMeta.get(turma.id);
    const regra = obterRegraDaTurma({
      id: turma.id,
      nome: turma.nome,
      ensino: turma.ensino,
      etapa_id: meta?.etapa_id,
      modalidade_id: meta?.modalidade_id,
    });
    const etapa = obterEtapaFrequenciaLdb({ nome: turma.nome, ensino: turma.ensino, etapa_id: meta?.etapa_id }, regra);

    const registrosPorData = freqPorAluno.get(`${turma.id}|${aluno.id}`) || {};
    const analise = analisarRiscoEvasao(registrosPorData, {
      etapa,
      frequenciaMinima: regra.frequencia_minima,
    });

    alertas.push({
      alunoId: aluno.id,
      alunoNome: aluno.nome,
      matricula: aluno.matricula || '—',
      escolaId: turma.escolaId,
      escolaNome: turma.escolaNome,
      turmaId: turma.id,
      turmaNome: turma.nome,
      modalidadeNome: turma.ensino,
      etapa,
      faltasConsecutivas: analise.faltasConsecutivas,
      faltasUltimos15Dias: analise.faltasUltimos15Dias,
      frequenciaPercentual: analise.frequenciaPercentual,
      nivelRisco: analise.nivelRisco,
      apenasInformativo: analise.apenasInformativo,
      justificativa: analise.justificativa,
    });
  }

  return alertas.sort((a, b) => {
    const diffNivel = PESO_RISCO[b.nivelRisco] - PESO_RISCO[a.nivelRisco];
    if (diffNivel !== 0) return diffNivel;
    if (b.faltasConsecutivas !== a.faltasConsecutivas) return b.faltasConsecutivas - a.faltasConsecutivas;
    return (a.frequenciaPercentual ?? 101) - (b.frequenciaPercentual ?? 101);
  });
}
