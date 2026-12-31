import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Check, Pencil, Trash2, RefreshCw, AlertTriangle, ArrowLeft, ChevronDown, Plus } from 'lucide-react';
import { useToast } from '../common/Toast';
import { useTurma } from '../../contexts/TurmaContext';
import { supabase } from '../../lib/supabase';
import * as OfflineStorage from '../../services/offlineStorage';
import { formatarDataParaExibicao, formatarDataParaISO, getBimestrePorData, getPeriodoInfoPorData } from '../../utils/dateUtils';
import Captcha from '../common/Captcha';
import { useCaptcha } from '../../hooks/useCaptcha';
import { useUnsavedChangesWarning } from '../../hooks/useUnsavedChangesWarning';
import { translateSupabaseError } from '../../utils/supabaseErrors';
import { tempoTemFrequencia } from '../../utils/frequenciaFluxo';
import { AlertBanner, Modal, StatusBadge } from '../ui/UIPrimitives';

interface CurriculoObjeto {
  id?: string;
  unidade_id?: string;
  descricao: string;
}
interface CurriculoHabilidade {
  id?: string;
  unidade_id?: string;
  codigo: string;
}
interface CurriculoUnidade {
  id: string;
  modalidade: string;
  ano: string;
  bimestre: string;
  disciplina: string;
  nome: string;
  objetos: CurriculoObjeto[];
  habilidades: CurriculoHabilidade[];
}

function normalizarAssunto(valor: string): string {
  return valor.trim().toLowerCase().replace(/\s+/g, ' ');
}

interface ObjetoConhecimentoTabProps {
  turmaAtiva: { id: string; nome?: string; ensino?: string; fase?: string; componente?: string } | null;
  selectedDate: string;
  tempoAula: string;
  setTempoAula: (v: string) => void;
  disponiveisTempos: string[];
  disabled?: boolean;
}

