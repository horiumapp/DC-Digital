/**
 * syncEngine.ts — Motor de sincronização offline-first
 * 
 * Processa a fila de operações pendentes, enviando para o Supabase.
 * Implementa retry com backoff exponencial, deduplicação, e resolução
 * de conflitos por revisões confirmadas pelo servidor.
 */
import { supabase } from '../lib/supabase';
import { db, now, hashOperation, type SyncLogEntry, type SyncQueueItem, type LocalFrequencia, type LocalNota } from '../lib/db';
import * as Queue from './offlineQueue';
import { acknowledgeMutation, isPartialMutation, keepConflictRecords, normalizeMutationResponse, type MutationRecord, keepTransactionAlive } from './syncProtocol';
import { offlineOwner } from './offlineIdentity';
import { pingInternet, pingSupabase } from '../utils/network';
import { getTid } from '../utils/turmaUtils';
import { getSyncBatchSize } from '../utils/dataSaver';

import { reportWarning } from '../utils/errorReporting';

// ============================================================
// M5: Helper de validação de UUID
// ============================================================
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUUID(val: unknown, field: string): string {
  const s = String(val ?? '').trim();
  if (!s) {
    throw new Error(`[DEAD_LETTER] Campo '${field}' está ausente ou vazio.`);
  }
  if (!UUID_REGEX.test(s)) {
    throw new Error(`[DEAD_LETTER] Campo '${field}' não é um UUID válido: ${s}`);
  }
  return s;
}

// M1: Timeout por item de sincronização (ms)
const ITEM_SYNC_TIMEOUT_MS = 20_000; // 20 segundos

// ============================================================
// Tipos
// ============================================================

export type SyncState = 'IDLE' | 'SYNCING' | 'ERROR';

export interface SyncResult {
  synced: number;
  failed: number;
  total: number;      // total de itens na fila quando o sync começou
  remaining: number;  // itens restantes após o ciclo
  errors: string[];
}

type SyncEventType = 'start' | 'complete' | 'error' | 'itemSynced' | 'itemFailed' | 'stateChange';
type SyncListener = (event: SyncEventType, data?: unknown) => void;

// ============================================================
// Estado e Controle
// ============================================================

let _state: SyncState = 'IDLE';
let _isSyncing = false;
let activeController: AbortController | null = null;
export function cancelSync(): void {
  activeController?.abort(new Error('Sessão alterada durante sincronização'));
  if (_debounceTimer) clearTimeout(_debounceTimer);
  _debounceTimer = null;
}
let _debounceTimer: ReturnType<typeof setTimeout> | null = null;
const _listeners: Set<SyncListener> = new Set();

// Debounce curto o suficiente para agrupar edições rápidas, sem atrasar ~2s o envio ao Supabase.
const DEBOUNCE_MS = 800;

function setState(newState: SyncState) {
  if (_state !== newState) {
    _state = newState;
    emit('stateChange', newState);
  }
}

function emit(event: SyncEventType, data?: unknown) {
  _listeners.forEach(fn => {
    try { fn(event, data); } catch (e) { console.error('[SyncEngine] Listener error:', e); }
  });
}

// ============================================================
// API Pública
// ============================================================

/** Retorna o estado atual do engine */
export function getState(): SyncState {
  return _state;
}

/** Registra um listener para eventos de sync */
export function subscribe(listener: SyncListener): () => void {
  _listeners.add(listener);
  return () => { _listeners.delete(listener); };
}

/** Agenda sincronização com debounce (evita múltiplas chamadas simultâneas) */
export function scheduleSync(): void {
  if (_debounceTimer) clearTimeout(_debounceTimer);
  _debounceTimer = setTimeout(() => {
    _debounceTimer = null;
    syncAll();
  }, DEBOUNCE_MS);
}

/** Sincroniza toda a fila de operações pendentes */
export async function syncAll(): Promise<SyncResult> {
  if (_isSyncing) {
    return { synced: 0, failed: 0, total: 0, remaining: 0, errors: ['Sincronização já em andamento'] };
  }

  // FIX: Verificar conectividade com ping real (em paralelo).
  // navigator.onLine pode retornar true em Wi-Fi sem rota ou portal captive.
  const [isReallyOnline, isSupabaseUp] = await Promise.all([pingInternet(), pingSupabase()]);
  if (!isReallyOnline) {
    return { synced: 0, failed: 0, total: 0, remaining: 0, errors: ['Sem conexão com a internet'] };
  }
  if (!isSupabaseUp) {
    return { synced: 0, failed: 0, total: 0, remaining: 0, errors: ['Servidor indisponível. Tentando novamente em breve.'] };
  }

  // FIX P0-#1: Verificar sessão Supabase antes de sincronizar.
  // Se o JWT expirou, todos os itens falhariam com 401/403/500, gastando retries
  // e potencialmente movendo dados válidos para dead letter.
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  const ownerId = session?.user.id;
  if (sessionError || !ownerId || offlineOwner() !== ownerId) {
    return { synced: 0, failed: 0, total: 0, remaining: 0, errors: ['Sessão inválida ou identidade offline diferente. Entre novamente.'] };
  }

  // Se o token de acesso já estiver expirado ou muito próximo de expirar (menos de 60s),
  // tentar renovar proativamente antes de gastar requisições.
  if (session.expires_at && session.expires_at <= Math.floor(Date.now() / 1000) + 60) {
    try {
      const { error: refreshErr } = await supabase.auth.refreshSession();
      if (refreshErr) {
        console.warn('[SyncEngine] Sessão expirada e não pôde ser renovada automaticamente:', refreshErr);
        const pendingTotal = await Queue.getPendingCount();
        return {
          synced: 0,
          failed: pendingTotal > 0 ? 1 : 0,
          total: pendingTotal,
          remaining: pendingTotal,
          errors: ['Sessão expirada. Entre novamente para sincronizar os dados salvos.']
        };
      }
    } catch (refreshEx) {
      console.warn('[SyncEngine] Falha ao verificar expiração de token:', refreshEx);
      const pendingTotal = await Queue.getPendingCount();
      return {
        synced: 0,
        failed: pendingTotal > 0 ? 1 : 0,
        total: pendingTotal,
        remaining: pendingTotal,
        errors: ['Sessão expirada. Entre novamente para sincronizar os dados salvos.']
      };
    }
  }

  // FIX M4: Usar Web Locks API para serializar sincronizações entre múltiplas abas.
  // _isSyncing é variável em memória — não compartilhada entre abas do browser.
  // Sem esse lock, duas abas abertas simultaneamente passariam pelo check acima
  // e sincronizariam em paralelo, causando possíveis duplicatas ou conflitos no Supabase.
  // Fallback: se Web Locks não estiver disponível (ex: browsers antigos, testes), executa sem lock.
  if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
    return navigator.locks.request(
      'dc-digital-sync-lock',
      { ifAvailable: true },
      async (lock) => {
        if (!lock) {
          // Outra aba já está sincronizando — aguardar
          console.info('[SyncEngine] Outra aba está sincronizando. Aguardando próximo ciclo.');
          return { synced: 0, failed: 0, total: 0, remaining: 0, errors: ['Sincronização em andamento em outra aba'] };
        }
        return _runSyncAll(ownerId);
      }
    );
  }

  // Fallback para ambientes sem Web Locks (ex: Safari antigo, Node.js para testes)
  return _runSyncAll(ownerId);
}

