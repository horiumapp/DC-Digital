import React, { Suspense, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, Lock } from 'lucide-react';
import { useTurma } from '../contexts/TurmaContext';
import { useAuth } from '../contexts/AuthContext';
import { APP_CONFIG } from '../config/appConfig';
import { useAnoLetivo } from '../contexts/AnoLetivoContext';
import { getDayOfWeek, formatarDataParaExibicao, getPeriodoInfoPorData } from '../utils/dateUtils';
import { filtrarHorarioParaPeriodo } from '../utils/horarioRecuperacao';
import { listarAlunosEmRecuperacao } from '../utils/recuperacaoPeriodo';
import { carregarFeriados, nomeFeriado } from '../services/feriados';
import {
  buildFrequenciaUltimaAulaUrl,
  resolverUltimaAulaBimestreAberto,
} from '../utils/entradaFrequencia';
import { tempoTemFrequencia } from '../utils/frequenciaFluxo';
import { exigeNotaNumerica, obterRegraDaTurma } from '../utils/regrasEnsino';
import { turmaEstaEmAnoEncerrado } from '../services/anoLetivoService';
import { useToast } from '../components/common/Toast';
import { AlertBanner, Skeleton } from '../components/ui/UIPrimitives';

const FrequenciaTab = React.lazy(() => import('../components/frequencia/FrequenciaTab'));
const ObjetoConhecimentoTab = React.lazy(() => import('../components/frequencia/ObjetoConhecimentoTab'));
const AnotacoesTab = React.lazy(() => import('../components/frequencia/AnotacoesTab'));
const AvaliacoesTab = React.lazy(() => import('../components/frequencia/AvaliacoesTab'));
const ParecerDescritivoTab = React.lazy(() => import('../components/frequencia/ParecerDescritivoTab'));

