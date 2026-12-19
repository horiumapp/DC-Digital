// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import BoletimDocumento from '../components/boletim/BoletimDocumento';
import ParecerDescritivoTab from '../components/frequencia/ParecerDescritivoTab';
import { exigeNotaNumerica, obterRegraDaTurma } from '../utils/regrasEnsino';

const mockUseTurma = vi.fn();
const mockListarPareceres = vi.fn(async (..._args: unknown[]) => []);
const mockSalvarParecer = vi.fn(async (..._args: unknown[]) => ({}));

vi.mock('../contexts/TurmaContext', () => ({
  useTurma: () => mockUseTurma(),
}));

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'prof-1', name: 'Prof. Infantil', role: 'PROFESSOR' } }),
}));

vi.mock('../components/common/Toast', () => ({
  useToast: () => ({
    showSuccess: vi.fn(),
    showError: vi.fn(),
    showWarning: vi.fn(),
    showInfo: vi.fn(),
  }),
}));

vi.mock('../services/parecerService', () => ({
  CAMPOS_EXPERIENCIA_BNCC: [
    'O eu, o outro e o nós',
    'Corpo, gestos e movimentos',
    'Traços, sons, cores e formas',
    'Escuta, fala, pensamento e imaginação',
    'Espaços, tempos, quantidades, relações e transformações',
  ],
  listarPareceresTurma: (...args: unknown[]) => mockListarPareceres(...args),
  salvarParecerDescritivo: (...args: unknown[]) => mockSalvarParecer(...args),
}));

describe('Parecer Descritivo — Educação Infantil', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('distingue etapas por parecer (Creche/Pré-escola) de etapas por nota (Fundamental/EJA)', () => {
    expect(exigeNotaNumerica(obterRegraDaTurma({ etapa_id: 'CRECHE', modalidade_id: 'REGULAR' }))).toBe(false);
    expect(exigeNotaNumerica(obterRegraDaTurma({ etapa_id: 'PRE_ESCOLA', modalidade_id: 'REGULAR' }))).toBe(false);
    expect(exigeNotaNumerica(obterRegraDaTurma({ etapa_id: 'FUNDAMENTAL_I', modalidade_id: 'REGULAR' }))).toBe(true);
    expect(exigeNotaNumerica(obterRegraDaTurma({ etapa_id: 'FUNDAMENTAL_I', modalidade_id: 'EJA' }))).toBe(true);
  });

  it('renderiza ParecerDescritivoTab com os 5 Campos de Experiência da BNCC', () => {
    mockUseTurma.mockReturnValue({
      turmaAtiva: {
        id: 'turma-pre-1',
        ensino: 'Pré-escola',
        fase: 'Pré II',
        componente: 'GERAL',
        etapa_id: 'PRE_ESCOLA',
        modalidade_id: 'REGULAR',
      },
      alunos: [{ id: 'a1', nome: 'Lucas Silva', matricula: '1', freq: 'P', part: 'S' }],
    });

    render(<ParecerDescritivoTab selectedDate="2026-04-10" />);

    expect(screen.getByText('O eu, o outro e o nós')).toBeDefined();
    expect(screen.getByText('Corpo, gestos e movimentos')).toBeDefined();
    expect(screen.getByText('Traços, sons, cores e formas')).toBeDefined();
    expect(screen.getByText('Escuta, fala, pensamento e imaginação')).toBeDefined();
    expect(screen.getByText('Espaços, tempos, quantidades, relações e transformações')).toBeDefined();
    expect(screen.getByLabelText(/Parecer descritivo/i)).toBeDefined();
  });

  it('BoletimDocumento exibe Relatório de Acompanhamento sem nota/aprovação para Pré-escola e Creche', () => {
    render(
      <BoletimDocumento
        alunoData={{
          id: 'a1',
          nome: 'LUCAS SILVA',
          escola_nome: 'Creche Municipal',
          escola_inep: '123',
          escola_diretor: 'Diretora',
          escola_endereco: 'Rua A',
          turma_nome: 'Pré II A',
          turma_turno: 'Manhã',
          turma_ano: '2026',
          matricula: '001',
          data_nascimento: '01/01/2021',
          nome_responsavel: 'Maria',
          endereco: 'Rua A',
          sexo: 'M',
          numero_aluno: 1,
          ensino_modalidade: 'Educação Infantil',
        }}
        notas={[]}
        frequencias={[{ data: '2026-03-10', disciplina: 'GERAL', status: 'P', participacao: 'Presencial' }]}
        pareceres={[
          {
            periodo: '1º Bimestre',
            texto_parecer: 'Participa com entusiasmo das rodas de conversa e brincadeiras.',
            campos_experiencia: ['O eu, o outro e o nós'],
          },
        ]}
      />,
    );

    expect(screen.getByText(/Relatório de Acompanhamento \/ Parecer Descritivo/i)).toBeDefined();
    expect(screen.getByText(/Participa com entusiasmo das rodas de conversa/i)).toBeDefined();
    expect(screen.queryByText(/Total Final/i)).toBeNull();
    expect(screen.queryByText(/APROVADO|REPROVADO/i)).toBeNull();
  });
});
