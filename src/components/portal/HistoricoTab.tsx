import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Download, Construction, Loader2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { getEscolaLogo, isNomeValido, LOGO_PADRAO_SEMED } from '../../utils/escolaUtils';
import { nomeArquivoRelatorioAluno, salvarElementoComoPdf } from '../../utils/printRelatorio';

export interface HistoricoAlunoInfo {
  nome: string;
  matricula: string;
  numero_aluno?: number;
  escola_nome: string;
  escola_inep?: string;
  escola_endereco?: string;
  escola_diretor?: string;
  escola_secretario?: string;
  escola_logo_url?: string;
  turma_nome: string;
  turma_turno: string;
  turma_ano: string;
  ensino_modalidade: string;
}

interface DisciplinaHistorico {
  disciplina: string;
  carga_horaria: number;
  faltas: number;
  nota: number | null;
  situacao: string;
}

interface AnoHistorico {
  ano_letivo: string;
  escola_nome: string;
  ensino: string;
  fase: string;
  turma_nome: string;
  origem: string;
  disciplinas: DisciplinaHistorico[];
}

interface HistoricoTabProps {
  aluno: HistoricoAlunoInfo;
}

function agruparPorEnsino(anos: AnoHistorico[]) {
  const mapa = new Map<string, AnoHistorico[]>();
  anos.forEach(ano => {
    const chave = (ano.ensino || 'Ensino').toUpperCase();
    const lista = mapa.get(chave) || [];
    lista.push(ano);
    mapa.set(chave, lista);
  });
  return [...mapa.entries()];
}

function chaveAno(item: AnoHistorico) {
  return `${item.ano_letivo}|${item.escola_nome}|${item.fase}`;
}

function formatNota(nota: number | null) {
  return nota !== null && nota !== undefined ? Number(nota).toFixed(1) : '—';
}

