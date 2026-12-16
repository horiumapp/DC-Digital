// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import Diario from '../pages/Diario';
import CalendarWidget from '../components/common/CalendarWidget';
import { calcularNotaRecuperacaoFinal, listarAlunosEmRecuperacao } from '../utils/recuperacaoPeriodo';
import type { Aluno, Avaliacao } from '../contexts/TurmaContext';

const mockUseTurma = vi.fn();

vi.mock('../contexts/TurmaContext', () => ({
  useTurma: () => mockUseTurma(),
}));

vi.mock('../contexts/OfflineContext', () => ({
  useOffline: () => ({
    isOnline: true,
    connectionState: 'ONLINE',
    pendingCount: 0,
  }),
}));

vi.mock('../services/feriados', () => ({
  carregarFeriados: vi.fn(async () => []),
  mapaFeriados: () => ({}),
}));

vi.mock('../hooks/useTurmaProgress', () => ({
  useTurmaProgress: () => ({
    pFreq: 100,
    pObj: 100,
    pAvaliacoes: 100,
    pNotas: 100,
    freqLancadas: 10,
    conteudoLancados: 10,
    totalEsperado: 10,
    barColor: () => 'bg-emerald-500',
  }),
}));

vi.mock('react-router-dom', () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
  useNavigate: () => vi.fn(),
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
}));

const turmaMock = {
  id: 'turma-1',
  ensino: 'Fundamental Anos Iniciais',
  fase: '1º A',
  componente: 'MATEMÁTICA',
  professor: 'Professor Teste',
  escola: 'Escola Teste',
  turno: 'Manhã',
  metricas: {
    frequencia: 100,
    objetosMinistrados: 100,
    objetosPlanejados: 100,
    avaliacoesCadastradas: 4,
    avaliacoesPrevistas: 4,
    notasLancadas: 4,
    notasPrevistas: 4,
  },
  diasDeAula: [1, 2, 3, 4, 5],
  tempos: ['1º TEMPO'],
};

const avaliacoesBimestrais: Avaliacao[] = [
  { id: 'av1', turmaId: 'turma-1', tipo: 'Prova', data: '2026-03-10', instrumento: 'Prova', objetos: [], bimestre: '1º Bimestre', valorMaximo: 20 },
  { id: 'av2', turmaId: 'turma-1', tipo: 'Prova', data: '2026-06-10', instrumento: 'Prova', objetos: [], bimestre: '2º Bimestre', valorMaximo: 20 },
  { id: 'av3', turmaId: 'turma-1', tipo: 'Prova', data: '2026-09-10', instrumento: 'Prova', objetos: [], bimestre: '3º Bimestre', valorMaximo: 30 },
  { id: 'av4', turmaId: 'turma-1', tipo: 'Prova', data: '2026-11-10', instrumento: 'Prova', objetos: [], bimestre: '4º Bimestre', valorMaximo: 30 },
  { id: 'rp4', turmaId: 'turma-1', tipo: 'RP', data: '2026-11-20', instrumento: 'RP', objetos: [], bimestre: '4º Bimestre', valorMaximo: 30, parent_id: 'av4' },
];

