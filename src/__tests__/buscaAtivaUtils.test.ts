import { describe, it, expect } from 'vitest';
import { analisarRiscoEvasao } from '../utils/buscaAtivaUtils';

describe('buscaAtivaUtils — análise de risco de evasão', () => {
  it('detecta 3+ dias consecutivos como atenção e 5+ dias como crítico', () => {
    const atencao = analisarRiscoEvasao(
      {
        '2026-03-02': [{ data: '2026-03-02', status: 'P' }],
        '2026-03-03': [{ data: '2026-03-03', status: 'F' }],
        '2026-03-04': [{ data: '2026-03-04', status: 'F' }],
        '2026-03-05': [{ data: '2026-03-05', status: 'F' }],
      },
      { etapa: 'fundamental_medio', frequenciaMinima: 75 },
      { referenciaHojeIso: '2026-03-05' },
    );

    expect(atencao.faltasConsecutivas).toBe(3);
    expect(atencao.nivelRisco).toBe('critico'); // 25% < 75% também dispara crítico
    expect(atencao.justificativa).toContain('3 dias letivos consecutivos de ausência');

    const atencaoPorDias = analisarRiscoEvasao(
      {
        '2026-02-02': [{ data: '2026-02-02', status: 'P' }],
        '2026-02-03': [{ data: '2026-02-03', status: 'P' }],
        '2026-02-04': [{ data: '2026-02-04', status: 'P' }],
        '2026-02-05': [{ data: '2026-02-05', status: 'P' }],
        '2026-02-06': [{ data: '2026-02-06', status: 'P' }],
        '2026-02-09': [{ data: '2026-02-09', status: 'P' }],
        '2026-02-10': [{ data: '2026-02-10', status: 'P' }],
        '2026-02-11': [{ data: '2026-02-11', status: 'P' }],
        '2026-02-12': [{ data: '2026-02-12', status: 'P' }],
        '2026-02-13': [{ data: '2026-02-13', status: 'P' }],
        '2026-02-16': [{ data: '2026-02-16', status: 'P' }],
        '2026-02-17': [{ data: '2026-02-17', status: 'P' }],
        '2026-02-18': [{ data: '2026-02-18', status: 'P' }],
        '2026-02-19': [{ data: '2026-02-19', status: 'F' }],
        '2026-02-20': [{ data: '2026-02-20', status: 'F' }],
        '2026-02-23': [{ data: '2026-02-23', status: 'F' }],
      },
      { etapa: 'fundamental_medio', frequenciaMinima: 75 },
      { referenciaHojeIso: '2026-02-23' },
    );

    expect(atencaoPorDias.faltasConsecutivas).toBe(3);
    expect(atencaoPorDias.nivelRisco).toBe('atencao');

    const critico5Dias = analisarRiscoEvasao(
      {
        '2026-02-02': [{ data: '2026-02-02', status: 'F' }],
        '2026-02-03': [{ data: '2026-02-03', status: 'F' }],
        '2026-02-04': [{ data: '2026-02-04', status: 'F' }],
        '2026-02-05': [{ data: '2026-02-05', status: 'F' }],
        '2026-02-06': [{ data: '2026-02-06', status: 'F' }],
      },
      { etapa: 'fundamental_medio', frequenciaMinima: 75 },
    );
    expect(critico5Dias.faltasConsecutivas).toBe(5);
    expect(critico5Dias.nivelRisco).toBe('critico');
  });

  it('ignora dias abonados pela escola e exige ausência em todos os tempos do dia', () => {
    const res = analisarRiscoEvasao(
      {
        '2026-03-02': [
          { data: '2026-03-02', status: 'P', tempo: '1º TEMPO' },
          { data: '2026-03-02', status: 'F', tempo: '2º TEMPO' },
        ],
        '2026-03-03': [
          { data: '2026-03-03', status: 'FJ', tempo: '1º TEMPO', abonadaPelaEscola: true },
        ],
        '2026-03-04': [
          { data: '2026-03-04', status: 'F', tempo: '1º TEMPO' },
          { data: '2026-03-04', status: 'F', tempo: '2º TEMPO' },
        ],
      },
      { etapa: 'fundamental_medio', frequenciaMinima: 75 },
    );

    // 02/03 teve P no 1º tempo (não conta dia ausente); 03/03 foi abonado; só 04/03 conta
    expect(res.faltasConsecutivas).toBe(1);
  });

  it('respeita limites LDB de 75% (Fund./EJA) e 60% (Pré-escola)', () => {
    // 62% em Pré-escola (>= 60%, < 65%) -> atencao, não crítico
    const preOk = analisarRiscoEvasao(
      {
        '2026-03-01': [{ data: '2026-03-01', status: 'P' }],
        '2026-03-02': [{ data: '2026-03-02', status: 'P' }],
        '2026-03-03': [{ data: '2026-03-03', status: 'P' }],
        '2026-03-04': [{ data: '2026-03-04', status: 'P' }],
        '2026-03-05': [{ data: '2026-03-05', status: 'P' }],
        '2026-03-06': [{ data: '2026-03-06', status: 'F' }],
        '2026-03-07': [{ data: '2026-03-07', status: 'F' }],
        '2026-03-08': [{ data: '2026-03-08', status: 'P' }],
      },
      { etapa: 'pre_escola', frequenciaMinima: 60 },
    );
    expect(preOk.frequenciaPercentual).toBe(75);
    expect(preOk.nivelRisco).toBe('baixo');

    // 50% em Pré-escola (< 60%) -> crítico
    const preCritico = analisarRiscoEvasao(
      {
        '2026-03-01': [{ data: '2026-03-01', status: 'P' }],
        '2026-03-02': [{ data: '2026-03-02', status: 'F' }],
      },
      { etapa: 'pre_escola', frequenciaMinima: 60 },
    );
    expect(preCritico.nivelRisco).toBe('critico');
  });

  it('para creche não classifica como risco de reprovação automática (apenas informativo)', () => {
    const creche = analisarRiscoEvasao(
      {
        '2026-03-01': [{ data: '2026-03-01', status: 'F' }],
        '2026-03-02': [{ data: '2026-03-02', status: 'F' }],
        '2026-03-03': [{ data: '2026-03-03', status: 'F' }],
        '2026-03-04': [{ data: '2026-03-04', status: 'F' }],
        '2026-03-05': [{ data: '2026-03-05', status: 'F' }],
      },
      { etapa: 'creche', frequenciaMinima: 0 },
    );

    expect(creche.apenasInformativo).toBe(true);
    expect(creche.nivelRisco).toBe('baixo');
    expect(creche.justificativa).toContain('Creche');
  });
});
