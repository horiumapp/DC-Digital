import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { getBimestrePorData } from '../../utils/dateUtils';
import { classeElipseNota, classeTextoNota, limitePontosBimestre } from '../../utils/corNota';
import BoletimDocumento, { AlunoBoletimData, NotaBoletimItem, FrequenciaBoletimItem } from '../boletim/BoletimDocumento';
import {
  coletarEstilosLinkParaClone,
  nomeArquivoRelatorioAluno,
  prepararEstilosNoCloneHtml2Canvas,
} from '../../utils/printRelatorio';

export type AlunoData = AlunoBoletimData;
export type NotaItem = NotaBoletimItem;
export type FrequenciaItem = FrequenciaBoletimItem;

interface BoletimTabProps {
  alunoData: AlunoData;
  notas: NotaItem[];
  frequencias: FrequenciaItem[];
}

export default function BoletimTab({ alunoData, notas, frequencias }: BoletimTabProps) {
  const bimestres = ['1º', '2º', '3º', '4º'];
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const [erroPdf, setErroPdf] = useState('');

  // Agrupar disciplinas únicas para a visão mobile
  const disciplinas = Array.from(new Set([
    ...notas.map(n => n.disciplina),
    ...frequencias.map(f => f.disciplina)
  ])).filter(d => d && d !== 'N/D').sort();

  const salvarPdf = async () => {
    const elemento = document.getElementById('boletim-view');
    if (!elemento) {
      setErroPdf('O boletim ainda não está pronto para salvar.');
      return;
    }
    setGerandoPdf(true);
    setErroPdf('');
    const host = elemento.parentElement;
    host?.classList.add('boletim-captura');
    try {
      const html2canvas = (await import('html2canvas-pro')).default;
      const { jsPDF } = await import('jspdf');
      const estilosLink = coletarEstilosLinkParaClone();
      const canvas = await html2canvas(elemento, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
        windowWidth: Math.max(document.documentElement.clientWidth, 1024),
        onclone: (clonedDoc) => prepararEstilosNoCloneHtml2Canvas(clonedDoc, estilosLink),
      });
      const pdf = new jsPDF('p', 'mm', 'a4');
      const largura = pdf.internal.pageSize.getWidth();
      const alturaPagina = pdf.internal.pageSize.getHeight();
      const alturaImagem = (canvas.height * largura) / canvas.width;
      const imagem = canvas.toDataURL('image/jpeg', 0.95);
      let restante = alturaImagem;
      let posicao = 0;
      pdf.addImage(imagem, 'JPEG', 0, posicao, largura, alturaImagem);
      restante -= alturaPagina;
      while (restante > 2) {
        posicao = restante - alturaImagem;
        pdf.addPage();
        pdf.addImage(imagem, 'JPEG', 0, posicao, largura, alturaImagem);
        restante -= alturaPagina;
      }
      pdf.save(`${nomeArquivoRelatorioAluno('Boletim', alunoData.nome)}.pdf`);
    } catch {
      setErroPdf('Não foi possível gerar o PDF. Tente de novo.');
    } finally {
      host?.classList.remove('boletim-captura');
      setGerandoPdf(false);
    }
  };

  const resumoDisciplinas = disciplinas.map(disciplina => {
    const notasDisciplina = notas.filter(nota => nota.disciplina === disciplina);
    const frequenciasDisciplina = frequencias.filter(frequencia => frequencia.disciplina === disciplina);
    const resultadosBimestres = bimestres.map(bimestre => {
      const notasBimestre = notasDisciplina.filter(nota => nota.bimestre.startsWith(bimestre[0]));
      let nota = notasBimestre.length > 0 ? notasBimestre.reduce((soma, item) => soma + (item.valor || 0), 0) : null;
      const numeroBimestre = parseInt(bimestre[0]);
      const limite = numeroBimestre <= 2 ? 20 : 30;
      if (nota !== null && nota > limite) nota = limite;
      const faltas = frequenciasDisciplina.filter(frequencia =>
        (frequencia.status === 'F' || frequencia.status === 'Ausente' || frequencia.status === 'FJ') && getBimestrePorData(frequencia.data).startsWith(bimestre[0])
      ).length;
      return { bimestre, nota, faltas };
    });
    const bimestresComNota = resultadosBimestres.filter(item => item.nota !== null).length;
    const total = bimestresComNota >= 4
      ? resultadosBimestres.reduce((soma, item) => soma + (item.nota ?? 0), 0)
      : null;
    const faltas = resultadosBimestres.reduce((soma, item) => soma + item.faltas, 0);
    return { disciplina, resultadosBimestres, total, faltas };
  });

  return (
    <div className="space-y-6">
      <div className="flex justify-end gap-3 no-print">
        <button
          type="button"
          onClick={() => void salvarPdf()}
          disabled={gerandoPdf}
          className="flex items-center gap-2 px-4 py-2 bg-[var(--dd-primary)] border border-[var(--dd-primary)] rounded-xl text-sm font-bold text-white hover:opacity-90 transition-all shadow-sm cursor-pointer disabled:opacity-60"
        >
          <Download className="w-4 h-4" /> {gerandoPdf ? 'Gerando PDF…' : 'Salvar PDF'}
        </button>
      </div>
      {erroPdf && <p className="text-sm font-semibold text-rose-700 no-print">{erroPdf}</p>}

      <section className="boletim-mobile-view md:hidden space-y-4" aria-label="Boletim resumido">
        <div className="rounded-2xl bg-[var(--dd-primary)] p-5 text-white shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-blue-200">Boletim individual</p>
          <h2 className="mt-1 text-lg font-black uppercase leading-tight">{alunoData.nome}</h2>
          <p className="mt-2 text-sm text-blue-100">{alunoData.turma_nome} · {alunoData.turma_turno.toUpperCase()}</p>
        </div>
        <div className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
          <div><p className="text-xs font-bold uppercase text-slate-400">Escola</p><p className="mt-1 font-bold text-slate-700">{alunoData.escola_nome}</p></div>
          <div><p className="text-xs font-bold uppercase text-slate-400">Matrícula</p><p className="mt-1 font-bold text-slate-700">{alunoData.matricula}</p></div>
          <div><p className="text-xs font-bold uppercase text-slate-400">Ano letivo</p><p className="mt-1 font-bold text-slate-700">{alunoData.turma_ano}</p></div>
          <div><p className="text-xs font-bold uppercase text-slate-400">Total de faltas</p><p className="mt-1 text-lg font-black text-slate-800">{frequencias.filter(f => f.status === 'F' || f.status === 'Ausente' || f.status === 'FJ').length}</p></div>
        </div>
        <div className="space-y-3">
          <h3 className="px-1 text-base font-black text-slate-800">Notas e frequência</h3>
          {resumoDisciplinas.length > 0 ? resumoDisciplinas.map(resumo => (
            <article key={resumo.disciplina} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex items-start justify-between gap-3 bg-slate-50 px-4 py-3">
                <h4 className="text-sm font-black uppercase text-slate-800">{resumo.disciplina}</h4>
                <span className={`shrink-0 rounded-full px-2 py-1 text-xs font-black ${resumo.total !== null ? `text-white ${classeElipseNota(resumo.total, 100)}` : 'bg-slate-200 text-slate-500'}`}>Total {resumo.total !== null ? resumo.total.toFixed(1) : '—'}</span>
              </div>
              <div className="grid grid-cols-2 gap-px bg-slate-200">
                {resumo.resultadosBimestres.map(resultado => (
                  <div key={resultado.bimestre} className="bg-white px-3 py-3">
                    <p className="text-xs font-black uppercase text-slate-400">{resultado.bimestre} bimestre</p>
                    <div className="mt-2 flex items-end justify-between gap-2"><span><span className="block text-[11px] font-bold uppercase text-slate-400">Nota</span><strong className={`text-lg ${resultado.nota !== null ? classeTextoNota(resultado.nota, limitePontosBimestre(resultado.bimestre)) : 'text-slate-800'}`}>{resultado.nota !== null ? resultado.nota.toFixed(1) : '—'}</strong></span><span className="text-right"><span className="block text-[11px] font-bold uppercase text-slate-400">Faltas</span><strong className="text-lg text-slate-800">{resultado.faltas || '—'}</strong></span></div>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm"><span className="font-bold text-slate-500">Faltas no componente</span><strong className="text-slate-800">{resumo.faltas}</strong></div>
            </article>
          )) : <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm font-medium text-slate-500">Ainda não há notas ou frequências disponíveis.</div>}
        </div>
      </section>

      <div className="boletim-oficial-host">
        <BoletimDocumento
          id="boletim-view"
          alunoData={alunoData}
          notas={notas}
          frequencias={frequencias}
        />
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        .boletim-oficial-host { display: none; }
        @media (min-width: 768px) {
          .boletim-oficial-host { display: block; }
        }
        .boletim-captura {
          display: block !important;
          position: fixed;
          left: -10000px;
          top: 0;
          width: 210mm;
          z-index: -1;
        }
        .boletim-captura #boletim-view {
          width: 210mm !important;
          max-width: 210mm !important;
        }
        @media print {
          @page {
            size: A4 portrait;
            margin: 10mm;
          }
          html, body {
            background: white !important;
            margin: 0 !important;
            padding: 0 !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .boletim-oficial-host {
            display: block !important;
            position: static !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          #boletim-view {
            position: static !important;
            width: 100% !important;
            max-width: none !important;
            border: none !important;
            padding: 0 !important;
            margin: 0 !important;
            box-shadow: none !important;
            display: block !important;
          }
          .no-print, .boletim-mobile-view { display: none !important; }
        }
      `}} />
    </div>
  );
}
