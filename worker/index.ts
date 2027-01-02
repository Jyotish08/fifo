export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  FIFO_SANDBOX_URL?: string;
  FIFO_SANDBOX_BEARER_TOKEN?: string;
  FIFO_INTERNAL_TOKEN?: string;
  VITE_GOOGLE_CLIENT_ID?: string;
}

interface UserPayload {
  sub: string;
  name: string;
  email: string;
  picture?: string;
}

interface StatePayload {
  drafts?: Record<string, string>;
  languages?: Record<string, string>;
  customTemplates?: Record<string, string>;
  registeredContests?: string[];
  activeContest?: { id: string; endAt: number; virtual: boolean; strict: boolean } | null;
  preferences?: { defaultLanguage?: string; vimEnabled?: boolean; verdictMode?: string };
}

interface SubmissionPayload {
  id: string;
  problemId: string;
  user: string;
  language: string;
  verdict: string;
  timeMs: number;
  memoryMb: number;
  code: string;
  createdAt: number;
  testCount: number;
  failedTest?: number;
  compiler: string;
}

interface ProblemRow {
  id: string;
  title: string;
  statement: string;
  input_format: string;
  output_format: string;
  constraints: string;
  samples_json: string;
  tags_json: string;
  asking_style: string;
  output_type: string;
  time_limit_ms: number;
  memory_limit_mb: number;
  rating: number;
  source_batch: string;
  sort_order: number;
}

const VALID_LANGUAGES = new Set(['C++20', 'Python 3', 'Rust', 'Java 21']);
const VALID_VERDICTS = new Set([
  'Accepted',
  'Wrong Answer',
  'Time Limit Exceeded',
  'Memory Limit Exceeded',
  'Compilation Error',
  'Runtime Error',
]);

export const MAX_SOURCE_LENGTH = 200_000;
export const MAX_INPUT_LENGTH = 200_000;
export const MAX_BATCH_CASES = 50;
export const MAX_BATCH_INPUT_LENGTH = 500_000;

export type ExecuteVerdict =
  | 'Accepted'
  | 'Wrong Answer'
  | 'Time Limit Exceeded'
  | 'Compilation Error'
  | 'Runtime Error'
  | 'Ran';

export interface RawSandboxResult {
  testId?: string;
  rawStdout?: string;
  actual?: string;
  stderr?: string;
  exitCode?: number | null;
  wallMs?: number;
  cpuMs?: number;
  verdict?: string;
}

export interface EvaluatedExecuteResult {
  verdict: ExecuteVerdict;
  reason: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  wallMs: number;
  cpuMs: number;
}

const SANDBOX_LANG_MAP: Record<string, string> = {
  'C++20': 'cpp',
  'Python 3': 'python',
  'Java 21': 'java',
  cpp: 'cpp',
  python: 'python',
  java: 'java',
};

export function compareOutputs(actualRaw: string, expectedRaw: string, checkerType: string): { pass: boolean; reason: string } {
  const norm = (s: string) =>
    s
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((line) => line.replace(/[ \t]+$/g, ''))
      .join('\n')
      .trim();

  const actual = norm(actualRaw);
  const expected = norm(expectedRaw);
  if (actual === expected) return { pass: true, reason: 'exact match' };

  const type = (checkerType || 'exact').toLowerCase();
  if (type === 'yes_no' || type === 'yes/no') {
    const aTokens = actual.toUpperCase().split(/\s+/).filter(Boolean);
    const eTokens = expected.toUpperCase().split(/\s+/).filter(Boolean);
    if (aTokens.length === eTokens.length && aTokens.every((t, i) => t === eTokens[i])) {
      return { pass: true, reason: 'yes/no match' };
    }
    return { pass: false, reason: 'yes/no output mismatch' };
  }

  if (type === 'float' || type === 'float_tol') {
    const aTokens = actual.split(/\s+/).filter(Boolean);
    const eTokens = expected.split(/\s+/).filter(Boolean);
    if (aTokens.length !== eTokens.length) {
      return { pass: false, reason: 'token count mismatch' };
    }
    const tol = 1e-5;
    for (let i = 0; i < eTokens.length; i++) {
      const av = Number(aTokens[i]);
      const ev = Number(eTokens[i]);
      if (Number.isNaN(av) || Number.isNaN(ev)) {
        if (aTokens[i] !== eTokens[i]) return { pass: false, reason: `token ${i + 1} mismatch` };
        continue;
      }
      const diff = Math.abs(av - ev);
      const limit = Math.max(tol, tol * Math.abs(ev));
      if (diff > limit) return { pass: false, reason: `float error ${diff.toExponential(2)} > 1e-5` };
    }
    return { pass: true, reason: 'within 1e-5 tolerance' };
  }

  return { pass: false, reason: 'output mismatch' };
}

