import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, it } from 'node:test';
import worker from '../worker/index.ts';
import type { Language } from '../src/data/types.ts';
import { templates } from '../src/data/templates.ts';

// Provide a minimal localStorage shim before importing useAppStore so Zustand persist works in Node.
const memoryStorage = new Map<string, string>();
if (typeof globalThis.localStorage === 'undefined') {
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (key: string) => (memoryStorage.has(key) ? memoryStorage.get(key)! : null),
      setItem: (key: string, value: string) => {
        memoryStorage.set(key, String(value));
      },
      removeItem: (key: string) => {
        memoryStorage.delete(key);
      },
      clear: () => {
        memoryStorage.clear();
      },
      key: (index: number) => Array.from(memoryStorage.keys())[index] ?? null,
      get length() {
        return memoryStorage.size;
      },
    },
    configurable: true,
  });
}

const {
  useAppStore,
  draftKey,
  getDraft,
  __resetSyncInternalsForTesting,
} = await import('../src/store/useAppStore.ts');

/**
 * Minimal Cloudflare D1 adapter backed by real SQLite (`node:sqlite`) so Worker
 * SQL queries and migrations execute against actual SQLite semantics.
 */
function createSqliteD1(): { db: DatabaseSync; d1: unknown } {
  const db = new DatabaseSync(':memory:');
  const migrationsDir = resolve(process.cwd(), 'migrations');
  for (const file of ['0001_init.sql', '0002_problems.sql', '0003_user_drafts.sql']) {
    db.exec(readFileSync(resolve(migrationsDir, file), 'utf8'));
  }

  // Convert D1 positional placeholders (?1, ?2, ...) to SQLite-compatible positional bindings
  // (node:sqlite supports ?1, ?2 natively when passed positional args).
  const d1 = {
    prepare(sql: string) {
      let boundArgs: unknown[] = [];
      const stmtApi = {
        bind(...args: unknown[]) {
          boundArgs = args;
          return stmtApi;
        },
        async first<T = Record<string, unknown>>(): Promise<T | null> {
          const stmt = db.prepare(sql);
          const row = stmt.get(...(boundArgs as never[])) as T | undefined;
          return row ?? null;
        },
        async all<T = Record<string, unknown>>(): Promise<{ results: T[] }> {
          const stmt = db.prepare(sql);
          const rows = stmt.all(...(boundArgs as never[])) as T[];
          return { results: rows };
        },
        async run(): Promise<{ success: boolean }> {
          const stmt = db.prepare(sql);
          stmt.run(...(boundArgs as never[]));
          return { success: true };
        },
      };
      return stmtApi;
    },
  };

  return { db, d1 };
}

function makeEnv(d1: unknown) {
  return { DB: d1, ASSETS: undefined } as never;
}

async function callWorker(
  env: ReturnType<typeof makeEnv>,
  path: string,
  init?: RequestInit & { userId?: string },
): Promise<Response> {
  const headers = new Headers(init?.headers);
  if (init?.userId !== undefined) {
    headers.set('X-User-Id', init.userId);
  }
  const req = new Request(`https://fifo.test${path}`, {
    ...init,
    headers,
  });
  return worker.fetch(req, env);
}

function resetClientStore() {
  __resetSyncInternalsForTesting();
  memoryStorage.clear();
  useAppStore.setState({
    user: { sub: 'user-1', name: 'Test User', email: 'test@example.com' },
    submissions: [],
    drafts: {},
    languages: {},
    customTemplates: {},
    registeredContests: [],
    activeContest: null,
    preferences: { defaultLanguage: 'C++20', vimEnabled: false, verdictMode: 'Practice Assist' },
    stateSyncError: null,
    draftSyncErrors: {},
    draftSyncing: {},
  });
}

