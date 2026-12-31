// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import ObjetoConhecimentoTab from '../components/frequencia/ObjetoConhecimentoTab';

const mockNavigate = vi.fn();
const mockSalvarConteudo = vi.fn();
const mockBuscarConteudo = vi.fn();
const mockRemoverConteudo = vi.fn();
const mockSetTempoAula = vi.fn();
const mockShowWarning = vi.fn();

vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock('../components/common/Toast', () => ({
  useToast: () => ({
    showSuccess: vi.fn(),
    showError: vi.fn(),
    showWarning: mockShowWarning,
    showInfo: vi.fn(),
  }),
}));

vi.mock('../hooks/useCaptcha', () => ({
  useCaptcha: () => ({
    generatedCaptcha: '1234',
    captchaInput: '1234',
    setCaptchaInput: vi.fn(),
    captchaError: null,
    generateNewCaptcha: vi.fn(),
    validateCaptcha: () => true,
  }),
}));

vi.mock('../components/common/Captcha', () => ({
  default: () => <div data-testid="captcha-component" />,
}));

vi.mock('../services/offlineStorage', () => ({
  cacheCurriculo: vi.fn(),
  getCachedCurriculo: vi.fn().mockResolvedValue([]),
}));

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        ilike: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
      }),
    }),
  },
}));

let mockLancamentos: Array<{ turmaId?: string | number; data: string; tipo: string; tempo: string }> = [];

vi.mock('../contexts/TurmaContext', () => ({
  useTurma: () => ({
    registrarLancamento: vi.fn(),
    removerLancamento: vi.fn(),
    salvarConteudo: mockSalvarConteudo,
    buscarConteudo: mockBuscarConteudo,
    removerConteudo: mockRemoverConteudo,
    lancamentos: mockLancamentos,
  }),
}));

