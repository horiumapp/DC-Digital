import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockFrom } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  supabase: { from: mockFrom },
}));

import {
  validarRedeEnsinoInput,
  listarRedesEnsino,
  criarRedeEnsino,
  alterarStatusRedeEnsino,
} from '../services/redesEnsinoService';

describe('redesEnsinoService (FASE 1 — multi-tenant)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('valida campos obrigatórios, UF e código IBGE', () => {
    expect(validarRedeEnsinoInput({ nome: 'A', municipio: 'Belém', uf: 'PA' })).toContain('nome');
    expect(validarRedeEnsinoInput({ nome: 'SEMED', municipio: 'B', uf: 'PA' })).toContain('município');
    expect(validarRedeEnsinoInput({ nome: 'SEMED', municipio: 'Belém', uf: 'PAR' })).toContain('UF');
    expect(validarRedeEnsinoInput({ nome: 'SEMED', municipio: 'Belém', uf: 'PA', codigo_ibge: '123' })).toContain('IBGE');
    expect(validarRedeEnsinoInput({ nome: 'SEMED Belém', municipio: 'Belém', uf: 'pa', codigo_ibge: '1501402' })).toBeNull();
  });

  it('normaliza payload ao criar uma rede de ensino', async () => {
    const fakeRede = {
      id: 'rede-1',
      nome: 'SEMED Belém',
      municipio: 'Belém',
      uf: 'PA',
      codigo_ibge: '1501402',
      cnpj: null,
      ativa: true,
      created_at: '2026-12-20T00:00:00Z',
      updated_at: '2026-12-20T00:00:00Z',
    };
    const single = vi.fn().mockResolvedValue({ data: fakeRede, error: null });
    const select = vi.fn().mockReturnValue({ single });
    const insert = vi.fn().mockReturnValue({ select });
    mockFrom.mockReturnValue({ insert });

    const created = await criarRedeEnsino({
      nome: '  SEMED Belém  ',
      municipio: '  Belém ',
      uf: 'pa',
      codigo_ibge: '1501402',
    });

    expect(mockFrom).toHaveBeenCalledWith('redes_ensino');
    expect(insert).toHaveBeenCalledWith([
      {
        nome: 'SEMED Belém',
        municipio: 'Belém',
        uf: 'PA',
        codigo_ibge: '1501402',
        cnpj: null,
        ativa: true,
      },
    ]);
    expect(created).toEqual(fakeRede);
  });

  it('rejeita criação inválida sem chamar o Supabase', async () => {
    await expect(
      criarRedeEnsino({ nome: 'X', municipio: 'Belém', uf: 'PA' }),
    ).rejects.toThrow();
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('lista redes com filtro opcional apenasAtivas', async () => {
    const eq = vi.fn().mockResolvedValue({ data: [], error: null });
    const orderNome = vi.fn().mockReturnValue({ eq });
    const orderMun = vi.fn().mockReturnValue({ order: orderNome });
    const orderUf = vi.fn().mockReturnValue({ order: orderMun });
    const select = vi.fn().mockReturnValue({ order: orderUf });
    mockFrom.mockReturnValue({ select });

    await listarRedesEnsino({ apenasAtivas: true });
    expect(eq).toHaveBeenCalledWith('ativa', true);
  });

  it('altera status ativo/inativo de uma rede', async () => {
    const single = vi.fn().mockResolvedValue({ data: { id: 'rede-1', ativa: false }, error: null });
    const select = vi.fn().mockReturnValue({ single });
    const eq = vi.fn().mockReturnValue({ select });
    const update = vi.fn().mockReturnValue({ eq });
    mockFrom.mockReturnValue({ update });

    const updated = await alterarStatusRedeEnsino('rede-1', false);
    expect(update).toHaveBeenCalledWith({ ativa: false });
    expect(eq).toHaveBeenCalledWith('id', 'rede-1');
    expect(updated.ativa).toBe(false);
  });
});