describe('Diario - Período de Recuperação', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('identifica apenas alunos com total anual abaixo de 50,00 pontos (considerando RP/2CH)', () => {
    const alunos: Aluno[] = [
      { id: 'a1', nome: 'Abaixo de 50', matricula: '1', freq: 'P', part: 'S', notas: { av1: '10', av2: '10', av3: '15', av4: '14,5' } }, // 49.5
      { id: 'a2', nome: 'Exato 50', matricula: '2', freq: 'P', part: 'S', notas: { av1: '10', av2: '10', av3: '15', av4: '15' } }, // 50.0
      { id: 'a3', nome: 'Recuperado via RP', matricula: '3', freq: 'P', part: 'S', notas: { av1: '10', av2: '10', av3: '15', av4: '5', rp4: '16' } }, // 51.0
    ];

    expect(listarAlunosEmRecuperacao(alunos, [], 'turma-1', '2026-12-14')).toEqual([]);
    expect(
      listarAlunosEmRecuperacao(
        [{ id: 'a0', nome: 'Sem Notas', matricula: '0', freq: 'P', part: 'S', notas: {} }],
        avaliacoesBimestrais,
        'turma-1',
        '2026-12-14',
      ),
    ).toEqual([]);

    const emRec = listarAlunosEmRecuperacao(alunos, avaliacoesBimestrais, 'turma-1', '2026-12-14');
    expect(emRec.map((a) => a.id)).toEqual(['a1']);
  });

  it('não exibe Recuperação antes do início do período (14/12), mesmo com aluno abaixo de 50,00', () => {
    vi.setSystemTime(new Date(2026, 11, 14, 12, 0, 0)); // 14/12/2026
    mockUseTurma.mockReturnValue({
      turmaAtiva: turmaMock,
      lancamentos: [],
      avaliacoes: avaliacoesBimestrais,
      alunos: [
        { id: 'a1', nome: 'Abaixo', matricula: '1', freq: 'P', part: 'S', notas: { av1: '10', av2: '10', av3: '10', av4: '10' } },
      ],
      horarioTurma: [{ dia_semana: 2, tempo_ordem: 1 }],
      fechamentos: { '1. BIMESTRE': true, '2. BIMESTRE': true, '3. BIMESTRE': true, '4. BIMESTRE': false },
      verificarPeriodoFechado: (id: string) => id !== '4. BIMESTRE',
      loading: false,
    });

    render(<Diario />);
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    const values = Array.from(select.options).map((o) => o.value);
    expect(values).not.toContain('RECUPERAÇÃO');
  });

  it('não exibe Recuperação a partir de 15/12 quando todos os alunos têm total >= 50,00', () => {
    vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0)); // 16/12/2026
    mockUseTurma.mockReturnValue({
      turmaAtiva: turmaMock,
      lancamentos: [],
      avaliacoes: avaliacoesBimestrais,
      alunos: [
        { id: 'a2', nome: 'Aprovado', matricula: '2', freq: 'P', part: 'S', notas: { av1: '10', av2: '10', av3: '15', av4: '15' } },
      ],
      horarioTurma: [{ dia_semana: 2, tempo_ordem: 1 }],
      fechamentos: { '1. BIMESTRE': true, '2. BIMESTRE': true, '3. BIMESTRE': true, '4. BIMESTRE': true },
      verificarPeriodoFechado: () => true,
      loading: false,
    });

    render(<Diario />);
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    const values = Array.from(select.options).map((o) => o.value);
    expect(values).not.toContain('RECUPERAÇÃO');
  });

  it('exibe Recuperação abaixo do 4º Bimestre a partir de 15/12 quando há aluno com total < 50,00 e oculta datas anteriores', () => {
    vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0)); // 16/12/2026
    mockUseTurma.mockReturnValue({
      turmaAtiva: turmaMock,
      lancamentos: [],
      avaliacoes: avaliacoesBimestrais,
      alunos: [
        { id: 'a1', nome: 'Abaixo', matricula: '1', freq: 'P', part: 'S', notas: { av1: '10', av2: '10', av3: '10', av4: '10' } },
      ],
      horarioTurma: [{ dia_semana: 2, tempo_ordem: 1 }, { dia_semana: 3, tempo_ordem: 1 }],
      fechamentos: { '1. BIMESTRE': true, '2. BIMESTRE': true, '3. BIMESTRE': true, '4. BIMESTRE': true },
      verificarPeriodoFechado: (id: string) => id !== 'RECUPERAÇÃO',
      loading: false,
    });

    render(<Diario />);
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    const options = Array.from(select.options).map((o) => ({ value: o.value, label: o.textContent }));
    expect(options.map((o) => o.value)).toEqual([
      '1. BIMESTRE',
      '2. BIMESTRE',
      '3. BIMESTRE',
      '4. BIMESTRE',
      'RECUPERAÇÃO',
    ]);
    expect(options[4].label).toBe('Recuperação');
    expect(select.value).toBe('RECUPERAÇÃO');

    // Dias anteriores a 15/12 (ex.: 14/12) não devem aparecer na grade de Recuperação
    expect(screen.queryByText('14')).toBeNull();
    expect(screen.getByText('15')).toBeDefined();
    expect(screen.getByText('16')).toBeDefined();
  });

  it('CalendarWidget com ocultarDiasForaDoPeriodo oculta datas anteriores ao início da Recuperação e mantém dias da recuperação ativos', () => {
    vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0));
    render(
      <CalendarWidget
        year={2026}
        currentMonth={11}
        onMonthChange={vi.fn()}
        turmaAtiva={turmaMock}
        lancamentos={[]}
        avaliacoes={[]}
        alunos={[]}
        horarioTurma={[{ dia_semana: 2, tempo_ordem: 1 }, { dia_semana: 3, tempo_ordem: 1 }]}
        minMonth={11}
        maxMonth={11}
        periodoStart="2026-12-15"
        periodoEnd="2026-12-18"
        ocultarDiasForaDoPeriodo={true}
        selectedDay={null}
        onDaySelect={vi.fn()}
      />,
    );

    expect(screen.queryByText('1')).toBeNull();
    expect(screen.queryByText('14')).toBeNull();
    expect(screen.getByRole('button', { name: /15 de Dezembro/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /16 de Dezembro/i })).toBeDefined();
  });

  it('não exibe Recuperação quando nem todos os 4 bimestres foram fechados, mesmo após 15/12 e com aluno abaixo de 50,00', () => {
    vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0));
    mockUseTurma.mockReturnValue({
      turmaAtiva: turmaMock,
      lancamentos: [],
      avaliacoes: avaliacoesBimestrais,
      alunos: [
        { id: 'a1', nome: 'Abaixo', matricula: '1', freq: 'P', part: 'S', notas: { av1: '10', av2: '10', av3: '10', av4: '10' } },
      ],
      horarioTurma: [{ dia_semana: 2, tempo_ordem: 1 }],
      fechamentos: { '1. BIMESTRE': true, '2. BIMESTRE': true, '3. BIMESTRE': true, '4. BIMESTRE': false },
      verificarPeriodoFechado: (id: string) => id !== '4. BIMESTRE',
      loading: false,
    });

    render(<Diario />);
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    const values = Array.from(select.options).map((o) => o.value);
    expect(values).not.toContain('RECUPERAÇÃO');
  });

  it('não exibe Recuperação quando todas as notas estão em branco, mesmo com os 4 bimestres fechados', () => {
    vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0));
    mockUseTurma.mockReturnValue({
      turmaAtiva: turmaMock,
      lancamentos: [],
      avaliacoes: avaliacoesBimestrais,
      alunos: [
        { id: 'a1', nome: 'Sem notas', matricula: '1', freq: 'P', part: 'S', notas: {} },
      ],
      horarioTurma: [{ dia_semana: 2, tempo_ordem: 1 }],
      fechamentos: { '1. BIMESTRE': true, '2. BIMESTRE': true, '3. BIMESTRE': true, '4. BIMESTRE': true },
      verificarPeriodoFechado: (id: string) => id !== 'RECUPERAÇÃO',
      loading: false,
    });

    render(<Diario />);
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    const values = Array.from(select.options).map((o) => o.value);
    expect(values).not.toContain('RECUPERAÇÃO');
  });

  it('calcularNotaRecuperacaoFinal calcula a nota da recuperação final (AV01 e RP01) e retorna null para quem não fez', () => {
    const avsRec: Avaliacao[] = [
      { id: '44', turmaId: 'turma-1', tipo: 'AV01', data: '2026-12-16', instrumento: 'Prova', objetos: [], bimestre: 'Recuperação Final', valorMaximo: 10 },
      { id: '45', turmaId: 'turma-1', tipo: 'RP01', data: '2026-12-16', instrumento: 'RP', objetos: [], bimestre: 'Recuperação Final', valorMaximo: 10, parent_id: '44' },
    ];
    const notasMap: Record<string, Record<string, string>> = {
      gabriel: { '44': '5' },
      livia: { '44': '4', '45': '3' },
      isabela: {},
    };
    const getNota = (alunoId: string, avId: string) => notasMap[alunoId]?.[avId] ?? null;

    expect(calcularNotaRecuperacaoFinal('gabriel', avsRec, getNota)).toEqual({ nota: 5, maximo: 10 });
    expect(calcularNotaRecuperacaoFinal('livia', avsRec, getNota)).toEqual({ nota: 4, maximo: 10 });
    expect(calcularNotaRecuperacaoFinal('isabela', avsRec, getNota)).toEqual({ nota: null, maximo: 10 });
  });
});
