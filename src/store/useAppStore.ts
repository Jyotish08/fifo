import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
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
  submissions: [],
  drafts: {},
  languages: {},
  customTemplates: {},
  registeredContests: [],
  activeContest: null,
  preferences: { defaultLanguage: 'C++20', vimEnabled: false, verdictMode: 'Practice Assist' },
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
  name: 'codebase-client-store',
  storage: createJSONStorage(() => localStorage),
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
