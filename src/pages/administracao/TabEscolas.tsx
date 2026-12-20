import React, { useState, useEffect } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../lib/supabase';
import { Search, Plus, Edit2, Trash2, Building2, MapPin, User, UserCheck, Download, Upload } from 'lucide-react';
import NovaEscolaModal from '../../components/NovaEscolaModal';
import ConfirmActionModal from '../../components/ConfirmActionModal';
import EscolaDetalhes from './EscolaDetalhes';
import ImportCsvModal, { type PreviewColumn } from '../../components/common/ImportCsvModal';
import {
  exportEscolasToCsv,
  getEscolaTemplateCsv,
  parseEscolasCsv,
  downloadCsvFile
} from '../../utils/csvImportExport';

import { useToast } from '../../components/common/Toast';
import { getEscolaLogo } from '../../utils/escolaUtils';
import { translateSupabaseError } from '../../utils/supabaseErrors';
import { EmptyPanel, Skeleton, StatusBadge } from '../../components/ui/UIPrimitives';

export interface EscolaRow {
  id: string;
  nome: string;
  distrito?: string;
  inep?: string;
  diretor?: string;
  secretario?: string;
  status?: string;
  logo_url?: string;
}

export interface EscolaFormData {
  nome: string;
  localizacao?: string;
  inep?: string;
  gestor?: string;
  secretario?: string;
  ativo?: boolean;
  logo_url?: string;
}

export interface TabEscolasProps {
  redeId?: string;
}

