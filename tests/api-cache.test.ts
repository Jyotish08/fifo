import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  LruTtlCache,
  clearProblemCaches,
  fetchProblemDetail,
  fetchProblems,
  getCachedProblemDetail,
  getCachedProblems,
  prefetchProblemDetail,
  type ProblemsListResponse,
  type RemoteProblemDetail,
} from '../src/utils/api.ts';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function makeDetail(id: string, prevId: string | null = null, nextId: string | null = null): RemoteProblemDetail {
  return {
    id,
    title: `Problem ${id}`,
    tags: ['dp'],
    askingStyle: 'standard',
    outputType: 'exact',
    timeLimitMs: 2000,
    memoryLimitMb: 256,
    rating: 1500,
    sourceBatch: 'batch-1',
    statement: 'Statement',
    inputFormat: 'Input',
    outputFormat: 'Output',
    constraints: 'Constraints',
    samples: [{ input: '1\n', output: '1\n' }],
    prevId,
    nextId,
  };
}

function makeList(ids: string[], page = 1, limit = 50): ProblemsListResponse {
  return {
    items: ids.map((id) => ({
      id,
      title: `Problem ${id}`,
      tags: ['dp'],
      askingStyle: 'standard',
      outputType: 'exact',
      timeLimitMs: 2000,
      memoryLimitMb: 256,
      rating: 1500,
      sourceBatch: 'batch-1',
    })),
    total: ids.length,
    page,
    limit,
  };
}

describe('LruTtlCache', () => {
  it('evicts least-recently-used entries when exceeding maxEntries and refreshes recency on get()', () => {
    const cache = new LruTtlCache<string>(2, 60_000);
    cache.set('a', '1', 1000);
    cache.set('b', '2', 1000);
    // Touch 'a' so 'b' becomes least-recently-used
    assert.equal(cache.get('a', 1001), '1');
    cache.set('c', '3', 1002);

    assert.equal(cache.size, 2);
    assert.equal(cache.get('b', 1003), undefined);
    assert.equal(cache.get('a', 1003), '1');
    assert.equal(cache.get('c', 1003), '3');
  });

  it('expires entries once TTL has elapsed', () => {
    const cache = new LruTtlCache<string>(10, 5 * 60 * 1000);
    cache.set('k', 'v', 1_000);
    assert.equal(cache.get('k', 1_000 + 299_999), 'v');
    assert.equal(cache.get('k', 1_000 + 300_000), undefined);
    assert.equal(cache.size, 0);
  });
});

