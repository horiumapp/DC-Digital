import React, { useState, useEffect, useCallback } from 'react';
import { X, BookOpen, Building2, Edit2, Check, Loader2, LogIn, RotateCw, Maximize2, AlertCircle } from 'lucide-react';
import { createPortal } from 'react-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useAnoLetivo } from '../contexts/AnoLetivoContext';
import { db } from '../lib/db';
import { useToast } from './common/Toast';
import { APP_CONFIG } from '../config/appConfig';
import { obterPeriodoRecuperacao } from '../utils/recuperacaoPeriodo';
import { salvarPeriodoRecuperacao } from '../services/academicCalendar';
import {
  obterDiasDaRecuperacao,
  validarQuantidadeAulasRecuperacao,
  type TipoGradeHorario,
} from '../utils/horarioRecuperacao';

export interface ScheduleTurmaItem {
  id?: string;
  nome?: string;
  turno?: string;
  componente_horario?: string;
}

interface ScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  professorId?: string;
  escolaId?: string;
}

const DIAS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const SLOTS = [1, 2, 3, 4, 5, 6, 7];

interface LockableScreenOrientation {
  lock?: (orientation: string) => Promise<void>;
  unlock?: () => void;
}

const ScheduleModal = React.memo(function ScheduleModal({ isOpen, onClose, professorId, escolaId }: ScheduleModalProps) {
  const { showError, showSuccess } = useToast();
  const [loading, setLoading] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [tipoGrade, setTipoGrade] = useState<TipoGradeHorario>('REGULAR');
  const [regularSchedule, setRegularSchedule] = useState<Record<string, ScheduleTurmaItem>>({});
  const [recuperacaoSchedule, setRecuperacaoSchedule] = useState<Record<string, ScheduleTurmaItem>>({});
  const [turmas, setTurmas] = useState<ScheduleTurmaItem[]>([]);
  const [professorDisciplinas, setProfessorDisciplinas] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const { user } = useAuth();
  const { anoSelecionado, podeEditarAnoAtual } = useAnoLetivo();

  const schedule = tipoGrade === 'RECUPERACAO' ? recuperacaoSchedule : regularSchedule;
  const setSchedule = tipoGrade === 'RECUPERACAO' ? setRecuperacaoSchedule : setRegularSchedule;

  const periodoRecuperacaoInicial = React.useMemo(() => obterPeriodoRecuperacao(APP_CONFIG.PERIODOS), []);
  const [recDataInicio, setRecDataInicio] = useState(() => periodoRecuperacaoInicial?.dataInicio || `${APP_CONFIG.YEAR}-12-15`);
  const [recDataFim, setRecDataFim] = useState(() => periodoRecuperacaoInicial?.dataFim || `${APP_CONFIG.YEAR}-12-18`);
  const [salvandoPeriodoRec, setSalvandoPeriodoRec] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const atual = obterPeriodoRecuperacao(APP_CONFIG.PERIODOS);
      if (atual) {
        setRecDataInicio(atual.dataInicio);
        setRecDataFim(atual.dataFim);
      }
    }
  }, [isOpen]);

  const diasRecuperacao = React.useMemo(
    () => obterDiasDaRecuperacao(recDataInicio, recDataFim),
    [recDataInicio, recDataFim],
  );
  const colunasVisiveis = React.useMemo(
    () =>
      tipoGrade === 'RECUPERACAO'
        ? diasRecuperacao.map((d) => ({ diaSemana: d.diaSemana, label: `${d.nomeDia} (${d.dataCurta})` }))
        : DIAS.map((dia, idx) => ({ diaSemana: idx + 1, label: dia })),
    [tipoGrade, diasRecuperacao],
  );
  const validacaoRecuperacao = React.useMemo(
    () => validarQuantidadeAulasRecuperacao(regularSchedule, recuperacaoSchedule, professorDisciplinas[0] || ''),
    [regularSchedule, recuperacaoSchedule, professorDisciplinas],
  );

  const toggleOrientation = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        const el = document.documentElement;
        if (el.requestFullscreen) {
          await el.requestFullscreen();
        }
        const orient = window.screen.orientation as unknown as LockableScreenOrientation | undefined;
        if (orient && typeof orient.lock === 'function') {
          await orient.lock('landscape').catch(() => {});
        }
      } else {
        const orient = window.screen.orientation as unknown as LockableScreenOrientation | undefined;
        if (orient && typeof orient.unlock === 'function') {
          orient.unlock();
        }
        if (document.exitFullscreen) {
          await document.exitFullscreen().catch(() => {});
        }
      }
    } catch {
      // Falha silenciosa em navegadores sem suporte
    }
  }, []);

  const handleClose = useCallback(() => {
    setSaveError(null);
    if (document.fullscreenElement) {
      const orient = window.screen.orientation as unknown as LockableScreenOrientation | undefined;
      if (orient && typeof orient.unlock === 'function') {
        orient.unlock();
      }
      document.exitFullscreen().catch(() => {});
    }
    onClose();
  }, [onClose]);

  useEffect(() => {
    return () => {
      if (document.fullscreenElement) {
        const orient = window.screen.orientation as unknown as LockableScreenOrientation | undefined;
        if (orient && typeof orient.unlock === 'function') {
          orient.unlock();
        }
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  const canEdit = ['ADMIN', 'GESTOR', 'SECRETARIO'].includes(user?.role || '') && podeEditarAnoAtual(user?.role);

  const fetchData = React.useCallback(async (pIds?: string | string[], eId?: string) => {
    // Garantir que pIds seja um array
    const targetProfIds = Array.isArray(pIds) ? pIds : (pIds ? [pIds] : (professorId ? [professorId] : []));
    const targetEscolaId = eId || escolaId;

    if (targetProfIds.length === 0 || !targetEscolaId) return;

    setLoading(true);
    try {
      if (!navigator.onLine) throw new Error('Offline');

      // 1. Buscar Turmas desta escola no ano letivo selecionado
      const { data: turmasData } = await supabase
        .from('turmas')
        .select('id, nome, turno, escola_id, ano_letivo')
        .eq('escola_id', targetEscolaId)
        .eq('ano_letivo', anoSelecionado);
      
      if (turmasData) {
        const sortedTurmas = [...turmasData].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
        setTurmas(sortedTurmas);
      }
      
      // 2. Buscar Disciplinas do Professor (unificando de todos os perfis)
      const { data: profsData } = await supabase
        .from('professores')
        .select('disciplinas')
        .in('id', targetProfIds);
      
      const allDisciplinas: string[] = [];
      profsData?.forEach(p => {
        if (p.disciplinas) allDisciplinas.push(...p.disciplinas);
      });
      setProfessorDisciplinas([...new Set(allDisciplinas)]);

      // 3. Buscar Horários atuais de TODOS os perfis vinculados (Regular + Recuperação) no ano letivo selecionado
      const { data: scheduleData } = await supabase
        .from('professor_horarios')
        .select('dia_semana, tempo_ordem, componente, tipo_grade, ano_letivo, turmas(id, nome, turno, escola_id, ano_letivo)')
        .in('professor_id', targetProfIds)
        .eq('escola_id', targetEscolaId)
        .eq('ano_letivo', anoSelecionado);

      const mappedRegular: Record<string, ScheduleTurmaItem> = {};
      const mappedRecuperacao: Record<string, ScheduleTurmaItem> = {};
      if (scheduleData) {
        scheduleData.forEach(item => {
          const key = `${item.dia_semana}-${item.tempo_ordem}`;
          const entry: ScheduleTurmaItem = {
            ...item.turmas,
            componente_horario: item.componente
          };
          if (item.tipo_grade === 'RECUPERACAO') {
            mappedRecuperacao[key] = entry;
          } else {
            mappedRegular[key] = entry;
          }
        });
      }
      setRegularSchedule(mappedRegular);
      setRecuperacaoSchedule(mappedRecuperacao);
    } catch (err) {
      console.warn('[ScheduleModal] Usando fallback local para horários:', err);
      
      // Fallback local do IndexedDB
      try {
        // 1. Buscar Turmas do IndexedDB filtradas pelo ano letivo selecionado
        const localTurmasAll = await db.turmas.where('escola_id').equals(targetEscolaId).toArray();
        const localTurmas = localTurmasAll.filter(
          (t) => !t.ano_letivo || String(t.ano_letivo) === String(anoSelecionado),
        );
        const sortedLocalTurmas = [...localTurmas].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
        setTurmas(sortedLocalTurmas);
        
        // 2. Buscar Horários locais
        const localHorarios = await db.horarios.toArray(); 
        // Filtrar localmente os horários que pertencem às turmas da escola alvo
        const schoolTurmaIds = new Set(localTurmas.map(t => t.id));
        const filteredHorarios = localHorarios.filter(h => schoolTurmaIds.has(h.turma_id));
        
        // 3. Mapear horários
        const mappedRegular: Record<string, ScheduleTurmaItem> = {};
        const mappedRecuperacao: Record<string, ScheduleTurmaItem> = {};
        filteredHorarios.forEach(item => {
          const key = `${item.dia_semana}-${item.tempo_ordem}`;
          const matchingTurma = localTurmas.find(t => t.id === item.turma_id);
          if (matchingTurma) {
            const entry: ScheduleTurmaItem = {
              id: matchingTurma.id,
              nome: matchingTurma.nome,
              turno: matchingTurma.turno,
              componente_horario: item.componente
            };
            if (item.tipo_grade === 'RECUPERACAO') {
              mappedRecuperacao[key] = entry;
            } else {
              mappedRegular[key] = entry;
            }
          }
        });
        setRegularSchedule(mappedRegular);
        setRecuperacaoSchedule(mappedRecuperacao);
        
        // 4. Disciplinas do professor com base nos horários carregados
        const uniqueComps = [...new Set(filteredHorarios.map(h => h.componente).filter(Boolean))];
        setProfessorDisciplinas(uniqueComps);
        
      } catch (localErr) {
        console.error('[ScheduleModal] Falha crítica no fallback offline de horários:', localErr);
      }
    }
    setLoading(false);
  }, [professorId, escolaId, anoSelecionado]);

   
  const fetchProfessorContext = React.useCallback(async () => {
    if (!user?.email) return;
    setLoading(true);
    try {
      if (!navigator.onLine) throw new Error('Offline');
      const emailLimpo = user.email.trim();
      
      // 1. Achar todos os IDs de professor vinculados a este e-mail ou usuario_id
      const { data: profs } = await supabase
        .from('professores')
        .select('id')
        .or(`usuario_id.eq.${user.id},email.ilike.${emailLimpo}`);

      if (profs && profs.length > 0) {
        const profIds = profs.map(p => p.id);
        
        // Verificar se há uma escola ativa no sessionStorage
        const activeEscolaId = sessionStorage.getItem('activeEscolaId');
        if (activeEscolaId) {
          fetchData(profIds, activeEscolaId);
        } else {
          // 2. Achar a primeira escola alocada para QUALQUER um desses perfis
          const { data: alocData } = await supabase
            .from('professor_alocacoes')
            .select('escola_id')
            .in('professor_id', profIds)
            .limit(1);

          if (alocData && alocData.length > 0) {
            // Passamos a lista de IDs para o fetchData
            fetchData(profIds, alocData[0].escola_id);
          }
        }
      }
    } catch (err) {
      console.warn('[ScheduleModal] Falha ao obter contexto online do professor, tentando local:', err);
      // Quando offline, podemos simplesmente obter a escola_id e turmas_id do cache local de turmas
      try {
        const activeEscolaId = sessionStorage.getItem('activeEscolaId');
        if (activeEscolaId) {
          fetchData(['offline_prof_id'], activeEscolaId);
        } else {
          const localTurmas = await db.turmas.toArray();
          if (localTurmas.length > 0) {
            // Usa a escola_id da primeira turma disponível no cache local
            const escolaId = localTurmas[0].escola_id;
            if (escolaId) {
              // Simulamos um array de profIds vazio ou fake, já que o fallback do fetchData buscará direto pelas turmas
              fetchData(['offline_prof_id'], escolaId);
            }
          }
        }
      } catch (localErr) {
        console.error('[ScheduleModal] Falha crítica no fallback do contexto do professor:', localErr);
      }
    }
    setLoading(false);
  }, [user?.email, user?.id, fetchData]);

   
  useEffect(() => {
    if (isOpen) {
      if (professorId && escolaId) {
        fetchData(professorId, escolaId);
      } else if (user?.role === 'PROFESSOR') {
        fetchProfessorContext();
      }
    }
  }, [isOpen, professorId, escolaId, user, fetchData, fetchProfessorContext]);
   

  const handleTurmaSelect = (diaSemana: number, tempoOrdem: number, turmaId: string) => {
    setSaveError(null);
    const key = `${diaSemana}-${tempoOrdem}`;
    const selectedTurma = turmas.find(t => t.id === turmaId);
    
    setSchedule(prev => {
      const next = { ...prev };
      if (turmaId === '') {
        delete next[key];
      } else {
        const componenteAtual = prev[key]?.componente_horario || '';
        next[key] = { ...selectedTurma, componente_horario: componenteAtual };
      }
      return next;
    });
  };

  const handleComponenteSelect = (diaSemana: number, tempoOrdem: number, componente: string) => {
    setSaveError(null);
    const key = `${diaSemana}-${tempoOrdem}`;
    setSchedule(prev => {
      if (!prev[key]) return prev;
      return {
        ...prev,
        [key]: { ...prev[key], componente_horario: componente }
      };
    });
  };

  const handleSavePeriodoRec = async () => {
    setSaveError(null);
    if (!recDataInicio || !recDataFim || recDataFim < recDataInicio) {
      const msg = 'Informe datas válidas de início e término para a Recuperação.';
      setSaveError(msg);
      showError(msg);
      return;
    }
    setSalvandoPeriodoRec(true);
    try {
      const targetEscolaId = user?.role === 'ADMIN' ? null : (escolaId || user?.escola_id || null);
      await salvarPeriodoRecuperacao(recDataInicio, recDataFim, targetEscolaId, APP_CONFIG.YEAR);
      showSuccess(`Período de Recuperação (${recDataInicio.split('-').slice(1).reverse().join('/')} a ${recDataFim.split('-').slice(1).reverse().join('/')}) salvo!`);
    } catch (err) {
      console.error('Erro ao salvar período de recuperação:', err);
      const msg = 'Não foi possível salvar as datas da Recuperação.';
      setSaveError(msg);
      showError(msg);
    } finally {
      setSalvandoPeriodoRec(false);
    }
  };

  const handleSave = async () => {
    setSaveError(null);
    if (tipoGrade === 'RECUPERACAO' && !validacaoRecuperacao.valido) {
      const detalhes = validacaoRecuperacao.divergencias
        .map((d) =>
          d.esperado === 0
            ? `${d.turmaNome} (${d.componente}) não possui aulas na grade regular`
            : `${d.turmaNome} (${d.componente}): ${d.atual}/${d.esperado} aula(s)`,
        )
        .join('; ');
      const msg = `A grade de Recuperação deve ter a mesma quantidade de aulas da grade regular: ${detalhes}.`;
      setSaveError(msg);
      showError(msg);
      return;
    }

    // Determinar IDs novamente para segurança no salvamento
    let targetProfId = professorId;
    let targetEscolaId = escolaId;

    if (!targetProfId && user?.email) {
      const { data: p } = await supabase.from('professores').select('id').eq('email', user.email).maybeSingle();
      targetProfId = p?.id;
    }

    if (targetProfId && !targetEscolaId) {
      const { data: a } = await supabase.from('professor_alocacoes').select('escola_id').eq('professor_id', targetProfId).limit(1);
      targetEscolaId = a?.[0]?.escola_id;
    }

    if (!targetProfId || !targetEscolaId) return;

    setSaving(true);
    try {
      const inserts = Object.entries(schedule).map(([key, turma]: [string, ScheduleTurmaItem]) => {
        const [dia, tempo] = key.split('-').map(Number);
        // Garantir que componente nunca fique vazio - usar disciplina selecionada ou fallback para a primeira disciplina do professor
        const componente = turma.componente_horario || professorDisciplinas[0] || '';
        return {
          turma_id: turma.id,
          dia_semana: dia,
          tempo_ordem: tempo,
          componente
        };
      });

      // Salvar de forma atômica via RPC transacional no PostgreSQL
      const { error: rpcError } = await supabase.rpc('replace_professor_horarios', {
        p_professor_id: targetProfId,
        p_escola_id: targetEscolaId,
        p_horarios: inserts,
        p_tipo_grade: tipoGrade,
        p_ano_letivo: anoSelecionado,
      });

      if (rpcError) throw rpcError;

      setIsEditing(false);
      showSuccess('Quadro de horários salvo com sucesso!');
      await fetchData(targetProfId, targetEscolaId);
    } catch (err) {
      console.error('Erro ao salvar horários:', err);
      const message = err && typeof err === 'object' && 'message' in err && typeof err.message === 'string'
        ? err.message
        : '';
      let errorMessage = 'Erro ao salvar horários.';
      if (message.includes('componente inválido') || message.includes('Dia, tempo')) {
        errorMessage = 'Escolha a disciplina de cada aula antes de salvar.';
      } else if (message.includes('duplicate key') || message.includes('conflito')) {
        errorMessage = 'Esse tempo já está ocupado na grade deste professor nesta escola.';
      } else if (message) {
        errorMessage = `Erro ao salvar horários: ${message}`;
      }
      setSaveError(errorMessage);
      showError(errorMessage);
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 backdrop-blur-[3px] p-2 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quadro de horários"
        className="bg-[var(--dd-surface-elevated)] text-[var(--dd-ink)] rounded-2xl shadow-[var(--dd-shadow-lg)] w-full max-w-6xl flex flex-col h-[96dvh] sm:h-auto sm:max-h-[92dvh] overflow-hidden border border-[var(--dd-border)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-[var(--dd-border)] bg-[var(--dd-surface)] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] rounded-xl flex items-center justify-center shrink-0">
              <LogIn className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-[var(--dd-ink)] leading-tight">Quadro de Horários</h2>
              <p className="text-xs text-[var(--dd-ink-muted)] mt-0.5">Gestão de tempos e turmas · Ano letivo {anoSelecionado}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {canEdit &&
              (!isEditing ? (
                <button
                  type="button"
                  onClick={() => setIsEditing(true)}
                  className="dd-btn-primary !min-h-9 !px-3.5 !text-xs"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Editar Grade</span>
                  <span className="sm:hidden">Editar</span>
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSaveError(null);
                      setIsEditing(false);
                    }}
                    className="dd-btn-secondary !min-h-9 !px-3 !text-xs"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={saving}
                    className="dd-btn-primary !min-h-9 !px-3.5 !text-xs bg-emerald-600 hover:bg-emerald-700"
                  >
                    {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    <span className="hidden sm:inline">Salvar Grade</span>
                    <span className="sm:hidden">Salvar</span>
                  </button>
                </div>
              ))}
            <button
              type="button"
              onClick={toggleOrientation}
              className="md:hidden dd-icon-button !w-9 !min-h-9 text-[var(--dd-primary)]"
              title="Girar para modo paisagem"
              aria-label="Girar tela"
            >
              <RotateCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="dd-icon-button !w-9 !min-h-9"
              aria-label="Fechar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Seletor de Grade: Regular vs Recuperação */}
        <div className="px-4 sm:px-5 py-2.5 border-b border-[var(--dd-border)] bg-[var(--dd-surface-subtle)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="inline-flex rounded-xl bg-[var(--dd-surface)] p-1 border border-[var(--dd-border)]">
            <button
              type="button"
              onClick={() => {
                setSaveError(null);
                setIsEditing(false);
                setTipoGrade('REGULAR');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                tipoGrade === 'REGULAR'
                  ? 'bg-[var(--dd-primary)] text-white shadow-xs'
                  : 'text-[var(--dd-ink-secondary)] hover:text-[var(--dd-ink)]'
              }`}
            >
              Grade Regular
            </button>
            <button
              type="button"
              onClick={() => {
                setSaveError(null);
                setIsEditing(false);
                setTipoGrade('RECUPERACAO');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                tipoGrade === 'RECUPERACAO'
                  ? 'bg-[var(--dd-primary)] text-white shadow-xs'
                  : 'text-[var(--dd-ink-secondary)] hover:text-[var(--dd-ink)]'
              }`}
            >
              Grade de Recuperação
              {recDataInicio && recDataFim
                ? ` (${recDataInicio.split('-').slice(1).reverse().join('/')} a ${recDataFim.split('-').slice(1).reverse().join('/')})`
                : ''}
            </button>
          </div>
          {tipoGrade === 'RECUPERACAO' && canEdit && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="inline-flex items-center gap-1.5 text-[var(--dd-ink-muted)] font-medium">
                Início
                <input
                  type="date"
                  aria-label="Início da Recuperação"
                  value={recDataInicio}
                  onChange={(e) => setRecDataInicio(e.target.value)}
                  className="dd-input !min-h-8 !py-1 !px-2 !text-xs !w-auto dd-tabular"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 text-[var(--dd-ink-muted)] font-medium">
                Término
                <input
                  type="date"
                  aria-label="Término da Recuperação"
                  value={recDataFim}
                  onChange={(e) => setRecDataFim(e.target.value)}
                  className="dd-input !min-h-8 !py-1 !px-2 !text-xs !w-auto dd-tabular"
                />
              </label>
              <button
                type="button"
                onClick={() => void handleSavePeriodoRec()}
                disabled={salvandoPeriodoRec}
                className="dd-btn-secondary !min-h-8 !px-2.5 !text-xs"
              >
                {salvandoPeriodoRec ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                Salvar datas
              </button>
            </div>
          )}
          {tipoGrade === 'RECUPERACAO' && validacaoRecuperacao.resumo.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {validacaoRecuperacao.resumo.map((item) => (
                <span
                  key={`${item.turmaId}-${item.componente}`}
                  title={
                    item.atual === 0
                      ? 'Turma sem aulas na grade de Recuperação (opcional caso não haja alunos em recuperação)'
                      : undefined
                  }
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold border ${
                    item.ok
                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      : item.atual === 0
                        ? 'bg-[var(--dd-surface)] text-[var(--dd-ink-muted)] border-[var(--dd-border)]'
                        : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                  }`}
                >
                  {item.turmaNome} · {item.componente}: {item.atual}/{item.esperado}
                </span>
              ))}
            </div>
          )}
        </div>

        {saveError && (
          <div
            role="alert"
            className="mx-4 sm:mx-5 mt-3 flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 shrink-0"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <p className="flex-1 font-medium leading-snug">{saveError}</p>
            <button
              type="button"
              onClick={() => setSaveError(null)}
              className="opacity-70 hover:opacity-100 transition-opacity shrink-0"
              aria-label="Fechar aviso de erro"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Mobile Orientation Hint Banner */}
        <div className="md:hidden bg-[var(--dd-primary-soft)] border-b border-[var(--dd-border)] px-3.5 py-2 flex items-center justify-between text-xs text-[var(--dd-primary)] font-medium shrink-0">
          <div className="flex items-center gap-1.5">
            <RotateCw className="w-3.5 h-3.5 shrink-0" />
            <span>Gire o celular na horizontal ou deslize</span>
          </div>
          <button
            type="button"
            onClick={toggleOrientation}
            className="dd-btn-secondary !min-h-7 !px-2.5 !text-[11px]"
          >
            <Maximize2 className="w-3 h-3" /> Girar
          </button>
        </div>

        {/* Table Content */}
        <div className="flex-1 overflow-auto p-0 relative min-h-[260px] sm:min-h-[460px]">
          {loading ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[var(--dd-surface)]/85 backdrop-blur-[1px] z-50">
              <Loader2 className="w-10 h-10 text-[var(--dd-primary)] animate-spin mb-3" />
              <p className="text-[var(--dd-ink-muted)] font-semibold text-xs">Carregando grade...</p>
            </div>
          ) : (
            <table className="min-w-[720px] sm:min-w-full w-full border-separate border-spacing-0 table-fixed">
              <thead className="bg-[var(--dd-surface-subtle)] sticky top-0 z-10">
                <tr>
                  <th className="w-14 sm:w-16 border-b border-r border-[var(--dd-border)] p-2.5 sm:p-3.5 text-center font-semibold text-[var(--dd-ink-muted)] text-xs">
                    Tempo
                  </th>
                  {colunasVisiveis.map((col) => (
                    <th
                      key={col.diaSemana}
                      className="border-b border-r border-[var(--dd-border)] p-2.5 sm:p-3.5 text-left font-semibold text-[var(--dd-ink-secondary)] text-xs last:border-r-0"
                    >
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="bg-[var(--dd-surface)]">
                {SLOTS.map((slot) => (
                  <tr key={slot} className="h-20 sm:h-24">
                    <td className="border-r border-b border-[var(--dd-border)] bg-[var(--dd-surface-subtle)] p-2 sm:p-3 text-center">
                      <span className="text-lg sm:text-xl font-bold text-[var(--dd-ink-muted)] dd-tabular leading-none">
                        {slot.toString().padStart(2, '0')}
                      </span>
                    </td>
                    {colunasVisiveis.map((col) => {
                      const key = `${col.diaSemana}-${slot}`;
                      const cellData = schedule[key];

                      return (
                        <td
                          key={col.diaSemana}
                          className={`border-r border-b border-[var(--dd-border)] p-2 align-top last:border-r-0 transition-colors ${
                            isEditing ? 'hover:bg-[var(--dd-primary-soft)]' : ''
                          }`}
                        >
                          {isEditing ? (
                            <div className="flex flex-col gap-1.5 h-full">
                              <select
                                value={cellData?.id || ''}
                                onChange={(e) => handleTurmaSelect(col.diaSemana, slot, e.target.value)}
                                className="dd-select !min-h-8 !py-1 !px-2 !text-xs"
                              >
                                <option value="">+ Turma</option>
                                {turmas.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.nome} ({t.turno})
                                  </option>
                                ))}
                              </select>

                              {cellData?.id && (
                                <select
                                  value={cellData?.componente_horario || ''}
                                  onChange={(e) => handleComponenteSelect(col.diaSemana, slot, e.target.value)}
                                  className="dd-select !min-h-8 !py-1 !px-2 !text-[11px] bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] border-[var(--dd-primary-border)] font-semibold"
                                >
                                  <option value="">+ Disciplina</option>
                                  {professorDisciplinas.map((d) => (
                                    <option key={d} value={d}>
                                      {d}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                          ) : (
                            <div className="h-full w-full p-1 sm:p-1.5 flex flex-col justify-between">
                              {cellData ? (
                                <>
                                  <div className="space-y-0.5">
                                    <div className="flex items-center gap-1 text-[10px] font-semibold text-[var(--dd-primary)]">
                                      <Building2 className="w-3 h-3 shrink-0" />
                                      {cellData.turno || 'Geral'}
                                    </div>
                                    <div className="text-xs font-bold text-[var(--dd-ink)] leading-tight">
                                      {cellData.nome}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 mt-1.5 bg-[var(--dd-primary-soft)] border border-[var(--dd-primary-border)] rounded-md px-1.5 py-1">
                                    <BookOpen className="w-3 h-3 text-[var(--dd-primary)] shrink-0" />
                                    <span className="text-[10px] font-semibold text-[var(--dd-primary)] leading-none truncate">
                                      {cellData.componente_horario || 'N/D'}
                                    </span>
                                  </div>
                                </>
                              ) : (
                                <div className="h-full flex items-center justify-center">
                                  <span className="text-[var(--dd-border-strong)] font-bold text-lg">—</span>
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="p-3.5 sm:px-6 border-t border-[var(--dd-border)] bg-[var(--dd-surface-subtle)] flex flex-col sm:flex-row items-center justify-between gap-2.5 shrink-0 text-xs text-[var(--dd-ink-muted)]">
          <div className="flex flex-wrap items-center justify-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--dd-primary)]" />
              Escola
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--dd-status-done)]" />
              Turma
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--dd-status-info)]" />
              Disciplina
            </span>
          </div>
          <p className="text-center sm:text-right">Horários atualizados em tempo real com o banco de dados</p>
        </div>
      </div>
    </div>,
    document.body
  );
});

export default ScheduleModal;
