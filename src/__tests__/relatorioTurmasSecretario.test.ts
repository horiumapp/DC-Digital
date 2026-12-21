import { describe, it, expect, vi, beforeEach } from 'vitest';
import { invalidarCacheTurmasRelatorio, TurmaService } from '../services/turmaService';
import { invalidarCacheEquipeEscolar } from '../utils/escolaUtils';
import {
  nomeProfessorRelatorio,
  nomeSecretarioRelatorio,
  nomeDiretorRelatorio,
} from '../utils/relatorioFiltro';
import { supabase } from '../lib/supabase';

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: vi.fn(),
  },
}));

describe('Relatórios: fetchTurmasRelatorio e fetchAvaliacoes para SECRETARIO/GESTOR/ADMIN', () => {
  // Emula o contrato do PostgREST: devolve apenas a fatia pedida por `range`,
  // e uma página vazia quando o deslocamento passa do fim do conjunto.
  const paginar = <T,>(rows: T[]) => (from: number, to: number) => ({
    data: rows.slice(from, to + 1),
    error: null,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    invalidarCacheTurmasRelatorio();
    invalidarCacheEquipeEscolar();
  });

  it('deve filtrar pela escola do secretário e mapear componentes reais de horários e avaliações', async () => {
    const mockUser = {
      id: 'sec-123',
      role: 'SECRETARIO',
      email: 'vinicius@escola.gov.br',
      escola_id: 'escola-uuid-1',
    };

    const mockTurmas = [
      {
        id: 'turma-1',
        nome: '1º ANO A',
        turno: 'MANHÃ',
        ensino: 'Fundamental Anos Iniciais (1° ao 5° ANO)',
        turma_codigo: '01',
        escola_id: 'escola-uuid-1',
        escolas: { nome: 'Escola Municipal Francisca Mendes' },
      },
    ];

    const mockHorarios = [
      { turma_id: 'turma-1', componente: 'Matemática' },
      { turma_id: 'turma-1', componente: 'Língua Portuguesa' },
    ];

    const mockAvaliacoes = [
      { turma_id: 'turma-1', disciplina: 'Ciências' },
      { turma_id: 'turma-1', disciplina: 'GERAL' }, // Deve ser ignorado
    ];

    (supabase.from as any).mockImplementation((table: string) => {
      if (table === 'turmas') {
        return {
          select: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          range: vi.fn(paginar(mockTurmas)),
          eq: vi.fn().mockImplementation(function (this: any, col: string, val: string) {
            expect(col).toBe('escola_id');
            expect(val).toBe('escola-uuid-1');
            return this;
          }),
        };
      }
      if (table === 'professor_horarios') {
        return {
          select: vi.fn().mockReturnThis(),
          in: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          range: vi.fn(paginar(mockHorarios)),
        };
      }
      if (table === 'avaliacoes') {
        return {
          select: vi.fn().mockReturnThis(),
          in: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          range: vi.fn(paginar(mockAvaliacoes)),
        };
      }
      return {
        select: vi.fn().mockReturnThis(),
      };
    });

    const result = await TurmaService.fetchTurmasRelatorio(mockUser);

    expect(result.length).toBe(3); // Matemática, Língua Portuguesa, Ciências
    const componentes = result.map(r => r.componente);
    expect(componentes).toContain('Matemática');
    expect(componentes).toContain('Língua Portuguesa');
    expect(componentes).toContain('Ciências');
    expect(componentes).not.toContain('GERAL');
    expect(result[0].escolaNome).toBe('Escola Municipal Francisca Mendes');
    expect(result[0].id).toBe('turma-1'); // ID limpo
  });

  it('deve usar POLIVALENTE como fallback se a turma não tiver horários nem avaliações', async () => {
    const mockUser = {
      id: 'sec-123',
      role: 'SECRETARIO',
      email: 'vinicius@escola.gov.br',
      escola_id: 'escola-uuid-1',
    };

    const mockTurmas = [
      {
        id: 'turma-nova',
        nome: '2º ANO B',
        turno: 'TARDE',
        ensino: 'Fundamental Anos Iniciais (1° ao 5° ANO)',
        turma_codigo: '02',
        escola_id: 'escola-uuid-1',
        escolas: { nome: 'Escola Municipal Francisca Mendes' },
      },
    ];

    (supabase.from as any).mockImplementation((table: string) => {
      if (table === 'turmas') {
        return {
          select: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          range: vi.fn(paginar(mockTurmas)),
          eq: vi.fn().mockReturnThis(),
        };
      }
      if (table === 'professor_horarios') {
        return {
          select: vi.fn().mockReturnThis(),
          in: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          range: vi.fn(paginar([])),
        };
      }
      if (table === 'avaliacoes') {
        return {
          select: vi.fn().mockReturnThis(),
          in: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          range: vi.fn(paginar([])),
        };
      }
      return { select: vi.fn().mockReturnThis() };
    });

    const result = await TurmaService.fetchTurmasRelatorio(mockUser);

    expect(result.length).toBe(1);
    expect(result[0].componente).toBe('POLIVALENTE');
  });

  it('fetchAvaliacoes não deve aplicar filtro ilike quando disciplina for GERAL', async () => {
    let ilikeCalled = false;

    (supabase.from as any).mockImplementation((table: string) => {
      if (table === 'avaliacoes') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          ilike: vi.fn().mockImplementation(() => {
            ilikeCalled = true;
            return Promise.resolve({ data: [], error: null });
          }),
          range: vi.fn(paginar([])),
          then: (resolve: any) => resolve({ data: [], error: null }),
        };
      }
      return { select: vi.fn().mockReturnThis() };
    });

    await TurmaService.fetchAvaliacoes('turma-1', 'GERAL');

    expect(ilikeCalled).toBe(false);
  });

  it('deve extrair com segurança componente e turma_id mesmo quando selectedTurmaId for apenas UUID ou composto', () => {
    const turmas = [
      { id: 'uuid-1', componente: 'MATEMÁTICA', nome: '1º A' },
      { id: 'uuid-2', componente: 'PORTUGUÊS', nome: '1º B' },
    ];

    // Caso 1: SelectedTurmaId com chave composta 'uuid-1|MATEMÁTICA'
    const selectedComposite = 'uuid-1|MATEMÁTICA';
    const [tId1, rawComp1] = selectedComposite.split('|');
    const obj1 = turmas.find(t => `${t.id}|${t.componente}` === selectedComposite) || turmas.find(t => t.id === tId1);
    const comp1 = (rawComp1 || obj1?.componente || '').trim();
    expect(tId1).toBe('uuid-1');
    expect(comp1).toBe('MATEMÁTICA');

    // Caso 2: SelectedTurmaId antigo com apenas UUID 'uuid-1' (sem pipe)
    const selectedOnlyId = 'uuid-1';
    const [tId2, rawComp2] = selectedOnlyId.split('|');
    const obj2 = turmas.find(t => `${t.id}|${t.componente}` === selectedOnlyId) || turmas.find(t => t.id === tId2);
    const comp2 = (rawComp2 || obj2?.componente || '').trim();
    expect(tId2).toBe('uuid-1');
    expect(comp2).toBe('MATEMÁTICA'); // Recuperado com sucesso via fallback do objeto!

    // Caso 3: Filtro não lança TypeError: Cannot read properties of undefined (reading 'trim')
    const conteudos = [
      { disciplina: 'MATEMÁTICA', data: '2026-02-15' },
      { disciplina: 'PORTUGUÊS', data: '2026-02-16' },
      { disciplina: null, data: '2026-02-17' },
    ];

    const matchFn = (c: any, comp: string) => {
      return !comp || String(c.disciplina || '').trim().toUpperCase() === comp.toUpperCase();
    };

    expect(() => {
      conteudos.filter(c => matchFn(c, comp2));
    }).not.toThrow();

    const filtered = conteudos.filter(c => matchFn(c, comp2));
    expect(filtered.length).toBe(1);
    expect(filtered[0].disciplina).toBe('MATEMÁTICA');
  });

  it('deve resolver professorNome por turma/componente via horários e alocações sem usar nome do secretário', async () => {
    const mockSecretario = {
      id: 'sec-123',
      name: 'Vinicius',
      role: 'SECRETARIO',
      email: 'vinicius@escola.gov.br',
      escola_id: 'escola-uuid-1',
    };

    const mockTurmas = [
      {
        id: 'turma-1',
        nome: '1º Ano A',
        turno: 'MANHÃ',
        ensino: 'Ensino Fundamental',
        turma_codigo: 'A',
        escola_id: 'escola-uuid-1',
        escolas: { nome: 'Centro Esperança de Lábrea' },
      },
    ];

    const mockHorarios = [
      {
        turma_id: 'turma-1',
        componente: 'MATEMÁTICA',
        professores: { nome: 'Maria Clara Souza' },
      },
    ];

    const mockAvaliacoes = [
      { turma_id: 'turma-1', disciplina: 'CIÊNCIAS' },
    ];

    const mockAlocacoes = [
      {
        escola_id: 'escola-uuid-1',
        turno: 'MANHÃ',
        professores: { nome: 'Professor Inativo', status: 'Inativo', disciplinas: ['CIÊNCIAS'] },
      },
      {
        escola_id: 'escola-uuid-1',
        turno: 'MANHÃ',
        professores: { nome: 'João Pedro Lima', status: 'Ativo', disciplinas: ['Ciências'] },
      },
    ];

    (supabase.from as any).mockImplementation((table: string) => {
      if (table === 'turmas') {
        return {
          select: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          range: vi.fn(paginar(mockTurmas)),
          eq: vi.fn().mockReturnThis(),
        };
      }
      if (table === 'professor_horarios') {
        return {
          select: vi.fn().mockReturnThis(),
          in: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          range: vi.fn(paginar(mockHorarios)),
        };
      }
      if (table === 'avaliacoes') {
        return {
          select: vi.fn().mockReturnThis(),
          in: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          range: vi.fn(paginar(mockAvaliacoes)),
        };
      }
      if (table === 'professor_alocacoes') {
        return {
          select: vi.fn().mockReturnThis(),
          in: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          range: vi.fn(paginar(mockAlocacoes)),
        };
      }
      return { select: vi.fn().mockReturnThis() };
    });

    const result = await TurmaService.fetchTurmasRelatorio(mockSecretario);

    const mat = result.find(r => r.componente === 'MATEMÁTICA');
    const cien = result.find(r => r.componente === 'CIÊNCIAS');

    expect(mat?.professorNome).toBe('Maria Clara Souza');
    expect(cien?.professorNome).toBe('João Pedro Lima');

    // Secretário logado nunca aparece como professor
    expect(nomeProfessorRelatorio(mat, mockSecretario)).toBe('MARIA CLARA SOUZA');
    expect(nomeProfessorRelatorio(cien, mockSecretario)).toBe('JOÃO PEDRO LIMA');
    expect(nomeProfessorRelatorio({ professorNome: null }, mockSecretario)).toBe('NÃO IDENTIFICADO');

    // Quando o próprio professor está logado e não há professorNome na turma, usa o nome dele
    expect(
      nomeProfessorRelatorio(
        { professorNome: null },
        { role: 'PROFESSOR', name: 'Maria Clara Souza' },
      ),
    ).toBe('MARIA CLARA SOUZA');
  });

  it('deve resolver diretorNome e secretarioNome da escola para assinaturas dos relatórios', async () => {
    const mockSecretario = {
      id: 'sec-123',
      name: 'Vinicius',
      role: 'SECRETARIO',
      email: 'vinicius@escola.gov.br',
      escola_id: 'escola-uuid-1',
    };

    const mockTurmas = [
      {
        id: 'turma-1',
        nome: '1º Ano A',
        turno: 'MANHÃ',
        ensino: 'Ensino Fundamental',
        turma_codigo: 'A',
        escola_id: 'escola-uuid-1',
        escolas: {
          nome: 'Centro Esperança de Lábrea',
          diretor: 'Diretor Fallback',
          secretario: 'Secretário Fallback',
        },
      },
    ];

    (supabase.from as any).mockImplementation((table: string) => {
      if (table === 'turmas') {
        return {
          select: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          range: vi.fn(paginar(mockTurmas)),
          eq: vi.fn().mockReturnThis(),
        };
      }
      if (table === 'professor_horarios' || table === 'avaliacoes') {
        return {
          select: vi.fn().mockReturnThis(),
          in: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          range: vi.fn(paginar([])),
        };
      }
      if (table === 'usuarios') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          in: vi.fn().mockReturnThis(),
          order: vi.fn().mockResolvedValue({
            data: [
              { cargo: 'GESTOR', nome_completo: 'Ana Paula Diretora' },
              { cargo: 'SECRETARIO', nome_completo: 'Vinicius Secretário' },
            ],
            error: null,
          }),
        };
      }
      return { select: vi.fn().mockReturnThis() };
    });

    const result = await TurmaService.fetchTurmasRelatorio(mockSecretario);
    expect(result[0].diretorNome).toBe('Ana Paula Diretora');
    expect(result[0].secretarioNome).toBe('Vinicius Secretário');

    expect(nomeDiretorRelatorio(result[0], mockSecretario)).toBe('ANA PAULA DIRETORA');
    expect(nomeSecretarioRelatorio(result[0], mockSecretario)).toBe('VINICIUS SECRETÁRIO');

    // Para PROFESSOR sem dados da escola carregados, não assume nome do usuário como secretário/diretor
    expect(nomeSecretarioRelatorio({ secretarioNome: null }, { role: 'PROFESSOR', name: 'Prof Teste' })).toBe('');
    expect(nomeDiretorRelatorio({ diretorNome: null }, { role: 'PROFESSOR', name: 'Prof Teste' })).toBe('');
  });
});

