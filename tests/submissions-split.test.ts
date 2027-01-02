import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import worker from '../worker/index.ts';
import type { SubmissionDetail, SubmissionSummary } from '../src/data/types.ts';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.[a-z]+$/i.test(specifier) &&
      context.parentURL
    ) {
      const candidateUrl = new URL(`${specifier}.ts`, context.parentURL);
      if (fs.existsSync(fileURLToPath(candidateUrl))) {
        return nextResolve(`${specifier}.ts`, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

interface MockSubmissionRow {
  id: string;
  user_sub: string;
  problem_id: string;
  user_handle: string;
  language: string;
  verdict: string;
  time_ms: number;
  memory_mb: number;
  code: string;
  created_at: number;
  test_count: number;
  failed_test: number | null;
  compiler: string;
  mine: number;
}

function createMockDb(initialRows: MockSubmissionRow[]) {
  const rows = [...initialRows];
  const queries: string[] = [];

  const db = {
    queries,
    rows,
    prepare(sql: string) {
      queries.push(sql);
      let bound: unknown[] = [];
      return {
        bind(...args: unknown[]) {
          bound = args;
          return this;
        },
        async first<T>() {
          if (/FROM\s+user_state/i.test(sql)) {
            return null as T;
          }
          if (/FROM\s+submissions\s+WHERE\s+id\s*=\s*\?1/i.test(sql)) {
            const id = String(bound[0] ?? '');
            const found = rows.find((r) => r.id === id);
            return (found ? { ...found } : null) as T;
          }
          return null as T;
        },
        async all<T>() {
          const selectsCode = /\bcode\b/i.test(sql);
          let filtered = [...rows];
          if (/WHERE\s+user_sub\s*=\s*\?1/i.test(sql)) {
            const userSub = String(bound[0] ?? '');
            filtered = filtered.filter((r) => r.user_sub === userSub);
          }
          const results = filtered.slice(0, 200).map((r) => {
            if (selectsCode) return { ...r };
            const { code: _code, ...withoutCode } = r;
            return withoutCode;
          });
          return { results } as { results: T[] };
        },
        async run() {
          if (/INSERT INTO submissions/i.test(sql)) {
            rows.unshift({
              id: String(bound[0]),
              user_sub: String(bound[1]),
              problem_id: String(bound[2]),
              user_handle: String(bound[3]),
              language: String(bound[4]),
              verdict: String(bound[5]),
              time_ms: Number(bound[6]),
              memory_mb: Number(bound[7]),
              code: String(bound[8]),
              created_at: Number(bound[9]),
              test_count: Number(bound[10]),
              failed_test: bound[11] == null ? null : Number(bound[11]),
              compiler: String(bound[12]),
              mine: 1,
            });
          }
          return { success: true };
        },
      };
    },
  };

  return db;
}

function make200Rows(codeSizeBytes = 2048): MockSubmissionRow[] {
  const sampleCode = `// ${'x'.repeat(Math.max(0, codeSizeBytes - 3))}`;
  return Array.from({ length: 200 }, (_, i) => ({
    id: String(250000000 + i),
    user_sub: i % 2 === 0 ? 'user_bench' : 'other_user',
    problem_id: `100${i % 10}A`,
    user_handle: i % 2 === 0 ? 'user_0x' : 'rival_dev',
    language: 'C++20',
    verdict: 'Accepted',
    time_ms: 42,
    memory_mb: 12.4,
    code: sampleCode,
    created_at: 1700000000000 + i * 1000,
    test_count: 20,
    failed_test: null,
    compiler: 'g++ -O3 -std=c++20 -Wall -Wextra',
    mine: 1,
  }));
}

test('GET /api/state and GET /api/submissions omit code and keep 200-row payloads around ~42 KB', async () => {
  const rows = make200Rows(2048).map((row) => ({ ...row, user_sub: 'user_bench' }));
  const mockDb = createMockDb(rows);
  const env = { DB: mockDb } as unknown as Parameters<typeof worker.fetch>[1];

  const stateRes = await worker.fetch(
    new Request('https://fifo.test/api/state', {
      headers: { 'X-User-Id': 'user_bench' },
    }),
    env,
  );
  assert.equal(stateRes.status, 200);
  const stateText = await stateRes.text();
  const stateBody = JSON.parse(stateText) as { submissions: Array<Record<string, unknown>> };
  assert.equal(stateBody.submissions.length, 200);
  for (const sub of stateBody.submissions) {
    assert.equal('code' in sub, false, 'GET /api/state must never return a code key');
  }

  const subsRes = await worker.fetch(
    new Request('https://fifo.test/api/submissions', {
      headers: { 'X-User-Id': 'user_bench' },
    }),
    env,
  );
  assert.equal(subsRes.status, 200);
  const subsText = await subsRes.text();
  const subsBody = JSON.parse(subsText) as { submissions: Array<Record<string, unknown>> };
  assert.equal(subsBody.submissions.length, 200);
  for (const sub of subsBody.submissions) {
    assert.equal('code' in sub, false, 'GET /api/submissions must never return a code key');
  }

  // Verify SQL queries did not select code
  const submissionQueries = mockDb.queries.filter((q) => /FROM\s+submissions/i.test(q));
  assert.equal(submissionQueries.length, 2);
  for (const sql of submissionQueries) {
    assert.equal(/\bcode\b/i.test(sql), false, `List SQL should not select code: ${sql}`);
  }

  const stateBytes = Buffer.byteLength(stateText, 'utf8');
  const subsBytes = Buffer.byteLength(subsText, 'utf8');
  assert.ok(stateBytes <= 45_000, `Expected /api/state <= 45 KB, got ${stateBytes} bytes`);
  assert.ok(subsBytes <= 45_000, `Expected /api/submissions <= 45 KB, got ${subsBytes} bytes`);
});

test('GET /api/submissions/:id returns full detail with code, computes mine, and handles 400/404', async () => {
  const exactCode = '#include <bits/stdc++.h>\nint main() { return 0; }\n';
  const mockDb = createMockDb([
    {
      id: '900001',
      user_sub: 'user_alpha',
      problem_id: '1001A',
      user_handle: 'alpha',
      language: 'C++20',
      verdict: 'Accepted',
      time_ms: 15,
      memory_mb: 3.2,
      code: exactCode,
      created_at: 1700000001234,
      test_count: 10,
      failed_test: null,
      compiler: 'g++ -O3 -std=c++20',
      mine: 1,
    },
  ]);
  const env = { DB: mockDb } as unknown as Parameters<typeof worker.fetch>[1];

  // Owner request -> mine: true
  const ownerRes = await worker.fetch(
    new Request('https://fifo.test/api/submissions/900001', {
      headers: { 'X-User-Id': 'user_alpha' },
    }),
    env,
  );
  assert.equal(ownerRes.status, 200);
  const ownerJson = (await ownerRes.json()) as SubmissionDetail;
  assert.equal(ownerJson.id, '900001');
  assert.equal(ownerJson.code, exactCode);
  assert.equal(ownerJson.mine, true);

  // Other user request -> mine: false
  const otherRes = await worker.fetch(
    new Request('https://fifo.test/api/submissions/900001', {
      headers: { 'X-User-Id': 'user_beta' },
    }),
    env,
  );
  assert.equal(otherRes.status, 200);
  const otherJson = (await otherRes.json()) as SubmissionDetail;
  assert.equal(otherJson.code, exactCode);
  assert.equal(otherJson.mine, false);

  // Unknown ID -> 404
  const notFoundRes = await worker.fetch(
    new Request('https://fifo.test/api/submissions/999999', {
      headers: { 'X-User-Id': 'user_alpha' },
    }),
    env,
  );
  assert.equal(notFoundRes.status, 404);

  // Malformed IDs -> 400
  const malformedUrls = [
    'https://fifo.test/api/submissions/',
    'https://fifo.test/api/submissions/%20%20',
    'https://fifo.test/api/submissions/bad%20id',
    'https://fifo.test/api/submissions/nested/path',
    `https://fifo.test/api/submissions/${'a'.repeat(65)}`,
    'https://fifo.test/api/submissions/%E0%A4%A',
  ];
  for (const url of malformedUrls) {
    const res = await worker.fetch(new Request(url), env);
    assert.equal(res.status, 400, `Expected 400 for malformed URL ${url}, got ${res.status}`);
  }
});

test('POST /api/submissions continues storing full source code up to 200,000 bytes', async () => {
  const mockDb = createMockDb([]);
  const env = { DB: mockDb } as unknown as Parameters<typeof worker.fetch>[1];
  const largeCode = 'a'.repeat(200_000);

  const okRes = await worker.fetch(
    new Request('https://fifo.test/api/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-User-Id': 'user_alpha' },
      body: JSON.stringify({
        id: '888001',
        problemId: '1001A',
        user: 'alpha',
        language: 'C++20',
        verdict: 'Accepted',
        timeMs: 12,
        memoryMb: 1.5,
        code: largeCode,
        createdAt: 1700000005000,
        testCount: 5,
        compiler: 'g++ -O3',
      }),
    }),
    env,
  );
  assert.equal(okRes.status, 201);
  assert.equal(mockDb.rows[0]?.code.length, 200_000);

  const tooBigRes = await worker.fetch(
    new Request('https://fifo.test/api/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-User-Id': 'user_alpha' },
      body: JSON.stringify({
        id: '888002',
        problemId: '1001A',
        user: 'alpha',
        language: 'C++20',
        verdict: 'Accepted',
        timeMs: 12,
        memoryMb: 1.5,
        code: 'a'.repeat(200_001),
        createdAt: 1700000005001,
        testCount: 5,
        compiler: 'g++ -O3',
      }),
    }),
    env,
  );
  assert.equal(tooBigRes.status, 413);
});

