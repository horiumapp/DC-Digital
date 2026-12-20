import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockFrom } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  supabase: { from: mockFrom },
}));

import {
  listarOfertasEscola,
  salvarOfertaEscola,
  alterarStatusOfertaEscola,
} from '../services/ofertasEscolaService';

describe('ofertasEscolaService (FASE 4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('exige escola, etapa e modalidade ao salvar oferta', async () => {
    await expect(
      salvarOfertaEscola({ escola_id: '', etapa_id: 'ENSINO_FUNDAMENTAL', modalidade_id: 'REGULAR' }),
    ).rejects.toThrow(/obrigatórias/);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('insere oferta educacional com padrões seguros', async () => {
    const fakeOferta = {
      id: 'of-1',
      rede_id: 'rede-a',
      escola_id: 'esc-1',
      etapa_id: 'ENSINO_FUNDAMENTAL',
      fase_id: 'FASE_FUND_INICIAIS',
      modalidade_id: 'EDUCACAO_CAMPO',
      jornada: 'INTEGRAL',
      organizacao_pedagogica: 'MULTISSERIADA',
      permite_multisseriada: true,
      alternancia: false,
      calendario_diferenciado: true,
      ativa: true,
      observacoes: null,
      created_at: '',
      updated_at: '',
    };
    const single = vi.fn().mockResolvedValue({ data: fakeOferta, error: null });
    const select = vi.fn().mockReturnValue({ single });
    const insert = vi.fn().mockReturnValue({ select });
    mockFrom.mockReturnValue({ insert });

    const saved = await salvarOfertaEscola({
      rede_id: 'rede-a',
      escola_id: 'esc-1',
      etapa_id: 'ENSINO_FUNDAMENTAL',
      fase_id: 'FASE_FUND_INICIAIS',
      modalidade_id: 'EDUCACAO_CAMPO',
      jornada: 'INTEGRAL',
      organizacao_pedagogica: 'MULTISSERIADA',
      permite_multisseriada: true,
      calendario_diferenciado: true,
    });

    expect(mockFrom).toHaveBeenCalledWith('ofertas_escola');
    expect(saved).toEqual(fakeOferta);
  });

  it('lista ofertas filtrando por escolaId e apenasAtivas', async () => {
    const eqAtiva = vi.fn().mockResolvedValue({ data: [], error: null });
    const eqEscola = vi.fn().mockReturnValue({ eq: eqAtiva });
    const order = vi.fn().mockReturnValue({ eq: eqEscola });
    const select = vi.fn().mockReturnValue({ order });
    mockFrom.mockReturnValue({ select });

    await listarOfertasEscola({ escolaId: 'esc-1', apenasAtivas: true });
    expect(eqEscola).toHaveBeenCalledWith('escola_id', 'esc-1');
    expect(eqAtiva).toHaveBeenCalledWith('ativa', true);
  });

  it('altera status ativo/inativo de uma oferta', async () => {
    const single = vi.fn().mockResolvedValue({ data: { id: 'of-1', ativa: false }, error: null });
    const select = vi.fn().mockReturnValue({ single });
    const eq = vi.fn().mockReturnValue({ select });
    const update = vi.fn().mockReturnValue({ eq });
    mockFrom.mockReturnValue({ update });

    const res = await alterarStatusOfertaEscola('of-1', false);
    expect(res.ativa).toBe(false);
  });
});
