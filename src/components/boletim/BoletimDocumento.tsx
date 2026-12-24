import React from 'react';
import { getBimestrePorData } from '../../utils/dateUtils';
import { corNota, limitePontosBimestre } from '../../utils/corNota';
import { calcularNotasDisciplinaBoletim } from '../../utils/recuperacaoPeriodo';
import {
  exigeNotaNumerica,
  resolverRegraPorNomeLegado,
  type RegraAvaliacao,
} from '../../utils/regrasEnsino';
import { getEscolaLogo, isNomeValido } from '../../utils/escolaUtils';
import { APP_CONFIG } from '../../config/appConfig';
import {
  calcularFrequenciaLdb,
  classificarEtapaFrequencia,
  definirSituacaoPeriodo,
  hojeLocalIso,
  momentoDoAnoLetivo,
} from '../../utils/regraFrequenciaLdb';

export interface AlunoBoletimData {
  id: string;
  nome: string;
  escola_nome: string;
  escola_inep: string;
  escola_diretor: string;
  escola_secretario?: string;
  escola_endereco: string;
  turma_nome: string;
  turma_turno: string;
  turma_ano: string;
  matricula: string;
  data_nascimento: string;
  nome_responsavel: string;
  endereco: string;
  sexo: string;
  numero_aluno: number;
  ensino_modalidade: string;
  escola_logo_url?: string;
}

export interface NotaBoletimItem {
  disciplina: string;
  tipo: string;
  valor: number;
  valor_maximo: number;
  bimestre: string;
  avaliacao_id?: string | number;
  parent_id?: string | number | null;
  data?: string;
}

export interface FrequenciaBoletimItem {
  data: string;
  disciplina: string;
  status: string;
  participacao: string;
}

export interface ParecerBoletimItem {
  periodo: string;
  disciplina?: string;
  texto_parecer: string;
  campos_experiencia?: string[];
}

export interface BoletimDocumentoProps {
  alunoData: AlunoBoletimData;
  notas: NotaBoletimItem[];
  frequencias: FrequenciaBoletimItem[];
  pareceres?: ParecerBoletimItem[];
  regraAvaliacao?: RegraAvaliacao | null;
  pageBreak?: boolean;
  id?: string;
  className?: string;
}

const normalizarDisciplina = (valor: string): string =>
  valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .toUpperCase();

const COMPONENTES_ANOS_INICIAIS: { label: string; aliases: string[] }[] = [
  { label: 'LÍNGUA PORTUGUESA', aliases: ['LINGUA PORTUGUESA', 'PORTUGUES'] },
  { label: 'MATEMÁTICA', aliases: ['MATEMATICA'] },
  { label: 'CIÊNCIAS', aliases: ['CIENCIAS'] },
  { label: 'HISTÓRIA', aliases: ['HISTORIA'] },
  { label: 'GEOGRAFIA', aliases: ['GEOGRAFIA'] },
  { label: 'ED. FÍSICA', aliases: ['ED FISICA', 'EDUCACAO FISICA'] },
  { label: 'ARTE', aliases: ['ARTE', 'ARTES'] },
  { label: 'ENS. RELIGIOSO', aliases: ['ENS RELIGIOSO', 'ENSINO RELIGIOSO'] },
];

const PREVIEW_FICTICIO_ANOS_INICIAIS = true;

interface FicticioAnosIniciaisRow {
  bimestres: Record<string, { nota: number; conceito: string; faltas: number }>;
  totalGeral: number;
  recup: number | null;
  mediaFinal: number;
  conceitoFinal: string;
  resultado: string;
}

