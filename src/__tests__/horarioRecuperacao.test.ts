import { describe, it, expect } from 'vitest';
import {
  filtrarHorarioParaPeriodo,
  obterDiasDaRecuperacao,
  validarQuantidadeAulasRecuperacao,
} from '../utils/horarioRecuperacao';

describe('horarioRecuperacao', () => {
  it('gera apenas os dias da Recuperação de 15/12 a 18/12 (Terça a Sexta)', () => {
    const dias = obterDiasDaRecuperacao('2026-12-15', '2026-12-18');
    expect(dias).toEqual([
      { diaSemana: 2, nomeDia: 'Terça', dataIso: '2026-12-15', dataCurta: '15/12' },
      { diaSemana: 3, nomeDia: 'Quarta', dataIso: '2026-12-16', dataCurta: '16/12' },
      { diaSemana: 4, nomeDia: 'Quinta', dataIso: '2026-12-17', dataCurta: '17/12' },
      { diaSemana: 5, nomeDia: 'Sexta', dataIso: '2026-12-18', dataCurta: '18/12' },
    ]);
  });

  it('valida que a quantidade de aulas na Recuperação seja igual à da grade regular (ex.: 3 aulas de Matemática)', () => {
    const regular = {
      '1-1': { id: 't1', nome: '1º Ano A', componente_horario: 'MATEMÁTICA' },
      '3-2': { id: 't1', nome: '1º Ano A', componente_horario: 'MATEMÁTICA' },
      '5-1': { id: 't1', nome: '1º Ano A', componente_horario: 'MATEMÁTICA' },
    };

    const recValida = {
      '2-1': { id: 't1', nome: '1º Ano A', componente_horario: 'MATEMÁTICA' },
      '3-1': { id: 't1', nome: '1º Ano A', componente_horario: 'MATEMÁTICA' },
      '5-2': { id: 't1', nome: '1º Ano A', componente_horario: 'MATEMÁTICA' },
    };
    expect(validarQuantidadeAulasRecuperacao(regular, recValida).valido).toBe(true);

    const recMenosAulas = {
      '2-1': { id: 't1', nome: '1º Ano A', componente_horario: 'MATEMÁTICA' },
      '3-1': { id: 't1', nome: '1º Ano A', componente_horario: 'MATEMÁTICA' },
    };
    const resMenor = validarQuantidadeAulasRecuperacao(regular, recMenosAulas);
    expect(resMenor.valido).toBe(false);
    expect(resMenor.divergencias[0]).toMatchObject({ esperado: 3, atual: 2 });

    expect(validarQuantidadeAulasRecuperacao(regular, {}).valido).toBe(true);
  });

  it('permite omitir turmas sem alunos de recuperação (0 aulas) desde que as turmas lançadas respeitem a quantidade regular', () => {
    const regular = {
      '1-1': { id: 't1', nome: '1º Ano A', componente_horario: 'MATEMÁTICA' },
      '3-2': { id: 't1', nome: '1º Ano A', componente_horario: 'MATEMÁTICA' },
      '5-1': { id: 't1', nome: '1º Ano A', componente_horario: 'MATEMÁTICA' },
      '2-1': { id: 't2', nome: '2º Ano A', componente_horario: 'MATEMÁTICA' },
      '4-1': { id: 't2', nome: '2º Ano A', componente_horario: 'MATEMÁTICA' },
      '5-3': { id: 't2', nome: '2º Ano A', componente_horario: 'MATEMÁTICA' },
    };

    const apenasUmaTurmaCompleta = {
      '2-1': { id: 't1', nome: '1º Ano A', componente_horario: 'MATEMÁTICA' },
      '3-1': { id: 't1', nome: '1º Ano A', componente_horario: 'MATEMÁTICA' },
      '3-2': { id: 't1', nome: '1º Ano A', componente_horario: 'MATEMÁTICA' },
    };
    const resValido = validarQuantidadeAulasRecuperacao(regular, apenasUmaTurmaCompleta);
    expect(resValido.valido).toBe(true);
    expect(resValido.divergencias).toEqual([]);

    const apenasUmaTurmaIncompleta = {
      '2-1': { id: 't1', nome: '1º Ano A', componente_horario: 'MATEMÁTICA' },
      '3-1': { id: 't1', nome: '1º Ano A', componente_horario: 'MATEMÁTICA' },
    };
    const resInvalido = validarQuantidadeAulasRecuperacao(regular, apenasUmaTurmaIncompleta);
    expect(resInvalido.valido).toBe(false);
    expect(resInvalido.divergencias).toHaveLength(1);
    expect(resInvalido.divergencias[0]).toMatchObject({ turmaId: 't1', esperado: 3, atual: 2 });
  });

  it('seleciona grade de Recuperação quando cadastrada e mantém fallback para Regular quando ausente', () => {
    const horarios = [
      { dia_semana: 1, tempo_ordem: 1, tipo_grade: 'REGULAR' as const },
      { dia_semana: 3, tempo_ordem: 1, tipo_grade: 'REGULAR' as const },
      { dia_semana: 2, tempo_ordem: 2, tipo_grade: 'RECUPERACAO' as const },
    ];

    expect(filtrarHorarioParaPeriodo(horarios, false)).toHaveLength(2);
    expect(filtrarHorarioParaPeriodo(horarios, true)).toEqual([
      { dia_semana: 2, tempo_ordem: 2, tipo_grade: 'RECUPERACAO' },
    ]);

    const apenasRegular = horarios.filter((h) => h.tipo_grade === 'REGULAR');
    expect(filtrarHorarioParaPeriodo(apenasRegular, true)).toEqual(apenasRegular);
  });
});
