import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Search, Check, Trash2, Users, AlertTriangle, RefreshCw, ArrowLeft } from 'lucide-react';
import Captcha from '../common/Captcha';
import { useTurma, Aluno } from '../../contexts/TurmaContext';
import { useCaptcha } from '../../hooks/useCaptcha';
import { useUnsavedChangesWarning } from '../../hooks/useUnsavedChangesWarning';
import { useToast } from '../common/Toast';
import { formatarDataParaExibicao } from '../../utils/dateUtils';
import { proximoPassoAposFrequencia } from '../../utils/frequenciaFluxo';
import { AlertBanner, Modal, StatusBadge } from '../ui/UIPrimitives';

interface FrequenciaTabProps {
  selectedDate: string;
  tempoAula: string;
  setTempoAula: (v: string) => void;
  disponiveisTempos: string[];
  disabled?: boolean;
  alunosFiltrados?: Aluno[];
  isRecuperacao?: boolean;
  onDiaSemPendencia?: () => void;
}

export default function FrequenciaTab({
  selectedDate,
  tempoAula,
  setTempoAula,
  disponiveisTempos,
  disabled,
  alunosFiltrados,
  isRecuperacao,
  onDiaSemPendencia,
}: FrequenciaTabProps) {
  const { 
    turmaAtiva, 
    alunos, 
    salvarFrequencia, 
    buscarFrequencia, 
    removerFrequencia, 
    lancamentos 
  } = useTurma();
  const { showError: showToastError } = useToast();
  const alunosBase = alunosFiltrados ?? alunos;
  
  const [studentData, setStudentData] = useState<Aluno[]>([]);
  const [aplicarTodosTempos, setAplicarTodosTempos] = useState(true);
  const [isLaunching, setIsLaunching] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showDeleteFreqModal, setShowDeleteFreqModal] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  useUnsavedChangesWarning(isLaunching);

  const isLancado = lancamentos.some(l => 
    l.data === selectedDate && 
    l.tempo === tempoAula && 
    l.tipo === 'frequencia'
  );

  const {
    generatedCaptcha,
    captchaInput,
    setCaptchaInput,
    captchaError,
    generateNewCaptcha,
    validateCaptcha
  } = useCaptcha();

  // Carregar frequência quando a data ou o tempo mudar
  useEffect(() => {
    if (turmaAtiva && selectedDate && tempoAula) {
      buscarFrequencia(selectedDate, tempoAula);
    }
  }, [selectedDate, tempoAula, turmaAtiva, buscarFrequencia]);

  // Sincronizar estado local com os alunos
  useEffect(() => {
    setStudentData(alunosBase.map(a => ({ ...a })));
  }, [alunosBase]);

  const dataLegivel = formatarDataParaExibicao(selectedDate);

  // Estatísticas pedagógicas em tempo real
  const stats = useMemo(() => {
    const total = studentData.length;
    const presentes = studentData.filter(s => s.freq === 'P').length;
    const faltas = studentData.filter(s => s.freq === 'F').length;
    const justificadas = studentData.filter(s => s.freq === 'FJ').length;
    const pendentes = studentData.filter(s => !s.freq).length;
    return { total, presentes, faltas, justificadas, pendentes };
  }, [studentData]);

  const setDirectFreq = (id: string, freq: 'P' | 'F' | '') => {
    setStudentData(prev => prev.map(s => {
      if (s.id === id) {
        if (s.atestado) return s;
        return { 
          ...s, 
          freq, 
          part: freq && !s.part ? 'Presencial' : s.part 
        };
      }
      return s;
    }));
  };

  const togglePart = (id: string, part: string) => {
    setStudentData(prev => prev.map(s => s.id === id ? { ...s, part } : s));
  };

  const markAllPresent = () => {
    setStudentData(prev => prev.map(student => (
      student.atestado ? student : {
        ...student,
        freq: 'P',
        part: student.part || 'Presencial',
      }
    )));
  };

  const visibleStudents = studentData.filter(student =>
    student.nome.toLocaleLowerCase().includes(searchTerm.toLocaleLowerCase()) ||
    student.matricula?.includes(searchTerm)
  );

  const handleConfirm = async () => {
    if (isSaving) return;
    if (validateCaptcha()) {
      if (turmaAtiva) {
        setIsSaving(true);
        try {
          const temposAlvo = aplicarTodosTempos && disponiveisTempos.length > 1
            ? disponiveisTempos
            : [tempoAula];
          let todosOk = true;
          for (const tempoAlvo of temposAlvo) {
            const ok = await salvarFrequencia(selectedDate, tempoAlvo, studentData);
            if (!ok) {
              todosOk = false;
              break;
            }
          }
          if (todosOk) {
            setIsLaunching(false);
            setCaptchaInput('');
            generateNewCaptcha();
            window.scrollTo({ top: 0, behavior: 'smooth' });

            if (temposAlvo.length >= disponiveisTempos.length) {
              onDiaSemPendencia?.();
            } else {
              const passo = proximoPassoAposFrequencia(disponiveisTempos, tempoAula, lancamentos, selectedDate);
              if (passo.tipo === 'proximo-tempo') setTempoAula(passo.tempo);
              else onDiaSemPendencia?.();
            }
          }
        } finally {
          setIsSaving(false);
        }
      }
    } else {
      showToastError('Código de confirmação incorreto. Tente novamente.');
    }
  };

  const handleExcluirFrequencia = async () => {
    const ok = await removerFrequencia(selectedDate, tempoAula);
    if (ok) {
      generateNewCaptcha();
      setShowDeleteFreqModal(false);
      setIsLaunching(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Controls Bar */}
      <div className="bg-[var(--dd-surface-subtle)] border border-[var(--dd-border)] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label htmlFor="tempo-aula-select" className="block text-xs font-semibold text-[var(--dd-ink-muted)] mb-1">
              Tempo da aula
            </label>
            <select
              id="tempo-aula-select"
              className="dd-select min-w-[150px]"
              value={tempoAula}
              onChange={(e) => setTempoAula(e.target.value)}
            >
              {disponiveisTempos.map((t: string) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>

          <div className="pt-4 sm:pt-5">
            {isLancado ? (
              <StatusBadge tone="success">
                <Check className="w-3.5 h-3.5" /> Frequência lançada neste tempo
              </StatusBadge>
            ) : (
              <StatusBadge tone="neutral">Lançamento pendente</StatusBadge>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isLaunching ? (
            <>
              <button
                type="button"
                onClick={() => setIsLaunching(true)}
                disabled={disabled}
                className="dd-btn-primary"
              >
                {isLancado ? 'Editar Frequência' : 'Efetuar Lançamento'}
              </button>
              <Link
                to={`/diario?date=${selectedDate}${turmaAtiva?.id ? `&turmaId=${turmaAtiva.id}` : ''}`}
                className="dd-btn-secondary"
              >
                <ArrowLeft className="w-4 h-4" />
                Voltar ao Diário
              </Link>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setIsLaunching(false)}
              className="dd-btn-secondary"
            >
              Recolher
            </button>
          )}
        </div>
      </div>

      {isRecuperacao && (
        <AlertBanner tone="info" role="status">
          {studentData.length > 0
            ? `Período de Recuperação: exibindo apenas ${studentData.length} ${studentData.length === 1 ? 'aluno com total abaixo de 50,00 pontos' : 'alunos com total abaixo de 50,00 pontos'} nos 4 bimestres.`
            : 'Período de Recuperação: nenhum aluno desta turma ficou com total abaixo de 50,00 pontos nos 4 bimestres.'}
        </AlertBanner>
      )}

      {!isLaunching && isLancado && (
        <div className="border border-[var(--dd-border)] rounded-xl overflow-hidden bg-[var(--dd-surface)]">
          <p className="px-4 py-2.5 text-xs font-semibold text-[var(--dd-ink-muted)] bg-[var(--dd-surface-subtle)] border-b border-[var(--dd-border)]">
            Frequência gravada em {dataLegivel}, {tempoAula}
          </p>
          <ul className="divide-y divide-[var(--dd-border)]">
            {studentData.map((aluno) => (
              <li key={aluno.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-sm">
                <span className="font-medium text-[var(--dd-ink)]">{aluno.nome}</span>
                <span className="text-xs font-semibold text-[var(--dd-ink-secondary)]">
                  {aluno.freq === 'P' ? 'Presente' : aluno.freq === 'F' ? 'Falta' : aluno.freq === 'FJ' ? 'Falta justificada' : 'Sem registro'}
                  {aluno.part ? ` · ${aluno.part}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!isLaunching && !isLancado && (
        <AlertBanner tone="info" role="status">
          Nenhuma frequência gravada para {dataLegivel}, {tempoAula}. Ao abrir o lançamento, todos começam marcados como presentes. Isso ainda não é um registro.
        </AlertBanner>
      )}

      {isLaunching && (
        <div className="space-y-4 animate-in fade-in slide-in-from-top-3 duration-300">
          {/* Quick Metrics Bar & Actions */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-4 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            {/* Real-time counters */}
            <div className="flex flex-wrap items-center gap-2 sm:gap-4 text-xs font-semibold">
              <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                <Users className="w-4 h-4 text-slate-400" />
                <span>Total: <strong className="text-slate-900 dark:text-white font-bold">{stats.total}</strong></span>
              </div>
              <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />
              <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                <span>{isLancado ? 'Presentes gravados' : 'Marcados presentes'}: <strong className="font-bold">{stats.presentes}</strong></span>
              </div>
              <div className="flex items-center gap-1.5 text-rose-700 dark:text-rose-400">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                <span>Faltas: <strong className="font-bold">{stats.faltas}</strong></span>
              </div>
              <div className="flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                <span>Justificadas: <strong className="font-bold">{stats.justificadas}</strong></span>
              </div>
              {stats.pendentes > 0 && (
                <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-300 dark:bg-slate-600" />
                  <span>Pendentes: <strong className="font-bold">{stats.pendentes}</strong></span>
                </div>
              )}
            </div>

            {/* Quick Action Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              {!disabled && (
                <button 
                  onClick={markAllPresent} 
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition shadow-sm cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  Marcar todos presentes
                </button>
              )}
              {isLancado && (
                <button
                  onClick={() => !disabled && setShowDeleteFreqModal(true)}
                  disabled={disabled}
                  className="inline-flex items-center gap-1.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/80 px-3.5 py-2 rounded-xl text-xs font-bold transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                  Excluir frequência
                </button>
              )}
            </div>
          </div>

          {/* Search bar & Legend */}
          <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                placeholder="Pesquisar por nome ou matrícula..."
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                className="w-full bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl pl-9 pr-4 py-2 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--dd-primary)]/10 focus:border-[var(--dd-primary)] shadow-sm"
              />
            </div>

            {/* Legend Bar */}
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 px-3 py-1.5 rounded-xl">
              <span className="font-bold text-slate-700 dark:text-slate-300">Legenda:</span>
              <span className="inline-flex items-center gap-1">
                <span className="w-4 h-4 rounded-full bg-emerald-500 text-white font-bold text-[9px] flex items-center justify-center">P</span>
                Presença
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-4 h-4 rounded-full bg-rose-500 text-white font-bold text-[9px] flex items-center justify-center">F</span>
                Falta
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-4 h-4 rounded-full bg-amber-500 text-white font-bold text-[9px] flex items-center justify-center">FJ</span>
                Falta justificada pelo atestado da secretaria
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-4 h-4 rounded-full bg-slate-300 dark:bg-slate-600" />
                Sem lançamento
              </span>
            </div>
          </div>

          {visibleStudents.length === 0 && (
            <p className="portal-filter-empty" role="status">
              Nenhum estudante encontrado.
              {searchTerm ? (
                <>
                  {' '}
                  <button type="button" onClick={() => setSearchTerm('')}>Limpar busca</button>
                </>
              ) : null}
            </p>
          )}

          <div className="portal-attendance-list" role="list" aria-label={`Frequência ${tempoAula}`}>
            {visibleStudents.map((aluno, index) => {
              const statusLabel = aluno.freq === 'P' ? 'Presente' : aluno.freq === 'F' ? 'Falta' : aluno.freq === 'FJ' ? 'Justificada' : 'Sem marcação';
              return (
                <div key={aluno.id} role="listitem" className="portal-attendance-row">
                  <div className="portal-attendance-identity">
                    <span className="portal-attendance-index" aria-hidden="true">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <div className="portal-attendance-name-block">
                      <p className="portal-attendance-name">{aluno.nome}</p>
                      <p className="portal-attendance-meta">
                        {aluno.matricula ? `Mat. ${aluno.matricula}` : 'Sem matrícula'}
                        <span aria-hidden="true"> · </span>
                        <span className={
                          aluno.freq === 'P' ? 'text-emerald-700 dark:text-emerald-400'
                            : aluno.freq === 'F' ? 'text-rose-700 dark:text-rose-400'
                            : aluno.freq === 'FJ' ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-400 dark:text-slate-500'
                        }>
                          {statusLabel}
                        </span>
                        {aluno.atestado ? <span className="portal-attendance-atestado"> · Atestado</span> : null}
                      </p>
                    </div>
                  </div>

                  <div className="portal-attendance-controls">
                    {aluno.atestado ? (
                      <span
                        className="portal-attendance-fj"
                        title="Falta justificada pelo atestado da secretaria"
                        aria-label={`Falta justificada de ${aluno.nome}`}
                      >
                        FJ
                      </span>
                    ) : (
                      <div className="portal-attendance-freq" role="group" aria-label={`Frequência de ${aluno.nome}`}>
                        <button
                          type="button"
                          disabled={disabled}
                          title="Presença"
                          onClick={() => !disabled && setDirectFreq(aluno.id, aluno.freq === 'P' ? '' : 'P')}
                          aria-label={`Presença de ${aluno.nome}`}
                          aria-pressed={aluno.freq === 'P'}
                          className={aluno.freq === 'P' ? 'is-active-p' : undefined}
                        >
                          P
                        </button>
                        <button
                          type="button"
                          disabled={disabled}
                          title="Falta"
                          onClick={() => !disabled && setDirectFreq(aluno.id, aluno.freq === 'F' ? '' : 'F')}
                          aria-label={`Falta de ${aluno.nome}`}
                          aria-pressed={aluno.freq === 'F'}
                          className={aluno.freq === 'F' ? 'is-active-f' : undefined}
                        >
                          F
                        </button>
                      </div>
                    )}

                    <div
                      className={`portal-attendance-part${!aluno.freq ? ' is-disabled' : ''}`}
                      role="group"
                      aria-label={`Participação de ${aluno.nome}`}
                    >
                      <button
                        type="button"
                        disabled={disabled || !aluno.freq}
                        title="Presencial"
                        onClick={() => togglePart(aluno.id, 'Presencial')}
                        aria-pressed={aluno.part === 'Presencial'}
                        className={aluno.part === 'Presencial' ? 'is-active' : undefined}
                      >
                        Pres
                      </button>
                      <button
                        type="button"
                        disabled={disabled || !aluno.freq}
                        title="Remoto"
                        onClick={() => togglePart(aluno.id, 'Remoto')}
                        aria-pressed={aluno.part === 'Remoto'}
                        className={aluno.part === 'Remoto' ? 'is-active' : undefined}
                      >
                        Rem
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Registration Count Info */}
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-1">
            <span>Mostrando {visibleStudents.length} de {studentData.length} alunos</span>
            <span>
              {isRecuperacao
                ? `Total em recuperação: ${studentData.length} ${studentData.length === 1 ? 'aluno' : 'alunos'}`
                : `Total da turma: ${studentData.length} matriculados`}
            </span>
          </div>

          {/* Captcha & Save Action Bar */}
          <div className="portal-attendance-save bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
            {!disabled && (
              <div className="space-y-3 max-w-lg">
                {disponiveisTempos.length > 1 && (
                  <label className="flex items-start gap-2.5 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-subtle)] p-3 text-xs font-medium text-[var(--dd-ink)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={aplicarTodosTempos}
                      onChange={(e) => setAplicarTodosTempos(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      Aplicar esta frequência em todos os <strong>{disponiveisTempos.length} tempos</strong> do dia ({disponiveisTempos.join(', ')})
                    </span>
                  </label>
                )}
                <div className="max-w-md">
                  <Captcha
                    generatedCaptcha={generatedCaptcha}
                    captchaInput={captchaInput}
                    setCaptchaInput={setCaptchaInput}
                    captchaError={captchaError}
                    generateNewCaptcha={generateNewCaptcha}
                    className="mb-2"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              {!disabled ? (
                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={isSaving}
                  className="inline-flex items-center gap-2 bg-[var(--dd-primary)] hover:bg-[var(--dd-primary-hover)] text-white px-6 py-2.5 rounded-xl text-sm font-bold shadow-md shadow-[var(--dd-primary)]/15 transition active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isSaving ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      Gravando...
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      {aplicarTodosTempos && disponiveisTempos.length > 1
                        ? `Gravar ${turmaAtiva?.fase || 'turma'} · ${dataLegivel} · Todos os ${disponiveisTempos.length} tempos`
                        : `Gravar ${turmaAtiva?.fase || 'turma'} · ${dataLegivel} · ${tempoAula}`}
                    </>
                  )}
                </button>
              ) : (
                <div className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-4 py-2.5 rounded-xl border border-amber-200 dark:border-amber-800 font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" />
                  Período letivo fechado — edições não são permitidas.
                </div>
              )}

              <button
                type="button"
                onClick={() => setIsLaunching(false)}
                className="dd-btn-secondary !px-5"
              >
                Voltar
              </button>
            </div>
          </div>
        </div>
      )}

      <Modal
        isOpen={showDeleteFreqModal}
        onClose={() => setShowDeleteFreqModal(false)}
        title="Excluir frequência lançada"
        icon={<Trash2 size={18} className="text-[var(--dd-status-pending)]" />}
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setShowDeleteFreqModal(false)} className="dd-btn-secondary">
              Cancelar
            </button>
            <button type="button" onClick={handleExcluirFrequencia} className="dd-btn-danger">
              <Trash2 className="w-4 h-4" /> Sim, excluir
            </button>
          </>
        }
      >
        <div className="space-y-2 text-sm text-[var(--dd-ink-secondary)]">
          <p>
            Tem certeza que deseja excluir a frequência da aula de <strong className="text-[var(--dd-ink)]">{selectedDate}</strong>, no tempo <strong className="text-[var(--dd-ink)]">{tempoAula}</strong>?
          </p>
          <p className="text-xs text-[var(--dd-status-pending)] font-medium">
            Esta ação removerá todos os registros de presença deste tempo.
          </p>
        </div>
      </Modal>
    </div>
  );
}
