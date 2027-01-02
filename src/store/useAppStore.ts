import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { Language, Submission, Verdict } from '../data/types';
import { templates } from '../data/templates';
import {
  fetchRemoteState,
  pushRemoteState,
  pushRemoteSubmission,
  syncGoogleUser,
} from '../utils/api';

const LEGACY_SEED_SUBMISSION_IDS = new Set([
  '248193820',
  '248192011',
  '248191142',
  '248190554',
  '248189871',
  '248188612',
  '248187490',
]);

export function stripLegacySeedSubmissions(list: Submission[]): Submission[] {
  return list.filter((s) => !LEGACY_SEED_SUBMISSION_IDS.has(s.id));
}

export type VerdictMode = 'Practice Assist' | 'Contest Strict';

export interface Preferences {
  defaultLanguage: Language;
  vimEnabled: boolean;
  verdictMode: VerdictMode;
}

interface ContestSession {
  id: string;
  endAt: number;
  virtual: boolean;
  strict: boolean;
}

export interface GoogleUser {
  sub: string;
  name: string;
  email: string;
  picture?: string;
}

export const APP_STORE_STORAGE_KEY = 'codebase-client-store';
export const SUBMISSIONS_STORAGE_KEY = 'codebase-client-submissions';
export const MAX_PERSISTED_SUBMISSIONS = 50;
export const MAX_PERSISTED_SUBMISSIONS_BYTES = 256 * 1024;

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

function getSafeLocalStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function mergeSubmissions(existing: Submission[], incoming: Submission[]): Submission[] {
  const byId = new Map<string, Submission>();
  for (const s of stripLegacySeedSubmissions(existing)) {
    byId.set(s.id, s);
  }
  for (const s of stripLegacySeedSubmissions(incoming)) {
    byId.set(s.id, s);
  }
  return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export function boundPersistedSubmissions(list: Submission[]): Submission[] {
  const sorted = [...stripLegacySeedSubmissions(list)].sort((a, b) => b.createdAt - a.createdAt);
  const selected: Submission[] = [];
  let totalBytes = 2; // "[]"
  for (const item of sorted) {
    if (selected.length >= MAX_PERSISTED_SUBMISSIONS) break;
    const serialized = JSON.stringify(item);
    const itemBytes =
      (utf8Encoder ? utf8Encoder.encode(serialized).length : serialized.length) +
      (selected.length > 0 ? 1 : 0);
    if (totalBytes + itemBytes > MAX_PERSISTED_SUBMISSIONS_BYTES) continue;
    selected.push(item);
    totalBytes += itemBytes;
  }
  return selected;
}

export function loadPersistedSubmissions(): Submission[] {
  const storage = getSafeLocalStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(SUBMISSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return stripLegacySeedSubmissions(parsed as Submission[]).sort(
      (a, b) => b.createdAt - a.createdAt,
    );
  } catch {
    return [];
  }
}

function savePersistedSubmissions(list: Submission[]): void {
  const storage = getSafeLocalStorage();
  if (!storage) return;
  try {
    const bounded = boundPersistedSubmissions(list);
    const serialized = JSON.stringify(bounded);
    if (storage.getItem(SUBMISSIONS_STORAGE_KEY) === serialized) return;
    storage.setItem(SUBMISSIONS_STORAGE_KEY, serialized);
  } catch {
    // Ignore quota or storage access errors; full list remains in memory
  }
}

function migrateLegacyStorePayload(storage: Storage, name: string, raw: string): string {
  if (name !== APP_STORE_STORAGE_KEY || !raw.includes('"submissions"')) {
    return raw;
  }
  try {
    const parsed = JSON.parse(raw) as { state?: Record<string, unknown>; version?: number };
    if (!parsed || typeof parsed !== 'object' || !parsed.state || typeof parsed.state !== 'object') {
      return raw;
    }
    if (!Object.prototype.hasOwnProperty.call(parsed.state, 'submissions')) {
      return raw;
    }
    const legacyRaw = parsed.state.submissions;
    if (Array.isArray(legacyRaw)) {
      const existing = loadPersistedSubmissions();
      const merged = mergeSubmissions(existing, legacyRaw as Submission[]);
      if (merged.length > 0) {
        savePersistedSubmissions(merged);
      }
    }
    const nextState = { ...parsed.state };
    delete nextState.submissions;
    delete nextState.workspaceExecution;
    const cleaned = JSON.stringify({ ...parsed, state: nextState });
    try {
      storage.setItem(name, cleaned);
    } catch {
      // Ignore storage write errors during migration
    }
    return cleaned;
  } catch {
    return raw;
  }
}

function createDeduplicatedLocalStorage(): StateStorage {
  let lastWrittenKey: string | null = null;
  let lastWrittenValue: string | null = null;
  return {
    getItem: (name) => {
      const storage = getSafeLocalStorage();
      if (!storage) return null;
      const raw = storage.getItem(name);
      const value = raw !== null ? migrateLegacyStorePayload(storage, name, raw) : null;
      lastWrittenKey = name;
      lastWrittenValue = value;
      return value;
    },
    setItem: (name, value) => {
      const storage = getSafeLocalStorage();
      if (!storage) return;
      if (lastWrittenKey === name && lastWrittenValue === value) return;
      if (storage.getItem(name) === value) {
        lastWrittenKey = name;
        lastWrittenValue = value;
        return;
      }
      storage.setItem(name, value);
      lastWrittenKey = name;
      lastWrittenValue = value;
    },
    removeItem: (name) => {
      if (lastWrittenKey === name) {
        lastWrittenKey = null;
        lastWrittenValue = null;
      }
      const storage = getSafeLocalStorage();
      storage?.removeItem(name);
    },
  };
}

interface AppState {
  user: GoogleUser | null;
  submissions: Submission[];
  drafts: Record<string, string>;
  languages: Record<string, Language>;
  customTemplates: Partial<Record<Language, string>>;
  registeredContests: string[];
  activeContest: ContestSession | null;
  preferences: Preferences;
  hydrateFromCloud: () => Promise<void>;
  setUser: (user: GoogleUser | null) => void;
  signOut: () => void;
  updateDraft: (problemId: string, language: Language, code: string) => void;
  setLanguage: (problemId: string, language: Language) => void;
  addSubmission: (submission: Omit<Submission, 'id' | 'createdAt' | 'mine'>) => Submission;
  toggleRegistration: (contestId: string) => void;
  startContest: (id: string, durationMinutes: number, virtual: boolean, strict: boolean) => void;
  clearContest: () => void;
  updatePreferences: (preferences: Partial<Preferences>) => void;
  updateTemplate: (language: Language, template: string) => void;
  toggleVim: () => void;
  setVerdictMode: (mode: VerdictMode) => void;
}

export const draftKey = (problemId: string, language: Language) => `${problemId}:${language}`;

let syncTimer: number | undefined;

function scheduleStateSync(getState: () => AppState) {
  if (typeof window === 'undefined') return;
  if (syncTimer) window.clearTimeout(syncTimer);
  syncTimer = window.setTimeout(() => {
    const state = getState();
    void pushRemoteState(state.user, {
      drafts: state.drafts,
      languages: state.languages,
      customTemplates: state.customTemplates,
      registeredContests: state.registeredContests,
      activeContest: state.activeContest,
      preferences: state.preferences,
    });
  }, 600);
}

export const useAppStore = create<AppState>()(persist((set, get) => ({
  user: null,
  submissions: loadPersistedSubmissions(),
  drafts: {},
  languages: {},
  customTemplates: {},
  registeredContests: [],
  activeContest: null,
  preferences: { defaultLanguage: 'C++20', vimEnabled: false, verdictMode: 'Practice Assist' },
  hydrateFromCloud: async () => {
    const current = get();
    // Clean any legacy seeded submissions immediately even if offline
    const cleanedLocal = stripLegacySeedSubmissions(current.submissions);
    if (cleanedLocal.length !== current.submissions.length) {
      set({ submissions: cleanedLocal });
      savePersistedSubmissions(cleanedLocal);
    }
    const remote = await fetchRemoteState(current.user);
    if (!remote) return;
    let mergedSubmissions: Submission[] = [];
    set((state) => {
      mergedSubmissions = mergeSubmissions(state.submissions, remote.submissions);
      if (!remote.state) {
        return { submissions: mergedSubmissions };
      }
      return {
        submissions: mergedSubmissions,
        drafts: { ...state.drafts, ...remote.state.drafts },
        languages: { ...state.languages, ...remote.state.languages },
        customTemplates: { ...state.customTemplates, ...remote.state.customTemplates },
        registeredContests: Array.from(
          new Set([...state.registeredContests, ...remote.state.registeredContests]),
        ),
        activeContest: remote.state.activeContest ?? state.activeContest,
        preferences: { ...state.preferences, ...remote.state.preferences },
      };
    });
    savePersistedSubmissions(mergedSubmissions);
  },
  setUser: (user) => {
    set({ user });
    if (user) {
      void syncGoogleUser(user).then(() => get().hydrateFromCloud());
    }
  },
  signOut: () => set({ user: null }),
  updateDraft: (problemId, language, code) => {
    set((state) => ({
      drafts: { ...state.drafts, [draftKey(problemId, language)]: code },
    }));
    scheduleStateSync(get);
  },
  setLanguage: (problemId, language) => {
    set((state) => ({ languages: { ...state.languages, [problemId]: language } }));
    scheduleStateSync(get);
  },
  addSubmission: (payload) => {
    const submission: Submission = {
      ...payload,
      id: String(Date.now()).slice(-9),
      createdAt: Date.now(),
      mine: true,
    };
    let nextSubmissions: Submission[] = [];
    set((state) => {
      nextSubmissions = [submission, ...state.submissions];
      return { submissions: nextSubmissions };
    });
    savePersistedSubmissions(nextSubmissions);
    void pushRemoteSubmission(get().user, submission);
    return submission;
  },
  toggleRegistration: (contestId) => {
    set((state) => ({
      registeredContests: state.registeredContests.includes(contestId)
        ? state.registeredContests.filter((id) => id !== contestId)
        : [...state.registeredContests, contestId],
    }));
    scheduleStateSync(get);
  },
  startContest: (id, durationMinutes, virtual, strict) => {
    set({
      activeContest: { id, endAt: Date.now() + durationMinutes * 60_000, virtual, strict },
    });
    scheduleStateSync(get);
  },
  clearContest: () => {
    set({ activeContest: null });
    scheduleStateSync(get);
  },
  updatePreferences: (preferences) => {
    set((state) => ({ preferences: { ...state.preferences, ...preferences } }));
    scheduleStateSync(get);
  },
  updateTemplate: (language, template) => {
    set((state) => ({ customTemplates: { ...state.customTemplates, [language]: template } }));
    scheduleStateSync(get);
  },
  toggleVim: () => {
    set((state) => ({ preferences: { ...state.preferences, vimEnabled: !state.preferences.vimEnabled } }));
    scheduleStateSync(get);
  },
  setVerdictMode: (mode) => {
    set((state) => ({ preferences: { ...state.preferences, verdictMode: mode } }));
    scheduleStateSync(get);
  },
}), {
  name: APP_STORE_STORAGE_KEY,
  storage: createJSONStorage(() => createDeduplicatedLocalStorage()),
  partialize: (state) => ({
    user: state.user,
    drafts: state.drafts,
    languages: state.languages,
    customTemplates: state.customTemplates,
    registeredContests: state.registeredContests,
    activeContest: state.activeContest,
    preferences: state.preferences,
  }),
  merge: (persistedState, currentState) => {
    const safePersisted =
      persistedState && typeof persistedState === 'object'
        ? { ...(persistedState as Record<string, unknown>) }
        : {};
    delete safePersisted.submissions;
    delete safePersisted.workspaceExecution;
    const persistedSubmissions = loadPersistedSubmissions();
    const submissions = mergeSubmissions(currentState.submissions, persistedSubmissions);
    return {
      ...currentState,
      ...(safePersisted as Partial<AppState>),
      submissions,
    };
  },
}));

export const getDraft = (problemId: string, language: Language) => {
  const { drafts, customTemplates } = useAppStore.getState();
  return drafts[draftKey(problemId, language)] ?? customTemplates[language] ?? templates[language];
};

export const isAccepted = (verdict: Verdict) => verdict === 'Accepted';
