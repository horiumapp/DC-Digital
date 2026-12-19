import { db, now, type LocalParecer } from '../lib/db';
import { supabase } from '../lib/supabase';
import { offlineOwner } from './offlineIdentity';
import * as Queue from './offlineQueue';
import { scheduleSync } from './syncEngine';

export const CAMPOS_EXPERIENCIA_BNCC = [
  'O eu, o outro e o nós',
  'Corpo, gestos e movimentos',
  'Traços, sons, cores e formas',
  'Escuta, fala, pensamento e imaginação',
  'Espaços, tempos, quantidades, relações e transformações',
] as const;

export interface SalvarParecerInput {
  turma_id: string;
  aluno_id: string;
  periodo: string;
  disciplina?: string;
  texto_parecer: string;
  campos_experiencia: string[];
  autor_id?: string | null;
}

export async function listarPareceresTurma(
  turmaId: string,
  periodo?: string,
  disciplina = 'GERAL',
): Promise<LocalParecer[]> {
  const tid = String(turmaId).split('||')[0];
  const disc = (disciplina || 'GERAL').trim() || 'GERAL';

  let locais: LocalParecer[] = [];
  try {
    locais = (await db.pareceres_descritivos.where('turma_id').equals(tid).toArray()).filter(
      (p) => (!periodo || p.periodo === periodo) && (p.disciplina || 'GERAL') === disc,
    );
  } catch {
    locais = [];
  }

  if (typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      let query = supabase
        .from('pareceres_descritivos')
        .select('id, turma_id, aluno_id, periodo, disciplina, texto_parecer, campos_experiencia, autor_id, created_at, updated_at')
        .eq('turma_id', tid)
        .eq('disciplina', disc);
      if (periodo) query = query.eq('periodo', periodo);

      const { data, error } = await query;
      if (!error && Array.isArray(data)) {
        const merged = new Map<string, LocalParecer>();
        for (const row of data) {
          const chave = `${row.turma_id}|${row.aluno_id}|${row.periodo}|${row.disciplina || 'GERAL'}`;
          merged.set(chave, {
            id: row.id,
            turma_id: row.turma_id,
            aluno_id: row.aluno_id,
            periodo: row.periodo,
            disciplina: row.disciplina || 'GERAL',
            texto_parecer: row.texto_parecer,
            campos_experiencia: Array.isArray(row.campos_experiencia) ? row.campos_experiencia : [],
            autor_id: row.autor_id,
            syncStatus: 'synced',
            createdAt: row.created_at || now(),
            updatedAt: row.updated_at || now(),
          });
        }
        // Preserva alterações locais pendentes acima do servidor
        for (const local of locais) {
          if (local.syncStatus === 'pending') {
            const chave = `${local.turma_id}|${local.aluno_id}|${local.periodo}|${local.disciplina}`;
            merged.set(chave, local);
          }
        }
        return Array.from(merged.values());
      }
    } catch {
      // Fallback para dados locais
    }
  }

  return locais;
}

export async function salvarParecerDescritivo(input: SalvarParecerInput): Promise<LocalParecer> {
  const tid = String(input.turma_id).split('||')[0];
  const disc = (input.disciplina || 'GERAL').trim() || 'GERAL';
  const timestamp = now();
  const ownerUserId = offlineOwner() || undefined;

  const existente = await db.pareceres_descritivos
    .where('[turma_id+aluno_id+periodo+disciplina]')
    .equals([tid, input.aluno_id, input.periodo, disc])
    .first();

  const record: LocalParecer = {
    ...(existente?.localId ? { localId: existente.localId } : {}),
    ownerUserId,
    id: existente?.id,
    turma_id: tid,
    aluno_id: input.aluno_id,
    periodo: input.periodo,
    disciplina: disc,
    texto_parecer: input.texto_parecer,
    campos_experiencia: [...new Set(input.campos_experiencia)],
    autor_id: input.autor_id ?? null,
    syncStatus: 'pending',
    createdAt: existente?.createdAt || timestamp,
    updatedAt: timestamp,
  };

  let localId: number;
  if (existente?.localId) {
    await db.pareceres_descritivos.update(existente.localId, record);
    localId = existente.localId;
  } else {
    localId = (await db.pareceres_descritivos.add(record)) as number;
  }
  record.localId = localId;

  await Queue.enqueue(
    'pareceres_descritivos',
    'UPSERT',
    {
      turma_id: tid,
      aluno_id: input.aluno_id,
      periodo: input.periodo,
      disciplina: disc,
      texto_parecer: input.texto_parecer,
      campos_experiencia: record.campos_experiencia,
      autor_id: input.autor_id ?? null,
    },
    localId,
  );

  if (typeof navigator === 'undefined' || navigator.onLine) {
    scheduleSync();
  }

  return record;
}
