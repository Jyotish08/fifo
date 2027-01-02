import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { Language, Submission, Verdict } from '../data/types';
import { templates } from '../data/templates';
import {
  fetchProblemDrafts,
  fetchRemoteState,
  pushRemoteDraft,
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

export interface SyncErrorInfo {
  status?: number;
  message: string;
  updatedAt: number;
}

export type WorkspaceExecutionStatus = 'idle' | 'running' | 'submitting';
export type WorkspaceCaseStatus = 'pending' | 'running' | 'passed' | 'failed';

export interface WorkspaceCaseOutcome {
  index: number;
  status: WorkspaceCaseStatus;
  verdict?: Verdict | 'Ran';
  timeMs?: number;
}

export interface WorkspaceExecutionState {
  status: WorkspaceExecutionStatus;
  currentCase: number;
  totalCases: number;
  passedCount: number;
  outcomes: WorkspaceCaseOutcome[];
}

const INITIAL_WORKSPACE_EXECUTION: WorkspaceExecutionState = {
  status: 'idle',
  currentCase: 0,
  totalCases: 0,
  passedCount: 0,
  outcomes: [],
};

function createDeduplicatedLocalStorage(): StateStorage {
  let lastWrittenKey: string | null = null;
  let lastWrittenValue: string | null = null;
  return {
    getItem: (name) => {
      const value = localStorage.getItem(name);
      lastWrittenKey = name;
      lastWrittenValue = value;
      return value;
    },
    setItem: (name, value) => {
      if (lastWrittenKey === name && lastWrittenValue === value) return;
      if (localStorage.getItem(name) === value) {
        lastWrittenKey = name;
        lastWrittenValue = value;
        return;
      }
      localStorage.setItem(name, value);
      lastWrittenKey = name;
      lastWrittenValue = value;
    },
    removeItem: (name) => {
      if (lastWrittenKey === name) {
        lastWrittenKey = null;
        lastWrittenValue = null;
      }
      localStorage.removeItem(name);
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
  workspaceExecution: WorkspaceExecutionState;
  stateSyncError: SyncErrorInfo | null;
  draftSyncErrors: Record<string, SyncErrorInfo>;
  draftSyncing: Record<string, boolean>;
  hydrateFromCloud: () => Promise<void>;
  hydrateProblemDrafts: (problemId: string) => Promise<void>;
  retryDraftSync: (problemId: string, language: Language) => Promise<void>;
  retryStateSync: () => Promise<void>;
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
  startWorkspaceExecution: (mode: 'running' | 'submitting', totalCases?: number) => void;
  setWorkspaceExecutionCase: (
    caseIndex: number,
    patch: Partial<Omit<WorkspaceCaseOutcome, 'index'>>,
  ) => void;
  finishWorkspaceExecution: () => void;
  resetWorkspaceExecution: () => void;
}

export const draftKey = (problemId: string, language: Language) => `${problemId}:${language}`;

const SYNC_DEBOUNCE_MS = 600;

let stateSyncTimer: ReturnType<typeof setTimeout> | undefined;
let stateSyncController: AbortController | null = null;
let stateSyncSeq = 0;

const draftSyncTimers = new Map<string, ReturnType<typeof setTimeout>>();
const draftSyncControllers = new Map<string, AbortController>();
const draftSyncSeqs = new Map<string, number>();
const draftUpdatedAt = new Map<string, number>();
const localDraftRevisions = new Map<string, number>();
const dirtyDraftKeys = new Set<string>();

let problemDraftsController: AbortController | null = null;
let problemDraftsSeq = 0;

function clearAllSyncInternals() {
  if (stateSyncTimer !== undefined) {
    clearTimeout(stateSyncTimer);
    stateSyncTimer = undefined;
  }
  stateSyncController?.abort();
  stateSyncController = null;
  stateSyncSeq += 1;

  for (const timer of draftSyncTimers.values()) {
    clearTimeout(timer);
  }
  draftSyncTimers.clear();
  for (const controller of draftSyncControllers.values()) {
    controller.abort();
  }
  draftSyncControllers.clear();
  draftSyncSeqs.clear();
  draftUpdatedAt.clear();
  localDraftRevisions.clear();
  dirtyDraftKeys.clear();

  problemDraftsController?.abort();
  problemDraftsController = null;
  problemDraftsSeq += 1;
}

export function __resetSyncInternalsForTesting() {
  clearAllSyncInternals();
}

type StoreSet = (
  partial: Partial<AppState> | ((state: AppState) => Partial<AppState>),
) => void;

async function executeStateSync(getState: () => AppState, setState: StoreSet): Promise<void> {
  stateSyncController?.abort();
  const controller = new AbortController();
  stateSyncController = controller;
  const seq = ++stateSyncSeq;

  const state = getState();
  const result = await pushRemoteState(
    state.user,
    {
      languages: state.languages,
      customTemplates: state.customTemplates,
      registeredContests: state.registeredContests,
      activeContest: state.activeContest,
      preferences: state.preferences,
    },
    { signal: controller.signal },
  );

  if (seq !== stateSyncSeq || result.aborted) return;

  if (result.ok) {
    if (getState().stateSyncError !== null) {
      setState({ stateSyncError: null });
    }
    return;
  }

  setState({
    stateSyncError: {
      status: result.status,
      message: result.error ?? 'Failed to sync settings',
      updatedAt: Date.now(),
    },
  });
}

function scheduleStateSync(getState: () => AppState, setState: StoreSet) {
  if (typeof globalThis.fetch !== 'function') return;
  if (stateSyncTimer !== undefined) clearTimeout(stateSyncTimer);
  stateSyncTimer = setTimeout(() => {
    stateSyncTimer = undefined;
    void executeStateSync(getState, setState);
  }, SYNC_DEBOUNCE_MS);
}

async function executeDraftSync(
  getState: () => AppState,
  setState: StoreSet,
  problemId: string,
  language: Language,
): Promise<void> {
  const key = draftKey(problemId, language);
  const state = getState();
  const code = state.drafts[key];
  if (typeof code !== 'string') return;

  draftSyncControllers.get(key)?.abort();
  const controller = new AbortController();
  draftSyncControllers.set(key, controller);

  const seq = (draftSyncSeqs.get(key) ?? 0) + 1;
  draftSyncSeqs.set(key, seq);

  const editRevisionAtStart = localDraftRevisions.get(key) ?? 0;
  const prevTs = draftUpdatedAt.get(key) ?? 0;
  const updatedAt = Math.max(Date.now(), prevTs + 1);
  draftUpdatedAt.set(key, updatedAt);

  setState((s) => ({
    draftSyncing: { ...s.draftSyncing, [key]: true },
  }));

  const result = await pushRemoteDraft(
    state.user,
    {
      draftKey: key,
      problemId,
      language,
      code,
      updatedAt,
    },
    { signal: controller.signal },
  );

  if (draftSyncSeqs.get(key) !== seq || result.aborted) return;

  if (result.ok) {
    if ((localDraftRevisions.get(key) ?? 0) === editRevisionAtStart) {
      dirtyDraftKeys.delete(key);
    }
    setState((s) => {
      const nextSyncing = { ...s.draftSyncing };
      delete nextSyncing[key];
      if (!(key in s.draftSyncErrors)) {
        return { draftSyncing: nextSyncing };
      }
      const nextErrors = { ...s.draftSyncErrors };
      delete nextErrors[key];
      return { draftSyncing: nextSyncing, draftSyncErrors: nextErrors };
    });
    return;
  }

  setState((s) => {
    const nextSyncing = { ...s.draftSyncing };
    delete nextSyncing[key];
    return {
      draftSyncing: nextSyncing,
      draftSyncErrors: {
        ...s.draftSyncErrors,
        [key]: {
          status: result.status,
          message: result.error ?? 'Failed to sync draft',
          updatedAt: Date.now(),
        },
      },
    };
  });
}

function scheduleDraftSync(
  getState: () => AppState,
  setState: StoreSet,
  problemId: string,
  language: Language,
) {
  if (typeof globalThis.fetch !== 'function') return;
  const key = draftKey(problemId, language);
  const existingTimer = draftSyncTimers.get(key);
  if (existingTimer !== undefined) {
    clearTimeout(existingTimer);
  }
  const timer = setTimeout(() => {
    draftSyncTimers.delete(key);
    void executeDraftSync(getState, setState, problemId, language);
  }, SYNC_DEBOUNCE_MS);
  draftSyncTimers.set(key, timer);
}

export const useAppStore = create<AppState>()(persist((set, get) => ({
  user: null,
  submissions: [],
  drafts: {},
  languages: {},
  customTemplates: {},
  registeredContests: [],
  activeContest: null,
  preferences: { defaultLanguage: 'C++20', vimEnabled: false, verdictMode: 'Practice Assist' },
  workspaceExecution: INITIAL_WORKSPACE_EXECUTION,
  stateSyncError: null,
  draftSyncErrors: {},
  draftSyncing: {},
  hydrateFromCloud: async () => {
    const current = get();
    // Clean any legacy seeded submissions immediately even if offline
    set((state) => ({
      submissions: stripLegacySeedSubmissions(state.submissions),
    }));
    const remote = await fetchRemoteState(current.user);
    if (!remote) return;
    set((state) => {
      const byId = new Map<string, Submission>();
      [...stripLegacySeedSubmissions(state.submissions), ...remote.submissions].forEach((s) => {
        byId.set(s.id, s);
      });
      const mergedSubmissions = [...byId.values()].sort((a, b) => b.createdAt - a.createdAt);
      if (!remote.state) {
        return { submissions: mergedSubmissions };
      }
      return {
        submissions: mergedSubmissions,
        languages: { ...state.languages, ...remote.state.languages },
        customTemplates: { ...state.customTemplates, ...remote.state.customTemplates },
        registeredContests: Array.from(
          new Set([...state.registeredContests, ...remote.state.registeredContests]),
        ),
        activeContest: remote.state.activeContest ?? state.activeContest,
        preferences: { ...state.preferences, ...remote.state.preferences },
      };
    });
  },
  hydrateProblemDrafts: async (problemId) => {
    const trimmed = problemId.trim();
    if (!trimmed) return;

    problemDraftsController?.abort();
    const controller = new AbortController();
    problemDraftsController = controller;
    const seq = ++problemDraftsSeq;

    const prefix = `${trimmed}:`;
    const revisionsBeforeFetch = new Map<string, number>();
    for (const [key, rev] of localDraftRevisions.entries()) {
      if (key.startsWith(prefix)) {
        revisionsBeforeFetch.set(key, rev);
      }
    }

    const remote = await fetchProblemDrafts(get().user, trimmed, { signal: controller.signal });
    if (!remote || seq !== problemDraftsSeq || controller.signal.aborted) return;

    const entries = Object.entries(remote.drafts);
    if (entries.length === 0) return;

    set((state) => {
      let changed = false;
      const nextDrafts = { ...state.drafts };
      for (const [key, code] of entries) {
        if (!key.startsWith(prefix) || typeof code !== 'string') continue;
        // Never overwrite unsaved local edits made before or during the lazy fetch
        if (dirtyDraftKeys.has(key)) continue;
        if ((localDraftRevisions.get(key) ?? 0) !== (revisionsBeforeFetch.get(key) ?? 0)) continue;
        if (nextDrafts[key] !== code) {
          nextDrafts[key] = code;
          changed = true;
        }
      }
      return changed ? { drafts: nextDrafts } : {};
    });
  },
  retryDraftSync: async (problemId, language) => {
    const key = draftKey(problemId, language);
    const existingTimer = draftSyncTimers.get(key);
    if (existingTimer !== undefined) {
      clearTimeout(existingTimer);
      draftSyncTimers.delete(key);
    }
    await executeDraftSync(get, set, problemId, language);
  },
  retryStateSync: async () => {
    if (stateSyncTimer !== undefined) {
      clearTimeout(stateSyncTimer);
      stateSyncTimer = undefined;
    }
    await executeStateSync(get, set);
  },
  setUser: (user) => {
    if (get().user?.sub !== user?.sub) {
      clearAllSyncInternals();
      set({ user, stateSyncError: null, draftSyncErrors: {}, draftSyncing: {} });
    } else {
      set({ user });
    }
    if (user) {
      void syncGoogleUser(user).then(() => get().hydrateFromCloud());
    }
  },
  signOut: () => {
    clearAllSyncInternals();
    set({ user: null, stateSyncError: null, draftSyncErrors: {}, draftSyncing: {} });
  },
  updateDraft: (problemId, language, code) => {
    const key = draftKey(problemId, language);
    localDraftRevisions.set(key, (localDraftRevisions.get(key) ?? 0) + 1);
    dirtyDraftKeys.add(key);
    set((state) => {
      const nextErrors =
        key in state.draftSyncErrors
          ? Object.fromEntries(Object.entries(state.draftSyncErrors).filter(([k]) => k !== key))
          : state.draftSyncErrors;
      return {
        drafts: { ...state.drafts, [key]: code },
        ...(nextErrors !== state.draftSyncErrors ? { draftSyncErrors: nextErrors } : {}),
      };
    });
    scheduleDraftSync(get, set, problemId, language);
  },
  setLanguage: (problemId, language) => {
    set((state) => ({ languages: { ...state.languages, [problemId]: language } }));
    scheduleStateSync(get, set);
  },
  addSubmission: (payload) => {
    const submission: Submission = {
      ...payload,
      id: String(Date.now()).slice(-9),
      createdAt: Date.now(),
      mine: true,
    };
    set((state) => ({ submissions: [submission, ...state.submissions] }));
    void pushRemoteSubmission(get().user, submission);
    return submission;
  },
  toggleRegistration: (contestId) => {
    set((state) => ({
      registeredContests: state.registeredContests.includes(contestId)
        ? state.registeredContests.filter((id) => id !== contestId)
        : [...state.registeredContests, contestId],
    }));
    scheduleStateSync(get, set);
  },
  startContest: (id, durationMinutes, virtual, strict) => {
    set({
      activeContest: { id, endAt: Date.now() + durationMinutes * 60_000, virtual, strict },
    });
    scheduleStateSync(get, set);
  },
  clearContest: () => {
    set({ activeContest: null });
    scheduleStateSync(get, set);
  },
  updatePreferences: (preferences) => {
    set((state) => ({ preferences: { ...state.preferences, ...preferences } }));
    scheduleStateSync(get, set);
  },
  updateTemplate: (language, template) => {
    set((state) => ({ customTemplates: { ...state.customTemplates, [language]: template } }));
    scheduleStateSync(get, set);
  },
  toggleVim: () => {
    set((state) => ({ preferences: { ...state.preferences, vimEnabled: !state.preferences.vimEnabled } }));
    scheduleStateSync(get, set);
  },
  setVerdictMode: (mode) => {
    set((state) => ({ preferences: { ...state.preferences, verdictMode: mode } }));
    scheduleStateSync(get, set);
  },
  startWorkspaceExecution: (mode, totalCases = 0) => {
    const outcomes: WorkspaceCaseOutcome[] =
      mode === 'submitting'
        ? Array.from({ length: totalCases }, (_, idx) => ({
            index: idx + 1,
            status: 'pending',
          }))
        : [];
    set({
      workspaceExecution: {
        status: mode,
        currentCase: totalCases > 0 ? 1 : 0,
        totalCases,
        passedCount: 0,
        outcomes,
      },
    });
  },
  setWorkspaceExecutionCase: (caseIndex, patch) => {
    set((state) => {
      const prev = state.workspaceExecution;
      const outcomes = prev.outcomes.map((item, idx) =>
        idx === caseIndex ? { ...item, ...patch } : item,
      );
      const passedCount = outcomes.filter((item) => item.status === 'passed').length;
      return {
        workspaceExecution: {
          ...prev,
          currentCase: caseIndex + 1,
          passedCount,
          outcomes,
        },
      };
    });
  },
  finishWorkspaceExecution: () => {
    set((state) => ({
      workspaceExecution: {
        ...state.workspaceExecution,
        status: 'idle',
      },
    }));
  },
  resetWorkspaceExecution: () => {
    set({ workspaceExecution: INITIAL_WORKSPACE_EXECUTION });
  },
}), {
  name: 'codebase-client-store',
  storage: createJSONStorage(() => createDeduplicatedLocalStorage()),
  partialize: (state) => ({
    user: state.user,
    submissions: state.submissions,
    drafts: state.drafts,
    languages: state.languages,
    customTemplates: state.customTemplates,
    registeredContests: state.registeredContests,
    activeContest: state.activeContest,
    preferences: state.preferences,
  }),
}));

export const getDraft = (problemId: string, language: Language) => {
  const { drafts, customTemplates } = useAppStore.getState();
  return drafts[draftKey(problemId, language)] ?? customTemplates[language] ?? templates[language];
};

export const isAccepted = (verdict: Verdict) => verdict === 'Accepted';
