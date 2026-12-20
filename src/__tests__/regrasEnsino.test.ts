import { describe, it, expect } from 'vitest';
import { APP_CONFIG } from '../config/appConfig';
import { calcularFrequenciaLdb } from '../utils/regraFrequenciaLdb';
import { getLimitePontosBimestre, getInfoPontosBimestre } from '../utils/avaliacaoUtils';
import {
  REGRAS_PADRAO_FALLBACK,
  filtrarPeriodosPorRegra,
  obterEtapaFrequenciaLdb,
  obterLimitePontosPeriodo,
  obterMediaCorteAvaliacao,
  obterRegraDaTurma,
  resolverRegraPorNomeLegado,
} from '../utils/regrasEnsino';

describe('regrasEnsino — Fase 1 (Etapas, Modalidades e Regras)', () => {
  it('mantém fallback legado para turmas antigas sem etapa_id/modalidade_id', () => {
    expect(resolverRegraPorNomeLegado('1º Ano A', 'Ensino Fundamental').id).toBe('REGRA_FUNDAMENTAL_I');
    expect(resolverRegraPorNomeLegado('7º Ano B', 'Ensino Fundamental').id).toBe('REGRA_FUNDAMENTAL_II');
    expect(resolverRegraPorNomeLegado('EJA 1ª Etapa', '').id).toBe('REGRA_EJA');
    expect(resolverRegraPorNomeLegado('Pré-Escola II', 'Educação Infantil').id).toBe('REGRA_PRE_ESCOLA');
    expect(resolverRegraPorNomeLegado('Creche Maternal I', '').id).toBe('REGRA_CRECHE');
  });

  it('aplica regras de Fundamental I e II: 20/30 pts por bimestre e 75% de frequência mínima', () => {
    const regraFundI = obterRegraDaTurma({ etapa_id: 'FUNDAMENTAL_I', modalidade_id: 'REGULAR' });
    const regraFundII = obterRegraDaTurma({ etapa_id: 'FUNDAMENTAL_II', modalidade_id: 'REGULAR' });

    expect(regraFundI.tipo_periodo).toBe('BIMESTRAL');
    expect(regraFundI.frequencia_minima).toBe(75);
    expect(regraFundI.permite_retencao).toBe(true);

    expect(obterLimitePontosPeriodo('1º Bimestre', regraFundI)).toBe(20);
    expect(obterLimitePontosPeriodo('2º Bimestre', regraFundI)).toBe(20);
    expect(obterLimitePontosPeriodo('3º Bimestre', regraFundII)).toBe(30);
    expect(obterLimitePontosPeriodo('4º Bimestre', regraFundII)).toBe(30);
    expect(obterMediaCorteAvaliacao(10, regraFundI)).toBe(5);
    expect(obterEtapaFrequenciaLdb({ etapa_id: 'FUNDAMENTAL_I' }, regraFundI)).toBe('fundamental_medio');

    expect(getLimitePontosBimestre('3º Bimestre', regraFundI)).toBe(30);
    expect(getInfoPontosBimestre('1º Bimestre', [], undefined, regraFundI).limite).toBe(20);
  });

  it('aplica regras de EJA: semestral, 20/20 pts, 75% de frequência e períodos semestrais', () => {
    const regraEja = obterRegraDaTurma({ etapa_id: 'FUNDAMENTAL_I', modalidade_id: 'EJA' });

    expect(regraEja.id).toBe('REGRA_EJA');
    expect(regraEja.tipo_periodo).toBe('SEMESTRAL');
    expect(regraEja.frequencia_minima).toBe(75);
    expect(regraEja.permite_retencao).toBe(true);
    expect(obterLimitePontosPeriodo('1º Semestre', regraEja)).toBe(20);
    expect(obterLimitePontosPeriodo('2º Semestre', regraEja)).toBe(20);
    expect(obterMediaCorteAvaliacao(10, regraEja)).toBe(5);

    const periodosEja = filtrarPeriodosPorRegra(APP_CONFIG.PERIODOS, regraEja);
    expect(periodosEja.some((p) => p.id.includes('SEMESTRE'))).toBe(true);
    expect(periodosEja.some((p) => p.id.includes('BIMESTRE'))).toBe(false);
  });

  it('aplica regras de Pré-escola: 60% mínimo LDB, sem retenção e sem nota de corte', () => {
    const regraPre = obterRegraDaTurma({ etapa_id: 'PRE_ESCOLA', modalidade_id: 'REGULAR' });

    expect(regraPre.tipo_avaliacao).toBe('PARECER');
    expect(regraPre.frequencia_minima).toBe(60);
    expect(regraPre.permite_retencao).toBe(false);
    expect(obterMediaCorteAvaliacao(10, regraPre)).toBe(0);
    expect(obterEtapaFrequenciaLdb({ etapa_id: 'PRE_ESCOLA' }, regraPre)).toBe('pre_escola');

    const freq = calcularFrequenciaLdb({
      etapa: obterEtapaFrequenciaLdb({ etapa_id: 'PRE_ESCOLA' }, regraPre),
      momento: 'fechamento',
      registros: [
        { cargaHoraria: 60, status: 'P' },
        { cargaHoraria: 40, status: 'F' },
      ],
    });
    expect(freq.atendeRequisitoFrequencia).toBe(true);
    expect(freq.resultado).not.toContain('Reprov');
  });

  it('aplica regras de Creche: sem mínimo automático de frequência, sem retenção e período anual', () => {
    const regraCreche = obterRegraDaTurma({ etapa_id: 'CRECHE', modalidade_id: 'REGULAR' }, REGRAS_PADRAO_FALLBACK);

    expect(regraCreche.tipo_periodo).toBe('ANUAL');
    expect(regraCreche.tipo_avaliacao).toBe('PARECER');
    expect(regraCreche.frequencia_minima).toBe(0);
    expect(regraCreche.permite_retencao).toBe(false);
    expect(obterMediaCorteAvaliacao(10, regraCreche)).toBe(0);
    expect(obterEtapaFrequenciaLdb({ etapa_id: 'CRECHE' }, regraCreche)).toBe('creche');

    const periodosCreche = filtrarPeriodosPorRegra(APP_CONFIG.PERIODOS, regraCreche);
    expect(periodosCreche.some((p) => p.id === 'ÚNICO')).toBe(true);
    expect(periodosCreche.some((p) => p.id.includes('RECUPERA'))).toBe(false);

    const freq = calcularFrequenciaLdb({
      etapa: obterEtapaFrequenciaLdb({ etapa_id: 'CRECHE' }, regraCreche),
      momento: 'fechamento',
      registros: [
        { cargaHoraria: 20, status: 'P' },
        { cargaHoraria: 80, status: 'F' },
      ],
    });
    expect(freq.atendeRequisitoFrequencia).toBeNull();
  });

  it('respeita media_aprovacao configurada em obterMediaCorteAvaliacao e versionamento (FASE 6)', () => {
    const regra60 = {
      id: 'REGRA_REDE_60',
      etapa_id: 'FUNDAMENTAL_I',
      modalidade_id: 'REGULAR',
      tipo_periodo: 'BIMESTRAL' as const,
      tipo_avaliacao: 'NOTA' as const,
      limites_periodo: { '1': 25, '2': 25, '3': 25, '4': 25 },
      media_aprovacao: 60,
      frequencia_minima: 75,
      permite_retencao: true,
      permite_recuperacao: true,
      versao: 2,
      ativa: true,
    };
    const regraEscala10 = {
      ...regra60,
      id: 'REGRA_ESCALA_10',
      limites_periodo: {},
      escala_maxima: 10,
      media_aprovacao: 7,
      versao: 3,
    };
    const regraConceito = {
      ...regra60,
      id: 'REGRA_CONCEITO',
      tipo_periodo: 'TRIMESTRAL' as const,
      tipo_avaliacao: 'CONCEITO' as const,
      media_aprovacao: 0,
    };

    expect(obterMediaCorteAvaliacao(10, regra60)).toBe(6);
    expect(obterMediaCorteAvaliacao(20, regra60)).toBe(12);
    expect(obterMediaCorteAvaliacao(10, regraEscala10)).toBe(7);
    expect(obterMediaCorteAvaliacao(10, regraConceito)).toBe(0);

    // Seleciona a versão ativa mais recente quando há múltiplas versões
    const selecionada = obterRegraDaTurma(
      { etapa_id: 'FUNDAMENTAL_I', modalidade_id: 'REGULAR' },
      [regra60, regraEscala10, { ...regra60, id: 'INATIVA_V9', versao: 9, ativa: false }],
    );
    expect(selecionada.id).toBe('REGRA_ESCALA_10');
  });
});
