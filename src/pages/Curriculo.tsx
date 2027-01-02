import React, { useState, useEffect } from 'react';
import { Plus, Trash2, Save, BookOpen, Filter, Check, RotateCcw, Pencil, Upload, Download } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { db } from '../lib/db';
import { useToast } from '../components/common/Toast';
import ConfirmActionModal from '../components/ConfirmActionModal';
import Captcha from '../components/common/Captcha';
import { useCaptcha } from '../hooks/useCaptcha';
import ImportarCurriculoModal from '../components/curriculo/ImportarCurriculoModal';
import { exportCurriculoToCsv, downloadCsvFile, normalizeModalidade } from '../utils/curriculoParser';
import { EmptyPanel, Skeleton, StatusBadge } from '../components/ui/UIPrimitives';

interface Unidade {
  id: string;
  modalidade: string;
  ano: string;
  disciplina: string;
  bimestre: string;
  nome: string;
  objetos?: Objeto[];
  habilidades?: { id: string; codigo: string }[];
}

interface Objeto {
  id?: string;
  unidade_id?: string;
  descricao: string;
}

const MODALIDADES = [
  "Educação Infantil", 
  "Fundamental Anos Iniciais (1° ao 5° ANO)", 
  "Fundamental Anos Finais (6° ao 9° ANO)", 
  "Médio", 
  "EJA (Educação de Jovens e Adultos)"
];
const ANOS = ["1º Ano", "2º Ano", "3º Ano", "4º Ano", "5º Ano", "6º Ano", "7º Ano", "8º Ano", "9º Ano"];
const BIMESTRES = ["1º Bimestre", "2º Bimestre", "3º Bimestre", "4º Bimestre"];
const DISCIPLINAS = ["Português", "Matemática", "Ciências", "História", "Geografia", "Artes", "Educação Física", "Inglês", "Ensino Religioso"];

const getAnosForModalidade = (modalidade: string) => {
  if (modalidade === "Fundamental Anos Iniciais (1° ao 5° ANO)") {
    return ["1º Ano", "2º Ano", "3º Ano", "4º Ano", "5º Ano"];
  }
  if (modalidade === "Fundamental Anos Finais (6° ao 9° ANO)") {
    return ["6º Ano", "7º Ano", "8º Ano", "9º Ano"];
  }
  return ANOS;
};