describe('Client problem cache, deduplication, AbortSignal, and prefetch', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearProblemCaches();
  });

  afterEach(() => {
    clearProblemCaches();
    globalThis.fetch = originalFetch;
  });

  it('caches fetchProblems 200 OK responses and serves synchronous getCachedProblems hits with 0 network calls', async () => {
    let calls = 0;
    const payload = makeList(['FIFO-0001', 'FIFO-0002']);
    globalThis.fetch = (async () => {
      calls += 1;
      return jsonResponse(payload);
    }) as typeof fetch;

    assert.equal(getCachedProblems({ q: '', outputType: 'All', page: 1, limit: 50 }), null);

    const first = await fetchProblems({ q: '  ', outputType: 'All', page: 1, limit: 50 });
    assert.deepEqual(first, payload);
    assert.equal(calls, 1);

    // Equivalent normalized query hits sync peek and async fetch with 0 additional fetches
    assert.deepEqual(getCachedProblems({ page: 1, limit: 50 }), payload);
    const second = await fetchProblems({ q: '', page: 1, limit: 50 });
    assert.deepEqual(second, payload);
    assert.equal(calls, 1);
  });

  it('never caches non-200 responses for fetchProblems or fetchProblemDetail', async () => {
    let listCalls = 0;
    let detailCalls = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/problems?')) {
        listCalls += 1;
        return jsonResponse({ error: 'Server error' }, 500);
      }
      detailCalls += 1;
      return jsonResponse({ error: 'Not found' }, 404);
    }) as typeof fetch;

    const list1 = await fetchProblems({ page: 1, limit: 50 });
    assert.equal(list1, null);
    assert.equal(getCachedProblems({ page: 1, limit: 50 }), null);
    await fetchProblems({ page: 1, limit: 50 });
    assert.equal(listCalls, 2);

    const detail1 = await fetchProblemDetail('FIFO-404');
    assert.equal(detail1, null);
    assert.equal(getCachedProblemDetail('FIFO-404'), null);
    await fetchProblemDetail('FIFO-404');
    assert.equal(detailCalls, 2);
  });

  it('deduplicates concurrent in-flight requests and detaches per-caller AbortSignal', async () => {
    let fetchCount = 0;
    let underlyingAborted = false;
    let resolveFetch!: (res: Response) => void;
    const payload = makeList(['FIFO-0001']);

    globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
      fetchCount += 1;
      init?.signal?.addEventListener('abort', () => {
        underlyingAborted = true;
      });
      return new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });
    }) as typeof fetch;

    const c1 = new AbortController();
    const c2 = new AbortController();

    const p1 = fetchProblems({ q: 'dp', page: 1, limit: 7 }, { signal: c1.signal });
    const p2 = fetchProblems({ q: ' dp ', page: 1, limit: 7 }, { signal: c2.signal });

    assert.equal(fetchCount, 1, 'concurrent identical requests must share a single fetch');

    // Aborting caller 1 must settle caller 1 cleanly without aborting caller 2
    c1.abort();
    const res1 = await p1;
    assert.equal(res1, null);
    assert.equal(underlyingAborted, false, 'underlying fetch must stay alive while caller 2 is active');

    resolveFetch(jsonResponse(payload));
    const res2 = await p2;
    assert.deepEqual(res2, payload);
    assert.deepEqual(getCachedProblems({ q: 'dp', page: 1, limit: 7 }), payload);
  });

  it('aborts the underlying fetch when the sole caller aborts its AbortSignal', async () => {
    let underlyingAborted = false;
    globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          underlyingAborted = true;
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    }) as typeof fetch;

    const controller = new AbortController();
    const p = fetchProblems({ q: 'superseded', page: 1, limit: 50 }, { signal: controller.signal });
    controller.abort();
    const res = await p;
    assert.equal(res, null);
    assert.equal(underlyingAborted, true);
  });

  it('detaches per-caller AbortSignal for shared fetchProblemDetail requests', async () => {
    let fetchCount = 0;
    let underlyingAborted = false;
    let resolveFetch!: (res: Response) => void;
    const detail = makeDetail('FIFO-0005', 'FIFO-0004', 'FIFO-0006');

    globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
      fetchCount += 1;
      init?.signal?.addEventListener('abort', () => {
        underlyingAborted = true;
      });
      return new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });
    }) as typeof fetch;

    const c1 = new AbortController();
    const p1 = fetchProblemDetail('FIFO-0005', { signal: c1.signal });
    const p2 = fetchProblemDetail('FIFO-0005');

    assert.equal(fetchCount, 1);
    c1.abort();
    await assert.rejects(p1, (err: unknown) => err instanceof DOMException && err.name === 'AbortError');
    assert.equal(underlyingAborted, false);

    resolveFetch(jsonResponse(detail));
    const resolved = await p2;
    assert.deepEqual(resolved, detail);
    assert.deepEqual(getCachedProblemDetail('FIFO-0005'), detail);
  });

  it('prefetchProblemDetail silently populates cache and avoids duplicate fetches', async () => {
    let calls = 0;
    const detail = makeDetail('FIFO-0003', 'FIFO-0002', 'FIFO-0004');
    globalThis.fetch = (async () => {
      calls += 1;
      return jsonResponse(detail);
    }) as typeof fetch;

    prefetchProblemDetail('FIFO-0003');
    prefetchProblemDetail('FIFO-0003'); // in-flight no-op
    assert.equal(calls, 1);

    const loaded = await fetchProblemDetail('FIFO-0003');
    assert.deepEqual(loaded, detail);
    assert.equal(calls, 1, 'foreground fetchProblemDetail shares in-flight prefetch or cache hit');
    assert.deepEqual(getCachedProblemDetail('FIFO-0003'), detail);

    // Subsequent prefetch is a no-op because it is cached
    prefetchProblemDetail('FIFO-0003');
    assert.equal(calls, 1);
  });
});
