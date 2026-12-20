import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Building2, Calculator, CalendarDays, CheckCircle2, HeartHandshake, Layers, ListTree, Search, SlidersHorizontal } from 'lucide-react';
import SubTabOfertasEscolas from './SubTabOfertasEscolas';
import SubTabRegrasAvaliacao from './SubTabRegrasAvaliacao';
import SubTabAtendimentosAee from './SubTabAtendimentosAee';
import TabCalendario from './TabCalendario';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../components/common/Toast';
import { EmptyPanel, Skeleton, StatusBadge } from '../../components/ui/UIPrimitives';
import {
  carregarCatalogosPedagogicos,
  type CatalogosPedagogicosCompletos,
} from '../../services/catalogosPedagogicosService';
import {
  listarRedesEnsino,
  type RedeEnsino,
} from '../../services/redesEnsinoService';
import {
  definirEtapaDaRede,
  definirModalidadeDaRede,
  listarEtapasDaRede,
  listarModalidadesDaRede,
  type RedeEtapaConfig,
  type RedeModalidadeConfig,
} from '../../services/redePedagogiaService';
import {
  ETAPAS_PADRAO_FALLBACK,
  FASES_PADRAO_FALLBACK,
  MODALIDADES_PADRAO_FALLBACK,
  SERIES_PADRAO_FALLBACK,
} from '../../utils/regrasEnsino';

type SubTabId = 'etapas' | 'modalidades' | 'fases' | 'series' | 'ofertas' | 'regras' | 'aee' | 'organizacao';

interface TabConfiguracoesPedagogicasProps {
  redeIdInicial?: string;
}

