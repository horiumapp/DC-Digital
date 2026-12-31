import React, { useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, Lock, RefreshCw, School, Users } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useAnoLetivo } from '../../contexts/AnoLetivoContext';
import { APP_CONFIG } from '../../config/appConfig';
import { fetchEscolasAtivasRelatorio } from '../../services/turmaService';
import {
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
  const { recarregarAnos } = useAnoLetivo();
  const { showError, showSuccess, showWarning } = useToast();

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

  const [ignorarPendencias, setIgnorarPendencias] = useState(false);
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

  if (!autorizado) {
    return <Navigate to="/administracao" replace />;
  }

  const handleExecutar = async () => {
    setConfirmOpen(false);
    if (pendencias.length > 0 && !ignorarPendencias) {
      showWarning('Há fechamentos em aberto. Conclua os fechamentos ou marque a opção de prosseguir mesmo assim.');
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
        ignorarPendencias,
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
                    <AlertTriangle className="h-4 w-4 text-amber-600" /> Fechamentos em aberto
                  </div>
                  <p className="mt-1 text-2xl font-bold dd-tabular text-amber-600">{pendencias.length}</p>
                </div>
              </div>

              {pendencias.length > 0 && (
                <AlertBanner tone="warning" title="Atenção:">
                  Existem {pendencias.length} fechamento(s) bimestral(is) não encerrados em {anoOrigem}. Recomenda-se concluir os fechamentos antes da virada.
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
                  Ao concluir a virada, o ano letivo <strong>{anoOrigem}</strong> será encerrado e ficará estritamente em modo somente leitura para toda a rede.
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
                <label className="flex items-center gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs font-medium text-amber-800 dark:text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ignorarPendencias}
                    onChange={(e) => setIgnorarPendencias(e.target.checked)}
                  />
                  <span>
                    Estou ciente dos {pendencias.length} fechamento(s) em aberto e autorizo executar a virada mesmo assim.
                  </span>
                </label>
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
                  disabled={executando || (pendencias.length > 0 && !ignorarPendencias)}
                  onClick={() => setConfirmOpen(true)}
                  className="dd-btn-primary gap-2"
                >
                  <Lock className="h-4 w-4" />
                  {executando ? 'Executando virada...' : `Encerrar ${anoOrigem} e gerar ${anoDestino}`}
                </button>
              </div>
            </div>
          )}
        </>
      )}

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