const DADOS_FICTICIOS_ANOS_INICIAIS: FicticioAnosIniciaisRow[] = [
  {
    bimestres: { '1º': { nota: 16.5, conceito: 'AS', faltas: 2 }, '2º': { nota: 17.0, conceito: 'AS', faltas: 1 }, '3º': { nota: 24.5, conceito: 'AS', faltas: 0 }, '4º': { nota: 25.0, conceito: 'AS', faltas: 2 } },
    totalGeral: 83.0, recup: null, mediaFinal: 83.0, conceitoFinal: 'AS', resultado: 'APROVADO',
  },
  {
    bimestres: { '1º': { nota: 8.5, conceito: 'ANS', faltas: 3 }, '2º': { nota: 9.0, conceito: 'ANS', faltas: 2 }, '3º': { nota: 12.0, conceito: 'ANS', faltas: 1 }, '4º': { nota: 14.5, conceito: 'ANS', faltas: 4 } },
    totalGeral: 44.0, recup: 46.0, mediaFinal: 46.0, conceitoFinal: 'ANS', resultado: 'PERMANECE',
  },
  {
    bimestres: { '1º': { nota: 14.0, conceito: 'AP', faltas: 1 }, '2º': { nota: 15.5, conceito: 'AS', faltas: 0 }, '3º': { nota: 22.0, conceito: 'AS', faltas: 2 }, '4º': { nota: 23.5, conceito: 'AS', faltas: 1 } },
    totalGeral: 75.0, recup: null, mediaFinal: 75.0, conceitoFinal: 'AS', resultado: 'APROVADO',
  },
  {
    bimestres: { '1º': { nota: 12.0, conceito: 'AP', faltas: 0 }, '2º': { nota: 11.5, conceito: 'AP', faltas: 1 }, '3º': { nota: 16.5, conceito: 'AP', faltas: 1 }, '4º': { nota: 19.0, conceito: 'AS', faltas: 3 } },
    totalGeral: 59.0, recup: null, mediaFinal: 59.0, conceitoFinal: 'AP', resultado: 'APROVADO',
  },
  {
    bimestres: { '1º': { nota: 9.5, conceito: 'ANS', faltas: 2 }, '2º': { nota: 10.5, conceito: 'AP', faltas: 0 }, '3º': { nota: 14.0, conceito: 'ANS', faltas: 1 }, '4º': { nota: 15.0, conceito: 'AP', faltas: 1 } },
    totalGeral: 49.0, recup: 58.0, mediaFinal: 58.0, conceitoFinal: 'AP', resultado: 'APROVADO',
  },
  {
    bimestres: { '1º': { nota: 18.0, conceito: 'AS', faltas: 0 }, '2º': { nota: 19.0, conceito: 'AS', faltas: 0 }, '3º': { nota: 27.0, conceito: 'AS', faltas: 1 }, '4º': { nota: 28.0, conceito: 'AS', faltas: 0 } },
    totalGeral: 92.0, recup: null, mediaFinal: 92.0, conceitoFinal: 'AS', resultado: 'APROVADO',
  },
  {
    bimestres: { '1º': { nota: 15.0, conceito: 'AS', faltas: 1 }, '2º': { nota: 16.0, conceito: 'AS', faltas: 0 }, '3º': { nota: 21.0, conceito: 'AS', faltas: 0 }, '4º': { nota: 22.5, conceito: 'AS', faltas: 1 } },
    totalGeral: 74.5, recup: null, mediaFinal: 74.5, conceitoFinal: 'AS', resultado: 'APROVADO',
  },
  {
    bimestres: { '1º': { nota: 17.5, conceito: 'AS', faltas: 0 }, '2º': { nota: 18.0, conceito: 'AS', faltas: 1 }, '3º': { nota: 26.0, conceito: 'AS', faltas: 0 }, '4º': { nota: 27.5, conceito: 'AS', faltas: 1 } },
    totalGeral: 89.0, recup: null, mediaFinal: 89.0, conceitoFinal: 'AS', resultado: 'APROVADO',
  },
];

const TURNO_ANOS_INICIAIS_MAP: Record<string, string> = {
  MANHA: 'MATUTINO',
  TARDE: 'VESPERTINO',
  NOITE: 'NOTURNO',
};

const formatarTurnoAnosIniciais = (turno?: string): string => {
  const bruto = (turno || '').trim();
  if (!bruto) return '---';
  const chave = bruto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  return TURNO_ANOS_INICIAIS_MAP[chave] || bruto.toUpperCase();
};

