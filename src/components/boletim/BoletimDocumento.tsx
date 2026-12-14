import React from 'react';
import { getBimestrePorData } from '../../utils/dateUtils';
import { corNota, limitePontosBimestre } from '../../utils/corNota';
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
}

export interface FrequenciaBoletimItem {
  data: string;
  disciplina: string;
  status: string;
  participacao: string;
}

export interface BoletimDocumentoProps {
  alunoData: AlunoBoletimData;
  notas: NotaBoletimItem[];
  frequencias: FrequenciaBoletimItem[];
  pageBreak?: boolean;
  id?: string;
  className?: string;
}

export default function BoletimDocumento({
  alunoData,
  notas,
  frequencias,
  pageBreak = false,
  id,
  className = '',
}: BoletimDocumentoProps) {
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
      <div className="border-b-2 border-black pb-4 mb-6">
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
              <p><strong className="text-[9px]">ENDEREÇO:</strong> {alunoData.escola_endereco}</p>
              <p><strong className="text-[9px]">DIRETOR(A):</strong> {diretorExibicao || '---'}</p>
              {secretarioExibicao && (
                <p><strong className="text-[9px]">SECRETÁRIO(A):</strong> {secretarioExibicao}</p>
              )}
              <p><strong className="text-[9px]">DATA EMISSÃO:</strong> {new Date().toLocaleDateString('pt-BR')}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="text-center border-y border-black py-2 mb-6 bg-slate-50 print:bg-transparent">
        <h1 className="text-sm font-black uppercase tracking-[0.2em]">Boletim Individual</h1>
      </div>

      {/* Informações Aluno - Layout Totalmente Padronizado */}
      <div className="border-t border-l border-black mb-6">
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
            <p className="font-bold text-[10px] leading-none">{alunoData.ensino_modalidade}</p>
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
            <p className="font-bold text-[10px] uppercase leading-none">{alunoData.turma_turno}</p>
          </div>
        </div>
      </div>

      {/* Tabela de Notas e Faltas */}
      <div className="border border-black">
        <table className="boletim-tabela w-full text-[10px] border-collapse">
          <thead className="bg-transparent">
            {/* Bordas e fundo apenas nos <th>, nunca no <tr>: em html2canvas, tr com border-b ou bg-* pinta sobre a metade inferior das células com rowSpan */}
            <tr>
              <th rowSpan={2} className="boletim-th-disciplina bg-slate-50 print:bg-transparent border-r border-b border-black p-2 text-left uppercase w-48 align-middle leading-tight">Área / Componente Curricular</th>
              <th rowSpan={2} className="boletim-th-sm bg-slate-50 print:bg-transparent border-r border-b border-black p-1 text-center w-12 text-[8px] align-middle leading-tight">CH Anual</th>
              {bimestres.map(bim => (
                <th key={bim} colSpan={2} className="bg-slate-50 print:bg-transparent border-r border-b border-black p-1 text-center uppercase align-middle">{bim} Bimestre</th>
              ))}
              <th rowSpan={2} className="bg-slate-50 print:bg-transparent border-r border-b border-black p-1 text-center uppercase w-14 align-middle leading-tight">Recup.<br />Final</th>
              <th rowSpan={2} className="bg-slate-50 print:bg-transparent border-r border-b border-black p-1 text-center uppercase w-14 align-middle leading-tight">Total<br />Final</th>
              <th rowSpan={2} className="bg-slate-50 print:bg-transparent border-b border-black p-1 text-center uppercase w-16 align-middle leading-tight">Resultado</th>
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
              
              let somaMedias = 0;
              let bimestresComNota = 0;

              return (
                <tr key={disc} className="border-b border-[#e5e5e0] last:border-0 h-[25px]">
                  <td className="boletim-td-disciplina border-r border-black px-2 py-0.5 font-bold uppercase truncate max-w-[180px]">
                    {isEmpty ? '' : disc}
                  </td>
                  <td className="border-r border-black px-1 py-0.5 text-center text-slate-400">
                    {isEmpty ? '' : '---'}
                  </td>
                  {bimestres.map(bim => {
                    const notasBim = notasDisc.filter(n => n.bimestre.startsWith(bim[0]));
                    let somaBim = notasBim.length > 0 
                      ? notasBim.reduce((s, n) => s + (n.valor || 0), 0)
                      : null;
                    
                    if (somaBim !== null) {
                      const bimNumber = parseInt(bim[0]);
                      const maxLimit = (bimNumber === 1 || bimNumber === 2) ? 20 : 30;
                      if (somaBim > maxLimit) somaBim = maxLimit;
                      
                      somaMedias += somaBim;
                      bimestresComNota++;
                    }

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
                  <td className="border-r border-black px-1 py-0.5 text-center"></td>
                  <td className="border-r border-black px-1 py-0.5 text-center font-black" style={!isEmpty && bimestresComNota >= 4 ? { color: corNota(somaMedias, 100) } : undefined}>
                    {!isEmpty && bimestresComNota >= 4 ? somaMedias.toFixed(1) : ''}
                  </td>
                  <td className="boletim-td-resultado px-1 py-0.5 text-center text-[8px] font-bold">
                    {!isEmpty ? definirSituacaoPeriodo({
                      etapa: etapaFrequencia,
                      avaliacao: calcularFrequenciaLdb({
                        etapa: etapaFrequencia,
                        momento: momentoFrequencia,
                        registros: freqDisc.map(f => ({ cargaHoraria: 1, status: f.status })),
                      }),
                      notasSuficientes: bimestresComNota >= 4 ? somaMedias >= 50 : null,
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
