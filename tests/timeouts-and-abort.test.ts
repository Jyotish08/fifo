import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { SANDBOX_TIMEOUT_MS, type Env } from '../worker/index.ts';
import { executeCode, fetchProblems, isAbortError } from '../src/utils/api.ts';

function makeEnv(): Env {
  return {
    DB: {} as Env['DB'],
    ASSETS: {} as Env['ASSETS'],
    FIFO_SANDBOX_URL: 'https://sandbox.example.test',
    FIFO_SANDBOX_BEARER_TOKEN: 'test-token',
  };
}

function stalledFetch(signal?: AbortSignal | null): Promise<Response> {
  return new Promise<Response>((_resolve, reject) => {
    if (!signal) {
      reject(new Error('Expected AbortSignal to be provided to fetch'));
      return;
    }
    if (signal.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      return;
    }
    // Simulate an active socket keeping the event loop alive while AbortSignal.timeout's unref timer runs
    const keepAlive = setTimeout(() => {
      reject(new Error('stalledFetch timed out without receiving abort'));
    }, 5_000);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(keepAlive);
        reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}

function withPatchedFetchAndTimeouts(
  fetchImpl: typeof globalThis.fetch,
  shortTimeoutMs: number,
  fn: (requestedTimeouts: number[]) => Promise<void>,
): Promise<void> {
  const originalFetch = globalThis.fetch;
  const originalTimeout = AbortSignal.timeout;
  const requestedTimeouts: number[] = [];

  globalThis.fetch = fetchImpl;
  AbortSignal.timeout = ((ms: number) => {
    requestedTimeouts.push(ms);
    return originalTimeout.call(AbortSignal, shortTimeoutMs);
  }) as typeof AbortSignal.timeout;

  return fn(requestedTimeouts).finally(() => {
    globalThis.fetch = originalFetch;
    AbortSignal.timeout = originalTimeout;
  });
}

test('GET /api/sandbox/health bounds stalled upstream fetch and returns HTTP 504', async () => {
  const seenSignals: Array<AbortSignal | null | undefined> = [];

  await withPatchedFetchAndTimeouts(
    async (_input, init) => {
      seenSignals.push(init?.signal);
      return stalledFetch(init?.signal);
    },
    25,
    async (requestedTimeouts) => {
      const started = Date.now();
      const res = await worker.fetch(new Request('https://fifo.test/api/sandbox/health'), makeEnv());
      const elapsed = Date.now() - started;
      const body = (await res.json()) as { ok?: boolean; error?: string };

      assert.equal(res.status, 504);
      assert.equal(body.ok, false);
      assert.match(body.error ?? '', /timed out/i);
      assert.deepEqual(requestedTimeouts, [SANDBOX_TIMEOUT_MS.health]);
      assert.equal(seenSignals.length, 1);
      assert.equal(seenSignals[0]?.aborted, true);
      assert.ok(elapsed < 1000, `Expected bounded timeout, took ${elapsed}ms`);
    },
  );
});

test('POST /api/execute returns HTTP 504 when POST /internal/tests times out', async () => {
  await withPatchedFetchAndTimeouts(
    async (input, init) => {
      const url = String(input);
      assert.ok(url.endsWith('/internal/tests'));
      return stalledFetch(init?.signal);
    },
    25,
    async (requestedTimeouts) => {
      const req = new Request('https://fifo.test/api/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language: 'Python 3',
          source: 'print(1)',
          stdin: '',
        }),
      });
      const res = await worker.fetch(req, makeEnv());
      const body = (await res.json()) as { ok?: boolean; error?: string };

      assert.equal(res.status, 504);
      assert.equal(body.ok, false);
      assert.match(body.error ?? '', /timed out/i);
      assert.deepEqual(requestedTimeouts, [SANDBOX_TIMEOUT_MS.setup]);
    },
  );
});

