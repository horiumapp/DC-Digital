// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, now } from '../lib/db';
import { clearAllLocalData } from '../services/offlineStorage';

const storage = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => storage.set(k, v),
  removeItem: (k: string) => storage.delete(k),
});

beforeEach(async () => {
  await db.open();
  await Promise.all(db.tables.map((t) => t.clear()));
  storage.clear();
  storage.set('dc_last_user_id', '00000000-0000-0000-0000-000000000001');
});

afterAll(async () => {
  await db.close();
});

describe('clearAllLocalData — isolamento completo entre sessões e usuários', () => {
  it('limpa todas as 11 tabelas adicionais (pareceres, catálogos, ofertas, regras, calendários e anos)', async () => {
    const ts = now();

    await db.pareceres_descritivos.add({
      turma_id: 't1',
      aluno_id: 'a1',
      periodo: '1. BIMESTRE',
      disciplina: 'GERAL',
      texto_parecer: 'Dado sensível do aluno',
      campos_experiencia: ['O eu, o outro e o nós'],
      syncStatus: 'synced',
      createdAt: ts,
      updatedAt: ts,
    });
    await db.ofertas_escola.put({
      id: 'o1',
      rede_id: 'r1',
      escola_id: 'e1',
      etapa_id: 'FUNDAMENTAL_I',
      modalidade_id: 'REGULAR',
      jornada: 'PARCIAL',
      organizacao_pedagogica: 'SERIADA',
      permite_multisseriada: false,
      alternancia: false,
      calendario_diferenciado: false,
      ativa: true,
      updatedAt: ts,
    });
    await db.regras_avaliacao.put({
      id: 'reg1',
      etapa_id: 'FUNDAMENTAL_I',
      modalidade_id: 'REGULAR',
      tipo_periodo: 'BIMESTRAL',
      tipo_avaliacao: 'NOTA',
      limites_periodo: { '1': 20 },
      media_aprovacao: 50,
      frequencia_minima: 75,
      permite_retencao: true,
      permite_recuperacao: true,
      updatedAt: ts,
    });
    await db.calendarios_letivos.put({
      id: 'cal1',
      rede_id: 'r1',
      nome: 'Calendário 2026',
      ano_letivo: '2026',
      ativo: true,
      padrao: true,
      updatedAt: ts,
    });
    await db.calendario_periodos.put({
      id: 'per1',
      calendario_id: 'cal1',
      codigo: '1B',
      nome: '1º Bimestre',
      tipo: 'bimestre',
      ordem: 1,
      data_inicio: '2026-02-01',
      data_fim: '2026-04-30',
      updatedAt: ts,
    });
    await db.turma_series_anos.put({
      id: 'tsa1',
      turma_id: 't1',
      serie_ano_id: 'FUND_1',
      updatedAt: ts,
    });
    await db.etapas_ensino.put({
      id: 'FUNDAMENTAL_I',
      nome: 'Anos Iniciais',
      ordem: 1,
      ativa: true,
      updatedAt: ts,
    });
    await db.fases_ensino.put({
      id: 'FASE_1',
      etapa_id: 'FUNDAMENTAL_I',
      nome: 'Anos Iniciais',
      ordem: 1,
      ativa: true,
      updatedAt: ts,
    });
    await db.series_anos.put({
      id: 'FUND_1',
      etapa_id: 'FUNDAMENTAL_I',
      fase_id: 'FASE_1',
      nome: '1º ano',
      ordem: 1,
      ativa: true,
      updatedAt: ts,
    });
    await db.modalidades_ensino.put({
      id: 'REGULAR',
      nome: 'Ensino Regular',
      ativa: true,
      updatedAt: ts,
    });
    await db.anos_letivos.put({
      ano: '2026',
      status: 'ABERTO',
      updatedAt: ts,
    });

    await clearAllLocalData(true, true);

    expect(await db.pareceres_descritivos.count()).toBe(0);
    expect(await db.ofertas_escola.count()).toBe(0);
    expect(await db.regras_avaliacao.count()).toBe(0);
    expect(await db.calendarios_letivos.count()).toBe(0);
    expect(await db.calendario_periodos.count()).toBe(0);
    expect(await db.turma_series_anos.count()).toBe(0);
    expect(await db.etapas_ensino.count()).toBe(0);
    expect(await db.fases_ensino.count()).toBe(0);
    expect(await db.series_anos.count()).toBe(0);
    expect(await db.modalidades_ensino.count()).toBe(0);
    expect(await db.anos_letivos.count()).toBe(0);
  });
});
