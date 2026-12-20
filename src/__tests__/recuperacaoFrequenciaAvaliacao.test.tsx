// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import FrequenciaTab from '../components/frequencia/FrequenciaTab';
import AvaliacoesTab from '../components/frequencia/AvaliacoesTab';
import type { Aluno, Avaliacao } from '../contexts/TurmaContext';

const mockUseTurma = vi.fn();

vi.mock('../contexts/TurmaContext', () => ({
  useTurma: () => mockUseTurma(),
}));

vi.mock('../components/common/Toast', () => ({
  useToast: () => ({
    showWarning: vi.fn(),
    showError: vi.fn(),
    showSuccess: vi.fn(),
    showInfo: vi.fn(),
  }),
}));

vi.mock('react-router-dom', () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

const turmaMock = {
  id: 'turma-1',
  ensino: 'Fundamental Anos Iniciais',
  fase: '1º Ano',
  componente: 'MATEMÁTICA',
  professor: 'Jackison N. Silva',
  escola: 'Escola Teste',
  turno: 'Tarde',
  metricas: {
    frequencia: 100,
    objetosMinistrados: 100,
    objetosPlanejados: 100,
    avaliacoesCadastradas: 4,
    avaliacoesPrevistas: 4,
    notasLancadas: 4,
    notasPrevistas: 4,
  },
  diasDeAula: [2, 3, 4, 5],
  tempos: ['1º TEMPO'],
};

const alunoAprovado: Aluno = {
  id: 'a-aprovado',
  nome: 'Gabriel Ferreira Mendes',
  matricula: '2026/0000045',
  freq: 'P',
  part: 'Presencial',
  notas: {},
};

const alunoRecuperacao: Aluno = {
  id: 'a-rec',
  nome: 'Isabela Carvalho Reis',
  matricula: '2026/0000048',
  freq: 'P',
  part: 'Presencial',
  notas: {},
};

const avaliacaoRecuperacao: Avaliacao = {
  id: 'av-rec-1',
  turmaId: 'turma-1',
  tipo: 'AV01',
  data: '2026-12-15',
  instrumento: 'AVALIACAO ESCRITA',
  objetos: [{ unidade: 'Números', objeto: 'Revisão final' }],
  bimestre: 'Recuperação',
  valorMaximo: 10,
};

describe('Frequência e Avaliações na Recuperação', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('FrequenciaTab exibe apenas os alunos filtrados em recuperação e atualiza o rodapé', () => {
    mockUseTurma.mockReturnValue({
      turmaAtiva: turmaMock,
      alunos: [alunoAprovado, alunoRecuperacao],
      salvarFrequencia: vi.fn(),
      buscarFrequencia: vi.fn(),
      removerFrequencia: vi.fn(),
      lancamentos: [],
    });

    render(
      <FrequenciaTab
        selectedDate="2026-12-15"
        tempoAula="1º TEMPO"
        setTempoAula={vi.fn()}
        disponiveisTempos={['1º TEMPO']}
        alunosFiltrados={[alunoRecuperacao]}
        isRecuperacao={true}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Efetuar Lançamento/i }));

    expect(screen.getByText('Isabela Carvalho Reis')).toBeDefined();
    expect(screen.queryByText('Gabriel Ferreira Mendes')).toBeNull();
    expect(screen.getByText('Total em recuperação: 1 aluno')).toBeDefined();
  });

  it('AvaliacoesTab exibe apenas alunos em recuperação no lançamento de notas da Recuperação', () => {
    mockUseTurma.mockReturnValue({
      turmaAtiva: turmaMock,
      alunos: [alunoAprovado, alunoRecuperacao],
      avaliacoes: [avaliacaoRecuperacao],
      conteudos: [],
      loading: false,
      salvarAvaliacao: vi.fn(),
      removerAvaliacao: vi.fn(),
      salvarNotas: vi.fn(),
      carregarFaltasDaData: vi.fn(),
      faltasPorData: {},
      atestadosPorData: {},
    });

    render(
      <AvaliacoesTab
        selectedDate="2026-12-15"
        alunosFiltrados={[alunoRecuperacao]}
        isRecuperacao={true}
      />,
    );

    expect(screen.getByText(/apenas 1 aluno com total abaixo de 50,00 pontos/i)).toBeDefined();

    const botoesNotas = screen.getAllByRole('button', { name: /Lançar Notas|Notas/i });
    fireEvent.click(botoesNotas[0]);

    expect(screen.getByText('Isabela Carvalho Reis')).toBeDefined();
    expect(screen.queryByText('Gabriel Ferreira Mendes')).toBeNull();
  });
});
