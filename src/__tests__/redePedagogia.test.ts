import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockFrom } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  supabase: { from: mockFrom },
}));

import {
  listarEtapasDaRede,
  definirEtapaDaRede,
  listarModalidadesDaRede,
  definirModalidadeDaRede,
} from '../services/redePedagogiaService';

describe('redePedagogiaService (FASE 3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('retorna lista vazia sem consultar Supabase quando redeId não é informado', async () => {
    expect(await listarEtapasDaRede('')).toEqual([]);
    expect(await listarModalidadesDaRede('')).toEqual([]);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('faz upsert de etapa habilitada para a rede municipal', async () => {
    const fakeRow = {
      id: 'cfg-1',
      rede_id: 'rede-a',
      etapa_id: 'EDUCACAO_INFANTIL',
      habilitada: true,
      ordem: 1,
      observacoes: null,
      created_at: '',
      updated_at: '',
    };
    const single = vi.fn().mockResolvedValue({ data: fakeRow, error: null });
    const select = vi.fn().mockReturnValue({ single });
    const upsert = vi.fn().mockReturnValue({ select });
    mockFrom.mockReturnValue({ upsert });

    const saved = await definirEtapaDaRede({
      redeId: 'rede-a',
      etapaId: 'EDUCACAO_INFANTIL',
      habilitada: true,
      ordem: 1,
    });

    expect(mockFrom).toHaveBeenCalledWith('rede_etapas_ensino');
    expect(upsert).toHaveBeenCalledWith(
      [
        {
          rede_id: 'rede-a',
          etapa_id: 'EDUCACAO_INFANTIL',
          habilitada: true,
          ordem: 1,
          observacoes: null,
        },
      ],
      { onConflict: 'rede_id,etapa_id' },
    );
    expect(saved).toEqual(fakeRow);
  });

  it('faz upsert de modalidade habilitada para a rede municipal', async () => {
    const fakeRow = {
      id: 'cfg-2',
      rede_id: 'rede-a',
      modalidade_id: 'EDUCACAO_INDIGENA',
      habilitada: true,
      observacoes: 'Escolas indígenas',
      created_at: '',
      updated_at: '',
    };
    const single = vi.fn().mockResolvedValue({ data: fakeRow, error: null });
    const select = vi.fn().mockReturnValue({ single });
    const upsert = vi.fn().mockReturnValue({ select });
    mockFrom.mockReturnValue({ upsert });

    const saved = await definirModalidadeDaRede({
      redeId: 'rede-a',
      modalidadeId: 'EDUCACAO_INDIGENA',
      habilitada: true,
      observacoes: '  Escolas indígenas  ',
    });

    expect(mockFrom).toHaveBeenCalledWith('rede_modalidades_ensino');
    expect(upsert).toHaveBeenCalledWith(
      [
        {
          rede_id: 'rede-a',
          modalidade_id: 'EDUCACAO_INDIGENA',
          habilitada: true,
          observacoes: 'Escolas indígenas',
        },
      ],
      { onConflict: 'rede_id,modalidade_id' },
    );
    expect(saved).toEqual(fakeRow);
  });
});
