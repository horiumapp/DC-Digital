import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../lib/db';
import {
  carregarCatalogosEnsino,
  limparCachePedagogicoDeOutrasRedes,
} from '../services/regrasEnsinoService';

describe('IndexedDB v13 — isolamento pedagógico multi-tenant (FASE 9)', () => {
  beforeEach(async () => {
    await db.regras_avaliacao.clear();
    await db.ofertas_escola.clear();
    await db.calendarios_letivos.clear();
    await db.fases_ensino.clear();
    await db.series_anos.clear();
    await db.turma_series_anos.clear();
  });

  it('expõe stores da v13 para fases, séries/anos, ofertas e turma_series_anos', async () => {
    await db.fases_ensino.put({ id: 'FASE_CRECHE', etapa_id: 'EDUCACAO_INFANTIL', nome: 'Creche', ordem: 1, ativa: true });
    await db.series_anos.put({ id: 'BERCARIO', etapa_id: 'EDUCACAO_INFANTIL', fase_id: 'FASE_CRECHE', nome: 'Berçário', ordem: 1, ativa: true });
    await db.turma_series_anos.put({ id: 'tsa-1', turma_id: 'turma-1', serie_ano_id: 'BERCARIO' });

    expect(await db.fases_ensino.count()).toBe(1);
    expect(await db.series_anos.count()).toBe(1);
    expect(await db.turma_series_anos.count()).toBe(1);
  });

  it('isola cache de regras de avaliação por rede_id e remove dados de outras redes', async () => {
    await db.regras_avaliacao.bulkPut([
      {
        id: 'GLOBAL_1',
        rede_id: null,
        etapa_id: 'FUNDAMENTAL_I',
        modalidade_id: 'REGULAR',
        tipo_periodo: 'BIMESTRAL',
        tipo_avaliacao: 'NOTA',
        limites_periodo: { '1': 20, '2': 20, '3': 30, '4': 30 },
        media_aprovacao: 50,
        frequencia_minima: 75,
        permite_retencao: true,
        permite_recuperacao: true,
      },
      {
        id: 'REDE_A_1',
        rede_id: 'rede-a',
        etapa_id: 'FUNDAMENTAL_I',
        modalidade_id: 'REGULAR',
        tipo_periodo: 'TRIMESTRAL',
        tipo_avaliacao: 'CONCEITO',
        limites_periodo: {},
        media_aprovacao: 0,
        frequencia_minima: 75,
        permite_retencao: false,
        permite_recuperacao: false,
      },
      {
        id: 'REDE_B_1',
        rede_id: 'rede-b',
        etapa_id: 'FUNDAMENTAL_I',
        modalidade_id: 'REGULAR',
        tipo_periodo: 'BIMESTRAL',
        tipo_avaliacao: 'NOTA',
        limites_periodo: { '1': 25, '2': 25, '3': 25, '4': 25 },
        media_aprovacao: 60,
        frequencia_minima: 75,
        permite_retencao: true,
        permite_recuperacao: true,
      },
    ]);

    const originalOnLine = navigator.onLine;
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    try {
      const catA = await carregarCatalogosEnsino('rede-a');
      const idsA = catA.regras.map((r) => r.id);
      expect(idsA).toContain('GLOBAL_1');
      expect(idsA).toContain('REDE_A_1');
      expect(idsA).not.toContain('REDE_B_1');

      await limparCachePedagogicoDeOutrasRedes('rede-a');
      const restantes = (await db.regras_avaliacao.toArray()).map((r) => r.id);
      expect(restantes).toContain('GLOBAL_1');
      expect(restantes).toContain('REDE_A_1');
      expect(restantes).not.toContain('REDE_B_1');
    } finally {
      Object.defineProperty(navigator, 'onLine', { value: originalOnLine, configurable: true });
    }
  });
});
