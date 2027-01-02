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

export async function fetchProblems(params: {
  q?: string;
  outputType?: string;
  page?: number;
  limit?: number;
}): Promise<{ items: RemoteProblemSummary[]; total: number; page: number; limit: number } | null> {
  try {
    const sp = new URLSearchParams();
    if (params.q) sp.set('q', params.q);
    if (params.outputType && params.outputType !== 'All') sp.set('outputType', params.outputType);
    sp.set('page', String(params.page ?? 1));
    sp.set('limit', String(params.limit ?? 50));
    const res = await fetch(`/api/problems?${sp.toString()}`);
    if (!res.ok) return null;
    return (await res.json()) as { items: RemoteProblemSummary[]; total: number; page: number; limit: number };
  } catch {
    return null;
  }
}

export async function fetchProblemDetail(
  id: string,
  options?: { signal?: AbortSignal },
): Promise<RemoteProblemDetail | null> {
  const res = await fetch(`/api/problems/${encodeURIComponent(id)}`, {
    signal: options?.signal,
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Failed to load problem ${id} (${res.status})`);
  }
  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    return null;
  }
  return (await res.json()) as RemoteProblemDetail;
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

export interface ExecuteBatchCase {
  stdin: string;
  expected?: string | null;
  checkerType?: string;
}

export interface ExecuteBatchResult {
  ok: boolean;
  results: ExecuteResult[];
  error?: string;
}

export async function executeCodeBatch(payload: {
  language: string;
  source: string;
  cases: ExecuteBatchCase[];
  checkerType?: string;
}): Promise<ExecuteBatchResult> {
  try {
    const res = await fetch('/api/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      results?: Array<Omit<ExecuteResult, 'ok'>>;
      error?: string;
    };
    if (!res.ok || !data.ok || !Array.isArray(data.results)) {
      return {
        ok: false,
        results: [],
        error: data.error || `Execution error (${res.status})`,
      };
    }
    return {
      ok: true,
      results: data.results.map((item) => ({
        ok: true,
        ...item,
      })),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error reaching judge sandbox';
    return {
      ok: false,
      results: [],
      error: msg,
    };
  }
}
