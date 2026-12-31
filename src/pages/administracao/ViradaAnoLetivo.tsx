import React, { useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, Copy, Lock, RefreshCw, School, ShieldCheck, Users } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useAnoLetivo } from '../../contexts/AnoLetivoContext';
import { APP_CONFIG } from '../../config/appConfig';
import { fetchEscolasAtivasRelatorio } from '../../services/turmaService';
import {
  PERFIS_EDICAO_ANO_ENCERRADO,
  atualizarPermissaoEdicaoAnoEncerrado,
  carregarDiagnosticoVirada,
  executarViradaAnoLetivo,
  sugerirProximaTurma,
  type AlunoViradaItem,
  type PendenciaVirada,
  type ResultadoViradaAno,
  type TurmaViradaDiagnostico,
} from '../../services/anoLetivoService';
import ConfirmActionModal from '../../components/ConfirmActionModal';
import { useToast } from '../../components/common/Toast';
import { AlertBanner, EmptyPanel, Skeleton, StatusBadge } from '../../components/ui/UIPrimitives';

interface MapeamentoTurmaState {
  turma_origem_id: string;
  nome_origem: string;
  escola_nome: string;
  nome_destino: string;
  turno_destino: string;
  pular: boolean;
}

export default function ViradaAnoLetivo() {
  const { user } = useAuth();
  const { anosDisponiveis, recarregarAnos } = useAnoLetivo();
  const { showError, showSuccess, showWarning } = useToast();

  const isAdmin = user?.role === 'ADMIN';
  const [perfisPorAno, setPerfisPorAno] = useState<Record<string, string[]>>({});
  const [salvandoPermissaoAno, setSalvandoPermissaoAno] = useState<string | null>(null);

  const anosEncerrados = useMemo(
    () => anosDisponiveis.filter((a) => a.status === 'ENCERRADO'),
    [anosDisponiveis],
  );

  useEffect(() => {
    const mapa: Record<string, string[]> = {};
    anosEncerrados.forEach((a) => {
      mapa[a.ano] = Array.isArray(a.perfis_edicao_liberada) ? [...a.perfis_edicao_liberada] : [];
    });
    setPerfisPorAno(mapa);
  }, [anosEncerrados]);

  const [etapa, setEtapa] = useState<1 | 2 | 3 | 4>(1);
  const [anoOrigem, setAnoOrigem] = useState(String(APP_CONFIG.YEAR));
  const [anoDestino, setAnoDestino] = useState(String(APP_CONFIG.YEAR + 1));
  const [escolaId, setEscolaId] = useState('');
  const [escolas, setEscolas] = useState<Array<{ id: string; nome: string }>>([]);

  const [loading, setLoading] = useState(true);
  const [turmas, setTurmas] = useState<TurmaViradaDiagnostico[]>([]);
  const [alunos, setAlunos] = useState<AlunoViradaItem[]>([]);
  const [pendencias, setPendencias] = useState<PendenciaVirada[]>([]);
  const [mapeamentos, setMapeamentos] = useState<MapeamentoTurmaState[]>([]);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [executando, setExecutando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoViradaAno | null>(null);

  const autorizado = Boolean(user && ['ADMIN', 'GESTOR_SEMEC'].includes(user.role));

  useEffect(() => {
    if (!autorizado) return;
    fetchEscolasAtivasRelatorio().then(setEscolas).catch(() => {});
  }, [autorizado]);

  const carregar = async () => {
    if (!autorizado) return;
    setLoading(true);
    setResultado(null);
    try {
      const diag = await carregarDiagnosticoVirada(anoOrigem, escolaId || null);
      setTurmas(diag.turmas);
      setAlunos(diag.alunos);
      setPendencias(diag.pendencias);
      setMapeamentos(
        diag.turmas.map((t) => {
          const sug = sugerirProximaTurma(t.nome);
          return {
            turma_origem_id: t.id,
            nome_origem: t.nome,
            escola_nome: t.escola_nome,
            nome_destino: sug.nomeDestino,
            turno_destino: t.turno,
            pular: sug.concluinte,
          };
        }),
      );
    } catch (err) {
      console.error('Erro ao carregar diagnóstico da virada:', err);
      showError('Não foi possível carregar o diagnóstico do ano letivo.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anoOrigem, escolaId, autorizado]);

  const totaisResumo = useMemo(() => {
    let promovidos = 0;
    let retidos = 0;
    let concluintes = 0;
    let transferidos = 0;
    alunos.forEach((a) => {
      if (a.decisao === 'PROMOVIDO') promovidos += 1;
      else if (a.decisao === 'RETIDO') retidos += 1;
      else if (a.decisao === 'CONCLUINTE') concluintes += 1;
      else if (a.decisao === 'TRANSFERIDO') transferidos += 1;
    });
    return {
      turmasAtivas: mapeamentos.filter((m) => !m.pular).length,
      promovidos,
      retidos,
      concluintes,
      transferidos,
    };
  }, [alunos, mapeamentos]);

  const pendenciasPorEscola = useMemo(() => {
    const mapa = new Map<string, {
      escola_id: string;
      escola_nome: string;
      diretor_nome: string | null;
      itens: PendenciaVirada[];
    }>();
    pendencias.forEach((p) => {
      const chave = p.escola_id || p.escola_nome || 'escola';
      if (!mapa.has(chave)) {
        mapa.set(chave, {
          escola_id: p.escola_id,
          escola_nome: p.escola_nome || 'Escola',
          diretor_nome: p.diretor_nome ?? null,
          itens: [],
        });
      }
      mapa.get(chave)!.itens.push(p);
    });
    return Array.from(mapa.values()).sort((a, b) => a.escola_nome.localeCompare(b.escola_nome, 'pt-BR'));
  }, [pendencias]);

  const copiarAvisoDiretor = async (grupo: {
    escola_nome: string;
    diretor_nome: string | null;
    itens: PendenciaVirada[];
  }) => {
    const linhas = grupo.itens.map(
      (it) => `- ${it.turma_nome} | ${it.disciplina} | ${it.bimestre} | Prof.: ${it.professor_nome || 'Não vinculado'} | ${it.detalhe}`,
    );
    const texto = [
      `Prezado(a) Diretor(a) ${grupo.diretor_nome || ''},`,
      `A escola ${grupo.escola_nome} possui ${grupo.itens.length} pendência(s) no ano letivo ${anoOrigem} que impedem o encerramento do ano:`,
      ...linhas,
      'Por gentileza, solicite aos professores a regularização dos lançamentos de notas e fechamento das aparatas.',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(texto);
      showSuccess(`Aviso para ${grupo.escola_nome} copiado para a área de transferência!`);
    } catch {
      showError('Não foi possível copiar o aviso automaticamente.');
    }
  };

  if (!autorizado) {
    return <Navigate to="/administracao" replace />;
  }

  const handleExecutar = async () => {
    setConfirmOpen(false);
    if (pendencias.length > 0) {
      showWarning('Encerramento bloqueado: regularize todas as pendências de notas e aparatas nas escolas antes de virar o ano.');
      return;
    }
    setExecutando(true);
    try {
      const res = await executarViradaAnoLetivo({
        anoOrigem,
        anoDestino,
        escolaId: escolaId || null,
        mapeamentoTurmas: mapeamentos.map((m) => ({
          turma_origem_id: m.turma_origem_id,
          nome_destino: m.nome_destino,
          turno_destino: m.turno_destino,
          pular: m.pular,
        })),
        decisoesAlunos: alunos.map((a) => ({
          aluno_id: a.id,
          turma_origem_id: a.turma_id,
          decisao: a.decisao,
        })),
        ignorarPendencias: false,
      });

      if (res.bloqueado_por_pendencias) {
        setPendencias(res.pendencias || []);
        showWarning('Virada bloqueada: existem fechamentos pendentes no ano de origem.');
        return;
      }

      setResultado(res);
      await recarregarAnos();
      showSuccess(`Virada de ${anoOrigem} para ${anoDestino} concluída com sucesso!`);
    } catch (err) {
      console.error('Erro na virada de ano letivo:', err);
      const detalhe = err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string'
        ? (err as { message: string }).message
        : '';
      showError(detalhe ? `Não foi possível executar a virada de ano letivo: ${detalhe}` : 'Não foi possível executar a virada de ano letivo.');
    } finally {
      setExecutando(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1300px] space-y-6 p-4 sm:p-6">
      <div className="dd-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--dd-border)] pb-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--dd-ink)]">
              Assistente de Encerramento e Virada de Ano Letivo
            </h2>
            <p className="text-xs text-[var(--dd-ink-muted)]">
              Transição segura entre anos letivos mantendo o ano anterior em modo histórico somente leitura.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {[1, 2, 3, 4].map((stepNum) => (
              <button
                key={stepNum}
                type="button"
                onClick={() => setEtapa(stepNum as 1 | 2 | 3 | 4)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  etapa === stepNum
                    ? 'bg-[var(--dd-primary)] text-white'
                    : 'border border-[var(--dd-border)] bg-[var(--dd-surface)] text-[var(--dd-ink-muted)]'
                }`}
              >
                Etapa {stepNum}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div>
            <label htmlFor="virada-origem" className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">
              Ano de origem (a encerrar)
            </label>
            <input
              id="virada-origem"
              type="text"
              maxLength={4}
              value={anoOrigem}
              onChange={(e) => setAnoOrigem(e.target.value.replace(/\D/g, ''))}
              className="dd-input h-10 text-sm dd-tabular"
            />
          </div>
          <div>
            <label htmlFor="virada-destino" className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">
              Ano de destino
            </label>
            <input
              id="virada-destino"
              type="text"
              maxLength={4}
              value={anoDestino}
              onChange={(e) => setAnoDestino(e.target.value.replace(/\D/g, ''))}
              className="dd-input h-10 text-sm dd-tabular"
            />
          </div>
          <div>
            <label htmlFor="virada-escola" className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">
              Escopo (Rede ou Escola)
            </label>
            <select
              id="virada-escola"
              value={escolaId}
              onChange={(e) => setEscolaId(e.target.value)}
              className="dd-select h-10 text-sm"
            >
              <option value="">Rede inteira (Todas as escolas)</option>
              {escolas.map((esc) => (
                <option key={esc.id} value={esc.id}>{esc.nome}</option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => void carregar()}
              disabled={loading}
              className="dd-btn-secondary h-10 w-full gap-2 text-sm"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Recarregar diagnóstico
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="dd-card p-6 space-y-3">
          <Skeleton className="h-8 w-1/3" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : (
        <>
          {etapa === 1 && (
            <div className="dd-card p-5 space-y-4">
              <h3 className="text-sm font-bold text-[var(--dd-ink)]">1. Diagnóstico do ano {anoOrigem}</h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-[var(--dd-border)] p-4">
                  <div className="flex items-center gap-2 text-xs text-[var(--dd-ink-muted)]">
                    <School className="h-4 w-4" /> Turmas encontradas
                  </div>
                  <p className="mt-1 text-2xl font-bold dd-tabular">{turmas.length}</p>
                </div>
                <div className="rounded-xl border border-[var(--dd-border)] p-4">
                  <div className="flex items-center gap-2 text-xs text-[var(--dd-ink-muted)]">
                    <Users className="h-4 w-4" /> Estudantes ativos
                  </div>
                  <p className="mt-1 text-2xl font-bold dd-tabular">{alunos.length}</p>
                </div>
                <div className="rounded-xl border border-[var(--dd-border)] p-4">
                  <div className="flex items-center gap-2 text-xs text-[var(--dd-ink-muted)]">
                    <AlertTriangle className="h-4 w-4 text-amber-600" /> Pendências (notas e aparatas)
                  </div>
                  <p className={`mt-1 text-2xl font-bold dd-tabular ${pendencias.length > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {pendencias.length}
                  </p>
                </div>
              </div>

              {pendencias.length > 0 ? (
                <div className="space-y-4">
                  <AlertBanner tone="danger" title="Encerramento bloqueado:">
                    Foram encontradas <strong>{pendencias.length}</strong> pendência(s) de notas ou fechamento de aparata em{' '}
                    <strong>{pendenciasPorEscola.length}</strong> escola(s) no ano {anoOrigem}. O encerramento só será liberado quando todas as escolas concluírem os lançamentos.
                  </AlertBanner>

                  {pendenciasPorEscola.map((grupo) => (
                    <div key={grupo.escola_id || grupo.escola_nome} className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-sm font-bold text-[var(--dd-ink)]">{grupo.escola_nome}</h4>
                          <p className="text-xs text-[var(--dd-ink-muted)]">
                            Diretor(a): <strong>{grupo.diretor_nome || 'Não informado'}</strong> · {grupo.itens.length} pendência(s)
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void copiarAvisoDiretor(grupo)}
                          className="dd-btn-secondary h-8 gap-1.5 px-3 text-xs"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          Copiar aviso para o Diretor
                        </button>
                      </div>

                      <div className="max-h-60 overflow-y-auto rounded-lg border border-[var(--dd-border)] bg-[var(--dd-surface)]">
                        <table className="dd-table w-full text-left text-xs">
                          <thead>
                            <tr>
                              <th>Turma</th>
                              <th>Disciplina</th>
                              <th>Professor(a)</th>
                              <th>Bimestre</th>
                              <th>Pendência</th>
                            </tr>
                          </thead>
                          <tbody>
                            {grupo.itens.map((p, idx) => (
                              <tr key={`${p.turma_id}-${p.disciplina}-${p.bimestre}-${p.tipo}-${idx}`}>
                                <td className="font-semibold">{p.turma_nome}</td>
                                <td>{p.disciplina}</td>
                                <td className="text-[var(--dd-ink-muted)]">{p.professor_nome || 'Não vinculado'}</td>
                                <td>{p.bimestre}</td>
                                <td>
                                  <StatusBadge tone={p.tipo === 'APARATA_ABERTA' ? 'warning' : 'danger'}>
                                    {p.detalhe}
                                  </StatusBadge>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <AlertBanner tone="success" title="Tudo em dia:">
                  Todas as escolas concluíram o lançamento de notas e o fechamento das aparatas em {anoOrigem}. O encerramento do ano está liberado.
                </AlertBanner>
              )}

              <div className="flex justify-end">
                <button type="button" onClick={() => setEtapa(2)} className="dd-btn-primary gap-2">
                  Avançar para turmas de destino <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {etapa === 2 && (
            <div className="dd-card p-5 space-y-4">
              <h3 className="text-sm font-bold text-[var(--dd-ink)]">
                2. Configuração das turmas para {anoDestino}
              </h3>
              {mapeamentos.length === 0 ? (
                <EmptyPanel icon={<School className="h-5 w-5" />} title="Nenhuma turma encontrada" description="Não há turmas cadastradas no ano de origem." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="dd-table w-full text-left text-sm">
                    <thead>
                      <tr>
                        <th>Escola</th>
                        <th>Turma ({anoOrigem})</th>
                        <th>Turma Destino ({anoDestino})</th>
                        <th>Turno</th>
                        <th className="text-center">Pular</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mapeamentos.map((m, idx) => (
                        <tr key={m.turma_origem_id}>
                          <td className="text-xs text-[var(--dd-ink-muted)]">{m.escola_nome}</td>
                          <td className="font-semibold">{m.nome_origem}</td>
                          <td>
                            <input
                              type="text"
                              disabled={m.pular}
                              value={m.nome_destino}
                              onChange={(e) => {
                                const val = e.target.value;
                                setMapeamentos((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, nome_destino: val } : item)),
                                );
                              }}
                              className="dd-input h-9 text-sm disabled:opacity-50"
                            />
                          </td>
                          <td>
                            <select
                              disabled={m.pular}
                              value={m.turno_destino}
                              onChange={(e) => {
                                const val = e.target.value;
                                setMapeamentos((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, turno_destino: val } : item)),
                                );
                              }}
                              className="dd-select h-9 text-sm disabled:opacity-50"
                            >
                              <option value="Manhã">Manhã</option>
                              <option value="Tarde">Tarde</option>
                              <option value="Noite">Noite</option>
                              <option value="Integral">Integral</option>
                            </select>
                          </td>
                          <td className="text-center">
                            <input
                              type="checkbox"
                              checked={m.pular}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setMapeamentos((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, pular: checked } : item)),
                                );
                              }}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex justify-between">
                <button type="button" onClick={() => setEtapa(1)} className="dd-btn-secondary">
                  Voltar
                </button>
                <button type="button" onClick={() => setEtapa(3)} className="dd-btn-primary gap-2">
                  Conferir estudantes <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {etapa === 3 && (
            <div className="dd-card p-5 space-y-4">
              <h3 className="text-sm font-bold text-[var(--dd-ink)]">
                3. Conferência da situação dos estudantes ({alunos.length})
              </h3>
              <div className="max-h-[420px] overflow-y-auto">
                <table className="dd-table w-full text-left text-sm">
                  <thead>
                    <tr>
                      <th>Estudante</th>
                      <th>Turma atual</th>
                      <th>Decisão para {anoDestino}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {alunos.map((a, idx) => (
                      <tr key={a.id}>
                        <td className="font-medium">{a.nome}</td>
                        <td className="text-xs text-[var(--dd-ink-muted)]">{a.turma_nome}</td>
                        <td>
                          <select
                            value={a.decisao}
                            onChange={(e) => {
                              const dec = e.target.value as AlunoViradaItem['decisao'];
                              setAlunos((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, decisao: dec } : item)),
                              );
                            }}
                            className="dd-select h-9 text-xs font-semibold"
                          >
                            <option value="PROMOVIDO">PROMOVIDO</option>
                            <option value="RETIDO">RETIDO</option>
                            <option value="CONCLUINTE">CONCLUINTE</option>
                            <option value="TRANSFERIDO">TRANSFERIDO</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-between">
                <button type="button" onClick={() => setEtapa(2)} className="dd-btn-secondary">
                  Voltar
                </button>
                <button type="button" onClick={() => setEtapa(4)} className="dd-btn-primary gap-2">
                  Revisar e confirmar <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {etapa === 4 && (
            <div className="dd-card p-5 space-y-4">
              <h3 className="text-sm font-bold text-[var(--dd-ink)]">4. Confirmação e execução</h3>

              <AlertBanner tone="warning" title="Modo somente leitura:">
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="h-4 w-4 shrink-0" />
                  Ao concluir a virada, o ano letivo <strong>{anoOrigem}</strong> será encerrado e ficará em modo somente leitura para a rede. O <strong>Administrador</strong> continua podendo editar e pode habilitar ou revogar a edição para outros perfis abaixo a qualquer momento.
                </span>
              </AlertBanner>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-center">
                <div className="rounded-xl border border-[var(--dd-border)] p-3">
                  <span className="block text-[11px] text-[var(--dd-ink-muted)]">Turmas destino</span>
                  <strong className="text-lg dd-tabular">{totaisResumo.turmasAtivas}</strong>
                </div>
                <div className="rounded-xl border border-[var(--dd-border)] p-3">
                  <span className="block text-[11px] text-[var(--dd-ink-muted)]">Promovidos</span>
                  <strong className="text-lg dd-tabular text-emerald-600">{totaisResumo.promovidos}</strong>
                </div>
                <div className="rounded-xl border border-[var(--dd-border)] p-3">
                  <span className="block text-[11px] text-[var(--dd-ink-muted)]">Retidos</span>
                  <strong className="text-lg dd-tabular text-amber-600">{totaisResumo.retidos}</strong>
                </div>
                <div className="rounded-xl border border-[var(--dd-border)] p-3">
                  <span className="block text-[11px] text-[var(--dd-ink-muted)]">Concluintes</span>
                  <strong className="text-lg dd-tabular text-[var(--dd-primary)]">{totaisResumo.concluintes}</strong>
                </div>
                <div className="rounded-xl border border-[var(--dd-border)] p-3">
                  <span className="block text-[11px] text-[var(--dd-ink-muted)]">Transferidos</span>
                  <strong className="text-lg dd-tabular">{totaisResumo.transferidos}</strong>
                </div>
              </div>

              {pendencias.length > 0 && (
                <AlertBanner tone="danger" title="Encerramento bloqueado:">
                  Existem <strong>{pendencias.length}</strong> pendência(s) em <strong>{pendenciasPorEscola.length}</strong> escola(s) ({pendenciasPorEscola.map((g) => g.escola_nome).join(', ')}). Volte à Etapa 1 para copiar a lista e cobrar a regularização ao(à) Diretor(a).
                </AlertBanner>
              )}

              {resultado && resultado.ok && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-2 text-sm text-emerald-800 dark:text-emerald-200">
                  <div className="flex items-center gap-2 font-bold">
                    <CheckCircle2 className="h-5 w-5" />
                    Virada concluída ({resultado.ano_origem} → {resultado.ano_destino})
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs">
                    <StatusBadge tone="success">Turmas criadas: {resultado.turmas_criadas ?? 0}</StatusBadge>
                    <StatusBadge tone="neutral">Ignoradas/existentes: {resultado.turmas_ignoradas ?? 0}</StatusBadge>
                    <StatusBadge tone="primary">Promovidos: {resultado.alunos_promovidos ?? 0}</StatusBadge>
                    <StatusBadge tone="warning">Retidos: {resultado.alunos_retidos ?? 0}</StatusBadge>
                    <StatusBadge tone="neutral">Concluintes: {resultado.alunos_concluintes ?? 0}</StatusBadge>
                  </div>
                </div>
              )}

              <div className="flex justify-between">
                <button type="button" onClick={() => setEtapa(3)} className="dd-btn-secondary">
                  Voltar
                </button>
                <button
                  type="button"
                  disabled={executando || pendencias.length > 0}
                  onClick={() => setConfirmOpen(true)}
                  className="dd-btn-primary gap-2 disabled:opacity-50"
                >
                  <Lock className="h-4 w-4" />
                  {executando ? 'Executando virada...' : `Encerrar ${anoOrigem} e gerar ${anoDestino}`}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <div className="dd-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--dd-border)] pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[var(--dd-primary)]" />
            <div>
              <h3 className="text-sm font-bold text-[var(--dd-ink)]">
                Permissões de edição em anos encerrados
              </h3>
              <p className="text-xs text-[var(--dd-ink-muted)]">
                O perfil <strong>Administrador</strong> sempre pode editar anos encerrados e pode liberar ou revogar o acesso de edição para outros perfis.
              </p>
            </div>
          </div>
          {!isAdmin && (
            <StatusBadge tone="neutral">Somente Administrador pode alterar</StatusBadge>
          )}
        </div>

        {anosEncerrados.length === 0 ? (
          <p className="text-xs text-[var(--dd-ink-muted)]">
            Nenhum ano letivo encerrado no momento. Assim que um ano for encerrado, você poderá habilitar ou revogar aqui quais perfis terão permissão para editá-lo.
          </p>
        ) : (
          <div className="space-y-4">
            {anosEncerrados.map((anoItem) => {
              const selecionados = perfisPorAno[anoItem.ano] || [];
              const labelsPerfil: Record<(typeof PERFIS_EDICAO_ANO_ENCERRADO)[number], string> = {
                GESTOR_SEMEC: 'Gestor SEMEC',
                GESTOR: 'Diretor / Gestor Escolar',
                SECRETARIO: 'Secretário Escolar',
                PROFESSOR: 'Professor',
              };
              const salvando = salvandoPermissaoAno === anoItem.ano;

              return (
                <div
                  key={anoItem.ano}
                  className="rounded-xl border border-[var(--dd-border)] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold dd-tabular text-[var(--dd-ink)]">
                        Ano Letivo {anoItem.ano}
                      </span>
                      <StatusBadge tone="warning">Encerrado</StatusBadge>
                    </div>
                    {isAdmin && (
                      <button
                        type="button"
                        disabled={salvando}
                        onClick={async () => {
                          setSalvandoPermissaoAno(anoItem.ano);
                          try {
                            await atualizarPermissaoEdicaoAnoEncerrado(anoItem.ano, selecionados);
                            await recarregarAnos();
                            showSuccess(`Permissões de edição do ano ${anoItem.ano} atualizadas!`);
                          } catch (err) {
                            console.error('Erro ao salvar permissões do ano encerrado:', err);
                            showError('Não foi possível salvar as permissões de edição.');
                          } finally {
                            setSalvandoPermissaoAno(null);
                          }
                        }}
                        className="dd-btn-primary h-8 px-3 text-xs disabled:opacity-50"
                      >
                        {salvando ? 'Salvando...' : 'Salvar permissões'}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {PERFIS_EDICAO_ANO_ENCERRADO.map((perfil) => {
                      const checked = selecionados.includes(perfil);
                      return (
                        <label
                          key={perfil}
                          className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
                            checked
                              ? 'border-[var(--dd-primary)]/40 bg-[var(--dd-primary)]/5 text-[var(--dd-ink)]'
                              : 'border-[var(--dd-border)] text-[var(--dd-ink-muted)]'
                          } ${isAdmin ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'}`}
                        >
                          <input
                            type="checkbox"
                            disabled={!isAdmin || salvando}
                            checked={checked}
                            onChange={(e) => {
                              const marcado = e.target.checked;
                              setPerfisPorAno((prev) => {
                                const atuais = prev[anoItem.ano] || [];
                                const proximos = marcado
                                  ? Array.from(new Set([...atuais, perfil]))
                                  : atuais.filter((p) => p !== perfil);
                                return { ...prev, [anoItem.ano]: proximos };
                              });
                            }}
                          />
                          <span>{labelsPerfil[perfil]}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmActionModal
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => void handleExecutar()}
        title={`Confirmar virada ${anoOrigem} → ${anoDestino}`}
        message={
          <>
            Esta ação criará as turmas de <strong>{anoDestino}</strong>, registrará a situação dos estudantes e colocará todo o ano letivo de <strong>{anoOrigem}</strong> em modo somente leitura. Deseja prosseguir?
          </>
        }
        confirmLabel="Confirmar encerramento e virada"
        variant="warning"
        loading={executando}
      />
    </div>
  );
}