export default function TabEscolas({ redeId }: TabEscolasProps = {}) {
  const { user: _user } = useAuth();
  const { showError, showSuccess, showWarning } = useToast();
  const [buscaEscola, setBuscaEscola] = useState('');
  const [isNovaEscolaModalOpen, setIsNovaEscolaModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [escolaParaEditar, setEscolaParaEditar] = useState<EscolaRow & EscolaFormData | null>(null);
  const [escolaParaExcluir, setEscolaParaExcluir] = useState<EscolaRow | null>(null);
  const [escolaParaAlterarStatus, setEscolaParaAlterarStatus] = useState<EscolaRow | null>(null);
  const [alterandoStatus, setAlterandoStatus] = useState(false);
  const [escolaSelecionada, setEscolaSelecionada] = useState<EscolaRow | null>(null);

  const [escolas, setEscolas] = useState<EscolaRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setEscolaSelecionada(null);
    fetchEscolas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [redeId]);

  async function fetchEscolas() {
    setLoading(true);
    let query = supabase
      .from('escolas')
      .select('id, nome, distrito, inep, diretor, secretario, status, logo_url, rede_id')
      .order('nome');
    if (redeId) {
      query = query.eq('rede_id', redeId);
    }
    const { data, error } = await query;

    if (!error && data) {
      setEscolas(data);
    }
    setLoading(false);
  };

  const handleSaveEscola = async (novaEscola: EscolaFormData) => {
    const status = novaEscola.ativo ? 'Ativa' : 'Inativa';
    const escolaId = escolaParaEditar?.id;

    if (escolaId) {
      const { error } = await supabase
        .from('escolas')
        .update({
          nome: novaEscola.nome,
          distrito: novaEscola.localizacao,
          inep: novaEscola.inep,
          diretor: novaEscola.gestor || null,
          secretario: novaEscola.secretario || null,
          status,
          logo_url: novaEscola.logo_url
        })
        .eq('id', escolaId);

      if (error) {
        console.error("Erro ao atualizar:", error);
        showError(translateSupabaseError(error));
        throw error;
      }

      // Atualiza a lista imediatamente (status + posição) sem esperar o refetch
      setEscolas((prev) =>
        prev.map((e) =>
          e.id === escolaId
            ? {
                ...e,
                nome: novaEscola.nome,
                distrito: novaEscola.localizacao,
                inep: novaEscola.inep,
                diretor: novaEscola.gestor || undefined,
                secretario: novaEscola.secretario || undefined,
                status,
                logo_url: novaEscola.logo_url
              }
            : e
        )
      );
      setEscolaParaEditar(null);
      setIsNovaEscolaModalOpen(false);
      void fetchEscolas();
    } else {
      const { error } = await supabase
        .from('escolas')
        .insert([{
          nome: novaEscola.nome,
          distrito: novaEscola.localizacao,
          inep: novaEscola.inep,
          diretor: novaEscola.gestor || null,
          secretario: novaEscola.secretario || null,
          status,
          logo_url: novaEscola.logo_url,
          ...(redeId ? { rede_id: redeId } : {}),
        }]);

      if (error) {
        console.error("Erro ao inserir:", error);
        showError(translateSupabaseError(error));
        throw error;
      }

      setEscolaParaEditar(null);
      setIsNovaEscolaModalOpen(false);
      await fetchEscolas();
    }
  };

  const handleEditEscola = (escola: EscolaRow) => {
    // NovaEscolaModal expects 'localizacao' instead of 'distrito', etc.
    const escolaParaModal = {
      ...escola,
      localizacao: escola.distrito,
      gestor: escola.diretor,
      secretario: escola.secretario,
      ativo: escola.status === 'Ativa',
      logo_url: escola.logo_url
    };
    setEscolaParaEditar(escolaParaModal);
    setIsNovaEscolaModalOpen(true);
  };

  const confirmDeleteEscola = async () => {
    if (escolaParaExcluir) {
      const { error } = await supabase
        .from('escolas')
        .delete()
        .eq('id', escolaParaExcluir.id);

      if (!error) fetchEscolas();
      setEscolaParaExcluir(null);
    }
  };

  const confirmToggleStatus = async () => {
    if (!escolaParaAlterarStatus) return;

    const novoStatus = escolaParaAlterarStatus.status === 'Ativa' ? 'Inativa' : 'Ativa';
    const escolaId = escolaParaAlterarStatus.id;

    setAlterandoStatus(true);
    const { error } = await supabase
      .from('escolas')
      .update({ status: novoStatus })
      .eq('id', escolaId);
    setAlterandoStatus(false);

    if (error) {
      console.error('Erro ao alterar status:', error);
      showError(translateSupabaseError(error));
      return;
    }

    setEscolas((prev) =>
      prev.map((e) => (e.id === escolaId ? { ...e, status: novoStatus } : e))
    );
    setEscolaParaAlterarStatus(null);
    showSuccess(
      novoStatus === 'Inativa'
        ? `Escola "${escolaParaAlterarStatus.nome}" inativada.`
        : `Escola "${escolaParaAlterarStatus.nome}" reativada.`
    );
    void fetchEscolas();
  };

  const handleExportEscolas = () => {
    if (escolas.length === 0) {
      showWarning('Nenhuma escola disponível para exportar.');
      return;
    }
    const csvContent = exportEscolasToCsv(escolas);
    const dateStr = new Date().toISOString().split('T')[0];
    downloadCsvFile(csvContent, `escolas_${dateStr}.csv`);
    showSuccess(`Escolas exportadas com sucesso (${escolas.length} registros)!`);
  };

  const handleSaveImportEscolas = async (items: Array<{
    nome: string;
    distrito?: string;
    inep?: string;
    diretor?: string;
    secretario?: string;
    status: string;
  }>) => {
    const payload = items.map(item => ({
      nome: item.nome,
      distrito: item.distrito || null,
      inep: item.inep || null,
      diretor: item.diretor || null,
      secretario: item.secretario || null,
      status: item.status || 'Ativa',
      ...(redeId ? { rede_id: redeId } : {}),
    }));

    const { error } = await supabase.from('escolas').insert(payload);
    if (error) {
      console.error('Erro ao importar escolas:', error);
      throw new Error(translateSupabaseError(error));
    }
    await fetchEscolas();
  };

  const escolaPreviewColumns: PreviewColumn<{
    nome: string;
    distrito?: string;
    inep?: string;
    diretor?: string;
    secretario?: string;
    status: string;
  }>[] = [
    { header: 'Nome da escola', accessor: (item) => <span className="font-semibold text-[var(--dd-ink)]">{item.nome}</span> },
    { header: 'Distrito / endereço', accessor: (item) => <span className="text-[var(--dd-ink-muted)]">{item.distrito || '—'}</span> },
    { header: 'INEP', accessor: (item) => <span className="font-mono text-xs dd-tabular text-[var(--dd-ink-muted)]">{item.inep || '—'}</span> },
    { header: 'Diretor(a)', accessor: (item) => <span className="text-[var(--dd-ink-muted)]">{item.diretor || '—'}</span> },
    { header: 'Secretário(a)', accessor: (item) => <span className="text-[var(--dd-ink-muted)]">{item.secretario || '—'}</span> },
    {
      header: 'Status',
      accessor: (item) => (
        <StatusBadge tone={item.status === 'Inativa' ? 'danger' : 'success'}>
          {item.status || 'Ativa'}
        </StatusBadge>
      )
    }
  ];

  const escolasFiltradas = escolas
    .filter(e =>
      e.nome.toLowerCase().includes(buscaEscola.toLowerCase()) ||
      (e.inep && e.inep.includes(buscaEscola)) ||
      (e.diretor && e.diretor.toLowerCase().includes(buscaEscola.toLowerCase())) ||
      (e.secretario && e.secretario.toLowerCase().includes(buscaEscola.toLowerCase()))
    )
    .sort((a, b) => {
      const aAtiva = a.status === 'Ativa' ? 0 : 1;
      const bAtiva = b.status === 'Ativa' ? 0 : 1;
      if (aAtiva !== bAtiva) return aAtiva - bAtiva;
      return (a.nome || '').localeCompare(b.nome || '', 'pt-BR', { sensitivity: 'base' });
    });

  if (_user?.role !== 'ADMIN' && _user?.role !== 'GESTOR_SEMEC') return null;

  // Se uma escola está selecionada, mostrar os detalhes dela
  if (escolaSelecionada) {
    return (
      <EscolaDetalhes
        escola={escolaSelecionada}
        onVoltar={() => {
          setEscolaSelecionada(null);
          fetchEscolas();
        }}
        onEscolaAtualizada={() => {
          fetchEscolas();
          // Atualizar os dados da escola selecionada
          const updated = escolas.find(e => e.id === escolaSelecionada.id);
          if (updated) setEscolaSelecionada(updated);
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 border-b border-[var(--dd-border)] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h3 className="text-base font-semibold text-[var(--dd-ink)]">
            Gerenciamento de escolas
          </h3>
          <p className="mt-0.5 text-xs text-[var(--dd-ink-muted)]">
            Administre as unidades escolares do município e suas equipes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-60">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
            <input
              type="text"
              value={buscaEscola}
              onChange={(e) => setBuscaEscola(e.target.value)}
              placeholder="Nome, INEP ou diretor..."
              className="dd-input h-9 pl-9 text-sm"
            />
          </div>
          <button
            type="button"
            onClick={handleExportEscolas}
            disabled={escolas.length === 0}
            className="dd-btn-secondary h-9 gap-2 px-3.5 text-xs"
            title="Exportar escolas cadastradas para CSV"
          >
            <Download className="h-3.5 w-3.5 text-[var(--dd-success)]" />
            Exportar CSV
          </button>
          <button
            type="button"
            onClick={() => setIsImportModalOpen(true)}
            className="dd-btn-secondary h-9 gap-2 px-3.5 text-xs"
            title="Importar escolas em lote via CSV ou TXT"
          >
            <Upload className="h-3.5 w-3.5 text-[var(--dd-primary)]" />
            Importar TXT / Planilha
          </button>
          <button
            type="button"
            onClick={() => {
              setEscolaParaEditar(null);
              setIsNovaEscolaModalOpen(true);
            }}
            className="dd-btn-primary h-9 gap-2 px-4 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            Nova escola
          </button>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="dd-card space-y-4 p-5">
              <div className="flex items-start justify-between">
                <Skeleton className="h-10 w-10 rounded-xl" />
                <Skeleton className="h-12 w-12 rounded-xl" />
              </div>
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-4 w-full" />
            </div>
          ))}
        </div>
      ) : escolasFiltradas.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {escolasFiltradas.map((escola) => {
            const isAtiva = escola.status === 'Ativa';
            return (
              <div
                key={escola.id}
                onClick={() => setEscolaSelecionada(escola)}
                className="dd-card dd-card-interactive group flex cursor-pointer flex-col justify-between p-5 text-left"
              >
                <div>
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] transition-colors duration-200 group-hover:bg-[var(--dd-primary-solid)] group-hover:text-[var(--dd-primary-fg)]">
                      <Building2 className="h-5 w-5" />
                    </div>
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--dd-border)] bg-white p-1">
                      <img
                        src={getEscolaLogo(escola)}
                        alt={escola.nome || 'Logo'}
                        className="max-h-full max-w-full object-contain"
                        onError={(e) => {
                          if (!e.currentTarget.src.endsWith('/semed.png')) {
                            e.currentTarget.src = '/semed.png';
                          }
                        }}
                      />
                    </div>
                  </div>

                  <div className="mb-4">
                    <h4 className="text-base font-semibold leading-snug text-[var(--dd-ink)] transition-colors group-hover:text-[var(--dd-primary)]">
                      {escola.nome}
                    </h4>
                    <div className="mt-1 flex items-center gap-1.5 text-xs text-[var(--dd-ink-subtle)]">
                      <span>INEP</span>
                      <span className="font-mono font-semibold dd-tabular text-[var(--dd-ink-muted)]">
                        {escola.inep || '—'}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2 text-xs text-[var(--dd-ink-muted)]">
                    <div className="flex items-start gap-2">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--dd-ink-subtle)]" />
                      <span className="line-clamp-2 leading-snug">
                        {escola.distrito || 'Endereço não cadastrado'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <User className="h-3.5 w-3.5 shrink-0 text-[var(--dd-ink-subtle)]" />
                      <span className="truncate font-medium text-[var(--dd-ink)]">
                        {escola.diretor || 'Diretor não informado'}
                      </span>
                    </div>
                    {escola.secretario && (
                      <div className="flex items-center gap-2">
                        <UserCheck className="h-3.5 w-3.5 shrink-0 text-[var(--dd-ink-subtle)]" />
                        <span className="truncate">Sec.: {escola.secretario}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--dd-border)] pt-3">
                  <button
                    type="button"
                    title="Clique para alterar o status da escola"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEscolaParaAlterarStatus(escola);
                    }}
                    className="rounded-full transition-opacity hover:opacity-80 focus:outline-none focus:ring-2 focus:ring-[var(--dd-primary)]"
                  >
                    <StatusBadge tone={isAtiva ? 'success' : 'neutral'}>
                      {escola.status || 'Ativa'}
                    </StatusBadge>
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleEditEscola(escola);
                      }}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-surface-alt)] hover:text-[var(--dd-primary)]"
                      title="Editar escola"
                      aria-label={`Editar escola ${escola.nome}`}
                    >
                      <Edit2 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEscolaParaExcluir(escola);
                      }}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-danger-soft)] hover:text-[var(--dd-danger)]"
                      title="Excluir escola"
                      aria-label={`Excluir escola ${escola.nome}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyPanel
          icon={<Building2 className="h-5 w-5" />}
          title="Nenhuma escola encontrada"
          description="Cadastre uma nova unidade escolar ou ajuste os filtros da busca."
        />
      )}

      <NovaEscolaModal
        isOpen={isNovaEscolaModalOpen}
        onClose={() => {
          setIsNovaEscolaModalOpen(false);
          setEscolaParaEditar(null);
        }}
        onSave={handleSaveEscola}
        escolaParaEditar={escolaParaEditar}
      />

      <ConfirmActionModal
        isOpen={!!escolaParaExcluir}
        onClose={() => setEscolaParaExcluir(null)}
        onConfirm={confirmDeleteEscola}
        title="Excluir Escola"
        message={
          <>
            Tem certeza que deseja excluir a escola <strong>{escolaParaExcluir?.nome}</strong>? Esta ação não pode ser desfeita.
          </>
        }
      />

      <ConfirmActionModal
        isOpen={!!escolaParaAlterarStatus}
        onClose={() => !alterandoStatus && setEscolaParaAlterarStatus(null)}
        onConfirm={confirmToggleStatus}
        title={escolaParaAlterarStatus?.status === 'Ativa' ? 'Inativar Escola' : 'Reativar Escola'}
        message={
          escolaParaAlterarStatus?.status === 'Ativa' ? (
            <>
              Deseja inativar a escola <strong>{escolaParaAlterarStatus?.nome}</strong>? Ela passará para o final da lista.
            </>
          ) : (
            <>
              Deseja reativar a escola <strong>{escolaParaAlterarStatus?.nome}</strong>?
            </>
          )
        }
        confirmLabel={escolaParaAlterarStatus?.status === 'Ativa' ? 'Sim, inativar' : 'Sim, reativar'}
        variant="warning"
        loading={alterandoStatus}
      />

      <ImportCsvModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        title="Importação de Escolas em Lote"
        subtitle="Importe dados cadastrais de escolas a partir de arquivo Excel (.csv) ou texto tabulado"
        templateFileName="modelo_importacao_escolas.csv"
        templateCsvContent={getEscolaTemplateCsv()}
        parseFn={parseEscolasCsv}
        onSave={handleSaveImportEscolas}
        previewColumns={escolaPreviewColumns}
        entityNamePlural="escolas"
      />
    </div>
  );
}
