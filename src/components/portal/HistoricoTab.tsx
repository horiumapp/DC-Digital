import React, { useMemo, useState } from 'react';
import { ChevronDown, Download, Construction } from 'lucide-react';

export interface HistoricoAlunoInfo {
  nome: string;
  matricula: string;
  escola_nome: string;
  turma_nome: string;
  turma_turno: string;
  turma_ano: string;
  ensino_modalidade: string;
}

interface NotaItem {
  disciplina: string;
  tipo: string;
  valor: number;
  valor_maximo: number;
  bimestre: string;
}

interface FrequenciaItem {
  data: string;
  disciplina: string;
  status: string;
  participacao: string;
}

interface HistoricoTabProps {
  aluno: HistoricoAlunoInfo;
  notas: NotaItem[];
  frequencias: FrequenciaItem[];
}

const BIMESTRES = ['1º', '2º', '3º', '4º'];

function faseTurma(turmaNome: string): string {
  const parts = String(turmaNome || '').trim().split(/\s+/);
  if (parts.length > 1 && parts[parts.length - 1].length === 1) {
    return parts.slice(0, -1).join(' ');
  }
  return String(turmaNome || '—');
}

function limiteBimestre(bimestre: string): number {
  const num = parseInt(bimestre[0] || '1', 10);
  return num <= 2 ? 20 : 30;
}

function resumoDisciplinasAno(notas: NotaItem[], frequencias: FrequenciaItem[]) {
  const disciplinas = Array.from(new Set([
    ...notas.map(n => n.disciplina),
    ...frequencias.map(f => f.disciplina),
  ])).filter(d => d && d !== 'N/D').sort((a, b) => a.localeCompare(b, 'pt-BR'));

  return disciplinas.map(disciplina => {
    const notasDisc = notas.filter(n => n.disciplina === disciplina);
    const freqsDisc = frequencias.filter(f => f.disciplina === disciplina);
    const totaisBimestre = BIMESTRES.map(bimestre => {
      const notasBim = notasDisc.filter(n => String(n.bimestre || '').startsWith(bimestre[0]));
      let nota = notasBim.length > 0 ? notasBim.reduce((soma, item) => soma + (item.valor || 0), 0) : null;
      const limite = limiteBimestre(bimestre);
      if (nota !== null && nota > limite) nota = limite;
      return nota;
    });
    const bimestresComNota = totaisBimestre.filter(n => n !== null).length;
    const notaFinal = bimestresComNota > 0
      ? totaisBimestre.reduce((soma, item) => soma + (item ?? 0), 0)
      : null;
    const faltas = freqsDisc.filter(f => f.status === 'F' || f.status === 'Ausente' || f.status === 'FJ').length;
    const carga = freqsDisc.length;
    let situacao = 'Em andamento';
    if (bimestresComNota >= 4 && notaFinal !== null) {
      situacao = notaFinal >= 60 ? 'Aprovado' : 'Reprovado';
    } else if (notaFinal === null && carga === 0) {
      situacao = '—';
    }
    return { disciplina, carga, faltas, notaFinal, situacao };
  });
}

export default function HistoricoTab({ aluno, notas, frequencias }: HistoricoTabProps) {
  const [anoAberto, setAnoAberto] = useState<string | null>(aluno.turma_ano || null);
  const ensinoAtual = aluno.ensino_modalidade || 'Ensino Fundamental';
  const anoAtual = aluno.turma_ano || '—';

  const anos = useMemo(() => [{
    ano: anoAtual,
    escola: aluno.escola_nome,
    ensino: ensinoAtual,
    fase: faseTurma(aluno.turma_nome),
    detalhe: resumoDisciplinasAno(notas, frequencias),
  }], [aluno.escola_nome, aluno.turma_nome, anoAtual, ensinoAtual, notas, frequencias]);

  const toggleAno = (ano: string) => {
    setAnoAberto(atual => (atual === ano ? null : ano));
  };

  return (
    <div className="aluno-historico">
      <div className="aluno-historico-toolbar">
        <div>
          <span className="portal-eyebrow">TRAJETÓRIA ESCOLAR</span>
          <h2>Histórico escolar</h2>
        </div>
        <button type="button" className="portal-button" disabled title="PDF completo quando o histórico for implantado">
          <Download size={16} /> Baixar em PDF
        </button>
      </div>

      <div className="aluno-historico-banner" role="status">
        <Construction size={18} />
        <p>
          Clique no ano para abrir as disciplinas e notas daquele período.
          Anos anteriores entram quando o módulo de histórico for liberado.
        </p>
      </div>

      <div className="aluno-historico-sheet">
        <table className="aluno-historico-id">
          <thead>
            <tr>
              <th>Matrícula</th>
              <th>Nome</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{aluno.matricula || '—'}</td>
              <td>{aluno.nome}</td>
            </tr>
          </tbody>
        </table>

        <section className="aluno-historico-block">
          <header>{ensinoAtual.toUpperCase()}</header>
          <table className="aluno-historico-anos">
            <thead>
              <tr>
                <th>Ano</th>
                <th>Estabelecimento de Ensino</th>
                <th>Ensino</th>
                <th>Fase</th>
              </tr>
            </thead>
            <tbody>
              {anos.map(item => {
                const aberto = anoAberto === item.ano;
                return (
                  <React.Fragment key={item.ano}>
                    <tr className={aberto ? 'is-open' : undefined}>
                      <td>
                        <button
                          type="button"
                          className="aluno-historico-ano"
                          aria-expanded={aberto}
                          onClick={() => toggleAno(item.ano)}
                        >
                          <span className={`aluno-historico-chevron${aberto ? ' is-open' : ''}`}>
                            <ChevronDown size={14} aria-hidden="true" />
                          </span>
                          {item.ano}
                        </button>
                      </td>
                      <td>{item.escola}</td>
                      <td>{item.ensino}</td>
                      <td>{item.fase}</td>
                    </tr>
                    {aberto && (
                      <tr className="aluno-historico-detail-row">
                        <td colSpan={4}>
                          {item.detalhe.length > 0 ? (
                            <table className="aluno-historico-detail">
                              <thead>
                                <tr>
                                  <th>Componente / Área do Conhecimento</th>
                                  <th>Carga Horária</th>
                                  <th>Falta</th>
                                  <th>Nota</th>
                                  <th>Situação</th>
                                </tr>
                              </thead>
                              <tbody>
                                {item.detalhe.map(linha => (
                                  <tr key={linha.disciplina}>
                                    <td>{linha.disciplina}</td>
                                    <td>{linha.carga}</td>
                                    <td>{linha.faltas}</td>
                                    <td>{linha.notaFinal !== null ? linha.notaFinal.toFixed(1) : '—'}</td>
                                    <td>
                                      <span className={`aluno-historico-status status-${linha.situacao === 'Aprovado' ? 'ok' : linha.situacao === 'Reprovado' ? 'bad' : 'wait'}`}>
                                        {linha.situacao}
                                      </span>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : (
                            <p className="aluno-historico-empty">Não há disciplinas ou notas registradas neste ano.</p>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}