/** Executa o ciclo de sincronização. Chamado por syncAll() após verificações de lock e conectividade. */
async function _runSyncAll(ownerId: string): Promise<SyncResult> {
  if (_isSyncing) return {synced:0,failed:0,total:0,remaining:0,errors:['Sincronização já em andamento']};
  _isSyncing = true;
  setState('SYNCING');
  emit('start');

  const result: SyncResult = { synced: 0, failed: 0, total: 0, remaining: 0, errors: [] };
  const cycleStarted = Date.now();

  // FIX P2-#7: Capturar total de itens pendentes no início do ciclo para progresso


  // FIX #15: Limite de itens por ciclo para evitar bloqueio longo em filas grandes.
  // Em economia de internet / rede fraca o lote é menor (ver dataSaver.getSyncBatchSize).
  // Se a fila tiver mais itens, um próximo ciclo será agendado automaticamente.
  const MAX_ITEMS_PER_CYCLE = getSyncBatchSize();
  let itemsProcessed = 0;

  try {
    result.total = await Queue.getPendingCount();
    // Resetar itens travados de sessão anterior
    await Queue.resetStuckItems();
    await autoRepairDeadLetters(ownerId);
    await Queue.retryAllErrors();
    // FIX H5b: Reconciliação movida para após o loop de processamento (FIX C1).

    // Processar fila em ordem FIFO
    let item = await Queue.claimNext(ownerId);

    while (item?.id && itemsProcessed < MAX_ITEMS_PER_CYCLE) {
      itemsProcessed++;
      try {
        if (offlineOwner() !== ownerId) throw new Error('Sessão alterada');
        // FIX M1: AbortController + timeout por item para evitar travamento
        // indefinido em falhas de rede durante transferência de dados.
        const itemController = new AbortController();
        activeController = itemController;
        const itemTimeout = setTimeout(
          () => itemController.abort(new Error(`[TIMEOUT] Item ${item!.id} (${item!.table}/${item!.operation}) excedeu ${ITEM_SYNC_TIMEOUT_MS / 1000}s`)),
          ITEM_SYNC_TIMEOUT_MS
        );
        let processed: { rows: MutationRecord[]; conflicts: MutationRecord[] };
        try {
          processed = await processItem(item, itemController.signal);
          if (itemController.signal.aborted || offlineOwner() !== ownerId) throw new Error('Sincronização interrompida; confirmação preservada para retry');
          const conflictCount = processed.conflicts.length;
          await db.transaction('rw', [db.syncQueue, db.avaliacoes, db.notas, db.frequencias, db.conteudos, db.anotacoes, db.fechamentos], async () => {
            if (item!.table === 'avaliacoes' && processed.rows[0]?.id && item!.localId && item!.operation !== 'DELETE') {
              await updateTempAvaliacaoId(item!.localId, String(processed.rows[0].id), JSON.parse(item!.payload));
            }
            await acknowledgeMutation(item!.table, JSON.parse(item!.payload), processed.rows);
            if (conflictCount === 0) {
              await Queue.markDone(item!.id!);
            } else {
              const nextPayload = keepConflictRecords(item!.table, JSON.parse(item!.payload) as MutationRecord, processed.conflicts);
              await db.syncQueue.update(item!.id!, {
                payload: JSON.stringify(nextPayload),
                operationId: crypto.randomUUID(),
                requestPayload: '',
                attempted: false,
              });
              await Queue.fail(item!.id!, `CONFLICT: ${conflictCount} registro(s) alterados em outro dispositivo`);
            }
          });
        } finally {
          clearTimeout(itemTimeout);
          activeController = null;
        }

        if (processed.conflicts.length === 0) {
          await logSync(item.table, item.operation, 'success');
          result.synced++;
          emit('itemSynced', { table: item.table, operation: item.operation });
        } else {
          const conflictMsg = `CONFLICT: ${processed.conflicts.length} registro(s) alterados em outro dispositivo`;
          result.failed++;
          result.errors.push(`${item.table}/${item.operation}: ${conflictMsg}`);
          emit('itemFailed', { table: item.table, error: conflictMsg, conflict: true });
          await logSync(item.table, item.operation, 'conflict', conflictMsg);
        }

      } catch (err) {
        const rawErrorMsg = err instanceof Error
          ? err.message
          : (typeof err === 'object' && err !== null && 'message' in err && typeof (err as { message?: unknown }).message === 'string')
            ? String((err as { message: string }).message)
            : (typeof err === 'object' && err !== null ? JSON.stringify(err) : String(err));

        // FIX #7: Extrair código de erro Supabase/Postgres para classificação precisa
        const errorCode = (err as { code?: string })?.code;
        // LGPD: Sanitizar PII antes de persistir no log
        const errorMsg = sanitizePII(rawErrorMsg);

        // Conflito de revisão não se resolve reenviando o mesmo payload.
        // O item sai da fila ativa e os lançamentos seguintes continuam.
        if (isConflictError(errorMsg, errorCode)) {
          await Queue.fail(item.id, `CONFLICT: ${errorMsg}`);
          await logSync(item.table, item.operation, 'error', `CONFLICT: ${errorMsg}`);
          result.failed++;
          result.errors.push(`${item.table}/${item.operation}: CONFLICT`);
          emit('itemFailed', { table: item.table, error: errorMsg, conflict: true });
        } else if (isNonRecoverableError(errorMsg, errorCode)) {
          await Queue.fail(item.id, `[DEAD_LETTER] ${errorMsg}`);
          await logSync(item.table, item.operation, 'error', `[DEAD_LETTER] ${errorMsg}`);
          result.failed++;
          result.errors.push(`${item.table}/${item.operation}: [DEAD_LETTER] ${errorMsg}`);
          emit('itemFailed', { table: item.table, error: errorMsg, deadLetter: true });
          reportWarning(`[SyncEngine DLQ] Item movido para dead-letter: ${item.table}/${item.operation}`, {
            table: item.table,
            operation: item.operation,
            error: errorMsg,
            errorCode,
          });
          // Continua para o próximo item em vez de parar
        } else {
        // Erro recuperável — retry com backoff
        // Interrupções do próprio app (troca de sessão, aba fechada, timeout local)
        // não são falhas do servidor: devolvem o item à fila sem gastar tentativa.
        if (isInterruption(errorMsg)) {
          await Queue.release(item.id);
          result.failed++;
          result.errors.push(`${item.table}/${item.operation}: ${errorMsg}`);
          emit('itemFailed', { table: item.table, error: errorMsg, interrupted: true });
          break;
        }
        await Queue.retry(item.id, errorMsg);
        await logSync(item.table, item.operation, 'error', errorMsg);
          result.failed++;
          // Se for erro de autenticação ou token JWT expirado,
          // tentar renovar a sessão do usuário e pausar o ciclo corrente
          // para não queimar tentativas de retry nem descartar dados legítimos.
          const isAuthError = isRecoverableAuthError(errorMsg, errorCode);

          if (isAuthError) {
            let refreshFailed = false;
            try {
              console.info('[SyncEngine] Erro de autenticação detectado durante sync. Tentando renovar sessão...');
              const refreshRes = await supabase.auth?.refreshSession?.();
              if (refreshRes?.error) {
                console.warn('[SyncEngine] Renovação de sessão falhou:', refreshRes.error);
                refreshFailed = true;
              }
            } catch (authErr) {
              console.warn('[SyncEngine] Não foi possível renovar sessão automaticamente:', authErr);
              refreshFailed = true;
            }

            const authMsg = refreshFailed
              ? 'Sessão expirada. Entre novamente para sincronizar os dados salvos.'
              : 'Sessão renovada. Sincronização continuará no próximo ciclo.';
            result.errors.push(authMsg);
            emit('itemFailed', { table: item.table, error: authMsg });
            break; // Parar o ciclo atual até haver autenticação válida
          }

          result.errors.push(`${item.table}/${item.operation}: ${errorMsg}`);
          emit('itemFailed', { table: item.table, error: errorMsg });

          // FIX P0-#3: Erros de dependência (avaliação pai pendente) NÃO devem
          // bloquear a fila inteira. Outros itens independentes podem ser sincronizados
          // enquanto a dependência é resolvida em ciclos futuros.
          // Apenas erros de rede/timeout (verdadeiramente recuperáveis por reconexão)
          // devem parar o loop, pois indicam que o servidor está inacessível.
          const isDependencyError = errorMsg.includes('Aguardando sincronização');
          if (!isDependencyError) {
            break; // Parar para erros de rede/timeout — servidor inacessível
          }
          // Para erros de dependência: continuar processando próximos itens
        }
      }

      // Próximo item
      item = itemsProcessed < MAX_ITEMS_PER_CYCLE ? await Queue.claimNext(ownerId) : undefined;
    }

    // FIX #15: Se atingiu o limite por ciclo, agendar continuação automática
    if (itemsProcessed >= MAX_ITEMS_PER_CYCLE) {
      const hasMore = await Queue.getPendingCount() > 0;
      if (hasMore) {
        console.info(`[SyncEngine] Limite de ${MAX_ITEMS_PER_CYCLE} itens atingido. Agendando próximo ciclo...`);
        scheduleSync();
      }
    }

    // FIX P2-#7: Calcular itens restantes após o ciclo
    result.remaining = await Queue.getPendingCount();

    // FIX C1/H5b: Reconciliação de registros locais sem item na fila.
    // Executada APENAS quando a fila está vazia para evitar timing issue
    // entre markDone e markLocalRecordSynced que causava reenfileiramento duplicado.
    if (result.remaining === 0) {
      await reconcileLocalRecords(ownerId);
    }

    const pending = await Queue.getAllPending();
    const dead = await Queue.getDeadLetterItems();
    const oldestMs = pending.reduce((min, row) => {
      const created = Date.parse(row.createdAt);
      return Number.isFinite(created) ? Math.min(min, created) : min;
    }, Number.POSITIVE_INFINITY);
    const oldestPendingHours = oldestMs === Number.POSITIVE_INFINITY ? 0 : Math.floor((Date.now() - oldestMs) / 3_600_000);
    if (dead.length > 0 || oldestPendingHours >= 24) {
      reportWarning('Fila de sincronização precisa de atenção', {
        pending: pending.length,
        deadLetter: dead.length,
        failed: result.failed,
        synced: result.synced,
        oldestPendingHours,
        durationMs: Date.now() - cycleStarted,
      });
    }

    const retryAt = pending.filter(i => i.ownerUserId === ownerId && i.retryAfter)
      .map(i => Date.parse(i.retryAfter!)).sort((a,b) => a-b)[0];
    if (retryAt && !_debounceTimer) _debounceTimer=setTimeout(() => { _debounceTimer=null; void syncAll(); },Math.max(1000,retryAt-Date.now()));
    setState(result.failed > 0 ? 'ERROR' : 'IDLE');
    emit('complete', result);

    // FIX M6: Limpeza proativa do IndexedDB após ciclo bem-sucedido.
    // D2 FIX: Prazo aumentado de 30 → 60 dias para preservar histórico offline
    // (professores podem precisar acessar dados de bimestres anteriores offline).
    // FIX M4: Limpeza de syncLogs antigos (> 60 dias) no mesmo ciclo.
    // Ambas as limpezas são assíncronas e não-bloqueantes. Erros são silenciosos.
    if (result.synced > 0) {
      setTimeout(() => {
        import('../services/offlineStorage').then(({ clearOldSyncedData }) => {
          clearOldSyncedData(60).then(deleted => {
            if (deleted > 0) {
              console.info(`[SyncEngine] Limpeza proativa: ${deleted} registros antigos removidos do IndexedDB.`);
            }
          }).catch(err => {
            console.warn('[SyncEngine] Limpeza proativa falhou (não-crítico):', err);
          });
        });

        // Limpar syncLogs com mais de 60 dias para evitar crescimento
        // ilimitado ao longo do ano letivo (pode acumular 10k+ entradas).
        const cutoff = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();
        db.syncLogs
          .where('timestamp').below(cutoff)
          .delete()
          .then(count => {
            if (count > 0) {
              console.info(`[SyncEngine] Limpeza de logs: ${count} entradas de syncLog removidas (> 60 dias).`);
            }
          })
          .catch(err => {
            console.warn('[SyncEngine] Limpeza de syncLogs falhou (não-crítico):', err);
          });
      }, 0);
    }

  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    result.errors.push(`Erro geral: ${errorMsg}`);
    setState('ERROR');
    emit('error', errorMsg);
  } finally {
    _isSyncing = false;
  }

  return result;
}

