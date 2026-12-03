import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Download, Construction, Loader2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';

export interface HistoricoAlunoInfo {
  nome: string;
  matricula: string;
  escola_nome: string;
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

export default function HistoricoTab({ aluno }: HistoricoTabProps) {
  const [anos, setAnos] = useState<AnoHistorico[]>([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState('');
  const [anoAberto, setAnoAberto] = useState<string | null>(null);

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
        setAnoAberto(`${lista[0].ano_letivo}|${lista[0].escola_nome}|${lista[0].fase}`);
      }
      setLoading(false);
    })();
    return () => { ativo = false; };
  }, [aluno.ensino_modalidade]);

  const grupos = useMemo(() => agruparPorEnsino(anos), [anos]);

  const chaveAno = (item: AnoHistorico) => `${item.ano_letivo}|${item.escola_nome}|${item.fase}`;

  const toggleAno = (chave: string) => {
    setAnoAberto(atual => (atual === chave ? null : chave));
  };

  if (loading) {
    return (
      <div className="aluno-historico-loading">
        <Loader2 className="w-7 h-7 animate-spin text-[#6354c7]" />
        <p>Carregando histórico…</p>
      </div>
    );
  }

  return (
    <div className="aluno-historico">
      <div className="aluno-historico-toolbar">
        <div>
          <span className="portal-eyebrow">TRAJETÓRIA ESCOLAR</span>
          <h2>Histórico escolar</h2>
        </div>
        <button type="button" className="portal-button" disabled title="PDF do histórico completo em breve">
          <Download size={16} /> Baixar em PDF
        </button>
      </div>

      <div className="aluno-historico-banner" role="status">
        <Construction size={18} />
        <p>
          Clique no ano para ver disciplinas e notas daquele período.
          Anos de escolas externas ainda podem ser cadastrados pela secretaria.
        </p>
      </div>

      {erro && <p className="aluno-historico-erro">{erro}</p>}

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
                                      <td>{linha.nota !== null ? Number(linha.nota).toFixed(1) : '—'}</td>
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
    </div>
  );
}
