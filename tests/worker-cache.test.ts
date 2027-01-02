import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker, {
  CATALOG_CACHE_CONTROL,
  buildProblemsCacheKeyUrl,
  buildProblemDetailCacheKeyUrl,
  type Env,
} from '../worker/index.ts';

interface MockCacheStore {
  map: Map<string, Response>;
  matchCalls: string[];
  putCalls: string[];
  cache: {
    match(request: Request | string): Promise<Response | undefined>;
    put(request: Request | string, response: Response): Promise<void>;
  };
}

function createMockEdgeCache(): MockCacheStore {
  const map = new Map<string, Response>();
  const matchCalls: string[] = [];
  const putCalls: string[] = [];
  const cache = {
    async match(request: Request | string): Promise<Response | undefined> {
      const key = typeof request === 'string' ? request : request.url;
      matchCalls.push(key);
      const hit = map.get(key);
      return hit ? hit.clone() : undefined;
    },
    async put(request: Request | string, response: Response): Promise<void> {
      const key = typeof request === 'string' ? request : request.url;
      putCalls.push(key);
      map.set(key, response.clone());
    },
  };
  return { map, matchCalls, putCalls, cache };
}

function createMockExecutionContext() {
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil(promise: Promise<unknown>) {
      pending.push(promise);
    },
    passThroughOnException() {},
  };
  return {
    ctx: ctx as unknown as ExecutionContext,
    async flush() {
      await Promise.all(pending);
    },
    get waitUntilCount() {
      return pending.length;
    },
  };
}

const SAMPLE_PROBLEM_ROW = {
  id: 'FIFO-0002',
  title: 'Balanced Signal',
  statement: 'Given an array...',
  input_format: 'First line n',
  output_format: 'Single integer',
  constraints: '1 <= n <= 1e5',
  samples_json: JSON.stringify([{ input: '3\n1 2 3\n', output: '6\n' }]),
  tags_json: JSON.stringify(['greedy', 'arrays']),
  asking_style: 'standard',
  output_type: 'exact',
  time_limit_ms: 2000,
  memory_limit_mb: 256,
  rating: 1400,
  source_batch: 'batch-1',
  sort_order: 2,
};

function createMockD1(options?: { failOnQuery?: boolean; missingIds?: Set<string> }) {
  const queries: string[] = [];
  const db = {
    prepare(sql: string) {
      let boundArgs: unknown[] = [];
      const stmt = {
        bind(...args: unknown[]) {
          boundArgs = args;
          return stmt;
        },
        async first<T>() {
          queries.push(sql);
          if (options?.failOnQuery) {
            throw new Error('Simulated D1 failure');
          }
          if (sql.includes('SELECT 1 AS ok')) {
            return { ok: 1 } as T;
          }
          if (sql.includes('SELECT COUNT(*) AS cnt FROM problems')) {
            return { cnt: 1 } as T;
          }
          if (sql.includes('FROM problems WHERE id = ?1')) {
            const id = String(boundArgs[0] ?? '');
            if (options?.missingIds?.has(id)) return null;
            return { ...SAMPLE_PROBLEM_ROW, id } as T;
          }
          if (sql.includes('WHERE sort_order < ?1')) {
            return { id: 'FIFO-0001' } as T;
          }
          if (sql.includes('WHERE sort_order > ?1')) {
            return { id: 'FIFO-0003' } as T;
          }
          if (sql.includes('FROM user_state')) {
            return null;
          }
          return null;
        },
        async all<T>() {
          queries.push(sql);
          if (options?.failOnQuery) {
            throw new Error('Simulated D1 failure');
          }
          if (sql.includes('FROM problems')) {
            return { results: [SAMPLE_PROBLEM_ROW] as unknown as T[] };
          }
          if (sql.includes('FROM submissions')) {
            return { results: [] as T[] };
          }
          return { results: [] as T[] };
        },
        async run() {
          queries.push(sql);
          if (options?.failOnQuery) {
            throw new Error('Simulated D1 failure');
          }
          return { success: true };
        },
      };
      return stmt;
    },
  };
  return {
    db: db as unknown as Env['DB'],
    queries,
  };
}