// ============================================================
// Detecção de erros não-recuperáveis (FIX #8)
// ============================================================


/**
 * Verifica se o erro é não-recuperável (retries não vão resolver).
 * Esses itens são movidos para dead letter para não bloquear a fila.
 *
 * FIX #7: Usar códigos de erro específicos do Supabase/PostgREST/Postgres em vez
 * de string matching genérico. Isso evita que erros 404 HTTP temporários (rede/deploy)
 * sejam incorretamente classificados como dead letter permanente.
 */
function isRecoverableAuthError(errorMsg: string, errorCode?: string): boolean {
  const msg = errorMsg.toLowerCase();
  return errorCode === 'PGRST301'
    || errorCode === '401'
    || msg.includes('sessão')
    || msg.includes('sessao')
    || msg.includes('jwt expired')
    || msg.includes('token is expired')
    || msg.includes('invalid refresh token')
    || msg.includes('refresh_token')
    || (errorCode === '42501' && msg.includes('permission denied for function apply_academic_mutation'));
}

function isConflictError(errorMsg: string, errorCode?: string): boolean {
  return errorCode === '40001' || errorMsg.toLowerCase().includes('conflict');
}

/**
 * O ciclo parou por causa do próprio cliente (sessão trocada, aba fechada,
 * timeout local do item) e não por uma resposta do servidor. Reenviar depois é
 * necessário, mas contabilizar tentativa aqui esgotaria o limite e esconderia o
 * item da UI (itens em `error` não entram na contagem de pendências).
 */
function isInterruption(errorMsg: string): boolean {
  const msg = errorMsg.toLowerCase();
  return msg.includes('sincronização interrompida')
    || msg.includes('sessão alterada')
    || msg.includes('[timeout]')
    || msg.includes('the operation was aborted');
}

function isNonRecoverableError(errorMsg: string, errorCode?: string): boolean {
  if (isRecoverableAuthError(errorMsg, errorCode)) return false;
  const msg = errorMsg.toLowerCase();

  // Códigos de erro do PostgREST/Postgres (fonte: https://postgrest.org/en/stable/references/errors.html)
  // NOTA: 'PGRST301' (JWT expired) e 42501 de sessão NÃO entram em dead letter.
  const deadLetterCodes = new Set([
    '23503', // foreign_key_violation
    '23505', // unique_violation
    '23514', // check_violation
    '42501', // insufficient_privilege
    '22P02', // invalid_text_representation
    'P0001', // raise_exception (ex: trigger de bimestre fechado, validações server-side)
    'PGRST116', // Resource Not Found (RLS bloqueando GET de recurso específico)
  ]);

  if (errorCode && deadLetterCodes.has(errorCode)) return true;

  // Fallback por substring — NÃO incluir 'not found' aqui (pode ser 404 HTTP transitório)
  return (
    msg.includes('row-level security') ||
    msg.includes('new row violates') ||
    msg.includes('violates foreign key') ||
    msg.includes('duplicate key') ||
    msg.includes('unique constraint') ||
    msg.includes('permission denied') ||
    msg.includes('violates check constraint') ||
    msg.includes('invalid input syntax')
    // REMOVIDO: 'not found' — pode ser 404 HTTP temporário (deploy, endpoint indisponível)
    // Se o Supabase retornar PGRST116 para registro não encontrado por RLS, usar o código acima.
  );
}