export default function BoletimDocumento({
  alunoData,
  notas,
  frequencias,
  pareceres = [],
  regraAvaliacao,
  pageBreak = false,
  id,
  className = '',
}: BoletimDocumentoProps) {
  const regraEfetiva =
    regraAvaliacao ?? resolverRegraPorNomeLegado(alunoData.turma_nome, alunoData.ensino_modalidade);
  const modoParecerDescritivo = !exigeNotaNumerica(regraEfetiva);
  const ehAnosIniciais = !modoParecerDescritivo && regraEfetiva.etapa_id === 'FUNDAMENTAL_I';
  const bimestres = ['1º', '2º', '3º', '4º'];
  const etapaFrequencia = classificarEtapaFrequencia(alunoData.ensino_modalidade, alunoData.turma_nome);
  const fimAnoLetivo = APP_CONFIG.PERIODOS.find(periodo => periodo.id === 'ÚNICO')?.dataFim || '';
  const momentoFrequencia = momentoDoAnoLetivo(hojeLocalIso(), fimAnoLetivo);
  const faltaNaCarga = (status: string) => status === 'F' || status === 'Ausente' || status === 'FJ';

  const diretorExibicao = isNomeValido(alunoData.escola_diretor) ? (alunoData.escola_diretor || '').trim() : '';
  const secretarioExibicao = isNomeValido(alunoData.escola_secretario) ? (alunoData.escola_secretario || '').trim() : '';
  const logoEscola = getEscolaLogo({
    logo_url: alunoData.escola_logo_url,
    nome: alunoData.escola_nome,
  });
  const nomeEscola = (alunoData.escola_nome || '').trim() || 'Escola';
  const emitidoEm = new Date();
  const dataEmissao = emitidoEm.toLocaleDateString('pt-BR');
  const horaEmissao = emitidoEm.toLocaleTimeString('pt-BR');

  // Agrupar disciplinas únicas
  const disciplinas = Array.from(new Set([
    ...notas.map(n => n.disciplina),
    ...frequencias.map(f => f.disciplina)
  ])).filter(d => d && d !== 'N/D').sort();

  // Lógica para extrair Série e Turma
  const parts = alunoData.turma_nome.split(' ');
  const serie = parts.length > 1 ? parts.slice(0, -1).join(' ').toUpperCase() : alunoData.turma_nome.toUpperCase();
  const turmaLetra = parts[parts.length - 1]?.length === 1 ? parts[parts.length - 1].toUpperCase() : '---';

  // Garantir um mínimo de 12 linhas na tabela para estética de documento oficial
  const minRows = 12;
  const disciplinasPadded = [...disciplinas];
  while (disciplinasPadded.length < minRows) {
    disciplinasPadded.push(`EMPTY_${disciplinasPadded.length}`);
  }

  return (
    <div
      id={id}
      className={`boletim-doc bg-white border border-slate-300 p-8 shadow-sm max-w-[21cm] mx-auto print:shadow-none print:border-none print:p-0 print:m-0 print:max-w-none print:break-inside-avoid ${
        pageBreak ? 'boletim-page' : ''
      } ${className}`}
    >
      {/* Header Documento Oficial */}
      <div className={`border-b-2 border-black ${ehAnosIniciais ? 'pb-1.5 mb-2' : 'pb-4 mb-6'}`}>
        <div className="flex items-center justify-between gap-4">
          {/* Lado Esquerdo: Escola do aluno */}
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-20 h-20 flex-shrink-0 flex items-center justify-center">
              <img
                src={logoEscola}
                alt={`Logo da ${nomeEscola}`}
                className="w-full h-full object-contain"
                onError={(e) => {
                  e.currentTarget.src = '/semed.png';
                }}
              />
            </div>
            <div className="space-y-0 min-w-0">
              <h2 className="text-sm font-black uppercase leading-tight break-words">
                {nomeEscola}
              </h2>
            </div>
          </div>

          <div className="self-stretch w-[1px] bg-black/20 my-1 flex-shrink-0" />

          {/* Lado Direito: Dados da escola */}
          <div className="flex items-center flex-1 justify-end min-w-0">
            <div className="text-[10px] space-y-1 text-right">
              <p><strong className="text-[9px]">ESCOLA:</strong> {alunoData.escola_nome}</p>
              {ehAnosIniciais && (
                <p><strong className="text-[9px]">CÓDIGO INEP:</strong> {alunoData.escola_inep || '---'}</p>
              )}
              <p><strong className="text-[9px]">ENDEREÇO:</strong> {alunoData.escola_endereco}</p>
              {!ehAnosIniciais && (
                <>
                  <p><strong className="text-[9px]">DIRETOR(A):</strong> {diretorExibicao || '---'}</p>
                  {secretarioExibicao && (
                    <p><strong className="text-[9px]">SECRETÁRIO(A):</strong> {secretarioExibicao}</p>
                  )}
                </>
              )}
              <p><strong className="text-[9px]">DATA EMISSÃO:</strong> {new Date().toLocaleDateString('pt-BR')}</p>
            </div>
          </div>
        </div>
      </div>

      <div className={`text-center border-y border-black ${ehAnosIniciais ? 'py-1.5 mb-2' : 'py-2 mb-6'} bg-slate-50 print:bg-transparent`}>
        <h1 className="text-sm font-black uppercase tracking-[0.2em]">
          {modoParecerDescritivo ? 'Relatório de Acompanhamento / Parecer Descritivo' : 'Boletim Individual'}
        </h1>
      </div>

      {/* Informações Aluno - Layout Totalmente Padronizado */}
      <div className={`border-t border-l border-black ${ehAnosIniciais ? 'mb-2' : 'mb-6'}`}>
        {/* Linha 1 */}
        <div className="flex w-full">
          <div className="border-r border-b border-black p-2 w-[20%]">
            <p className="font-bold text-[8px] text-slate-500 uppercase leading-none mb-1">Matrícula</p>
            <p className="font-bold text-[10px] leading-none">{alunoData.matricula}</p>
          </div>
          <div className="border-r border-b border-black p-2 w-[12%] text-center">
            <p className="font-bold text-[8px] text-slate-500 uppercase leading-none mb-1">Nº Aluno</p>
            <p className="font-bold text-[10px] leading-none">{alunoData.numero_aluno || '---'}</p>
          </div>
          <div className="border-r border-b border-black p-2 flex-1">
            <p className="font-bold text-[8px] text-slate-500 uppercase leading-none mb-1">Nome do Aluno</p>
            <p className="font-bold text-[10px] uppercase leading-none">{alunoData.nome}</p>
          </div>
        </div>
        
        {/* Linha 2 */}
        <div className="flex w-full">
          <div className="border-r border-b border-black p-2 w-[40%]">
            <p className="font-bold text-[8px] text-slate-500 uppercase leading-none mb-1">Ensino / Modalidade</p>
            <p className="font-bold text-[10px] leading-none">{ehAnosIniciais ? 'Ensino Fundamental Anos Iniciais (1º ao 5º ano)' : alunoData.ensino_modalidade}</p>
          </div>
          <div className="border-r border-b border-black p-2 w-[15%] text-center">
            <p className="font-bold text-[8px] text-slate-500 uppercase leading-none mb-1">Ano Letivo</p>
            <p className="font-bold text-[10px] leading-none">{alunoData.turma_ano}</p>
          </div>
          <div className="border-r border-b border-black p-2 w-[15%] text-center">
            <p className="font-bold text-[8px] text-slate-500 uppercase leading-none mb-1">Série</p>
            <p className="font-bold text-[10px] leading-none">{serie}</p>
          </div>
          <div className="border-r border-b border-black p-2 w-[10%] text-center">
            <p className="font-bold text-[8px] text-slate-500 uppercase leading-none mb-1">Turma</p>
            <p className="font-bold text-[10px] leading-none">{turmaLetra}</p>
          </div>
          <div className="border-r border-b border-black p-2 w-[20%] text-center">
            <p className="font-bold text-[8px] text-slate-500 uppercase leading-none mb-1">Turno</p>
            <p className="font-bold text-[10px] uppercase leading-none">{ehAnosIniciais ? formatarTurnoAnosIniciais(alunoData.turma_turno) : alunoData.turma_turno}</p>
          </div>
        </div>
      </div>

      {modoParecerDescritivo ? (
        <div className="mb-8 border border-black text-[10px]">
          <div className="border-b border-black bg-slate-50 px-3 py-2 font-bold uppercase print:bg-transparent">
            Acompanhamento do Desenvolvimento (Educação Infantil — LDB Art. 31)
          </div>
          {pareceres.length > 0 ? (
            <div className="divide-y divide-black">
              {pareceres.map((p, idx) => (
                <div key={`${p.periodo}-${idx}`} className="p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold uppercase">{p.periodo}</span>
                    {p.campos_experiencia && p.campos_experiencia.length > 0 && (
                      <span className="text-[8px] text-slate-600">
                        Campos: {p.campos_experiencia.join(' · ')}
                      </span>
                    )}
                  </div>
                  <p className="leading-relaxed whitespace-pre-line">{p.texto_parecer}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="p-4 text-center text-slate-500">
              Nenhum parecer descritivo registrado até o momento.
            </p>
          )}
          <div className="border-t border-black bg-slate-50 px-3 py-1.5 text-right font-bold uppercase print:bg-transparent">
            Total de faltas registradas: {frequencias.filter(f => faltaNaCarga(f.status)).length}
          </div>
        </div>
      ) : ehAnosIniciais ? (
      <>
      {/* Tabela de Notas, Conceitos e Faltas — Ensino Fundamental Anos Iniciais (1º ao 5º ano) */}
      <div className="border border-black">
        <table className="boletim-tabela boletim-tabela-iniciais w-full table-fixed border-collapse">
          <colgroup>
            <col style={{ width: '16.5%' }} />
            {bimestres.map(bim => (
              <React.Fragment key={`${bim}-col`}>
                <col style={{ width: '5.8%' }} />
                <col style={{ width: '3.6%' }} />
                <col style={{ width: '3.5%' }} />
              </React.Fragment>
            ))}
            <col style={{ width: '4.6%' }} />
            <col style={{ width: '4.6%' }} />
            <col style={{ width: '4.2%' }} />
            <col style={{ width: '5.0%' }} />
            <col style={{ width: '13.5%' }} />
          </colgroup>
          <thead className="bg-transparent">
            <tr>
              <th rowSpan={2} className="boletim-th-disciplina bg-slate-50 print:bg-transparent border-r border-b border-black px-1 py-1 text-center uppercase align-middle leading-tight">Componente<br />Curricular</th>
              {bimestres.map(bim => (
                <th key={bim} colSpan={3} className="boletim-th-bimestre bg-slate-50 print:bg-transparent border-r border-b border-black px-0.5 py-1 text-center uppercase align-middle">{bim} Bimestre</th>
              ))}
              <th rowSpan={2} className="boletim-th-vertical-rowspan bg-slate-50 print:bg-transparent border-r border-b border-black uppercase">
                <div className="boletim-th-vertical-wrap-tall">
                  <span className="boletim-texto-vertical-multi">Total Geral<br />de Pontos</span>
                </div>
              </th>
              <th rowSpan={2} className="boletim-th-vertical-rowspan bg-slate-50 print:bg-transparent border-r border-b border-black uppercase">
                <div className="boletim-th-vertical-wrap-tall">
                  <span className="boletim-texto-vertical-multi">Nota<br />Recuperação</span>
                </div>
              </th>
              <th rowSpan={2} className="boletim-th-vertical-rowspan bg-slate-50 print:bg-transparent border-r border-b border-black uppercase">
                <div className="boletim-th-vertical-wrap-tall">
                  <span className="boletim-texto-vertical">Média Final</span>
                </div>
              </th>
              <th rowSpan={2} className="boletim-th-vertical-rowspan bg-slate-50 print:bg-transparent border-r border-b border-black uppercase">
                <div className="boletim-th-vertical-wrap-tall">
                  <span className="boletim-texto-vertical">Conceito Final</span>
                </div>
              </th>
              <th rowSpan={2} className="bg-slate-50 print:bg-transparent border-b border-black px-0.5 py-1 text-center uppercase align-middle leading-tight">Resultado<br />Final</th>
            </tr>
            <tr>
              {bimestres.map(bim => (
                <React.Fragment key={`${bim}-sub`}>
                  <th className="boletim-th-sm bg-slate-50/50 print:bg-transparent border-r border-b border-black px-0.5 py-1 text-center uppercase leading-tight">
                    Total de<br />Pontos<br />
                    <span className="font-normal normal-case">(0 a {limitePontosBimestre(bim)})</span>
                  </th>
                  <th className="boletim-th-vertical bg-slate-50/50 print:bg-transparent border-r border-b border-black uppercase">
                    <div className="boletim-th-vertical-wrap">
                      <span className="boletim-texto-vertical">Conceitos</span>
                    </div>
                  </th>
                  <th className="boletim-th-vertical bg-slate-50/50 print:bg-transparent border-r border-b border-black uppercase">
                    <div className="boletim-th-vertical-wrap">
                      <span className="boletim-texto-vertical">Faltas</span>
                    </div>
                  </th>
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {COMPONENTES_ANOS_INICIAIS.map((comp, rowIdx) => {
              const notasDisc = notas.filter(n => comp.aliases.includes(normalizarDisciplina(n.disciplina || '')));
              const freqDisc = frequencias.filter(f => comp.aliases.includes(normalizarDisciplina(f.disciplina || '')));

              const {
                bimestresNotas,
                somaBimestres,
                bimestresComNota,
                recupFinal,
                recupMaximo,
                totalFinal,
              } = calcularNotasDisciplinaBoletim(notasDisc);

              const ficticio = PREVIEW_FICTICIO_ANOS_INICIAIS ? DADOS_FICTICIOS_ANOS_INICIAIS[rowIdx] : null;
              const possuiRegistros = notasDisc.length > 0 || freqDisc.length > 0;

              const totalGeralExibir = ficticio ? ficticio.totalGeral : (bimestresComNota > 0 ? somaBimestres : null);
              const recupExibir = ficticio ? ficticio.recup : recupFinal;
              const mediaFinalExibir = ficticio ? ficticio.mediaFinal : totalFinal;
              const conceitoFinalExibir = ficticio ? ficticio.conceitoFinal : '';
              const resultadoExibir = ficticio
                ? ficticio.resultado
                : possuiRegistros
                  ? definirSituacaoPeriodo({
                      etapa: etapaFrequencia,
                      avaliacao: calcularFrequenciaLdb({
                        etapa: etapaFrequencia,
                        momento: momentoFrequencia,
                        registros: freqDisc.map(f => ({ cargaHoraria: 1, status: f.status })),
                      }),
                      notasSuficientes: bimestresComNota >= 4 && totalFinal !== null ? totalFinal >= 50 : null,
                    })
                  : '';

              return (
                <tr key={comp.label} className="border-b border-[#e5e5e0] last:border-0 h-[25px]">
                  <td className="boletim-td-disciplina border-r border-black px-1 py-0.5 text-[7.5px] font-bold uppercase truncate">
                    {comp.label}
                  </td>
                  {bimestres.map(bim => {
                    const bimFicticio = ficticio?.bimestres[bim];
                    const somaBim = bimFicticio ? bimFicticio.nota : (bimestresNotas[bim] ?? null);
                    const conceitoBim = bimFicticio ? bimFicticio.conceito : '';
                    const faltasBim = bimFicticio
                      ? bimFicticio.faltas
                      : freqDisc.filter(f =>
                          faltaNaCarga(f.status) &&
                          getBimestrePorData(f.data).startsWith(bim[0])
                        ).length;

                    return (
                      <React.Fragment key={`${comp.label}-${bim}`}>
                        <td className="border-r border-black px-0.5 py-0.5 text-[8px] text-center font-medium" style={somaBim !== null ? { color: corNota(somaBim, limitePontosBimestre(bim)) } : undefined}>
                          {somaBim !== null ? somaBim.toFixed(1) : ''}
                        </td>
                        <td className="border-r border-black px-0.5 py-0.5 text-[8px] text-center text-slate-600 font-medium">
                          {conceitoBim}
                        </td>
                        <td className="border-r border-black px-0.5 py-0.5 text-[8px] text-center text-slate-500">
                          {faltasBim > 0 ? faltasBim : ''}
                        </td>
                      </React.Fragment>
                    );
                  })}
                  <td className="border-r border-black px-0.5 py-0.5 text-[8px] text-center font-medium" style={totalGeralExibir !== null && (ficticio || bimestresComNota >= 4) ? { color: corNota(totalGeralExibir, 100) } : undefined}>
                    {totalGeralExibir !== null ? totalGeralExibir.toFixed(1) : ''}
                  </td>
                  <td className="border-r border-black px-0.5 py-0.5 text-[8px] text-center font-medium" style={recupExibir !== null ? { color: corNota(recupExibir, ficticio ? 100 : recupMaximo) } : undefined}>
                    {recupExibir !== null ? recupExibir.toFixed(1) : ''}
                  </td>
                  <td className="border-r border-black px-0.5 py-0.5 text-[8px] text-center font-black" style={mediaFinalExibir !== null ? { color: corNota(mediaFinalExibir, 100) } : undefined}>
                    {mediaFinalExibir !== null ? mediaFinalExibir.toFixed(1) : ''}
                  </td>
                  <td className="border-r border-black px-0.5 py-0.5 text-[8px] text-center text-slate-600 font-medium">
                    {conceitoFinalExibir}
                  </td>
                  <td className="boletim-td-resultado px-0.5 py-0.5 text-center text-[6.5px] font-bold break-words">
                    {resultadoExibir}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td
                colSpan={14}
                className="bg-slate-50 print:bg-transparent border-t border-r border-black px-2 py-1.5 text-[8px] font-bold text-slate-700 align-middle"
              >
                Situação Final:{PREVIEW_FICTICIO_ANOS_INICIAIS ? ' APROVADO' : ''}
              </td>
              <td
                colSpan={4}
                className="boletim-total-faltas-box border-t border-l border-black bg-white p-1.5 align-top"
              >
                <p className="text-[7px] font-bold uppercase leading-none mb-1 text-slate-500">Total de Faltas</p>
                <p className="text-[11px] font-black leading-none text-right pr-2">
                  {PREVIEW_FICTICIO_ANOS_INICIAIS ? 33 : frequencias.filter(f => faltaNaCarga(f.status)).length}
                </p>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      {/* Assinatura dos Pais ou Responsáveis e Legenda — Fundamental Anos Iniciais */}
      <div className="relative border border-black mt-2 text-slate-900">
        <img
          src="/Selo.png"
          alt="Selo"
          className="pointer-events-none select-none absolute right-6 top-[42%] -translate-y-1/2 w-[106px] h-[106px] object-contain opacity-85 -rotate-12 mix-blend-multiply"
        />
        <div className="border-b border-black bg-slate-50 print:bg-transparent px-2 py-1 text-center text-[8px] font-bold uppercase">
          ASSINATURA DOS PAIS OU RESPONSÁVEIS:
        </div>
        {bimestres.map(bim => (
          <div
            key={`assinatura-resp-${bim}`}
            className="border-b border-black px-2 py-1.5 text-[8px] font-bold uppercase h-[26px] flex items-center"
          >
            {bim} BIMESTRE:
          </div>
        ))}
        <div className="px-2 py-1.5 text-[8.5px] leading-snug space-y-0.5">
          <p>Média mínima para aprovação: 5,0</p>
          <p>Regime de Progressão Continuada (Ciclos) - Resolução 001/2020 de 30 de janeiro de 2020 do CME/Lábrea ( Só há retenção no 3º e 5º ano, término de Ciclo ).</p>
          <p className="font-bold">AS - Aprendizagem Satisfatória &nbsp; ANS - Aprendizagem não Satisfatória</p>
        </div>
      </div>
      </>
      ) : (
      /* Tabela de Notas e Faltas (Anos Finais e demais modalidades numéricas — preservada) */
      <div className="border border-black">
        <table className="boletim-tabela w-full border-collapse text-[10px]">
          <thead className="bg-transparent">
            {/* Bordas e fundo apenas nos <th>, nunca no <tr>: em html2canvas, tr com border-b ou bg-* pinta sobre a metade inferior das células com rowSpan */}
            <tr>
              <th rowSpan={2} className="boletim-th-disciplina bg-slate-50 print:bg-transparent border-r border-b border-black p-2 text-left uppercase align-middle leading-tight w-48">Área / Componente Curricular</th>
              <th rowSpan={2} className="boletim-th-sm bg-slate-50 print:bg-transparent border-r border-b border-black p-1 text-center text-[8px] align-middle leading-tight w-12">CH Anual</th>
              {bimestres.map(bim => (
                <th key={bim} colSpan={2} className="bg-slate-50 print:bg-transparent border-r border-b border-black p-1 text-center uppercase align-middle">{bim} Bimestre</th>
              ))}
              <th rowSpan={2} className="bg-slate-50 print:bg-transparent border-r border-b border-black p-1 text-center uppercase align-middle leading-tight w-14">Recup.<br />Final</th>
              <th rowSpan={2} className="bg-slate-50 print:bg-transparent border-r border-b border-black p-1 text-center uppercase align-middle leading-tight w-14">Total<br />Final</th>
              <th rowSpan={2} className="bg-slate-50 print:bg-transparent border-b border-black p-1 text-center uppercase align-middle leading-tight w-16">Resultado</th>
            </tr>
            <tr className="text-[8px]">
              {bimestres.map(bim => (
                <React.Fragment key={`${bim}-sub`}>
                  <th className="boletim-th-sm bg-slate-50/50 print:bg-transparent border-r border-b border-black p-1 text-center">Nota</th>
                  <th className="boletim-th-sm bg-slate-50/50 print:bg-transparent border-r border-b border-black p-1 text-center">Faltas</th>
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {disciplinasPadded.map((disc) => {
              const isEmpty = disc.startsWith('EMPTY_');
              const notasDisc = isEmpty ? [] : notas.filter(n => n.disciplina === disc);
              const freqDisc = isEmpty ? [] : frequencias.filter(f => f.disciplina === disc);
              
              const {
                bimestresNotas,
                bimestresComNota,
                recupFinal,
                recupMaximo,
                totalFinal,
              } = calcularNotasDisciplinaBoletim(notasDisc);

              return (
                <tr key={disc} className="border-b border-[#e5e5e0] last:border-0 h-[25px]">
                  <td className="boletim-td-disciplina border-r border-black px-2 py-0.5 font-bold uppercase truncate max-w-[180px]">
                    {isEmpty ? '' : disc}
                  </td>
                  <td className="border-r border-black px-1 py-0.5 text-center text-slate-400">
                    {isEmpty ? '' : '---'}
                  </td>
                  {bimestres.map(bim => {
                    const somaBim = isEmpty ? null : bimestresNotas[bim] ?? null;

                    const faltasBim = freqDisc.filter(f =>
                      faltaNaCarga(f.status) &&
                      getBimestrePorData(f.data).startsWith(bim[0])
                    ).length;

                    return (
                      <React.Fragment key={`${disc}-${bim}`}>
                        <td className="border-r border-black px-1 py-0.5 text-center font-medium" style={!isEmpty && somaBim !== null ? { color: corNota(somaBim, limitePontosBimestre(bim)) } : undefined}>
                          {!isEmpty && somaBim !== null ? somaBim.toFixed(1) : ''}
                        </td>
                        <td className="border-r border-black px-1 py-0.5 text-center text-slate-500">
                          {!isEmpty && faltasBim > 0 ? faltasBim : ''}
                        </td>
                      </React.Fragment>
                    );
                  })}
                  <td className="border-r border-black px-1 py-0.5 text-center font-medium" style={!isEmpty && recupFinal !== null ? { color: corNota(recupFinal, recupMaximo) } : undefined}>
                    {!isEmpty && recupFinal !== null ? recupFinal.toFixed(1) : ''}
                  </td>
                  <td className="border-r border-black px-1 py-0.5 text-center font-black" style={!isEmpty && totalFinal !== null ? { color: corNota(totalFinal, 100) } : undefined}>
                    {!isEmpty && totalFinal !== null ? totalFinal.toFixed(1) : ''}
                  </td>
                  <td className="boletim-td-resultado px-1 py-0.5 text-center text-[8px] font-bold">
                    {!isEmpty ? definirSituacaoPeriodo({
                      etapa: etapaFrequencia,
                      avaliacao: calcularFrequenciaLdb({
                        etapa: etapaFrequencia,
                        momento: momentoFrequencia,
                        registros: freqDisc.map(f => ({ cargaHoraria: 1, status: f.status })),
                      }),
                      notasSuficientes: bimestresComNota >= 4 && totalFinal !== null ? totalFinal >= 50 : null,
                    }) : ''}
                  </td>
                </tr>
              );
            })}
          </tbody>
          {/* Rodapé da Tabela com Total de Faltas alinhado à coluna Recup. Final */}
          <tfoot>
            <tr>
              <td
                colSpan={10}
                className="bg-slate-50 print:bg-transparent border-t border-r border-black p-0"
              />
              <td
                colSpan={3}
                className="boletim-total-faltas-box border-t border-l border-black bg-white p-1.5 align-top"
              >
                <p className="text-[7px] font-bold uppercase leading-none mb-1 text-slate-500">Total de Faltas</p>
                <p className="text-[11px] font-black leading-none text-right pr-2">
                  {frequencias.filter(f => faltaNaCarga(f.status)).length}
                </p>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      )}

      <div className="aluno-doc-assinaturas">
        <div className="aluno-doc-assinaturas-linhas">
          <div>
            <span className="dec-assinatura-linha" />
            <small>SECRETÁRIO(A)</small>
            <em>{secretarioExibicao || '—'}</em>
          </div>
          <div>
            <span className="dec-assinatura-linha" />
            <small>DIRETOR(A)</small>
            <em>{diretorExibicao || '—'}</em>
          </div>
        </div>
      </div>
      <p className="aluno-horario-doc-foot">
        Documento gerado em {dataEmissao} às {horaEmissao} — DC Digital
      </p>
    </div>
  );
}
