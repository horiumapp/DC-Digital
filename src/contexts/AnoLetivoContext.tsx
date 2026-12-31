import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';
import type { LocalAnoLetivo } from '../lib/db';
import { sincronizarAnosLetivos, usuarioPodeEditarAnoEncerrado } from '../services/anoLetivoService';

export const ANO_LETIVO_STORAGE_KEY = 'dc_ano_letivo_selecionado';

export function getAnoLetivoSelecionadoAtual(): string {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const salvo = sessionStorage.getItem(ANO_LETIVO_STORAGE_KEY);
      if (salvo && /^\d{4}$/.test(salvo)) {
        return salvo;
      }
    }
  } catch {
    // ignora indisponibilidade de sessionStorage
  }
  return String(APP_CONFIG.YEAR);
}

export interface AnoLetivoContextValue {
  anosDisponiveis: LocalAnoLetivo[];
  anoSelecionado: string;
  anoSelecionadoNum: number;
  anoAtivo: string;
  ehAnoEncerrado: boolean;
  perfisEdicaoLiberada: string[];
  podeEditarAnoAtual: (role?: string | null) => boolean;
  selecionarAno: (ano: string) => void;
  recarregarAnos: () => Promise<void>;
}

const DEFAULT_ANO = String(APP_CONFIG.YEAR);

const defaultContextValue: AnoLetivoContextValue = {
  anosDisponiveis: [{ ano: DEFAULT_ANO, status: 'ABERTO', encerrado_em: null, perfis_edicao_liberada: [] }],
  anoSelecionado: DEFAULT_ANO,
  anoSelecionadoNum: APP_CONFIG.YEAR,
  anoAtivo: DEFAULT_ANO,
  ehAnoEncerrado: false,
  perfisEdicaoLiberada: [],
  podeEditarAnoAtual: () => true,
  selecionarAno: () => {},
  recarregarAnos: async () => {},
};

const AnoLetivoContext = createContext<AnoLetivoContextValue>(defaultContextValue);

function garantirListaAnos(lista: LocalAnoLetivo[]): LocalAnoLetivo[] {
  const base = lista.length > 0 ? [...lista] : [{ ano: DEFAULT_ANO, status: 'ABERTO' as const, encerrado_em: null }];
  return base.sort((a, b) => Number(b.ano) - Number(a.ano));
}

export function AnoLetivoProvider({ children }: { children: React.ReactNode }) {
  const [anosDisponiveis, setAnosDisponiveis] = useState<LocalAnoLetivo[]>(() =>
    garantirListaAnos([{ ano: DEFAULT_ANO, status: 'ABERTO', encerrado_em: null }]),
  );
  const [anoSelecionado, setAnoSelecionado] = useState<string>(() => getAnoLetivoSelecionadoAtual());

  const aplicarLista = useCallback((listaBruta: LocalAnoLetivo[]) => {
    const lista = garantirListaAnos(listaBruta);
    setAnosDisponiveis(lista);

    const salvo = (() => {
      try {
        return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(ANO_LETIVO_STORAGE_KEY) : null;
      } catch {
        return null;
      }
    })();

    const anoAtivoLista = lista.find((a) => a.status === 'ABERTO')?.ano || lista[0]?.ano || DEFAULT_ANO;
    if (salvo && lista.some((a) => a.ano === salvo)) {
      setAnoSelecionado(salvo);
    } else {
      setAnoSelecionado(anoAtivoLista);
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem(ANO_LETIVO_STORAGE_KEY, anoAtivoLista);
        }
      } catch {
        // ignora
      }
    }
  }, []);

  const recarregarAnos = useCallback(async () => {
    try {
      const lista = await sincronizarAnosLetivos();
      aplicarLista(lista);
    } catch {
      // mantém fallback atual
    }
  }, [aplicarLista]);

  useEffect(() => {
    void recarregarAnos();
  }, [recarregarAnos]);

  const selecionarAno = useCallback((ano: string) => {
    const limpo = String(ano).trim();
    if (!limpo) return;
    setAnoSelecionado(limpo);
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(ANO_LETIVO_STORAGE_KEY, limpo);
      }
    } catch {
      // ignora
    }
  }, []);

  const value = useMemo<AnoLetivoContextValue>(() => {
    const anoAtivo = anosDisponiveis.find((a) => a.status === 'ABERTO')?.ano || DEFAULT_ANO;
    const registroAtual = anosDisponiveis.find((a) => a.ano === anoSelecionado);
    const ehAnoEncerrado = registroAtual?.status === 'ENCERRADO';
    const perfisEdicaoLiberada = Array.isArray(registroAtual?.perfis_edicao_liberada)
      ? registroAtual.perfis_edicao_liberada
      : [];
    const podeEditarAnoAtual = (role?: string | null) =>
      !ehAnoEncerrado || usuarioPodeEditarAnoEncerrado(role, perfisEdicaoLiberada);
    const parsed = parseInt(anoSelecionado, 10);
    return {
      anosDisponiveis,
      anoSelecionado,
      anoSelecionadoNum: Number.isFinite(parsed) ? parsed : APP_CONFIG.YEAR,
      anoAtivo,
      ehAnoEncerrado,
      perfisEdicaoLiberada,
      podeEditarAnoAtual,
      selecionarAno,
      recarregarAnos,
    };
  }, [anosDisponiveis, anoSelecionado, selecionarAno, recarregarAnos]);

  return <AnoLetivoContext.Provider value={value}>{children}</AnoLetivoContext.Provider>;
}

export function useAnoLetivo(): AnoLetivoContextValue {
  return useContext(AnoLetivoContext);
}
