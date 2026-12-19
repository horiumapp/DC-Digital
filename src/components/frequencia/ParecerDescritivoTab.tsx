import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, CloudOff, AlertCircle, Save, Sparkles, UserCheck } from 'lucide-react';
import { useTurma } from '../../contexts/TurmaContext';
import { useAuth } from '../../contexts/AuthContext';
import { APP_CONFIG } from '../../config/appConfig';
import { getBimestrePorData } from '../../utils/dateUtils';
import {
  CAMPOS_EXPERIENCIA_BNCC,
  listarPareceresTurma,
  salvarParecerDescritivo,
} from '../../services/parecerService';
import type { LocalParecer, SyncStatus } from '../../lib/db';
import { useToast } from '../common/Toast';
import { EmptyPanel, StatusBadge } from '../ui/UIPrimitives';

interface ParecerDescritivoTabProps {
  selectedDate?: string;
  disabled?: boolean;
}

export default function ParecerDescritivoTab({ selectedDate = '', disabled }: ParecerDescritivoTabProps) {
  const { turmaAtiva, alunos } = useTurma();
  const { user } = useAuth();
  const { showSuccess, showError, showWarning } = useToast();

  const periodoInicial = useMemo(
    () => (selectedDate ? getBimestrePorData(selectedDate) : '') || '1º Bimestre',
    [selectedDate],
  );
  const [periodo, setPeriodo] = useState(periodoInicial);
  const [alunoId, setAlunoId] = useState<string>('');
  const [pareceres, setPareceres] = useState<LocalParecer[]>([]);
  const [texto, setTexto] = useState('');
  const [camposSelecionados, setCamposSelecionados] = useState<string[]>([]);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | 'idle'>('idle');
  const [saving, setSaving] = useState(false);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(false);

  const turmaId = turmaAtiva ? String(turmaAtiva.id).split('||')[0] : '';
  const disciplina = turmaAtiva?.componente || 'GERAL';
  const autorId = user?.id ?? null;

  const periodosOpcoes = useMemo(
    () => APP_CONFIG.PERIODOS.filter((p) => p.id.includes('BIMESTRE') || p.id === 'ÚNICO').map((p) => p.nome),
    [],
  );

  useEffect(() => {
    if (!alunoId && alunos.length > 0) {
      setAlunoId(alunos[0].id);
    }
  }, [alunos, alunoId]);

  const carregarPareceres = useCallback(async () => {
    if (!turmaId) return;
    try {
      const lista = await listarPareceresTurma(turmaId, periodo, disciplina);
      setPareceres(lista);
    } catch {
      // Silencioso; manter dados em tela
    }
  }, [turmaId, periodo, disciplina]);

  useEffect(() => {
    void carregarPareceres();
  }, [carregarPareceres]);

  useEffect(() => {
    dirtyRef.current = false;
    const existente = pareceres.find((p) => p.aluno_id === alunoId && p.periodo === periodo);
    if (existente) {
      setTexto(existente.texto_parecer || '');
      setCamposSelecionados(existente.campos_experiencia || []);
      setSyncStatus(existente.syncStatus);
    } else {
      setTexto('');
      setCamposSelecionados([]);
      setSyncStatus('idle');
    }
  }, [alunoId, periodo, pareceres]);

  const executarSalvamento = useCallback(
    async (silencioso = false) => {
      if (!turmaId || !alunoId || disabled) return;
      if (!texto.trim()) {
        if (!silencioso) showWarning('Escreva o parecer descritivo antes de salvar.');
        return;
      }

      setSaving(true);
      try {
        const salvo = await salvarParecerDescritivo({
          turma_id: turmaId,
          aluno_id: alunoId,
          periodo,
          disciplina,
          texto_parecer: texto.trim(),
          campos_experiencia: camposSelecionados,
          autor_id: autorId,
        });
        dirtyRef.current = false;
        setSyncStatus(salvo.syncStatus);
        setPareceres((prev) => {
          const outros = prev.filter((p) => !(p.aluno_id === alunoId && p.periodo === periodo));
          return [...outros, salvo];
        });
        if (!silencioso) {
          showSuccess(
            navigator.onLine
              ? 'Parecer descritivo salvo e enviado para sincronização.'
              : 'Parecer salvo localmente no dispositivo (offline).',
          );
        }
      } catch (err) {
        console.error('Erro ao salvar parecer:', err);
        setSyncStatus('error');
        if (!silencioso) showError('Não foi possível salvar o parecer descritivo.');
      } finally {
        setSaving(false);
      }
    },
    [turmaId, alunoId, disabled, texto, periodo, disciplina, camposSelecionados, autorId, showSuccess, showError, showWarning],
  );

  // Autosave local (debounce 1.2s) quando houver alterações válidas
  useEffect(() => {
    if (!dirtyRef.current || !texto.trim() || disabled) return;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(() => {
      void executarSalvamento(true);
    }, 1200);
    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [texto, camposSelecionados, disabled, executarSalvamento]);

  const toggleCampo = (campo: string) => {
    if (disabled) return;
    dirtyRef.current = true;
    setCamposSelecionados((prev) =>
      prev.includes(campo) ? prev.filter((c) => c !== campo) : [...prev, campo],
    );
  };

  if (alunos.length === 0) {
    return (
      <EmptyPanel
        icon={<UserCheck className="h-5 w-5" />}
        title="Nenhum estudante encontrado"
        description="Não há alunos matriculados nesta turma para registrar parecer descritivo."
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-subtle)] p-4">
        <div className="grid w-full gap-3 sm:grid-cols-2 lg:w-auto lg:flex-1">
          <div>
            <label htmlFor="parecer-aluno" className="mb-1 block text-xs font-semibold text-[var(--dd-ink-muted)]">
              Estudante
            </label>
            <select
              id="parecer-aluno"
              value={alunoId}
              onChange={(e) => setAlunoId(e.target.value)}
              className="dd-select h-10 text-sm font-medium"
            >
              {alunos.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nome}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="parecer-periodo" className="mb-1 block text-xs font-semibold text-[var(--dd-ink-muted)]">
              Período de acompanhamento
            </label>
            <select
              id="parecer-periodo"
              value={periodo}
              onChange={(e) => setPeriodo(e.target.value)}
              className="dd-select h-10 text-sm font-medium"
            >
              {periodosOpcoes.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2 pt-2 lg:pt-5">
          {syncStatus === 'synced' && (
            <StatusBadge tone="success">
              <CheckCircle2 className="h-3.5 w-3.5" /> Sincronizado
            </StatusBadge>
          )}
          {syncStatus === 'pending' && (
            <StatusBadge tone="warning">
              <CloudOff className="h-3.5 w-3.5" /> Salvo offline
            </StatusBadge>
          )}
          {syncStatus === 'error' && (
            <StatusBadge tone="danger">
              <AlertCircle className="h-3.5 w-3.5" /> Erro ao sincronizar
            </StatusBadge>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--dd-ink-secondary)]">
          <Sparkles className="h-3.5 w-3.5 text-[var(--dd-primary)]" />
          Campos de Experiência da BNCC
        </div>
        <div className="flex flex-wrap gap-2">
          {CAMPOS_EXPERIENCIA_BNCC.map((campo) => {
            const ativo = camposSelecionados.includes(campo);
            return (
              <button
                key={campo}
                type="button"
                disabled={disabled}
                aria-pressed={ativo}
                onClick={() => toggleCampo(campo)}
                className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                  ativo
                    ? 'border-[var(--dd-primary)] bg-[var(--dd-primary-soft)] text-[var(--dd-primary)]'
                    : 'border-[var(--dd-border)] bg-[var(--dd-surface)] text-[var(--dd-ink-secondary)] hover:bg-[var(--dd-surface-alt)]'
                }`}
              >
                {campo}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label htmlFor="parecer-texto" className="text-xs font-semibold text-[var(--dd-ink-secondary)]">
            Parecer descritivo do desenvolvimento e aprendizagem
          </label>
          <span className="text-[11px] text-[var(--dd-ink-muted)] dd-tabular">
            {texto.length} caracteres
          </span>
        </div>
        <textarea
          id="parecer-texto"
          rows={6}
          disabled={disabled}
          value={texto}
          onChange={(e) => {
            dirtyRef.current = true;
            setTexto(e.target.value);
          }}
          placeholder="Descreva os avanços, interações, autonomia e observações do estudante neste período..."
          className="dd-input min-h-[140px] w-full py-2.5 text-sm leading-relaxed"
        />
      </div>

      <div className="flex items-center justify-between gap-3 pt-1">
        <p className="text-xs text-[var(--dd-ink-muted)]">
          Salvamento automático local ativo. Sem retenção ou nota numérica (LDB Art. 31).
        </p>
        <button
          type="button"
          disabled={disabled || saving || !texto.trim()}
          onClick={() => void executarSalvamento(false)}
          className="dd-btn-primary h-10 gap-2 px-4 text-sm"
        >
          <Save className="h-4 w-4" />
          {saving ? 'Salvando...' : 'Salvar parecer'}
        </button>
      </div>
    </div>
  );
}
