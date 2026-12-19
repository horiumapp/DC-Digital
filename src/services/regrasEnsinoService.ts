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

export async function carregarCatalogosEnsino(): Promise<CatalogosEnsino> {
  if (typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      const [etapasRes, modalidadesRes, regrasRes] = await Promise.all([
        supabase.from('etapas_ensino').select('id, nome, ordem, ativa').eq('ativa', true).order('ordem'),
        supabase.from('modalidades_ensino').select('id, nome, ativa').eq('ativa', true).order('nome'),
        supabase.from('regras_avaliacao').select(
          'id, etapa_id, modalidade_id, tipo_periodo, tipo_avaliacao, limites_periodo, media_aprovacao, frequencia_minima, permite_retencao, permite_recuperacao',
        ),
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

    return {
      etapas: localEtapas.length > 0 ? localEtapas.filter((e) => e.ativa !== false) : ETAPAS_PADRAO_FALLBACK,
      modalidades: localModalidades.length > 0 ? localModalidades.filter((m) => m.ativa !== false) : MODALIDADES_PADRAO_FALLBACK,
      regras: localRegras.length > 0 ? localRegras : REGRAS_PADRAO_FALLBACK,
    };
  } catch {
    return {
      etapas: ETAPAS_PADRAO_FALLBACK,
      modalidades: MODALIDADES_PADRAO_FALLBACK,
      regras: REGRAS_PADRAO_FALLBACK,
    };
  }
}