// ============================================================
// Sanitização de PII em logs de erro (LGPD)
// ============================================================

/**
 * Remove dados pessoais (nomes, CPFs, emails) de mensagens de erro
 * antes de persisti-las nos logs de sincronização.
 */
function sanitizePII(msg: string): string {
  let sanitized = msg;
  // CPFs: 000.000.000-00 ou 00000000000
  sanitized = sanitized.replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[CPF_REDACTED]');
  // Emails
  sanitized = sanitized.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[EMAIL_REDACTED]');
  // Nomes completos entre aspas (comum em erros de "nome = 'Fulano de Tal'")
  sanitized = sanitized.replace(/['"]([A-ZÁÉÍÓÚÃÕÂÊÎÔÛÇ][a-záéíóúãõâêîôûç]+(\s+[A-ZÁÉÍÓÚÃÕÂÊÎÔÛÇ][a-záéíóúãõâêîôûç]+)+)['"]/g, "'[NOME_REDACTED]'");
  return sanitized;
}

// ============================================================
// Tipos de Payloads para sanitização (evita 'any')
// ============================================================

interface FrequenciaPayload {
  turma_id: string; aluno_id: string; data: string;
  tempo: string; status?: string; participacao?: string; disciplina: string;
}

interface ConteudoPayload {
  turma_id: string; data: string; tempo: string;
  objetos?: unknown[]; habilidades?: unknown[]; descricao?: string; disciplina: string;
}

interface AvaliacaoPayload {
  turma_id: string; tipo: string; data: string; instrumento?: string;
  objetos?: Array<{ objeto?: string; unidade?: string }>;
  bimestre: string; valor_maximo?: number; disciplina: string;
  id?: string | number; parent_id?: string | number;
}

interface NotaPayload {
  avaliacao_id: string; aluno_id: string; valor: unknown;
}

interface FechamentoPayload {
  turma_id: string; disciplina: string; bimestre: string;
  status?: string; usuario_fechamento_id?: string;
}

interface SecurityLogPayload {
  user_id?: unknown; user_email?: unknown; action?: unknown;
  entity?: unknown; entity_id?: unknown; ip?: unknown;
  user_agent?: unknown; metadata?: unknown; created_at?: unknown;
}

// ============================================================
// Sanitização e Validação de Payloads (Segurança / Integridade)
// ============================================================

function sanitizeFrequencia(payload: FrequenciaPayload): Record<string, unknown> {
  return {
    // FIX M5: assertUUID valida formato antes de enviar ao Supabase
    turma_id: assertUUID(getTid(String(payload.turma_id)), 'turma_id'),
    aluno_id: assertUUID(payload.aluno_id, 'aluno_id'),
    data: String(payload.data),
    tempo: String(payload.tempo),
    status: String(payload.status || 'P'),
    participacao: String(payload.participacao || 'Presencial'),
    disciplina: String(payload.disciplina),
  };
}

function sanitizeAnotacao(payload: { turma_id: unknown; data: unknown; tempo: unknown; disciplina: unknown; texto: unknown }): Record<string, unknown> {
  const texto = String(payload.texto || '').replace(/<[^>]+>/g, '').trim();
  if (!texto || texto.length > 4000) throw new Error('[DEAD_LETTER] Anotação vazia ou longa demais.');
  return {
    turma_id: assertUUID(getTid(String(payload.turma_id)), 'turma_id'),
    data: String(payload.data),
    tempo: String(payload.tempo),
    disciplina: String(payload.disciplina),
    texto,
  };
}

function sanitizeConteudo(payload: ConteudoPayload): Record<string, unknown> {
  return {
    // FIX M5: assertUUID valida formato antes de enviar ao Supabase
    turma_id: assertUUID(getTid(String(payload.turma_id)), 'turma_id'),
    data: String(payload.data),
    tempo: String(payload.tempo),
    objetos: Array.isArray(payload.objetos) ? payload.objetos.map(String) : [],
    habilidades: Array.isArray(payload.habilidades) ? payload.habilidades.map(String) : [],
    descricao: String(payload.descricao || ''),
    disciplina: String(payload.disciplina),
  };
}

function sanitizeAvaliacao(payload: AvaliacaoPayload): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {
    // FIX M5: assertUUID valida formato antes de enviar ao Supabase
    turma_id: assertUUID(getTid(String(payload.turma_id)), 'turma_id'),
    tipo: String(payload.tipo),
    data: String(payload.data),
    instrumento: String(payload.instrumento || ''),
    objetos: Array.isArray(payload.objetos)
      ? payload.objetos.map((obj) => ({
          objeto: String(obj?.objeto || ''),
          unidade: String(obj?.unidade || ''),
        }))
      : [],
    bimestre: String(payload.bimestre),
    valor_maximo: (() => { const vm = Number(payload.valor_maximo || 10); return (vm > 0 && vm <= 1000) ? vm : 10; })(),
    disciplina: String(payload.disciplina),
  };

  if (payload.id && !String(payload.id).startsWith('temp_') && !String(payload.id).startsWith('local_')) {
    sanitized.id = String(payload.id);
  }
  if (payload.parent_id !== undefined && payload.parent_id !== null && payload.parent_id !== '') {
    const parentStr = String(payload.parent_id);
    if (!parentStr.startsWith('temp_') && !parentStr.startsWith('local_')) {
      const parentNum = Number(parentStr);
      sanitized.parent_id = !isNaN(parentNum) ? parentNum : parentStr;
    }
  }

  return sanitized;
}

function sanitizeNota(payload: NotaPayload): Record<string, unknown> {
  const valor = Number(payload.valor);
  if (isNaN(valor) || valor < 0 || valor > 1000) {
    throw new Error(`Valor de nota inválido: ${payload.valor} (deve ser numérico entre 0 e 1000)`);
  }
  const avIdStr = String(payload.avaliacao_id ?? '').trim();
  if (!avIdStr) {
    throw new Error(`[DEAD_LETTER] Campo 'avaliacao_id' está ausente ou vazio.`);
  }

  // avaliacao_id no Supabase PostgreSQL é BIGINT.
  // Permite tanto ID numérico inteiro quanto IDs temporários do cliente (temp_* / local_*).
  let parsedAvId: string | number = avIdStr;
  if (!avIdStr.startsWith('temp_') && !avIdStr.startsWith('local_')) {
    const num = Number(avIdStr);
    if (!Number.isInteger(num) || num <= 0) {
      throw new Error(`[DEAD_LETTER] Campo 'avaliacao_id' deve ser um número inteiro positivo ou ID temporário: ${avIdStr}`);
    }
    parsedAvId = num;
  }

  return {
    avaliacao_id: parsedAvId,
    aluno_id: assertUUID(payload.aluno_id, 'aluno_id'),
    valor,
  };
}

function sanitizeFechamento(payload: FechamentoPayload): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {
    // FIX M5: assertUUID valida formato antes de enviar ao Supabase
    turma_id: assertUUID(getTid(String(payload.turma_id)), 'turma_id'),
    disciplina: String(payload.disciplina),
    bimestre: String(payload.bimestre),
    status: String(payload.status || 'FECHADO'),
  };
  if (payload.usuario_fechamento_id) {
    // Validar UUID se presente
    sanitized.usuario_fechamento_id = assertUUID(payload.usuario_fechamento_id, 'usuario_fechamento_id');
  }
  return sanitized;
}

/**
 * FIX C2: Sanitiza payload de security_logs antes de enviar ao Supabase.
 * Antes, o payload era enviado direto da fila sem validação — um atacante
 * que manipulasse o IndexedDB via DevTools poderia injetar campos arbitrários.
 */
