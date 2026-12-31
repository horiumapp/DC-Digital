// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { AnoLetivoProvider, useAnoLetivo, ANO_LETIVO_STORAGE_KEY } from '../contexts/AnoLetivoContext';
import SchoolIdentity from '../components/common/SchoolIdentity';
import { usuarioPodeEditarAnoEncerrado } from '../services/anoLetivoService';

const mockSincronizarAnos = vi.fn();

vi.mock('../services/anoLetivoService', async () => {
  const actual = await vi.importActual<typeof import('../services/anoLetivoService')>('../services/anoLetivoService');
  return {
    ...actual,
    sincronizarAnosLetivos: () => mockSincronizarAnos(),
  };
});

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    }),
  },
}));

function ConsumerTest() {
  const { anosDisponiveis, anoSelecionado, anoAtivo, ehAnoEncerrado, podeEditarAnoAtual, selecionarAno } = useAnoLetivo();
  return (
    <div>
      <span data-testid="ano-selecionado">{anoSelecionado}</span>
      <span data-testid="ano-ativo">{anoAtivo}</span>
      <span data-testid="eh-encerrado">{String(ehAnoEncerrado)}</span>
      <span data-testid="pode-admin">{String(podeEditarAnoAtual('ADMIN'))}</span>
      <span data-testid="pode-secretario">{String(podeEditarAnoAtual('SECRETARIO'))}</span>
      <span data-testid="pode-professor">{String(podeEditarAnoAtual('PROFESSOR'))}</span>
      <span data-testid="total-anos">{anosDisponiveis.length}</span>
      <button type="button" onClick={() => selecionarAno('2026')}>
        Ir para 2026
      </button>
      <button type="button" onClick={() => selecionarAno('2027')}>
        Ir para 2027
      </button>
    </div>
  );
}

describe('AnoLetivoContext e Seletor Global de Ano Letivo', () => {
  beforeEach(() => {
    sessionStorage.clear();
    mockSincronizarAnos.mockResolvedValue([
      { ano: '2027', status: 'ABERTO', encerrado_em: null, perfis_edicao_liberada: [] },
      { ano: '2026', status: 'ENCERRADO', encerrado_em: '2026-12-31T23:59:59Z', perfis_edicao_liberada: ['SECRETARIO'] },
    ]);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('seleciona o ano ATIVO por padrão e ativa modo somente leitura ao trocar para ano ENCERRADO', async () => {
    render(
      <AnoLetivoProvider>
        <ConsumerTest />
      </AnoLetivoProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('total-anos').textContent).toBe('2');
    });

    expect(screen.getByTestId('ano-selecionado').textContent).toBe('2027');
    expect(screen.getByTestId('ano-ativo').textContent).toBe('2027');
    expect(screen.getByTestId('eh-encerrado').textContent).toBe('false');

    fireEvent.click(screen.getByText('Ir para 2026'));

    expect(screen.getByTestId('ano-selecionado').textContent).toBe('2026');
    expect(screen.getByTestId('eh-encerrado').textContent).toBe('true');
    expect(screen.getByTestId('pode-admin').textContent).toBe('true');
    expect(screen.getByTestId('pode-secretario').textContent).toBe('true');
    expect(screen.getByTestId('pode-professor').textContent).toBe('false');
    expect(sessionStorage.getItem(ANO_LETIVO_STORAGE_KEY)).toBe('2026');
  });

  it('usuarioPodeEditarAnoEncerrado sempre libera ADMIN e respeita perfis habilitados', () => {
    expect(usuarioPodeEditarAnoEncerrado('ADMIN', [])).toBe(true);
    expect(usuarioPodeEditarAnoEncerrado('SECRETARIO', ['SECRETARIO', 'GESTOR'])).toBe(true);
    expect(usuarioPodeEditarAnoEncerrado('PROFESSOR', ['SECRETARIO', 'GESTOR'])).toBe(false);
    expect(usuarioPodeEditarAnoEncerrado(null, ['ADMIN'])).toBe(false);
  });

  it('SchoolIdentity renderiza seletor de ano letivo e dispara onChangeYear', () => {
    const onChangeYear = vi.fn();
    render(
      <SchoolIdentity
        name="Escola Teste"
        year={2027}
        anosDisponiveis={[
          { ano: '2027', status: 'ABERTO' },
          { ano: '2026', status: 'ENCERRADO' },
        ]}
        onChangeYear={onChangeYear}
        isClosedYear={false}
      />
    );

    const select = screen.getByLabelText('Selecionar ano letivo') as HTMLSelectElement;
    expect(select.value).toBe('2027');
    expect(screen.getByText('2026 (Encerrado)')).toBeTruthy();

    fireEvent.change(select, { target: { value: '2026' } });
    expect(onChangeYear).toHaveBeenCalledWith('2026');
  });
});
