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
  languages: Record<string, Language>;
  customTemplates: Partial<Record<Language, string>>;
  registeredContests: string[];
  activeContest: { id: string; endAt: number; virtual: boolean; strict: boolean } | null;
  preferences: Partial<Preferences>;
  updatedAt?: number;
}

export interface SyncResult {
  ok: boolean;
  aborted?: boolean;
  status?: number;
  error?: string;
}

export interface RemoteDraftPayload {
  draftKey: string;
  problemId: string;
  language: Language;
  code: string;
  updatedAt: number;
}

function isAbortError(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === 'object' &&
      'name' in err &&
      (err as { name?: string }).name === 'AbortError',
  );
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const contentType = res.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      const data = (await res.json()) as { error?: string };
      if (typeof data.error === 'string' && data.error.trim()) {
        return data.error.trim();
      }
    }
  } catch {
    // Ignore JSON parse error on non-JSON error responses
  }
  return fallback;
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
    const contentType = res.headers.get('content-type') ?? '';
    if (contentType && !contentType.includes('application/json')) return null;
    return (await res.json()) as { state: RemoteUserState | null; submissions: Submission[] };
  } catch {
    return null;
  }
}

export async function pushRemoteState(
  user: GoogleUser | null,
  payload: Omit<RemoteUserState, 'updatedAt'>,
  options?: { signal?: AbortSignal },
): Promise<SyncResult> {
  try {
    const res = await fetch('/api/state', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Id': getActiveUserId(user),
      },
      body: JSON.stringify({
        languages: payload.languages,
        customTemplates: payload.customTemplates,
        registeredContests: payload.registeredContests,
        activeContest: payload.activeContest,
        preferences: payload.preferences,
      }),
      signal: options?.signal,
    });
    if (!res.ok) {
      const error = await readErrorMessage(res, `Failed to sync settings (${res.status})`);
      return { ok: false, status: res.status, error };
    }
    return { ok: true, status: res.status };
  } catch (err) {
    if (isAbortError(err)) {
      return { ok: false, aborted: true };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error syncing settings',
    };
  }
}

export async function fetchProblemDrafts(
  user: GoogleUser | null,
  problemId: string,
  options?: { signal?: AbortSignal },
): Promise<{ drafts: Record<string, string> } | null> {
  try {
    const sp = new URLSearchParams({ problemId });
    const res = await fetch(`/api/drafts?${sp.toString()}`, {
      headers: { 'X-User-Id': getActiveUserId(user) },
      signal: options?.signal,
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') ?? '';
    if (contentType && !contentType.includes('application/json')) return null;
    const data = (await res.json()) as { drafts?: Record<string, string> };
    return { drafts: data.drafts && typeof data.drafts === 'object' ? data.drafts : {} };
  } catch {
    return null;
  }
}

export async function pushRemoteDraft(
  user: GoogleUser | null,
  payload: RemoteDraftPayload,
  options?: { signal?: AbortSignal },
): Promise<SyncResult> {
  try {
    const res = await fetch(`/api/drafts/${encodeURIComponent(payload.draftKey)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Id': getActiveUserId(user),
      },
      body: JSON.stringify({
        problemId: payload.problemId,
        language: payload.language,
        code: payload.code,
        updatedAt: payload.updatedAt,
      }),
      signal: options?.signal,
    });
    if (!res.ok) {
      const error = await readErrorMessage(res, `Failed to sync draft (${res.status})`);
      return { ok: false, status: res.status, error };
    }
    return { ok: true, status: res.status };
  } catch (err) {
    if (isAbortError(err)) {
      return { ok: false, aborted: true };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error syncing draft',
    };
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