function sanitizeSecurityLog(payload: SecurityLogPayload): Record<string, unknown> {
  const ALLOWED_ACTIONS = ['LOGIN', 'LOGIN_FAILED', 'PERSONAL_DATA_CHANGE', 'DATA_EXPORT', 'DATA_DELETION', 'PERMISSION_CHANGE', 'ADMIN_ACCESS'];
  const action = String(payload.action || '');
  if (!ALLOWED_ACTIONS.includes(action)) {
    throw new Error(`[DEAD_LETTER] Ação de security log inválida: ${action}`);
  }

  const sanitized: Record<string, unknown> = {
    action,
    created_at: payload.created_at ? String(payload.created_at) : now(),
    ip: null, // IP resolvido server-side
  };

  // user_id: UUID ou null
  if (payload.user_id) {
    try {
      sanitized.user_id = assertUUID(payload.user_id, 'user_id');
    } catch {
      sanitized.user_id = null; // Não bloquear log por user_id inválido
    }
  } else {
    sanitized.user_id = null;
  }

  // user_email: hash SHA-256 ou null (nunca email em texto plano)
  sanitized.user_email = payload.user_email ? String(payload.user_email).substring(0, 256) : null;

  // entity/entity_id: strings limitadas
  sanitized.entity = payload.entity ? String(payload.entity).substring(0, 100) : null;
  sanitized.entity_id = payload.entity_id ? String(payload.entity_id).substring(0, 100) : null;

  // user_agent: sanitizar HTML e truncar
  sanitized.user_agent = payload.user_agent
    ? String(payload.user_agent).replace(/<[^>]*>/g, '').substring(0, 512)
    : null;

  // metadata: objeto JSON limitado (sem campos sensíveis)
  if (payload.metadata && typeof payload.metadata === 'object') {
    const meta = { ...(payload.metadata as Record<string, unknown>) };
    const sensitiveKeys = ['password', 'senha', 'token', 'access_token', 'jwt', 'secret'];
    for (const key of Object.keys(meta)) {
      if (sensitiveKeys.some(sk => key.toLowerCase().includes(sk))) {
        meta[key] = '[REDACTED]';
      }
    }
    // Limitar tamanho total do JSON de metadata
    const metaStr = JSON.stringify(meta);
    sanitized.metadata = metaStr.length > 4096 ? { _truncated: true } : meta;
  } else {
    sanitized.metadata = null;
  }

  return sanitized;
}

// ============================================================
// Processamento de itens individuais
// ============================================================

// FIX M1: signal opcional para timeout por item
async function processItem(item: SyncQueueItem, signal: AbortSignal): Promise<{ rows: MutationRecord[]; conflicts: MutationRecord[] }> {
  if (signal.aborted) throw signal.reason;
  const {data:{session},error:authError} = await supabase.auth.getSession();
  if (authError || !session || session.user.id !== item.ownerUserId) throw new Error('Sessão não pertence à operação pendente');
  let payload: MutationRecord;
  try { payload = JSON.parse(item.payload) as MutationRecord; }
  catch { throw new Error('[DEAD_LETTER] Payload local inválido; exporte a pendência para recuperação.'); }
  if (item.table === 'security_logs') {
    const {error} = await supabase.from('security_logs').insert([sanitizeSecurityLog(payload)]).abortSignal(signal);
    if (error) throw error;
    return { rows: [], conflicts: [] };
  }
  if (item.table === 'pareceres_descritivos') {
    const turmaId = assertUUID(payload.turma_id, 'turma_id');
    const alunoId = assertUUID(payload.aluno_id, 'aluno_id');
    const periodo = String(payload.periodo ?? '').trim();
    const disciplina = String(payload.disciplina ?? 'GERAL').trim() || 'GERAL';
    const textoParecer = String(payload.texto_parecer ?? '').trim();
    const campos = Array.isArray(payload.campos_experiencia)
      ? payload.campos_experiencia.map((c) => String(c)).filter(Boolean)
      : [];
    if (!periodo || !textoParecer) {
      throw new Error('[DEAD_LETTER] Parecer descritivo sem período ou texto.');
    }
    const upsertRow = {
      turma_id: turmaId,
      aluno_id: alunoId,
      periodo,
      disciplina,
      texto_parecer: textoParecer,
      campos_experiencia: campos,
      autor_id: payload.autor_id ? String(payload.autor_id) : null,
    };
    const { data: savedRow, error } = await supabase
      .from('pareceres_descritivos')
      .upsert(upsertRow, { onConflict: 'turma_id,aluno_id,periodo,disciplina' })
      .select('id')
      .abortSignal(signal)
      .single();
    if (error) throw error;
    if (item.localId) {
      await db.pareceres_descritivos.update(item.localId, {
        id: savedRow?.id,
        syncStatus: 'synced',
        updatedAt: now(),
      });
    }
    return { rows: [], conflicts: [] };
  }
  let wire: MutationRecord;
  if (item.requestPayload) {
    wire = JSON.parse(item.requestPayload);
  } else {
    const resolveId = async (id: unknown): Promise<unknown> => {
      if (!String(id).startsWith('temp_') && !String(id).startsWith('local_')) return id;
      const av = await db.avaliacoes.filter(a => a.clientTempId===id || a.id===id || `local_${a.localId}`===id || `temp_${a.localId}`===id).first();
      const canonical = av?.serverId || av?.id;
      if (!canonical || String(canonical).startsWith('temp_') || String(canonical).startsWith('local_')) {
        throw new Error('Aguardando sincronização da avaliação no servidor');
      }
      return canonical;
    };
    const prepare = async (record: MutationRecord): Promise<MutationRecord> => {
      const r = {...record};
      if (r.avaliacao_id) r.avaliacao_id=await resolveId(r.avaliacao_id);
      if (r.parent_id) r.parent_id=await resolveId(r.parent_id);
      if (item.table==='avaliacoes' && r.id && item.operation !== 'INSERT') r.id=await resolveId(r.id);
      if (item.operation==='DELETE') return r;
      let clean: MutationRecord;
      switch(item.table) {
        case 'frequencias': clean=sanitizeFrequencia(r as unknown as FrequenciaPayload); break;
        case 'conteudos': clean=sanitizeConteudo(r as unknown as ConteudoPayload); break;
        case 'anotacoes': clean=sanitizeAnotacao(r as unknown as { turma_id: unknown; data: unknown; tempo: unknown; disciplina: unknown; texto: unknown }); break;
        case 'avaliacoes': clean=sanitizeAvaliacao(r as unknown as AvaliacaoPayload); break;
        case 'notas': clean=sanitizeNota(r as unknown as NotaPayload); break;
        case 'fechamentos': clean=sanitizeFechamento(r as unknown as FechamentoPayload); break;
        default: throw new Error('[DEAD_LETTER] Tabela desconhecida');
      }
      return {...clean,_expected_revision:r._expected_revision ?? 0};
    };
    wire = Array.isArray(payload.records)
      ? {...payload,records:await Promise.all(payload.records.map(prepare))}
      : await prepare(payload);
    // Persist exact wire request before sending; retries after lost responses reuse it.
    await db.syncQueue.update(item.id!, {requestPayload:JSON.stringify(wire), attempted:true});
  }
  const operationId = item.operationId || crypto.randomUUID();
  if (!item.operationId && item.id) {
    await db.syncQueue.update(item.id, { operationId });
    item.operationId = operationId;
  }
  const {data,error} = await supabase.rpc('apply_academic_mutation', {
    p_table:item.table,p_operation:item.operation,p_payload:wire,p_operation_id:operationId,
  }).abortSignal(signal);
  if (error) throw error;
  if (isPartialMutation(data)) return { rows: data.applied, conflicts: data.conflicts };
  return { rows: normalizeMutationResponse(data ?? [], wire), conflicts: [] };
}

