import React, { useMemo, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { getEscolaLogo, isNomeValido, LOGO_PADRAO_SEMED } from '../../utils/escolaUtils';
import { nomeArquivoRelatorioAluno, salvarElementoComoPdf } from '../../utils/printRelatorio';
import type { AvaliacaoFrequencia } from '../../utils/regraFrequenciaLdb';
import { useToast } from '../common/Toast';

export interface DeclaracaoAlunoInfo {
  nome: string;
  matricula: string;
  numero_aluno?: number;
  data_nascimento?: string;
  nome_responsavel?: string;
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

type DocumentoId =
  | 'frequencia'
  | 'conclusao-fundamental'
  | 'conclusao-medio'
  | 'historico-fundamental'
  | 'historico-medio'
  | 'transferencia';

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
  disciplinas: DisciplinaHistorico[];
}

const DOCUMENTOS: { id: DocumentoId; label: string; titulo: string }[] = [
  { id: 'frequencia', label: 'Declaração de Frequência', titulo: 'Declaração de Frequência' },
  { id: 'conclusao-fundamental', label: 'Declaração de Conclusão (Fundamental)', titulo: 'Declaração de Conclusão — Ensino Fundamental' },
  { id: 'conclusao-medio', label: 'Declaração de Conclusão (Médio)', titulo: 'Declaração de Conclusão — Ensino Médio' },
  { id: 'historico-fundamental', label: 'Histórico Escolar (Fundamental)', titulo: 'Histórico Escolar — Ensino Fundamental' },
  { id: 'historico-medio', label: 'Histórico Escolar (Médio)', titulo: 'Histórico Escolar — Ensino Médio' },
  { id: 'transferencia', label: 'Guia de Transferência', titulo: 'Guia de Transferência' },
];

interface DeclaracaoTabProps {
  aluno: DeclaracaoAlunoInfo;
  avaliacaoFrequencia: AvaliacaoFrequencia;
  totalAulas: number;
  faltas: number;
  faltasJustificadas: number;
}

function formatDataBr(iso?: string) {
  if (!iso || iso === '---') return '—';
  if (/^\d{4}-\d{2}-\d{2}/.test(iso)) {
    return new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('pt-BR');
  }
  return iso;
}

function formatNota(nota: number | null) {
  return nota === null || nota === undefined ? '—' : Number(nota).toFixed(1);
}

function filtroEnsino(anos: AnoHistorico[], tipo: 'fundamental' | 'medio') {
  return anos.filter(ano => {
    const ensino = `${ano.ensino} ${ano.fase}`.toLowerCase();
    if (tipo === 'medio') return /m[eé]dio|em\b|ensino medio/.test(ensino);
    return /fundamental|anos iniciais|anos finais|ef\b|1[ºo]|2[ºo]|3[ºo]|4[ºo]|5[ºo]|6[ºo]|7[ºo]|8[ºo]|9[ºo]/.test(ensino)
      || !/m[eé]dio/.test(ensino);
  });
}

type EtapaCurso = 'fundamental' | 'medio' | 'pos_medio';

/** Etapa atual do aluno — conclusão/histórico só após concluir a etapa. */
function detectarEtapaCurso(modalidade: string, turmaNome: string): EtapaCurso {
  const texto = `${modalidade} ${turmaNome}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (/concluinte|concluido|egresso|formado|pos[-\s]?medio/.test(texto)) {
    return 'pos_medio';
  }

  const eMedio = /ensino medio|\bmedio\b|\bem\b|1[aa]\s*serie|2[aa]\s*serie|3[aa]\s*serie/.test(texto)
    && !/fundamental|anos iniciais|anos finais|\bef[12]\b/.test(texto);

  if (eMedio || (/medio/.test(texto) && !/fundamental/.test(texto))) {
    return 'medio';
  }

  return 'fundamental';
}

function documentoDisponivel(id: DocumentoId, etapa: EtapaCurso): boolean {
  if (id === 'frequencia' || id === 'transferencia' || id === 'historico-fundamental') {
    return true;
  }
  // Conclusão do Fundamental: só depois de concluir (já no Médio).
  if (id === 'conclusao-fundamental') {
    return etapa === 'medio' || etapa === 'pos_medio';
  }
  // Histórico do Médio: a partir do Médio.
  if (id === 'historico-medio') {
    return etapa === 'medio' || etapa === 'pos_medio';
  }
  // Conclusão do Médio: só após concluir o Médio.
  if (id === 'conclusao-medio') {
    return etapa === 'pos_medio';
  }
  return true;
}

const AVISO_SEM_DADOS = 'Não foram encontrados dados para geração desta declaração.';

export default function DeclaracaoTab({
  aluno,
  avaliacaoFrequencia,
  totalAulas,
  faltas,
  faltasJustificadas,
}: DeclaracaoTabProps) {
  const { showWarning } = useToast();
  const [documento, setDocumento] = useState<DocumentoId | null>(null);
  const [historico, setHistorico] = useState<AnoHistorico[]>([]);
  const [imprimindo, setImprimindo] = useState(false);
  const [erroPdf, setErroPdf] = useState('');

  const logoEscola = getEscolaLogo({
    logo_url: aluno.escola_logo_url,
    nome: aluno.escola_nome,
  });
  const diretorExibicao = isNomeValido(aluno.escola_diretor || '') ? (aluno.escola_diretor || '').trim() : '';
  const secretarioExibicao = isNomeValido(aluno.escola_secretario || '') ? (aluno.escola_secretario || '').trim() : '';
  const emitidoEm = new Date();
  const dataEmissao = emitidoEm.toLocaleDateString('pt-BR');
  const horaEmissao = emitidoEm.toLocaleTimeString('pt-BR');
  const cidadeData = `Lábrea-AM, ${dataEmissao}`;
  const etapaCurso = useMemo(
    () => detectarEtapaCurso(aluno.ensino_modalidade, aluno.turma_nome),
    [aluno.ensino_modalidade, aluno.turma_nome],
  );
  const documentosVisiveis = useMemo(
    () => DOCUMENTOS.filter(item => documentoDisponivel(item.id, etapaCurso)),
    [etapaCurso],
  );

  const docMeta = useMemo(
    () => DOCUMENTOS.find(item => item.id === documento) || null,
    [documento],
  );

  const mapearHistorico = (data: unknown): AnoHistorico[] => (
    (Array.isArray(data) ? data : []).map((item: AnoHistorico) => ({
      ano_letivo: String(item.ano_letivo || '—'),
      escola_nome: String(item.escola_nome || '—'),
      ensino: String(item.ensino || '—'),
      fase: String(item.fase || '—'),
      turma_nome: String(item.turma_nome || '—'),
      disciplinas: Array.isArray(item.disciplinas)
        ? item.disciplinas.map((d: DisciplinaHistorico) => ({
            disciplina: String(d.disciplina || '—'),
            carga_horaria: Number(d.carga_horaria || 0),
            faltas: Number(d.faltas || 0),
            nota: d.nota === null || d.nota === undefined ? null : Number(d.nota),
            situacao: String(d.situacao || '—'),
          }))
        : [],
    }))
  );

  const anosHistorico = useMemo(() => {
    if (documento === 'historico-medio') return filtroEnsino(historico, 'medio');
    if (documento === 'historico-fundamental') return filtroEnsino(historico, 'fundamental');
    return historico;
  }, [documento, historico]);

  const baixar = async (id: DocumentoId) => {
    const meta = DOCUMENTOS.find(item => item.id === id);
    if (!meta || imprimindo) return;

    if (!documentoDisponivel(id, etapaCurso)) {
      showWarning(AVISO_SEM_DADOS);
      return;
    }

    setImprimindo(true);
    setErroPdf('');
    setDocumento(id);

    try {
      if (id.startsWith('historico') || id === 'transferencia') {
        const { data } = await supabase.rpc('get_historico_aluno');
        const lista = mapearHistorico(data);
        setHistorico(lista);

        if (id === 'historico-fundamental' && filtroEnsino(lista, 'fundamental').length === 0) {
          showWarning(AVISO_SEM_DADOS);
          setImprimindo(false);
          return;
        }
        if (id === 'historico-medio' && filtroEnsino(lista, 'medio').length === 0) {
          showWarning(AVISO_SEM_DADOS);
          setImprimindo(false);
          return;
        }
      }

      await new Promise(resolve => window.setTimeout(resolve, 280));
      await salvarElementoComoPdf(
        'aluno-declaracao-print',
        nomeArquivoRelatorioAluno(meta.label, aluno.nome),
      );
    } catch {
      setErroPdf('Não foi possível gerar o PDF. Tente de novo.');
    } finally {
      setImprimindo(false);
    }
  };

  const tabelaHistorico = (
    anosHistorico.length === 0 ? (
      <p className="dec-texto">Não há registros de histórico escolar disponíveis para este filtro.</p>
    ) : (
      anosHistorico.map(ano => (
        <section key={`${ano.ano_letivo}-${ano.escola_nome}-${ano.fase}`} className="dec-historico-ano">
          <h4>{ano.ano_letivo} — {ano.escola_nome} — {ano.fase}</h4>
          {ano.disciplinas.length > 0 ? (
            <table className="dec-hist-table">
              <thead>
                <tr>
                  <th>Componente</th>
                  <th>CH</th>
                  <th>Faltas</th>
                  <th>Nota</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {ano.disciplinas.map(disc => (
                  <tr key={`${ano.ano_letivo}-${disc.disciplina}`}>
                    <td>{disc.disciplina}</td>
                    <td>{disc.carga_horaria}</td>
                    <td>{disc.faltas}</td>
                    <td>{formatNota(disc.nota)}</td>
                    <td>{disc.situacao}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p>Sem disciplinas registradas neste ano.</p>
          )}
        </section>
      ))
    )
  );

  return (
    <div className="aluno-declaracao">
      <div className="aluno-declaracao-sheet no-print">
        <h2>Declaração</h2>
        <p>Clique no link abaixo para realizar o download do documento.</p>
        <ul className="aluno-declaracao-lista">
          {documentosVisiveis.map(item => (
            <li key={item.id}>
              <button type="button" onClick={() => baixar(item.id)} disabled={imprimindo}>
                {imprimindo && documento === item.id ? (
                  <><Loader2 className="w-4 h-4 animate-spin" /> Gerando PDF…</>
                ) : (
                  <><Download className="w-4 h-4" /> {item.label}</>
                )}
              </button>
            </li>
          ))}
        </ul>
        {erroPdf && <p className="aluno-declaracao-erro">{erroPdf}</p>}
      </div>

      {documento && docMeta && (
        <div id="aluno-declaracao-print" className="aluno-declaracao-doc">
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

          <div className="aluno-horario-doc-title">{docMeta.titulo}</div>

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
                <span>Nascimento</span>
                <strong>{formatDataBr(aluno.data_nascimento)}</strong>
              </div>
            </div>
            <div className="row">
              <div className="cell flex-1">
                <span>Ensino / Projeto</span>
                <strong>{aluno.ensino_modalidade}</strong>
              </div>
              <div className="cell w-ano">
                <span>Ano</span>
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

          <div className="dec-corpo">
            {documento === 'frequencia' && (
              <>
                <p className="dec-texto">
                  Declaramos, para os devidos fins, que o(a) estudante <strong>{aluno.nome}</strong>,
                  matrícula <strong>{aluno.matricula || '—'}</strong>, encontra-se regularmente matriculado(a)
                  nesta unidade de ensino, na turma <strong>{aluno.turma_nome}</strong>, turno <strong>{aluno.turma_turno || '—'}</strong>,
                  no ano letivo de <strong>{aluno.turma_ano}</strong>.
                </p>
                <p className="dec-texto">
                  Conforme os registros do diário digital até a presente data, a frequência escolar calculada é de{' '}
                  <strong>{avaliacaoFrequencia.frequenciaExibicao}</strong>
                  {avaliacaoFrequencia.calculada
                    ? `, com ${totalAulas} tempo(s) de aula registrados, ${faltas} falta(s) e ${faltasJustificadas} falta(s) justificada(s).`
                    : '.'}
                </p>
                <p className="dec-texto">
                  Esta declaração é emitida a pedido do(a) interessado(a) e tem validade para comprovação de frequência escolar.
                </p>
              </>
            )}

            {documento === 'conclusao-fundamental' && (
              <p className="dec-texto">
                Declaramos, para os devidos fins, que o(a) estudante <strong>{aluno.nome}</strong>,
                nascido(a) em <strong>{formatDataBr(aluno.data_nascimento)}</strong>, matrícula <strong>{aluno.matricula || '—'}</strong>,
                concluiu ou encontra-se em processo de conclusão do <strong>Ensino Fundamental</strong>,
                conforme os registros escolares disponíveis nesta instituição para o ano letivo de <strong>{aluno.turma_ano}</strong>.
              </p>
            )}

            {documento === 'conclusao-medio' && (
              <p className="dec-texto">
                Declaramos, para os devidos fins, que o(a) estudante <strong>{aluno.nome}</strong>,
                nascido(a) em <strong>{formatDataBr(aluno.data_nascimento)}</strong>, matrícula <strong>{aluno.matricula || '—'}</strong>,
                concluiu ou encontra-se em processo de conclusão do <strong>Ensino Médio</strong>,
                conforme os registros escolares disponíveis nesta instituição para o ano letivo de <strong>{aluno.turma_ano}</strong>.
              </p>
            )}

            {(documento === 'historico-fundamental' || documento === 'historico-medio') && (
              <div className="dec-historico-bloco">{tabelaHistorico}</div>
            )}

            {documento === 'transferencia' && (
              <>
                <p className="dec-texto">
                  Guia de transferência do(a) estudante <strong>{aluno.nome}</strong>, matrícula <strong>{aluno.matricula || '—'}</strong>,
                  regularmente vinculado(a) a esta unidade de ensino.
                </p>
                <table className="dec-transfer">
                  <tbody>
                    <tr><th>Estabelecimento de origem</th><td>{aluno.escola_nome}</td></tr>
                    <tr><th>INEP</th><td>{aluno.escola_inep || '—'}</td></tr>
                    <tr><th>Responsável</th><td>{aluno.nome_responsavel || '—'}</td></tr>
                    <tr><th>Frequência atual</th><td>{avaliacaoFrequencia.frequenciaExibicao}</td></tr>
                    <tr><th>Estabelecimento de destino</th><td>________________________________</td></tr>
                    <tr><th>Motivo da transferência</th><td>________________________________</td></tr>
                  </tbody>
                </table>
                {anosHistorico.length > 0 && (
                  <div className="dec-historico-bloco">
                    <h4 className="dec-subtitulo">Resumo do histórico disponível</h4>
                    {tabelaHistorico}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="aluno-declaracao-doc-assinaturas">
            <p className="aluno-doc-cidade-data">{cidadeData}</p>
            <div className="aluno-declaracao-doc-linhas">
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
            Documento gerado pelo Portal do Aluno em {dataEmissao} às {horaEmissao} — DC Digital
          </p>
        </div>
      )}
    </div>
  );
}
