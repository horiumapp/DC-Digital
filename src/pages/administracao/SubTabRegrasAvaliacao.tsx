import React, { useEffect, useMemo, useState } from 'react';
import { Calculator } from 'lucide-react';
import { useToast } from '../../components/common/Toast';
import { EmptyPanel, Skeleton, StatusBadge } from '../../components/ui/UIPrimitives';
import { listarRegrasAvaliacao } from '../../services/regrasAvaliacaoAdminService';
import type { CatalogosPedagogicosCompletos } from '../../services/catalogosPedagogicosService';
import { REGRAS_PADRAO_FALLBACK, type RegraAvaliacao } from '../../utils/regrasEnsino';

interface SubTabRegrasAvaliacaoProps {
  redeId: string;
  catalogos: CatalogosPedagogicosCompletos;
}

export default function SubTabRegrasAvaliacao({ redeId, catalogos }: SubTabRegrasAvaliacaoProps) {
  const { showError } = useToast();
  const [regras, setRegras] = useState<RegraAvaliacao[]>([]);
  const [loading, setLoading] = useState(true);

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

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (regras.length === 0) {
    return (
      <EmptyPanel
        icon={<Calculator className="h-5 w-5" />}
        title="Nenhuma regra encontrada"
        description="Não há regras de avaliação configuradas para o escopo selecionado."
      />
    );
  }

  return (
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
  );
}
