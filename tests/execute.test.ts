import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import worker, {
  MAX_BATCH_CASES,
  MAX_BATCH_INPUT_LENGTH,
  MAX_INPUT_LENGTH,
  MAX_SOURCE_LENGTH,
  evaluateSandboxResult,
  type Env,
} from '../worker/index.ts';
import { executeCode, executeCodeBatch } from '../src/utils/api.ts';
import { evaluateBatchSubmission } from '../src/utils/judge.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    DB: {} as Env['DB'],
    ASSETS: {} as Env['ASSETS'],
    FIFO_SANDBOX_URL: 'https://sandbox.example.test',
    FIFO_SANDBOX_BEARER_TOKEN: 'bearer-secret',
    FIFO_INTERNAL_TOKEN: 'internal-secret',
    ...overrides,
  };
}

function makeCtx() {
  const promises: Promise<unknown>[] = [];
  const ctx = {
    waitUntil(promise: Promise<unknown>) {
      promises.push(promise);
    },
    passThroughOnException() {},
  };
  return {
    ctx: ctx as unknown as ExecutionContext,
    promises,
    async flush() {
      await Promise.all(promises);
    },
  };
}

function makeExecuteRequest(body: unknown): Request {
  return new Request('https://fifo.example.test/api/execute', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('single-case /api/execute returns identical fields without awaiting DELETE cleanup', async () => {
  const originalFetch = globalThis.fetch;
  let deleteStarted = false;
  let deleteFinished = false;
  let deletedUrl = '';

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? 'GET';

    if (url.endsWith('/internal/tests') && method === 'POST') {
      return new Response(JSON.stringify({ test: { id: 'single-test-1' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith('/internal/bench/run') && method === 'POST') {
      const parsed = JSON.parse(String(init?.body ?? '{}'));
      assert.deepEqual(parsed.testIds, ['single-test-1']);
      return new Response(
        JSON.stringify({
          verdict: 'AC',
          results: [
            {
              testId: 'single-test-1',
              rawStdout: '42\n',
              stderr: '',
              exitCode: 0,
              wallMs: 12,
              cpuMs: 8,
              verdict: 'AC',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/internal/tests/single-test-1') && method === 'DELETE') {
      deleteStarted = true;
      deletedUrl = url;
      await delay(120);
      deleteFinished = true;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`);
  }) as typeof fetch;

  try {
    const { ctx, promises, flush } = makeCtx();
    const start = performance.now();
    const res = await worker.fetch(
      makeExecuteRequest({
        language: 'C++20',
        source: '#include <iostream>\nint main(){std::cout<<42;}',
        stdin: '1 2',
        expected: '42',
        checkerType: 'exact',
      }),
      makeEnv(),
      ctx,
    );
    const elapsedMs = performance.now() - start;

    assert.equal(res.status, 200);
    assert.equal(deleteFinished, false, 'HTTP response must return before DELETE cleanup completes');
    assert.ok(elapsedMs < 80, `Expected fast return without awaiting DELETE, got ${elapsedMs.toFixed(1)}ms`);
    assert.equal(promises.length, 1, 'Cleanup promise must be registered with ctx.waitUntil');

    const data = (await res.json()) as Record<string, unknown>;
    assert.deepEqual(data, {
      ok: true,
      verdict: 'Accepted',
      reason: 'exact match',
      stdout: '42\n',
      stderr: '',
      exitCode: 0,
      wallMs: 12,
      cpuMs: 8,
    });

    await flush();
    assert.equal(deleteStarted, true);
    assert.equal(deleteFinished, true);
    assert.match(deletedUrl, /\/internal\/tests\/single-test-1\?sessionId=cf_/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('batch /api/execute enforces payload validation and 413 guardrails', async () => {
  const env = makeEnv();

  // Empty cases -> 400
  {
    const { ctx } = makeCtx();
    const res = await worker.fetch(
      makeExecuteRequest({ language: 'Python 3', source: 'print(1)', cases: [] }),
      env,
      ctx,
    );
    assert.equal(res.status, 400);
  }

  // Non-array cases -> 400
  {
    const { ctx } = makeCtx();
    const res = await worker.fetch(
      makeExecuteRequest({ language: 'Python 3', source: 'print(1)', cases: 'invalid' }),
      env,
      ctx,
    );
    assert.equal(res.status, 400);
  }

  // Invalid case element -> 400
  {
    const { ctx } = makeCtx();
    const res = await worker.fetch(
      makeExecuteRequest({ language: 'Python 3', source: 'print(1)', cases: [null] }),
      env,
      ctx,
    );
    assert.equal(res.status, 400);
  }

  // Too many cases -> 413
  {
    const { ctx } = makeCtx();
    const tooMany = Array.from({ length: MAX_BATCH_CASES + 1 }, () => ({ stdin: '1' }));
    const res = await worker.fetch(
      makeExecuteRequest({ language: 'Python 3', source: 'print(1)', cases: tooMany }),
      env,
      ctx,
    );
    assert.equal(res.status, 413);
  }

  // Single case input too large -> 413
  {
    const { ctx } = makeCtx();
    const res = await worker.fetch(
      makeExecuteRequest({
        language: 'Python 3',
        source: 'print(1)',
        cases: [{ stdin: 'a'.repeat(MAX_INPUT_LENGTH + 1) }],
      }),
      env,
      ctx,
    );
    assert.equal(res.status, 413);
  }

  // Combined batch input too large -> 413
  {
    const { ctx } = makeCtx();
    const chunk = 'a'.repeat(180_000);
    const count = Math.floor(MAX_BATCH_INPUT_LENGTH / chunk.length) + 1;
    const cases = Array.from({ length: count }, () => ({ stdin: chunk }));
    const res = await worker.fetch(
      makeExecuteRequest({ language: 'Python 3', source: 'print(1)', cases }),
      env,
      ctx,
    );
    assert.equal(res.status, 413);
  }

  // Source too large -> 413
  {
    const { ctx } = makeCtx();
    const res = await worker.fetch(
      makeExecuteRequest({
        language: 'Python 3',
        source: 'x'.repeat(MAX_SOURCE_LENGTH + 1),
        cases: [{ stdin: '1' }],
      }),
      env,
      ctx,
    );
    assert.equal(res.status, 413);
  }

  // Unsupported language -> 400
  {
    const { ctx } = makeCtx();
    const res = await worker.fetch(
      makeExecuteRequest({ language: 'Rust', source: 'fn main(){}', cases: [{ stdin: '1' }] }),
      env,
      ctx,
    );
    assert.equal(res.status, 400);
  }
});

test('batch /api/execute registers tests in parallel under one session, compiles once, maps verdicts, and defers cleanup', async () => {
  const originalFetch = globalThis.fetch;
  let inFlightRegistrations = 0;
  let maxConcurrentRegistrations = 0;
  const registrationSessionIds = new Set<string>();
  let benchRunCount = 0;
  let benchTestIds: string[] = [];
  const deletedIds: string[] = [];
  let deleteCompletedCount = 0;

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? 'GET';

    if (url.endsWith('/internal/tests') && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { sessionId: string; name: string };
      registrationSessionIds.add(body.sessionId);
      inFlightRegistrations += 1;
      maxConcurrentRegistrations = Math.max(maxConcurrentRegistrations, inFlightRegistrations);
      await delay(20);
      inFlightRegistrations -= 1;
      return new Response(JSON.stringify({ test: { id: `tid-${body.name}` } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.endsWith('/internal/bench/run') && method === 'POST') {
      benchRunCount += 1;
      const body = JSON.parse(String(init?.body ?? '{}')) as { sessionId: string; testIds: string[] };
      registrationSessionIds.add(body.sessionId);
      benchTestIds = body.testIds;
      // Intentionally return out-of-order results with testId to verify testId alignment
      return new Response(
        JSON.stringify({
          verdict: 'OK',
          results: [
            { testId: 'tid-case-5', rawStdout: 'hello\n', stderr: '', exitCode: 0, wallMs: 5, cpuMs: 3, verdict: 'OK' },
            { testId: 'tid-case-4', rawStdout: '', stderr: 'segfault', exitCode: 139, wallMs: 9, cpuMs: 4, verdict: 'RE' },
            { testId: 'tid-case-3', rawStdout: '3.141593\n', stderr: '', exitCode: 0, wallMs: 14, cpuMs: 10, verdict: 'OK' },
            { testId: 'tid-case-2', rawStdout: 'yes\n', stderr: '', exitCode: 0, wallMs: 11, cpuMs: 7, verdict: 'OK' },
            { testId: 'tid-case-1', rawStdout: '10\n', stderr: '', exitCode: 0, wallMs: 7, cpuMs: 4, verdict: 'OK' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.includes('/internal/tests/') && method === 'DELETE') {
      const match = url.match(/\/internal\/tests\/([^?]+)/);
      if (match) deletedIds.push(decodeURIComponent(match[1]));
      await delay(100);
      deleteCompletedCount += 1;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }

    throw new Error(`Unexpected fetch: ${method} ${url}`);
  }) as typeof fetch;

  try {
    const { ctx, promises, flush } = makeCtx();
    const res = await worker.fetch(
      makeExecuteRequest({
        language: 'C++20',
        source: 'int main(){}',
        checkerType: 'exact',
        cases: [
          { stdin: '1', expected: '10', checkerType: 'exact' },
          { stdin: '2', expected: 'YES', checkerType: 'yes_no' },
          { stdin: '3', expected: '3.14159', checkerType: 'float' },
          { stdin: '4', expected: '0', checkerType: 'exact' },
          { stdin: '5', expected: null },
        ],
      }),
      makeEnv(),
      ctx,
    );

    assert.equal(res.status, 200);
    assert.equal(deleteCompletedCount, 0, 'Response must not wait for DELETE cleanup');
    assert.equal(promises.length, 1);
    assert.equal(registrationSessionIds.size, 1, 'All registrations and bench run must share one sessionId');
    assert.ok(maxConcurrentRegistrations > 1, `Expected parallel test registrations, max concurrency was ${maxConcurrentRegistrations}`);
    assert.equal(benchRunCount, 1, 'Must invoke /internal/bench/run exactly once');
    assert.deepEqual(benchTestIds, ['tid-case-1', 'tid-case-2', 'tid-case-3', 'tid-case-4', 'tid-case-5']);

    const data = (await res.json()) as {
      ok: boolean;
      results: Array<{ verdict: string; reason: string; wallMs: number; exitCode: number }>;
    };
    assert.equal(data.ok, true);
    assert.equal(data.results.length, 5);
    assert.equal(data.results[0].verdict, 'Accepted');
    assert.equal(data.results[0].reason, 'exact match');
    assert.equal(data.results[1].verdict, 'Accepted');
    assert.equal(data.results[1].reason, 'yes/no match');
    assert.equal(data.results[2].verdict, 'Accepted');
    assert.equal(data.results[2].reason, 'within 1e-5 tolerance');
    assert.equal(data.results[3].verdict, 'Runtime Error');
    assert.equal(data.results[3].exitCode, 139);
    assert.equal(data.results[4].verdict, 'Ran');

    await flush();
    assert.equal(deleteCompletedCount, 5);
    assert.deepEqual(deletedIds.sort(), ['tid-case-1', 'tid-case-2', 'tid-case-3', 'tid-case-4', 'tid-case-5']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('batch /api/execute maps Compilation Error when sandbox returns single or empty results', async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? 'GET';

    if (url.endsWith('/internal/tests') && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { name: string };
      return new Response(JSON.stringify({ test: { id: `ce-${body.name}` } }), { status: 200 });
    }
    if (url.endsWith('/internal/bench/run') && method === 'POST') {
      return new Response(
        JSON.stringify({
          verdict: 'CE',
          results: [{ verdict: 'CE', stderr: 'main.cpp:1:1: error: expected ;', exitCode: 1, wallMs: 0, cpuMs: 0 }],
        }),
        { status: 200 },
      );
    }
    if (method === 'DELETE') {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`);
  }) as typeof fetch;

  try {
    const { ctx, flush } = makeCtx();
    const res = await worker.fetch(
      makeExecuteRequest({
        language: 'C++20',
        source: 'broken code',
        cases: [
          { stdin: '1', expected: '1' },
          { stdin: '2', expected: '2' },
          { stdin: '3', expected: '3' },
        ],
      }),
      makeEnv(),
      ctx,
    );
    assert.equal(res.status, 200);
    const data = (await res.json()) as { ok: boolean; results: Array<{ verdict: string; stderr: string }> };
    assert.equal(data.results.length, 3);
    for (const item of data.results) {
      assert.equal(item.verdict, 'Compilation Error');
      assert.match(item.stderr, /expected ;/);
    }
    await flush();
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('partial registration failure cleans up all already-created test IDs via ctx.waitUntil', async () => {
  const originalFetch = globalThis.fetch;
  const deletedIds: string[] = [];

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? 'GET';

    if (url.endsWith('/internal/tests') && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { name: string };
      if (body.name === 'case-2') {
        return new Response('sandbox overloaded', { status: 500 });
      }
      await delay(10);
      return new Response(JSON.stringify({ test: { id: `created-${body.name}` } }), { status: 200 });
    }
    if (url.includes('/internal/tests/') && method === 'DELETE') {
      const match = url.match(/\/internal\/tests\/([^?]+)/);
      if (match) deletedIds.push(decodeURIComponent(match[1]));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`);
  }) as typeof fetch;

  try {
    const { ctx, promises, flush } = makeCtx();
    const res = await worker.fetch(
      makeExecuteRequest({
        language: 'Python 3',
        source: 'print(1)',
        cases: [
          { stdin: '1', expected: '1' },
          { stdin: '2', expected: '2' },
          { stdin: '3', expected: '3' },
        ],
      }),
      makeEnv(),
      ctx,
    );

    assert.equal(res.status, 502);
    assert.equal(promises.length, 1, 'Cleanup of partial registrations must be scheduled via ctx.waitUntil');
    await flush();
    assert.deepEqual(deletedIds.sort(), ['created-case-1', 'created-case-3']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('bench run failure cleans up all created test IDs via ctx.waitUntil', async () => {
  const originalFetch = globalThis.fetch;
  const deletedIds: string[] = [];

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? 'GET';

    if (url.endsWith('/internal/tests') && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { name: string };
      return new Response(JSON.stringify({ test: { id: `benchfail-${body.name}` } }), { status: 200 });
    }
    if (url.endsWith('/internal/bench/run') && method === 'POST') {
      return new Response('internal error', { status: 503 });
    }
    if (url.includes('/internal/tests/') && method === 'DELETE') {
      const match = url.match(/\/internal\/tests\/([^?]+)/);
      if (match) deletedIds.push(decodeURIComponent(match[1]));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`);
  }) as typeof fetch;

  try {
    const { ctx, promises, flush } = makeCtx();
    const res = await worker.fetch(
      makeExecuteRequest({
        language: 'Java 21',
        source: 'class Main { public static void main(String[] a){} }',
        cases: [
          { stdin: '1', expected: '1' },
          { stdin: '2', expected: '2' },
        ],
      }),
      makeEnv(),
      ctx,
    );

    assert.equal(res.status, 502);
    assert.equal(promises.length, 1);
    await flush();
    assert.deepEqual(deletedIds.sort(), ['benchfail-case-1', 'benchfail-case-2']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('evaluateSandboxResult preserves exact verdict precedence', () => {
  assert.equal(
    evaluateSandboxResult({ verdict: 'CE', exitCode: 1, rawStdout: 'ok' }, undefined, 'ok', 'exact').verdict,
    'Compilation Error',
  );
  assert.equal(
    evaluateSandboxResult({ verdict: 'TLE', exitCode: 137, rawStdout: 'ok' }, undefined, 'ok', 'exact').verdict,
    'Time Limit Exceeded',
  );
  assert.equal(
    evaluateSandboxResult({ verdict: 'OK', exitCode: 1, rawStdout: 'ok' }, undefined, 'ok', 'exact').verdict,
    'Runtime Error',
  );
  assert.equal(
    evaluateSandboxResult({ verdict: 'OK', exitCode: 0, rawStdout: '1.000001' }, undefined, '1.0', 'float').verdict,
    'Accepted',
  );
  assert.equal(
    evaluateSandboxResult({ verdict: 'OK', exitCode: 0, rawStdout: '1.1' }, undefined, '1.0', 'float').verdict,
    'Wrong Answer',
  );
  assert.equal(
    evaluateSandboxResult({ verdict: 'OK', exitCode: 0, rawStdout: 'hello' }, undefined, null, 'exact').verdict,
    'Ran',
  );
});

test('evaluateBatchSubmission preserves sample-order judging semantics', () => {
  const samples = [
    { input: '1', output: '10' },
    { input: '2', output: '20' },
    { input: '3', output: '30' },
    { input: '4', output: '40' },
  ];

  // Failing at index K = 3 (0-based 2)
  const partialFail = evaluateBatchSubmission(samples, {
    ok: true,
    results: [
      { ok: true, verdict: 'Accepted', reason: 'exact match', stdout: '10', stderr: '', exitCode: 0, wallMs: 12, cpuMs: 5 },
      { ok: true, verdict: 'Accepted', reason: 'exact match', stdout: '20', stderr: '', exitCode: 0, wallMs: 25, cpuMs: 10 },
      { ok: true, verdict: 'Wrong Answer', reason: 'output mismatch', stdout: '99', stderr: '', exitCode: 0, wallMs: 18, cpuMs: 8 },
      { ok: true, verdict: 'Accepted', reason: 'exact match', stdout: '40', stderr: '', exitCode: 0, wallMs: 99, cpuMs: 50 },
    ],
  });

  assert.equal(partialFail.finalVerdict, 'Wrong Answer');
  assert.equal(partialFail.failedTest, 3);
  assert.equal(partialFail.passedCount, 2);
  assert.equal(partialFail.maxWallMs, 25, 'maxWallMs must stop at the first failing sample');
  assert.equal(partialFail.lastResult?.caseLabel, 'Sample 3 / 4');
  assert.deepEqual(
    partialFail.caseOutcomes.map((o) => o.status),
    ['passed', 'passed', 'failed', 'pending'],
  );

  // Compilation error reports Sample 1 / 4
  const ce = evaluateBatchSubmission(samples, {
    ok: true,
    results: samples.map(() => ({
      ok: true,
      verdict: 'Compilation Error' as const,
      reason: 'Compilation failed',
      stdout: '',
      stderr: 'error: syntax',
      exitCode: 1,
      wallMs: 0,
      cpuMs: 0,
    })),
  });
  assert.equal(ce.finalVerdict, 'Compilation Error');
  assert.equal(ce.failedTest, 1);
  assert.equal(ce.passedCount, 0);
  assert.equal(ce.lastResult?.caseLabel, 'Sample 1 / 4');
  assert.deepEqual(
    ce.caseOutcomes.map((o) => o.status),
    ['failed', 'pending', 'pending', 'pending'],
  );

  // All pass
  const allPass = evaluateBatchSubmission(samples, {
    ok: true,
    results: samples.map((s, idx) => ({
      ok: true,
      verdict: 'Accepted' as const,
      reason: 'exact match',
      stdout: s.output,
      stderr: '',
      exitCode: 0,
      wallMs: (idx + 1) * 10,
      cpuMs: 5,
    })),
  });
  assert.equal(allPass.finalVerdict, 'Accepted');
  assert.equal(allPass.failedTest, undefined);
  assert.equal(allPass.passedCount, 4);
  assert.equal(allPass.maxWallMs, 40);
  assert.equal(allPass.lastResult?.caseLabel, 'Sample 4 / 4');
});

test('client executeCode and executeCodeBatch send single POST /api/execute requests', async () => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; body: unknown }> = [];

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const body = JSON.parse(String(init?.body ?? '{}'));
    calls.push({ url, body });
    if (Array.isArray(body.cases)) {
      return new Response(
        JSON.stringify({
          ok: true,
          results: body.cases.map(() => ({
            verdict: 'Accepted',
            reason: 'exact match',
            stdout: '1',
            stderr: '',
            exitCode: 0,
            wallMs: 5,
            cpuMs: 2,
          })),
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        ok: true,
        verdict: 'Ran',
        reason: 'Executed on custom input',
        stdout: 'ok',
        stderr: '',
        exitCode: 0,
        wallMs: 3,
        cpuMs: 1,
      }),
      { status: 200 },
    );
  }) as typeof fetch;

  try {
    const single = await executeCode({ language: 'Python 3', source: 'print("ok")', stdin: '' });
    assert.equal(single.ok, true);
    assert.equal(single.verdict, 'Ran');

    const batch = await executeCodeBatch({
      language: 'Python 3',
      source: 'print(1)',
      checkerType: 'exact',
      cases: [
        { stdin: 'a', expected: '1' },
        { stdin: 'b', expected: '1' },
        { stdin: 'c', expected: '1' },
      ],
    });
    assert.equal(batch.ok, true);
    assert.equal(batch.results.length, 3);
    assert.equal(calls.length, 2, '1 call for executeCode + 1 call for executeCodeBatch');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('regression checks: WorkspacePage uses batch submission and Worker defers DELETE cleanup', () => {
  const workspaceSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/pages/WorkspacePage.tsx'), 'utf8');
  const submitMatch = workspaceSrc.match(/async function submitCode\(\)[\s\S]*?^\s{2}\}/m);
  assert.ok(submitMatch, 'Could not locate submitCode in WorkspacePage.tsx');
  const submitBody = submitMatch[0];
  assert.match(submitBody, /executeCodeBatch\(/, 'submitCode must call executeCodeBatch');
  assert.doesNotMatch(submitBody, /await\s+executeCode\(/, 'submitCode must not sequentially await executeCode');

  const workerSrc = fs.readFileSync(path.join(REPO_ROOT, 'worker/index.ts'), 'utf8');
  assert.match(
    workerSrc,
    /async fetch\(request:\s*Request,\s*env:\s*Env,\s*ctx:\s*ExecutionContext\)/,
    'Worker fetch handler must accept ctx: ExecutionContext',
  );
  assert.match(workerSrc, /ctx\.waitUntil\(cleanupPromise\)/, 'Worker must schedule DELETE cleanup via ctx.waitUntil');
  assert.doesNotMatch(
    workerSrc,
    /await\s+fetch\([^)]*DELETE/s,
    'Worker must not await DELETE cleanup before returning',
  );
});

test('timing benchmark: batched execution with deferred cleanup beats sequential execution across C++20, Java 21, and Python 3', async () => {
  const originalFetch = globalThis.fetch;
  const languages = [
    { name: 'C++20', compileMs: 55, runPerCaseMs: 6, source: 'int main(){}' },
    { name: 'Java 21', compileMs: 45, runPerCaseMs: 8, source: 'class Main{public static void main(String[] a){}}' },
    { name: 'Python 3', compileMs: 25, runPerCaseMs: 6, source: 'print(1)' },
  ];
  const sampleCount = 5;
  const samples = Array.from({ length: sampleCount }, (_, i) => ({
    stdin: `${i + 1}`,
    expected: `${i + 1}`,
  }));

  for (const lang of languages) {
    let seqBenchCalls = 0;
    let batchBenchCalls = 0;

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = init?.method ?? 'GET';

      if (url.endsWith('/internal/tests') && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { name: string };
        await delay(12);
        return new Response(JSON.stringify({ test: { id: `t-${body.name}` } }), { status: 200 });
      }
      if (url.endsWith('/internal/bench/run') && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { testIds: string[] };
        if (body.testIds.length === 1) seqBenchCalls += 1;
        else batchBenchCalls += 1;
        await delay(lang.compileMs + body.testIds.length * lang.runPerCaseMs);
        return new Response(
          JSON.stringify({
            verdict: 'AC',
            results: body.testIds.map((id, idx) => ({
              testId: id,
              rawStdout: `${idx + 1}\n`,
              stderr: '',
              exitCode: 0,
              wallMs: lang.runPerCaseMs,
              cpuMs: 3,
              verdict: 'AC',
            })),
          }),
          { status: 200 },
        );
      }
      if (method === 'DELETE') {
        await delay(15);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    }) as typeof fetch;

    try {
      // Simulate BEFORE (sequential S requests + awaited DELETE per sample)
      const seqStart = performance.now();
      for (let i = 0; i < sampleCount; i++) {
        const { ctx, flush } = makeCtx();
        const res = await worker.fetch(
          makeExecuteRequest({
            language: lang.name,
            source: lang.source,
            stdin: samples[i].stdin,
            expected: samples[i].expected,
          }),
          makeEnv(),
          ctx,
        );
        assert.equal(res.status, 200);
        await flush(); // old code awaited DELETE before returning
      }
      const seqMs = performance.now() - seqStart;

      // Measure AFTER (1 batched request + deferred DELETE via ctx.waitUntil)
      const { ctx, flush } = makeCtx();
      const batchStart = performance.now();
      const batchRes = await worker.fetch(
        makeExecuteRequest({
          language: lang.name,
          source: lang.source,
          cases: samples,
        }),
        makeEnv(),
        ctx,
      );
      const batchMs = performance.now() - batchStart;
      assert.equal(batchRes.status, 200);
      await flush();

      assert.equal(seqBenchCalls, sampleCount);
      assert.equal(batchBenchCalls, 1);
      assert.ok(
        batchMs < seqMs * 0.5,
        `[${lang.name}] Expected >50% latency drop: sequential=${seqMs.toFixed(1)}ms, batched=${batchMs.toFixed(1)}ms`,
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  }
});
