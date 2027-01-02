import type { Language, Submission } from '../data/types';
import type { GoogleUser, Preferences } from '../store/useAppStore';

const GUEST_ID_KEY = 'fifo-guest-id';

function getGuestId(): string {
  try {
    let id = localStorage.getItem(GUEST_ID_KEY);
    if (!id) {
      id = `guest_${crypto.randomUUID()}`;
      localStorage.setItem(GUEST_ID_KEY, id);
    }
    return id;
  } catch {
    return 'guest_default';
  }
}

export function getActiveUserId(user: GoogleUser | null): string {
  return user?.sub || getGuestId();
}

export interface RemoteUserState {
  drafts: Record<string, string>;
  languages: Record<string, Language>;
  customTemplates: Partial<Record<Language, string>>;
  registeredContests: string[];
  activeContest: { id: string; endAt: number; virtual: boolean; strict: boolean } | null;
  preferences: Partial<Preferences>;
  updatedAt?: number;
}

export async function syncGoogleUser(user: GoogleUser): Promise<void> {
  try {
    await fetch('/api/users/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(user),
    });
  } catch {
    // Offline or local dev without Worker — keep local state usable
  }
}

export async function fetchRemoteState(user: GoogleUser | null): Promise<{
  state: RemoteUserState | null;
  submissions: Submission[];
} | null> {
  try {
    const res = await fetch('/api/state', {
      headers: { 'X-User-Id': getActiveUserId(user) },
    });
    if (!res.ok) return null;
    return (await res.json()) as { state: RemoteUserState | null; submissions: Submission[] };
  } catch {
    return null;
  }
}

export async function pushRemoteState(
  user: GoogleUser | null,
  payload: Omit<RemoteUserState, 'updatedAt'>,
): Promise<void> {
  try {
    await fetch('/api/state', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Id': getActiveUserId(user),
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // Offline or local dev without Worker
  }
}

export async function pushRemoteSubmission(
  user: GoogleUser | null,
  submission: Submission,
): Promise<void> {
  try {
    await fetch('/api/submissions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Id': getActiveUserId(user),
      },
      body: JSON.stringify(submission),
    });
  } catch {
    // Offline or local dev without Worker
  }
}

export interface RemoteProblemSummary {
  id: string;
  title: string;
  tags: string[];
  askingStyle: string;
  outputType: string;
  timeLimitMs: number;
  memoryLimitMb: number;
  rating: number;
  sourceBatch: string;
}

export interface RemoteProblemDetail extends RemoteProblemSummary {
  statement: string;
  inputFormat: string;
  outputFormat: string;
  constraints: string;
  samples: Array<{ input: string; output: string; note?: string }>;
  prevId?: string | null;
  nextId?: string | null;
}

export interface ProblemsListResponse {
  items: RemoteProblemSummary[];
  total: number;
  page: number;
  limit: number;
}

export interface FetchProblemsParams {
  q?: string;
  style?: string;
  outputType?: string;
  page?: number;
  limit?: number;
}

export const PROBLEM_CACHE_TTL_MS = 5 * 60 * 1000;
export const MAX_PROBLEMS_LIST_CACHE_ENTRIES = 50;
export const MAX_PROBLEM_DETAIL_CACHE_ENTRIES = 100;

export class LruTtlCache<V> {
  private readonly entries = new Map<string, { value: V; expiresAt: number }>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(maxEntries: number, ttlMs: number) {
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
  }

  get(key: string, now = Date.now()): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= now) {
      this.entries.delete(key);
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: V, now = Date.now()): void {
    if (this.entries.has(key)) {
      this.entries.delete(key);
    }
    this.entries.set(key, { value, expiresAt: now + this.ttlMs });
    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      this.entries.delete(oldestKey);
    }
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

interface InFlightEntry<T> {
  promise: Promise<T>;
  controller: AbortController;
  activeCallers: number;
}

