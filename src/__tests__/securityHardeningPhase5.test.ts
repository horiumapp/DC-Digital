// @vitest-environment node
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';

const storage = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => storage.set(k, String(v)),
  removeItem: (k: string) => storage.delete(k),
  clear: () => storage.clear(),
});

const { mockRpc, mockGetSession, mockRefreshSession } = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockGetSession: vi.fn(),
  mockRefreshSession: vi.fn(),
}));

vi.mock('../utils/network', () => ({
  pingInternet: vi.fn(async () => true),
  pingSupabase: vi.fn(async () => true),
}));

vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: mockRpc,
    auth: {
      getSession: mockGetSession,
      refreshSession: mockRefreshSession,
    },
  },
}));

import { db, now } from '../lib/db';
import { setOfflineOwner } from '../services/offlineIdentity';
import {
  cacheUser,
  getCachedUser,
  getPendingCountForOwner,
  saveFrequenciasBulk,
} from '../services/offlineStorage';
import { syncAll, cancelSync } from '../services/syncEngine';

const ownerA = '00000000-0000-4000-8000-0000000000a1';
const ownerB = '00000000-0000-4000-8000-0000000000b2';
const turmaId = '00000000-0000-4000-8000-0000000000aa';

describe('Fase 5/6 — Hardening Offline, Sync & Edge Functions', () => {
  beforeEach(async () => {
    await db.open();
    await Promise.all(db.tables.map((t) => t.clear()));
    storage.clear();
    mockRpc.mockReset();
    mockGetSession.mockReset();
    mockRefreshSession.mockReset();
    setOfflineOwner(null);
  });

  afterAll(() => db.close());

  it('getCachedUser falha fechado sem userId/offlineOwner e criptografa PII em cachedUsers', async () => {
    await cacheUser({
      id: ownerA,
      email: 'prof.a@escola.local',
      name: 'Professora A',
      role: 'PROFESSOR',
      title: 'Professora',
      cachedAt: now(),
    });

    const rawRow = await db.cachedUsers.get(ownerA);
    expect(rawRow).toBeDefined();
    // Se WebCrypto disponível no ambiente Node, PII não pode ficar em texto simples
    if (typeof globalThis.crypto?.subtle?.encrypt === 'function') {
      expect(rawRow?.name.startsWith('enc:v1:')).toBe(true);
      expect(rawRow?.email.startsWith('enc:v1:')).toBe(true);
    }

    // Sem owner ativo nem userId explícito, nunca deve devolver registro de outro usuário
    expect(await getCachedUser()).toBeUndefined();

    // Com userId explícito, descriptografa corretamente
    const fetched = await getCachedUser(ownerA);
    expect(fetched?.name).toBe('Professora A');
    expect(fetched?.email).toBe('prof.a@escola.local');
  });

  it('getPendingCountForOwner isola pendências por ownerUserId entre contas no mesmo aparelho', async () => {
    storage.set('dc_last_user_id', ownerA);
    setOfflineOwner(ownerA);

    await saveFrequenciasBulk([
      {
        turma_id: turmaId,
        aluno_id: '00000000-0000-4000-8000-0000000000c1',
        data: '2026-06-01',
        tempo: '1',
        status: 'P',
        participacao: 'Presencial',
        disciplina: 'MAT',
      },
    ]);

    const rows = await db.frequencias.toArray();
    expect(rows[0].ownerUserId).toBe(ownerA);
    expect(await getPendingCountForOwner(ownerA)).toBe(1);
    expect(await getPendingCountForOwner(ownerB)).toBe(0);
  });

  it('syncAll falha fechado quando token expirou e refreshSession lança exceção', async () => {
    storage.set('dc_last_user_id', ownerA);
    setOfflineOwner(ownerA);

    mockGetSession.mockResolvedValue({
      data: {
        session: {
          user: { id: ownerA },
          expires_at: Math.floor(Date.now() / 1000) - 30,
        },
      },
      error: null,
    });
    mockRefreshSession.mockRejectedValue(new Error('Network error during token refresh'));

    const res = await syncAll();
    cancelSync();

    expect(res.synced).toBe(0);
    expect(res.errors[0]).toContain('Sessão expirada');
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('contratos estáticos de hardening em Edge Functions, CSP, AuthContext e UI', () => {
    const root = resolve(__dirname, '../..');
    const lgpdFn = readFileSync(resolve(root, 'supabase/functions/lgpd-request/index.ts'), 'utf8');
    const adminFn = readFileSync(resolve(root, 'supabase/functions/admin-create-user/index.ts'), 'utf8');
    const vercelCfg = readFileSync(resolve(root, 'vercel.json'), 'utf8');
    const authCtx = readFileSync(resolve(root, 'src/contexts/AuthContext.tsx'), 'utf8');
    const tabEscolas = readFileSync(resolve(root, 'src/pages/administracao/TabEscolas.tsx'), 'utf8');
    const privacidade = readFileSync(resolve(root, 'src/pages/MinhaPrivacidade.tsx'), 'utf8');

    // Edge Functions: domínio de produção permitido, sem wildcard, Turnstile server-side e RPC restrita
    expect(lgpdFn).toContain('https://www.diariodigitalbr.online');
    expect(lgpdFn).toContain('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(lgpdFn).toContain('AbortSignal.timeout(5000)');
    expect(lgpdFn).toContain('submit_lgpd_request_internal');
    expect(lgpdFn).not.toContain('.from("lgpd_requests")\n      .insert(');

    expect(adminFn).toContain('https://www.diariodigitalbr.online');
    expect(adminFn).toContain('ban_duration: "876000h"');
    expect(adminFn).toContain('.is("usuario_id", null)');
    expect(adminFn).toContain('getUserById(existingAuth.id)');

    // CSP inclui Turnstile apenas onde necessário
    expect(vercelCfg).toContain('https://challenges.cloudflare.com');
    expect(vercelCfg).toContain('frame-src https://challenges.cloudflare.com');

    // AuthContext limpa sessionStorage e dados locais em SIGNED_OUT e enforceSingleSession
    expect(authCtx).toContain("sessionStorage.removeItem('activeEscolaId')");
    expect(authCtx).toContain('clearAllLocalData(false, false)');

    // TabEscolas visível para GESTOR_SEMEC e MinhaPrivacidade com mínimo 10 caracteres para ALUNO
    expect(tabEscolas).toContain("!== 'GESTOR_SEMEC'");
    expect(privacidade).toContain("user?.role === 'ALUNO' ? 10 : 8");
  });
});