export default function Curriculo() {
  const { showSuccess, showError, showWarning } = useToast();
  const [loading, setLoading] = useState(false);
  const [unidades, setUnidades] = useState<Unidade[]>([]);
  
  // Filtros
  const [filterModalidade, setFilterModalidade] = useState("");
  const [filterAno, setFilterAno] = useState("");
  const [filterDisciplina, setFilterDisciplina] = useState("");
  const [filterBimestre, setFilterBimestre] = useState("");

  // Form Novo
  const [newUnidade, setNewUnidade] = useState({
    modalidade: "Fundamental Anos Iniciais (1° ao 5° ANO)",
    ano: "1º Ano",
    disciplina: "Português",
    bimestre: "1º Bimestre",
    nome: ""
  });
  const [newObjetos, setNewObjetos] = useState<string[]>([""]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const [confirmDeleteAllChecked, setConfirmDeleteAllChecked] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const {
    generatedCaptcha,
    captchaInput,
    setCaptchaInput,
    captchaError,
    generateNewCaptcha,
    validateCaptcha,
  } = useCaptcha();
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  const fetchUnidades = React.useCallback(async () => {
    setLoading(true);
    try {
      let query = supabase
        .from('curriculo_unidades')
        .select('*, objetos:curriculo_objetos(*), habilidades:curriculo_habilidades(*)');

      if (filterModalidade) {
        const variantesModalidade = Array.from(
          new Set([
            filterModalidade,
            filterModalidade.replace(/°/g, 'º'),
            filterModalidade.replace(/º/g, '°'),
          ]),
        );
        query = query.in('modalidade', variantesModalidade);
      }
      if (filterAno) query = query.eq('ano', filterAno);
      if (filterDisciplina) query = query.eq('disciplina', filterDisciplina);
      if (filterBimestre) query = query.eq('bimestre', filterBimestre);

      const { data, error } = await query.order('criado_em', { ascending: false });

      if (error) throw error;
      setUnidades(data || []);
    } catch (err) {
      console.error(err);
      showError('Erro ao carregar currículo');
    } finally {
      setLoading(false);
    }
  }, [filterModalidade, filterAno, filterDisciplina, filterBimestre, showError]);

  useEffect(() => {
    fetchUnidades();
  }, [fetchUnidades]);

  async function handleSave() {
    const validObjetos = newObjetos.filter(o => o.trim() !== "");
    
    if (validObjetos.length === 0) {
      showWarning('Adicione pelo menos um Conteúdo ministrado');
      return;
    }

    const unidadePayload = {
      ...newUnidade,
      nome: validObjetos[0] || 'Conteúdo Ministrado'
    };

    setLoading(true);
    try {
      if (editingId) {
        // --- MODO EDIÇÃO ATÔMICO VIA RPC ---
        const { error: rpcError } = await supabase.rpc('update_curriculo_unidade_com_objetos', {
          p_unidade_id: editingId,
          p_modalidade: unidadePayload.modalidade,
          p_ano: unidadePayload.ano,
          p_disciplina: unidadePayload.disciplina,
          p_bimestre: unidadePayload.bimestre,
          p_nome: unidadePayload.nome,
          p_objetos: validObjetos,
        });

        if (rpcError) throw rpcError;

        showSuccess('Currículo atualizado com sucesso!');
      } else {
        // --- MODO NOVO CADASTRO ATÔMICO ---
        const { error: rpcError } = await supabase.rpc('upsert_curriculo_unidade_com_objetos', {
          p_modalidade: unidadePayload.modalidade,
          p_ano: unidadePayload.ano,
          p_disciplina: unidadePayload.disciplina,
          p_bimestre: unidadePayload.bimestre,
          p_nome: unidadePayload.nome,
          p_objetos: validObjetos,
          p_substituir: false,
        });

        if (rpcError) throw rpcError;

        showSuccess('Currículo cadastrado com sucesso!');
      }

      // Reset Form
      setEditingId(null);
      setNewUnidade({ ...newUnidade, nome: "" });
      setNewObjetos([""]);
      await db.curriculos.clear().catch(() => {});
      await fetchUnidades();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erro desconhecido';
      console.error('Erro detalhado:', err);
      showError(`Erro ao salvar: ${message}`);
    } finally {
      setLoading(false);
    }
  }

  function handleEdit(u: Unidade) {
    setEditingId(u.id);
    setNewUnidade({
      modalidade: normalizeModalidade(u.modalidade, u.ano),
      ano: u.ano,
      disciplina: u.disciplina,
      bimestre: u.bimestre,
      nome: u.nome
    });
    setNewObjetos(u.objetos?.map(o => o.descricao) || [""]);
    
    // Scroll para o topo do formulário
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function cancelEdit() {
    setEditingId(null);
    setNewUnidade({ ...newUnidade, nome: "" });
    setNewObjetos([""]);
  }

  async function handleDelete(id: string) {
    setDeleting(true);
    try {
      const { error } = await supabase.rpc('delete_curriculo_unidade', {
        p_unidade_id: id,
      });

      if (error) throw error;
      await db.curriculos.clear().catch(() => {});
      showSuccess('Removido com sucesso');
      fetchUnidades();
    } catch (err) {
      console.error(err);
      showError('Erro ao remover');
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  }

  async function handleDeleteAllListed() {
    if (unidades.length === 0) return;
    if (!confirmDeleteAllChecked) {
      showWarning('Marque a caixa de confirmação antes de excluir.');
      return;
    }
    if (!validateCaptcha()) {
      showError('Código de confirmação incorreto. Tente novamente.');
      return;
    }
    setDeleting(true);
    try {
      for (const unidade of unidades) {
        const { error } = await supabase.rpc('delete_curriculo_unidade', {
          p_unidade_id: unidade.id,
        });
        if (error) throw error;
      }
      await db.curriculos.clear().catch(() => {});
      showSuccess(`${unidades.length} registro(s) curricular(es) removido(s) com sucesso!`);
      setDeleteAllOpen(false);
      setConfirmDeleteAllChecked(false);
      setCaptchaInput('');
      await fetchUnidades();
    } catch (err) {
      console.error(err);
      showError('Erro ao remover os registros listados.');
    } finally {
      setDeleting(false);
    }
  }

  const abrirModalExcluirListados = () => {
    setConfirmDeleteAllChecked(false);
    setCaptchaInput('');
    generateNewCaptcha();
    setDeleteAllOpen(true);
  };

  const filtrosAtivosResumo = [
    filterModalidade && `Modalidade: ${filterModalidade}`,
    filterAno && `Série/Ano: ${filterAno}`,
    filterDisciplina && `Disciplina: ${filterDisciplina}`,
    filterBimestre && `Bimestre: ${filterBimestre}`,
  ].filter(Boolean) as string[];

  const podeConfirmarExclusaoEmLote =
    confirmDeleteAllChecked &&
    captchaInput.trim().length === 4 &&
    captchaInput.trim() === generatedCaptcha;

  function handleExport() {
    if (unidades.length === 0) {
      showWarning('Nenhum currículo disponível para exportar.');
      return;
    }

    const csvContent = exportCurriculoToCsv(unidades);
    const dateStr = new Date().toISOString().split('T')[0];
    const fileName = filterAno || filterDisciplina 
      ? `curriculo_${(filterAno || 'todos').replace(/\s+/g, '_')}_${(filterDisciplina || 'todas').replace(/\s+/g, '_')}_${dateStr}.csv`
      : `curriculo_bncc_completo_${dateStr}.csv`;

    downloadCsvFile(csvContent, fileName);
    showSuccess(`Currículo exportado com sucesso (${unidades.length} registros)!`);
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-8 sm:py-8">
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--dd-border)] pb-5 md:flex-row md:items-center">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight text-[var(--dd-ink)] sm:text-3xl">
            Gestão curricular (BNCC)
          </h1>
          <p className="mt-1 text-sm text-[var(--dd-ink-muted)]">
            Configure o referencial de conteúdo ministrado por modalidade, ano e bimestre.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExport}
            disabled={unidades.length === 0}
            className="dd-btn-secondary h-10 gap-2 px-4 text-xs"
            title="Exportar currículos listados para planilha CSV"
          >
            <Download className="h-4 w-4 text-[var(--dd-success)]" />
            Exportar CSV
          </button>
          <button
            type="button"
            onClick={() => setIsImportModalOpen(true)}
            className="dd-btn-secondary h-10 gap-2 px-4 text-xs"
          >
            <Upload className="h-4 w-4 text-[var(--dd-primary)]" />
            Importar TXT / Planilha
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Formulário de Cadastro */}
        <div className="space-y-6 lg:col-span-1">
          <div className="dd-card space-y-5 p-5 lg:sticky lg:top-20">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)]">
                {editingId ? <Pencil className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              </div>
              <h2 className="text-base font-semibold text-[var(--dd-ink)]">
                {editingId ? 'Editar registro' : 'Novo cadastro'}
              </h2>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">Modalidade</label>
                  <select
                    value={newUnidade.modalidade}
                    onChange={e => {
                      const newMod = e.target.value;
                      const validAnos = getAnosForModalidade(newMod);
                      setNewUnidade({
                        ...newUnidade,
                        modalidade: newMod,
                        ano: validAnos.includes(newUnidade.ano) ? newUnidade.ano : validAnos[0]
                      });
                    }}
                    className="dd-select h-10 text-sm"
                  >
                    {MODALIDADES.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">Série/Ano</label>
                  <select
                    value={newUnidade.ano}
                    onChange={e => setNewUnidade({ ...newUnidade, ano: e.target.value })}
                    className="dd-select h-10 text-sm"
                  >
                    {getAnosForModalidade(newUnidade.modalidade).map(a => <option key={a} value={a}>{a}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">Bimestre</label>
                  <select
                    value={newUnidade.bimestre}
                    onChange={e => setNewUnidade({ ...newUnidade, bimestre: e.target.value })}
                    className="dd-select h-10 text-sm"
                  >
                    {BIMESTRES.map(b => <option key={b} value={b}>{b}</option>)}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--dd-ink-muted)]">Disciplina</label>
                <select
                  value={newUnidade.disciplina}
                  onChange={e => setNewUnidade({ ...newUnidade, disciplina: e.target.value })}
                  className="dd-select h-10 text-sm"
                >
                  {DISCIPLINAS.map(d => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="block text-xs font-medium text-[var(--dd-ink-muted)]">Conteúdo ministrado</label>
                  <button
                    type="button"
                    onClick={() => setNewObjetos([...newObjetos, ''])}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--dd-primary)] transition-colors hover:bg-[var(--dd-primary-soft)]"
                    aria-label="Adicionar campo de conteúdo"
                    title="Adicionar conteúdo"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
                <div className="custom-scrollbar mb-3 max-h-[220px] space-y-2 overflow-y-auto pr-1">
                  {newObjetos.map((obj, idx) => (
                    <div key={idx} className="flex gap-2">
                      <input
                        type="text"
                        value={obj}
                        onChange={e => {
                          const updated = [...newObjetos];
                          updated[idx] = e.target.value;
                          setNewObjetos(updated);
                        }}
                        placeholder={`Conteúdo ${idx + 1}`}
                        className="dd-input h-9 flex-1 text-sm"
                      />
                      {newObjetos.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setNewObjetos(newObjetos.filter((_, i) => i !== idx))}
                          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-danger-soft)] hover:text-[var(--dd-danger)]"
                          aria-label={`Remover conteúdo ${idx + 1}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={handleSave}
                disabled={loading}
                className="dd-btn-primary h-10 w-full gap-2 text-sm"
              >
                <Save className="h-4 w-4" />
                {editingId ? 'Atualizar currículo' : 'Salvar currículo'}
              </button>

              {editingId && (
                <button
                  type="button"
                  onClick={cancelEdit}
                  className="dd-btn-secondary h-10 w-full text-sm"
                >
                  Cancelar edição
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Listagem e Filtros */}
        <div className="space-y-5 lg:col-span-2">
          <div className="dd-card flex flex-wrap items-center gap-2.5 p-3.5">
            <div className="flex items-center gap-1.5 border-r border-[var(--dd-border)] px-2 text-xs font-semibold text-[var(--dd-ink-subtle)]">
              <Filter className="h-3.5 w-3.5" />
              <span>Filtros</span>
            </div>
            <select
              value={filterModalidade}
              onChange={e => {
                const newMod = e.target.value;
                setFilterModalidade(newMod);
                const validAnos = newMod ? getAnosForModalidade(newMod) : ANOS;
                if (filterAno && !validAnos.includes(filterAno)) {
                  setFilterAno('');
                }
              }}
              className="dd-select h-9 w-auto min-w-[140px] flex-1 text-xs"
            >
              <option value="">Modalidade</option>
              {MODALIDADES.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
            <select
              value={filterAno}
              onChange={e => setFilterAno(e.target.value)}
              className="dd-select h-9 w-auto min-w-[110px] flex-1 text-xs"
            >
              <option value="">Série/Ano</option>
              {(filterModalidade ? getAnosForModalidade(filterModalidade) : ANOS).map(a => <option key={a} value={a}>{a}</option>)}
            </select>
            <select
              value={filterDisciplina}
              onChange={e => setFilterDisciplina(e.target.value)}
              className="dd-select h-9 w-auto min-w-[120px] flex-1 text-xs"
            >
              <option value="">Disciplina</option>
              {DISCIPLINAS.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
            <select
              value={filterBimestre}
              onChange={e => setFilterBimestre(e.target.value)}
              className="dd-select h-9 w-auto min-w-[115px] flex-1 text-xs"
            >
              <option value="">Bimestre</option>
              {BIMESTRES.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
            <button
              type="button"
              onClick={() => fetchUnidades()}
              className="dd-btn-secondary ml-auto h-9 w-9 shrink-0 p-0 text-[var(--dd-primary)]"
              title="Atualizar lista"
              aria-label="Atualizar lista de currículos"
            >
              <RotateCcw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            {unidades.length > 0 && (
              <button
                type="button"
                onClick={abrirModalExcluirListados}
                disabled={deleting}
                className="dd-btn-secondary h-9 gap-1.5 px-3 text-xs text-[var(--dd-danger)] hover:bg-[var(--dd-danger-soft)]"
                title="Excluir todos os registros exibidos atualmente"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Excluir listados ({unidades.length})
              </button>
            )}
          </div>

          <div className="space-y-4">
            {loading && unidades.length === 0 ? (
              <div className="space-y-4">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div key={idx} className="dd-card space-y-3 p-5">
                    <Skeleton className="h-5 w-2/3" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-5/6" />
                  </div>
                ))}
              </div>
            ) : unidades.length === 0 ? (
              <EmptyPanel
                icon={<BookOpen className="h-5 w-5" />}
                title="Nenhum currículo encontrado"
                description="Cadastre um novo conteúdo ao lado ou ajuste os filtros selecionados."
              />
            ) : (
              unidades.map(unidade => (
                <div key={unidade.id} className="dd-card dd-card-interactive p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1 space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge tone="primary">{unidade.modalidade}</StatusBadge>
                        <StatusBadge tone="neutral">{unidade.ano}</StatusBadge>
                        <StatusBadge tone="success">{unidade.bimestre}</StatusBadge>
                        <StatusBadge tone="info">{unidade.disciplina}</StatusBadge>
                      </div>

                      <div className="border-t border-[var(--dd-border)] pt-3">
                        <span className="mb-2 block text-xs font-medium text-[var(--dd-ink-subtle)]">
                          Conteúdo ministrado
                        </span>
                        <div className="space-y-1.5">
                          {unidade.objetos?.map(obj => (
                            <div key={obj.id} className="flex items-start gap-2.5">
                              <div className="mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--dd-success-soft)] text-[var(--dd-success)]">
                                <Check className="h-2.5 w-2.5" />
                              </div>
                              <span className="text-sm leading-relaxed text-[var(--dd-ink)]">{obj.descricao}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleEdit(unidade)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-primary-soft)] hover:text-[var(--dd-primary)]"
                        title="Editar"
                        aria-label={`Editar registro de ${unidade.disciplina} (${unidade.ano})`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(unidade.id)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-danger-soft)] hover:text-[var(--dd-danger)]"
                        title="Excluir"
                        aria-label={`Excluir registro de ${unidade.disciplina} (${unidade.ano})`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
      <ConfirmActionModal
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && handleDelete(deleteTarget)}
        title="Excluir Registro Curricular"
        message="Tem certeza que deseja excluir este registro curricular? Esta ação não pode ser desfeita."
        loading={deleting}
      />
      <ConfirmActionModal
        isOpen={deleteAllOpen}
        onClose={() => {
          setDeleteAllOpen(false);
          setConfirmDeleteAllChecked(false);
          setCaptchaInput('');
        }}
        onConfirm={() => void handleDeleteAllListed()}
        title="Excluir Registros Listados"
        message={`Confirme os dados abaixo para excluir os ${unidades.length} registro(s) curricular(es) exibidos atualmente.`}
        confirmLabel={`Excluir ${unidades.length} registro(s)`}
        confirmDisabled={!podeConfirmarExclusaoEmLote}
        loading={deleting}
      >
        <div className="space-y-3">
          {filtrosAtivosResumo.length === 0 ? (
            <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-medium text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200">
              Atenção: nenhum filtro ativo — <strong>TODOS os {unidades.length} registros</strong> do currículo serão excluídos permanentemente.
            </div>
          ) : (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200">
              <strong className="block mb-1">Filtros aplicados:</strong>
              <ul className="list-disc pl-4 space-y-0.5">
                {filtrosAtivosResumo.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          <label className="flex items-start gap-2 rounded-xl border border-[var(--dd-border)] p-2.5 text-xs text-[var(--dd-ink)] cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5 shrink-0"
              checked={confirmDeleteAllChecked}
              onChange={(e) => setConfirmDeleteAllChecked(e.target.checked)}
              disabled={deleting}
            />
            <span>
              Entendo que esta ação é irreversível e excluirá permanentemente os {unidades.length} registro(s).
            </span>
          </label>

          <Captcha
            generatedCaptcha={generatedCaptcha}
            captchaInput={captchaInput}
            setCaptchaInput={setCaptchaInput}
            captchaError={captchaError}
            generateNewCaptcha={generateNewCaptcha}
            className="mx-auto"
          />
        </div>
      </ConfirmActionModal>
      <ImportarCurriculoModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onSuccess={() => fetchUnidades()}
      />
    </div>
  );
}
