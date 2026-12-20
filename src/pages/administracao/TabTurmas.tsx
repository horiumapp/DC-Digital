import React, { useState, useEffect } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { BOLETIM_ROLES, REPORT_ROLES } from '../../constants/authConstants';
import { supabase } from '../../lib/supabase';
import { Search, Edit2, Trash2, Building2, ChevronRight, GraduationCap, Users, ArrowLeft, Folder, Download, Upload, Printer } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTurma, type Turma } from '../../contexts/TurmaContext';
import NovaTurmaModal from '../../components/NovaTurmaModal';
import ConfirmActionModal from '../../components/ConfirmActionModal';
import ImportCsvModal, { type PreviewColumn } from '../../components/common/ImportCsvModal';
import {
  exportTurmasToCsv,
  getTurmasTemplateCsv,
  parseTurmasCsv,
  downloadCsvFile
} from '../../utils/csvImportExport';

import { useToast } from '../../components/common/Toast';
import { readAllRows } from '../../services/pagination';
import { getEscolaLogo } from '../../utils/escolaUtils';
import { translateSupabaseError } from '../../utils/supabaseErrors';
import { EmptyPanel, Skeleton } from '../../components/ui/UIPrimitives';
import { sincronizarSeriesDaTurma } from '../../services/turmaSeriesService';
import type { OrganizacaoPedagogica } from '../../services/ofertasEscolaService';
import { obterNomeEnsinoParaEtapa } from '../../utils/regrasEnsino';

export interface TurmaRow {
  id: string;
  escola_id: string;
  nome: string;
  turno: string;
  ano_letivo?: number | string;
  etapa_id?: string | null;
  fase_id?: string | null;
  modalidade_id?: string | null;
  organizacao_turma?: OrganizacaoPedagogica | null;
  oferta_escola_id?: string | null;
  regra_avaliacao_id?: string | null;
  regime_multisseriado?: boolean;
  escolas?: { nome: string };
}

export interface EscolaItem {
  id: string;
  nome: string;
  logo_url?: string;
  turmasCount?: number;
}

export interface NovaTurmaData {
  escola_id: string;
  nome: string;
  turno: string;
  ano_letivo?: number | string;
  etapa_id?: string | null;
  fase_id?: string | null;
  modalidade_id?: string | null;
  organizacao_turma?: OrganizacaoPedagogica | null;
  oferta_escola_id?: string | null;
  regime_multisseriado?: boolean;
  series_ids?: string[];
}

