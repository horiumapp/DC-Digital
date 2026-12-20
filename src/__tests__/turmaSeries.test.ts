import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockFrom } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  supabase: { from: mockFrom },
}));

import { listarSeriesDaTurma, sincronizarSeriesDaTurma } from '../services/turmaSeriesService';

describe('turmaSeriesService (FASE 5 — multisseriação)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('retorna vazio sem consultar o banco quando turmaId está vazio', async () => {
    expect(await listarSeriesDaTurma('')).toEqual([]);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('sincroniza séries removendo as desmarcadas e inserindo apenas novas', async () => {
    const eqSelect = vi.fn().mockResolvedValue({
      data: [{ serie_ano_id: 'FUND_1' }, { serie_ano_id: 'FUND_2' }],
      error: null,
    });
    const select = vi.fn().mockReturnValue({ eq: eqSelect });

    const inDelete = vi.fn().mockResolvedValue({ error: null });
    const eqDelete = vi.fn().mockReturnValue({ in: inDelete });
    const del = vi.fn().mockReturnValue({ eq: eqDelete });

    const insert = vi.fn().mockResolvedValue({ error: null });

    mockFrom.mockReturnValue({ select, delete: del, insert });

    await sincronizarSeriesDaTurma('turma-1', ['FUND_1', 'FUND_3', 'FUND_3']);

    expect(inDelete).toHaveBeenCalledWith('serie_ano_id', ['FUND_2']);
    expect(insert).toHaveBeenCalledWith([
      { turma_id: 'turma-1', serie_ano_id: 'FUND_3' },
    ]);
  });
});