async function updateTempAvaliacaoId(localId: number, serverId: string, original: MutationRecord): Promise<void> {
  const timestamp = now();
  const localRecord = await db.avaliacoes.get(localId);
  const tempIdFromRecord = localRecord?.id ? String(localRecord.id) : null;
  const serverIdFromRecord = localRecord?.serverId ? String(localRecord.serverId) : null;
  // FIX C4: O id temporário gerado pela UI (temp_<Date.now>) fica em clientTempId.
  // Sem ele, notas enfileiradas com esse id nunca eram resolvidas.
  const clientTempId = localRecord?.clientTempId ? String(localRecord.clientTempId) : null;

  // O localId é um contador do Dexie e pode coincidir numericamente com um id
  // de servidor (BIGINT começa em 1). Tratá-lo como alias "nu" fazia as notas de
  // outra avaliação serem reatribuídas a esta; só os prefixos são inequívocos.
  const possibleTempIds = new Set([
    String(original.id || ''),
    String(original.clientTempId || ''),
    `temp_${localId}`,
    `local_${localId}`,
  ]);
  if (tempIdFromRecord) possibleTempIds.add(tempIdFromRecord);
  if (serverIdFromRecord) possibleTempIds.add(serverIdFromRecord);
  if (clientTempId) possibleTempIds.add(clientTempId);

  await db.transaction('rw', [db.avaliacoes, db.notas, db.syncQueue], async () => {
    // 1. Atualizar registro local da avaliação
    await db.avaliacoes.update(localId, {
      id: serverId,
      serverId: serverId,
      updatedAt: timestamp,
    });

    // 2. Atualizar notas locais associadas
    const notasAfetadas = await db.notas.filter(n => possibleTempIds.has(String(n.avaliacao_id))).toArray();
    for (const nota of notasAfetadas) {
      if (nota.localId) {
        await db.notas.update(nota.localId, {
          avaliacao_id: serverId,
          updatedAt: timestamp,
        });
      }
    }

    // 3. Atualizar payloads das operações pendentes/erros de notas e avaliações na fila (syncQueue)
    // FIX A3: Filtrar por tabela em vez de carregar toda a fila (até 5000 itens).
    // Apenas itens de 'notas' e 'avaliacoes' precisam de atualização de ID temporário.
    const queueItems = await db.syncQueue.where('table').anyOf(['notas', 'avaliacoes']).toArray();
    for (const item of queueItems) {
      if (item.attempted || item.ownerUserId !== offlineOwner()) continue;
      let payloadChanged = false;
      let payloadObj: Record<string, unknown>;
      try {
        payloadObj = JSON.parse(item.payload);
      } catch {
        console.warn(`[SyncEngine] Payload corrompido na fila (id=${item.id}, table=${item.table}) - pulando atualização de ID temporário`);
        continue;
      }

      // Se for a tabela notas
      if (item.table === 'notas') {
        if (possibleTempIds.has(String(payloadObj.avaliacao_id))) {
          payloadObj.avaliacao_id = serverId;
          payloadChanged = true;
        }
        if (Array.isArray(payloadObj.records)) {
          payloadObj.records = payloadObj.records.map((r: Record<string, unknown>) => {
            if (possibleTempIds.has(String(r.avaliacao_id))) {
              r.avaliacao_id = serverId;
              payloadChanged = true;
            }
            return r;
          });
        }
      }

      // Se for tabela avaliacoes
      if (item.table === 'avaliacoes') {
        if (item.localId === localId || possibleTempIds.has(String(payloadObj.id))) {
          payloadObj.id = serverId;
          payloadChanged = true;
        }
        if (possibleTempIds.has(String(payloadObj.parent_id))) {
          payloadObj.parent_id = serverId;
          payloadChanged = true;
        }
      }

      if (payloadChanged && payloadObj._expected && typeof payloadObj._expected === 'object') {
        const expected = payloadObj._expected as Record<string,number>;
        for (const [key, revision] of Object.entries(expected)) {
          const parts = JSON.parse(key) as (string|null)[];
          if (parts[0] && possibleTempIds.has(parts[0])) {
            delete expected[key]; parts[0] = serverId;
            expected['['+parts.map(p => JSON.stringify(p)).join(', ')+']'] = revision;
          }
        }
      }
      if (payloadChanged && item.id) {
        const newHash = await keepTransactionAlive(hashOperation(item.table, item.operation, payloadObj));
        await db.syncQueue.update(item.id, {
          payload: JSON.stringify(payloadObj),
          hash: newHash,
          status: 'pending',
          retryCount: 0,
          lastError: undefined,
          updatedAt: timestamp,
        });
      }
    }
  });
}

/** Repara automaticamente itens na fila marcados com erro que possuem ID temporário ou turma_id composto */
async function autoRepairDeadLetters(ownerId?: string): Promise<void> {
  try {
    // FIX P2: Filtrar apenas itens que podem precisar de reparo (error/pending)
    // em vez de carregar toda a fila (até 5000 itens) na memória.
    // Itens 'done' já foram deletados e 'processing' não devem ser tocados.
    const queueItems = (await db.syncQueue
      .where('status').anyOf(['error', 'pending'])
      .toArray()).filter(i => !ownerId || !i.ownerUserId || i.ownerUserId === ownerId);
    // FIX P2: Carregar apenas avaliações que já têm serverId ou ID não-temporário,
    // em vez de toda a tabela. Apenas essas são úteis para o mapeamento de reparo.
    const allLocalAvaliacoes = typeof db.avaliacoes?.filter === 'function'
      ? await db.avaliacoes.filter(av =>
          (!ownerId || !av.ownerUserId || av.ownerUserId === ownerId) &&
          !!(av.serverId || (av.id && !String(av.id).startsWith('temp_') && !String(av.id).startsWith('local_')))
        ).toArray()
      : [];

    // Mapeamento de IDs temporários para o serverId / UUID real da avaliação
    const tempToRealMap = new Map<string, string>();
    for (const av of allLocalAvaliacoes) {
      if (av.serverId || (av.id && !String(av.id).startsWith('temp_') && !String(av.id).startsWith('local_'))) {
        const realId = String(av.serverId || av.id);
        if (av.id) tempToRealMap.set(String(av.id), realId);
        if (av.localId) {
          // Só as formas prefixadas são seguras: o localId é um contador e pode
          // coincidir com o id de servidor de OUTRA avaliação.
          tempToRealMap.set(`temp_${av.localId}`, realId);
          tempToRealMap.set(`local_${av.localId}`, realId);
        }
        // FIX C4: mapear também o id temporário gerado pela UI (temp_<Date.now>)
        if (av.clientTempId) tempToRealMap.set(String(av.clientTempId), realId);
      }
    }

    for (const item of queueItems) {
      if (item.attempted || item.lastError?.includes('CONFLICT')) continue;
      let payloadObj: Record<string, unknown>;
      try {
        payloadObj = JSON.parse(item.payload);
      } catch {
        continue;
      }

      let repaired = false;

      // 1. Auto-reparo de turma_id composto (ex: UUID||Componente)
      if (payloadObj.turma_id && String(payloadObj.turma_id).includes('||')) {
        const cleanTurmaId = getTid(String(payloadObj.turma_id));
        payloadObj.turma_id = cleanTurmaId;
        repaired = true;
      }

      // 2. Auto-reparo de notas com avaliacao_id temporário
      if (item.table === 'notas') {
        const repairedAvIds = new Map<string, string>();
        if (payloadObj.avaliacao_id && tempToRealMap.has(String(payloadObj.avaliacao_id))) {
          const oldId = String(payloadObj.avaliacao_id);
          const newId = tempToRealMap.get(oldId)!;
          payloadObj.avaliacao_id = newId;
          repairedAvIds.set(oldId, newId);
          repaired = true;
        }
        if (Array.isArray(payloadObj.records)) {
          payloadObj.records = payloadObj.records.map((r: Record<string, unknown>) => {
            if (r && r.avaliacao_id && tempToRealMap.has(String(r.avaliacao_id))) {
              const oldId = String(r.avaliacao_id);
              const newId = tempToRealMap.get(oldId)!;
              repairedAvIds.set(oldId, newId);
              repaired = true;
              return { ...r, avaliacao_id: newId };
            }
            return r;
          });
        }
        // Atualizar também na tabela local db.notas para que coincidam com o ID oficial
        if (repairedAvIds.size > 0) {
          const timestamp = now();
          for (const [oldAvId, newAvId] of repairedAvIds.entries()) {
            const notasLocais = await db.notas.where('avaliacao_id').equals(oldAvId).toArray();
            for (const nl of notasLocais) {
              if (nl.localId) {
                await db.notas.update(nl.localId, { avaliacao_id: newAvId, updatedAt: timestamp });
              }
            }
          }
        }
      }

      // 3. Auto-reparo de avaliações filhas (RP/2CH) com parent_id temporário
      if (item.table === 'avaliacoes' && payloadObj.parent_id) {
        const pStr = String(payloadObj.parent_id);
        if (tempToRealMap.has(pStr)) {
          payloadObj.parent_id = tempToRealMap.get(pStr);
          repaired = true;
        }
      }

      if (repaired && item.id) {
        const newHash = await keepTransactionAlive(hashOperation(item.table, item.operation, payloadObj));
        await db.syncQueue.update(item.id, {
          payload: JSON.stringify(payloadObj),
          hash: newHash,
          status: 'pending',
          retryCount: 0,
          retryAfter: undefined,
          lastError: undefined,
          updatedAt: now(),
        });
        console.info(`[SyncEngine] Item em fila id=${item.id} (${item.table}) auto-reparado com sucesso.`);
      }
    }
  } catch (err) {
    console.warn('[SyncEngine] Falha ao tentar auto-reparar dead letters:', err);
  }
}

