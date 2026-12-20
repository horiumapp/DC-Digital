import React, { useEffect, useMemo, useState } from 'react';
import { Building2, Plus, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useToast } from '../../components/common/Toast';
import { EmptyPanel, Skeleton, StatusBadge } from '../../components/ui/UIPrimitives';
import ConfirmActionModal from '../../components/ConfirmActionModal';
import {
  alterarStatusOfertaEscola,
  excluirOfertaEscola,
  listarOfertasEscola,
  salvarOfertaEscola,
  type JornadaOferta,
  type OfertaEscola,
  type OrganizacaoPedagogica,
} from '../../services/ofertasEscolaService';
import type { CatalogosPedagogicosCompletos } from '../../services/catalogosPedagogicosService';

interface EscolaResumo {
  id: string;
  nome: string;
  rede_id?: string | null;
}

interface SubTabOfertasEscolasProps {
  redeId: string;
  catalogos: CatalogosPedagogicosCompletos;
}

export default function SubTabOfertasEscolas({ redeId, catalogos }: SubTabOfertasEscolasProps) {
  const { showError, showSuccess } = useToast();
  const [escolas, setEscolas] = useState<EscolaResumo[]>([]);
  const [escolaId, setEscolaId] = useState('');
  const [ofertas, setOfertas] = useState<OfertaEscola[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [ofertaParaExcluir, setOfertaParaExcluir] = useState<OfertaEscola | null>(null);

  const [etapaId, setEtapaId] = useState('ENSINO_FUNDAMENTAL');
  const [faseId, setFaseId] = useState('FASE_FUND_INICIAIS');
  const [modalidadeId, setModalidadeId] = useState('REGULAR');
  const [jornada, setJornada] = useState<JornadaOferta>('PARCIAL');
  const [organizacao, setOrganizacao] = useState<OrganizacaoPedagogica>('SERIADA');
  const [permiteMultisseriada, setPermiteMultisseriada] = useState(false);
  const [alternancia, setAlternancia] = useState(false);
  const [calendarioDiferenciado, setCalendarioDiferenciado] = useState(false);

  const etapaNomeMap = useMemo(
    () => new Map(catalogos.etapas.map((e) => [e.id, e.nome])),
    [catalogos.etapas],
  );
  const faseNomeMap = useMemo(
    () => new Map(catalogos.fases.map((f) => [f.id, f.nome])),
    [catalogos.fases],
  );
  const modNomeMap = useMemo(
    () => new Map(catalogos.modalidades.map((m) => [m.id, m.nome])),
    [catalogos.modalidades],
  );

  const fasesDaEtapa = useMemo(
    () => catalogos.fases.filter((f) => f.etapa_id === etapaId),
    [catalogos.fases, etapaId],
  );

  useEffect(() => {
    let cancelled = false;
    async function carregarEscolas() {
      setLoading(true);
      let query = supabase
        .from('escolas')
        .select('id, nome, rede_id')
        .eq('status', 'Ativa')
        .order('nome');
      if (redeId) {
        query = query.eq('rede_id', redeId);
      }
      const { data, error } = await query;
      if (!cancelled) {
        if (error) {
          showError('Não foi possível carregar as escolas.');
          setEscolas([]);
        } else {
          const list = (data ?? []) as EscolaResumo[];
          setEscolas(list);
          setEscolaId((prev) => (list.some((e) => e.id === prev) ? prev : list[0]?.id || ''));
        }
        setLoading(false);
      }
    }
    void carregarEscolas();
    return () => {
      cancelled = true;
    };
  }, [redeId, showError]);

  useEffect(() => {
    let cancelled = false;
    async function carregarOfertas() {
      if (!escolaId) {
        setOfertas([]);
        return;
      }
      try {
        const list = await listarOfertasEscola({ escolaId });
        if (!cancelled) setOfertas(list);
      } catch (err) {
        if (!cancelled) {
          showError(err instanceof Error ? err.message : 'Erro ao carregar ofertas da escola.');
        }
      }
    }
    void carregarOfertas();
    return () => {
      cancelled = true;
    };
  }, [escolaId, showError]);

  const handleEtapaChange = (novaEtapa: string) => {
    setEtapaId(novaEtapa);
    const fasesDisponiveis = catalogos.fases.filter((f) => f.etapa_id === novaEtapa);
    setFaseId(fasesDisponiveis[0]?.id || '');
  };

  const handleAdicionarOferta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!escolaId) return;
    setSaving(true);
    try {
      const escola = escolas.find((item) => item.id === escolaId);
      const nova = await salvarOfertaEscola({
        rede_id: escola?.rede_id ?? (redeId || null),
        escola_id: escolaId,
        etapa_id: etapaId,
        fase_id: faseId || null,
        modalidade_id: modalidadeId,
        jornada,
        organizacao_pedagogica: organizacao,
        permite_multisseriada: permiteMultisseriada || organizacao === 'MULTISSERIADA',
        alternancia: alternancia || organizacao === 'ALTERNANCIA',
        calendario_diferenciado: calendarioDiferenciado,
        ativa: true,
      });
      setOfertas((prev) => [...prev, nova]);
      showSuccess('Oferta educacional cadastrada com sucesso.');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Não foi possível cadastrar a oferta.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (oferta: OfertaEscola) => {
    try {
      const atualizada = await alterarStatusOfertaEscola(oferta.id, !oferta.ativa);
      setOfertas((prev) => prev.map((o) => (o.id === oferta.id ? atualizada : o)));
      showSuccess(`Oferta ${atualizada.ativa ? 'ativada' : 'desativada'}.`);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Não foi possível alterar o status da oferta.');
    }
  };

  const handleConfirmExcluir = async () => {
    if (!ofertaParaExcluir) return;
    try {
      await excluirOfertaEscola(ofertaParaExcluir.id);
      setOfertas((prev) => prev.filter((o) => o.id !== ofertaParaExcluir.id));
      showSuccess('Oferta removida.');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Não foi possível excluir a oferta.');
    } finally {
      setOfertaParaExcluir(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (escolas.length === 0) {
    return (
      <EmptyPanel
        icon={<Building2 className="h-5 w-5" />}
        title="Nenhuma escola disponível"
        description="Vincule ou cadastre escolas ativas para configurar suas ofertas educacionais."
      />
    );
  }

  return (
    <div className="space-y-5">
      <form onSubmit={handleAdicionarOferta} className="dd-card space-y-4 p-4">
        <h4 className="text-sm font-semibold text-[var(--dd-ink)]">
          Adicionar oferta educacional à escola
        </h4>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-1">
            <label htmlFor="oferta-escola" className="text-xs font-medium text-[var(--dd-ink-muted)]">Escola</label>
            <select
              id="oferta-escola"
              value={escolaId}
              onChange={(e) => setEscolaId(e.target.value)}
              className="dd-select h-9 text-sm"
            >
              {escolas.map((esc) => (
                <option key={esc.id} value={esc.id}>{esc.nome}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="oferta-etapa" className="text-xs font-medium text-[var(--dd-ink-muted)]">Etapa</label>
            <select
              id="oferta-etapa"
              value={etapaId}
              onChange={(e) => handleEtapaChange(e.target.value)}
              className="dd-select h-9 text-sm"
            >
              {catalogos.etapas.map((et) => (
                <option key={et.id} value={et.id}>{et.nome}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="oferta-fase" className="text-xs font-medium text-[var(--dd-ink-muted)]">Fase</label>
            <select
              id="oferta-fase"
              value={faseId}
              onChange={(e) => setFaseId(e.target.value)}
              className="dd-select h-9 text-sm"
            >
              <option value="">Todas / Não se aplica</option>
              {fasesDaEtapa.map((f) => (
                <option key={f.id} value={f.id}>{f.nome}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="oferta-modalidade" className="text-xs font-medium text-[var(--dd-ink-muted)]">Modalidade</label>
            <select
              id="oferta-modalidade"
              value={modalidadeId}
              onChange={(e) => setModalidadeId(e.target.value)}
              className="dd-select h-9 text-sm"
            >
              {catalogos.modalidades.map((m) => (
                <option key={m.id} value={m.id}>{m.nome}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-1">
            <label htmlFor="oferta-jornada" className="text-xs font-medium text-[var(--dd-ink-muted)]">Jornada</label>
            <select
              id="oferta-jornada"
              value={jornada}
              onChange={(e) => setJornada(e.target.value as JornadaOferta)}
              className="dd-select h-9 text-sm"
            >
              <option value="PARCIAL">Parcial</option>
              <option value="INTEGRAL">Integral</option>
              <option value="MISTA">Mista</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="oferta-org" className="text-xs font-medium text-[var(--dd-ink-muted)]">Organização pedagógica</label>
            <select
              id="oferta-org"
              value={organizacao}
              onChange={(e) => setOrganizacao(e.target.value as OrganizacaoPedagogica)}
              className="dd-select h-9 text-sm"
            >
              <option value="SERIADA">Seriada</option>
              <option value="MULTISSERIADA">Multisseriada</option>
              <option value="CICLOS">Por ciclos</option>
              <option value="ALTERNANCIA">Alternância</option>
              <option value="EJA">EJA</option>
            </select>
          </div>

          <label className="flex items-center gap-2 self-end rounded-lg border border-[var(--dd-border)] px-3 py-2 text-xs text-[var(--dd-ink)]">
            <input
              type="checkbox"
              checked={permiteMultisseriada}
              onChange={(e) => setPermiteMultisseriada(e.target.checked)}
            />
            Permite multisseriada
          </label>

          <label className="flex items-center gap-2 self-end rounded-lg border border-[var(--dd-border)] px-3 py-2 text-xs text-[var(--dd-ink)]">
            <input
              type="checkbox"
              checked={calendarioDiferenciado}
              onChange={(e) => setCalendarioDiferenciado(e.target.checked)}
            />
            Calendário diferenciado
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="flex items-center gap-2 text-xs text-[var(--dd-ink-muted)]">
            <input
              type="checkbox"
              checked={alternancia}
              onChange={(e) => setAlternancia(e.target.checked)}
            />
            Regime de alternância (campo / indígena / ribeirinha)
          </label>
          <button type="submit" disabled={saving || !escolaId} className="dd-btn-primary h-9 gap-2 px-4 text-xs">
            <Plus className="h-3.5 w-3.5" />
            {saving ? 'Salvando...' : 'Adicionar oferta'}
          </button>
        </div>
      </form>

      {ofertas.length === 0 ? (
        <EmptyPanel
          icon={<Building2 className="h-5 w-5" />}
          title="Nenhuma oferta cadastrada"
          description="Adicione acima as etapas, fases e modalidades autorizadas para esta escola."
        />
      ) : (
        <div className="dd-card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--dd-border)] bg-[var(--dd-surface-alt)] text-xs text-[var(--dd-ink-muted)]">
              <tr>
                <th className="px-4 py-3 font-semibold">Etapa</th>
                <th className="px-4 py-3 font-semibold">Fase</th>
                <th className="px-4 py-3 font-semibold">Modalidade</th>
                <th className="px-4 py-3 font-semibold">Jornada</th>
                <th className="px-4 py-3 font-semibold">Organização</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dd-border)]">
              {ofertas.map((oferta) => (
                <tr key={oferta.id}>
                  <td className="px-4 py-3 font-medium text-[var(--dd-ink)]">
                    {etapaNomeMap.get(oferta.etapa_id) || oferta.etapa_id}
                  </td>
                  <td className="px-4 py-3 text-[var(--dd-ink-muted)]">
                    {oferta.fase_id ? (faseNomeMap.get(oferta.fase_id) || oferta.fase_id) : '—'}
                  </td>
                  <td className="px-4 py-3 text-[var(--dd-ink-muted)]">
                    {modNomeMap.get(oferta.modalidade_id) || oferta.modalidade_id}
                  </td>
                  <td className="px-4 py-3 text-xs text-[var(--dd-ink-muted)]">{oferta.jornada}</td>
                  <td className="px-4 py-3 text-xs text-[var(--dd-ink-muted)]">
                    {oferta.organizacao_pedagogica}
                    {oferta.permite_multisseriada ? ' • Multisseriada' : ''}
                    {oferta.calendario_diferenciado ? ' • Cal. Dif.' : ''}
                  </td>
                  <td className="px-4 py-3">
                    <button type="button" onClick={() => void handleToggleStatus(oferta)}>
                      <StatusBadge tone={oferta.ativa ? 'success' : 'neutral'}>
                        {oferta.ativa ? 'Ativa' : 'Inativa'}
                      </StatusBadge>
                    </button>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => setOfertaParaExcluir(oferta)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--dd-ink-muted)] transition-colors hover:bg-[var(--dd-danger-soft)] hover:text-[var(--dd-danger)]"
                      aria-label="Excluir oferta"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmActionModal
        isOpen={Boolean(ofertaParaExcluir)}
        onClose={() => setOfertaParaExcluir(null)}
        onConfirm={handleConfirmExcluir}
        title="Excluir oferta escolar"
        message="Tem certeza que deseja remover esta oferta educacional da escola?"
      />
    </div>
  );
}