describe('Worker canonical cache keys', () => {
  it('normalizes GET /api/problems query params regardless of order, whitespace, aliases, and extra params', () => {
    const u1 = new URL('https://fifo.resear.tech/api/problems?limit=50&page=1&outputType=All&style=All&utm=abc');
    const u2 = new URL('https://fifo.resear.tech/api/problems?page=0&limit=50');
    assert.equal(buildProblemsCacheKeyUrl(u1), 'https://fifo.resear.tech/api/problems?page=1&limit=50');
    assert.equal(buildProblemsCacheKeyUrl(u2), 'https://fifo.resear.tech/api/problems?page=1&limit=50');

    const u3 = new URL('https://fifo.resear.tech/api/problems?outputType=float_tol&q=%20graph%20&limit=500&page=2&style=%20standard%20');
    const u4 = new URL('https://fifo.resear.tech/api/problems?q=graph&style=standard&outputType=float&page=2&limit=100');
    assert.equal(buildProblemsCacheKeyUrl(u3), buildProblemsCacheKeyUrl(u4));
    assert.equal(
      buildProblemsCacheKeyUrl(u3),
      'https://fifo.resear.tech/api/problems?q=graph&style=standard&outputType=float&page=2&limit=100',
    );

    const u5 = new URL('https://fifo.resear.tech/api/problems?outputType=multi_valid');
    assert.equal(
      buildProblemsCacheKeyUrl(u5),
      'https://fifo.resear.tech/api/problems?outputType=multi&page=1&limit=50',
    );
  });

  it('normalizes GET /api/problems/:id cache keys and strips query strings', () => {
    assert.equal(
      buildProblemDetailCacheKeyUrl('https://fifo.resear.tech', '  FIFO-0002  '),
      'https://fifo.resear.tech/api/problems/FIFO-0002',
    );
  });
});