function TabLoading() {
  return (
    <div className="space-y-4 py-4" role="status" aria-label="Carregando etapa">
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}

export default function Frequencia() {
  const { user } = useAuth();
  const { turmaAtiva, horarioTurma, lancamentos, alunos, avaliacoes, verificarPeriodoFechado, loading } = useTurma();
  const { showWarning } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const dateFromUrl = searchParams.get('date');
  const precisaEntradaInteligente = !dateFromUrl;
  const selectedDateParam = dateFromUrl || '';
  const veioDaChamadaRapida = searchParams.get('origem') === 'ultima-aula';
  const periodoDaChamada = searchParams.get('periodo');

  // ── Shared state ──
  const [activeTab, setActiveTab] = useState('frequencia');
  const [selectedDate, setSelectedDate] = useState(selectedDateParam);
  const [entradaErro, setEntradaErro] = useState<string | null>(null);
  
  const [feriadosVersao, setFeriadosVersao] = useState(0);
  const { anoSelecionadoNum, ehAnoEncerrado, podeEditarAnoAtual } = useAnoLetivo();
  const [anoEncerrado, setAnoEncerrado] = useState(false);
  React.useEffect(() => {
    carregarFeriados(anoSelecionadoNum).finally(() => setFeriadosVersao(valor => valor + 1));
  }, [anoSelecionadoNum]);
  React.useEffect(() => {
    let ativo = true;
    if (turmaAtiva?.id) {
      turmaEstaEmAnoEncerrado(String(turmaAtiva.id), null, user?.role).then((closed) => {
        if (ativo) setAnoEncerrado(closed);
      });
    }
    return () => { ativo = false; };
  }, [turmaAtiva?.id, user?.role]);

  // Sem ?date= na URL: abre a última aula do bimestre aberto (não o 1º bimestre fixo).
  React.useEffect(() => {
    if (!precisaEntradaInteligente || !turmaAtiva || loading) return;

    const diasComAula = [...new Set(
      horarioTurma.length > 0
        ? horarioTurma.map(horario => Number(horario.dia_semana))
        : turmaAtiva.diasDeAula
    )];

    const resultado = resolverUltimaAulaBimestreAberto({
      diasComAula,
      verificarPeriodoFechado,
      isFeriado: data => Boolean(nomeFeriado(data)),
    });

    if (resultado.ok) {
      setEntradaErro(null);
      navigate(buildFrequenciaUltimaAulaUrl(String(turmaAtiva.id), resultado), { replace: true });
      return;
    }

    if (resultado.motivo === 'sem-horario') {
      setEntradaErro('Não há horários cadastrados para esta turma. Cadastre os horários antes de lançar.');
    } else if (resultado.motivo === 'sem-bimestre-aberto') {
      setEntradaErro('Não há bimestre aberto para esta turma. Use o Diário para consultar períodos encerrados.');
    } else {
      setEntradaErro(`Não há dia de aula no período ${resultado.periodoNome || 'aberto'} para esta turma.`);
    }
  }, [
    precisaEntradaInteligente,
    turmaAtiva,
    loading,
    horarioTurma,
    verificarPeriodoFechado,
    navigate,
    feriadosVersao,
  ]);

  const isPeriodoFechado = React.useMemo(() => {
    return verificarPeriodoFechado(selectedDate);
  }, [selectedDate, verificarPeriodoFechado]);
  const feriadoNome = React.useMemo(() => {
    void feriadosVersao;
    return nomeFeriado(selectedDate);
  }, [selectedDate, feriadosVersao]);
  const podeEditarEncerrado = podeEditarAnoAtual(user?.role);
  const anoEncerradoEfetivo = (ehAnoEncerrado && !podeEditarEncerrado) || anoEncerrado;
  const somenteLeitura = isPeriodoFechado || Boolean(feriadoNome) || anoEncerradoEfetivo;
  
  // Obter tempos válidos para o dia selecionado
  const dow = getDayOfWeek(selectedDate);
  const isDataRecuperacao = getPeriodoInfoPorData(selectedDate)?.id === 'RECUPERAÇÃO';
  const quartoBimestre = React.useMemo(() => {
    const bimestres = APP_CONFIG.PERIODOS.filter((p) => p.id.includes('BIMESTRE'));
    return bimestres.find((p) => p.id.trim().startsWith('4')) || bimestres[bimestres.length - 1];
  }, []);
  const activeTurmaId = turmaAtiva ? String(turmaAtiva.id).split('||')[0] : '';
  const alunosEmRecuperacao = React.useMemo(
    () =>
      isDataRecuperacao
        ? listarAlunosEmRecuperacao(alunos, avaliacoes, activeTurmaId, quartoBimestre?.dataFim)
        : alunos,
    [isDataRecuperacao, alunos, avaliacoes, activeTurmaId, quartoBimestre?.dataFim],
  );
  const temposValidosDoDia = React.useMemo(() => {
    if (!turmaAtiva || !horarioTurma) return [];
    return filtrarHorarioParaPeriodo(horarioTurma, isDataRecuperacao)
      .filter(h => Number(h.dia_semana) === dow)
      .sort((a, b) => a.tempo_ordem - b.tempo_ordem)
      .map(h => `${h.tempo_ordem}º TEMPO`);
  }, [horarioTurma, dow, turmaAtiva, isDataRecuperacao]);

  // Se não houver aula no dia, mostramos pelo menos o 1º tempo como fallback para não quebrar a UI
  const temposParaMostrar = React.useMemo(() => {
    return temposValidosDoDia.length > 0 ? temposValidosDoDia : ['1º TEMPO'];
  }, [temposValidosDoDia]);

  const [tempoAula, setTempoAula] = useState(temposParaMostrar[0]);
  const regraTurma = React.useMemo(() => obterRegraDaTurma(turmaAtiva), [turmaAtiva]);
  const usaParecerDescritivo = !exigeNotaNumerica(regraTurma);

  // Sincronizar data da URL
   
  React.useEffect(() => { setSelectedDate(selectedDateParam); }, [selectedDateParam]);
   

  // Resetar o tempo quando a data mudar (se o tempo atual não for válido para o novo dia)
   
  React.useEffect(() => {
    if (!temposParaMostrar.includes(tempoAula)) {
      setTempoAula(temposParaMostrar[0]);
    }
  }, [selectedDate, temposParaMostrar, tempoAula, setTempoAula]);
   

  const abrirAbaConteudo = (opts?: { aposFrequenciaSalva?: boolean; tempoRecemSalvo?: string }) => {
    const tempoRecemSalvo = opts?.tempoRecemSalvo;
    const temFrequencia = (tempo: string) =>
      tempo === tempoRecemSalvo || tempoTemFrequencia(selectedDate, tempo, lancamentos);

    // Clique manual na aba: só entra se já houver frequência no dia.
    // Após salvar o último tempo, o estado de lancamentos ainda pode estar
    // atrasado — nesse caso confiamos no fluxo "dia sem pendência".
    if (!opts?.aposFrequenciaSalva && !temposParaMostrar.some(temFrequencia)) {
      showWarning('Lance a frequência antes de registrar o conteúdo.');
      setActiveTab('frequencia');
      const pendingFreq = temposParaMostrar.find(t => !temFrequencia(t));
      if (pendingFreq) setTempoAula(pendingFreq);
      return;
    }

    setActiveTab('objeto');

    const pendingComFrequencia = temposParaMostrar.find(t =>
      temFrequencia(t) &&
      !lancamentos.some(l => l.data === selectedDate && l.tempo === t && l.tipo === 'conteudo')
    );
    if (pendingComFrequencia) {
      setTempoAula(pendingComFrequencia);
      return;
    }

    const comFrequencia = temposParaMostrar.find(temFrequencia);
    if (comFrequencia) setTempoAula(comFrequencia);
  };

  const handleTabChange = (tab: string) => {
    if (tab === 'objeto') {
      abrirAbaConteudo();
      return;
    }

    setActiveTab(tab);

    if (tab === 'frequencia') {
      const pendingTempo = temposParaMostrar.find(t =>
        !tempoTemFrequencia(selectedDate, t, lancamentos)
      );
      if (pendingTempo) {
        setTempoAula(pendingTempo);
      }
    }
  };

  if (!turmaAtiva) {
    return (
      <div className="portal-page min-h-[65vh] flex items-center justify-center">
        <div role="status" className="dd-card p-8 max-w-md w-full text-center shadow-[var(--dd-shadow-md)]">
          <h2 className="text-xl font-bold text-[var(--dd-ink)] mb-2">Escolha a turma para lançar</h2>
          <p className="text-sm text-[var(--dd-ink-muted)] mb-6 leading-relaxed">
            A frequência, o conteúdo e as avaliações são lançados por turma e componente. Depois de escolher, você volta direto para esta tela.
          </p>
          <Link to="/turmas?destino=frequencia" className="portal-button w-full">
            Escolher turma
          </Link>
        </div>
      </div>
    );
  }

  if (precisaEntradaInteligente) {
    if (entradaErro) {
      return (
        <div className="portal-page min-h-[65vh] flex items-center justify-center">
          <div role="alert" className="dd-card p-8 max-w-md w-full text-center shadow-[var(--dd-shadow-md)]">
            <h2 className="text-xl font-bold text-[var(--dd-ink)] mb-2">Não foi possível abrir o lançamento</h2>
            <p className="text-sm text-[var(--dd-ink-muted)] mb-6 leading-relaxed">{entradaErro}</p>
            <div className="flex flex-col gap-2.5">
              <Link to="/diario" className="portal-button w-full">
                Ir ao Diário
              </Link>
              <Link to="/turmas" className="dd-btn-secondary w-full">
                Trocar turma
              </Link>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="portal-page min-h-[65vh] flex items-center justify-center">
        <div role="status" className="flex items-center gap-2.5 text-[var(--dd-ink-muted)]">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--dd-primary)]" aria-hidden />
          <span className="text-sm font-medium">Abrindo a última aula do bimestre aberto…</span>
        </div>
      </div>
    );
  }

  const registeredTimes = (tipo: 'frequencia' | 'conteudo') =>
    new Set(
      lancamentos
        .filter(
          (l) =>
            l.data === selectedDate &&
            l.tipo === tipo &&
            String(l.turmaId).split('||')[0] === String(turmaAtiva.id).split('||')[0] &&
            temposValidosDoDia.includes(l.tempo),
        )
        .map((l) => l.tempo),
    ).size;

  const steps = [
    { id: 'frequencia', title: 'Frequência', hint: 'Quem esteve presente' },
    { id: 'objeto', title: 'Conteúdo', hint: 'O que foi ensinado' },
    { id: 'anotacoes', title: 'Anotações', hint: 'Registros da aula' },
    usaParecerDescritivo
      ? { id: 'avaliacoes', title: 'Parecer', hint: 'Acompanhamento infantil' }
      : { id: 'avaliacoes', title: 'Avaliações', hint: 'Provas e notas' },
  ];

  return (
    <div className="portal-page portal-lesson space-y-4">
      {feriadoNome && (
        <AlertBanner tone="warning" title="Feriado:">
          {feriadoNome}. Não há aula neste dia. O que já foi lançado continua visível, sem edição.
        </AlertBanner>
      )}

      {anoEncerradoEfetivo && (
        <AlertBanner tone="warning" title="Arquivo histórico:">
          <span className="inline-flex items-center gap-1.5">
            <Lock size={14} className="shrink-0" />
            Ano letivo encerrado — modo somente leitura.
          </span>
        </AlertBanner>
      )}

      {!anoEncerradoEfetivo && ehAnoEncerrado && podeEditarEncerrado && (
        <AlertBanner tone="info" title="Ano encerrado com edição liberada:">
          Seu perfil possui permissão para editar registros deste ano letivo encerrado.
        </AlertBanner>
      )}

      {isPeriodoFechado && (
        <AlertBanner tone="warning" title="Bimestre fechado:">
          <span className="inline-flex items-center gap-1.5">
            <Lock size={14} className="shrink-0" />
            Este período foi encerrado para lançamentos. Os registros abaixo estão em modo somente leitura.
          </span>
        </AlertBanner>
      )}

      {veioDaChamadaRapida && (
        <AlertBanner tone="info" role="status">
          Última aula do {periodoDaChamada || 'bimestre aberto'}: {formatarDataParaExibicao(selectedDate)}. Esse é o bimestre ainda aberto com dia de aula previsto.
        </AlertBanner>
      )}

      <div className="portal-lesson-workspace">
        <nav className="portal-lesson-steps" aria-label="Etapas do registro">
          {steps.map((step, index) => (
            <button
              key={step.id}
              type="button"
              aria-pressed={activeTab === step.id}
              onClick={() => handleTabChange(step.id)}
            >
              <span>{String(index + 1).padStart(2, '0')}</span>
              <div>
                <strong>{step.title}</strong>
                <small>
                  {step.id === 'frequencia' || step.id === 'objeto'
                    ? `${registeredTimes(step.id === 'frequencia' ? 'frequencia' : 'conteudo')} de ${temposValidosDoDia.length} tempos registrados`
                    : step.hint}
                </small>
              </div>
            </button>
          ))}
        </nav>

        <section className="portal-lesson-content">
          <header className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-medium text-[var(--dd-ink-muted)] dd-tabular">
                Registro da aula · {formatarDataParaExibicao(selectedDate)}
              </span>
              <h2>{steps.find((s) => s.id === activeTab)?.title}</h2>
            </div>
          </header>

          <div className="portal-lesson-form">
            <Suspense fallback={<TabLoading />}>
              {activeTab === 'frequencia' && (
                <FrequenciaTab
                  selectedDate={selectedDate}
                  tempoAula={tempoAula}
                  setTempoAula={setTempoAula}
                  disponiveisTempos={temposParaMostrar}
                  disabled={somenteLeitura}
                  alunosFiltrados={isDataRecuperacao ? alunosEmRecuperacao : undefined}
                  isRecuperacao={isDataRecuperacao}
                  onDiaSemPendencia={() => abrirAbaConteudo({ aposFrequenciaSalva: true, tempoRecemSalvo: tempoAula })}
                />
              )}
              {activeTab === 'objeto' && (
                <ObjetoConhecimentoTab
                  turmaAtiva={turmaAtiva}
                  selectedDate={selectedDate}
                  tempoAula={tempoAula}
                  setTempoAula={setTempoAula}
                  disponiveisTempos={temposParaMostrar}
                  disabled={somenteLeitura}
                />
              )}
              {activeTab === 'anotacoes' && (
                <AnotacoesTab
                  turmaAtiva={turmaAtiva}
                  selectedDate={selectedDate}
                  tempoAula={tempoAula}
                  setTempoAula={setTempoAula}
                  disponiveisTempos={temposParaMostrar}
                  disabled={somenteLeitura}
                />
              )}
              {activeTab === 'avaliacoes' && usaParecerDescritivo && (
                <ParecerDescritivoTab selectedDate={selectedDate} disabled={somenteLeitura} />
              )}
              {activeTab === 'avaliacoes' && !usaParecerDescritivo && (
                <AvaliacoesTab
                  selectedDate={selectedDate}
                  disabled={somenteLeitura}
                  anoEncerrado={anoEncerradoEfetivo}
                  alunosFiltrados={isDataRecuperacao ? alunosEmRecuperacao : undefined}
                  isRecuperacao={isDataRecuperacao}
                />
              )}
            </Suspense>
          </div>
        </section>
      </div>
    </div>
  );
}
