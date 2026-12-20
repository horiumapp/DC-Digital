import { db } from '../lib/db';
import { supabase } from '../lib/supabase';
import {
  ETAPAS_PADRAO_FALLBACK,
  MODALIDADES_PADRAO_FALLBACK,
  REGRAS_PADRAO_FALLBACK,
  type EtapaEnsino,
  type ModalidadeEnsino,
  type RegraAvaliacao,
} from '../utils/regrasEnsino';

export interface CatalogosEnsino {
  etapas: EtapaEnsino[];
  modalidades: ModalidadeEnsino[];
  regras: RegraAvaliacao[];
}

export async function carregarCatalogosEnsino(redeId?: string | null): Promise<CatalogosEnsino> {
  if (typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      let regrasQuery = supabase
        .from('regras_avaliacao')
        .select(
          'id, rede_id, etapa_id, modalidade_id, tipo_periodo, tipo_avaliacao, limites_periodo, media_aprovacao, escala_maxima, frequencia_minima, permite_retencao, permite_recuperacao, aprovacao_por_ciclo, versao, ativa',
        );
      if (redeId) {
        regrasQuery = regrasQuery.or(`rede_id.is.null,rede_id.eq.${redeId}`);
      }

      const [etapasRes, modalidadesRes, regrasRes] = await Promise.all([
        (async () => {
          const res = await supabase
            .from('etapas_ensino')
            .select('id, nome, ordem, ativa, descricao, etapa_pai_id')
            .eq('ativa', true)
            .order('ordem');
          if (res.error && (res.error as { code?: string }).code === '42703') {
            return supabase.from('etapas_ensino').select('id, nome, ordem, ativa').eq('ativa', true).order('ordem');
          }
          return res;
        })(),
        (async () => {
          const res = await supabase
            .from('modalidades_ensino')
            .select('id, nome, ordem, ativa, descricao')
            .eq('ativa', true)
            .order('ordem');
          if (res.error && (res.error as { code?: string }).code === '42703') {
            return supabase.from('modalidades_ensino').select('id, nome, ativa').eq('ativa', true).order('nome');
          }
          return res;
        })(),
        (async () => {
          const res = await regrasQuery;
          if (res.error && (res.error as { code?: string }).code === '42703') {
            return supabase
              .from('regras_avaliacao')
              .select(
                'id, etapa_id, modalidade_id, tipo_periodo, tipo_avaliacao, limites_periodo, media_aprovacao, frequencia_minima, permite_retencao, permite_recuperacao',
              );
          }
          return res;
        })(),
      ]);

      const etapas = !etapasRes.error && Array.isArray(etapasRes.data) && etapasRes.data.length > 0
        ? (etapasRes.data as EtapaEnsino[])
        : null;
      const modalidades = !modalidadesRes.error && Array.isArray(modalidadesRes.data) && modalidadesRes.data.length > 0
        ? (modalidadesRes.data as ModalidadeEnsino[])
        : null;
      const regras = !regrasRes.error && Array.isArray(regrasRes.data) && regrasRes.data.length > 0
        ? (regrasRes.data as RegraAvaliacao[])
        : null;

      if (etapas || modalidades || regras) {
        const now = new Date().toISOString();
        void Promise.allSettled([
          etapas ? db.etapas_ensino.bulkPut(etapas.map((e) => ({ ...e, updatedAt: now }))) : Promise.resolve(),
          modalidades ? db.modalidades_ensino.bulkPut(modalidades.map((m) => ({ ...m, updatedAt: now }))) : Promise.resolve(),
          regras ? db.regras_avaliacao.bulkPut(regras.map((r) => ({ ...r, updatedAt: now }))) : Promise.resolve(),
        ]);

        return {
          etapas: etapas ?? ETAPAS_PADRAO_FALLBACK,
          modalidades: modalidades ?? MODALIDADES_PADRAO_FALLBACK,
          regras: regras ?? REGRAS_PADRAO_FALLBACK,
        };
      }
    } catch {
      // Fallback para IndexedDB abaixo
    }
  }

  try {
    const [localEtapas, localModalidades, localRegras] = await Promise.all([
      db.etapas_ensino.orderBy('ordem').toArray(),
      db.modalidades_ensino.toArray(),
      db.regras_avaliacao.toArray(),
    ]);

    const regrasFiltradas = redeId
      ? localRegras.filter((r) => !r.rede_id || r.rede_id === redeId)
      : localRegras.filter((r) => !r.rede_id);

    return {
      etapas: localEtapas.length > 0 ? localEtapas.filter((e) => e.ativa !== false) : ETAPAS_PADRAO_FALLBACK,
      modalidades: localModalidades.length > 0 ? localModalidades.filter((m) => m.ativa !== false) : MODALIDADES_PADRAO_FALLBACK,
      regras: regrasFiltradas.length > 0 ? regrasFiltradas : REGRAS_PADRAO_FALLBACK,
    };
  } catch {
    return {
      etapas: ETAPAS_PADRAO_FALLBACK,
      modalidades: MODALIDADES_PADRAO_FALLBACK,
      regras: REGRAS_PADRAO_FALLBACK,
    };
  }
}

export async function limparCachePedagogicoDeOutrasRedes(redeIdAtual: string): Promise<void> {
  try {
    await db.transaction('rw', [db.regras_avaliacao, db.ofertas_escola, db.calendarios_letivos], async () => {
      const regrasOutras = await db.regras_avaliacao
        .filter((r) => Boolean(r.rede_id) && r.rede_id !== redeIdAtual)
        .primaryKeys();
      if (regrasOutras.length > 0) await db.regras_avaliacao.bulkDelete(regrasOutras);

      const ofertasOutras = await db.ofertas_escola
        .filter((o) => Boolean(o.rede_id) && o.rede_id !== redeIdAtual)
        .primaryKeys();
      if (ofertasOutras.length > 0) await db.ofertas_escola.bulkDelete(ofertasOutras);

      const calOutros = await db.calendarios_letivos
        .filter((c) => Boolean(c.rede_id) && c.rede_id !== redeIdAtual)
        .primaryKeys();
      if (calOutros.length > 0) await db.calendarios_letivos.bulkDelete(calOutros);
    });
  } catch {
    // Falha silenciosa em ambientes sem IndexedDB
  }
}