const problemsListCache = new LruTtlCache<ProblemsListResponse>(
  MAX_PROBLEMS_LIST_CACHE_ENTRIES,
  PROBLEM_CACHE_TTL_MS,
);
const problemDetailCache = new LruTtlCache<RemoteProblemDetail>(
  MAX_PROBLEM_DETAIL_CACHE_ENTRIES,
  PROBLEM_CACHE_TTL_MS,
);
const inFlightProblems = new Map<string, InFlightEntry<ProblemsListResponse | null>>();
const inFlightProblemDetails = new Map<string, InFlightEntry<RemoteProblemDetail | null>>();

function createAbortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function buildProblemsSearchParams(params: FetchProblemsParams): URLSearchParams {
  const sp = new URLSearchParams();
  const q = (params.q ?? '').trim();
  const rawStyle = (params.style ?? '').trim();
  const style = rawStyle && rawStyle !== 'All' ? rawStyle : '';
  const rawOutputType = (params.outputType ?? '').trim();
  let outputType = '';
  if (rawOutputType && rawOutputType !== 'All') {
    if (rawOutputType === 'float' || rawOutputType === 'float_tol') {
      outputType = 'float';
    } else if (rawOutputType === 'multi' || rawOutputType === 'multi_valid') {
      outputType = 'multi';
    } else {
      outputType = rawOutputType;
    }
  }
  const page = Math.max(1, Math.trunc(params.page ?? 1) || 1);
  const limit = Math.min(100, Math.max(1, Math.trunc(params.limit ?? 50) || 50));

  if (q) sp.set('q', q);
  if (style) sp.set('style', style);
  if (outputType) sp.set('outputType', outputType);
  sp.set('page', String(page));
  sp.set('limit', String(limit));
  return sp;
}

function normalizeProblemId(id: string): string {
  return id.trim();
}

function awaitInFlight<T>(
  map: Map<string, InFlightEntry<T>>,
  key: string,
  entry: InFlightEntry<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }

  entry.activeCallers += 1;

  if (!signal) {
    return entry.promise.finally(() => {
      entry.activeCallers = Math.max(0, entry.activeCallers - 1);
    });
  }

  return new Promise<T>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      signal.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      entry.activeCallers = Math.max(0, entry.activeCallers - 1);
      if (entry.activeCallers === 0) {
        if (map.get(key) === entry) {
          map.delete(key);
        }
        entry.controller.abort();
      }
      reject(createAbortError());
    };

    signal.addEventListener('abort', onAbort, { once: true });

    entry.promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        entry.activeCallers = Math.max(0, entry.activeCallers - 1);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        entry.activeCallers = Math.max(0, entry.activeCallers - 1);
        reject(err);
      },
    );
  });
}

export function getCachedProblems(params: FetchProblemsParams): ProblemsListResponse | null {
  const key = buildProblemsSearchParams(params).toString();
  return problemsListCache.get(key) ?? null;
}

export function getCachedProblemDetail(id: string): RemoteProblemDetail | null {
  const key = normalizeProblemId(id);
  if (!key) return null;
  return problemDetailCache.get(key) ?? null;
}

export function clearProblemCaches(): void {
  problemsListCache.clear();
  problemDetailCache.clear();
  inFlightProblems.clear();
  inFlightProblemDetails.clear();
}

export async function fetchProblems(
  params: FetchProblemsParams,
  options?: { signal?: AbortSignal },
): Promise<ProblemsListResponse | null> {
  if (options?.signal?.aborted) {
    return null;
  }

  const sp = buildProblemsSearchParams(params);
  const key = sp.toString();
  const cached = problemsListCache.get(key);
  if (cached) {
    return cached;
  }

  let entry = inFlightProblems.get(key);
  if (!entry) {
    const controller = new AbortController();
    const promise = (async (): Promise<ProblemsListResponse | null> => {
      try {
        const res = await fetch(`/api/problems?${key}`, { signal: controller.signal });
        if (res.status !== 200) return null;
        const contentType = res.headers.get('content-type') ?? '';
        if (contentType && !contentType.includes('application/json')) {
          return null;
        }
        const data = (await res.json()) as ProblemsListResponse;
        if (data && Array.isArray(data.items)) {
          problemsListCache.set(key, data);
        }
        return data;
      } catch {
        return null;
      } finally {
        if (inFlightProblems.get(key)?.controller === controller) {
          inFlightProblems.delete(key);
        }
      }
    })();
    promise.catch(() => {});
    entry = { promise, controller, activeCallers: 0 };
    inFlightProblems.set(key, entry);
  }

  try {
    return await awaitInFlight(inFlightProblems, key, entry, options?.signal);
  } catch {
    return null;
  }
}