test('useAppStore strips code from localStorage on hydration/persist and caches code in memory on addSubmission', async () => {
  const storageMap = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (key: string) => storageMap.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storageMap.set(key, value);
    },
    removeItem: (key: string) => {
      storageMap.delete(key);
    },
    clear: () => {
      storageMap.clear();
    },
    key: (idx: number) => Array.from(storageMap.keys())[idx] ?? null,
    get length() {
      return storageMap.size;
    },
  };

  // Seed legacy localStorage entry that still contains a `code` property
  const legacySubmission = {
    id: '700001',
    problemId: '1001A',
    user: 'legacy_user',
    language: 'Python 3',
    verdict: 'Accepted',
    timeMs: 50,
    memoryMb: 8.1,
    code: 'print("legacy code")',
    createdAt: 1700000000001,
    testCount: 3,
    compiler: 'python3 -O',
    mine: true,
  };
  storageMap.set(
    'codebase-client-store',
    JSON.stringify({
      state: {
        user: null,
        submissions: [legacySubmission],
        drafts: {},
        languages: {},
        customTemplates: {},
        registeredContests: [],
        activeContest: null,
        preferences: { defaultLanguage: 'C++20', vimEnabled: false, verdictMode: 'Practice Assist' },
      },
      version: 0,
    }),
  );

  const remoteSubmissions: SubmissionSummary[] = Array.from({ length: 200 }, (_, i) => ({
    id: String(260000000 + i),
    problemId: `100${i % 10}A`,
    user: 'user_0x',
    language: 'C++20',
    verdict: 'Accepted',
    timeMs: 25,
    memoryMb: 4.5,
    createdAt: 1700000010000 + i * 1000,
    testCount: 12,
    compiler: 'g++ -O3 -std=c++20 -Wall -Wextra',
    mine: true,
  }));

  const postedPayloads: unknown[] = [];
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;

  Object.defineProperty(globalThis, 'localStorage', {
    value: mockLocalStorage,
    configurable: true,
  });

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url === '/api/state') {
      return new Response(JSON.stringify({ state: null, submissions: remoteSubmissions }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url === '/api/submissions' && init?.method === 'POST') {
      postedPayloads.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ ok: true }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url === '/api/submissions/260000000') {
      return new Response(
        JSON.stringify({ ...remoteSubmissions[0], code: 'int main() { return 42; }' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url === '/api/submissions/missing') {
      return new Response(JSON.stringify({ error: 'Not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: 'Server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const { useAppStore } = await import('../src/store/useAppStore.ts');
    const { fetchSubmissionDetail } = await import('../src/utils/api.ts');

    // Legacy localStorage hydrated cleanly: code stripped from submissions, kept in memory cache
    const initialState = useAppStore.getState();
    assert.equal('code' in (initialState.submissions[0] as unknown as Record<string, unknown>), false);
    assert.equal(initialState.submissionCodeById['700001'], 'print("legacy code")');

    // Hydrate 200 remote submissions
    await useAppStore.getState().hydrateFromCloud();

    const persistedRaw = storageMap.get('codebase-client-store');
    assert.ok(persistedRaw, 'Expected persisted store in localStorage');
    const persisted = JSON.parse(persistedRaw) as {
      state: { submissions: Array<Record<string, unknown>>; submissionCodeById?: unknown };
    };
    assert.equal(persisted.state.submissionCodeById, undefined, 'submissionCodeById must not be persisted');
    assert.equal(persisted.state.submissions.length, 201);
    for (const sub of persisted.state.submissions) {
      assert.equal('code' in sub, false, 'localStorage submissions must never contain code');
    }
    const localStorageBytes = Buffer.byteLength(persistedRaw, 'utf8');
    assert.ok(
      localStorageBytes <= 48_000,
      `Expected localStorage payload <= 48 KB for 201 metadata rows, got ${localStorageBytes} bytes`,
    );

    // addSubmission caches code in memory, posts full code, and writes zero code to localStorage
    const freshCode = '#include <iostream>\nint main() { std::cout << "hi"; }\n';
    const created = useAppStore.getState().addSubmission({
      problemId: '1001A',
      user: 'user_0x',
      language: 'C++20',
      verdict: 'Accepted',
      timeMs: 10,
      memoryMb: 1.0,
      code: freshCode,
      testCount: 5,
      compiler: 'g++ -O3',
    });
    assert.equal(useAppStore.getState().submissionCodeById[created.id], freshCode);
    assert.equal((postedPayloads[0] as SubmissionDetail)?.code, freshCode);

    const afterAddRaw = storageMap.get('codebase-client-store')!;
    const afterAdd = JSON.parse(afterAddRaw) as {
      state: { submissions: Array<Record<string, unknown>>; submissionCodeById?: unknown };
    };
    assert.equal(afterAdd.state.submissionCodeById, undefined);
    for (const sub of afterAdd.state.submissions) {
      assert.equal('code' in sub, false, 'localStorage must still have zero code after addSubmission');
    }

    // fetchSubmissionDetail returns detail on 200, null on 404, throws on 500
    const detail = await fetchSubmissionDetail(null, '260000000');
    assert.equal(detail?.code, 'int main() { return 42; }');
    const missing = await fetchSubmissionDetail(null, 'missing');
    assert.equal(missing, null);
    await assert.rejects(() => fetchSubmissionDetail(null, 'boom'), /500/);
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
    });
  }
});