export default function TabConfiguracoesPedagogicas({ redeIdInicial }: TabConfiguracoesPedagogicasProps = {}) {
  const { user } = useAuth();
  const { showError, showSuccess } = useToast();
  const isAdmin = user?.role === 'ADMIN';
  const isSemec = user?.role === 'GESTOR_SEMEC';
  const podeConfigurarRede = isAdmin || isSemec;

  const [subTab, setSubTab] = useState<SubTabId>('etapas');
  const [busca, setBusca] = useState('');
  const [filtroEtapa, setFiltroEtapa] = useState('');
  const [filtroFase, setFiltroFase] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  const [redes, setRedes] = useState<RedeEnsino[]>([]);
  const [redeSelecionadaId, setRedeSelecionadaId] = useState<string>(redeIdInicial || user?.rede_id || '');

  useEffect(() => {
    if (isAdmin && redeIdInicial !== undefined) {
      setRedeSelecionadaId(redeIdInicial);
    }
  }, [isAdmin, redeIdInicial]);
  const [catalogos, setCatalogos] = useState<CatalogosPedagogicosCompletos>({
    etapas: ETAPAS_PADRAO_FALLBACK,
    fases: FASES_PADRAO_FALLBACK,
    series: SERIES_PADRAO_FALLBACK,
    modalidades: MODALIDADES_PADRAO_FALLBACK,
  });
  const [etapasRede, setEtapasRede] = useState<RedeEtapaConfig[]>([]);
  const [modalidadesRede, setModalidadesRede] = useState<RedeModalidadeConfig[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      setLoading(true);
      try {
        const [cat, redesList] = await Promise.all([
          carregarCatalogosPedagogicos({ incluirInativos: isAdmin }),
          isAdmin ? listarRedesEnsino() : Promise.resolve([]),
        ]);
        if (cancelled) return;
        setCatalogos(cat);
        setRedes(redesList);

        if (isAdmin && redesList.length > 0 && !redeSelecionadaId) {
          setRedeSelecionadaId(redesList[0].id);
        } else if (!isAdmin && user?.rede_id) {
          setRedeSelecionadaId(user.rede_id);
        }
      } catch (err) {
        if (!cancelled) {
          showError(err instanceof Error ? err.message : 'Erro ao carregar catálogos pedagógicos.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, user?.rede_id]);

  useEffect(() => {
    let cancelled = false;
    async function carregarVinculos() {
      if (!redeSelecionadaId) {
        setEtapasRede([]);
        setModalidadesRede([]);
        return;
      }
      try {
        const [et, mod] = await Promise.all([
          listarEtapasDaRede(redeSelecionadaId),
          listarModalidadesDaRede(redeSelecionadaId),
        ]);
        if (!cancelled) {
          setEtapasRede(et);
          setModalidadesRede(mod);
        }
      } catch (err) {
        if (!cancelled) {
          showError(err instanceof Error ? err.message : 'Erro ao carregar configurações da rede.');
        }
      }
    }
    void carregarVinculos();
    return () => {
      cancelled = true;
    };
  }, [redeSelecionadaId, showError]);

  const etapasHabilitadasMap = useMemo(() => {
    const map = new Map<string, RedeEtapaConfig>();
    for (const item of etapasRede) map.set(item.etapa_id, item);
    return map;
  }, [etapasRede]);

  const modalidadesHabilitadasMap = useMemo(() => {
    const map = new Map<string, RedeModalidadeConfig>();
    for (const item of modalidadesRede) map.set(item.modalidade_id, item);
    return map;
  }, [modalidadesRede]);

  const etapaNomeMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of catalogos.etapas) map.set(e.id, e.nome);
    return map;
  }, [catalogos.etapas]);

  const faseNomeMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of catalogos.fases) map.set(f.id, f.nome);
    return map;
  }, [catalogos.fases]);

  const handleToggleEtapaRede = async (etapaId: string, ordem: number, habilitadaAtual: boolean) => {
    if (!redeSelecionadaId) return;
    setSavingId(etapaId);
    try {
      const saved = await definirEtapaDaRede({
        redeId: redeSelecionadaId,
        etapaId,
        habilitada: !habilitadaAtual,
        ordem,
      });
      setEtapasRede((prev) => {
        const idx = prev.findIndex((item) => item.etapa_id === etapaId);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = saved;
          return copy;
        }
        return [...prev, saved];
      });
      showSuccess(`Etapa ${!habilitadaAtual ? 'habilitada' : 'desabilitada'} na rede.`);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Não foi possível atualizar a etapa.');
    } finally {
      setSavingId(null);
    }
  };

  const handleToggleModalidadeRede = async (modalidadeId: string, habilitadaAtual: boolean) => {
    if (!redeSelecionadaId) return;
    setSavingId(modalidadeId);
    try {
      const saved = await definirModalidadeDaRede({
        redeId: redeSelecionadaId,
        modalidadeId,
        habilitada: !habilitadaAtual,
      });
      setModalidadesRede((prev) => {
        const idx = prev.findIndex((item) => item.modalidade_id === modalidadeId);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = saved;
          return copy;
        }
        return [...prev, saved];
      });
      showSuccess(`Modalidade ${!habilitadaAtual ? 'habilitada' : 'desabilitada'} na rede.`);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Não foi possível atualizar a modalidade.');
    } finally {
      setSavingId(null);
    }
  };

  const termo = busca.trim().toLowerCase();

  const etapasFiltradas = catalogos.etapas.filter(
    (e) =>
      !termo ||
      e.nome.toLowerCase().includes(termo) ||
      e.id.toLowerCase().includes(termo),
  );

  const etapasPrincipais = etapasFiltradas.filter((e) => !e.etapa_pai_id);
  const etapasLegadas = etapasFiltradas.filter((e) => Boolean(e.etapa_pai_id));

  const modalidadesFiltradas = catalogos.modalidades.filter(
    (m) =>
      !termo ||
      m.nome.toLowerCase().includes(termo) ||
      m.id.toLowerCase().includes(termo),
  );

  const etapasHabilitadasIds = useMemo(() => {
    const ids = new Set<string>();
    for (const item of etapasRede) {
      if (item.habilitada) ids.add(item.etapa_id);
    }
    return ids;
  }, [etapasRede]);

  const modalidadesHabilitadasNomes = useMemo(() => {
    const modNome = new Map(catalogos.modalidades.map((m) => [m.id, m.nome]));
    return modalidadesRede
      .filter((m) => m.habilitada)
      .map((m) => modNome.get(m.modalidade_id) || m.modalidade_id);
  }, [modalidadesRede, catalogos.modalidades]);

  const fasesFiltradas = catalogos.fases.filter((f) => {
    const pertenceAEtapaHabilitada =
      !redeSelecionadaId ||
      etapasHabilitadasIds.has(f.etapa_id) ||
      (Boolean(f.codigo_legado) && etapasHabilitadasIds.has(f.codigo_legado!));
    return (
      pertenceAEtapaHabilitada &&
      (!filtroEtapa || f.etapa_id === filtroEtapa) &&
      (!termo || f.nome.toLowerCase().includes(termo) || f.id.toLowerCase().includes(termo))
    );
  });

  const fasesHabilitadasIds = useMemo(() => {
    const ids = new Set<string>();
    for (const f of catalogos.fases) {
      if (
        !redeSelecionadaId ||
        etapasHabilitadasIds.has(f.etapa_id) ||
        (Boolean(f.codigo_legado) && etapasHabilitadasIds.has(f.codigo_legado!))
      ) {
        ids.add(f.id);
      }
    }
    return ids;
  }, [catalogos.fases, redeSelecionadaId, etapasHabilitadasIds]);

  const seriesFiltradas = catalogos.series.filter(
    (s) =>
      (!redeSelecionadaId || etapasHabilitadasIds.has(s.etapa_id) || fasesHabilitadasIds.has(s.fase_id)) &&
      (!filtroEtapa || s.etapa_id === filtroEtapa) &&
      (!filtroFase || s.fase_id === filtroFase) &&
      (!termo || s.nome.toLowerCase().includes(termo) || s.id.toLowerCase().includes(termo)),
  );

  if (!podeConfigurarRede) {
    return (
      <EmptyPanel
        icon={<SlidersHorizontal className="h-5 w-5" />}
        title="Acesso restrito"
        description="Apenas Administrador Geral e Gestor da Rede Municipal podem acessar as configurações pedagógicas."
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 border-b border-[var(--dd-border)] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h3 className="text-base font-semibold text-[var(--dd-ink)]">
            Configurações Pedagógicas
          </h3>
          <p className="mt-0.5 text-xs text-[var(--dd-ink-muted)]">
            {isAdmin
              ? 'Gerencie a habilitação de etapas e modalidades para cada rede municipal e consulte os catálogos nacionais.'
              : 'Habilite as etapas e modalidades efetivamente oferecidas pela sua rede municipal.'}
          </p>
        </div>

        {isAdmin && redes.length > 0 && (
          <div className="w-full sm:w-72">
            <label htmlFor="rede-pedagogia-select" className="mb-1 block text-[11px] font-semibold text-[var(--dd-ink-muted)]">
              Rede municipal
            </label>
            <select
              id="rede-pedagogia-select"
              value={redeSelecionadaId}
              onChange={(e) => setRedeSelecionadaId(e.target.value)}
              className="dd-select h-9 text-sm"
            >
              {redes.map((rede) => (
                <option key={rede.id} value={rede.id}>
                  {rede.nome} ({rede.municipio}/{rede.uf})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Sub-abas */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'etapas' as const, label: 'Etapas de Ensino', icon: Layers },
          { id: 'modalidades' as const, label: 'Modalidades de Ensino', icon: BookOpen },
          { id: 'fases' as const, label: 'Fases de Ensino', icon: ListTree },
          { id: 'series' as const, label: 'Séries e Anos', icon: CheckCircle2 },
          { id: 'ofertas' as const, label: 'Ofertas das Escolas', icon: Building2 },
          { id: 'regras' as const, label: 'Regras de Avaliação', icon: Calculator },
          { id: 'aee' as const, label: 'Atendimentos (AEE)', icon: HeartHandshake },
          { id: 'organizacao' as const, label: 'Organização Letiva', icon: CalendarDays },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setSubTab(id);
              setBusca('');
              setFiltroEtapa('');
              setFiltroFase('');
            }}
            aria-pressed={subTab === id}
            className={
              subTab === id
                ? 'dd-btn-primary h-9 gap-2 px-3.5 text-xs'
                : 'dd-btn-secondary h-9 gap-2 px-3.5 text-xs'
            }
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* Busca e filtros */}
      {subTab !== 'ofertas' && subTab !== 'regras' && subTab !== 'aee' && subTab !== 'organizacao' && (
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--dd-ink-subtle)]" />
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por nome ou código..."
            className="dd-input h-9 pl-9 text-sm"
          />
        </div>

        {(subTab === 'fases' || subTab === 'series') && (
          <select
            value={filtroEtapa}
            onChange={(e) => {
              setFiltroEtapa(e.target.value);
              setFiltroFase('');
            }}
            className="dd-select h-9 w-full text-sm sm:w-56"
            aria-label="Filtrar por etapa"
          >
            <option value="">Todas as etapas</option>
            {catalogos.etapas.map((etapa) => (
              <option key={etapa.id} value={etapa.id}>
                {etapa.nome}
              </option>
            ))}
          </select>
        )}

        {subTab === 'series' && (
          <select
            value={filtroFase}
            onChange={(e) => setFiltroFase(e.target.value)}
            className="dd-select h-9 w-full text-sm sm:w-56"
            aria-label="Filtrar por fase"
          >
            <option value="">Todas as fases</option>
            {catalogos.fases
              .filter((f) => !filtroEtapa || f.etapa_id === filtroEtapa)
              .map((fase) => (
                <option key={fase.id} value={fase.id}>
                  {fase.nome}
                </option>
              ))}
          </select>
        )}
      </div>
      )}

      {!redeSelecionadaId && (subTab === 'etapas' || subTab === 'modalidades') && (
        <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-4 py-3 text-xs text-[var(--dd-ink-muted)]">
          Nenhuma rede municipal vinculada/selecionada ainda. Os catálogos nacionais são exibidos em modo de consulta.
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="dd-card space-y-3 p-4">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-8 w-full" />
            </div>
          ))}
        </div>
      ) : subTab === 'etapas' ? (
        etapasFiltradas.length === 0 ? (
          <EmptyPanel
            icon={<Layers className="h-5 w-5" />}
            title="Nenhuma etapa encontrada"
            description="Ajuste o filtro de busca para localizar uma etapa de ensino."
          />
        ) : (
          <div className="space-y-6">
            {etapasPrincipais.length > 0 && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {etapasPrincipais.map((etapa) => {
                  const vinculo = etapasHabilitadasMap.get(etapa.id);
                  const habilitada = vinculo ? vinculo.habilitada : false;
                  const isSaving = savingId === etapa.id;
                  return (
                    <div key={etapa.id} className="dd-card flex flex-col justify-between gap-3 p-4">
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="text-sm font-semibold text-[var(--dd-ink)]">{etapa.nome}</h4>
                          <StatusBadge tone={habilitada ? 'success' : 'neutral'}>
                            {redeSelecionadaId ? (habilitada ? 'Habilitada' : 'Não habilitada') : 'Catálogo'}
                          </StatusBadge>
                        </div>
                        <p className="font-mono text-[11px] text-[var(--dd-ink-subtle)]">{etapa.id}</p>
                        {etapa.descricao && (
                          <p className="text-xs text-[var(--dd-ink-muted)]">{etapa.descricao}</p>
                        )}
                      </div>

                      {redeSelecionadaId && (
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => void handleToggleEtapaRede(etapa.id, etapa.ordem, habilitada)}
                          className={habilitada ? 'dd-btn-secondary h-8 w-full text-xs' : 'dd-btn-primary h-8 w-full text-xs'}
                        >
                          {isSaving ? 'Salvando...' : habilitada ? 'Desabilitar na rede' : 'Habilitar na rede'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {etapasLegadas.length > 0 && (
              <details className="rounded-2xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] p-4">
                <summary className="cursor-pointer select-none text-xs font-semibold text-[var(--dd-ink-muted)]">
                  Subdivisões legadas — compatibilidade com turmas antigas ({etapasLegadas.length})
                </summary>
                <p className="mt-1.5 mb-3 text-xs text-[var(--dd-ink-subtle)]">
                  Mantidas apenas para preservar vínculos históricos. Para novas configurações, utilize as etapas oficiais acima e gerencie Creche, Pré-escola, Anos Iniciais e Anos Finais na aba <strong>Fases de Ensino</strong>.
                </p>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                  {etapasLegadas.map((etapa) => {
                    const vinculo = etapasHabilitadasMap.get(etapa.id);
                    const habilitada = vinculo ? vinculo.habilitada : false;
                    const isSaving = savingId === etapa.id;
                    return (
                      <div key={etapa.id} className="dd-card flex flex-col justify-between gap-3 p-4">
                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="text-sm font-semibold text-[var(--dd-ink)]">{etapa.nome}</h4>
                            <StatusBadge tone={habilitada ? 'success' : 'neutral'}>
                              {redeSelecionadaId ? (habilitada ? 'Habilitada' : 'Não habilitada') : 'Legado'}
                            </StatusBadge>
                          </div>
                          <p className="font-mono text-[11px] text-[var(--dd-ink-subtle)]">{etapa.id}</p>
                          {etapa.etapa_pai_id && (
                            <p className="text-[11px] text-[var(--dd-ink-muted)]">
                              Subdivisão de: <strong>{etapaNomeMap.get(etapa.etapa_pai_id) || etapa.etapa_pai_id}</strong>
                            </p>
                          )}
                        </div>

                        {redeSelecionadaId && (
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void handleToggleEtapaRede(etapa.id, etapa.ordem, habilitada)}
                            className={habilitada ? 'dd-btn-secondary h-8 w-full text-xs' : 'dd-btn-primary h-8 w-full text-xs'}
                          >
                            {isSaving ? 'Salvando...' : habilitada ? 'Desabilitar na rede' : 'Habilitar na rede'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </details>
            )}
          </div>
        )
      ) : subTab === 'modalidades' ? (
        modalidadesFiltradas.length === 0 ? (
          <EmptyPanel
            icon={<BookOpen className="h-5 w-5" />}
            title="Nenhuma modalidade encontrada"
            description="Ajuste o filtro de busca para localizar uma modalidade de ensino."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {modalidadesFiltradas.map((mod) => {
              const vinculo = modalidadesHabilitadasMap.get(mod.id);
              const habilitada = vinculo ? vinculo.habilitada : false;
              const isSaving = savingId === mod.id;
              return (
                <div key={mod.id} className="dd-card flex flex-col justify-between gap-3 p-4">
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-semibold text-[var(--dd-ink)]">{mod.nome}</h4>
                      <StatusBadge tone={habilitada ? 'success' : 'neutral'}>
                        {redeSelecionadaId ? (habilitada ? 'Habilitada' : 'Não habilitada') : 'Catálogo'}
                      </StatusBadge>
                    </div>
                    <p className="font-mono text-[11px] text-[var(--dd-ink-subtle)]">{mod.id}</p>
                    {mod.descricao && (
                      <p className="text-xs text-[var(--dd-ink-muted)]">{mod.descricao}</p>
                    )}
                  </div>

                  {redeSelecionadaId && (
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void handleToggleModalidadeRede(mod.id, habilitada)}
                      className={habilitada ? 'dd-btn-secondary h-8 w-full text-xs' : 'dd-btn-primary h-8 w-full text-xs'}
                    >
                      {isSaving ? 'Salvando...' : habilitada ? 'Desabilitar na rede' : 'Habilitar na rede'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : subTab === 'fases' ? (
        fasesFiltradas.length === 0 ? (
          <EmptyPanel
            icon={<ListTree className="h-5 w-5" />}
            title={redeSelecionadaId && etapasHabilitadasIds.size === 0 ? 'Nenhuma etapa habilitada na rede' : 'Nenhuma fase encontrada'}
            description={
              redeSelecionadaId && etapasHabilitadasIds.size === 0
                ? 'Habilite ao menos uma etapa na aba Etapas de Ensino para visualizar as fases correspondentes.'
                : 'Ajuste os filtros para visualizar as fases de ensino.'
            }
          />
        ) : (
          <div className="space-y-4">
            {redeSelecionadaId && (
              <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-4 py-3 text-xs text-[var(--dd-ink-muted)]">
                <span className="font-semibold text-[var(--dd-ink)]">Modalidades habilitadas na rede:</span>{' '}
                {modalidadesHabilitadasNomes.length > 0
                  ? modalidadesHabilitadasNomes.join(' • ')
                  : 'Nenhuma modalidade habilitada ainda (configure em Modalidades de Ensino).'}
              </div>
            )}
            <div className="dd-card overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[var(--dd-border)] bg-[var(--dd-surface-alt)] text-xs text-[var(--dd-ink-muted)]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Fase</th>
                    <th className="px-4 py-3 font-semibold">Etapa</th>
                    <th className="px-4 py-3 font-semibold">Modalidades da rede</th>
                    <th className="px-4 py-3 font-semibold">Código</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--dd-border)]">
                  {fasesFiltradas.map((fase) => (
                    <tr key={fase.id}>
                      <td className="px-4 py-3 font-medium text-[var(--dd-ink)]">{fase.nome}</td>
                      <td className="px-4 py-3 text-[var(--dd-ink-muted)]">{etapaNomeMap.get(fase.etapa_id) || fase.etapa_id}</td>
                      <td className="px-4 py-3 text-xs text-[var(--dd-ink-muted)]">
                        {redeSelecionadaId
                          ? (modalidadesHabilitadasNomes.length > 0 ? modalidadesHabilitadasNomes.join(', ') : '—')
                          : 'Todas'}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[var(--dd-ink-subtle)]">{fase.id}</td>
                      <td className="px-4 py-3">
                        <StatusBadge tone={fase.ativa ? 'success' : 'neutral'}>
                          {fase.ativa ? 'Ativa' : 'Inativa'}
                        </StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : subTab === 'ofertas' ? (
        <SubTabOfertasEscolas redeId={redeSelecionadaId} catalogos={catalogos} />
      ) : subTab === 'regras' ? (
        <SubTabRegrasAvaliacao redeId={redeSelecionadaId} catalogos={catalogos} />
      ) : subTab === 'aee' ? (
        <SubTabAtendimentosAee redeId={redeSelecionadaId} />
      ) : subTab === 'organizacao' ? (
        <TabCalendario />
      ) : seriesFiltradas.length === 0 ? (
        <EmptyPanel
          icon={<CheckCircle2 className="h-5 w-5" />}
          title={redeSelecionadaId && etapasHabilitadasIds.size === 0 ? 'Nenhuma etapa habilitada na rede' : 'Nenhuma série/ano encontrado'}
          description={
            redeSelecionadaId && etapasHabilitadasIds.size === 0
              ? 'Habilite ao menos uma etapa na aba Etapas de Ensino para visualizar as séries e anos correspondentes.'
              : 'Ajuste os filtros de etapa, fase ou busca.'
          }
        />
      ) : (
        <div className="space-y-4">
          {redeSelecionadaId && (
            <div className="rounded-xl border border-[var(--dd-border)] bg-[var(--dd-surface-alt)] px-4 py-3 text-xs text-[var(--dd-ink-muted)]">
              <span className="font-semibold text-[var(--dd-ink)]">Modalidades habilitadas na rede:</span>{' '}
              {modalidadesHabilitadasNomes.length > 0
                ? modalidadesHabilitadasNomes.join(' • ')
                : 'Nenhuma modalidade habilitada ainda (configure em Modalidades de Ensino).'}
            </div>
          )}
          <div className="dd-card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--dd-border)] bg-[var(--dd-surface-alt)] text-xs text-[var(--dd-ink-muted)]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Série / Ano</th>
                  <th className="px-4 py-3 font-semibold">Sigla</th>
                  <th className="px-4 py-3 font-semibold">Fase</th>
                  <th className="px-4 py-3 font-semibold">Etapa</th>
                  <th className="px-4 py-3 font-semibold">Modalidades da rede</th>
                  <th className="px-4 py-3 font-semibold">Código</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dd-border)]">
                {seriesFiltradas.map((serie) => (
                  <tr key={serie.id}>
                    <td className="px-4 py-3 font-medium text-[var(--dd-ink)]">{serie.nome}</td>
                    <td className="px-4 py-3 text-xs text-[var(--dd-ink-muted)]">{serie.sigla || '—'}</td>
                    <td className="px-4 py-3 text-[var(--dd-ink-muted)]">{faseNomeMap.get(serie.fase_id) || serie.fase_id}</td>
                    <td className="px-4 py-3 text-[var(--dd-ink-muted)]">{etapaNomeMap.get(serie.etapa_id) || serie.etapa_id}</td>
                    <td className="px-4 py-3 text-xs text-[var(--dd-ink-muted)]">
                      {redeSelecionadaId
                        ? (modalidadesHabilitadasNomes.length > 0 ? modalidadesHabilitadasNomes.join(', ') : '—')
                        : 'Todas'}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[var(--dd-ink-subtle)]">{serie.id}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