export async function fetchProblemDetail(
  id: string,
  options?: { signal?: AbortSignal },
): Promise<RemoteProblemDetail | null> {
  if (options?.signal?.aborted) {
    throw createAbortError();
  }

  const key = normalizeProblemId(id);
  if (!key) return null;

  const cached = problemDetailCache.get(key);
  if (cached) {
    return cached;
  }

  let entry = inFlightProblemDetails.get(key);
  if (!entry) {
    const controller = new AbortController();
    const promise = (async (): Promise<RemoteProblemDetail | null> => {
      try {
        const res = await fetch(`/api/problems/${encodeURIComponent(key)}`, {
          signal: controller.signal,
        });
        if (res.status === 404) return null;
        if (!res.ok) {
          throw new Error(`Failed to load problem ${key} (${res.status})`);
        }
        const contentType = res.headers.get('content-type') ?? '';
        if (!contentType.includes('application/json')) {
          return null;
        }
        const detail = (await res.json()) as RemoteProblemDetail;
        if (res.status === 200 && detail) {
          problemDetailCache.set(key, detail);
        }
        return detail;
      } finally {
        if (inFlightProblemDetails.get(key)?.controller === controller) {
          inFlightProblemDetails.delete(key);
        }
      }
    })();
    promise.catch(() => {});
    entry = { promise, controller, activeCallers: 0 };
    inFlightProblemDetails.set(key, entry);
  }

  return awaitInFlight(inFlightProblemDetails, key, entry, options?.signal);
}

export function prefetchProblemDetail(id: string): void {
  const key = normalizeProblemId(id);
  if (!key) return;
  if (problemDetailCache.get(key) || inFlightProblemDetails.has(key)) return;
  void fetchProblemDetail(key).catch(() => {});
}

export async function fetchSubmissions(
  user: GoogleUser | null,
  params?: { mine?: boolean; problemId?: string },
): Promise<Submission[] | null> {
  try {
    const sp = new URLSearchParams();
    if (params?.mine) sp.set('mine', '1');
    if (params?.problemId) sp.set('problemId', params.problemId);
    const qs = sp.toString();
    const res = await fetch(`/api/submissions${qs ? `?${qs}` : ''}`, {
      headers: { 'X-User-Id': getActiveUserId(user) },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { submissions?: Submission[] };
    return Array.isArray(data.submissions) ? data.submissions : [];
  } catch {
    return null;
  }
}

export interface ExecuteResult {
  ok: boolean;
  verdict: 'Accepted' | 'Wrong Answer' | 'Time Limit Exceeded' | 'Compilation Error' | 'Runtime Error' | 'Ran';
  reason: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  wallMs: number;
  cpuMs: number;
  error?: string;
}

export async function executeCode(payload: {
  language: string;
  source: string;
  stdin: string;
  expected?: string | null;
  checkerType?: string;
}): Promise<ExecuteResult> {
  try {
    const res = await fetch('/api/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as Partial<ExecuteResult> & { error?: string };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        verdict: 'Runtime Error',
        reason: data.error || `Execution error (${res.status})`,
        stdout: '',
        stderr: data.error || `Execution error (${res.status})`,
        exitCode: 1,
        wallMs: 0,
        cpuMs: 0,
        error: data.error || `Execution error (${res.status})`,
      };
    }
    return data as ExecuteResult;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error reaching judge sandbox';
    return {
      ok: false,
      verdict: 'Runtime Error',
      reason: msg,
      stdout: '',
      stderr: msg,
      exitCode: 1,
      wallMs: 0,
      cpuMs: 0,
      error: msg,
    };
  }
}