export default function ObjetoConhecimentoTab({
  turmaAtiva,
  selectedDate,
  tempoAula,
  setTempoAula,
  disponiveisTempos,
  disabled,
}: ObjetoConhecimentoTabProps) {
  const navigate = useNavigate();
  const { registrarLancamento: _registrarLancamento, removerLancamento: _removerLancamento, salvarConteudo, buscarConteudo, removerConteudo, lancamentos, conteudos = [] } = useTurma();

  const _isLancado = lancamentos.some(l => 
    l.data === selectedDate && 
    l.tempo === tempoAula && 
    l.tipo === 'conteudo'
  );
  const frequenciaDoTempoLancada = tempoTemFrequencia(selectedDate, tempoAula, lancamentos);

  const [isAddingObjeto, setIsAddingObjeto] = useState(false);
  const [objetoSalvo, setObjetoSalvo] = useState(false);
  const [objetoData, setObjetoData] = useState<{ descricao: string; observacao: string; status: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const clearUnsavedWarning = useUnsavedChangesWarning(isAddingObjeto);

  const {
    generatedCaptcha,
    captchaInput,
    setCaptchaInput,
    captchaError,
    generateNewCaptcha,
    validateCaptcha
  } = useCaptcha();
  
  // Lógica de Currículo Dinâmico (Busca no Banco)
  const [unidadesBD, setUnidadesBD] = useState<CurriculoUnidade[]>([]);
  const [_loadingCurriculo, setLoadingCurriculo] = useState(false);
  const [curriculoIndisponivel, setCurriculoIndisponivel] = useState(false);

  useEffect(() => {
    async function loadCurriculo() {
      if (!turmaAtiva) return;
      setLoadingCurriculo(true);

      const modalidadeRaw = turmaAtiva.ensino || '';
      // Extract prefix before '(' to avoid mismatches between '°' and 'º'.
      let modalidade = modalidadeRaw.split('(')[0].trim();
      let ano = turmaAtiva.fase || '';
      // Extract leading digit from phase (e.g. "1° ANO A" -> "1º Ano") to match curriculum format.
      const matchAno = ano.match(/^(\d+)/);
      const numeroAno = matchAno ? parseInt(matchAno[1], 10) : NaN;
      if (matchAno) ano = `${matchAno[1]}º Ano`;

      // Quando a turma vem da etapa genérica "Ensino Fundamental" (nova arquitetura),
      // mapeia para o rótulo usado em curriculo_unidades ("Fundamental Anos Iniciais/Finais").
      const modNormalizada = modalidade
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      if (
        modNormalizada === 'ensino fundamental' ||
        modNormalizada === 'fundamental'
      ) {
        modalidade =
          !Number.isNaN(numeroAno) && numeroAno >= 6
            ? 'Fundamental Anos Finais'
            : 'Fundamental Anos Iniciais';
      }

      const chave = {
        modalidade,
        ano,
        bimestre: getBimestrePorData(selectedDate) || '',
        disciplina: turmaAtiva.componente || '',
      };

      try {
        let unidades: CurriculoUnidade[] = [];

        if (navigator.onLine) {
          const { data, error } = await supabase
            .from('curriculo_unidades')
            .select('*, objetos:curriculo_objetos(*), habilidades:curriculo_habilidades(*)')
            .ilike('modalidade', `%${chave.modalidade}%`)
            .eq('ano', chave.ano)
            .eq('bimestre', chave.bimestre)
            .ilike('disciplina', `%${chave.disciplina}%`);

          if (error) throw error;
          unidades = (data || []) as CurriculoUnidade[];
          if (unidades.length > 0) {
            await OfflineStorage.cacheCurriculo(unidades.map(unidade => ({
              id: unidade.id,
              modalidade: unidade.modalidade,
              ano: unidade.ano,
              bimestre: unidade.bimestre,
              disciplina: unidade.disciplina,
              nome: unidade.nome,
              objetos: unidade.objetos || [],
              habilidades: unidade.habilidades || [],
            })));
          }
        }

        if (unidades.length === 0) {
          unidades = await OfflineStorage.getCachedCurriculo(chave);
        }

        setUnidadesBD(unidades);
        setCurriculoIndisponivel(unidades.length === 0);
      } catch (err) {
        console.error('Erro ao buscar currículo:', err);
        const unidadesCache = await OfflineStorage.getCachedCurriculo(chave);
        setUnidadesBD(unidadesCache);
        setCurriculoIndisponivel(unidadesCache.length === 0);
      } finally {
        setLoadingCurriculo(false);
      }
    }
    loadCurriculo();
  }, [turmaAtiva, selectedDate]);

  const unidadesDisponiveis = unidadesBD;

  const todosConteudos = React.useMemo(() => {
    const list: { unidade: string; descricao: string }[] = [];
    unidadesDisponiveis.forEach(u => {
      u.objetos?.forEach((o: CurriculoObjeto | string) => {
        const desc = typeof o === 'object' && o !== null ? (o.descricao || '') : o;
        if (desc) list.push({ unidade: u.nome || '', descricao: desc });
      });
    });
    return list;
  }, [unidadesDisponiveis]);

  const lancadosNoBimestre = React.useMemo(() => {
    const periodo = getPeriodoInfoPorData(selectedDate);
    const mapa = new Map<string, string>();
    conteudos.forEach(conteudo => {
      const data = formatarDataParaISO(conteudo.data);
      if (periodo && (data < periodo.dataInicio || data > periodo.dataFim)) return;
      conteudo.objetos?.forEach(objeto => {
        const chave = normalizarAssunto(String(objeto || ''));
        if (!chave) return;
        const anterior = mapa.get(chave);
        if (!anterior || data > anterior) mapa.set(chave, data);
      });
    });
    return mapa;
  }, [conteudos, selectedDate]);

  const [objetoConhecimento, setObjetoConhecimento] = useState('');
  const [listaConteudosAberta, setListaConteudosAberta] = useState(false);
  const listaConteudosRef = useRef<HTMLDivElement>(null);
  const [objetoObservacao, setObjetoObservacao] = useState('');
  const [objetoStatus, setObjetoStatus] = useState('Ministrado');
  const [modoTextoLivre, setModoTextoLivre] = useState(false);
  const [aplicarTodosTempos, setAplicarTodosTempos] = useState(true);

  const temposElegiveisReplicacao = React.useMemo(
    () => disponiveisTempos.filter((t) => t === tempoAula || tempoTemFrequencia(selectedDate, t, lancamentos)),
    [disponiveisTempos, tempoAula, selectedDate, lancamentos],
  );

  const [showDeleteObjetoModal, setShowDeleteObjetoModal] = useState(false);

  // Carregar do banco de dados ao mudar data ou tempo
  React.useEffect(() => {
    const carregar = async () => {
      if (turmaAtiva && selectedDate && tempoAula) {
        const dados = await buscarConteudo(selectedDate, tempoAula);
        if (dados) {
          // Garantir que o valor de objetos é sempre string (pode vir como objeto do banco)
          const rawObj = dados.objetos[0];
          const objStr = typeof rawObj === 'object' && rawObj !== null
            ? ((rawObj as Record<string, unknown>).descricao as string || (rawObj as Record<string, unknown>).titulo_oc as string || JSON.stringify(rawObj))
            : (rawObj || '');
          setObjetoSalvo(true);
          setObjetoData({
            descricao: objStr,
            observacao: dados.descricao || '',
            status: 'Ministrado'
          });
          setObjetoConhecimento(objStr);
          setObjetoObservacao(dados.descricao || '');
        } else {
          setObjetoSalvo(false);
          setObjetoData(null);
          setObjetoConhecimento('');
          setObjetoObservacao('');
        }
      }
    };
    carregar();
  }, [selectedDate, tempoAula, turmaAtiva, buscarConteudo, unidadesDisponiveis, curriculoIndisponivel]);

  useEffect(() => {
    if (!listaConteudosAberta) return;
    const fechar = (evento: MouseEvent) => {
      if (!listaConteudosRef.current?.contains(evento.target as Node)) setListaConteudosAberta(false);
    };
    const tecla = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') setListaConteudosAberta(false);
    };
    document.addEventListener('mousedown', fechar);
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('mousedown', fechar);
      document.removeEventListener('keydown', tecla);
    };
  }, [listaConteudosAberta]);

  const escolherConteudo = (descricao: string) => {
    setObjetoConhecimento(descricao);
    setListaConteudosAberta(false);
  };

  const { showWarning, showError } = useToast();

  const handleExcluirObjeto = async () => {
    await removerConteudo(selectedDate, tempoAula);
    setObjetoSalvo(false);
    setObjetoData(null);
    setObjetoObservacao('');
    setShowDeleteObjetoModal(false);
  };

  const handleVoltar = () => {
    setIsAddingObjeto(false);
    setCaptchaInput('');
    generateNewCaptcha();
  };

  const abrirFormularioConteudo = () => {
    if (!frequenciaDoTempoLancada) {
      showWarning(`Lance a frequência do ${tempoAula} antes de registrar o conteúdo.`);
      return;
    }
    generateNewCaptcha();
    setIsAddingObjeto(true);
  };

  const handleSave = async () => {
    if (isSaving) return;
    if (!frequenciaDoTempoLancada) {
      showWarning(`Lance a frequência do ${tempoAula} antes de registrar o conteúdo.`);
      setIsAddingObjeto(false);
      return;
    }
    // Validação: todos os campos obrigatórios devem estar preenchidos
    if (!objetoConhecimento || (typeof objetoConhecimento === 'string' && objetoConhecimento.trim() === '')) {
      showWarning('Por favor, preencha o Conteúdo Ministrado antes de salvar.');
      return;
    }

    if (!validateCaptcha()) {
      showError('Código de confirmação incorreto. Tente novamente.');
      return;
    }

    // Garantir que objetoConhecimento seja string ao salvar
    const objParaSalvar = typeof objetoConhecimento === 'object' && objetoConhecimento !== null
      ? ((objetoConhecimento as Record<string, unknown>).descricao as string || (objetoConhecimento as Record<string, unknown>).titulo_oc as string || JSON.stringify(objetoConhecimento))
      : objetoConhecimento;

    setIsSaving(true);
    try {
      const temposAlvo = aplicarTodosTempos && temposElegiveisReplicacao.length > 1
        ? temposElegiveisReplicacao
        : [tempoAula];

      let gravado = false;
      for (const tempoAlvo of temposAlvo) {
        gravado = await salvarConteudo({
          turmaId: String(turmaAtiva?.id || ''),
          data: selectedDate,
          tempo: tempoAlvo,
          objetos: [objParaSalvar],
          habilidades: [],
          descricao: objetoObservacao,
        });
        if (!gravado) break;
      }
      // O contexto já exibiu o motivo (período fechado ou falha de gravação).
      // Sair sem limpar o formulário evita que o professor perca o texto digitado.
      if (!gravado) return;

      setObjetoData({ descricao: objParaSalvar, observacao: objetoObservacao, status: objetoStatus });
      setObjetoSalvo(true);
      setIsAddingObjeto(false);
      setCaptchaInput('');
      generateNewCaptcha();
      window.scrollTo({ top: 0, behavior: 'smooth' });

      // Auto-advance para o próximo tempo pendente (ou próximo sequencial sem lançamento)
      const currentIndex = disponiveisTempos.indexOf(tempoAula);
      const subsequentTempos = currentIndex >= 0 ? disponiveisTempos.slice(currentIndex + 1) : [];
      const previousTempos = currentIndex >= 0 ? disponiveisTempos.slice(0, currentIndex) : disponiveisTempos;
      const orderedTempos = [...subsequentTempos, ...previousTempos];

      const nextPendingTempo = temposAlvo.length >= disponiveisTempos.length
        ? undefined
        : orderedTempos.find(t =>
            t !== tempoAula &&
            !temposAlvo.includes(t) &&
            tempoTemFrequencia(selectedDate, t, lancamentos) &&
            !lancamentos.some(l => l.data === selectedDate && l.tempo === t && l.tipo === 'conteudo')
          );

      if (nextPendingTempo) {
        setTempoAula(nextPendingTempo);
        setObjetoConhecimento('');
        setObjetoObservacao('');
        setObjetoSalvo(false);
        setObjetoData(null);
      } else {
        // Limpa o dirty de forma síncrona antes do navigate — senão o
        // UnsavedNavigationGuard ainda vê alterações pendentes e mostra o modal.
        clearUnsavedWarning();
        navigate(`/diario?date=${selectedDate}${turmaAtiva?.id ? `&turmaId=${turmaAtiva.id}` : ''}`);
      }
    } catch (err) {
      console.error('Erro ao salvar conteúdo ministrado:', err);
      showError(translateSupabaseError(err));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="relative space-y-5">
      {!isAddingObjeto ? (
        <>
          <div className="bg-[var(--dd-surface-subtle)] border border-[var(--dd-border)] rounded-xl p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="w-full sm:w-64">
              <label htmlFor="objeto-tempo-select" className="block text-xs font-semibold text-[var(--dd-ink-muted)] mb-1">
                Tempo da aula
              </label>
              <select
                id="objeto-tempo-select"
                className="dd-select"
                value={tempoAula}
                onChange={(e) => setTempoAula(e.target.value)}
              >
                {disponiveisTempos.map((t: string) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {!disabled && (
                <button
                  type="button"
                  onClick={abrirFormularioConteudo}
                  disabled={!frequenciaDoTempoLancada}
                  title={!frequenciaDoTempoLancada ? `Lance a frequência do ${tempoAula} antes` : undefined}
                  className="dd-btn-primary"
                >
                  <Plus className="w-4 h-4" /> Adicionar Conteúdo
                </button>
              )}
              <Link
                to={`/diario?date=${selectedDate}${turmaAtiva?.id ? `&turmaId=${turmaAtiva.id}` : ''}`}
                className="dd-btn-secondary"
              >
                <ArrowLeft className="w-4 h-4" />
                Voltar ao Diário
              </Link>
            </div>
          </div>

          {!disabled && !frequenciaDoTempoLancada && (
            <AlertBanner tone="warning" role="status">
              A frequência do <strong>{tempoAula}</strong> ainda não foi lançada. Conclua a aba Frequência deste tempo antes de registrar o conteúdo.
            </AlertBanner>
          )}

          {!objetoSalvo && (
            <AlertBanner tone="info" role="status">
              Nenhum conteúdo registrado para o {tempoAula || 'tempo selecionado'}.
              {!disabled && frequenciaDoTempoLancada && ' Use o botão acima para registrar.'}
            </AlertBanner>
          )}

          {objetoSalvo && objetoData && (
            <div className="dd-table-wrap">
              <table className="dd-table min-w-[600px]">
                <thead>
                  <tr>
                    <th>Conteúdo ministrado</th>
                    <th>Observações</th>
                    <th>Status</th>
                    <th className="text-center">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="font-medium text-[var(--dd-ink)]">{objetoData.descricao}</td>
                    <td className="text-[var(--dd-ink-muted)]">{objetoData.observacao || '—'}</td>
                    <td>
                      <StatusBadge tone="success">{objetoData.status}</StatusBadge>
                    </td>
                    <td>
                      <div className="flex items-center justify-center gap-2">
                        {!disabled ? (
                          <>
                            <button
                              type="button"
                              onClick={abrirFormularioConteudo}
                              disabled={!frequenciaDoTempoLancada}
                              title={!frequenciaDoTempoLancada ? `Lance a frequência do ${tempoAula} antes` : undefined}
                              className="dd-btn-secondary !min-h-8 !px-3 !text-xs"
                            >
                              <Pencil className="w-3.5 h-3.5" /> Alterar
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowDeleteObjetoModal(true)}
                              className="dd-btn-danger !min-h-8 !px-3 !text-xs"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Excluir
                            </button>
                          </>
                        ) : (
                          <span className="text-xs text-[var(--dd-ink-muted)]">—</span>
                        )}
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
              <div className="px-4 py-2.5 bg-[var(--dd-surface-subtle)] border-t border-[var(--dd-border)] text-xs text-[var(--dd-ink-muted)]">
                Exibindo <strong className="text-[var(--dd-ink)] dd-tabular">1</strong> registro neste tempo
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="space-y-5">
          {curriculoIndisponivel && (
            <AlertBanner tone="warning" title="Currículo não cadastrado:">
              O currículo para a disciplina de <strong>{turmaAtiva?.componente || 'esta turma'}</strong> ainda não foi inserido no sistema. O modo de <strong>Texto Livre</strong> foi ativado automaticamente para que você possa registrar o conteúdo manualmente.
            </AlertBanner>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
            <div className="sm:col-span-8">
              <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)] mb-1.5">
                Conteúdo ministrado
              </label>
              {todosConteudos.length > 0 && !modoTextoLivre ? (
                <div className="relative" ref={listaConteudosRef}>
                  <button
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={listaConteudosAberta}
                    onClick={() => setListaConteudosAberta((aberta) => !aberta)}
                    className="dd-input text-left flex items-center justify-between gap-2"
                  >
                    <span className={objetoConhecimento ? 'text-[var(--dd-ink)]' : 'text-[var(--dd-ink-muted)]'}>
                      {objetoConhecimento || 'Selecione o Conteúdo Ministrado...'}
                    </span>
                    <ChevronDown className={`w-4 h-4 shrink-0 text-[var(--dd-ink-muted)] transition-transform ${listaConteudosAberta ? 'rotate-180' : ''}`} />
                  </button>
                  {listaConteudosAberta && (
                    <div
                      role="listbox"
                      aria-label="Conteúdos do bimestre"
                      className="absolute z-30 mt-1.5 w-full max-h-72 overflow-y-auto rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-elevated)] shadow-[var(--dd-shadow-lg)] py-1"
                    >
                      {todosConteudos.map((item) => {
                        const dataLancamento = lancadosNoBimestre.get(normalizarAssunto(item.descricao));
                        const selecionado = objetoConhecimento === item.descricao;
                        return (
                          <button
                            key={item.descricao}
                            type="button"
                            role="option"
                            aria-selected={selecionado}
                            onClick={() => escolherConteudo(item.descricao)}
                            className={`w-full px-3.5 py-2.5 text-left text-sm hover:bg-[var(--dd-surface-subtle)] transition-colors ${
                              selecionado ? 'bg-[var(--dd-primary-soft)]' : ''
                            } ${dataLancamento ? 'text-[var(--dd-status-done)]' : 'text-[var(--dd-ink)]'}`}
                          >
                            <span className="block font-medium">{item.descricao}</span>
                            {dataLancamento && (
                              <span className="block text-[11px] font-semibold opacity-90 mt-0.5 dd-tabular">
                                Já lançado em {formatarDataParaExibicao(dataLancamento)}
                              </span>
                            )}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => {
                          setModoTextoLivre(true);
                          setObjetoConhecimento('');
                          setListaConteudosAberta(false);
                        }}
                        className="w-full border-t border-[var(--dd-border)] px-3.5 py-2.5 text-left text-xs font-semibold text-[var(--dd-primary)] hover:bg-[var(--dd-surface-subtle)]"
                      >
                        Outro / digitar texto livre
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    className="dd-input"
                    value={objetoConhecimento}
                    onChange={(e) => setObjetoConhecimento(e.target.value)}
                    placeholder="Digite o conteúdo ministrado..."
                  />
                  {todosConteudos.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setModoTextoLivre(false)}
                      className="text-xs text-[var(--dd-primary)] hover:underline font-semibold"
                    >
                      ← Selecionar da lista de currículo
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:col-span-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)] mb-1.5">Tempo de aula</label>
                <select
                  className="dd-select"
                  value={tempoAula}
                  onChange={(e) => setTempoAula(e.target.value)}
                >
                  {disponiveisTempos.map((t: string) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)] mb-1.5">Status</label>
                <select
                  className="dd-select"
                  value={objetoStatus}
                  onChange={(e) => setObjetoStatus(e.target.value)}
                >
                  <option>Ministrado</option>
                  <option>Planejado</option>
                  <option>Em andamento</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)] mb-1.5">Observação</label>
            <textarea
              className="dd-textarea min-h-[110px] resize-y"
              value={objetoObservacao}
              onChange={(e) => setObjetoObservacao(e.target.value)}
              placeholder="Anotações complementares sobre o desenvolvimento do conteúdo..."
            />
          </div>

          <div className="dd-card p-5 space-y-4">
            {!disabled && temposElegiveisReplicacao.length > 1 && (
              <label className="flex items-start gap-2.5 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-subtle)] p-3 text-xs font-medium text-[var(--dd-ink)] cursor-pointer max-w-lg">
                <input
                  type="checkbox"
                  checked={aplicarTodosTempos}
                  onChange={(e) => setAplicarTodosTempos(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Replicar este conteúdo para todos os <strong>{temposElegiveisReplicacao.length} tempos</strong> do dia ({temposElegiveisReplicacao.join(', ')})
                </span>
              </label>
            )}
            {!disabled && (
              <Captcha
                generatedCaptcha={generatedCaptcha}
                captchaInput={captchaInput}
                setCaptchaInput={setCaptchaInput}
                captchaError={captchaError}
                generateNewCaptcha={generateNewCaptcha}
              />
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              {!disabled ? (
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={isSaving}
                  className="dd-btn-primary !px-5 !py-2.5"
                >
                  {isSaving ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      Gravando...
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      {aplicarTodosTempos && temposElegiveisReplicacao.length > 1
                        ? `Confirmar e Gravar em Todos os ${temposElegiveisReplicacao.length} Tempos`
                        : 'Confirmar e Gravar Conteúdo Ministrado'}
                    </>
                  )}
                </button>
              ) : (
                <div className="text-xs text-[var(--dd-status-partial)] bg-amber-500/10 px-4 py-2.5 rounded-xl border border-amber-500/25 font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" />
                  Período letivo fechado — edições não são permitidas.
                </div>
              )}

              <button type="button" onClick={handleVoltar} className="dd-btn-secondary !px-5">
                Voltar
              </button>
            </div>
          </div>
        </div>
      )}

      <Modal
        isOpen={showDeleteObjetoModal}
        onClose={() => setShowDeleteObjetoModal(false)}
        title="Excluir conteúdo ministrado"
        icon={<Trash2 size={18} className="text-[var(--dd-status-pending)]" />}
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setShowDeleteObjetoModal(false)} className="dd-btn-secondary">
              Cancelar
            </button>
            <button type="button" onClick={handleExcluirObjeto} className="dd-btn-danger">
              <Trash2 className="w-4 h-4" /> Sim, excluir
            </button>
          </>
        }
      >
        <div className="space-y-2 text-sm text-[var(--dd-ink-secondary)]">
          <p>
            Tem certeza que deseja excluir o conteúdo ministrado lançado para o dia <strong className="text-[var(--dd-ink)]">{selectedDate}</strong>, tempo <strong className="text-[var(--dd-ink)]">{tempoAula}</strong>?
          </p>
          <p className="text-xs text-[var(--dd-status-pending)] font-medium">Esta ação não pode ser desfeita.</p>
        </div>
      </Modal>
    </div>
  );
}