/** FIX H5b: Reconciliação — reenfileira registros locais 'pending'/'error' que
 *  ficaram sem item correspondente na fila (ex: falha entre a escrita local e o
 *  enqueue, ou item purgado por engano). Cura a perda silenciosa de dados onde
 *  o registro nunca chegaria ao servidor. */
async function reconcileLocalRecords(ownerId?: string): Promise<void> {
  try {
    // Guarda defensiva: em ambientes de teste ou schemas antigos a tabela pode
    // não expor .filter() — a reconciliação é otimização, não pode quebrar o sync.
    if (typeof (db as { frequencias?: { filter?: unknown } }).frequencias?.filter !== 'function') {
      return;
    }

    const belongsToOwner = (rec: { ownerUserId?: string }) =>
      !ownerId || !rec.ownerUserId || rec.ownerUserId === ownerId;

    // P1 FIX: Usar queries por tabela via índice em vez de db.syncQueue.toArray()
    // (full scan). Com MAX_QUEUE_SIZE=5000, o toArray() poderia carregar até 5000
    // objetos JSON em memória a cada ciclo. As queries por tabela carregam apenas
    // os itens relevantes para cada entidade.

    // --- Conteudos (chave composta) ---
    // Verificar TODA a fila da tabela para não duplicar operação já enfileirada por outro usuário
    const conteudoQueueItems = await db.syncQueue.where('table').equals('conteudos').toArray();
    const conteudoKeys = new Set<string>();
    for (const i of conteudoQueueItems) {
      try {
        const p = JSON.parse(i.payload) as Record<string, unknown>;
        conteudoKeys.add(`${p.turma_id}|${p.data}|${p.tempo}|${p.disciplina}`);
      } catch { continue; }
    }
    // Reconciliar apenas registros com pendência legítima (ignora 'error' para não ressuscitar dead letters)
    const unsyncedConteudos = (await db.conteudos.where('syncStatus').equals('pending').toArray()).filter(belongsToOwner);
    for (const c of unsyncedConteudos) {
      const key = `${c.turma_id}|${c.data}|${c.tempo}|${c.disciplina}`;
      if (conteudoKeys.has(key)) continue;
      await Queue.enqueue('conteudos', 'UPSERT', {
        turma_id: c.turma_id,
        data: c.data,
        tempo: c.tempo,
        objetos: c.objetos,
        habilidades: c.habilidades,
        descricao: c.descricao,
        disciplina: c.disciplina,
      });
      console.info(`[SyncEngine] Reconciliação: reenfileirado conteudo ${key}`);
    }

    // --- Frequencias (chave composta por registro, batches agrupados por dia) ---
    const freqQueueItems = await db.syncQueue.where('table').equals('frequencias').toArray();
    const freqKeys = new Set<string>();
    for (const i of freqQueueItems) {
      try {
        const p = JSON.parse(i.payload) as Record<string, unknown>;
        const recs = Array.isArray(p.records) ? p.records : [p];
        for (const r of recs) {
          const rr = r as Record<string, unknown>;
          freqKeys.add(`${rr.turma_id}|${rr.aluno_id}|${rr.data}|${rr.tempo}|${rr.disciplina}`);
        }
      } catch { continue; }
    }
    const unsyncedFreqs = (await db.frequencias.where('syncStatus').equals('pending').toArray()).filter(belongsToOwner);
    const missingFreqs = unsyncedFreqs.filter(
      f => !freqKeys.has(`${f.turma_id}|${f.aluno_id}|${f.data}|${f.tempo}|${f.disciplina}`)
    );
    if (missingFreqs.length > 0) {
      const byDay = new Map<string, LocalFrequencia[]>();
      for (const f of missingFreqs) {
        const k = `${f.turma_id}|${f.data}|${f.tempo}|${f.disciplina}`;
        const arr = byDay.get(k) ?? [];
        arr.push(f);
        byDay.set(k, arr);
      }
      for (const batch of byDay.values()) {
        await Queue.enqueue('frequencias', 'UPSERT', {
          records: batch.map(f => ({
            turma_id: f.turma_id,
            aluno_id: f.aluno_id,
            data: f.data,
            tempo: f.tempo,
            status: f.status,
            participacao: f.participacao,
            disciplina: f.disciplina,
          })),
        });
        console.info(`[SyncEngine] Reconciliação: reenfileirado batch de ${batch.length} frequencias`);
      }
    }

    // --- Avaliacoes (via localId) ---
    const avaliacaoQueueItems = await db.syncQueue.where('table').equals('avaliacoes').toArray();
    const avaliacaoQueueIds = new Set(
      avaliacaoQueueItems.map(i => i.localId).filter(Boolean)
    );
    // FIX P1: Usar índice syncStatus em vez de filter() JavaScript (full scan)
    const unsyncedAvs = (await db.avaliacoes.where('syncStatus').anyOf(['pending', 'error']).toArray()).filter(belongsToOwner);
    for (const a of unsyncedAvs) {
      if (a.localId && avaliacaoQueueIds.has(a.localId)) continue;
      await Queue.enqueue('avaliacoes', a.id && !String(a.id).startsWith('temp_') ? 'UPDATE' : 'INSERT', {
        ...(a.id && !String(a.id).startsWith('temp_') ? { id: a.id } : {}),
        turma_id: a.turma_id,
        tipo: a.tipo,
        data: a.data,
        instrumento: a.instrumento,
        objetos: a.objetos,
        bimestre: a.bimestre,
        valor_maximo: a.valor_maximo,
        disciplina: a.disciplina,
        parent_id: a.parent_id,
      }, a.localId);
      console.info(`[SyncEngine] Reconciliação: reenfileirada avaliacao localId=${a.localId}`);
    }

    // --- Notas ---
    // D1 FIX: Carrega itens de notas via índice (P1) e inclui items com status
    // 'error' não-dead-letter no set de chaves (D1). Sem isso, uma nota com item
    // de erro na fila seria reenfileirada desnecessariamente na reconciliação,
    // podendo criar operações duplicadas no servidor.
    const notaQueueItems = await db.syncQueue.where('table').equals('notas').toArray();
    const notaKeys = new Set<string>();
    for (const i of notaQueueItems) {
      // Incluir todos os status (pending, processing, error) — inclusive error
      // não-dead-letter — para evitar reenfileirar notas que já têm item na fila.
      try {
        const p = JSON.parse(i.payload) as Record<string, unknown>;
        const recs = Array.isArray(p.records) ? p.records : [p];
        for (const r of recs) {
          const rr = r as Record<string, unknown>;
          notaKeys.add(`${rr.avaliacao_id}|${rr.aluno_id}`);
        }
      } catch { continue; }
    }
    // FIX P1: Usar índice syncStatus em vez de filter() JavaScript (full scan)
    const unsyncedNotas = (await db.notas.where('syncStatus').anyOf(['pending', 'error']).toArray()).filter(belongsToOwner);

    // Mapear avaliações locais completas para resolver IDs temporários em db.notas
    const allLocalAvs = typeof db.avaliacoes?.toArray === 'function'
      ? (await db.avaliacoes.toArray()).filter(belongsToOwner)
      : [];
    const tempToCanonicalAvMap = new Map<string, string>();
    for (const av of allLocalAvs) {
      const canonicalId = av.serverId || (av.id && !String(av.id).startsWith('temp_') && !String(av.id).startsWith('local_') ? String(av.id) : null);
      if (canonicalId) {
        if (av.id) tempToCanonicalAvMap.set(String(av.id), canonicalId);
        if (av.serverId) tempToCanonicalAvMap.set(String(av.serverId), canonicalId);
        if (av.clientTempId) tempToCanonicalAvMap.set(String(av.clientTempId), canonicalId);
        if (av.localId) {
          // O localId puro não é alias: colide com ids de servidor de outras avaliações.
          tempToCanonicalAvMap.set(`temp_${av.localId}`, canonicalId);
          tempToCanonicalAvMap.set(`local_${av.localId}`, canonicalId);
        }
      }
    }

    // Atualizar avaliacao_id em db.notas se apontava para ID temporário que já tem equivalente no servidor
    for (const n of unsyncedNotas) {
      if (tempToCanonicalAvMap.has(n.avaliacao_id) && n.localId) {
        const resolvedId = tempToCanonicalAvMap.get(n.avaliacao_id)!;
        if (resolvedId !== n.avaliacao_id) {
          await db.notas.update(n.localId, { avaliacao_id: resolvedId, updatedAt: now() });
          n.avaliacao_id = resolvedId;
        }
      }
    }

    const missingNotas = unsyncedNotas.filter(n => !notaKeys.has(`${n.avaliacao_id}|${n.aluno_id}`));
    // Evitar reenfileirar notas cuja avaliação ainda não sincronizou (ids temporários verdadeiros)
    const resolvableAvIds = new Set<string>();
    if (missingNotas.length > 0) {
      for (const av of allLocalAvs) {
        if (av.serverId) resolvableAvIds.add(String(av.serverId));
        if (av.id && !String(av.id).startsWith('temp_') && !String(av.id).startsWith('local_')) resolvableAvIds.add(String(av.id));
      }
    }
    const byAvaliacao = new Map<string, LocalNota[]>();
    for (const n of missingNotas) {
      const avKey = resolvableAvIds.has(n.avaliacao_id) ? n.avaliacao_id : null;
      if (!avKey) continue;
      const arr = byAvaliacao.get(avKey) ?? [];
      arr.push(n);
      byAvaliacao.set(avKey, arr);
    }
    for (const batch of byAvaliacao.values()) {
      await Queue.enqueue('notas', 'UPSERT', {
        records: batch.map(n => ({
          avaliacao_id: n.avaliacao_id,
          aluno_id: n.aluno_id,
          valor: n.valor,
        })),
      });
      console.info(`[SyncEngine] Reconciliação: reenfileirado batch de ${batch.length} notas`);
    }

    // --- Fechamentos (chave composta) ---
    const fechamentoQueueItems = await db.syncQueue.where('table').equals('fechamentos').toArray();
    const fechamentoKeys = new Set<string>();
    for (const i of fechamentoQueueItems) {
      try {
        const p = JSON.parse(i.payload) as Record<string, unknown>;
        fechamentoKeys.add(`${p.turma_id}|${p.disciplina}|${p.bimestre}`);
      } catch { continue; }
    }
    // FIX P1: Usar índice syncStatus em vez de filter() JavaScript (full scan)
    const unsyncedFechamentos = (await db.fechamentos.where('syncStatus').anyOf(['pending', 'error']).toArray()).filter(belongsToOwner);
    for (const f of unsyncedFechamentos) {
      const key = `${f.turma_id}|${f.disciplina}|${f.bimestre}`;
      if (fechamentoKeys.has(key)) continue;
      await Queue.enqueue('fechamentos', 'UPSERT', {
        turma_id: f.turma_id,
        disciplina: f.disciplina,
        bimestre: f.bimestre,
        status: f.status,
        usuario_fechamento_id: f.usuario_fechamento_id,
      });
      console.info(`[SyncEngine] Reconciliação: reenfileirado fechamento ${key}`);
    }
  } catch (err) {
    console.warn('[SyncEngine] Falha na reconciliação de registros locais:', err);
  }
}

