import { describe, it, expect } from 'vitest';
import { APP_CONFIG } from '../config/appConfig';
import type { LocalCalendarioLetivo, LocalCalendarioPeriodo } from '../lib/db';
import {
  dataEstaNoPeriodoLocal,
  isoParaDataLocal,
  resolverCalendarioDaTurma,
  resolverPeriodosEfetivosDaTurma,
} from '../services/academicCalendar';
import { obterRegraDaTurma } from '../utils/regrasEnsino';

describe('Calendário letivo configurável por escola/modalidade', () => {
  const calendarios: LocalCalendarioLetivo[] = [
    { id: 'cal-padrao', nome: 'Padrão Rede', ano_letivo: '2026', escola_id: null, modalidade_id: null, ativo: true, padrao: true },
    { id: 'cal-escola', nome: 'Escola Campo', ano_letivo: '2026', escola_id: 'esc-1', modalidade_id: null, ativo: true, padrao: false },
    { id: 'cal-escola-eja', nome: 'Escola Campo EJA', ano_letivo: '2026', escola_id: 'esc-1', modalidade_id: 'EJA', ativo: true, padrao: false },
    { id: 'cal-turma', nome: 'Calendário Específico Turma', ano_letivo: '2026', escola_id: 'esc-1', modalidade_id: 'REGULAR', ativo: true, padrao: false },
  ];

  const periodos: LocalCalendarioPeriodo[] = [
    { id: 'p1', calendario_id: 'cal-padrao', codigo: '1. BIMESTRE', nome: '1º Bimestre Padrão', tipo: 'bimestre', ordem: 1, data_inicio: '2026-02-05', data_fim: '2026-04-23' },
    { id: 'p2', calendario_id: 'cal-escola', codigo: '1. BIMESTRE', nome: '1º Bimestre Escola', tipo: 'bimestre', ordem: 1, data_inicio: '2026-03-01', data_fim: '2026-05-10' },
    { id: 'p3', calendario_id: 'cal-escola-eja', codigo: '1. SEMESTRE', nome: '1º Semestre EJA', tipo: 'semestre', ordem: 1, data_inicio: '2026-03-02', data_fim: '2026-07-10' },
    { id: 'p4', calendario_id: 'cal-escola-eja', codigo: '2. SEMESTRE', nome: '2º Semestre EJA', tipo: 'semestre', ordem: 2, data_inicio: '2026-08-01', data_fim: '2026-12-10' },
    { id: 'p5', calendario_id: 'cal-turma', codigo: '1. BIMESTRE', nome: '1º Bimestre Turma', tipo: 'bimestre', ordem: 1, data_inicio: '2026-02-10', data_fim: '2026-04-30' },
  ];

  it('respeita a ordem de prioridade: turma > escola+modalidade > escola > padrão > fallback APP_CONFIG', () => {
    expect(
      resolverCalendarioDaTurma({ calendario_id: 'cal-turma', escola_id: 'esc-1', modalidade_id: 'EJA' }, calendarios)?.id,
    ).toBe('cal-turma');

    expect(
      resolverCalendarioDaTurma({ escola_id: 'esc-1', modalidade_id: 'EJA' }, calendarios)?.id,
    ).toBe('cal-escola-eja');

    expect(
      resolverCalendarioDaTurma({ escola_id: 'esc-1', modalidade_id: 'REGULAR' }, calendarios)?.id,
    ).toBe('cal-escola');

    expect(
      resolverCalendarioDaTurma({ escola_id: 'esc-outra', modalidade_id: 'REGULAR' }, calendarios)?.id,
    ).toBe('cal-padrao');

    expect(
      resolverCalendarioDaTurma({ escola_id: 'esc-outra' }, []),
    ).toBeNull();

    const fallback = resolverPeriodosEfetivosDaTurma({ escola_id: 'esc-outra' }, [], []);
    expect(fallback).toEqual(APP_CONFIG.PERIODOS);
  });

  it('combina o calendário resolvido com filtrarPeriodosPorRegra (ex.: EJA semestral)', () => {
    const regraEja = obterRegraDaTurma({ etapa_id: 'FUNDAMENTAL_I', modalidade_id: 'EJA' });
    const efetivos = resolverPeriodosEfetivosDaTurma(
      { escola_id: 'esc-1', modalidade_id: 'EJA' },
      calendarios,
      periodos,
      regraEja,
    );

    expect(efetivos).toHaveLength(2);
    expect(efetivos[0]).toMatchObject({
      id: '1. SEMESTRE',
      dataInicio: '2026-03-02',
      dataFim: '2026-07-10',
    });
  });

  it('converte ISO para data local sem deslocamento UTC-3/UTC-4', () => {
    const d = isoParaDataLocal('2026-03-02');
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(2);
    expect(d.getDate()).toBe(2);

    expect(dataEstaNoPeriodoLocal('2026-03-02', { dataInicio: '2026-03-02', dataFim: '2026-07-10' })).toBe(true);
    expect(dataEstaNoPeriodoLocal('2026-03-01', { dataInicio: '2026-03-02', dataFim: '2026-07-10' })).toBe(false);
  });
});
