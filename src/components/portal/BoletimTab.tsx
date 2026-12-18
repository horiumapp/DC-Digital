import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { getBimestrePorData } from '../../utils/dateUtils';
import { classeElipseNota, classeTextoNota, limitePontosBimestre } from '../../utils/corNota';
import { calcularNotasDisciplinaBoletim } from '../../utils/recuperacaoPeriodo';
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
    const { bimestresNotas, recupFinal, recupMaximo, totalFinal } = calcularNotasDisciplinaBoletim(notasDisciplina);
    const resultadosBimestres = bimestres.map(bimestre => {
      const nota = bimestresNotas[bimestre] ?? null;
      const faltas = frequenciasDisciplina.filter(frequencia =>
        (frequencia.status === 'F' || frequencia.status === 'Ausente' || frequencia.status === 'FJ') && getBimestrePorData(frequencia.data).startsWith(bimestre[0])
      ).length;
      return { bimestre, nota, faltas };
    });
    const faltas = resultadosBimestres.reduce((soma, item) => soma + item.faltas, 0);
    return { disciplina, resultadosBimestres, recupFinal, recupMaximo, total: totalFinal, faltas };
  });

  return (
    <div className="space-y-6">
      <div className="no-print flex justify-end gap-3">
        <button
          type="button"
          onClick={() => void salvarPdf()}
          disabled={gerandoPdf}
          className="dd-btn-primary h-9 gap-2 px-4 text-xs"
        >
          <Download className="h-4 w-4" /> {gerandoPdf ? 'Gerando PDF…' : 'Salvar PDF'}
        </button>
      </div>
      {erroPdf && <p className="no-print text-sm font-semibold text-[var(--dd-danger)]">{erroPdf}</p>}

      <section className="boletim-mobile-view space-y-4 md:hidden" aria-label="Boletim resumido">
        <div className="rounded-2xl bg-[var(--dd-primary-solid)] p-5 text-[var(--dd-primary-fg)] shadow-sm">
          <p className="text-xs font-medium opacity-80">Boletim individual</p>
          <h2 className="mt-1 text-lg font-bold uppercase leading-tight">{alunoData.nome}</h2>
          <p className="mt-1.5 text-sm opacity-90">{alunoData.turma_nome} · {alunoData.turma_turno.toUpperCase()}</p>
        </div>
        <div className="dd-card grid grid-cols-2 gap-3 p-4 text-sm">
          <div>
            <p className="text-xs font-medium text-[var(--dd-ink-subtle)]">Escola</p>
            <p className="mt-0.5 font-semibold text-[var(--dd-ink)]">{alunoData.escola_nome}</p>
          </div>
          <div>
            <p className="text-xs font-medium text-[var(--dd-ink-subtle)]">Matrícula</p>
            <p className="mt-0.5 font-mono text-xs font-semibold dd-tabular text-[var(--dd-ink)]">{alunoData.matricula}</p>
          </div>
          <div>
            <p className="text-xs font-medium text-[var(--dd-ink-subtle)]">Ano letivo</p>
            <p className="mt-0.5 font-semibold dd-tabular text-[var(--dd-ink)]">{alunoData.turma_ano}</p>
          </div>
          <div>
            <p className="text-xs font-medium text-[var(--dd-ink-subtle)]">Total de faltas</p>
            <p className="mt-0.5 text-lg font-bold dd-tabular text-[var(--dd-ink)]">
              {frequencias.filter(f => f.status === 'F' || f.status === 'Ausente' || f.status === 'FJ').length}
            </p>
          </div>
        </div>
        <div className="space-y-3">
          <h3 className="px-1 text-base font-semibold text-[var(--dd-ink)]">Notas e frequência</h3>
          {resumoDisciplinas.length > 0 ? resumoDisciplinas.map(resumo => (
            <article key={resumo.disciplina} className="dd-card overflow-hidden">
              <div className="flex items-start justify-between gap-3 bg-[var(--dd-surface-alt)] px-4 py-3">
                <h4 className="text-sm font-semibold uppercase text-[var(--dd-ink)]">{resumo.disciplina}</h4>
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold dd-tabular ${
                  resumo.total !== null
                    ? `text-white ${classeElipseNota(resumo.total, 100)}`
                    : 'bg-[var(--dd-border)] text-[var(--dd-ink-muted)]'
                }`}>
                  Total {resumo.total !== null ? resumo.total.toFixed(1) : '—'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-px bg-[var(--dd-border)]">
                {resumo.resultadosBimestres.map(resultado => (
                  <div key={resultado.bimestre} className="bg-[var(--dd-surface)] px-3 py-3">
                    <p className="text-xs font-medium text-[var(--dd-ink-subtle)]">{resultado.bimestre} bimestre</p>
                    <div className="mt-1.5 flex items-end justify-between gap-2">
                      <span>
                        <span className="block text-[11px] font-medium text-[var(--dd-ink-subtle)]">Nota</span>
                        <strong className={`text-lg dd-tabular ${resultado.nota !== null ? classeTextoNota(resultado.nota, limitePontosBimestre(resultado.bimestre)) : 'text-[var(--dd-ink)]'}`}>
                          {resultado.nota !== null ? resultado.nota.toFixed(1) : '—'}
                        </strong>
                      </span>
                      <span className="text-right">
                        <span className="block text-[11px] font-medium text-[var(--dd-ink-subtle)]">Faltas</span>
                        <strong className="text-lg dd-tabular text-[var(--dd-ink)]">{resultado.faltas || '—'}</strong>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between border-t border-[var(--dd-border)] px-4 py-3 text-sm">
                <span className="font-medium text-[var(--dd-ink-muted)]">
                  {resumo.recupFinal !== null ? 'Recuperação Final' : 'Faltas no componente'}
                </span>
                {resumo.recupFinal !== null ? (
                  <div className="flex items-center gap-4">
                    <strong className={`dd-tabular ${classeTextoNota(resumo.recupFinal, resumo.recupMaximo)}`}>
                      {resumo.recupFinal.toFixed(1)}
                    </strong>
                    <span className="text-xs text-[var(--dd-ink-muted)]">
                      Faltas: <strong className="dd-tabular text-[var(--dd-ink)]">{resumo.faltas}</strong>
                    </span>
                  </div>
                ) : (
                  <strong className="dd-tabular text-[var(--dd-ink)]">{resumo.faltas}</strong>
                )}
              </div>
            </article>
          )) : (
            <div className="dd-card border-dashed p-6 text-center text-sm text-[var(--dd-ink-muted)]">
              Ainda não há notas ou frequências disponíveis.
            </div>
          )}
        </div>
      </section>

      <div className="boletim-oficial-host overflow-x-auto pb-2">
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
          display: flex !important;
          flex-direction: column !important;
          min-height: 295mm !important;
          box-sizing: border-box !important;
          width: 210mm !important;
          max-width: 210mm !important;
        }
        .boletim-captura #boletim-view .aluno-doc-assinaturas {
          margin-top: auto !important;
          padding-top: 20px;
          margin-bottom: 112px;
        }
        .boletim-captura #boletim-view .aluno-horario-doc-foot {
          margin-top: 0;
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
            display: flex !important;
            flex-direction: column !important;
            min-height: 273mm !important;
          }
          .no-print, .boletim-mobile-view { display: none !important; }
        }
      `}} />
    </div>
  );
}