/** Registra log de sincronização */
async function logSync(table: string, operation: string, status: 'success' | 'error' | 'conflict', details?: string): Promise<void> {
  try {
    const entry: SyncLogEntry = {
      timestamp: now(),
      table,
      operation: operation as SyncLogEntry['operation'],
      status,
      details,
    };
    await db.syncLogs.add(entry);
  } catch (err) {
    console.warn(`[SyncEngine] Falha ao registrar log de sincronização para ${table}/${operation}:`, err);
  }
}

/** Retorna logs recentes de sincronização */
export async function getRecentLogs(limit: number = 50): Promise<SyncLogEntry[]> {
  return db.syncLogs
    .orderBy('timestamp')
    .reverse()
    .limit(limit)
    .toArray();
}

/** Verifica se há itens pendentes na fila */
export async function hasPendingItems(): Promise<boolean> {
  const count = await Queue.getPendingCount();
  return count > 0;
}

/** Retorna estatísticas da fila */
export async function getQueueStats() {
  return Queue.getQueueStats();
}

/** Tenta reprocessar itens com erro */
export async function retryErrors(): Promise<number> {
  await autoRepairDeadLetters();
  // FIX H5c: ação explícita do usuário — zera o backoff e tenta novamente todos
  // os itens não-dead-letter.
  const count = await Queue.retryAllErrors(true);
  // FIX R1: Apenas agendar sync quando há itens recuperados. Antes, syncAll()
  // era chamado quando count === 0, causando execução redundante de
  // autoRepairDeadLetters() e retryAllErrors() dentro de _runSyncAll().
  if (count > 0) {
    scheduleSync();
  }
  return count;
}

/** Tenta reprocessar itens marcados como dead letter após intervenção ou correção */
export async function retryDeadLetters(): Promise<number> {
  await autoRepairDeadLetters();
  const count = await Queue.retryDeadLetterItems();
  if (count > 0) {
    scheduleSync();
  }
  return count;
}
