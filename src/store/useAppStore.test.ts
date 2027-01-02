import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { performance } from 'node:perf_hooks';
import type { Submission } from '../data/types';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  public getCalls: string[] = [];
  public setCalls: Array<{ key: string; value: string }> = [];
  public removeCalls: string[] = [];

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    this.getCalls.push(key);
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.removeCalls.push(key);
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    this.setCalls.push({ key, value });
    this.map.set(key, String(value));
  }

  resetSpies(): void {
    this.getCalls = [];
    this.setCalls = [];
    this.removeCalls = [];
  }
}

const mockStorage = new MemoryStorage();
Object.defineProperty(globalThis, 'localStorage', {
  value: mockStorage,
  configurable: true,
  writable: true,
});

const {
  APP_STORE_STORAGE_KEY,
  MAX_PERSISTED_SUBMISSIONS,
  MAX_PERSISTED_SUBMISSIONS_BYTES,
  SUBMISSIONS_STORAGE_KEY,
  boundPersistedSubmissions,
  draftKey,
  loadPersistedSubmissions,
  useAppStore,
} = await import('./useAppStore');
const { useWorkspaceExecutionStore } = await import('./useWorkspaceExecutionStore');

function makeSubmission(index: number, codeSizeBytes = 9800): Submission {
  const header = `// submission-${index}\n#include <bits/stdc++.h>\nint main() { return ${index}; }\n`;
  const padLen = Math.max(0, codeSizeBytes - header.length);
  return {
    id: String(900000000 + index),
    problemId: `FIFO-${String((index % 20) + 1).padStart(4, '0')}`,
    user: 'tester',
    language: 'C++20',
    verdict: index % 3 === 0 ? 'Accepted' : 'Wrong Answer',
    timeMs: 42 + (index % 50),
    memoryMb: 12.5,
    code: header + 'a'.repeat(padLen),
    createdAt: 1_700_000_000_000 + index * 1000,
    testCount: 5,
    ...(index % 3 !== 0 ? { failedTest: 2 } : {}),
    compiler: 'g++ -O2 -std=c++20',
    mine: true,
  };
}

function resetStores(): void {
  mockStorage.clear();
  mockStorage.resetSpies();
  useAppStore.setState({
    user: null,
    submissions: [],
    drafts: {},
    languages: {},
    customTemplates: {},
    registeredContests: [],
    activeContest: null,
    preferences: {
      defaultLanguage: 'C++20',
      vimEnabled: false,
      verdictMode: 'Practice Assist',
    },
  });
  useWorkspaceExecutionStore.getState().resetWorkspaceExecution();
  mockStorage.clear();
  mockStorage.resetSpies();
}