describe('ObjetoConhecimentoTab - Fluxo de tempos e navegação ao salvar', () => {
  const turmaMock = {
    id: 'turma-1',
    nome: '1º Ano A',
    ensino: 'Ensino Fundamental',
    fase: '1º Ano',
    componente: 'Matemática',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockLancamentos = [];
    mockSalvarConteudo.mockResolvedValue(true);
    mockBuscarConteudo.mockResolvedValue(null);
  });

  afterEach(() => {
    cleanup();
  });

  it('bloqueia adicionar conteúdo quando a frequência do tempo ainda não foi lançada', () => {
    render(
      <ObjetoConhecimentoTab
        turmaAtiva={turmaMock}
        selectedDate="2026-04-30"
        tempoAula="3º TEMPO"
        setTempoAula={mockSetTempoAula}
        disponiveisTempos={['3º TEMPO', '4º TEMPO']}
      />
    );

    expect(screen.getByText(/ainda não foi lançada/i)).toBeTruthy();
    const btnAdicionar = screen.getByText(/Adicionar Conteúdo/i).closest('button');
    expect(btnAdicionar?.hasAttribute('disabled')).toBe(true);
    fireEvent.click(btnAdicionar!);
    expect(screen.queryByPlaceholderText(/Digite o conteúdo ministrado/i)).toBeNull();
  });

  it('quando há 2 tempos e a replicação está ativa (padrão), deve salvar todos os tempos e concluir o dia', async () => {
    const mockOnDiaSemPendencia = vi.fn();
    mockLancamentos = [
      { turmaId: 'turma-1', data: '2026-04-30', tipo: 'frequencia', tempo: '3º TEMPO' },
      { turmaId: 'turma-1', data: '2026-04-30', tipo: 'frequencia', tempo: '4º TEMPO' },
    ];

    render(
      <ObjetoConhecimentoTab
        turmaAtiva={turmaMock}
        selectedDate="2026-04-30"
        tempoAula="3º TEMPO"
        setTempoAula={mockSetTempoAula}
        disponiveisTempos={['3º TEMPO', '4º TEMPO']}
        onDiaSemPendencia={mockOnDiaSemPendencia}
      />
    );

    const btnAdicionar = screen.getByText(/Adicionar Conteúdo/i);
    fireEvent.click(btnAdicionar);

    const inputConteudo = screen.getByPlaceholderText(/Digite o conteúdo ministrado/i);
    fireEvent.change(inputConteudo, { target: { value: 'Frações e decimais' } });

    const btnSalvar = screen.getByText(/Confirmar e Gravar em Todos os 2 Tempos/i);
    fireEvent.click(btnSalvar);

    await waitFor(() => {
      expect(mockSalvarConteudo).toHaveBeenCalledTimes(2);
    });
    expect(mockSalvarConteudo).toHaveBeenNthCalledWith(1, expect.objectContaining({ tempo: '3º TEMPO' }));
    expect(mockSalvarConteudo).toHaveBeenNthCalledWith(2, expect.objectContaining({ tempo: '4º TEMPO' }));
    expect(mockOnDiaSemPendencia).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('quando há 2 tempos com replicação ativa e sem onDiaSemPendencia, deve salvar todos os tempos e voltar direto para o diário na data preenchida', async () => {
    mockLancamentos = [
      { turmaId: 'turma-1', data: '2026-04-30', tipo: 'frequencia', tempo: '3º TEMPO' },
      { turmaId: 'turma-1', data: '2026-04-30', tipo: 'frequencia', tempo: '4º TEMPO' },
    ];

    render(
      <ObjetoConhecimentoTab
        turmaAtiva={turmaMock}
        selectedDate="2026-04-30"
        tempoAula="3º TEMPO"
        setTempoAula={mockSetTempoAula}
        disponiveisTempos={['3º TEMPO', '4º TEMPO']}
      />
    );

    const btnAdicionar = screen.getByText(/Adicionar Conteúdo/i);
    fireEvent.click(btnAdicionar);

    const inputConteudo = screen.getByPlaceholderText(/Digite o conteúdo ministrado/i);
    fireEvent.change(inputConteudo, { target: { value: 'Frações e decimais' } });

    const btnSalvar = screen.getByText(/Confirmar e Gravar em Todos os 2 Tempos/i);
    fireEvent.click(btnSalvar);

    await waitFor(() => {
      expect(mockSalvarConteudo).toHaveBeenCalledTimes(2);
    });
    expect(mockNavigate).toHaveBeenCalledWith('/diario?date=2026-04-30&turmaId=turma-1');
  });

  it('quando o professor desmarca a replicação e há 2 tempos, deve salvar apenas o tempo atual e avançar para o próximo', async () => {
    mockLancamentos = [
      { turmaId: 'turma-1', data: '2026-04-30', tipo: 'frequencia', tempo: '3º TEMPO' },
      { turmaId: 'turma-1', data: '2026-04-30', tipo: 'frequencia', tempo: '4º TEMPO' },
    ];

    render(
      <ObjetoConhecimentoTab
        turmaAtiva={turmaMock}
        selectedDate="2026-04-30"
        tempoAula="3º TEMPO"
        setTempoAula={mockSetTempoAula}
        disponiveisTempos={['3º TEMPO', '4º TEMPO']}
      />
    );

    const btnAdicionar = screen.getByText(/Adicionar Conteúdo/i);
    fireEvent.click(btnAdicionar);

    const checkbox = screen.getByRole('checkbox');
    fireEvent.click(checkbox);

    const inputConteudo = screen.getByPlaceholderText(/Digite o conteúdo ministrado/i);
    fireEvent.change(inputConteudo, { target: { value: 'Frações e decimais' } });

    const btnSalvar = screen.getByText(/Confirmar e Gravar Conteúdo Ministrado/i);
    fireEvent.click(btnSalvar);

    await waitFor(() => {
      expect(mockSalvarConteudo).toHaveBeenCalledTimes(1);
    });

    expect(mockSetTempoAula).toHaveBeenCalledWith('4º TEMPO');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('quando o último tempo pendente é salvo, deve redirecionar para o diário', async () => {
    mockLancamentos = [
      { turmaId: 'turma-1', data: '2026-04-30', tipo: 'frequencia', tempo: '3º TEMPO' },
      { turmaId: 'turma-1', data: '2026-04-30', tipo: 'frequencia', tempo: '4º TEMPO' },
      { turmaId: 'turma-1', data: '2026-04-30', tipo: 'conteudo', tempo: '3º TEMPO' },
    ];

    render(
      <ObjetoConhecimentoTab
        turmaAtiva={turmaMock}
        selectedDate="2026-04-30"
        tempoAula="4º TEMPO"
        setTempoAula={mockSetTempoAula}
        disponiveisTempos={['3º TEMPO', '4º TEMPO']}
      />
    );

    const btnAdicionar = screen.getByText(/Adicionar Conteúdo/i);
    fireEvent.click(btnAdicionar);

    const checkbox = screen.getByRole('checkbox');
    fireEvent.click(checkbox);

    const inputConteudo = screen.getByPlaceholderText(/Digite o conteúdo ministrado/i);
    fireEvent.change(inputConteudo, { target: { value: 'Resolução de problemas' } });

    const btnSalvar = screen.getByText(/Confirmar e Gravar Conteúdo Ministrado/i);
    fireEvent.click(btnSalvar);

    await waitFor(() => {
      expect(mockSalvarConteudo).toHaveBeenCalledTimes(1);
    });

    expect(mockNavigate).toHaveBeenCalledWith('/diario?date=2026-04-30&turmaId=turma-1');
  });

  it('quando há apenas 1 tempo no dia e é salvo, deve redirecionar para o diário', async () => {
    mockLancamentos = [
      { turmaId: 'turma-1', data: '2026-04-30', tipo: 'frequencia', tempo: '1º TEMPO' },
    ];

    render(
      <ObjetoConhecimentoTab
        turmaAtiva={turmaMock}
        selectedDate="2026-04-30"
        tempoAula="1º TEMPO"
        setTempoAula={mockSetTempoAula}
        disponiveisTempos={['1º TEMPO']}
      />
    );

    // Clicar em + Adicionar Conteúdo
    const btnAdicionar = screen.getByText(/Adicionar Conteúdo/i);
    fireEvent.click(btnAdicionar);

    // Digitar conteúdo
    const inputConteudo = screen.getByPlaceholderText(/Digite o conteúdo ministrado/i);
    fireEvent.change(inputConteudo, { target: { value: 'Números naturais' } });

    // Clicar em Confirmar e Gravar
    const btnSalvar = screen.getByText(/Confirmar e Gravar Conteúdo Ministrado/i);
    fireEvent.click(btnSalvar);

    await waitFor(() => {
      expect(mockSalvarConteudo).toHaveBeenCalledTimes(1);
    });

    // Sem outros tempos pendentes, redireciona para o diário
    expect(mockNavigate).toHaveBeenCalledWith('/diario?date=2026-04-30&turmaId=turma-1');
  });
});
