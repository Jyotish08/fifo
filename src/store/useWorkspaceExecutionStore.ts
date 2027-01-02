import { create } from 'zustand';
import type { Verdict } from '../data/types';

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

export const INITIAL_WORKSPACE_EXECUTION: WorkspaceExecutionState = {
  status: 'idle',
  currentCase: 0,
  totalCases: 0,
  passedCount: 0,
  outcomes: [],
};

interface WorkspaceExecutionStore {
  workspaceExecution: WorkspaceExecutionState;
  startWorkspaceExecution: (mode: 'running' | 'submitting', totalCases?: number) => void;
  setWorkspaceExecutionCase: (
    caseIndex: number,
    patch: Partial<Omit<WorkspaceCaseOutcome, 'index'>>,
  ) => void;
  finishWorkspaceExecution: () => void;
  resetWorkspaceExecution: () => void;
}

export const useWorkspaceExecutionStore = create<WorkspaceExecutionStore>()((set) => ({
  workspaceExecution: INITIAL_WORKSPACE_EXECUTION,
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
}));