describe('Split execution and submissions store persistence', () => {
  beforeEach(() => {
    resetStores();
  });

  it('triggers zero JSON.stringify calls and zero localStorage reads/writes on workspaceExecution updates', () => {
    const bulkSubmissions = Array.from({ length: 200 }, (_, i) => makeSubmission(i));
    useAppStore.setState({ submissions: bulkSubmissions });
    mockStorage.resetSpies();

    const originalStringify = JSON.stringify;
    let stringifyCalls = 0;
    JSON.stringify = ((...args: Parameters<typeof JSON.stringify>) => {
      stringifyCalls += 1;
      return originalStringify(...args);
    }) as typeof JSON.stringify;

    try {
      const exec = useWorkspaceExecutionStore.getState();
      exec.startWorkspaceExecution('submitting', 5);
      assert.equal(useWorkspaceExecutionStore.getState().workspaceExecution.status, 'submitting');
      assert.equal(useWorkspaceExecutionStore.getState().workspaceExecution.totalCases, 5);

      for (let i = 0; i < 4; i++) {
        exec.setWorkspaceExecutionCase(i, { status: 'running' });
        exec.setWorkspaceExecutionCase(i, { status: 'passed', verdict: 'Accepted', timeMs: 15 + i });
      }
      assert.equal(useWorkspaceExecutionStore.getState().workspaceExecution.passedCount, 4);

      exec.finishWorkspaceExecution();
      assert.equal(useWorkspaceExecutionStore.getState().workspaceExecution.status, 'idle');

      exec.resetWorkspaceExecution();
      assert.equal(useWorkspaceExecutionStore.getState().workspaceExecution.outcomes.length, 0);

      assert.equal(stringifyCalls, 0, 'workspaceExecution updates must not call JSON.stringify');
      assert.equal(mockStorage.getCalls.length, 0, 'workspaceExecution updates must not read localStorage');
      assert.equal(mockStorage.setCalls.length, 0, 'workspaceExecution updates must not write localStorage');
    } finally {
      JSON.stringify = originalStringify;
    }
  });

  it('excludes submissions and workspaceExecution from codebase-client-store on updateDraft', () => {
    const bulkSubmissions = Array.from({ length: 200 }, (_, i) => makeSubmission(i));
    useAppStore.setState({ submissions: bulkSubmissions });
    mockStorage.resetSpies();

    useAppStore.getState().updateDraft('FIFO-0001', 'C++20', 'int main() { return 0; }');

    const storeWrites = mockStorage.setCalls.filter((c) => c.key === APP_STORE_STORAGE_KEY);
    const submissionWrites = mockStorage.setCalls.filter((c) => c.key === SUBMISSIONS_STORAGE_KEY);
    assert.equal(storeWrites.length, 1);
    assert.equal(submissionWrites.length, 0, 'updateDraft must not write to codebase-client-submissions');

    const parsed = JSON.parse(storeWrites[0].value) as { state: Record<string, unknown> };
    assert.equal(parsed.state.drafts && (parsed.state.drafts as Record<string, string>)[draftKey('FIFO-0001', 'C++20')], 'int main() { return 0; }');
    assert.equal('submissions' in parsed.state, false, 'submissions must not be persisted in codebase-client-store');
    assert.equal('workspaceExecution' in parsed.state, false, 'workspaceExecution must not be persisted in codebase-client-store');
    assert.ok(storeWrites[0].value.length < 4096, `Expected lightweight payload, got ${storeWrites[0].value.length} bytes`);
  });

  it('persists bounded local submissions on hydrateFromCloud and addSubmission while keeping full history in memory', async () => {
    const remoteSubmissions = Array.from({ length: 200 }, (_, i) => makeSubmission(i, 9800));
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/state') {
        return new Response(
          JSON.stringify({
            state: {
              drafts: { 'FIFO-0001:C++20': '// cloud draft' },
              languages: { 'FIFO-0001': 'C++20' },
              customTemplates: {},
              registeredContests: ['round-1'],
              activeContest: null,
              preferences: { defaultLanguage: 'C++20', vimEnabled: true, verdictMode: 'Practice Assist' },
            },
            submissions: remoteSubmissions,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    try {
      await useAppStore.getState().hydrateFromCloud();

      const inMemory = useAppStore.getState().submissions;
      assert.equal(inMemory.length, 200, 'Full hydrated submission list must remain in memory');
      assert.equal(inMemory[0].code, remoteSubmissions[199].code);
      assert.equal(inMemory[0].verdict, remoteSubmissions[199].verdict);
      assert.equal(inMemory[0].timeMs, remoteSubmissions[199].timeMs);
      assert.equal(inMemory[0].memoryMb, remoteSubmissions[199].memoryMb);

      const persistedRaw = mockStorage.getItem(SUBMISSIONS_STORAGE_KEY);
      assert.ok(persistedRaw, 'codebase-client-submissions should be written on hydrateFromCloud');
      const persistedBytes = new TextEncoder().encode(persistedRaw).length;
      const persistedList = JSON.parse(persistedRaw) as Submission[];
      assert.ok(persistedList.length > 0 && persistedList.length <= MAX_PERSISTED_SUBMISSIONS);
      assert.ok(
        persistedBytes <= MAX_PERSISTED_SUBMISSIONS_BYTES,
        `Persisted submissions exceeded byte cap: ${persistedBytes} > ${MAX_PERSISTED_SUBMISSIONS_BYTES}`,
      );

      const primaryRaw = mockStorage.getItem(APP_STORE_STORAGE_KEY);
      assert.ok(primaryRaw);
      const primaryParsed = JSON.parse(primaryRaw) as { state: Record<string, unknown> };
      assert.equal('submissions' in primaryParsed.state, false);

      // Adding a new local submission updates memory + bounded submissions storage
      mockStorage.resetSpies();
      const added = useAppStore.getState().addSubmission({
        problemId: 'FIFO-0001',
        user: 'Guest',
        language: 'Python 3',
        verdict: 'Accepted',
        timeMs: 25,
        memoryMb: 8.2,
        code: 'print(42)',
        testCount: 3,
        compiler: 'python3',
      });

      assert.equal(useAppStore.getState().submissions.length, 201);
      assert.equal(useAppStore.getState().submissions[0].id, added.id);
      assert.equal(useAppStore.getState().submissions[0].code, 'print(42)');

      const loaded = loadPersistedSubmissions();
      assert.equal(loaded[0].id, added.id);
      assert.equal(loaded[0].code, 'print(42)');
      assert.equal(
        mockStorage.setCalls.filter((c) => c.key === SUBMISSIONS_STORAGE_KEY).length,
        1,
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('migrates legacy codebase-client-store data without losing drafts, preferences, templates, contests, or local submissions', () => {
    const legacyRealSub = makeSubmission(1, 512);
    const legacySeedSub: Submission = {
      ...makeSubmission(2, 128),
      id: '248193820',
    };
    const legacyPayload = {
      state: {
        user: { sub: 'u1', name: 'Ada', email: 'ada@example.com' },
        submissions: [legacyRealSub, legacySeedSub],
        drafts: { 'FIFO-0001:C++20': '// saved draft' },
        languages: { 'FIFO-0001': 'C++20' },
        customTemplates: { 'C++20': '// custom cpp template' },
        registeredContests: ['contest-42'],
        activeContest: { id: 'contest-42', endAt: 1_900_000_000_000, virtual: false, strict: true },
        preferences: { defaultLanguage: 'Rust', vimEnabled: true, verdictMode: 'Contest Strict' },
      },
      version: 0,
    };

    mockStorage.setItem(APP_STORE_STORAGE_KEY, JSON.stringify(legacyPayload));
    mockStorage.resetSpies();

    void useAppStore.persist.rehydrate();

    const state = useAppStore.getState();
    assert.deepEqual(state.user, legacyPayload.state.user);
    assert.equal(state.drafts['FIFO-0001:C++20'], '// saved draft');
    assert.equal(state.customTemplates['C++20'], '// custom cpp template');
    assert.deepEqual(state.registeredContests, ['contest-42']);
    assert.deepEqual(state.activeContest, legacyPayload.state.activeContest);
    assert.deepEqual(state.preferences, legacyPayload.state.preferences);
    assert.equal(state.submissions.length, 1);
    assert.equal(state.submissions[0].id, legacyRealSub.id);
    assert.equal(state.submissions[0].code, legacyRealSub.code);

    // Primary store should now be cleaned of legacy submissions
    const migratedPrimary = JSON.parse(mockStorage.getItem(APP_STORE_STORAGE_KEY)!) as {
      state: Record<string, unknown>;
    };
    assert.equal('submissions' in migratedPrimary.state, false);

    // Dedicated submissions key should hold the migrated submissions
    const migratedSubs = loadPersistedSubmissions();
    assert.equal(migratedSubs.length, 1);
    assert.equal(migratedSubs[0].id, legacyRealSub.id);
  });

  it('regression guard: partialize excludes workspaceExecution and submissions, and boundPersistedSubmissions caps count and bytes', () => {
    const subs = Array.from({ length: 200 }, (_, i) => makeSubmission(i, 1000));
    useAppStore.setState({ submissions: subs });

    const partialize = useAppStore.persist.getOptions().partialize;
    assert.ok(partialize, 'useAppStore persist must define partialize');
    const partialized = partialize(useAppStore.getState()) as Record<string, unknown>;
    assert.equal('submissions' in partialized, false, 'Regression: submissions re-added to partialize');
    assert.equal('workspaceExecution' in partialized, false, 'Regression: workspaceExecution re-added to partialize');
    assert.equal('workspaceExecution' in useAppStore.getState(), false, 'Regression: workspaceExecution re-added to useAppStore');

    const bounded = boundPersistedSubmissions(subs);
    assert.equal(bounded.length, MAX_PERSISTED_SUBMISSIONS);
  });

  it('benchmark: 200-submission (~1,995.5 kB) workload has 0 ms execution serialization and <1 ms draft flush serialization', () => {
    const bulkSubmissions = Array.from({ length: 200 }, (_, i) => makeSubmission(i, 9980));
    const bulkBytes = new TextEncoder().encode(JSON.stringify(bulkSubmissions)).length;
    assert.ok(bulkBytes >= 1_900_000, `Expected ~2 MB workload, got ${bulkBytes} bytes`);

    useAppStore.setState({
      submissions: bulkSubmissions,
      drafts: { 'FIFO-0001:C++20': 'int main() { return 0; }' },
    });

    const originalStringify = JSON.stringify;
    let stringifyTimeMs = 0;
    let stringifyCalls = 0;
    JSON.stringify = ((...args: Parameters<typeof JSON.stringify>) => {
      const start = performance.now();
      const result = originalStringify(...args);
      stringifyTimeMs += performance.now() - start;
      stringifyCalls += 1;
      return result;
    }) as typeof JSON.stringify;

    try {
      // 10 transient workspaceExecution updates
      const exec = useWorkspaceExecutionStore.getState();
      exec.startWorkspaceExecution('submitting', 4);
      for (let i = 0; i < 4; i++) {
        exec.setWorkspaceExecutionCase(i, { status: 'running' });
        exec.setWorkspaceExecutionCase(i, { status: 'passed', verdict: 'Accepted', timeMs: 10 });
      }
      exec.finishWorkspaceExecution();

      assert.equal(stringifyCalls, 0);
      assert.equal(stringifyTimeMs, 0);

      // 20 debounced draft flushes
      stringifyTimeMs = 0;
      stringifyCalls = 0;
      for (let i = 0; i < 20; i++) {
        useAppStore.getState().updateDraft('FIFO-0001', 'C++20', `int main() { return ${i}; }`);
      }
      const avgDraftFlushMs = stringifyTimeMs / 20;
      assert.ok(
        avgDraftFlushMs < 1.0,
        `Expected sub-millisecond draft flush serialization, got ${avgDraftFlushMs.toFixed(4)} ms`,
      );
    } finally {
      JSON.stringify = originalStringify;
    }
  });
});
