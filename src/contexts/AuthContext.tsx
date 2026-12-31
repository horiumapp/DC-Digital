import { loadAcademicCalendar } from '../services/academicCalendar';
import { carregarFeriados } from '../services/feriados';
import { carregarCatalogosEnsino, limparCachePedagogicoDeOutrasRedes } from '../services/regrasEnsinoService';
import { sincronizarAnosLetivos } from '../services/anoLetivoService';
import { APP_CONFIG } from '../config/appConfig';
import React, { createContext, useContext, useState, useEffect, useRef, useCallback, ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import LoadingFallback from '../components/common/LoadingFallback';
import { cacheUser, getCachedUser, clearAllLocalData, getLocalPendingCount, getPendingCountForOwner } from '../services/offlineStorage';
import { setOfflineOwner } from '../services/offlineIdentity';
import { invalidarCacheTurmasRelatorio } from '../services/turmaService';
import { invalidarCacheEquipeEscolar } from '../utils/escolaUtils';
import { syncAll, cancelSync } from '../services/syncEngine';
import { clearKeyCache } from '../lib/crypto';
import { pingInternet } from '../utils/network';
import { useToast } from '../components/common/Toast';
import ConfirmActionModal from '../components/ConfirmActionModal';
import { AlertTriangle, WifiOff } from 'lucide-react';
import { CHAVE_LOTACAO_CONFIRMADA, CHAVE_LOTACAO_QUANTIDADE, lotacaoConfirmadaNaSessao } from '../utils/lotacaoProfessor';
import {
  claimActiveSession,
  clearLocalSessaoAtivaId,
  getLocalSessaoAtivaId,
  getServerSessaoAtivaId,
  isLocalSessionStillActive,
  waitForPendingSessionClaim,
} from '../services/sessionGuard';

export type UserRole = 'ADMIN' | 'GESTOR' | 'GESTOR_SEMEC' | 'SECRETARIO' | 'PROFESSOR' | 'ALUNO';

// FIX #10: Interface tipada para alocações (substituindo any[])
export interface Alocacao {
  id: string;
  escola_id: string;
  turno: string;
  escolas?: {
    nome: string;
  };
  turma_id?: string;
  disciplina?: string;
}

export interface User {
  id: string;
  name: string;
  email: string; // Adicionado campo de e-mail real
  role: UserRole;
  title: string;
  escola_id?: string; // ID da escola vinculada (para GESTOR/SECRETARIO)
  rede_id?: string | null; // ID da rede municipal vinculada (multi-tenant)
  /** Escola escolhida pelo professor nesta sessão, entre as lotações. */
  escolaAtivaId?: string;
  escolaAtivaNome?: string;
  escolaAtivaTurno?: string;
  mustChangePassword?: boolean;
  alocacoes?: Alocacao[];
  professorDisciplinas?: string;
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  logout: () => Promise<void>;             // Logout Real
  // FIX B1: refreshUser para re-fetch sem logout (ex: mudança de role pelo admin)
  refreshUser: () => Promise<void>;
  definirEscolaDeTrabalho: (alocacao: Alocacao, todas?: Alocacao[]) => void;
}

// ============================================================
// Estado do modal de confirmação de logout
// ============================================================
interface LogoutModalState {
  open: boolean;
  /** 'pending' = logout com pendências | 'offline' = signOut offline | 'switch' = troca de usuário com pendências */
  reason: 'pending' | 'offline' | 'switch';
  pendingCount: number;
  resolve: ((confirmed: boolean) => void) | null;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const ADMIN_REDE_STORAGE_KEY = 'dc_admin_rede_id';

function limparEstadoSessaoLocal() {
  invalidarCacheTurmasRelatorio();
  invalidarCacheEquipeEscolar();
  sessionStorage.removeItem('activeEscolaId');
  sessionStorage.removeItem('activeTurno');
  sessionStorage.removeItem(ADMIN_REDE_STORAGE_KEY);
  sessionStorage.removeItem(CHAVE_LOTACAO_CONFIRMADA);
  sessionStorage.removeItem(CHAVE_LOTACAO_QUANTIDADE);
}

const usuarioPerfilInflight = new Map<string, Promise<{ data: unknown; error: unknown }>>();

function buscarPerfilUsuarioUnico(userId: string): Promise<{ data: unknown; error: unknown }> {
  const existing = usuarioPerfilInflight.get(userId);
  if (existing) return existing;

  const p = (async () => {
    try {
      const res = await supabase
        .from('usuarios')
        .select('escola_id, cargo, rede_id')
        .eq('id', userId)
        .maybeSingle();
      if (res.error && (res.error as { code?: string }).code === '42703') {
        return await supabase
          .from('usuarios')
          .select('escola_id, cargo')
          .eq('id', userId)
          .maybeSingle();
      }
      return res;
    } catch {
      return { data: null, error: null };
    }
  })().finally(() => {
    usuarioPerfilInflight.delete(userId);
  });

  usuarioPerfilInflight.set(userId, p);
  return p;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const { showError: showToastError, showWarning: showToastWarning } = useToast();
  // FIX B1: Ref para expor refreshUser via contexto sem causar re-renders
  const refreshUserRef = useRef<(() => Promise<void>) | null>(null);
  // FIX: Guard de concorrência — impede chamadas paralelas a refreshUser/fetchUserData
  // que causariam race condition no setUser (análogo ao _isSyncing do SyncEngine).
  const _isFetchingRef = useRef(false);
  const sessionWatchBusyRef = useRef(false);
  const showToastWarningRef = useRef(showToastWarning);
  useEffect(() => { showToastWarningRef.current = showToastWarning; }, [showToastWarning]);

  // FIX: Modal de logout no lugar de window.confirm() bloqueante
  const [logoutModal, setLogoutModal] = useState<LogoutModalState>({
    open: false,
    reason: 'pending',
    pendingCount: 0,
    resolve: null,
  });

  // Ref para evitar closure stale no callback onAuthStateChange
  const userRef = useRef<User | null>(null);
  useEffect(() => { userRef.current = user; }, [user]);
  // Ref para Toast (evita dependência reativa no useEffect)
  const showToastErrorRef = useRef(showToastError);
  useEffect(() => { showToastErrorRef.current = showToastError; }, [showToastError]);

  // ============================================================
  // Helper: abre modal de confirmação e aguarda resposta via Promise
  // ============================================================
  const askConfirmation = useCallback((reason: 'pending' | 'offline' | 'switch', pendingCount: number): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      setLogoutModal({ open: true, reason, pendingCount, resolve });
    });
  }, []);

  const handleModalClose = useCallback(() => {
    setLogoutModal(prev => {
      prev.resolve?.(false);
      return { ...prev, open: false, resolve: null };
    });
  }, []);

  const handleModalConfirm = useCallback(() => {
    setLogoutModal(prev => {
      prev.resolve?.(true);
      return { ...prev, open: false, resolve: null };
    });
  }, []);

  // Monitora a sessão real do Supabase
  useEffect(() => {
    // FIX Race Condition: AbortController por requisição para cancelar
    // operações assíncronas longas (como pingInternet de 3s) se uma nova
    // requisição chegar antes da primeira completar.
    let activeAbortController: AbortController | null = null;
    let inFlightSessionKey: string | null = null;

    const fetchUserData = async (session: Session | null) => {
      // Cancelar requisição anterior, se existir
      activeAbortController?.abort();
      const controller = new AbortController();
      activeAbortController = controller;
      const sessionKey = session?.user?.id ?? '__anon__';
      inFlightSessionKey = sessionKey;

      const isCancelled = () => controller.signal.aborted;

      // FIX #9: Bloco try/finally externo garante que setLoading(false) seja SEMPRE
      // chamado, mesmo que um abort ocorra no meio de um await longo (ex: pingInternet).
      try {

      // Se não há sessão e já não temos usuário, apenas paramos o loading inicial
      if (!session?.user) {
        if (isCancelled()) return;
        if (userRef.current) setUser(null);
        return; // setLoading(false) será chamado no finally
      }

      const { user: authUser } = session;
      const metadata = authUser.user_metadata;

      // FIX #1: Segurança: Prioriza app_metadata (assinado pelo JWT, não alterável pelo cliente)
      // NUNCA usar role do cache IndexedDB — ele pode ser manipulado via DevTools.
      let role: UserRole = (authUser.app_metadata?.role as UserRole);
      let escolaId: string | undefined;
      let redeId: string | null | undefined;
      let name = metadata?.full_name || authUser.email?.split('@')[0] || 'Usuário';

      // FIX M2: Executar ping e leitura de cache em PARALELO para eliminar o
      // atraso sequencial de até 3s. Antes: ping(3s) → cache → Supabase.
      // Agora: ping + cache + escola_id em paralelo (P2 FIX).
      // Online, o perfil institucional prevalece sobre claims emitidas antes de uma revogação.
      // P2 FIX: Iniciar a busca de escola_id em paralelo com ping e cache.
      // Se estiver offline, o fetch falhará silenciosamente (.catch) e usamos
      // o valor do cache. Isso elimina a latência sequencial de ~200-500ms.
      const [cacheResult, isReallyOnline, userDataResult] = await Promise.all([
        getCachedUser(authUser.id).catch((err: unknown) => {
          console.error('[AuthContext] Erro ao carregar usuário cacheado:', err);
          return undefined;
        }),
        pingInternet(3000),
        // Busca escola_id/cargo/rede_id em paralelo com deduplicação em andamento
        buscarPerfilUsuarioUnico(authUser.id) as Promise<{ data: { escola_id?: string | null; cargo?: string | null; rede_id?: string | null } | null; error: unknown }>,
      ]);
      if (isCancelled()) return;

      // Aplicar dados do cache (apenas campos de apresentação)
      if (cacheResult && cacheResult.id === authUser.id) {
        // FIX #1: NÃO copiar role do cache. Apenas dados de apresentação.
        escolaId = cacheResult.escola_id;
        name = cacheResult.name;
      }
      const cached = cacheResult;
      // Online, o cargo vem da tabela usuarios. Erro ou ausência de cargo falha fechado.
      if (isReallyOnline) {
        if (!userDataResult || userDataResult.error || !userDataResult.data?.cargo) {
          role = undefined as unknown as UserRole;
        } else {
          role = userDataResult.data.cargo as UserRole;
          if (userDataResult.data.escola_id) {
            escolaId = userDataResult.data.escola_id;
          }
          if ('rede_id' in userDataResult.data) {
            redeId = (userDataResult.data as { rede_id?: string | null }).rede_id ?? null;
          }
        }
      } else if (userDataResult?.data?.cargo) {
        role = userDataResult.data.cargo as UserRole;
      }

      // FIX #1: Se não temos role (nem do JWT, nem do servidor), negar acesso
      // Isso impede escalação via cache IndexedDB manipulado
      if (!role) {
        if (isCancelled()) return;
        console.error('[AuthContext] Acesso não autorizado: Nível de acesso (role) não definido para este usuário.');
        // FIX #5: signOut pode falhar se offline — garantir que setLoading(false) seja sempre chamado
        try {
          await supabase.auth.signOut();
        } catch (signOutErr) {
          console.warn('[AuthContext] signOut falhou (possivelmente offline):', signOutErr);
        }
        if (isCancelled()) return;
        setUser(null);
        setLoading(false);
        showToastErrorRef.current(
          isReallyOnline
            ? 'Acesso não autorizado: Nível de acesso não definido. Entre em contato com o suporte.'
            : 'Sem conexão: não é possível verificar seu nível de acesso. Conecte-se à internet e tente novamente.'
        );
        return;
      }

      if (isCancelled()) return;

      const alocacoesSessao = (cached && cached.id === authUser.id) ? cached.alocacoes : undefined;
      const sessaoLotacao = role === 'PROFESSOR' ? lotacaoConfirmadaNaSessao() : null;
      const lotacaoAtiva = sessaoLotacao
        ? alocacoesSessao?.find(item => item.escola_id === sessaoLotacao.escolaId && item.turno === sessaoLotacao.turno)
        : undefined;

      const userObj: User = {
        id: authUser.id,
        name: name,
        email: authUser.email || '',
        role: role,
        title: role,
        escola_id: escolaId,
        rede_id: redeId,
        escolaAtivaId: sessaoLotacao?.escolaId,
        escolaAtivaNome: lotacaoAtiva?.escolas?.nome,
        escolaAtivaTurno: sessaoLotacao?.turno,
        mustChangePassword: authUser.app_metadata?.must_change_password === true,
        alocacoes: alocacoesSessao,
      };

      /** @returns false se a troca de usuário foi cancelada (sessão local encerrada). */
      const isolate = async (): Promise<boolean> => {
        const previous = localStorage.getItem('dc_last_user_id');
        if (previous && previous !== authUser.id) {
          // Não apagar silenciosamente pendências do usuário anterior (PC compartilhado).
          const previousPending = await getPendingCountForOwner(previous).catch(() => 0);
          if (previousPending > 0) {
            const confirmed = await askConfirmation('switch', previousPending);
            if (!confirmed) {
              try {
                await supabase.auth.signOut({ scope: 'local' });
              } catch {
                /* ignore */
              }
              setUser(null);
              return false;
            }
          }
          await clearAllLocalData(true, true);
          clearKeyCache();
        }
        if (isCancelled()) return false;
        localStorage.setItem('dc_last_user_id',authUser.id);
        setOfflineOwner(authUser.id);
        return true;
      };
      cancelSync();
      let isolationOk = true;
      if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
        const lockController = new AbortController();
        const lockTimeout = setTimeout(() => lockController.abort(), 2000);
        try {
          isolationOk = await navigator.locks.request('dc-digital-sync-lock', { signal: lockController.signal }, isolate);
        } catch {
          isolationOk = await isolate();
        } finally {
          clearTimeout(lockTimeout);
        }
      } else {
        isolationOk = await isolate();
      }
      if (!isolationOk || isCancelled()) return;

      if (isReallyOnline) {
        await waitForPendingSessionClaim();
        if (isCancelled()) return;
      }

      // Sem carimbo local ao carregar online: só faz claim se o servidor ainda não tiver sessão ativa;
      // se outro dispositivo já possui carimbo ativo, não rouba a sessão — desconecta localmente.
      if (isReallyOnline && !getLocalSessaoAtivaId()) {
        const serverStamp = await getServerSessaoAtivaId();
        if (isCancelled()) return;
        if (!serverStamp.error) {
          if (serverStamp.value == null) {
            await claimActiveSession().catch(() => null);
          } else {
            showToastWarningRef.current(
              'Sua conta está ativa em outro dispositivo. Faça login novamente para continuar aqui.',
            );
            cancelSync();
            clearKeyCache();
            await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
            clearLocalSessaoAtivaId();
            setUser(null);
            return;
          }
        }
      }

      setUser(userObj);

      // Atualiza calendário e feriados em segundo plano apenas após validar a sessão ativa.
      void Promise.allSettled([
        loadAcademicCalendar(escolaId),
        carregarFeriados(APP_CONFIG.YEAR),
        redeId ? limparCachePedagogicoDeOutrasRedes(redeId) : Promise.resolve(),
        carregarCatalogosEnsino(redeId),
        sincronizarAnosLetivos(),
      ]);

      // 3. Salvar/Atualizar no cache em segundo plano (reutiliza resultado do passo 1)
      const alocacoes = (cached && cached.id === authUser.id) ? cached.alocacoes : undefined;
      const professorDisciplinas = (cached && cached.id === authUser.id) ? cached.professorDisciplinas : undefined;
      void cacheUser({
        id: userObj.id,
        name: userObj.name,
        email: userObj.email,
        role: userObj.role,
        title: userObj.title,
        escola_id: userObj.escola_id,
        cachedAt: new Date().toISOString(),
        alocacoes,
        professorDisciplinas,
      }).catch((err: unknown) => {
        console.error('[AuthContext] Erro ao salvar usuário no cache / isolar dados:', err);
      });

      } finally {
        if (activeAbortController === controller) {
          inFlightSessionKey = null;
        }
        // FIX #9 + FIX A6: setLoading(false) SEMPRE executado em finally,
        // independente de abort. A guarda isCancelled() foi removida daqui pois:
        //   - Abortar a operação NÃO deve deixar o loading infinito na UI
        //   - O abort impede corretamente o setUser() com dados obsoletos
        //   - O próximo fetchUserData (do novo evento de sessão) redefinirá
        //     o loading para true quando necessário
        setLoading(false);
      }
    };

    // FIX B1: refreshUser — aciona re-fetch a partir da sessão atual sem logout
    // FIX: Guard _isFetchingRef impede execuções paralelas que causariam race condition.
    // FIX A2: setLoading(true) deve ser chamado ANTES de getSession() para garantir
    // que qualquer exceção em getSession() (ex: timeout de rede) não deixe a UI
    // em estado inconsistente. O finally de fetchUserData sempre chama setLoading(false).
    const handleRefreshUser = async () => {
      if (_isFetchingRef.current) {
        console.warn('[AuthContext] refreshUser ignorado: já há um fetch em andamento.');
        return;
      }
      _isFetchingRef.current = true;
      setLoading(true);
      let timeoutId: ReturnType<typeof setTimeout> | null = null;
      try {
        const timeoutPromise = new Promise<{ data: { session: null }; error: Error }>((_, reject) => {
          timeoutId = setTimeout(() => reject(new Error('SESSION_TIMEOUT')), 5000);
        });
        const result = await Promise.race([
          supabase.auth.getSession(),
          timeoutPromise,
        ]);
        if (timeoutId) clearTimeout(timeoutId);
        await fetchUserData(result?.data?.session ?? null);
      } catch (err) {
        if (timeoutId) clearTimeout(timeoutId);
        // Se getSession() falhar, fetchUserData não foi chamado — garantir loading=false
        console.error('[AuthContext] Erro ao obter sessão no refreshUser:', err);
        // FIX M6: setLoading(false) apenas aqui se fetchUserData não foi chamado.
        // Se fetchUserData foi chamado, seu finally já faz setLoading(false).
        setLoading(false);
      } finally {
        _isFetchingRef.current = false;
      }
    };

    // expor para closure abaixo
    refreshUserRef.current = handleRefreshUser;

    // Busca a sessão assim que inicializa com proteção contra timeout e erros de rede/502/CORS
    const initSession = async () => {
      let timeoutId: ReturnType<typeof setTimeout> | null = null;
      try {
        // Timeout de 5s para evitar que a UI fique presa em "Carregando..."
        // caso o Supabase esteja instável (502, CORS, retry loop de refresh token ou sem internet).
        const timeoutPromise = new Promise<{ data: { session: null }; error: Error }>((_, reject) => {
          timeoutId = setTimeout(() => reject(new Error('SESSION_TIMEOUT')), 5000);
        });

        const result = await Promise.race([
          supabase.auth.getSession(),
          timeoutPromise,
        ]);

        if (timeoutId) clearTimeout(timeoutId);

        if (result?.error) {
          console.warn('[AuthContext] Erro ao obter sessão inicial:', result.error);
          // Se o token de atualização falhou por invalidação, limpa localmente para evitar retry loop no próximo reload
          const errMsg = result.error.message?.toLowerCase() || '';
          if (errMsg.includes('refresh token') || (result.error as { code?: string }).code === 'validation_failed') {
            await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
          }
          await fetchUserData(null);
          return;
        }

        await fetchUserData(result?.data?.session ?? null);
      } catch (err) {
        if (timeoutId) clearTimeout(timeoutId);
        console.warn('[AuthContext] Falha ou timeout ao verificar sessão inicial do Supabase:', err);
        // Em caso de falha de rede/502/timeout, prosseguir para liberar a UI do estado de loading
        await fetchUserData(null);
      }
    };

    initSession();

    // Escuta TODOS os eventos de sessão explicitamente para segurança
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      // Evento que encerra a sessão — limpar estado imediatamente
      if (event === 'SIGNED_OUT') {
        cancelSync();
        clearKeyCache();
        setOfflineOwner(null);
        clearLocalSessaoAtivaId();
        limparEstadoSessaoLocal();
        void clearAllLocalData(false, false).catch(() => {});
        activeAbortController?.abort();
        setUser(null);
        setLoading(false);
        return;
      }

      // Evita que INITIAL_SESSION aborte e reinicie o initSession() já em andamento para a mesma sessão.
      if (event === 'INITIAL_SESSION' && inFlightSessionKey === (session?.user?.id ?? '__anon__')) {
        return;
      }

      // Se for apenas uma atualização de foco/token e já temos o usuário, evitar reprocessar tudo
      // a menos que seja um login novo ou mudança explícita
      // Usa userRef (sempre atualizado) para evitar closure stale
      if (userRef.current && session?.user?.id === userRef.current.id) {
        if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
          return;
        }
      }

      // Recuperação de senha — não redirecionar, manter sessão parcial
      if (event === 'PASSWORD_RECOVERY') {
        setLoading(false);
        return;
      }
      // Login, token refresh e outros — recarregar dados do usuário
      fetchUserData(session);
    });

    return () => {
      activeAbortController?.abort();
      subscription.unsubscribe();
    };
  }, [askConfirmation]);

  // Sessão única: se outro dispositivo fez claim, encerra esta sessão (sem apagar IndexedDB).
  useEffect(() => {
    if (!user) return;

    const enforceSingleSession = async () => {
      if (sessionWatchBusyRef.current) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      sessionWatchBusyRef.current = true;
      try {
        await waitForPendingSessionClaim();
        const stillActive = await isLocalSessionStillActive();
        if (stillActive === false) {
          showToastWarningRef.current(
            'Sua conta foi acessada em outro dispositivo. Esta sessão foi encerrada.',
          );
          cancelSync();
          clearKeyCache();
          setOfflineOwner(null);
          const pending = await getLocalPendingCount().catch(() => 0);
          await clearAllLocalData(false, pending === 0).catch(() => {});
          await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
          limparEstadoSessaoLocal();
          localStorage.removeItem('dc_last_user_id');
          clearLocalSessaoAtivaId();
          setUser(null);
        }
      } finally {
        sessionWatchBusyRef.current = false;
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void enforceSingleSession();
      }
    };

    void enforceSingleSession();
    const intervalId = window.setInterval(() => {
      void enforceSingleSession();
    }, 35_000);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user]);


  // LOGOUT — Revoga sessão no servidor ANTES de limpar o state da UI
  const logout = async () => {
    try {
      // Tentar sincronizar imediatamente pendências de fundo antes de checar/deslogar
      if (navigator.onLine) {
        const syncResult = await syncAll();
        // FIX: Se o sync falhou com erros, logar para diagnóstico.
        // O fluxo de getPendingCount() abaixo já cuidará de alertar o usuário.
        if (syncResult.failed > 0) {
          console.warn(`[AuthContext] Sync pré-logout: ${syncResult.failed} item(ns) falharam.`);
        }
      }

      const pending = await getLocalPendingCount();
      if (pending > 0) {
        // FIX: Substituir window.confirm() bloqueante por modal React
        const confirmed = await askConfirmation('pending', pending);
        if (!confirmed) return;
      }

      // FIX #14: Tentar signOut e rastrear se foi bem-sucedido.
      // Só limpar dados locais se signOut funcionou, para evitar perda de dados pendentes offline.
      let signOutSuccess = false;
      try {
        cancelSync();
        const {error: signOutError} = await supabase.auth.signOut();
        if (signOutError) throw signOutError;
        signOutSuccess = true;
      } catch (err) {
        console.error('[AuthContext] Erro ao deslogar (possivelmente offline):', err);
        // FIX: Substituir window.confirm() por modal React
        const forceClean = await askConfirmation('offline', 0);
        if (!forceClean) return;
        signOutSuccess = forceClean;
        // Garantir que a sessão local do Supabase seja purgada mesmo com a falha na chamada remota
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      }

      if (signOutSuccess) {
        // Assegurar remoção de tokens locais do Supabase no storage
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        // Limpa dados locais, chaves criptográficas e cache em memória
        clearKeyCache();
        await clearAllLocalData(true, true);
        limparEstadoSessaoLocal();
        localStorage.removeItem('dc_last_user_id');
        clearLocalSessaoAtivaId();
      }

      setUser(null);
    } catch (err) {
      console.error('[AuthContext] Erro inesperado no logout:', err);
      setUser(null);
    }
  };

  // ============================================================
  // Conteúdo dos modais de confirmação de logout
  // ============================================================
  const logoutModalContent = logoutModal.reason === 'pending' ? {
    title: 'Dados não sincronizados',
    message: (
      <span>
        Você tem <strong>{logoutModal.pendingCount}</strong> alteração(ões) pendente(s) de sincronização.
        Se você sair agora, esses dados serão <strong>perdidos permanentemente</strong>.
        Deseja sair mesmo assim?
      </span>
    ),
    confirmLabel: 'Sair mesmo assim',
    icon: <AlertTriangle className="w-6 h-6" />,
  } : logoutModal.reason === 'switch' ? {
    title: 'Dados de outro usuário',
    message: (
      <span>
        Há <strong>{logoutModal.pendingCount}</strong> alteração(ões) pendente(s) de outro usuário neste dispositivo.
        Continuar o login irá <strong>apagar esses dados locais</strong>.
        Cancele para manter os dados e encerrar esta sessão, ou confirme para limpar e entrar.
      </span>
    ),
    confirmLabel: 'Limpar e entrar',
    icon: <AlertTriangle className="w-6 h-6" />,
  } : {
    title: 'Sem conexão com a internet',
    message: (
      <span>
        Não foi possível desconectar do servidor porque você está offline.
        Ao sair e limpar os dados locais, qualquer dado não sincronizado será <strong>perdido permanentemente</strong> e o acesso offline neste dispositivo será encerrado.
        Deseja limpar os dados locais e sair mesmo assim?
      </span>
    ),
    confirmLabel: 'Limpar e sair',
    icon: <WifiOff className="w-6 h-6" />,
  };

  return (
    <AuthContext.Provider value={{
      user,
      loading,
      logout,
      // FIX B1: refreshUser estável via ref — não recria a closure a cada render
      refreshUser: useCallback(async () => {
        if (refreshUserRef.current) await refreshUserRef.current();
      }, []),
      definirEscolaDeTrabalho: useCallback((alocacao: Alocacao, todas?: Alocacao[]) => {
        setUser(prev => {
          if (!prev) return prev;
          const alocacoes = todas ?? prev.alocacoes;
          const mesmasEscolas = (prev.alocacoes || []).map(item => `${item.escola_id}|${item.turno}`).join(',')
            === (alocacoes || []).map(item => `${item.escola_id}|${item.turno}`).join(',');
          if (
            prev.escolaAtivaId === alocacao.escola_id
            && prev.escolaAtivaTurno === alocacao.turno
            && prev.escolaAtivaNome === alocacao.escolas?.nome
            && mesmasEscolas
          ) return prev;
          return {
            ...prev,
            alocacoes,
            escolaAtivaId: alocacao.escola_id,
            escolaAtivaNome: alocacao.escolas?.nome,
            escolaAtivaTurno: alocacao.turno,
          };
        });
      }, []),
    }}>
      {loading ? <LoadingFallback /> : children}

      {/* Modal de confirmação de logout — renderizado fora do fluxo principal */}
      <ConfirmActionModal
        isOpen={logoutModal.open}
        onClose={handleModalClose}
        onConfirm={handleModalConfirm}
        title={logoutModalContent.title}
        message={logoutModalContent.message}
        confirmLabel={logoutModalContent.confirmLabel}
        icon={logoutModalContent.icon}
        variant="warning"
      />
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export function useOptionalAuth() {
  return useContext(AuthContext);
}
