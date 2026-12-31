// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import AvaliacoesTab from '../components/frequencia/AvaliacoesTab';
import ViradaAnoLetivo from '../pages/administracao/ViradaAnoLetivo';
import { carregarDiagnosticoVirada, sugerirProximaTurma } from '../services/anoLetivoService';

const mockUseAuth = vi.fn();
const mockUseTurma = vi.fn();

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('../contexts/TurmaContext', () => ({
  useTurma: () => mockUseTurma(),
}));

vi.mock('../components/common/Toast', () => ({
  useToast: () => ({
    showSuccess: vi.fn(),
    showError: vi.fn(),
    showWarning: vi.fn(),
    showInfo: vi.fn(),
  }),
}));

vi.mock('react-router-dom', () => ({
  Navigate: ({ to }: { to: string }) => <div data-testid="redirect">{to}</div>,
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock('../services/turmaService', () => ({
  fetchEscolasAtivasRelatorio: vi.fn(async () => []),
}));

vi.mock('../services/offlineStorage', () => ({
  cacheCurriculo: vi.fn(async () => {}),
  getCachedCurriculo: vi.fn(async () => []),
}));

vi.mock('../services/anoLetivoService', async () => {
  const actual = await vi.importActual<typeof import('../services/anoLetivoService')>('../services/anoLetivoService');
  return {
    ...actual,
    carregarDiagnosticoVirada: vi.fn(async () => ({ turmas: [], alunos: [], pendencias: [] })),
    executarViradaAnoLetivo: vi.fn(async () => ({ ok: true, bloqueado_por_pendencias: false, turmas_criadas: 1 })),
  };
});

describe('Virada de Ano Letivo e Modo Somente Leitura', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('sugere próxima turma corretamente e identifica concluintes (9º Ano)', () => {
    expect(sugerirProximaTurma('1º Ano A')).toEqual({ nomeDestino: '2º Ano A', concluinte: false });
    expect(sugerirProximaTurma('8º Ano B')).toEqual({ nomeDestino: '9º Ano B', concluinte: false });
    expect(sugerirProximaTurma('9º Ano Único')).toEqual({ nomeDestino: '9º Ano Único', concluinte: true });
  });

  it('bloqueia acesso de PROFESSOR ao assistente de virada e permite ADMIN/GESTOR_SEMEC', () => {
    mockUseAuth.mockReturnValue({ user: { id: 'u1', role: 'PROFESSOR', name: 'Prof' } });
    render(<ViradaAnoLetivo />);
    expect(screen.getByTestId('redirect').textContent).toBe('/administracao');

    cleanup();
    mockUseAuth.mockReturnValue({ user: { id: 'u2', role: 'GESTOR_SEMEC', name: 'SEMEC' } });
    render(<ViradaAnoLetivo />);
    expect(screen.getByText(/Assistente de Encerramento e Virada de Ano Letivo/i)).toBeDefined();
  });

  it('exibe aviso de modo somente leitura em AvaliacoesTab quando o ano letivo está encerrado', () => {
    mockUseTurma.mockReturnValue({
      turmaAtiva: { id: 't1', ensino: 'Ensino Fundamental', fase: '1º Ano', componente: 'MATEMÁTICA' },
      alunos: [],
      avaliacoes: [],
      conteudos: [],
      loading: false,
      salvarAvaliacao: vi.fn(),
      removerAvaliacao: vi.fn(),
      salvarNotas: vi.fn(),
      carregarFaltasDaData: vi.fn(),
      faltasPorData: {},
      atestadosPorData: {},
    });

    render(<AvaliacoesTab selectedDate="2026-04-10" disabled={true} anoEncerrado={true} />);
    expect(screen.getByText(/Ano letivo encerrado — modo somente leitura/i)).toBeDefined();
  });

  it('migration SQL protege anos encerrados com triggers, idempotência e permissão ADMIN/GESTOR_SEMEC', () => {
    const sql = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261219030000_virada_ano_letivo.sql'),
      'utf8',
    );
    expect(sql).toContain('ano_letivo_esta_encerrado');
    expect(sql).toContain('Ano letivo encerrado: registros em modo somente leitura.');
    expect(sql).toContain('trg_bloquear_ano_encerrado_frequencias');
    expect(sql).toContain('trg_bloquear_ano_encerrado_notas');
    expect(sql).toContain('trg_bloquear_ano_encerrado_fechamentos');
    expect(sql).toContain('executar_virada_ano_letivo');
    expect(sql).toContain("IN ('ADMIN', 'GESTOR_SEMEC')");
  });

  it('exibe escola, diretor, professor e bloqueia encerramento quando há pendências de notas ou aparata', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'u2', role: 'ADMIN', name: 'Admin' } });
    vi.mocked(carregarDiagnosticoVirada).mockResolvedValueOnce({
      turmas: [
        {
          id: 't1',
          nome: '5º Ano A',
          turno: 'Manhã',
          ano_letivo: '2026',
          escola_id: 'e1',
          escola_nome: 'E.M. Francisca Gomes Mendes',
          total_alunos: 20,
        },
      ],
      alunos: [],
      pendencias: [
        {
          turma_id: 't1',
          turma_nome: '5º Ano A',
          escola_id: 'e1',
          escola_nome: 'E.M. Francisca Gomes Mendes',
          diretor_nome: 'Francisco Lopes de Oliveira',
          professor_nome: 'Maria Silva',
          disciplina: 'HISTÓRIA',
          bimestre: '4º Bimestre',
          status: 'PENDENTE',
          tipo: 'SEM_NOTAS',
          detalhe: 'Sem notas lançadas no bimestre',
        },
      ],
    });

    render(<ViradaAnoLetivo />);

    await waitFor(() => {
      expect(screen.getByText('E.M. Francisca Gomes Mendes')).toBeDefined();
    });
    expect(screen.getByText(/Francisco Lopes de Oliveira/i)).toBeDefined();
    expect(screen.getByText('Maria Silva')).toBeDefined();
    expect(screen.getByText('Sem notas lançadas no bimestre')).toBeDefined();

    fireEvent.click(screen.getByText('Etapa 4'));
    const btnEncerrar = screen.getByRole('button', { name: /Encerrar 2026 e gerar 2027/i }) as HTMLButtonElement;
    expect(btnEncerrar.disabled).toBe(true);
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
