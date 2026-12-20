import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockFrom } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  supabase: { from: mockFrom },
}));

import {
  salvarAtendimentoEducacional,
  encerrarAtendimentoEducacional,
} from '../services/atendimentosEducacionaisService';

describe('atendimentosEducacionaisService (FASE 7 — AEE)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('valida campos obrigatórios e coerência de datas', async () => {
    await expect(
      salvarAtendimentoEducacional({ aluno_id: '', escola_id: 'e1', escola_atendimento_id: 'e1' }),
    ).rejects.toThrow(/obrigatórios/);

    await expect(
      salvarAtendimentoEducacional({
        aluno_id: 'a1',
        escola_id: 'e1',
        escola_atendimento_id: 'e1',
        data_inicio: '2026-10-01',
        data_encerramento: '2026-09-01',
      }),
    ).rejects.toThrow(/anterior/);

    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('encerra atendimento AEE definindo ativo = false', async () => {
    const single = vi.fn().mockResolvedValue({
      data: { id: 'aee-1', ativo: false, data_encerramento: '2026-12-10' },
      error: null,
    });
    const select = vi.fn().mockReturnValue({ single });
    const eq = vi.fn().mockReturnValue({ select });
    const update = vi.fn().mockReturnValue({ eq });
    mockFrom.mockReturnValue({ update });

    const res = await encerrarAtendimentoEducacional('aee-1', '2026-12-10');
    expect(update).toHaveBeenCalledWith({
      ativo: false,
      data_encerramento: '2026-12-10',
    });
    expect(res.ativo).toBe(false);
  });
});
