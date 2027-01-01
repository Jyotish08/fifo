import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { Language, Submission, Verdict } from '../data/types';
import { templates } from '../data/templates';
import {
  fetchCurrentUser,
  fetchRemoteState,
  logoutSession,
  pushRemoteState,
  pushRemoteSubmission,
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
  startWorkspaceExecution: (mode: 'running' | 'submitting', totalCases?: number) => void;
  setWorkspaceExecutionCase: (
    caseIndex: number,
    patch: Partial<Omit<WorkspaceCaseOutcome, 'index'>>,
  ) => void;
  finishWorkspaceExecution: () => void;
  resetWorkspaceExecution: () => void;
}

export const draftKey = (problemId: string, language: Language) => `${problemId}:${language}`;

let syncTimer: number | undefined;

function scheduleStateSync(getState: () => AppState) {
  if (typeof window === 'undefined') return;
  if (syncTimer) window.clearTimeout(syncTimer);
  syncTimer = window.setTimeout(() => {
    const state = getState();
    if (!state.user) return;
    void pushRemoteState({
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
  submissions: [],
  drafts: {},
  languages: {},
  customTemplates: {},
  registeredContests: [],
  activeContest: null,
  preferences: { defaultLanguage: 'C++20', vimEnabled: false, verdictMode: 'Practice Assist' },
  workspaceExecution: INITIAL_WORKSPACE_EXECUTION,
  hydrateFromCloud: async () => {
    // Clean any legacy seeded submissions immediately even if offline
    set((state) => ({
      submissions: stripLegacySeedSubmissions(state.submissions),
    }));
    const session = await fetchCurrentUser();
    if (session.status === 'unauthenticated') {
      if (get().user !== null) {
        set({ user: null });
      }
      return;
    }
    if (session.status === 'unavailable') {
      return;
    }
    set({ user: session.user });
    const remote = await fetchRemoteState();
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
  },
  setUser: (user) => {
    set({ user });
    if (user) {
      void get().hydrateFromCloud();
    }
  },
  signOut: () => {
    set({ user: null });
    void logoutSession();
  },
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
    set((state) => ({ submissions: [submission, ...state.submissions] }));
    if (get().user) {
      void pushRemoteSubmission(submission);
    }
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