export default function TabTurmas({ redeId }: { redeId?: string } = {}) {
  const { user } = useAuth();
  const { showError, showSuccess, showWarning } = useToast();
  const { selecionarTurma } = useTurma();
  const navigate = useNavigate();
  const [buscaTurma, setBuscaTurma] = useState('');
  const [isNovaTurmaModalOpen, setIsNovaTurmaModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [turmaParaEditar, setTurmaParaEditar] = useState<TurmaRow | null>(null);
  const [turmaParaExcluir, setTurmaParaExcluir] = useState<TurmaRow | null>(null);
  const [turmas, setTurmas] = useState<TurmaRow[]>([]);
  const [escolas, setEscolas] = useState<EscolaItem[]>([]);
  const [selectedEscola, setSelectedEscola] = useState<EscolaItem | null>(null);
  const [loading, setLoading] = useState(true);

  const handleAbrirAparatas = (turma: TurmaRow) => {
    const turmaObj: Turma = {
      id: turma.id,
      ensino: obterNomeEnsinoParaEtapa(turma.etapa_id) || 'Ensino Fundamental',
      fase: turma.nome,
      componente: 'TODAS',
      professor: user?.name || 'Secretaria',
      escola: turma.escolas?.nome || selectedEscola?.nome || 'Escola',
      escola_id: turma.escola_id,
      etapa_id: turma.etapa_id,
      modalidade_id: turma.modalidade_id,
      regra_avaliacao_id: turma.regra_avaliacao_id,
      regime_multisseriado: turma.regime_multisseriado,
      turno: turma.turno,
      metricas: { frequencia: 0, objetosMinistrados: 0, objetosPlanejados: 0, avaliacoesCadastradas: 0, avaliacoesPrevistas: 0, notasLancadas: 0, notasPrevistas: 0 },
      diasDeAula: [1, 2, 3, 4, 5],
      tempos: ['1º TEMPO', '2º TEMPO']
    };
    selecionarTurma(turmaObj);
    sessionStorage.setItem('turmaAtivaId', turma.id.toString());
    navigate('/aparata');
  };

  useEffect(() => {
    setSelectedEscola(null);
    fetchInitialData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [redeId]);

  // Auto-selecionar escola se for Gestor ou Secretário
  useEffect(() => {
    if ((user?.role === 'GESTOR' || user?.role === 'SECRETARIO') && user.escola_id && escolas.length > 0 && !selectedEscola) {
      const minhaEscola = escolas.find(e => e.id === user.escola_id);
      if (minhaEscola) {
        setSelectedEscola(minhaEscola);
      }
    }
  }, [user, escolas, selectedEscola]);

  async function fetchInitialData() {
    setLoading(true);
    await Promise.all([
      fetchEscolas(),
      fetchTurmas()
    ]);
    setLoading(false);
  };

  async function fetchEscolas() {
    let escolasQuery = supabase
      .from('escolas')
      .select('id, nome, logo_url')
      .eq('status', 'Ativa')
      .order('nome');
    if (redeId) {
      escolasQuery = escolasQuery.eq('rede_id', redeId);
    }
    const { data: escolasData } = await escolasQuery;

    if (escolasData) {
      // Contar as turmas por escola sem truncar em 1000
      try {
        const { data: countsData } = await readAllRows<{ escola_id: string }>(
          supabase.from('turmas').select('escola_id').order('id')
        );
        
        const counts: Record<string, number> = {};
        countsData?.forEach(t => {
          counts[t.escola_id] = (counts[t.escola_id] || 0) + 1;
        });

        const processed = escolasData.map(e => ({
          ...e,
          turmasCount: counts[e.id] || 0
        }));
        
        setEscolas(processed);
      } catch (err) {
        console.error('Erro ao contar turmas por escola:', err);
        setEscolas(escolasData.map(e => ({ ...e, turmasCount: 0 })));
      }
    }
  };

  async function fetchTurmas() {
    try {
      const query = supabase
        .from('turmas')
        .select('*, escolas(nome)')
        .order('id');
        
      const { data } = await readAllRows<TurmaRow>(query);
      if (data) {
        data.sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
        setTurmas(data);
      }
    } catch (error) {
      console.error("Erro ao carregar turmas:", error);
      showError("Não foi possível carregar a lista de turmas.");
    }
  };

  const handleSaveTurma = async (novaTurma: NovaTurmaData) => {
    const payload = {
      escola_id: novaTurma.escola_id,
      nome: novaTurma.nome,
      turno: novaTurma.turno,
      ano_letivo: novaTurma.ano_letivo,
      etapa_id: novaTurma.etapa_id || null,
      fase_id: novaTurma.fase_id || null,
      modalidade_id: novaTurma.etapa_id ? (novaTurma.modalidade_id || 'REGULAR') : (novaTurma.modalidade_id || null),
      organizacao_turma: novaTurma.organizacao_turma || (novaTurma.regime_multisseriado ? 'MULTISSERIADA' : 'SERIADA'),
      oferta_escola_id: novaTurma.oferta_escola_id || null,
      regime_multisseriado: Boolean(novaTurma.regime_multisseriado),
    };

    if (turmaParaEditar) {
      const { error } = await supabase
        .from('turmas')
        .update(payload)
        .eq('id', turmaParaEditar.id);

      if (error) {
        showError(translateSupabaseError(error));
      } else {
        if (novaTurma.series_ids) {
          await sincronizarSeriesDaTurma(turmaParaEditar.id, novaTurma.series_ids).catch(() => {
            showWarning('Turma atualizada, mas não foi possível sincronizar todas as séries/anos.');
          });
        }
        fetchTurmas();
        setTurmaParaEditar(null);
        setIsNovaTurmaModalOpen(false);
      }
    } else {
      const { data: inserted, error } = await supabase
        .from('turmas')
        .insert([payload])
        .select('id')
        .single();

      if (error) {
        showError(translateSupabaseError(error));
      } else {
        if (inserted?.id && novaTurma.series_ids && novaTurma.series_ids.length > 0) {
          await sincronizarSeriesDaTurma(inserted.id, novaTurma.series_ids).catch(() => {
            showWarning('Turma criada, mas não foi possível vincular todas as séries/anos.');
          });
        }
        fetchTurmas();
        setTurmaParaEditar(null);
        setIsNovaTurmaModalOpen(false);
      }
    }
  };

  const handleEditTurma = (turma: TurmaRow) => {
    setTurmaParaEditar(turma);
    setIsNovaTurmaModalOpen(true);
  };

  const confirmDeleteTurma = async () => {
    if (turmaParaExcluir) {
      const { error } = await supabase
        .from('turmas')
        .delete()
        .eq('id', turmaParaExcluir.id);

      if (error) {
        showError(translateSupabaseError(error));
      } else {
        fetchTurmas();
        setTurmaParaExcluir(null);
      }
    }
  };

  const turmasFiltradas = turmas.filter(t => {
    const matchesBusca = 
      t.nome.toLowerCase().includes(buscaTurma.toLowerCase()) ||
      t.turno.toLowerCase().includes(buscaTurma.toLowerCase()) ||
      (t.escolas?.nome && t.escolas.nome.toLowerCase().includes(buscaTurma.toLowerCase()));
    
    // Se houver uma escola selecionada, o filtro de escola é obrigatório
    const matchesEscola = selectedEscola ? t.escola_id === selectedEscola.id : true;
    
    return matchesBusca && matchesEscola;
  });

  // Agrupar turmas por turno para melhor visualização
  const turmasPorTurno = turmasFiltradas.reduce((acc: Record<string, TurmaRow[]>, t) => {
    const turno = t.turno || 'Não Definido';
    if (!acc[turno]) acc[turno] = [];
    acc[turno].push(t);
    return acc;
  }, {});

  const ordensTurno = ['Manhã', 'Tarde', 'Noite', 'Integral'];
  const turnosOrdenados = Object.keys(turmasPorTurno).sort((a, b) => {
    return ordensTurno.indexOf(a) - ordensTurno.indexOf(b);
  });

  const handleExportTurmas = () => {
    const listToExport = selectedEscola ? turmasFiltradas : turmas;
    if (listToExport.length === 0) {
      showWarning('Nenhuma turma disponível para exportar.');
      return;
    }
    const csvContent = exportTurmasToCsv(listToExport);
    const dateStr = new Date().toISOString().split('T')[0];
    const fileName = selectedEscola
      ? `turmas_${selectedEscola.nome.replace(/\s+/g, '_')}_${dateStr}.csv`
      : `turmas_todas_${dateStr}.csv`;
    downloadCsvFile(csvContent, fileName);
    showSuccess(`Turmas exportadas com sucesso (${listToExport.length} registros)!`);
  };

  const handleSaveImportTurmas = async (items: Array<{
    nome: string;
    turno: string;
    ano_letivo: string;
    ensino: string;
    escola_id: string;
  }>) => {
    const payload = items.map(item => ({
      nome: item.nome,
      turno: item.turno,
      ano_letivo: item.ano_letivo,
      escola_id: item.escola_id
    }));

    const { error } = await supabase.from('turmas').insert(payload);
    if (error) {
      console.error('Erro ao importar turmas:', error);
      throw new Error(translateSupabaseError(error));
    }
    await Promise.all([fetchTurmas(), fetchEscolas()]);
  };

  const parseTurmas = (text: string) => {
    return parseTurmasCsv(text, escolas, selectedEscola?.id);
  };

  const turmaPreviewColumns: PreviewColumn<{
    nome: string;
    turno: string;
    ano_letivo: string;
    ensino: string;
    escola_id: string;
  }>[] = [
    { header: 'Turma', accessor: (item) => <span className="font-semibold text-[var(--dd-ink)]">{item.nome}</span> },
    { header: 'Turno', accessor: (item) => <span className="text-[var(--dd-ink-muted)]">{item.turno}</span> },
    { header: 'Ano letivo', accessor: (item) => <span className="font-mono text-xs dd-tabular text-[var(--dd-ink-muted)]">{item.ano_letivo}</span> },
    { header: 'Segmento', accessor: (item) => <span className="text-xs text-[var(--dd-ink-subtle)]">{item.ensino}</span> },
    {
      header: 'Escola',
      accessor: (item) => {
        const esc = escolas.find(e => e.id === item.escola_id);
        return <span className="text-xs font-medium text-[var(--dd-ink)]">{esc?.nome || item.escola_id}</span>;
      }
    }
  ];

  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="dd-card space-y-4 p-5">
            <Skeleton className="h-10 w-10 rounded-xl" />
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-7 w-1/3" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {!selectedEscola ? (
        <div className="flex flex-col gap-4 border-b border-[var(--dd-border)] pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="text-base font-semibold text-[var(--dd-ink)]">
              Gerenciamento de turmas
            </h3>
            <p className="mt-0.5 text-xs text-[var(--dd-ink-muted)]">
              Selecione uma escola para gerenciar suas turmas, horários e aparas.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-60">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
              <input
                type="text"
                value={buscaTurma}
                onChange={(e) => setBuscaTurma(e.target.value)}
                placeholder="Filtrar escolas..."
                className="dd-input h-9 pl-9 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={handleExportTurmas}
              disabled={turmas.length === 0}
              className="dd-btn-secondary h-9 gap-2 px-3.5 text-xs"
              title="Exportar todas as turmas para CSV"
            >
              <Download className="h-3.5 w-3.5 text-[var(--dd-success)]" />
              Exportar CSV
            </button>
            <button
              type="button"
              onClick={() => setIsImportModalOpen(true)}
              className="dd-btn-secondary h-9 gap-2 px-3.5 text-xs"
              title="Importar turmas via CSV ou TXT"
            >
              <Upload className="h-3.5 w-3.5 text-[var(--dd-primary)]" />
              Importar TXT / Planilha
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="dd-card p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3 sm:items-center sm:gap-4">
                {!(user?.role === 'GESTOR' || user?.role === 'SECRETARIO') && (
                  <button
                    type="button"
                    onClick={() => setSelectedEscola(null)}
                    className="dd-btn-secondary h-10 w-10 shrink-0 p-0"
                    aria-label="Voltar para a seleção de escolas"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                )}
                <div className="min-w-0">
                  <h3 className="text-lg font-semibold text-[var(--dd-ink)]">
                    Turmas — {selectedEscola.nome}
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--dd-ink-muted)]">
                    Organize as classes, os turnos e o acesso rápido aos documentos da unidade.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 self-start sm:self-center">
                <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-3.5 py-2 text-center">
                  <span className="block text-[11px] font-medium text-[var(--dd-ink-subtle)]">Total</span>
                  <span className="text-lg font-bold dd-tabular text-[var(--dd-ink)]">
                    {turmasFiltradas.length.toString().padStart(2, '0')}
                  </span>
                </div>
                <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--dd-border)] bg-white p-1">
                  <img
                    src={getEscolaLogo(selectedEscola)}
                    alt={`Logo ${selectedEscola.nome}`}
                    className="max-h-full max-w-full object-contain"
                    onError={(e) => {
                      if (!e.currentTarget.src.endsWith('/semed.png')) {
                        e.currentTarget.src = '/semed.png';
                      }
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="dd-card flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="w-full sm:max-w-xs space-y-1">
              <label htmlFor="busca-turma-unidade" className="block text-xs font-medium text-[var(--dd-ink-muted)]">
                Buscar turma
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
                <input
                  id="busca-turma-unidade"
                  type="text"
                  value={buscaTurma}
                  onChange={(e) => setBuscaTurma(e.target.value)}
                  placeholder="Ex: 1º Ano A"
                  className="dd-input h-10 pl-9 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportTurmas}
                disabled={turmasFiltradas.length === 0}
                className="dd-btn-secondary h-10 gap-2 px-3.5 text-xs"
                title="Exportar turmas desta escola para CSV"
              >
                <Download className="h-4 w-4 text-[var(--dd-success)]" />
                Exportar CSV
              </button>
              <button
                type="button"
                onClick={() => setIsImportModalOpen(true)}
                className="dd-btn-secondary h-10 gap-2 px-3.5 text-xs"
                title="Importar turmas para esta escola via CSV ou TXT"
              >
                <Upload className="h-4 w-4 text-[var(--dd-primary)]" />
                Importar TXT / Planilha
              </button>

              {(user?.role === 'ADMIN' || user?.role === 'GESTOR' || user?.role === 'SECRETARIO') && (
                <button
                  type="button"
                  onClick={() => {
                    setTurmaParaEditar(null);
                    setIsNovaTurmaModalOpen(true);
                  }}
                  className="dd-btn-primary h-10 px-5 text-sm"
                >
                  Adicionar turma
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <div>
        {!selectedEscola ? (
          escolas.length === 0 ? (
            <EmptyPanel
              icon={<Building2 className="h-5 w-5" />}
              title="Nenhuma escola ativa"
              description="Cadastre ou ative uma unidade escolar para gerenciar suas turmas."
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {escolas.filter(e => e.nome.toLowerCase().includes(buscaTurma.toLowerCase())).map((escola) => (
                <button
                  type="button"
                  key={escola.id}
                  onClick={() => setSelectedEscola(escola)}
                  className="dd-card dd-card-interactive group flex flex-col justify-between p-5 text-left"
                >
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] transition-colors duration-200 group-hover:bg-[var(--dd-primary-solid)] group-hover:text-[var(--dd-primary-fg)]">
                      <Building2 className="h-5 w-5" />
                    </div>
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--dd-border)] bg-white p-1">
                      <img
                        src={getEscolaLogo(escola)}
                        alt={`Logo ${escola.nome}`}
                        className="max-h-full max-w-full object-contain"
                        onError={(e) => {
                          if (!e.currentTarget.src.endsWith('/semed.png')) {
                            e.currentTarget.src = '/semed.png';
                          }
                        }}
                      />
                    </div>
                  </div>

                  <h4 className="mb-4 text-base font-semibold leading-snug text-[var(--dd-ink)] transition-colors group-hover:text-[var(--dd-primary)]">
                    {escola.nome}
                  </h4>

                  <div className="mt-auto flex items-center justify-between border-t border-[var(--dd-border)] pt-3">
                    <div>
                      <span className="block text-[11px] font-medium text-[var(--dd-ink-subtle)]">Turmas</span>
                      <span className="text-xl font-bold dd-tabular text-[var(--dd-ink)]">
                        {(escola.turmasCount || 0).toString().padStart(2, '0')}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[var(--dd-surface-alt)] p-2 text-[var(--dd-ink-muted)] transition-colors group-hover:bg-[var(--dd-primary-soft)] group-hover:text-[var(--dd-primary)]">
                      <ChevronRight className="h-4 w-4" />
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )
        ) : (
          <div className="space-y-8">
            {turnosOrdenados.length > 0 ? (
              turnosOrdenados.map((turno) => (
                <div key={turno} className="space-y-4">
                  <div className="flex items-center gap-3">
                    <h4 className="rounded-lg bg-[var(--dd-primary-soft)] px-3 py-1 text-xs font-semibold text-[var(--dd-primary)]">
                      Turno: {turno}
                    </h4>
                    <div className="h-px flex-1 bg-[var(--dd-border)]" />
                    <span className="text-xs font-semibold dd-tabular text-[var(--dd-ink-subtle)]">
                      {turmasPorTurno[turno].length} {turmasPorTurno[turno].length === 1 ? 'turma' : 'turmas'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {turmasPorTurno[turno].map((turma) => (
                      <div
                        key={turma.id}
                        className="dd-card dd-card-interactive group flex flex-col p-5"
                      >
                        <div className="mb-4 flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--dd-primary-soft)] text-base font-bold text-[var(--dd-primary)]">
                              {turma.nome.charAt(0)}
                            </div>
                            <h5 className="truncate text-lg font-semibold tracking-tight text-[var(--dd-ink)]">
                              {turma.nome}
                            </h5>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleEditTurma(turma)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-primary-soft)] hover:text-[var(--dd-primary)]"
                              title="Editar turma"
                              aria-label={`Editar turma ${turma.nome}`}
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setTurmaParaExcluir(turma)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-danger-soft)] hover:text-[var(--dd-danger)]"
                              title="Excluir turma"
                              aria-label={`Excluir turma ${turma.nome}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        <div className="mb-4 space-y-2 text-xs text-[var(--dd-ink-muted)]">
                          <div className="flex items-center gap-2">
                            <Users className="h-4 w-4 text-[var(--dd-ink-subtle)]" />
                            <span className="font-medium text-[var(--dd-ink)]">{turma.turno}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <GraduationCap className="h-4 w-4 text-[var(--dd-ink-subtle)]" />
                            <span>Ano letivo: <strong className="dd-tabular text-[var(--dd-ink)]">{turma.ano_letivo}</strong></span>
                          </div>
                        </div>

                        {(user?.role && ((BOLETIM_ROLES as readonly string[]).includes(user.role) || (REPORT_ROLES as readonly string[]).includes(user.role))) && (
                          <div className="mt-auto flex w-full flex-col gap-1.5 border-t border-[var(--dd-border)] pt-3">
                            {(BOLETIM_ROLES as readonly string[]).includes(user.role) && (
                              <button
                                type="button"
                                onClick={() => navigate(`/relatorio-boletins?turmaId=${turma.id}`)}
                                className="group/btn flex w-full cursor-pointer items-center justify-between py-1 text-xs font-semibold text-[var(--dd-ink)] transition-colors hover:text-[var(--dd-primary)]"
                                title="Emitir e imprimir boletins desta turma"
                              >
                                <span className="flex items-center gap-2">
                                  <Printer className="h-4 w-4 text-[var(--dd-primary)]" />
                                  Boletins escolares
                                </span>
                                <ChevronRight className="h-3.5 w-3.5 text-[var(--dd-ink-subtle)] transition-transform group-hover/btn:translate-x-0.5" />
                              </button>
                            )}

                            {(REPORT_ROLES as readonly string[]).includes(user.role) && (
                              <button
                                type="button"
                                onClick={() => handleAbrirAparatas(turma)}
                                className="group/btn flex w-full cursor-pointer items-center justify-between py-1 text-xs font-semibold text-[var(--dd-primary)] transition-colors hover:opacity-80"
                              >
                                <span className="flex items-center gap-2">
                                  <Folder className="h-4 w-4 text-[var(--dd-primary)]" />
                                  Gerenciar Aparatas
                                </span>
                                <ChevronRight className="h-3.5 w-3.5 text-[var(--dd-ink-subtle)] transition-transform group-hover/btn:translate-x-0.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))
            ) : (
              <EmptyPanel
                icon={<Users className="h-5 w-5" />}
                title="Nenhuma turma encontrada"
                description="Cadastre uma nova turma nesta unidade ou ajuste o termo de busca."
              />
            )}
          </div>
        )}
      </div>

      <NovaTurmaModal
        isOpen={isNovaTurmaModalOpen}
        onClose={() => {
          setIsNovaTurmaModalOpen(false);
          setTurmaParaEditar(null);
        }}
        onSave={(data) => {
          handleSaveTurma(data);
          fetchEscolas(); // Atualiza a contagem nos cards se necessário em background
        }}
        turmaParaEditar={turmaParaEditar}
        fixedEscolaId={selectedEscola?.id}
      />

      <ConfirmActionModal
        isOpen={!!turmaParaExcluir}
        onClose={() => setTurmaParaExcluir(null)}
        onConfirm={confirmDeleteTurma}
        title="Excluir Turma"
        message={
          <>
            Tem certeza que deseja excluir a turma <strong>{turmaParaExcluir?.nome}</strong> da escola <strong>{turmaParaExcluir?.escolas?.nome || 'N/A'}</strong>? Esta ação não pode ser desfeita.
          </>
        }
      />

      <ImportCsvModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        title={selectedEscola ? `Importação de Turmas — ${selectedEscola.nome}` : "Importação de Turmas em Lote"}
        subtitle="Importe turmas escolares a partir de arquivo Excel (.csv) ou texto tabulado"
        templateFileName={selectedEscola ? `modelo_importacao_turmas_${selectedEscola.nome.replace(/\s+/g, '_')}.csv` : "modelo_importacao_turmas.csv"}
        templateCsvContent={getTurmasTemplateCsv()}
        parseFn={parseTurmas}
        onSave={handleSaveImportTurmas}
        previewColumns={turmaPreviewColumns}
        entityNamePlural="turmas"
      />
    </div>
  );
}
