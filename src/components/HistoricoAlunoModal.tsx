import React, { useEffect, useState } from 'react';
import { Archive, BookOpen, Loader2, Plus, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useToast } from './common/Toast';
import { translateSupabaseError } from '../utils/supabaseErrors';
import { Modal, StatusBadge } from './ui/UIPrimitives';

export interface HistoricoAlunoModalAluno {
  id: string;
  nome: string;
  escola_id?: string;
}

interface DisciplinaForm {
  disciplina: string;
  carga_horaria: string;
  faltas: string;
  nota: string;
  situacao: string;
}

interface AnoListado {
  ano_letivo: string;
  escola_nome: string;
  ensino: string;
  fase: string;
  turma_nome: string;
  origem: string;
  disciplinas: Array<{
    disciplina: string;
    carga_horaria: number;
    faltas: number;
    nota: number | null;
    situacao: string;
  }>;
}

const DISCIPLINA_VAZIA: DisciplinaForm = {
  disciplina: '',
  carga_horaria: '',
  faltas: '',
  nota: '',
  situacao: 'Aprovado',
};

interface HistoricoAlunoModalProps {
  aluno: HistoricoAlunoModalAluno | null;
  onClose: () => void;
}

export default function HistoricoAlunoModal({ aluno, onClose }: HistoricoAlunoModalProps) {
  const { showError, showSuccess } = useToast();
  const [anos, setAnos] = useState<AnoListado[]>([]);
  const [loading, setLoading] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [arquivando, setArquivando] = useState(false);

  const [anoLetivo, setAnoLetivo] = useState('');
  const [escolaNome, setEscolaNome] = useState('');
  const [ensino, setEnsino] = useState('');
  const [fase, setFase] = useState('');
  const [turmaNome, setTurmaNome] = useState('');
  const [situacao, setSituacao] = useState('Aprovado');
  const [disciplinas, setDisciplinas] = useState<DisciplinaForm[]>([{ ...DISCIPLINA_VAZIA }]);

  const carregar = async (alunoId: string) => {
    setLoading(true);
    const { data, error } = await supabase.rpc('get_historico_de_aluno', { p_aluno_id: alunoId });
    setLoading(false);
    if (error) {
      showError(translateSupabaseError(error) || 'Não foi possível carregar o histórico.');
      setAnos([]);
      return;
    }
    const lista = (Array.isArray(data) ? data : []).map((item: AnoListado) => ({
      ano_letivo: String(item.ano_letivo || '—'),
      escola_nome: String(item.escola_nome || '—'),
      ensino: String(item.ensino || '—'),
      fase: String(item.fase || '—'),
      turma_nome: String(item.turma_nome || '—'),
      origem: String(item.origem || 'SISTEMA'),
      disciplinas: Array.isArray(item.disciplinas) ? item.disciplinas : [],
    }));
    setAnos(lista);
  };

  useEffect(() => {
    if (!aluno?.id) return;
    setAnoLetivo('');
    setEscolaNome('');
    setEnsino('');
    setFase('');
    setTurmaNome('');
    setSituacao('Aprovado');
    setDisciplinas([{ ...DISCIPLINA_VAZIA }]);
    void carregar(aluno.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aluno?.id]);

  if (!aluno) return null;

  const atualizarDisciplina = (index: number, campo: keyof DisciplinaForm, valor: string) => {
    setDisciplinas((atual) => atual.map((item, i) => (i === index ? { ...item, [campo]: valor } : item)));
  };

  const adicionarDisciplina = () => {
    setDisciplinas((atual) => [...atual, { ...DISCIPLINA_VAZIA }]);
  };

  const removerDisciplina = (index: number) => {
    setDisciplinas((atual) => (atual.length <= 1 ? atual : atual.filter((_, i) => i !== index)));
  };

  const preencherDoAno = (item: AnoListado) => {
    setAnoLetivo(item.ano_letivo === '—' ? '' : item.ano_letivo);
    setEscolaNome(item.escola_nome === '—' ? '' : item.escola_nome);
    setEnsino(item.ensino === '—' ? '' : item.ensino);
    setFase(item.fase === '—' ? '' : item.fase);
    setTurmaNome(item.turma_nome === '—' ? '' : item.turma_nome);
    setSituacao('Aprovado');
    setDisciplinas(
      item.disciplinas.length > 0
        ? item.disciplinas.map((d) => ({
            disciplina: d.disciplina || '',
            carga_horaria: String(d.carga_horaria ?? ''),
            faltas: String(d.faltas ?? ''),
            nota: d.nota === null || d.nota === undefined ? '' : String(d.nota),
            situacao: d.situacao || 'Aprovado',
          }))
        : [{ ...DISCIPLINA_VAZIA }],
    );
  };

  const salvar = async () => {
    if (!anoLetivo.trim() || !escolaNome.trim()) {
      showError('Informe o ano letivo e o estabelecimento de ensino.');
      return;
    }
    const payload = disciplinas
      .filter((d) => d.disciplina.trim())
      .map((d) => ({
        disciplina: d.disciplina.trim(),
        carga_horaria: Number(d.carga_horaria || 0),
        faltas: Number(d.faltas || 0),
        nota: d.nota.trim() === '' ? null : Number(d.nota),
        situacao: d.situacao.trim() || null,
      }));

    setSalvando(true);
    const { error } = await supabase.rpc('salvar_historico_ano_manual', {
      p_aluno_id: aluno.id,
      p_ano_letivo: anoLetivo.trim(),
      p_escola_nome: escolaNome.trim(),
      p_ensino: ensino.trim() || null,
      p_fase: fase.trim() || null,
      p_turma_nome: turmaNome.trim() || null,
      p_situacao: situacao.trim() || null,
      p_disciplinas: payload,
    });
    setSalvando(false);
    if (error) {
      showError(translateSupabaseError(error) || 'Não foi possível salvar o histórico.');
      return;
    }
    showSuccess('Ano do histórico salvo.');
    await carregar(aluno.id);
  };

  const arquivarSistema = async () => {
    setArquivando(true);
    const { data, error } = await supabase.rpc('arquivar_historico_sistema_aluno', {
      p_aluno_id: aluno.id,
      p_ano_letivo: null,
    });
    setArquivando(false);
    if (error) {
      showError(translateSupabaseError(error) || 'Não foi possível arquivar o histórico do sistema.');
      return;
    }
    showSuccess(`${Number(data || 0)} ano(s) do sistema arquivado(s).`);
    await carregar(aluno.id);
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="Histórico escolar"
      description={aluno.nome}
      icon={<BookOpen size={18} />}
      size="xl"
      zIndexClass="z-[120]"
      footer={
        <>
          <button type="button" onClick={onClose} className="dd-btn-secondary">
            Fechar
          </button>
          <button type="button" disabled={salvando} onClick={salvar} className="dd-btn-primary">
            {salvando ? 'Salvando…' : 'Salvar ano do histórico'}
          </button>
        </>
      }
    >
      <div className="grid gap-6 lg:grid-cols-[1.05fr_1fr]">
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-[var(--dd-ink)]">Anos registrados</h3>
            <button
              type="button"
              onClick={arquivarSistema}
              disabled={arquivando || loading}
              className="dd-btn-secondary !min-h-8 !px-3 !text-xs text-[var(--dd-primary)]"
              title="Congela/arquiva os anos gerados pelo sistema"
            >
              {arquivando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Archive className="h-3.5 w-3.5" />}
              Arquivar sistema
            </button>
          </div>

          {loading ? (
            <div className="flex items-center gap-2 py-8 text-sm text-[var(--dd-ink-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--dd-primary)]" />
              Carregando…
            </div>
          ) : anos.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--dd-border-strong)] px-4 py-8 text-center text-sm text-[var(--dd-ink-muted)]">
              Nenhum ano no histórico ainda.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {anos.map((item) => (
                <li key={`${item.ano_letivo}|${item.escola_nome}|${item.fase}`}>
                  <button
                    type="button"
                    onClick={() => preencherDoAno(item)}
                    className="w-full rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface)] px-4 py-3 text-left transition-colors hover:border-[var(--dd-primary)] hover:bg-[var(--dd-primary-soft)]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-sm text-[var(--dd-ink)] dd-tabular">{item.ano_letivo}</strong>
                      <StatusBadge tone="neutral">{item.origem}</StatusBadge>
                    </div>
                    <p className="mt-1 text-xs text-[var(--dd-ink-secondary)]">
                      {item.escola_nome} · {item.ensino} · {item.fase}
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--dd-ink-muted)]">
                      {item.disciplinas.length} disciplina(s) — clique para editar/salvar como manual
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-4">
          <h3 className="text-sm font-bold text-[var(--dd-ink)]">Cadastrar / atualizar ano</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
              Ano letivo *
              <input
                value={anoLetivo}
                onChange={(e) => setAnoLetivo(e.target.value)}
                className="dd-input mt-1.5 dd-tabular"
                placeholder="2024"
              />
            </label>
            <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
              Situação
              <select
                value={situacao}
                onChange={(e) => setSituacao(e.target.value)}
                className="dd-select mt-1.5"
              >
                <option>Aprovado</option>
                <option>Reprovado</option>
                <option>Em curso</option>
                <option>Transferido</option>
              </select>
            </label>
            <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)] sm:col-span-2">
              Estabelecimento de ensino *
              <input
                value={escolaNome}
                onChange={(e) => setEscolaNome(e.target.value)}
                className="dd-input mt-1.5"
                placeholder="Nome da escola"
              />
            </label>
            <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
              Ensino
              <input
                value={ensino}
                onChange={(e) => setEnsino(e.target.value)}
                className="dd-input mt-1.5"
                placeholder="Ensino Fundamental"
              />
            </label>
            <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)]">
              Fase
              <input
                value={fase}
                onChange={(e) => setFase(e.target.value)}
                className="dd-input mt-1.5"
                placeholder="5º Ano"
              />
            </label>
            <label className="block text-xs font-semibold text-[var(--dd-ink-secondary)] sm:col-span-2">
              Turma
              <input
                value={turmaNome}
                onChange={(e) => setTurmaNome(e.target.value)}
                className="dd-input mt-1.5"
                placeholder="5º Ano A"
              />
            </label>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-[var(--dd-border)]">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-[var(--dd-ink-muted)]">Disciplinas</h4>
              <button
                type="button"
                onClick={adicionarDisciplina}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--dd-primary)] hover:underline"
              >
                <Plus className="h-3.5 w-3.5" /> Adicionar
              </button>
            </div>
            <div className="space-y-2">
              {disciplinas.map((disc, index) => (
                <div
                  key={index}
                  className="grid gap-2 rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-subtle)] p-2.5 sm:grid-cols-[1.4fr_0.6fr_0.55fr_0.55fr_0.9fr_auto]"
                >
                  <input
                    value={disc.disciplina}
                    onChange={(e) => atualizarDisciplina(index, 'disciplina', e.target.value)}
                    className="dd-input !min-h-9 !px-2.5 !py-1.5 !text-xs"
                    placeholder="Disciplina"
                  />
                  <input
                    value={disc.carga_horaria}
                    onChange={(e) => atualizarDisciplina(index, 'carga_horaria', e.target.value)}
                    className="dd-input !min-h-9 !px-2.5 !py-1.5 !text-xs dd-tabular"
                    placeholder="CH"
                    inputMode="numeric"
                  />
                  <input
                    value={disc.faltas}
                    onChange={(e) => atualizarDisciplina(index, 'faltas', e.target.value)}
                    className="dd-input !min-h-9 !px-2.5 !py-1.5 !text-xs dd-tabular"
                    placeholder="Faltas"
                    inputMode="numeric"
                  />
                  <input
                    value={disc.nota}
                    onChange={(e) => atualizarDisciplina(index, 'nota', e.target.value)}
                    className="dd-input !min-h-9 !px-2.5 !py-1.5 !text-xs dd-tabular"
                    placeholder="Nota"
                    inputMode="decimal"
                  />
                  <select
                    value={disc.situacao}
                    onChange={(e) => atualizarDisciplina(index, 'situacao', e.target.value)}
                    className="dd-select !min-h-9 !px-2 !py-1.5 !text-xs"
                  >
                    <option>Aprovado</option>
                    <option>Reprovado</option>
                    <option>Em curso</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => removerDisciplina(index)}
                    className="dd-icon-button !w-9 !min-h-9 text-[var(--dd-ink-muted)] hover:text-[var(--dd-status-pending)]"
                    aria-label="Remover disciplina"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </Modal>
  );
}
