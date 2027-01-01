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
