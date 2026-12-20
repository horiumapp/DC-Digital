import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockSupabase = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
}));

const mockLocalFechamentos = vi.hoisted(() => ({
  items: [] as Array<{
    turma_id: string;
    disciplina: string;
    bimestre: string;
    status: string;
    reaberto_ate?: string | null;
  }>,
}));

vi.mock('../lib/supabase', () => ({
  supabase: mockSupabase,
}));

vi.mock('../services/offlineIdentity', () => ({
  offlineOwner: () => 'user-prof-1',
}));

vi.mock('../services/syncProtocol', () => ({
  snapshotMutation: async (_t: string, _op: string, payload: Record<string, unknown>) => payload,
  keepTransactionAlive: async <T,>(p: Promise<T>) => p,
  matchesMutation: () => false,
}));

vi.mock('../lib/db', () => ({
  db: {
    turmas: { get: vi.fn().mockResolvedValue(undefined) },
    anos_letivos: { get: vi.fn().mockResolvedValue(undefined) },
    fechamentos: {
      where: () => ({
        equals: (tid: string) => ({
          toArray: async () => mockLocalFechamentos.items.filter((f) => f.turma_id === tid),
        }),
      }),
    },
    syncQueue: {
      where: () => ({
        equals: () => ({
          filter: () => ({
            first: async () => undefined,
            count: async () => 0,
          }),
          count: async () => 0,
        }),
      }),
      add: vi.fn().mockResolvedValue(1),
    },
    transaction: async (_m: string, _t: unknown, cb: () => Promise<unknown>) => cb(),
  },
  getOperationalTable: () => undefined,
  now: () => new Date().toISOString(),
  hashOperation: async () => 'hash-test',
}));

import {
  solicitarReaberturaPeriodo,
  decidirSolicitacaoReabertura,
  isReaberturaAtiva,
  formatarPrazoReabertura,
} from '../services/reaberturaService';
import { TurmaService } from '../services/turmaService';
import { enqueue } from '../services/offlineQueue';

describe('Reabertura Temporária de Aparata com Trava Automática', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLocalFechamentos.items = [];
  });

  it('deve criar solicitação pendente com justificativa válida', async () => {
    const mockSingle = vi.fn().mockResolvedValue({
      data: {
        id: 'sol-1',
        turma_id: 'turma-1',
        disciplina: 'Matemática',
        periodo: '2. BIMESTRE',
        solicitante_id: 'user-prof-1',
        motivo: 'Correção de nota da segunda chamada do aluno.',
        status: 'PENDENTE',
        aprovado_por: null,
        decisao_observacao: null,
        reaberto_ate: null,
        decidido_em: null,
        created_at: '2026-12-19T10:00:00Z',
      },
      error: null,
    });
    const mockSelect = vi.fn().mockReturnValue({ single: mockSingle });
    const mockInsert = vi.fn().mockReturnValue({ select: mockSelect });
    mockSupabase.from.mockReturnValue({ insert: mockInsert });

    const res = await solicitarReaberturaPeriodo({
      turmaId: 'turma-1',
      disciplina: 'Matemática',
      periodo: '2. BIMESTRE',
      solicitanteId: 'user-prof-1',
      motivo: 'Correção de nota da segunda chamada do aluno.',
    });

    expect(res.status).toBe('PENDENTE');
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        turma_id: 'turma-1',
        disciplina: 'Matemática',
        periodo: '2. BIMESTRE',
        status: 'PENDENTE',
      })
    );
  });

  it('deve impedir duplicidade de solicitação pendente para o mesmo período/disciplina', async () => {
    const mockSingle = vi.fn().mockResolvedValue({
      data: null,
      error: { code: '23505', message: 'duplicate key value violates unique constraint' },
    });
    mockSupabase.from.mockReturnValue({
      insert: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({ single: mockSingle }),
      }),
    });

    await expect(
      solicitarReaberturaPeriodo({
        turmaId: 'turma-1',
        disciplina: 'Matemática',
        periodo: '2. BIMESTRE',
        solicitanteId: 'user-prof-1',
        motivo: 'Segunda tentativa para o mesmo bimestre fechado.',
      })
    ).rejects.toThrow(/Já existe uma solicitação pendente/i);
  });

  it('deve aprovar solicitação com prazo válido e calcular reabertura ativa', async () => {
    const futuro = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    mockSupabase.rpc.mockResolvedValue({
      data: {
        id: 'sol-1',
        status: 'APROVADA',
        reaberto_ate: futuro,
        decidido_em: new Date().toISOString(),
      },
      error: null,
    });

    const res = await decidirSolicitacaoReabertura({
      solicitacaoId: 'sol-1',
      aprovar: true,
      horasValidade: 48,
    });

    expect(mockSupabase.rpc).toHaveBeenCalledWith('decidir_solicitacao_reabertura', {
      p_solicitacao_id: 'sol-1',
      p_aprovar: true,
      p_horas_validade: 48,
      p_observacao: null,
    });
    expect(res.status).toBe('APROVADA');
    expect(isReaberturaAtiva(res.reaberto_ate)).toBe(true);
    expect(formatarPrazoReabertura(res.reaberto_ate)).toMatch(/\d{2}\/\d{2} às \d{2}:\d{2}/);
  });

  it('deve travar automaticamente após expirar reaberto_ate (online e offline)', async () => {
    const expirado = new Date(Date.now() - 60_000).toISOString();
    const ativo = new Date(Date.now() + 60_000).toISOString();

    expect(isReaberturaAtiva(expirado)).toBe(false);
    expect(isReaberturaAtiva(ativo)).toBe(true);

    // 1. TurmaService.fetchFechamentos deve considerar fechado quando reaberto_ate expirou
    const rowsFechamentos = [
      { id: 'f1', bimestre: '1. BIMESTRE', status: 'FECHADO', disciplina: 'Matemática', reaberto_ate: expirado },
      { id: 'f2', bimestre: '2. BIMESTRE', status: 'FECHADO', disciplina: 'Matemática', reaberto_ate: ativo },
    ];
    const mockRange = vi.fn().mockImplementation(async (from: number, to: number) => ({
      data: rowsFechamentos.slice(from, to + 1),
      error: null,
    }));
    const mockOrder = vi.fn().mockReturnValue({ range: mockRange });
    mockSupabase.from.mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({ order: mockOrder }),
          order: mockOrder,
        }),
      }),
    });

    const map = await TurmaService.fetchFechamentos('turma-1', 'Matemática');
    expect(map['1. BIMESTRE']).toBe(true);
    expect(map['2. BIMESTRE']).toBeUndefined();

    // 2. offlineQueue.enqueue deve bloquear edição offline quando prazo local expirou
    mockLocalFechamentos.items = [
      {
        turma_id: 'turma-1',
        disciplina: 'Matemática',
        bimestre: '1. BIMESTRE',
        status: 'FECHADO',
        reaberto_ate: expirado,
      },
    ];

    await expect(
      enqueue('notas', 'UPSERT', {
        turma_id: 'turma-1',
        disciplina: 'Matemática',
        bimestre: '1. BIMESTRE',
        valor: 8,
      })
    ).rejects.toThrow(/expirado/i);
  });

  it('deve bloquear aprovação por professor quando RPC retornar erro de permissão', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: null,
      error: { message: 'Acesso negado: apenas gestão escolar ou rede pode decidir reaberturas.' },
    });

    await expect(
      decidirSolicitacaoReabertura({
        solicitacaoId: 'sol-1',
        aprovar: true,
        horasValidade: 24,
      })
    ).rejects.toMatchObject({
      message: expect.stringMatching(/Acesso negado/i),
    });
  });
});
