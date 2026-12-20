import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, Plus } from 'lucide-react';
import { useToast } from '../../components/common/Toast';
import { EmptyPanel, Skeleton, StatusBadge } from '../../components/ui/UIPrimitives';
import { criarNovaVersaoRegra, listarRegrasAvaliacao } from '../../services/regrasAvaliacaoAdminService';
import type { CatalogosPedagogicosCompletos } from '../../services/catalogosPedagogicosService';
import {
  REGRAS_PADRAO_FALLBACK,
  type RegraAvaliacao,
  type TipoAvaliacaoEnsino,
  type TipoPeriodoEnsino,
} from '../../utils/regrasEnsino';

interface SubTabRegrasAvaliacaoProps {
  redeId: string;
  catalogos: CatalogosPedagogicosCompletos;
}

export default function SubTabRegrasAvaliacao({ redeId, catalogos }: SubTabRegrasAvaliacaoProps) {
  const { showError, showSuccess } = useToast();
  const [regras, setRegras] = useState<RegraAvaliacao[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [etapaId, setEtapaId] = useState('FUNDAMENTAL_I');
  const [modalidadeId, setModalidadeId] = useState('REGULAR');
  const [tipoPeriodo, setTipoPeriodo] = useState<TipoPeriodoEnsino>('BIMESTRAL');
  const [tipoAvaliacao, setTipoAvaliacao] = useState<TipoAvaliacaoEnsino>('NOTA');
  const [mediaAprovacao, setMediaAprovacao] = useState('60');
  const [escalaMaxima, setEscalaMaxima] = useState('100');
  const [frequenciaMinima, setFrequenciaMinima] = useState('75');
  const [aprovacaoPorCiclo, setAprovacaoPorCiclo] = useState(false);

  const etapaNomeMap = useMemo(
    () => new Map(catalogos.etapas.map((e) => [e.id, e.nome])),
    [catalogos.etapas],
  );
  const modNomeMap = useMemo(
    () => new Map(catalogos.modalidades.map((m) => [m.id, m.nome])),
    [catalogos.modalidades],
  );

  useEffect(() => {
    let cancelled = false;
    async function carregar() {
      setLoading(true);
      try {
        const list = await listarRegrasAvaliacao({ redeId: redeId || null });
        if (!cancelled) {
          setRegras(list.length > 0 ? list : REGRAS_PADRAO_FALLBACK);
        }
      } catch (err) {
        if (!cancelled) {
          showError(err instanceof Error ? err.message : 'Erro ao carregar regras de avaliação.');
          setRegras(REGRAS_PADRAO_FALLBACK);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void carregar();
    return () => {
      cancelled = true;
    };
  }, [redeId, showError]);

  const handleCriarVersao = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const existentes = regras.filter(
        (r) => r.etapa_id === etapaId && r.modalidade_id === modalidadeId && (r.rede_id || null) === (redeId || null),
      );
      const proximaVersao = existentes.reduce((max, r) => Math.max(max, r.versao ?? 1), 0) + 1;
      const prefixo = redeId ? `REDE_${redeId.slice(0, 6).toUpperCase()}` : 'GLOBAL';
      const id = `${prefixo}_${etapaId}_${modalidadeId}_V${proximaVersao}`;

      const nova = await criarNovaVersaoRegra({
        id,
        rede_id: redeId || null,
        etapa_id: etapaId,
        modalidade_id: modalidadeId,
        tipo_periodo: tipoPeriodo,
        tipo_avaliacao: tipoAvaliacao,
        limites_periodo: {},
        media_aprovacao: Number(mediaAprovacao) || 0,
        escala_maxima: Number(escalaMaxima) || null,
        frequencia_minima: Number(frequenciaMinima) || 0,
        permite_retencao: tipoAvaliacao !== 'PARECER',
        permite_recuperacao: tipoAvaliacao !== 'PARECER' && tipoAvaliacao !== 'CONCEITO',
        aprovacao_por_ciclo: aprovacaoPorCiclo,
        versao: proximaVersao,
        ativa: true,
      });
      setRegras((prev) => [nova, ...prev]);
      showSuccess(`Regra ${nova.id} (v${nova.versao}) criada.`);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Não foi possível criar a nova versão da regra.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <form onSubmit={handleCriarVersao} className="dd-card space-y-4 p-4">
        <h4 className="text-sm font-semibold text-[var(--dd-ink)]">
          Nova versão de regra de avaliação {redeId ? '(escopo da rede)' : '(padrão global)'}
        </h4>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <select value={etapaId} onChange={(e) => setEtapaId(e.target.value)} className="dd-select h-9 text-sm" aria-label="Etapa da regra">
            {catalogos.etapas.map((et) => (
              <option key={et.id} value={et.id}>{et.nome}</option>
            ))}
          </select>
          <select value={modalidadeId} onChange={(e) => setModalidadeId(e.target.value)} className="dd-select h-9 text-sm" aria-label="Modalidade da regra">
            {catalogos.modalidades.map((m) => (
              <option key={m.id} value={m.id}>{m.nome}</option>
            ))}
          </select>
          <select value={tipoPeriodo} onChange={(e) => setTipoPeriodo(e.target.value as TipoPeriodoEnsino)} className="dd-select h-9 text-sm" aria-label="Periodicidade">
            <option value="BIMESTRAL">Bimestral</option>
            <option value="TRIMESTRAL">Trimestral</option>
            <option value="SEMESTRAL">Semestral</option>
            <option value="ANUAL">Anual</option>
          </select>
          <select value={tipoAvaliacao} onChange={(e) => setTipoAvaliacao(e.target.value as TipoAvaliacaoEnsino)} className="dd-select h-9 text-sm" aria-label="Tipo de avaliação">
            <option value="NOTA">Nota</option>
            <option value="CONCEITO">Conceito</option>
            <option value="PARECER">Parecer descritivo</option>
            <option value="MISTA">Mista</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <input type="number" step="0.1" min="0" value={mediaAprovacao} onChange={(e) => setMediaAprovacao(e.target.value)} placeholder="Média" className="dd-input h-9 w-28 text-sm dd-tabular" aria-label="Média de aprovação" />
            <input type="number" step="0.1" min="0" value={escalaMaxima} onChange={(e) => setEscalaMaxima(e.target.value)} placeholder="Escala máx." className="dd-input h-9 w-28 text-sm dd-tabular" aria-label="Escala máxima" />
            <input type="number" step="1" min="0" max="100" value={frequenciaMinima} onChange={(e) => setFrequenciaMinima(e.target.value)} placeholder="Freq. %" className="dd-input h-9 w-28 text-sm dd-tabular" aria-label="Frequência mínima" />
            <label className="flex items-center gap-2 text-xs text-[var(--dd-ink-muted)]">
              <input type="checkbox" checked={aprovacaoPorCiclo} onChange={(e) => setAprovacaoPorCiclo(e.target.checked)} />
              Aprovação por ciclo
            </label>
          </div>
          <button type="submit" disabled={saving} className="dd-btn-primary h-9 gap-2 px-4 text-xs">
            <Plus className="h-3.5 w-3.5" />
            {saving ? 'Salvando...' : 'Criar versão'}
          </button>
        </div>
      </form>

      {regras.length === 0 ? (
        <EmptyPanel
          icon={<Calculator className="h-5 w-5" />}
          title="Nenhuma regra encontrada"
          description="Não há regras de avaliação configuradas para o escopo selecionado."
        />
      ) : (
        <div className="dd-card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--dd-border)] bg-[var(--dd-surface-alt)] text-xs text-[var(--dd-ink-muted)]">
              <tr>
                <th className="px-4 py-3 font-semibold">Etapa</th>
                <th className="px-4 py-3 font-semibold">Modalidade</th>
                <th className="px-4 py-3 font-semibold">Período</th>
                <th className="px-4 py-3 font-semibold">Avaliação</th>
                <th className="px-4 py-3 font-semibold">Média</th>
                <th className="px-4 py-3 font-semibold">Freq. mín.</th>
                <th className="px-4 py-3 font-semibold">Versão</th>
                <th className="px-4 py-3 font-semibold">Escopo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--dd-border)]">
              {regras.map((regra) => (
                <tr key={regra.id}>
                  <td className="px-4 py-3 font-medium text-[var(--dd-ink)]">
                    {etapaNomeMap.get(regra.etapa_id) || regra.etapa_id}
                  </td>
                  <td className="px-4 py-3 text-[var(--dd-ink-muted)]">
                    {modNomeMap.get(regra.modalidade_id) || regra.modalidade_id}
                  </td>
                  <td className="px-4 py-3 text-xs text-[var(--dd-ink-muted)]">{regra.tipo_periodo}</td>
                  <td className="px-4 py-3 text-xs text-[var(--dd-ink-muted)]">{regra.tipo_avaliacao}</td>
                  <td className="px-4 py-3 dd-tabular text-xs font-medium text-[var(--dd-ink)]">
                    {regra.media_aprovacao}
                  </td>
                  <td className="px-4 py-3 dd-tabular text-xs text-[var(--dd-ink-muted)]">
                    {regra.frequencia_minima}%
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--dd-ink-subtle)]">
                    v{regra.versao ?? 1}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge tone={regra.rede_id ? 'success' : 'neutral'}>
                      {regra.rede_id ? 'Rede' : 'Global'}
                    </StatusBadge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
