import {
  calcularFrequenciaLdb,
  hojeLocalIso,
  type EtapaFrequencia,
  type RegistroCargaHoraria,
} from './regraFrequenciaLdb';

export type NivelRiscoEvasao = 'baixo' | 'atencao' | 'critico';

export interface RegistroFrequenciaDia {
  data: string;
  status: string;
  tempo?: string;
  abonadaPelaEscola?: boolean;
}

export interface OpcoesAnaliseEvasao {
  diasConsecutivosAtencao?: number;
  diasConsecutivosCritico?: number;
  referenciaHojeIso?: string;
}

export interface ResultadoRiscoEvasao {
  faltasConsecutivas: number;
  faltasUltimos15Dias: number;
  frequenciaPercentual: number | null;
  nivelRisco: NivelRiscoEvasao;
  apenasInformativo: boolean;
  justificativa: string;
}

function statusEhFalta(status: string): boolean {
  const s = (status || '').trim().toUpperCase();
  return s === 'F' || s === 'AUSENTE' || s === 'FJ' || s === 'JUSTIFICADA';
}

function statusEhPresenca(status: string): boolean {
  const s = (status || '').trim().toUpperCase();
  return s === 'P' || s === 'PRESENTE';
}

function normalizarDataIso(data: string): string {
  const trimmed = (data || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) {
    const [d, m, y] = trimmed.split('/');
    return `${y}-${m}-${d}`;
  }
  return trimmed;
}

function diffDiasIso(dataIso: string, refIso: string): number {
  const [y1, m1, d1] = dataIso.split('-').map(Number);
  const [y2, m2, d2] = refIso.split('-').map(Number);
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return Number.POSITIVE_INFINITY;
  const t1 = new Date(y1, m1 - 1, d1).getTime();
  const t2 = new Date(y2, m2 - 1, d2).getTime();
  return Math.round((t2 - t1) / 86_400_000);
}

/**
 * Analisa registros diários de frequência de um aluno e retorna o risco precoce de evasão.
 */
export function analisarRiscoEvasao(
  registrosPorData: Record<string, RegistroFrequenciaDia[]>,
  regraFrequencia: { etapa: EtapaFrequencia; frequenciaMinima?: number },
  opcoes: OpcoesAnaliseEvasao = {},
): ResultadoRiscoEvasao {
  const diasAtencao = opcoes.diasConsecutivosAtencao ?? 3;
  const diasCritico = opcoes.diasConsecutivosCritico ?? 5;
  const etapa = regraFrequencia.etapa;

  const datasOrdenadas = Object.keys(registrosPorData || {})
    .map(normalizarDataIso)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();

  const registrosCarga: RegistroCargaHoraria[] = [];
  const resumoDias: Array<{ data: string; diaAusente: boolean; abonado: boolean }> = [];

  for (const dataIso of datasOrdenadas) {
    const itens = registrosPorData[dataIso] || [];
    if (itens.length === 0) continue;

    let tevePresenca = false;
    let teveAbono = false;
    let teveFaltaNaoAbonada = false;

    for (const item of itens) {
      const abonado = Boolean(item.abonadaPelaEscola);
      registrosCarga.push({
        cargaHoraria: 1,
        status: item.status,
        abonadaPelaEscola: abonado,
      });

      if (abonado) {
        teveAbono = true;
      } else if (statusEhPresenca(item.status)) {
        tevePresenca = true;
      } else if (statusEhFalta(item.status)) {
        teveFaltaNaoAbonada = true;
      }
    }

    // Só conta como dia letivo de ausência quando TODOS os tempos do dia foram falta sem abono/presença
    const diaAusente = !tevePresenca && !teveAbono && teveFaltaNaoAbonada;
    resumoDias.push({ data: dataIso, diaAusente, abonado: teveAbono });
  }

  // Sequência atual de dias letivos consecutivos com ausência (ignorando dias abonados)
  let faltasConsecutivas = 0;
  for (let i = resumoDias.length - 1; i >= 0; i -= 1) {
    const dia = resumoDias[i];
    if (dia.abonado) continue;
    if (dia.diaAusente) {
      faltasConsecutivas += 1;
    } else {
      break;
    }
  }

  const refHoje = opcoes.referenciaHojeIso || datasOrdenadas[datasOrdenadas.length - 1] || hojeLocalIso();
  const faltasUltimos15Dias = resumoDias.filter(
    (d) => d.diaAusente && diffDiasIso(d.data, refHoje) >= 0 && diffDiasIso(d.data, refHoje) <= 15,
  ).length;

  const avaliacaoFreq = calcularFrequenciaLdb({
    etapa,
    momento: 'acompanhamento',
    registros: registrosCarga,
  });
  const freqPct = avaliacaoFreq.frequenciaPercentual;

  if (etapa === 'creche') {
    const justificativa =
      faltasConsecutivas > 0
        ? `Acompanhamento informativo (Creche — sem retenção): ${faltasConsecutivas} dia(s) consecutivo(s) de ausência.`
        : 'Acompanhamento informativo (Creche — sem retenção).';
    return {
      faltasConsecutivas,
      faltasUltimos15Dias,
      frequenciaPercentual: freqPct,
      nivelRisco: 'baixo',
      apenasInformativo: true,
      justificativa,
    };
  }

  const minimoLdb = regraFrequencia.frequenciaMinima ?? (etapa === 'pre_escola' ? 60 : 75);
  const faixaAtencao = minimoLdb + 5; // 65% Pré-escola | 80% Fund./EJA

  const abaixoMinimoLdb = freqPct !== null && freqPct < minimoLdb;
  const abaixoFaixaSeguranca = freqPct !== null && freqPct < faixaAtencao;

  let nivelRisco: NivelRiscoEvasao = 'baixo';
  if (faltasConsecutivas >= diasCritico || abaixoMinimoLdb) {
    nivelRisco = 'critico';
  } else if (faltasConsecutivas >= diasAtencao || abaixoFaixaSeguranca) {
    nivelRisco = 'atencao';
  }

  const motivos: string[] = [];
  if (faltasConsecutivas >= diasAtencao) {
    motivos.push(`${faltasConsecutivas} dias letivos consecutivos de ausência`);
  }
  if (abaixoMinimoLdb && freqPct !== null) {
    motivos.push(`frequência de ${freqPct.toFixed(1).replace('.', ',')}% abaixo do mínimo legal (${minimoLdb}%)`);
  } else if (abaixoFaixaSeguranca && freqPct !== null) {
    motivos.push(`frequência em queda (${freqPct.toFixed(1).replace('.', ',')}% < ${faixaAtencao}%)`);
  }

  const justificativa =
    motivos.length > 0
      ? motivos.join(' e ').replace(/^./, (c) => c.toUpperCase()) + '.'
      : 'Frequência regular dentro da faixa esperada.';

  return {
    faltasConsecutivas,
    faltasUltimos15Dias,
    frequenciaPercentual: freqPct,
    nivelRisco,
    apenasInformativo: false,
    justificativa,
  };
}
