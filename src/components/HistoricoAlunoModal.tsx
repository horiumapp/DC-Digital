import React, { useEffect, useState } from 'react';
import { Archive, Loader2, Plus, Trash2, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useToast } from './common/Toast';
import { translateSupabaseError } from '../utils/supabaseErrors';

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
    setDisciplinas(atual => atual.map((item, i) => (i === index ? { ...item, [campo]: valor } : item)));
  };

  const adicionarDisciplina = () => {
    setDisciplinas(atual => [...atual, { ...DISCIPLINA_VAZIA }]);
  };

  const removerDisciplina = (index: number) => {
    setDisciplinas(atual => (atual.length <= 1 ? atual : atual.filter((_, i) => i !== index)));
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
        ? item.disciplinas.map(d => ({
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
      .filter(d => d.disciplina.trim())
      .map(d => ({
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
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="historico-aluno-titulo">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-5">
          <div>
            <h2 id="historico-aluno-titulo" className="text-lg font-black text-slate-800">Histórico escolar</h2>
            <p className="mt-1 text-sm font-bold text-[var(--dd-primary)]">{aluno.nome}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100" aria-label="Fechar">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid gap-6 overflow-y-auto px-6 py-5 lg:grid-cols-[1.1fr_1fr]">
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-black uppercase tracking-wider text-slate-500">Anos registrados</h3>
              <button
                type="button"
                onClick={arquivarSistema}
                disabled={arquivando || loading}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-50 px-3 py-2 text-xs font-bold text-[var(--dd-primary)] hover:bg-violet-100 disabled:opacity-50"
                title="Congela/arquiva os anos gerados pelo sistema"
              >
                {arquivando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Archive className="h-3.5 w-3.5" />}
                Arquivar sistema
              </button>
            </div>

            {loading ? (
              <div className="flex items-center gap-2 py-8 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--dd-primary)]" />
                Carregando…
              </div>
            ) : anos.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">
                Nenhum ano no histórico ainda.
              </p>
            ) : (
              <ul className="space-y-2">
                {anos.map(item => (
                  <li key={`${item.ano_letivo}|${item.escola_nome}|${item.fase}`}>
                    <button
                      type="button"
                      onClick={() => preencherDoAno(item)}
                      className="w-full rounded-xl border border-slate-200 px-4 py-3 text-left transition hover:border-[var(--dd-primary)]/40 hover:bg-[#f7f4ff]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-sm text-slate-800">{item.ano_letivo}</strong>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-slate-500">
                          {item.origem}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {item.escola_nome} · {item.ensino} · {item.fase}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {item.disciplinas.length} disciplina(s) — clique para editar/salvar como manual
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-4">
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-500">Cadastrar / atualizar ano</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-bold text-slate-700">
                Ano letivo *
                <input value={anoLetivo} onChange={e => setAnoLetivo(e.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" placeholder="2024" />
              </label>
              <label className="block text-sm font-bold text-slate-700">
                Situação
                <select value={situacao} onChange={e => setSituacao(e.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm">
                  <option>Aprovado</option>
                  <option>Reprovado</option>
                  <option>Em curso</option>
                  <option>Transferido</option>
                </select>
              </label>
              <label className="block text-sm font-bold text-slate-700 sm:col-span-2">
                Estabelecimento de ensino *
                <input value={escolaNome} onChange={e => setEscolaNome(e.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" placeholder="Nome da escola" />
              </label>
              <label className="block text-sm font-bold text-slate-700">
                Ensino
                <input value={ensino} onChange={e => setEnsino(e.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" placeholder="Ensino Fundamental" />
              </label>
              <label className="block text-sm font-bold text-slate-700">
                Fase
                <input value={fase} onChange={e => setFase(e.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" placeholder="5º Ano" />
              </label>
              <label className="block text-sm font-bold text-slate-700 sm:col-span-2">
                Turma
                <input value={turmaNome} onChange={e => setTurmaNome(e.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" placeholder="5º Ano A" />
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-500">Disciplinas</h4>
                <button type="button" onClick={adicionarDisciplina} className="inline-flex items-center gap-1 text-xs font-bold text-[var(--dd-primary)]">
                  <Plus className="h-3.5 w-3.5" /> Adicionar
                </button>
              </div>
              <div className="space-y-2">
                {disciplinas.map((disc, index) => (
                  <div key={index} className="grid gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1.4fr_0.6fr_0.55fr_0.55fr_0.9fr_auto]">
                    <input
                      value={disc.disciplina}
                      onChange={e => atualizarDisciplina(index, 'disciplina', e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                      placeholder="Disciplina"
                    />
                    <input
                      value={disc.carga_horaria}
                      onChange={e => atualizarDisciplina(index, 'carga_horaria', e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                      placeholder="CH"
                      inputMode="numeric"
                    />
                    <input
                      value={disc.faltas}
                      onChange={e => atualizarDisciplina(index, 'faltas', e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                      placeholder="Faltas"
                      inputMode="numeric"
                    />
                    <input
                      value={disc.nota}
                      onChange={e => atualizarDisciplina(index, 'nota', e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                      placeholder="Nota"
                      inputMode="decimal"
                    />
                    <select
                      value={disc.situacao}
                      onChange={e => atualizarDisciplina(index, 'situacao', e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                    >
                      <option>Aprovado</option>
                      <option>Reprovado</option>
                      <option>Em curso</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => removerDisciplina(index)}
                      className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-500"
                      aria-label="Remover disciplina"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={salvando}
              onClick={salvar}
              className="w-full rounded-xl bg-[var(--dd-primary)] py-3 text-sm font-bold text-white disabled:opacity-50"
            >
              {salvando ? 'Salvando…' : 'Salvar ano do histórico'}
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}