test('POST /api/execute returns HTTP 504 when POST /internal/bench/run times out and still runs cleanup', async () => {
  const calledUrls: string[] = [];

  await withPatchedFetchAndTimeouts(
    async (input, init) => {
      const url = String(input);
      calledUrls.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`);

      if (url.endsWith('/internal/tests') && init?.method === 'POST') {
        return new Response(JSON.stringify({ test: { id: 'test-123' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/internal/bench/run') && init?.method === 'POST') {
        return stalledFetch(init?.signal);
      }
      if (init?.method === 'DELETE') {
        return new Response('', { status: 204 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
    25,
    async (requestedTimeouts) => {
      const req = new Request('https://fifo.test/api/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language: 'Python 3',
          source: 'print(1)',
          stdin: '',
        }),
      });
      const res = await worker.fetch(req, makeEnv());
      const body = (await res.json()) as { ok?: boolean; error?: string };

      assert.equal(res.status, 504);
      assert.equal(body.ok, false);
      assert.deepEqual(requestedTimeouts, [
        SANDBOX_TIMEOUT_MS.setup,
        SANDBOX_TIMEOUT_MS.run,
        SANDBOX_TIMEOUT_MS.cleanup,
      ]);
      assert.deepEqual(calledUrls, [
        'POST /internal/tests',
        'POST /internal/bench/run',
        'DELETE /internal/tests/test-123',
      ]);
    },
  );
});

test('POST /api/execute succeeds even when finally DELETE cleanup times out', async () => {
  let cleanupSignal: AbortSignal | null | undefined;

  await withPatchedFetchAndTimeouts(
    async (input, init) => {
      const url = String(input);
      if (url.endsWith('/internal/tests') && init?.method === 'POST') {
        return new Response(JSON.stringify({ test: { id: 'test-456' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/internal/bench/run') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            verdict: 'AC',
            results: [{ rawStdout: '42\n', stderr: '', exitCode: 0, wallMs: 12, cpuMs: 10, verdict: 'AC' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (init?.method === 'DELETE') {
        cleanupSignal = init?.signal;
        return stalledFetch(init?.signal);
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
    25,
    async (requestedTimeouts) => {
      const req = new Request('https://fifo.test/api/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language: 'Python 3',
          source: 'print(42)',
          stdin: '',
          expected: '42',
          checkerType: 'exact',
        }),
      });
      const res = await worker.fetch(req, makeEnv());
      const body = (await res.json()) as { ok?: boolean; verdict?: string; stdout?: string };

      assert.equal(res.status, 200);
      assert.equal(body.ok, true);
      assert.equal(body.verdict, 'Accepted');
      assert.equal(body.stdout, '42\n');
      assert.equal(cleanupSignal?.aborted, true);
      assert.deepEqual(requestedTimeouts, [
        SANDBOX_TIMEOUT_MS.setup,
        SANDBOX_TIMEOUT_MS.run,
        SANDBOX_TIMEOUT_MS.cleanup,
      ]);
    },
  );
});

test('fetchProblems forwards AbortSignal and aborts superseded requests', async () => {
  const originalFetch = globalThis.fetch;
  const capturedSignals: Array<AbortSignal | null | undefined> = [];

  globalThis.fetch = (async (input, init) => {
    capturedSignals.push(init?.signal);
    const url = String(input);
    if (url.includes('q=first')) {
      return stalledFetch(init?.signal);
    }
    return new Response(
      JSON.stringify({
        items: [{ id: 'p2', title: 'Second' }],
        total: 1,
        page: 1,
        limit: 50,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof globalThis.fetch;

  try {
    const firstController = new AbortController();
    const firstPromise = fetchProblems({ q: 'first' }, { signal: firstController.signal });

    // Supersede first request
    firstController.abort();

    const secondController = new AbortController();
    const secondResult = await fetchProblems({ q: 'second' }, { signal: secondController.signal });
    const firstResult = await firstPromise;

    assert.equal(firstResult, null);
    assert.equal(capturedSignals[0]?.aborted, true);
    assert.equal(capturedSignals[1]?.aborted, false);
    assert.equal(secondResult?.total, 1);
    assert.equal(secondResult?.items[0]?.id, 'p2');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('executeCode preserves ExecuteResult on HTTP 504 and rejects with AbortError on caller abort', async () => {
  const originalFetch = globalThis.fetch;

  try {
    // 1. HTTP 504 returns ExecuteResult with timeout message
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: false, error: 'Judge sandbox request timed out.' }), {
        status: 504,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof globalThis.fetch;

    const timeoutRes = await executeCode({
      language: 'Python 3',
      source: 'print(1)',
      stdin: '',
    });
    assert.equal(timeoutRes.ok, false);
    assert.equal(timeoutRes.verdict, 'Runtime Error');
    assert.equal(timeoutRes.reason, 'Judge sandbox request timed out.');
    assert.equal(timeoutRes.error, 'Judge sandbox request timed out.');

    // 2. Caller abort rejects with AbortError rather than returning fake Runtime Error
    let seenSignal: AbortSignal | null | undefined;
    globalThis.fetch = (async (_input, init) => {
      seenSignal = init?.signal;
      return stalledFetch(init?.signal);
    }) as typeof globalThis.fetch;

    const controller = new AbortController();
    const runPromise = executeCode(
      { language: 'Python 3', source: 'print(1)', stdin: '' },
      { signal: controller.signal },
    );
    controller.abort();

    await assert.rejects(runPromise, (err: unknown) => {
      assert.equal(isAbortError(err), true);
      return true;
    });
    assert.equal(seenSignal?.aborted, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
