import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { initialSubmissions } from '../data/seed';
import type { Language, Submission, Verdict } from '../data/types';
import { templates } from '../data/templates';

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

export const useAppStore = create<AppState>()(persist((set) => ({
  user: null,
  submissions: initialSubmissions,
  drafts: {},
  languages: {},
  customTemplates: {},
  registeredContests: [],
  activeContest: null,
  preferences: { defaultLanguage: 'C++20', vimEnabled: false, verdictMode: 'Practice Assist' },
  setUser: (user) => set({ user }),
  signOut: () => set({ user: null }),
  updateDraft: (problemId, language, code) => set((state) => ({
    drafts: { ...state.drafts, [draftKey(problemId, language)]: code },
  })),
  setLanguage: (problemId, language) => set((state) => ({ languages: { ...state.languages, [problemId]: language } })),
  addSubmission: (payload) => {
    const submission: Submission = {
      ...payload,
      id: String(Date.now()).slice(-9),
      createdAt: Date.now(),
      mine: true,
    };
    set((state) => ({ submissions: [submission, ...state.submissions] }));
    return submission;
  },
  toggleRegistration: (contestId) => set((state) => ({
    registeredContests: state.registeredContests.includes(contestId)
      ? state.registeredContests.filter((id) => id !== contestId)
      : [...state.registeredContests, contestId],
  })),
  startContest: (id, durationMinutes, virtual, strict) => set({
    activeContest: { id, endAt: Date.now() + durationMinutes * 60_000, virtual, strict },
  }),
  clearContest: () => set({ activeContest: null }),
  updatePreferences: (preferences) => set((state) => ({ preferences: { ...state.preferences, ...preferences } })),
  updateTemplate: (language, template) => set((state) => ({ customTemplates: { ...state.customTemplates, [language]: template } })),
  toggleVim: () => set((state) => ({ preferences: { ...state.preferences, vimEnabled: !state.preferences.vimEnabled } })),
  setVerdictMode: (mode) => set((state) => ({ preferences: { ...state.preferences, verdictMode: mode } })),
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