describe('D1 migration 0003_user_drafts.sql and Worker draft endpoints', () => {
  it('creates user_drafts table with composite primary key and (user_sub, problem_id) index', () => {
    const { db } = createSqliteD1();
    const cols = db.prepare('PRAGMA table_info(user_drafts)').all() as Array<{
      name: string;
      pk: number;
    }>;
    const colNames = cols.map((c) => c.name);
    assert.deepEqual(colNames, ['user_sub', 'draft_key', 'problem_id', 'language', 'code', 'updated_at']);

    const pkCols = cols
      .filter((c) => c.pk > 0)
      .sort((a, b) => a.pk - b.pk)
      .map((c) => c.name);
    assert.deepEqual(pkCols, ['user_sub', 'draft_key']);

    const indexes = db.prepare('PRAGMA index_list(user_drafts)').all() as Array<{ name: string }>;
    const hasProblemIdx = indexes.some((idx) => {
      const info = db.prepare(`PRAGMA index_info('${idx.name}')`).all() as Array<{ name: string }>;
      const names = info.map((i) => i.name);
      return names.length === 2 && names[0] === 'user_sub' && names[1] === 'problem_id';
    });
    assert.equal(hasProblemIdx, true, 'Expected index on (user_sub, problem_id)');
  });

  it('GET /api/state excludes drafts and PUT /api/state remains backward compatible without overwriting drafts_json', async () => {
    const { db, d1 } = createSqliteD1();
    const env = makeEnv(d1);

    // Seed a legacy user_state row with drafts_json
    const legacyDrafts = {
      'FIFO-0001:C++20': '// legacy cpp code',
      'FIFO-0002:Python 3': '# legacy py code',
    };
    db.prepare(
      `INSERT INTO user_state (user_sub, drafts_json, languages_json, custom_templates_json, registered_contests_json, active_contest_json, preferences_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'user-legacy',
      JSON.stringify(legacyDrafts),
      JSON.stringify({ 'FIFO-0001': 'C++20' }),
      JSON.stringify({}),
      JSON.stringify(['round-1']),
      null,
      JSON.stringify({ vimEnabled: true }),
      1000,
    );

    // GET /api/state must NOT return drafts
    const getRes = await callWorker(env, '/api/state', { method: 'GET', userId: 'user-legacy' });
    assert.equal(getRes.status, 200);
    const getBody = (await getRes.json()) as { state: Record<string, unknown> };
    assert.equal('drafts' in getBody.state, false, 'GET /api/state should exclude historical drafts');
    assert.deepEqual(getBody.state.registeredContests, ['round-1']);
    assert.deepEqual(getBody.state.preferences, { vimEnabled: true });

    // Stale browser tab sends PUT /api/state with a huge legacy drafts map — must NOT crash and must preserve drafts_json
    const stalePutRes = await callWorker(env, '/api/state', {
      method: 'PUT',
      userId: 'user-legacy',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        drafts: { 'FIFO-9999:C++20': 'x'.repeat(600_000) },
        languages: { 'FIFO-0001': 'Python 3' },
        customTemplates: {},
        registeredContests: ['round-1', 'round-2'],
        activeContest: null,
        preferences: { vimEnabled: false },
      }),
    });
    assert.equal(stalePutRes.status, 200);

    // Verify user_state.drafts_json was NOT wiped out
    const row = db
      .prepare('SELECT drafts_json FROM user_state WHERE user_sub = ?')
      .get('user-legacy') as { drafts_json: string };
    assert.deepEqual(JSON.parse(row.drafts_json), legacyDrafts);
  });

  it('GET /api/drafts?problemId=... falls back to legacy drafts_json, backfills user_drafts, and prefers newer normalized drafts', async () => {
    const { db, d1 } = createSqliteD1();
    const env = makeEnv(d1);

    db.prepare(
      `INSERT INTO user_state (user_sub, drafts_json, languages_json, custom_templates_json, registered_contests_json, active_contest_json, preferences_json, updated_at)
       VALUES (?, ?, '{}', '{}', '[]', NULL, '{}', ?)`,
    ).run(
      'user-legacy',
      JSON.stringify({
        'FIFO-0001:C++20': '// legacy cpp',
        'FIFO-0001:Python 3': '# legacy py',
        'FIFO-0002:C++20': '// other problem',
      }),
      5000,
    );

    // Save a newer C++20 draft in user_drafts first
    const putRes = await callWorker(env, `/api/drafts/${encodeURIComponent('FIFO-0001:C++20')}`, {
      method: 'PUT',
      userId: 'user-legacy',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        problemId: 'FIFO-0001',
        language: 'C++20',
        code: '// newer normalized cpp',
        updatedAt: 9000,
      }),
    });
    assert.equal(putRes.status, 200);

    // Fetch drafts for FIFO-0001 only
    const getRes = await callWorker(env, '/api/drafts?problemId=FIFO-0001', {
      method: 'GET',
      userId: 'user-legacy',
    });
    assert.equal(getRes.status, 200);
    const body = (await getRes.json()) as { problemId: string; drafts: Record<string, string> };
    assert.equal(body.problemId, 'FIFO-0001');
    assert.deepEqual(body.drafts, {
      'FIFO-0001:C++20': '// newer normalized cpp',
      'FIFO-0001:Python 3': '# legacy py',
    });
    assert.equal('FIFO-0002:C++20' in body.drafts, false, 'Must not return drafts for other problems');

    // Confirm Python 3 legacy draft was backfilled into user_drafts
    const backfilled = db
      .prepare('SELECT code, updated_at FROM user_drafts WHERE user_sub = ? AND draft_key = ?')
      .get('user-legacy', 'FIFO-0001:Python 3') as { code: string; updated_at: number } | undefined;
    assert.equal(backfilled?.code, '# legacy py');
    assert.equal(backfilled?.updated_at, 5000);
  });

  it('PUT /api/drafts/:key enforces 200,000-char per-draft limit with HTTP 413 and ignores older updatedAt writes', async () => {
    const { d1 } = createSqliteD1();
    const env = makeEnv(d1);

    // Over 200,000 chars -> 413
    const tooLargeRes = await callWorker(env, `/api/drafts/${encodeURIComponent('FIFO-0001:C++20')}`, {
      method: 'PUT',
      userId: 'user-1',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        problemId: 'FIFO-0001',
        language: 'C++20',
        code: 'a'.repeat(200_001),
        updatedAt: 100,
      }),
    });
    assert.equal(tooLargeRes.status, 413);

    // Newer write arrives first (updatedAt = 2000)
    const newerRes = await callWorker(env, `/api/drafts/${encodeURIComponent('FIFO-0001:C++20')}`, {
      method: 'PUT',
      userId: 'user-1',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        problemId: 'FIFO-0001',
        language: 'C++20',
        code: '// version 2',
        updatedAt: 2000,
      }),
    });
    assert.equal(newerRes.status, 200);

    // Older out-of-order write arrives late (updatedAt = 1000) — must not overwrite version 2
    const olderRes = await callWorker(env, `/api/drafts/${encodeURIComponent('FIFO-0001:C++20')}`, {
      method: 'PUT',
      userId: 'user-1',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        problemId: 'FIFO-0001',
        language: 'C++20',
        code: '// stale version 1',
        updatedAt: 1000,
      }),
    });
    assert.equal(olderRes.status, 200);

    const getRes = await callWorker(env, '/api/drafts?problemId=FIFO-0001', {
      method: 'GET',
      userId: 'user-1',
    });
    const body = (await getRes.json()) as { drafts: Record<string, string> };
    assert.equal(body.drafts['FIFO-0001:C++20'], '// version 2');
  });

  it('benchmark: saves 250 drafts of 2 KB without HTTP 413 and confirms O(1 draft) payload reduction', async () => {
    const { d1 } = createSqliteD1();
    const env = makeEnv(d1);

    const draftBody = 'x'.repeat(2048);
    const allDraftsMap: Record<string, string> = {};
    const perDraftPayloadSizes: number[] = [];

    for (let i = 1; i <= 250; i++) {
      const problemId = `FIFO-${String(i).padStart(4, '0')}`;
      const language: Language = 'C++20';
      const key = `${problemId}:${language}`;
      allDraftsMap[key] = draftBody;

      const payloadStr = JSON.stringify({
        problemId,
        language,
        code: draftBody,
        updatedAt: 10_000 + i,
      });
      perDraftPayloadSizes.push(Buffer.byteLength(payloadStr, 'utf8'));

      const res = await callWorker(env, `/api/drafts/${encodeURIComponent(key)}`, {
        method: 'PUT',
        userId: 'bench-user',
        headers: { 'Content-Type': 'application/json' },
        body: payloadStr,
      });
      assert.equal(res.status, 200, `Draft ${i} should succeed without HTTP 413`);
    }

    const legacyBlobSizeAt250 = Buffer.byteLength(JSON.stringify({ drafts: allDraftsMap }), 'utf8');
    const maxPerDraftSize = Math.max(...perDraftPayloadSizes);
    const minPerDraftSize = Math.min(...perDraftPayloadSizes);

    assert.ok(legacyBlobSizeAt250 > 500_000, `Legacy blob at 250 drafts (${legacyBlobSizeAt250} B) exceeded 500 KB`);
    assert.ok(maxPerDraftSize < 2200, `Normalized per-draft payload (${maxPerDraftSize} B) should stay ~2 KB`);
    assert.equal(maxPerDraftSize - minPerDraftSize, 0, 'Per-draft upload size should remain constant O(1 draft)');

    // Spot check draft #250 is persisted and isolated
    const res250 = await callWorker(env, '/api/drafts?problemId=FIFO-0250', {
      method: 'GET',
      userId: 'bench-user',
    });
    assert.equal(res250.status, 200);
    const data250 = (await res250.json()) as { drafts: Record<string, string> };
    assert.deepEqual(Object.keys(data250.drafts), ['FIFO-0250:C++20']);
    assert.equal(data250.drafts['FIFO-0250:C++20'].length, 2048);
  });
});

describe('Client store (useAppStore) split sync, cancellation, error surfacing, and lazy hydration', () => {
  beforeEach(() => {
    resetClientStore();
  });

  it('updateDraft sends O(1 draft) PUT /api/drafts/:key across 10, 150, and 300 saved drafts, while settings send PUT /api/state with zero drafts', async () => {
    const requests: Array<{ url: string; method: string; body: string }> = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({
        url: String(input),
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? init.body : '',
      });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      const code2kb = 'c'.repeat(2048);
      const sizes: number[] = [];

      for (const count of [10, 150, 300]) {
        const drafts: Record<string, string> = {};
        for (let i = 1; i <= count; i++) {
          drafts[`FIFO-${String(i).padStart(4, '0')}:C++20`] = code2kb;
        }
        useAppStore.setState({ drafts });
        requests.length = 0;

        useAppStore.getState().updateDraft('FIFO-0001', 'C++20', code2kb);
        // Trigger immediate sync via retryDraftSync (same push path without waiting 600ms)
        await useAppStore.getState().retryDraftSync('FIFO-0001', 'C++20');

        assert.equal(requests.length, 1);
        assert.equal(requests[0].method, 'PUT');
        assert.equal(requests[0].url, `/api/drafts/${encodeURIComponent('FIFO-0001:C++20')}`);
        sizes.push(Buffer.byteLength(requests[0].body, 'utf8'));
      }

      // Payload size stays constant O(1 draft) regardless of 10 / 150 / 300 stored drafts
      assert.ok(sizes[0] < 2200);
      assert.ok(Math.abs(sizes[2] - sizes[0]) <= 4, `Expected constant payload size, got ${sizes.join(', ')}`);

      // Settings & contest mutations send PUT /api/state with zero drafts
      requests.length = 0;
      useAppStore.getState().toggleVim();
      useAppStore.getState().setVerdictMode('Contest Strict');
      useAppStore.getState().setLanguage('FIFO-0001', 'Python 3');
      useAppStore.getState().updateTemplate('Python 3', '# custom');
      useAppStore.getState().toggleRegistration('round-42');
      await useAppStore.getState().retryStateSync();

      assert.equal(requests.length, 1);
      assert.equal(requests[0].method, 'PUT');
      assert.equal(requests[0].url, '/api/state');
      const statePayload = JSON.parse(requests[0].body) as Record<string, unknown>;
      assert.equal('drafts' in statePayload, false, 'PUT /api/state must not include drafts');
      assert.equal((statePayload.preferences as { vimEnabled: boolean }).vimEnabled, true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('aborts in-flight draft sync via AbortController when a newer edit starts and prevents stale responses from clobbering status', async () => {
    const originalFetch = globalThis.fetch;
    const signals: AbortSignal[] = [];
    let resolveFirst!: (res: Response) => void;
    let callCount = 0;

    globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
      callCount += 1;
      if (init?.signal) signals.push(init.signal);
      if (callCount === 1) {
        return new Promise<Response>((resolve) => {
          resolveFirst = resolve;
        });
      }
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }) as typeof fetch;

    try {
      useAppStore.getState().updateDraft('FIFO-0001', 'C++20', '// edit 1');
      const firstSync = useAppStore.getState().retryDraftSync('FIFO-0001', 'C++20');

      // Second edit supersedes the first while first is still in flight
      useAppStore.getState().updateDraft('FIFO-0001', 'C++20', '// edit 2');
      const secondSync = useAppStore.getState().retryDraftSync('FIFO-0001', 'C++20');

      await secondSync;
      assert.equal(signals[0]?.aborted, true, 'First in-flight draft sync should be aborted');

      // Even if first promise resolves late with an HTTP 500, it must be ignored
      resolveFirst(
        new Response(JSON.stringify({ error: 'stale failure' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      await firstSync;

      const key = draftKey('FIFO-0001', 'C++20');
      assert.equal(useAppStore.getState().draftSyncErrors[key], undefined);
      assert.equal(useAppStore.getState().drafts[key], '// edit 2');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('surfaces HTTP 413 errors in draftSyncErrors and clears them after a successful retry', async () => {
    const originalFetch = globalThis.fetch;
    let shouldFail = true;

    globalThis.fetch = (async () => {
      if (shouldFail) {
        return new Response(JSON.stringify({ error: 'Draft code exceeds maximum size.' }), {
          status: 413,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      const key = draftKey('FIFO-0001', 'C++20');
      useAppStore.getState().updateDraft('FIFO-0001', 'C++20', '// large draft');
      await useAppStore.getState().retryDraftSync('FIFO-0001', 'C++20');

      const err = useAppStore.getState().draftSyncErrors[key];
      assert.ok(err, 'Expected HTTP 413 error to be recorded in draftSyncErrors');
      assert.equal(err.status, 413);
      assert.match(err.message, /maximum size/i);

      // Retry after error resolves
      shouldFail = false;
      await useAppStore.getState().retryDraftSync('FIFO-0001', 'C++20');
      assert.equal(useAppStore.getState().draftSyncErrors[key], undefined);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('lazy hydrateProblemDrafts does not overwrite unsaved local edits and preserves getDraft fallback order', async () => {
    const originalFetch = globalThis.fetch;
    let resolveDrafts!: (res: Response) => void;

    globalThis.fetch = ((input: RequestInfo | URL) => {
      if (String(input).startsWith('/api/drafts?problemId=FIFO-0001')) {
        return new Promise<Response>((resolve) => {
          resolveDrafts = resolve;
        });
      }
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }) as typeof fetch;

    try {
      // Verify getDraft fallback order: starter template -> customTemplate -> saved draft
      assert.equal(getDraft('FIFO-0001', 'Rust'), templates['Rust']);
      useAppStore.setState({ customTemplates: { Rust: '// custom rust template' } });
      assert.equal(getDraft('FIFO-0001', 'Rust'), '// custom rust template');

      // Start lazy fetch for FIFO-0001
      const hydratePromise = useAppStore.getState().hydrateProblemDrafts('FIFO-0001');

      // User makes a local edit to C++20 while GET /api/drafts is still in flight
      useAppStore.getState().updateDraft('FIFO-0001', 'C++20', '// unsaved local edit');

      // Server responds with older C++20 draft and a Python 3 draft
      resolveDrafts(
        new Response(
          JSON.stringify({
            problemId: 'FIFO-0001',
            drafts: {
              'FIFO-0001:C++20': '// older remote cpp',
              'FIFO-0001:Python 3': '# remote python draft',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
      await hydratePromise;

      // Local edit for C++20 must be preserved; remote Python 3 draft must be hydrated
      assert.equal(getDraft('FIFO-0001', 'C++20'), '// unsaved local edit');
      assert.equal(getDraft('FIFO-0001', 'Python 3'), '# remote python draft');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