export function evaluateSandboxResult(
  r: RawSandboxResult | undefined,
  fallbackVerdict: string | undefined,
  expected: string | null | undefined,
  checkerType: string | undefined,
): EvaluatedExecuteResult {
  const stdout = typeof r?.rawStdout === 'string' ? r.rawStdout : typeof r?.actual === 'string' ? r.actual : '';
  const stderr = typeof r?.stderr === 'string' ? r.stderr : '';
  const exitCode = typeof r?.exitCode === 'number' ? r.exitCode : 0;
  const wallMs = typeof r?.wallMs === 'number' ? r.wallMs : 0;
  const cpuMs = typeof r?.cpuMs === 'number' ? r.cpuMs : 0;
  const rawVerdict = (r?.verdict ?? fallbackVerdict ?? '').toUpperCase();

  let verdict: ExecuteVerdict;
  let reason = '';

  if (rawVerdict === 'CE') {
    verdict = 'Compilation Error';
    reason = 'Compilation failed';
  } else if (rawVerdict === 'TLE') {
    verdict = 'Time Limit Exceeded';
    reason = 'Time limit exceeded';
  } else if (rawVerdict === 'RE' || exitCode !== 0) {
    verdict = 'Runtime Error';
    reason = `Exited with code ${exitCode}`;
  } else if (typeof expected === 'string' && expected.trim().length > 0) {
    const cmp = compareOutputs(stdout, expected, checkerType ?? 'exact');
    verdict = cmp.pass ? 'Accepted' : 'Wrong Answer';
    reason = cmp.reason;
  } else {
    verdict = 'Ran';
    reason = 'Executed on custom input';
  }

  return {
    verdict,
    reason,
    stdout,
    stderr,
    exitCode,
    wallMs,
    cpuMs,
  };
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function getUserSub(request: Request): string | null {
  const raw = request.headers.get('X-User-Id')?.trim();
  if (!raw || raw.length > 160) return null;
  if (!/^[a-zA-Z0-9_:.-]+$/.test(raw)) return null;
  return raw;
}

function safeJsonParse<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (!pathname.startsWith('/api/')) {
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return json({
        ok: true,
        service: 'fifo',
        message: 'API and D1 database are live. Deploy static assets to serve the SPA.',
      });
    }

    try {
      if (pathname === '/api/health' && request.method === 'GET') {
        const check = await env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
        const countRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM problems').first<{ cnt: number }>();
        return json({
          ok: check?.ok === 1,
          service: 'fifo',
          problemsCount: countRow?.cnt ?? 0,
          googleAuthConfigured: Boolean(env.VITE_GOOGLE_CLIENT_ID),
          sandboxConfigured: Boolean(env.FIFO_SANDBOX_URL),
          timestamp: Date.now(),
        });
      }

      if (pathname === '/api/sandbox/health' && request.method === 'GET') {
        if (!env.FIFO_SANDBOX_URL) {
          return json({ ok: false, error: 'FIFO_SANDBOX_URL not configured' }, 503);
        }
        const headers: Record<string, string> = {};
        if (env.FIFO_SANDBOX_BEARER_TOKEN) {
          headers['Authorization'] = `Bearer ${env.FIFO_SANDBOX_BEARER_TOKEN}`;
        }
        if (env.FIFO_INTERNAL_TOKEN) {
          headers['X-FIFO-Internal-Token'] = env.FIFO_INTERNAL_TOKEN;
        }
        const res = await fetch(`${env.FIFO_SANDBOX_URL.replace(/\/+$/, '')}/health`, { headers });
        const text = await res.text();
        return new Response(text, {
          status: res.status,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }

      if (pathname === '/api/execute' && request.method === 'POST') {
        if (!env.FIFO_SANDBOX_URL) {
          return json({ error: 'Judge sandbox is not configured.' }, 503);
        }
        const body = (await request.json()) as {
          language?: string;
          source?: string;
          stdin?: string;
          expected?: string | null;
          checkerType?: string;
          cases?: unknown;
        };
        const langKey = (body.language ?? '').trim();
        const sandboxLang = SANDBOX_LANG_MAP[langKey];
        if (!sandboxLang) {
          return json(
            {
              error:
                langKey === 'Rust'
                  ? 'Rust is not installed on the judge sandbox yet. Please switch to C++20, Python 3, or Java 21.'
                  : `Unsupported language: ${langKey}`,
            },
            400,
          );
        }
        const source = typeof body.source === 'string' ? body.source : '';
        if (!source.trim()) {
          return json({ error: 'Source code cannot be empty.' }, 400);
        }
        if (source.length > MAX_SOURCE_LENGTH) {
          return json({ error: 'Source code exceeds maximum size.' }, 413);
        }

        const isBatch = body.cases !== undefined;
        interface NormalizedCase {
          name: string;
          stdin: string;
          expected: string | null;
          checkerType: string;
        }
        const normalizedCases: NormalizedCase[] = [];

        if (isBatch) {
          if (!Array.isArray(body.cases)) {
            return json({ error: 'Batch cases must be an array.' }, 400);
          }
          if (body.cases.length === 0) {
            return json({ error: 'At least one test case is required.' }, 400);
          }
          if (body.cases.length > MAX_BATCH_CASES) {
            return json({ error: `Batch exceeds maximum test case count (${MAX_BATCH_CASES}).` }, 413);
          }
          let totalInputLength = 0;
          for (let i = 0; i < body.cases.length; i++) {
            const rawCase = body.cases[i] as {
              stdin?: unknown;
              expected?: unknown;
              checkerType?: unknown;
              name?: unknown;
            } | null;
            if (!rawCase || typeof rawCase !== 'object') {
              return json({ error: `Invalid test case at index ${i}.` }, 400);
            }
            if (rawCase.stdin !== undefined && typeof rawCase.stdin !== 'string') {
              return json({ error: `Invalid stdin at test case ${i}.` }, 400);
            }
            const caseStdin = typeof rawCase.stdin === 'string' ? rawCase.stdin : '';
            if (caseStdin.length > MAX_INPUT_LENGTH) {
              return json({ error: `Input at test case ${i + 1} exceeds maximum size.` }, 413);
            }
            totalInputLength += caseStdin.length;
            if (totalInputLength > MAX_BATCH_INPUT_LENGTH) {
              return json({ error: 'Combined batch input exceeds maximum size.' }, 413);
            }
            const caseExpected = typeof rawCase.expected === 'string' ? rawCase.expected : null;
            const caseChecker =
              typeof rawCase.checkerType === 'string' && rawCase.checkerType.trim()
                ? rawCase.checkerType
                : (body.checkerType ?? 'exact');
            const caseName =
              typeof rawCase.name === 'string' && rawCase.name.trim()
                ? rawCase.name.trim().slice(0, 64)
                : `case-${i + 1}`;
            normalizedCases.push({
              name: caseName,
              stdin: caseStdin,
              expected: caseExpected,
              checkerType: caseChecker,
            });
          }
        } else {
          const stdin = typeof body.stdin === 'string' ? body.stdin : '';
          if (stdin.length > MAX_INPUT_LENGTH) {
            return json({ error: 'Input exceeds maximum size.' }, 413);
          }
          normalizedCases.push({
            name: 'run',
            stdin,
            expected: typeof body.expected === 'string' ? body.expected : null,
            checkerType: body.checkerType ?? 'exact',
          });
        }

        const base = env.FIFO_SANDBOX_URL.replace(/\/+$/, '');
        const authHeaders: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (env.FIFO_SANDBOX_BEARER_TOKEN) {
          authHeaders['Authorization'] = `Bearer ${env.FIFO_SANDBOX_BEARER_TOKEN}`;
        }
        if (env.FIFO_INTERNAL_TOKEN) {
          authHeaders['X-FIFO-Internal-Token'] = env.FIFO_INTERNAL_TOKEN;
        }

        const sessionId = `cf_${crypto.randomUUID().slice(0, 12)}`;
        const hostSlug = 'fifo-balanced-parens';
        const createdTestIds: string[] = [];

        try {
          const registrationOutcomes = await Promise.allSettled(
            normalizedCases.map(async (tc) => {
              const createRes = await fetch(`${base}/internal/tests`, {
                method: 'POST',
                headers: authHeaders,
                body: JSON.stringify({
                  sessionId,
                  slug: hostSlug,
                  name: tc.name,
                  input: tc.stdin.endsWith('\n') ? tc.stdin : `${tc.stdin}\n`,
                }),
              });
              if (!createRes.ok) {
                const errText = await createRes.text();
                return {
                  ok: false as const,
                  error: `Sandbox test setup failed (${createRes.status}): ${errText.slice(0, 200)}`,
                };
              }
              const created = (await createRes.json()) as { test?: { id?: string } };
              const id = created.test?.id ?? null;
              if (!id) {
                return {
                  ok: false as const,
                  error: 'Sandbox did not return a test ID.',
                };
              }
              createdTestIds.push(id);
              return { ok: true as const, id };
            }),
          );

          const testIds: string[] = [];
          for (const outcome of registrationOutcomes) {
            if (outcome.status === 'rejected') {
              const msg = outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
              return json({ error: `Sandbox test setup failed: ${msg.slice(0, 200)}` }, 502);
            }
            if (!outcome.value.ok) {
              return json({ error: outcome.value.error }, 502);
            }
            testIds.push(outcome.value.id);
          }

          const runRes = await fetch(`${base}/internal/bench/run`, {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
              sessionId,
              slug: hostSlug,
              language: sandboxLang,
              source,
              testIds,
            }),
          });
          if (!runRes.ok) {
            const errText = await runRes.text();
            return json({ error: `Sandbox execution failed (${runRes.status}): ${errText.slice(0, 240)}` }, 502);
          }
          const runData = (await runRes.json()) as {
            verdict?: string;
            compileWarning?: string | null;
            results?: RawSandboxResult[];
          };

          const byTestId = new Map<string, RawSandboxResult>();
          for (const item of runData.results ?? []) {
            if (item && typeof item.testId === 'string') {
              byTestId.set(item.testId, item);
            }
          }
          const topVerdict = (runData.verdict ?? '').toUpperCase();
          const firstResult = runData.results?.[0];

          const evaluated = normalizedCases.map((tc, idx) => {
            const raw =
              byTestId.get(testIds[idx]) ??
              runData.results?.[idx] ??
              (topVerdict === 'CE' ? firstResult : undefined);
            return evaluateSandboxResult(raw, runData.verdict, tc.expected, tc.checkerType);
          });

          if (isBatch) {
            return json({
              ok: true,
              results: evaluated,
            });
          }

          return json({
            ok: true,
            ...evaluated[0],
          });
        } finally {
          if (createdTestIds.length > 0) {
            const cleanupPromise = Promise.allSettled(
              createdTestIds.map((id) =>
                fetch(
                  `${base}/internal/tests/${encodeURIComponent(id)}?sessionId=${encodeURIComponent(sessionId)}&slug=${encodeURIComponent(hostSlug)}`,
                  { method: 'DELETE', headers: authHeaders },
                ).catch(() => {
                  // Best-effort cleanup
                }),
              ),
            );
            if (ctx && typeof ctx.waitUntil === 'function') {
              ctx.waitUntil(cleanupPromise);
            } else {
              void cleanupPromise;
            }
          }
        }
      }

      if (pathname === '/api/problems' && request.method === 'GET') {
        const q = (url.searchParams.get('q') ?? '').trim();
        const style = (url.searchParams.get('style') ?? '').trim();
        const outputType = (url.searchParams.get('outputType') ?? '').trim();
        const page = Math.max(1, Number.parseInt(url.searchParams.get('page') ?? '1', 10) || 1);
        const limit = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get('limit') ?? '50', 10) || 50));
        const offset = (page - 1) * limit;

        const clauses: string[] = [];
        const params: unknown[] = [];
        if (q) {
          clauses.push(`(id LIKE ?${params.length + 1} OR title LIKE ?${params.length + 1} OR tags_json LIKE ?${params.length + 1})`);
          params.push(`%${q}%`);
        }
        if (style && style !== 'All') {
          clauses.push(`asking_style = ?${params.length + 1}`);
          params.push(style);
        }
        if (outputType && outputType !== 'All') {
          if (outputType === 'float' || outputType === 'float_tol') {
            clauses.push(`output_type IN ('float', 'float_tol')`);
          } else if (outputType === 'multi' || outputType === 'multi_valid') {
            clauses.push(`output_type IN ('multi', 'multi_valid')`);
          } else {
            clauses.push(`output_type = ?${params.length + 1}`);
            params.push(outputType);
          }
        }
        const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

        const totalRow = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM problems ${where}`)
          .bind(...params)
          .first<{ cnt: number }>();

        const res = await env.DB.prepare(
          `SELECT id, title, tags_json, asking_style, output_type, time_limit_ms, memory_limit_mb, rating, source_batch, sort_order
           FROM problems
           ${where}
           ORDER BY sort_order ASC, id ASC
           LIMIT ?${params.length + 1} OFFSET ?${params.length + 2}`,
        )
          .bind(...params, limit, offset)
          .all<Omit<ProblemRow, 'statement' | 'input_format' | 'output_format' | 'constraints' | 'samples_json'>>();

        const items = (res.results ?? []).map((row) => ({
          id: row.id,
          title: row.title,
          tags: safeJsonParse<string[]>(row.tags_json, []),
          askingStyle: row.asking_style,
          outputType: row.output_type,
          timeLimitMs: row.time_limit_ms,
          memoryLimitMb: row.memory_limit_mb,
          rating: row.rating,
          sourceBatch: row.source_batch,
        }));

        return json({ items, total: totalRow?.cnt ?? 0, page, limit });
      }

      if (pathname.startsWith('/api/problems/') && request.method === 'GET') {
        const problemId = decodeURIComponent(pathname.slice('/api/problems/'.length)).trim();
        if (!problemId || problemId.length > 80) {
          return json({ error: 'Invalid problem ID' }, 400);
        }
        const row = await env.DB.prepare(
          `SELECT id, title, statement, input_format, output_format, constraints,
                  samples_json, tags_json, asking_style, output_type, time_limit_ms,
                  memory_limit_mb, rating, source_batch, sort_order
           FROM problems WHERE id = ?1`,
        )
          .bind(problemId)
          .first<ProblemRow>();
        if (!row) return json({ error: 'Problem not found' }, 404);
        const [prevRow, nextRow] = await Promise.all([
          env.DB.prepare(
            `SELECT id FROM problems
             WHERE sort_order < ?1 OR (sort_order = ?1 AND id < ?2)
             ORDER BY sort_order DESC, id DESC LIMIT 1`,
          )
            .bind(row.sort_order, row.id)
            .first<{ id: string }>(),
          env.DB.prepare(
            `SELECT id FROM problems
             WHERE sort_order > ?1 OR (sort_order = ?1 AND id > ?2)
             ORDER BY sort_order ASC, id ASC LIMIT 1`,
          )
            .bind(row.sort_order, row.id)
            .first<{ id: string }>(),
        ]);
        return json({
          id: row.id,
          title: row.title,
          statement: row.statement,
          inputFormat: row.input_format,
          outputFormat: row.output_format,
          constraints: row.constraints,
          samples: safeJsonParse<Array<{ input: string; output: string; note?: string }>>(row.samples_json, []),
          tags: safeJsonParse<string[]>(row.tags_json, []),
          askingStyle: row.asking_style,
          outputType: row.output_type,
          timeLimitMs: row.time_limit_ms,
          memoryLimitMb: row.memory_limit_mb,
          rating: row.rating,
          sourceBatch: row.source_batch,
          prevId: prevRow?.id ?? null,
          nextId: nextRow?.id ?? null,
        });
      }

      if (pathname === '/api/users/sync' && request.method === 'POST') {
        const body = (await request.json()) as Partial<UserPayload>;
        const sub = body.sub?.trim();
        const email = body.email?.trim();
        const name = (body.name?.trim() || email?.split('@')[0] || 'user').slice(0, 120);
        if (!sub || !email || sub.length > 160 || email.length > 254) {
          return json({ error: 'Invalid user payload' }, 400);
        }
        const now = Date.now();
        await env.DB.prepare(
          `INSERT INTO users (sub, name, email, picture, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6)
           ON CONFLICT(sub) DO UPDATE SET
             name = excluded.name,
             email = excluded.email,
             picture = excluded.picture,
             updated_at = excluded.updated_at`,
        )
          .bind(sub, name, email, body.picture?.slice(0, 1024) ?? null, now, now)
          .run();
        return json({ ok: true, sub });
      }

      if (pathname === '/api/state' && request.method === 'GET') {
        const userSub = getUserSub(request);
        if (!userSub) return json({ error: 'Missing or invalid X-User-Id header' }, 400);

        const stateRow = await env.DB.prepare(
          `SELECT drafts_json, languages_json, custom_templates_json,
                  registered_contests_json, active_contest_json, preferences_json, updated_at
           FROM user_state WHERE user_sub = ?1`,
        )
          .bind(userSub)
          .first<{
            drafts_json: string;
            languages_json: string;
            custom_templates_json: string;
            registered_contests_json: string;
            active_contest_json: string | null;
            preferences_json: string;
            updated_at: number;
          }>();

        const subsRes = await env.DB.prepare(
          `SELECT id, problem_id, user_handle, language, verdict, time_ms, memory_mb,
                  code, created_at, test_count, failed_test, compiler, mine
           FROM submissions
           WHERE user_sub = ?1
           ORDER BY created_at DESC
           LIMIT 200`,
        )
          .bind(userSub)
          .all<{
            id: string;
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
          }>();

        const submissions = (subsRes.results ?? []).map((row) => ({
          id: row.id,
          problemId: row.problem_id,
          user: row.user_handle,
          language: row.language,
          verdict: row.verdict,
          timeMs: row.time_ms,
          memoryMb: row.memory_mb,
          code: row.code,
          createdAt: row.created_at,
          testCount: row.test_count,
          ...(row.failed_test != null ? { failedTest: row.failed_test } : {}),
          compiler: row.compiler,
          mine: row.mine === 1,
        }));

        const state = stateRow
          ? {
              drafts: safeJsonParse<Record<string, string>>(stateRow.drafts_json, {}),
              languages: safeJsonParse<Record<string, string>>(stateRow.languages_json, {}),
              customTemplates: safeJsonParse<Record<string, string>>(stateRow.custom_templates_json, {}),
              registeredContests: safeJsonParse<string[]>(stateRow.registered_contests_json, []),
              activeContest: safeJsonParse(stateRow.active_contest_json, null),
              preferences: safeJsonParse<Record<string, unknown>>(stateRow.preferences_json, {}),
              updatedAt: stateRow.updated_at,
            }
          : null;

        return json({ state, submissions });
      }

      if (pathname === '/api/state' && request.method === 'PUT') {
        const userSub = getUserSub(request);
        if (!userSub) return json({ error: 'Missing or invalid X-User-Id header' }, 400);

        const body = (await request.json()) as StatePayload;
        const rawDrafts = JSON.stringify(body.drafts ?? {});
        const rawLanguages = JSON.stringify(body.languages ?? {});
        const rawTemplates = JSON.stringify(body.customTemplates ?? {});
        const rawContests = JSON.stringify(body.registeredContests ?? []);
        const rawActive = body.activeContest ? JSON.stringify(body.activeContest) : null;
        const rawPrefs = JSON.stringify(body.preferences ?? {});

        if (rawDrafts.length > 500_000 || rawTemplates.length > 200_000) {
          return json({ error: 'State payload too large' }, 413);
        }

        const now = Date.now();
        await env.DB.prepare(
          `INSERT INTO user_state (
             user_sub, drafts_json, languages_json, custom_templates_json,
             registered_contests_json, active_contest_json, preferences_json, updated_at
           )
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
           ON CONFLICT(user_sub) DO UPDATE SET
             drafts_json = excluded.drafts_json,
             languages_json = excluded.languages_json,
             custom_templates_json = excluded.custom_templates_json,
             registered_contests_json = excluded.registered_contests_json,
             active_contest_json = excluded.active_contest_json,
             preferences_json = excluded.preferences_json,
             updated_at = excluded.updated_at`,
        )
          .bind(userSub, rawDrafts, rawLanguages, rawTemplates, rawContests, rawActive, rawPrefs, now)
          .run();

        return json({ ok: true, updatedAt: now });
      }

      if (pathname === '/api/submissions' && request.method === 'GET') {
        const userSub = getUserSub(request);
        const mineOnly = url.searchParams.get('mine') === '1';
        const problemId = url.searchParams.get('problemId')?.trim();

        const clauses: string[] = [];
        const params: unknown[] = [];

        if (mineOnly && userSub) {
          clauses.push(`user_sub = ?${params.length + 1}`);
          params.push(userSub);
        }
        if (problemId) {
          clauses.push(`problem_id = ?${params.length + 1}`);
          params.push(problemId);
        }

        const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
        const res = await env.DB.prepare(
          `SELECT id, problem_id, user_handle, language, verdict, time_ms, memory_mb,
                  code, created_at, test_count, failed_test, compiler, mine, user_sub
           FROM submissions
           ${where}
           ORDER BY created_at DESC
           LIMIT 200`,
        )
          .bind(...params)
          .all<{
            id: string;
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
            user_sub: string;
          }>();

        const submissions = (res.results ?? []).map((row) => ({
          id: row.id,
          problemId: row.problem_id,
          user: row.user_handle,
          language: row.language,
          verdict: row.verdict,
          timeMs: row.time_ms,
          memoryMb: row.memory_mb,
          code: row.code,
          createdAt: row.created_at,
          testCount: row.test_count,
          ...(row.failed_test != null ? { failedTest: row.failed_test } : {}),
          compiler: row.compiler,
          mine: userSub ? row.user_sub === userSub : row.mine === 1,
        }));

        return json({ submissions });
      }

      if (pathname === '/api/submissions' && request.method === 'POST') {
        const userSub = getUserSub(request);
        if (!userSub) return json({ error: 'Missing or invalid X-User-Id header' }, 400);

        const body = (await request.json()) as Partial<SubmissionPayload>;
        if (
          !body.id ||
          !body.problemId ||
          !body.language ||
          !body.verdict ||
          typeof body.code !== 'string'
        ) {
          return json({ error: 'Invalid submission payload' }, 400);
        }
        if (!VALID_LANGUAGES.has(body.language) || !VALID_VERDICTS.has(body.verdict)) {
          return json({ error: 'Invalid language or verdict' }, 400);
        }
        if (body.code.length > 200_000) {
          return json({ error: 'Code exceeds maximum size' }, 413);
        }

        const now = typeof body.createdAt === 'number' ? body.createdAt : Date.now();
        await env.DB.prepare(
          `INSERT INTO submissions (
             id, user_sub, problem_id, user_handle, language, verdict,
             time_ms, memory_mb, code, created_at, test_count, failed_test, compiler, mine
           )
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 1)
           ON CONFLICT(id) DO NOTHING`,
        )
          .bind(
            String(body.id).slice(0, 64),
            userSub,
            String(body.problemId).slice(0, 32),
            String(body.user || 'user_0x').slice(0, 64),
            body.language,
            body.verdict,
            Number.isFinite(body.timeMs) ? Number(body.timeMs) : 0,
            Number.isFinite(body.memoryMb) ? Number(body.memoryMb) : 0,
            body.code,
            now,
            Number.isFinite(body.testCount) ? Number(body.testCount) : 0,
            body.failedTest != null ? Number(body.failedTest) : null,
            String(body.compiler || '').slice(0, 200),
          )
          .run();

        return json({ ok: true, id: body.id }, 201);
      }

      return json({ error: 'Not found' }, 404);
    } catch (error) {
      console.error(
        JSON.stringify({
          level: 'error',
          message: 'API handler failed',
          path: pathname,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return json({ error: 'Internal server error' }, 500);
    }
  },
};
