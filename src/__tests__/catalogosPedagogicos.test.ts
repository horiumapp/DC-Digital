import { describe, it, expect } from 'vitest';
import {
  ETAPAS_PADRAO_FALLBACK,
  FASES_PADRAO_FALLBACK,
  SERIES_PADRAO_FALLBACK,
  MODALIDADES_PADRAO_FALLBACK,
} from '../utils/regrasEnsino';
import { normalizarCodigoCatalogo } from '../services/catalogosPedagogicosService';

describe('Catálogos Pedagógicos (FASE 2)', () => {
  it('preserva IDs legados de etapas e vincula macro-etapas', () => {
    const byId = Object.fromEntries(ETAPAS_PADRAO_FALLBACK.map((e) => [e.id, e]));
    expect(byId.CRECHE.etapa_pai_id).toBe('EDUCACAO_INFANTIL');
    expect(byId.PRE_ESCOLA.etapa_pai_id).toBe('EDUCACAO_INFANTIL');
    expect(byId.FUNDAMENTAL_I.etapa_pai_id).toBe('ENSINO_FUNDAMENTAL');
    expect(byId.FUNDAMENTAL_II.etapa_pai_id).toBe('ENSINO_FUNDAMENTAL');
    expect(byId.MEDIO).toBeDefined();
    expect(byId.EJA_ETAPA).toBeDefined();
  });

  it('organiza fases e séries/anos corretamente para Infantil, Fundamental, Médio e EJA', () => {
    expect(FASES_PADRAO_FALLBACK).toHaveLength(7);
    expect(SERIES_PADRAO_FALLBACK).toHaveLength(21);

    const creche = SERIES_PADRAO_FALLBACK.filter((s) => s.fase_id === 'FASE_CRECHE');
    const pre = SERIES_PADRAO_FALLBACK.filter((s) => s.fase_id === 'FASE_PRE_ESCOLA');
    const fundI = SERIES_PADRAO_FALLBACK.filter((s) => s.fase_id === 'FASE_FUND_INICIAIS');
    const fundII = SERIES_PADRAO_FALLBACK.filter((s) => s.fase_id === 'FASE_FUND_FINAIS');
    const medio = SERIES_PADRAO_FALLBACK.filter((s) => s.fase_id === 'FASE_MEDIO');
    const eja = SERIES_PADRAO_FALLBACK.filter((s) => s.etapa_id === 'EJA_ETAPA');

    expect(creche.map((s) => s.id)).toEqual(['BERCARIO', 'MATERNAL_I', 'MATERNAL_II']);
    expect(pre.map((s) => s.id)).toEqual(['PRE_I', 'PRE_II']);
    expect(fundI).toHaveLength(5);
    expect(fundII).toHaveLength(4);
    expect(medio).toHaveLength(3);
    expect(eja).toHaveLength(4);
  });

  it('disponibiliza as 8 modalidades e separa Educação Especial de AEE', () => {
    expect(MODALIDADES_PADRAO_FALLBACK).toHaveLength(8);
    const especial = MODALIDADES_PADRAO_FALLBACK.find((m) => m.id === 'EDUCACAO_ESPECIAL');
    expect(especial?.nome).toBe('Educação Especial');
    expect(MODALIDADES_PADRAO_FALLBACK.some((m) => m.id === 'EDUCACAO_INDIGENA')).toBe(true);
    expect(MODALIDADES_PADRAO_FALLBACK.some((m) => m.id === 'EDUCACAO_QUILOMBOLA')).toBe(true);
    expect(MODALIDADES_PADRAO_FALLBACK.some((m) => m.id === 'EDUCACAO_PROFISSIONAL')).toBe(true);
    expect(MODALIDADES_PADRAO_FALLBACK.some((m) => m.id === 'EAD')).toBe(true);
  });

  it('normaliza códigos de catálogo removendo acentos e caracteres inválidos', () => {
    expect(normalizarCodigoCatalogo('Educação Escolar Indígena')).toBe('EDUCACAO_ESCOLAR_INDIGENA');
    expect(normalizarCodigoCatalogo(' 1ª Etapa - EJA ')).toBe('1_ETAPA_EJA');
  });
});