export default function HistoricoTab({ aluno }: HistoricoTabProps) {
  const [anos, setAnos] = useState<AnoHistorico[]>([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState('');
  const [anoAberto, setAnoAberto] = useState<string | null>(null);
  const [gerandoPdf, setGerandoPdf] = useState(false);

  useEffect(() => {
    let ativo = true;
    (async () => {
      setLoading(true);
      setErro('');
      const { data, error } = await supabase.rpc('get_historico_aluno');
      if (!ativo) return;
      if (error) {
        setErro('Não foi possível carregar o histórico escolar.');
        setAnos([]);
        setLoading(false);
        return;
      }
      const lista = (Array.isArray(data) ? data : []).map((item: AnoHistorico) => ({
        ano_letivo: String(item.ano_letivo || '—'),
        escola_nome: String(item.escola_nome || '—'),
        ensino: String(item.ensino || aluno.ensino_modalidade || '—'),
        fase: String(item.fase || '—'),
        turma_nome: String(item.turma_nome || '—'),
        origem: String(item.origem || 'SISTEMA'),
        disciplinas: Array.isArray(item.disciplinas)
          ? item.disciplinas.map((d: DisciplinaHistorico) => ({
              disciplina: String(d.disciplina || '—'),
              carga_horaria: Number(d.carga_horaria || 0),
              faltas: Number(d.faltas || 0),
              nota: d.nota === null || d.nota === undefined ? null : Number(d.nota),
              situacao: String(d.situacao || '—'),
            }))
          : [],
      }));
      setAnos(lista);
      if (lista[0]) {
        setAnoAberto(chaveAno(lista[0]));
      }
      setLoading(false);
    })();
    return () => { ativo = false; };
  }, [aluno.ensino_modalidade]);

  const grupos = useMemo(() => agruparPorEnsino(anos), [anos]);

  const logoEscola = getEscolaLogo({
    logo_url: aluno.escola_logo_url,
    nome: aluno.escola_nome,
  });
  const diretorExibicao = isNomeValido(aluno.escola_diretor || '') ? (aluno.escola_diretor || '').trim() : '';
  const secretarioExibicao = isNomeValido(aluno.escola_secretario || '') ? (aluno.escola_secretario || '').trim() : '';
  const emitidoEm = new Date();
  const dataEmissao = emitidoEm.toLocaleDateString('pt-BR');
  const horaEmissao = emitidoEm.toLocaleTimeString('pt-BR');

  const toggleAno = (chave: string) => {
    setAnoAberto(atual => (atual === chave ? null : chave));
  };

  const baixarPdf = async () => {
    if (gerandoPdf || anos.length === 0) return;
    setGerandoPdf(true);
    try {
      await salvarElementoComoPdf(
        'aluno-historico-print',
        nomeArquivoRelatorioAluno('Historico', aluno.nome),
      );
    } finally {
      setGerandoPdf(false);
    }
  };

  if (loading) {
    return (
      <div className="aluno-historico-loading">
        <Loader2 className="w-7 h-7 animate-spin text-[var(--dd-primary)]" />
        <p>Carregando histórico…</p>
      </div>
    );
  }

  return (
    <div className="aluno-historico">
      <div className="aluno-historico-toolbar no-print">
        <div>
          <span className="block text-xs font-medium text-[var(--dd-ink-subtle)]">Trajetória escolar</span>
          <h2>Histórico escolar</h2>
        </div>
        <button type="button" className="portal-button" onClick={() => void baixarPdf()} disabled={anos.length === 0 || gerandoPdf}>
          {gerandoPdf ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
          {gerandoPdf ? 'Gerando…' : 'Baixar em PDF'}
        </button>
      </div>

      <div className="aluno-historico-banner no-print" role="status">
        <Construction size={18} />
        <p>
          Clique no ano para ver disciplinas e notas daquele período.
          Anos de escolas externas podem ser cadastrados pela secretaria.
        </p>
      </div>

      {erro && <p className="aluno-historico-erro no-print">{erro}</p>}

      <div className="aluno-historico-sheet no-print">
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

        {grupos.length === 0 && (
          <p className="aluno-historico-empty">Ainda não há registros de histórico para este aluno.</p>
        )}

        {grupos.map(([ensino, itens]) => (
          <section className="aluno-historico-block" key={ensino}>
            <header>{ensino}</header>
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
                {itens.map(item => {
                  const chave = chaveAno(item);
                  const aberto = anoAberto === chave;
                  return (
                    <React.Fragment key={chave}>
                      <tr className={aberto ? 'is-open' : undefined}>
                        <td>
                          <button
                            type="button"
                            className="aluno-historico-ano"
                            aria-expanded={aberto}
                            onClick={() => toggleAno(chave)}
                          >
                            <span className={`aluno-historico-chevron${aberto ? ' is-open' : ''}`}>
                              <ChevronDown size={14} aria-hidden="true" />
                            </span>
                            {item.ano_letivo}
                          </button>
                        </td>
                        <td>{item.escola_nome}</td>
                        <td>{item.ensino}</td>
                        <td>{item.fase}</td>
                      </tr>
                      {aberto && (
                        <tr className="aluno-historico-detail-row">
                          <td colSpan={4}>
                            {item.disciplinas.length > 0 ? (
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
                                  {item.disciplinas.map(linha => (
                                    <tr key={linha.disciplina}>
                                      <td>{linha.disciplina}</td>
                                      <td>{linha.carga_horaria}</td>
                                      <td>{linha.faltas}</td>
                                      <td>{formatNota(linha.nota)}</td>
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
        ))}
      </div>

      {/* Documento oficial para impressão/PDF */}
      <div id="aluno-historico-print" className="aluno-historico-doc">
        <div className="aluno-horario-doc-header">
          <div className="aluno-horario-doc-brand">
            <img
              src={logoEscola}
              alt={`Logo da ${aluno.escola_nome}`}
              onError={(e) => {
                if (!e.currentTarget.src.endsWith(LOGO_PADRAO_SEMED)) {
                  e.currentTarget.src = LOGO_PADRAO_SEMED;
                }
              }}
            />
            <h2>{aluno.escola_nome || 'Escola'}</h2>
          </div>
          <div className="aluno-horario-doc-divider" />
          <div className="aluno-horario-doc-escola">
            <p><strong>ESCOLA:</strong> {aluno.escola_nome}</p>
            <p><strong>ENDEREÇO:</strong> {aluno.escola_endereco || '—'}</p>
            <p><strong>INEP:</strong> {aluno.escola_inep || '—'}</p>
            <p><strong>DIRETOR(A):</strong> {diretorExibicao || '—'}</p>
            {secretarioExibicao && <p><strong>SECRETÁRIO(A):</strong> {secretarioExibicao}</p>}
            <p><strong>DATA EMISSÃO:</strong> {dataEmissao}</p>
          </div>
        </div>

        <div className="aluno-horario-doc-title">Histórico Escolar</div>

        <div className="aluno-horario-doc-aluno">
          <div className="row">
            <div className="cell w-matricula">
              <span>Matrícula</span>
              <strong>{aluno.matricula || '—'}</strong>
            </div>
            <div className="cell w-numero">
              <span>Nº Aluno</span>
              <strong>{aluno.numero_aluno || '—'}</strong>
            </div>
            <div className="cell flex-1">
              <span>Nome do Aluno</span>
              <strong>{aluno.nome}</strong>
            </div>
            <div className="cell w-inep">
              <span>INEP Escola</span>
              <strong>{aluno.escola_inep || '—'}</strong>
            </div>
          </div>
          <div className="row">
            <div className="cell flex-1">
              <span>Ensino / Projeto</span>
              <strong>{aluno.ensino_modalidade}</strong>
            </div>
            <div className="cell w-ano">
              <span>Ano atual</span>
              <strong>{aluno.turma_ano}</strong>
            </div>
            <div className="cell w-turma">
              <span>Turma</span>
              <strong>{aluno.turma_nome || '—'}</strong>
            </div>
            <div className="cell w-turno">
              <span>Turno</span>
              <strong>{aluno.turma_turno || '—'}</strong>
            </div>
          </div>
        </div>

        {grupos.length === 0 ? (
          <p className="aluno-historico-doc-empty">Não há registros de histórico escolar para este aluno.</p>
        ) : (
          grupos.map(([ensino, itens]) => (
            <section className="aluno-historico-doc-block" key={`print-${ensino}`}>
              <h3>{ensino}</h3>
              <table className="aluno-historico-doc-anos">
                <thead>
                  <tr>
                    <th>Ano</th>
                    <th>Estabelecimento de Ensino</th>
                    <th>Ensino</th>
                    <th>Fase</th>
                  </tr>
                </thead>
                <tbody>
                  {itens.map(item => (
                    <React.Fragment key={`print-${chaveAno(item)}`}>
                      <tr>
                        <td>{item.ano_letivo}</td>
                        <td>{item.escola_nome}</td>
                        <td>{item.ensino}</td>
                        <td>{item.fase}</td>
                      </tr>
                      <tr>
                        <td colSpan={4} className="aluno-historico-doc-detail-cell">
                          {item.disciplinas.length > 0 ? (
                            <table className="aluno-historico-doc-detail">
                              <thead>
                                <tr>
                                  <th>Componente / Área do Conhecimento</th>
                                  <th>CH</th>
                                  <th>Faltas</th>
                                  <th>Nota</th>
                                  <th>Situação</th>
                                </tr>
                              </thead>
                              <tbody>
                                {item.disciplinas.map(linha => (
                                  <tr key={`${item.ano_letivo}-${linha.disciplina}`}>
                                    <td>{linha.disciplina}</td>
                                    <td>{linha.carga_horaria}</td>
                                    <td>{linha.faltas}</td>
                                    <td>{formatNota(linha.nota)}</td>
                                    <td>{linha.situacao}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : (
                            <p>Sem disciplinas registradas neste ano.</p>
                          )}
                        </td>
                      </tr>
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </section>
          ))
        )}

        <div className="aluno-doc-assinaturas">
          <p className="aluno-doc-cidade-data">Lábrea-AM, {dataEmissao}</p>
          <div className="aluno-doc-assinaturas-linhas">
            <div>
              <span className="dec-assinatura-linha" />
              <small>DIRETOR(A)</small>
              <em>{diretorExibicao || '—'}</em>
            </div>
            <div>
              <span className="dec-assinatura-linha" />
              <small>SECRETÁRIO(A) ESCOLAR</small>
              <em>{secretarioExibicao || '—'}</em>
            </div>
          </div>
        </div>
        <p className="aluno-horario-doc-foot">
          Documento gerado em {dataEmissao} às {horaEmissao} — DC Digital
        </p>
      </div>
    </div>
  );
}