describe('Worker edge caching and Cache-Control headers', () => {
  const originalCaches = (globalThis as unknown as { caches?: unknown }).caches;
  let edge: MockCacheStore;

  beforeEach(() => {
    edge = createMockEdgeCache();
    (globalThis as unknown as { caches: { default: typeof edge.cache } }).caches = {
      default: edge.cache,
    };
  });

  afterEach(() => {
    if (originalCaches === undefined) {
      delete (globalThis as unknown as { caches?: unknown }).caches;
    } else {
      (globalThis as unknown as { caches?: unknown }).caches = originalCaches;
    }
  });

  it('caches GET /api/problems on 200 OK and drops D1 queries from 2 to 0 on hit', async () => {
    const { db, queries } = createMockD1();
    const env = { DB: db } as Env;
    const exec1 = createMockExecutionContext();

    const res1 = await worker.fetch(
      new Request('https://fifo.resear.tech/api/problems?limit=50&page=1&outputType=All'),
      env,
      exec1.ctx,
    );
    await exec1.flush();

    assert.equal(res1.status, 200);
    assert.equal(res1.headers.get('Cache-Control'), CATALOG_CACHE_CONTROL);
    assert.equal(queries.length, 2, 'first request runs 2 D1 queries (COUNT + SELECT)');
    assert.equal(exec1.waitUntilCount, 1);
    assert.equal(edge.putCalls.length, 1);
    const body1 = (await res1.json()) as { items: Array<{ id: string }>; total: number; page: number; limit: number };
    assert.equal(body1.total, 1);
    assert.equal(body1.items[0]?.id, 'FIFO-0002');

    // Second request with reordered/default params hits the same canonical edge cache key
    const exec2 = createMockExecutionContext();
    const res2 = await worker.fetch(
      new Request('https://fifo.resear.tech/api/problems?page=1&limit=50&utm=test'),
      env,
      exec2.ctx,
    );
    await exec2.flush();

    assert.equal(res2.status, 200);
    assert.equal(res2.headers.get('Cache-Control'), CATALOG_CACHE_CONTROL);
    assert.equal(queries.length, 2, 'cache hit must execute 0 additional D1 queries');
    assert.equal(exec2.waitUntilCount, 0);
    const body2 = (await res2.json()) as typeof body1;
    assert.deepEqual(body2, body1);
  });

  it('caches GET /api/problems/:id on 200 OK and drops D1 queries from 3 to 0 on hit', async () => {
    const { db, queries } = createMockD1();
    const env = { DB: db } as Env;
    const exec1 = createMockExecutionContext();

    const res1 = await worker.fetch(
      new Request('https://fifo.resear.tech/api/problems/FIFO-0002'),
      env,
      exec1.ctx,
    );
    await exec1.flush();

    assert.equal(res1.status, 200);
    assert.equal(res1.headers.get('Cache-Control'), CATALOG_CACHE_CONTROL);
    assert.equal(queries.length, 3, 'first detail request runs 3 D1 queries (row + prev + next)');
    const detail1 = (await res1.json()) as { id: string; prevId: string | null; nextId: string | null };
    assert.equal(detail1.id, 'FIFO-0002');
    assert.equal(detail1.prevId, 'FIFO-0001');
    assert.equal(detail1.nextId, 'FIFO-0003');

    const exec2 = createMockExecutionContext();
    const res2 = await worker.fetch(
      new Request('https://fifo.resear.tech/api/problems/FIFO-0002?ref=next'),
      env,
      exec2.ctx,
    );
    await exec2.flush();

    assert.equal(res2.status, 200);
    assert.equal(res2.headers.get('Cache-Control'), CATALOG_CACHE_CONTROL);
    assert.equal(queries.length, 3, 'detail cache hit must execute 0 additional D1 queries');
    const detail2 = (await res2.json()) as typeof detail1;
    assert.deepEqual(detail2, detail1);
  });

  it('never caches 400, 404, or 500 responses and returns Cache-Control: no-store', async () => {
    const missing = createMockD1({ missingIds: new Set(['FIFO-9999']) });
    const exec404 = createMockExecutionContext();
    const res404 = await worker.fetch(
      new Request('https://fifo.resear.tech/api/problems/FIFO-9999'),
      { DB: missing.db } as Env,
      exec404.ctx,
    );
    await exec404.flush();
    assert.equal(res404.status, 404);
    assert.equal(res404.headers.get('Cache-Control'), 'no-store');
    assert.equal(edge.putCalls.length, 0);

    const exec400 = createMockExecutionContext();
    const res400 = await worker.fetch(
      new Request(`https://fifo.resear.tech/api/problems/${'a'.repeat(85)}`),
      { DB: missing.db } as Env,
      exec400.ctx,
    );
    await exec400.flush();
    assert.equal(res400.status, 400);
    assert.equal(res400.headers.get('Cache-Control'), 'no-store');
    assert.equal(edge.putCalls.length, 0);

    const failing = createMockD1({ failOnQuery: true });
    const exec500 = createMockExecutionContext();
    const res500 = await worker.fetch(
      new Request('https://fifo.resear.tech/api/problems'),
      { DB: failing.db } as Env,
      exec500.ctx,
    );
    await exec500.flush();
    assert.equal(res500.status, 500);
    assert.equal(res500.headers.get('Cache-Control'), 'no-store');
    assert.equal(edge.putCalls.length, 0);
  });

  it('preserves Cache-Control: no-store on all private, health, and mutating routes', async () => {
    const { db } = createMockD1();
    const env = { DB: db } as Env;
    const exec = createMockExecutionContext();

    const requests: Request[] = [
      new Request('https://fifo.resear.tech/api/health'),
      new Request('https://fifo.resear.tech/api/state', { headers: { 'X-User-Id': 'user_1' } }),
      new Request('https://fifo.resear.tech/api/state', {
        method: 'PUT',
        headers: { 'X-User-Id': 'user_1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ drafts: {} }),
      }),
      new Request('https://fifo.resear.tech/api/submissions', { headers: { 'X-User-Id': 'user_1' } }),
      new Request('https://fifo.resear.tech/api/submissions', {
        method: 'POST',
        headers: { 'X-User-Id': 'user_1', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'sub-1',
          problemId: 'FIFO-0002',
          language: 'Python 3',
          verdict: 'Accepted',
          code: 'print(1)',
        }),
      }),
      new Request('https://fifo.resear.tech/api/users/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sub: 'user_1', email: 'u@example.com', name: 'User' }),
      }),
      new Request('https://fifo.resear.tech/api/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: 'Python 3', source: 'print(1)', stdin: '' }),
      }),
    ];

    for (const req of requests) {
      const res = await worker.fetch(req, env, exec.ctx);
      assert.equal(
        res.headers.get('Cache-Control'),
        'no-store',
        `${req.method} ${new URL(req.url).pathname} must return Cache-Control: no-store`,
      );
    }

    assert.equal(edge.putCalls.length, 0, 'private/mutating routes must never write to caches.default');
  });
});
