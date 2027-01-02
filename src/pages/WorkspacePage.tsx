import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import 'katex/dist/katex.min.css';
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clipboard,
  Loader2,
  MessageSquare,
  Plus,
  RotateCcw,
  Sparkles,
  Terminal,
  ThumbsUp,
  X,
} from 'lucide-react';
import { detectMultiTest, getStarterTemplate } from '../data/templates';
import EditorPane from '../components/workspace/EditorPane';
import SplitHandle from '../components/workspace/SplitHandle';
import type { DiscussThread, Language, Problem, Verdict } from '../data/types';
import {
  draftKey,
  useAppStore,
  type WorkspaceCaseOutcome,
  type WorkspaceExecutionState,
} from '../store/useAppStore';
import { Button, CheckerBadge, CodeViewer, VerdictBadge, timeAgo } from '../components/primitives';
import type { OutletContextValue, WorkspaceProblem } from '../components/AppShell';
import { executeCode, fetchSubmissionDetail } from '../utils/api';
import { ConstraintsList, MathProse } from '../utils/mathText';

type WorkspaceTab = 'Statement' | 'Editorial' | 'Submissions' | 'Discuss / Hacks';
type RunResult = {
  verdict: Verdict | 'Ran';
  reason?: string;
  timeMs: number;
  cpuMs?: number;
  input: string;
  expected: string | null;
  actual: string;
  stderr?: string;
  exitCode?: number;
  caseLabel?: string;
  passedCount?: number;
  totalCases?: number;
  outcomes?: WorkspaceCaseOutcome[];
};
type CustomCase = { id: string; label: string; input: string };
type ExtendedProblem = WorkspaceProblem;

const compilerFor: Record<Language, string> = {
  'C++20': 'g++ -O2 -std=c++20',
  'Python 3': 'python3',
  Rust: 'rustc -O',
  'Java 21': 'javac --release 21',
};

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1200);
      }}
      className="inline-flex h-6 items-center gap-1 rounded-[5px] border border-[var(--border)] bg-[var(--surface-2)] px-2 text-[10.5px] text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--text)]"
    >
      {copied ? <Check size={11} className="text-[var(--positive)]" /> : <Clipboard size={11} />}
      {copied ? 'Copied' : label}
    </button>
  );
}

function SampleBlock({ title, value, onLoad }: { title: string; value: string; onLoad?: () => void }) {
  return (
    <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-0)]">
      <div className="flex h-8 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface-1)] px-3">
        <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">{title}</span>
        <div className="flex items-center gap-1.5">
          {onLoad && (
            <button
              type="button"
              onClick={onLoad}
              className="inline-flex h-6 items-center gap-1 rounded-[5px] border border-[var(--border)] bg-[var(--surface-2)] px-2 text-[10.5px] text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:text-[var(--text)]"
            >
              <Terminal size={10} />
              Load
            </button>
          )}
          <CopyButton text={value} />
        </div>
      </div>
      <pre className="overflow-x-auto px-3.5 py-2.5 font-mono text-[12.5px] leading-[1.6] text-[var(--text)]">
        {value}
      </pre>
    </div>
  );
}

export default function WorkspacePage() {
  const { problemId = 'FIFO-0001' } = useParams();
  const {
    focusMode,
    contestId: layoutContestId,
    problem: activeProblem,
    remoteProblem,
    problemLoading,
    problemError,
  } = useOutletContext<OutletContextValue>();

  const problem: ExtendedProblem = useMemo(
    () =>
      activeProblem ?? {
        id: problemId,
        title: problemLoading ? '' : problemId,
        rating: 0,
        acRate: 0,
        solves: 'FIFO',
        tags: [],
        ioMode: 'Standard',
        statement: problemLoading ? '' : problemError || 'Problem not found in catalog.',
        input: '',
        output: '',
        constraints: '',
        samples: [],
        hints: [],
        threads: [],
      },
    [activeProblem, problemId, problemLoading, problemError],
  );

  const isMultiTest = useMemo(
    () => detectMultiTest(problem.statement, problem.input),
    [problem.statement, problem.input],
  );

  const location = useLocation();
  const navigate = useNavigate();
  const user = useAppStore((state) => state.user);
  const submissions = useAppStore((state) => state.submissions);
  const activeContest = useAppStore((state) => state.activeContest);
  const preferences = useAppStore((state) => state.preferences);
  const updateDraft = useAppStore((state) => state.updateDraft);
  const setLanguage = useAppStore((state) => state.setLanguage);
  const addSubmission = useAppStore((state) => state.addSubmission);
  const workspaceExecution = useAppStore((state) => state.workspaceExecution);
  const startWorkspaceExecution = useAppStore((state) => state.startWorkspaceExecution);
  const setWorkspaceExecutionCase = useAppStore((state) => state.setWorkspaceExecutionCase);
  const finishWorkspaceExecution = useAppStore((state) => state.finishWorkspaceExecution);
  const resetWorkspaceExecution = useAppStore((state) => state.resetWorkspaceExecution);
  const executionIdRef = useRef(0);
  // Always honor the user's sticky global language preference across problems
  const language = preferences.defaultLanguage;
  const contestId = layoutContestId ?? undefined;
  const strictMode = contestId
    ? activeContest?.id === contestId
      ? activeContest.strict
      : true
    : preferences.verdictMode === 'Contest Strict';

  const [leftWidth, setLeftWidth] = useState(47);
  const [drawerHeight, setDrawerHeight] = useState(264);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 640px)').matches : false,
  );
  const [mobilePane, setMobilePane] = useState<'problem' | 'code'>('problem');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('Statement');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [runnerTab, setRunnerTab] = useState<'Testcases' | 'Test Result'>('Testcases');
  const [selectedCaseKey, setSelectedCaseKey] = useState<string>('sample-0');
  const [customCases, setCustomCases] = useState<CustomCase[]>([]);
  const [sampleOverrides, setSampleOverrides] = useState<Record<number, string>>({});
  const [runResult, setRunResult] = useState<RunResult | null>(null);
  const [toast, setToast] = useState('');
  const [revealedHints, setRevealedHints] = useState<number[]>([]);
  const [inlineSubmission, setInlineSubmission] = useState<string | null>(null);
  const [votes, setVotes] = useState<Record<string, number>>({});
  const [newThread, setNewThread] = useState(false);
  const [createdThreads, setCreatedThreads] = useState<DiscussThread[]>([]);
  const [threadTitle, setThreadTitle] = useState('');

  const validSamples = useMemo(
    () => problem.samples.filter((s) => s.input || s.output),
    [problem.samples],
  );
  const localSubmissions = submissions.filter((submission) => submission.problemId === problem.id && submission.mine);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const onChange = (event: MediaQueryListEvent) => setIsMobile(event.matches);
    setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    executionIdRef.current += 1;
    resetWorkspaceExecution();
    setSampleOverrides({});
    setCustomCases([]);
    setSelectedCaseKey(validSamples.length > 0 ? 'sample-0' : 'custom-empty');
    setRunResult(null);
  }, [problem.id, remoteProblem?.id, resetWorkspaceExecution]);

  useEffect(() => {
    return () => {
      executionIdRef.current += 1;
      useAppStore.getState().resetWorkspaceExecution();
    };
  }, []);

  useEffect(() => {
    const state = location.state as { code?: string; language?: Language } | null;
    if (!state?.code) return;
    const targetLanguage = state.language ?? language;
    setLanguage(problem.id, targetLanguage);
    useAppStore.getState().updatePreferences({ defaultLanguage: targetLanguage });
    updateDraft(problem.id, targetLanguage, state.code);
    navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, language, navigate, problem.id, setLanguage, updateDraft]);

  const activeIsCustom = selectedCaseKey.startsWith('custom-');
  const activeSampleIdx = !activeIsCustom ? Number(selectedCaseKey.replace('sample-', '')) || 0 : -1;
  const activeCustomCase = activeIsCustom ? customCases.find((c) => c.id === selectedCaseKey) : undefined;
  const activeInput = activeIsCustom
    ? activeCustomCase?.input ?? ''
    : sampleOverrides[activeSampleIdx] ?? validSamples[activeSampleIdx]?.input ?? '';

  const setActiveInput = (val: string) => {
    if (activeIsCustom && activeCustomCase) {
      setCustomCases((items) => items.map((c) => (c.id === activeCustomCase.id ? { ...c, input: val } : c)));
    } else if (activeSampleIdx >= 0) {
      setSampleOverrides((prev) => ({ ...prev, [activeSampleIdx]: val }));
    }
  };

  const flushDraftRef = useRef<(() => void) | null>(null);

  const getCurrentCode = () => {
    flushDraftRef.current?.();
    const state = useAppStore.getState();
    return (
      state.drafts[draftKey(problem.id, language)] ??
      state.customTemplates[language] ??
      getStarterTemplate(language, isMultiTest)
    );
  };

  const runCodeRef = useRef(runCode);
  const submitCodeRef = useRef(submitCode);
  runCodeRef.current = runCode;
  submitCodeRef.current = submitCode;

  useEffect(() => {
    const handleRun = () => void runCodeRef.current();
    const handleSubmit = () => void submitCodeRef.current();
    window.addEventListener('codebase:run', handleRun);
    window.addEventListener('codebase:submit', handleSubmit);
    return () => {
      window.removeEventListener('codebase:run', handleRun);
      window.removeEventListener('codebase:submit', handleSubmit);
    };
  }, []);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 3000);
  }, []);

  async function runCode() {
    if (useAppStore.getState().workspaceExecution.status !== 'idle') return;
    const runId = ++executionIdRef.current;
    const source = getCurrentCode();
    startWorkspaceExecution('running', 1);
    if (isMobile) setMobilePane('code');
    setDrawerOpen(true);
    setRunnerTab('Test Result');
    setRunResult(null);

    const sample = !activeIsCustom ? validSamples[activeSampleIdx] : undefined;
    const inputModified = !activeIsCustom && sampleOverrides[activeSampleIdx] !== undefined && sampleOverrides[activeSampleIdx] !== sample?.input;
    const expected = !activeIsCustom && !inputModified && sample?.output ? sample.output : null;
    const caseLabel = activeIsCustom
      ? activeCustomCase?.label ?? 'Custom'
      : `Sample ${activeSampleIdx + 1}${inputModified ? ' (edited)' : ''}`;

    try {
      const res = await executeCode({
        language,
        source,
        stdin: activeInput,
        expected,
        checkerType: problem.outputType ?? 'exact',
      });
      if (executionIdRef.current !== runId) return;

      setRunResult({
        verdict: res.verdict,
        reason: res.reason,
        timeMs: res.wallMs,
        cpuMs: res.cpuMs,
        input: activeInput,
        expected,
        actual: res.stdout,
        stderr: res.stderr,
        exitCode: res.exitCode,
        caseLabel,
      });
    } finally {
      if (executionIdRef.current === runId) {
        finishWorkspaceExecution();
      }
    }
  }

  async function submitCode() {
    if (useAppStore.getState().workspaceExecution.status !== 'idle') return;
    if (validSamples.length === 0) {
      notify('No test cases available to judge this problem yet.');
      return;
    }
    const runId = ++executionIdRef.current;
    const source = getCurrentCode();
    startWorkspaceExecution('submitting', validSamples.length);
    if (isMobile) setMobilePane('code');
    setDrawerOpen(true);
    setRunnerTab('Test Result');
    setRunResult(null);

    let finalVerdict: Verdict = 'Accepted';
    let failedTest: number | undefined;
    let maxWallMs = 0;
    let lastResult: RunResult | null = null;
    let passedCount = 0;
    const caseOutcomes: WorkspaceCaseOutcome[] = validSamples.map((_, idx) => ({
      index: idx + 1,
      status: 'pending',
    }));

    try {
      for (let i = 0; i < validSamples.length; i++) {
        if (executionIdRef.current !== runId) return;
        const sample = validSamples[i];
        caseOutcomes[i] = { index: i + 1, status: 'running' };
        setWorkspaceExecutionCase(i, { status: 'running' });

        const res = await executeCode({
          language,
          source,
          stdin: sample.input,
          expected: sample.output,
          checkerType: problem.outputType ?? 'exact',
        });
        if (executionIdRef.current !== runId) return;

        maxWallMs = Math.max(maxWallMs, res.wallMs);
        const passed = res.verdict === 'Accepted';
        caseOutcomes[i] = {
          index: i + 1,
          status: passed ? 'passed' : 'failed',
          verdict: res.verdict,
          timeMs: res.wallMs,
        };
        setWorkspaceExecutionCase(i, {
          status: passed ? 'passed' : 'failed',
          verdict: res.verdict,
          timeMs: res.wallMs,
        });

        lastResult = {
          verdict: res.verdict,
          reason: res.reason,
          timeMs: res.wallMs,
          cpuMs: res.cpuMs,
          input: sample.input,
          expected: sample.output,
          actual: res.stdout,
          stderr: res.stderr,
          exitCode: res.exitCode,
          caseLabel: `Sample ${i + 1} / ${validSamples.length}`,
        };
        if (passed) {
          passedCount += 1;
        } else {
          finalVerdict = res.verdict === 'Ran' ? 'Wrong Answer' : res.verdict;
          failedTest = i + 1;
          break;
        }
      }

      if (executionIdRef.current !== runId) return;

      const submission = addSubmission({
        problemId: problem.id,
        user: user?.name || 'Guest',
        language,
        verdict: finalVerdict,
        timeMs: maxWallMs,
        memoryMb: 0,
        code: source,
        testCount: validSamples.length,
        ...(failedTest ? { failedTest } : {}),
        compiler: compilerFor[language],
      });

      const summaryFields = {
        passedCount,
        totalCases: validSamples.length,
        outcomes: caseOutcomes,
      };
      if (lastResult && (!strictMode || finalVerdict === 'Accepted')) {
        setRunResult({ ...lastResult, ...summaryFields });
      } else if (lastResult) {
        setRunResult({
          ...lastResult,
          ...summaryFields,
          verdict: finalVerdict,
          caseLabel: `Sample ${failedTest ?? 1} / ${validSamples.length}`,
        });
      }

      if (finalVerdict === 'Accepted') {
        notify(`Accepted (${passedCount}/${validSamples.length} samples) · #${submission.id}`);
      } else {
        notify(`${finalVerdict}${failedTest ? ` on sample ${failedTest}` : ''} · #${submission.id}`);
      }
    } finally {
      if (executionIdRef.current === runId) {
        finishWorkspaceExecution();
      }
    }
  }

  const loadSample = useCallback((index: number) => {
    setSelectedCaseKey(`sample-${index}`);
    if (isMobile) setMobilePane('code');
    setDrawerOpen(true);
    setRunnerTab('Testcases');
  }, [isMobile]);

  const handleEditorReset = useCallback(() => {
    notify('Reset to template');
  }, [notify]);

  const addCustomCase = () => {
    const id = `custom-${Date.now()}`;
    const label = `Custom ${customCases.length + 1}`;
    setCustomCases((items) => [...items, { id, label, input: '' }]);
    setSelectedCaseKey(id);
    setDrawerOpen(true);
    setRunnerTab('Testcases');
  };

  const removeCustomCase = (id: string) => {
    const next = customCases.filter((c) => c.id !== id);
    setCustomCases(next);
    if (selectedCaseKey === id) {
      setSelectedCaseKey(next.length > 0 ? next[next.length - 1].id : validSamples.length > 0 ? 'sample-0' : 'custom-empty');
    }
  };

  const setHintVisible = (index: number) =>
    setRevealedHints((items) => (items.includes(index) ? items : [...items, index]));

  const showLeftPane = isMobile ? true : !focusMode;
  const hideLeftPane = isMobile && mobilePane !== 'problem';
  const hideCodePane = isMobile && mobilePane !== 'code';

  return (
    <div className="flex h-[calc(100vh-48px)] min-h-[560px] flex-col overflow-hidden bg-[var(--canvas)]">
      {isMobile && (
        <div className="flex h-10 shrink-0 items-center border-b border-[var(--border)] bg-[var(--surface-0)] px-3">
          <div
            role="tablist"
            aria-label="Workspace pane"
            className="grid w-full grid-cols-2 rounded-md border border-[var(--border)] bg-[var(--surface-1)] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === 'problem'}
              onClick={() => setMobilePane('problem')}
              className={`h-7 rounded-[5px] text-xs font-medium transition-colors ${
                mobilePane === 'problem'
                  ? 'bg-[var(--surface-3)] text-[var(--text)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-prose)]'
              }`}
            >
              Problem
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === 'code'}
              onClick={() => setMobilePane('code')}
              className={`h-7 rounded-[5px] text-xs font-medium transition-colors ${
                mobilePane === 'code'
                  ? 'bg-[var(--surface-3)] text-[var(--text)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-prose)]'
              }`}
            >
              Code
            </button>
          </div>
        </div>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {showLeftPane && (
          <LeftWorkspacePane
            problem={problem}
            loading={problemLoading && !activeProblem}
            width={leftWidth}
            isMobile={isMobile}
            hidden={hideLeftPane}
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            submissions={localSubmissions}
            inlineSubmission={inlineSubmission}
            setInlineSubmission={setInlineSubmission}
            revealedHints={revealedHints}
            setHintVisible={setHintVisible}
            loadSample={loadSample}
            votes={votes}
            setVotes={setVotes}
            setNewThread={setNewThread}
            extraThreads={createdThreads}
          />
        )}
        {!focusMode && !isMobile && (
          <SplitHandle
            axis="x"
            onResize={(x, _y, box) =>
              setLeftWidth(Math.max(30, Math.min(68, ((x - box.left) / box.width) * 100)))
            }
          />
        )}
        <section
          className={`min-w-0 flex-1 flex-col overflow-hidden bg-[var(--canvas)] ${
            hideCodePane ? 'hidden' : 'flex'
          }`}
        >
          <EditorPane
            problemId={problem.id}
            language={language}
            isMultiTest={isMultiTest}
            strict={strictMode}
            onReset={handleEditorReset}
            flushDraftRef={flushDraftRef}
          />
          {drawerOpen && (
            <SplitHandle
              axis="y"
              onResize={(_x, y, box) =>
                setDrawerHeight(Math.max(152, Math.min(box.height - 200, box.bottom - y)))
              }
            />
          )}
          {drawerOpen ? (
            <RunnerDrawer
              samples={validSamples}
              customCases={customCases}
              selectedCaseKey={selectedCaseKey}
              onSelectCase={(key) => {
                setSelectedCaseKey(key);
                setDrawerOpen(true);
                setRunnerTab('Testcases');
              }}
              onAddCustom={addCustomCase}
              onRemoveCustom={removeCustomCase}
              height={drawerHeight}
              close={() => setDrawerOpen(false)}
              tab={runnerTab}
              setTab={setRunnerTab}
              inputValue={activeInput}
              setInputValue={setActiveInput}
              isCustom={activeIsCustom}
              result={runResult}
              execution={workspaceExecution}
            />
          ) : (
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="flex h-9 shrink-0 items-center justify-between border-t border-[var(--border)] bg-[var(--surface-0)] px-4 text-xs text-[var(--text-secondary)] transition hover:bg-[var(--surface-1)] hover:text-[var(--text)]"
            >
              <span className="inline-flex items-center gap-2">
                <Terminal size={12} className="text-[var(--text-muted)]" />
                Testcases
                {runResult && <VerdictBadge verdict={runResult.verdict} compact />}
              </span>
              <ChevronUp size={14} className="text-[var(--text-muted)]" />
            </button>
          )}
        </section>
      </div>

      {toast && (
        <div className="popover-elevation fade-in fixed bottom-5 right-5 z-50 rounded-lg border border-[#323642] bg-[#191b22] px-4 py-2.5 text-xs font-medium text-[var(--text)]">
          {toast}
        </div>
      )}
      {newThread && (
        <div
          className="modal-backdrop fixed inset-0 z-[80] flex items-center justify-center p-4"
          onMouseDown={(event) => event.target === event.currentTarget && setNewThread(false)}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!threadTitle.trim()) return;
              setCreatedThreads((items) => [
                {
                  id: `${problem.id}-local-${Date.now()}`,
                  author: user?.name || 'Guest',
                  title: threadTitle.trim(),
                  replies: 0,
                  votes: 1,
                  kind: 'Discussion',
                },
                ...items,
              ]);
              setThreadTitle('');
              setNewThread(false);
              notify('Discussion thread added.');
            }}
            className="modal-elevation w-full max-w-[440px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-1)] p-5"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--text)]">New discussion</h2>
              <button
                type="button"
                onClick={() => setNewThread(false)}
                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--text)]"
                aria-label="Close"
              >
                <X size={15} />
              </button>
            </div>
            <label className="mb-4 block text-xs text-[var(--text-secondary)]">
              Thread title
              <input
                value={threadTitle}
                onChange={(event) => setThreadTitle(event.target.value)}
                autoFocus
                className="mt-2 h-9 w-full rounded-md border border-[var(--border)] bg-[var(--canvas)] px-3 text-sm text-[var(--text)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]"
                placeholder={`A question about ${problem.id}`}
              />
            </label>
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" onClick={() => setNewThread(false)}>Cancel</Button>
              <Button type="submit" size="sm" variant="primary">Post thread</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function LeftWorkspacePane({
  problem,
  loading,
  width,
  isMobile,
  hidden = false,
  activeTab,
  setActiveTab,
  submissions,
  inlineSubmission,
  setInlineSubmission,
  revealedHints,
  setHintVisible,
  loadSample,
  votes,
  setVotes,
  setNewThread,
  extraThreads,
}: {
  problem: ExtendedProblem;
  loading: boolean;
  width: number;
  isMobile: boolean;
  hidden?: boolean;
  activeTab: WorkspaceTab;
  setActiveTab: (tab: WorkspaceTab) => void;
  submissions: ReturnType<typeof useAppStore.getState>['submissions'];
  inlineSubmission: string | null;
  setInlineSubmission: (id: string | null) => void;
  revealedHints: number[];
  setHintVisible: (index: number) => void;
  loadSample: (index: number) => void;
  votes: Record<string, number>;
  setVotes: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  setNewThread: (show: boolean) => void;
  extraThreads: DiscussThread[];
}) {
  const tabs: WorkspaceTab[] = ['Statement', 'Editorial', 'Submissions', 'Discuss / Hacks'];
  return (
    <section
      className={`workspace-left @container shrink-0 flex-col overflow-hidden bg-[var(--surface-1)] ${
        hidden ? 'hidden' : 'flex'
      } ${isMobile ? 'w-full min-w-0 flex-1' : 'min-w-[280px] lg:min-w-[340px]'}`}
      style={isMobile ? undefined : { width: `${width}%` }}
    >
      <div className="flex h-11 shrink-0 items-stretch gap-0.5 overflow-x-auto border-b border-[var(--border)] bg-[var(--surface-0)] px-2 @[420px]:gap-1 @[420px]:px-3">
        {tabs.map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`relative whitespace-nowrap px-2 text-[12px] font-medium transition-colors @[420px]:px-3 ${
              activeTab === tab
                ? 'text-[var(--text)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-prose)]'
            }`}
          >
            {tab === 'Discuss / Hacks' ? (
              <>
                <span className="hidden @[420px]:inline">Discuss / Hacks</span>
                <span className="@[420px]:hidden">Discuss</span>
              </>
            ) : (
              tab
            )}
            {activeTab === tab && (
              <span className="absolute inset-x-1.5 bottom-0 h-[2px] rounded-full bg-[var(--accent)] @[420px]:inset-x-2.5" />
            )}
          </button>
        ))}
      </div>
      <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6 lg:px-7">
        {activeTab === 'Statement' &&
          (loading ? (
            <StatementSkeleton />
          ) : (
            <StatementContent problem={problem} loadSample={loadSample} />
          ))}
        {activeTab === 'Editorial' && (
          <EditorialContent problem={problem} revealed={revealedHints} reveal={setHintVisible} />
        )}
        {activeTab === 'Submissions' && (
          <WorkspaceSubmissions
            problem={problem}
            submissions={submissions}
            expanded={inlineSubmission}
            toggleExpanded={(id) => setInlineSubmission(inlineSubmission === id ? null : id)}
          />
        )}
        {activeTab === 'Discuss / Hacks' && (
          <DiscussionContent
            problem={problem}
            votes={votes}
            setVotes={setVotes}
            setNewThread={setNewThread}
            extraThreads={extraThreads}
          />
        )}
      </div>
    </section>
  );
}

function StatementSkeleton() {
  return (
    <div className="mx-auto max-w-[700px] space-y-5">
      <div className="space-y-2.5">
        <div className="skeleton h-3 w-20 rounded" />
        <div className="skeleton h-7 w-2/3 rounded" />
        <div className="skeleton h-4 w-56 rounded" />
      </div>
      <div className="h-px bg-[var(--border)]" />
      <div className="space-y-3">
        <div className="skeleton h-4 w-full rounded" />
        <div className="skeleton h-4 w-[94%] rounded" />
        <div className="skeleton h-4 w-[82%] rounded" />
      </div>
      <div className="space-y-3 pt-2">
        <div className="skeleton h-4 w-full rounded" />
        <div className="skeleton h-4 w-[88%] rounded" />
      </div>
    </div>
  );
}

const StatementContent = memo(function StatementContent({
  problem,
  loadSample,
}: {
  problem: ExtendedProblem;
  loadSample: (index: number) => void;
}) {
  const timeSec = ((problem.timeLimitMs ?? 2000) / 1000).toFixed(1);
  const memMb = problem.memoryLimitMb ?? 256;
  const validSamples = problem.samples.filter((s) => s.input || s.output);

  return (
    <article className="mx-auto max-w-[700px] pb-8">
      <header className="mb-6 border-b border-[var(--border)] pb-4">
        <div className="mb-2 flex items-center gap-2">
          <span className="font-mono text-[11px] font-medium tracking-[0.04em] text-[var(--text-muted)]">
            {problem.id}
          </span>
          {problem.outputType && <CheckerBadge type={problem.outputType} />}
        </div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--text)]">
          {problem.title}
        </h1>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11.5px] tabular-nums text-[var(--text-secondary)]">
          <span>
            Time <span className="text-[var(--text)]">{timeSec}s</span>
          </span>
          <span className="h-3 w-px bg-[var(--border)]" />
          <span>
            Memory <span className="text-[var(--text)]">{memMb} MB</span>
          </span>
        </div>
      </header>

      <div className="markdown">
        <MathProse text={problem.statement} />
        {problem.input && (
          <>
            <h3>Input</h3>
            <MathProse text={problem.input} />
          </>
        )}
        {problem.output && (
          <>
            <h3>Output</h3>
            <MathProse text={problem.output} />
          </>
        )}
        {problem.constraints && (
          <>
            <h3>Constraints</h3>
            <ConstraintsList text={problem.constraints} />
          </>
        )}
      </div>

      {validSamples.length > 0 && (
        <div className="mt-8 space-y-6">
          {validSamples.map((sample, index) => (
            <section key={`${problem.id}-sample-${index}`} className="space-y-2.5">
              <div className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
                Sample {index + 1}
                <span className="h-px flex-1 bg-[var(--border)]" />
              </div>
              <div className="grid gap-2.5">
                <SampleBlock title="Input" value={sample.input} onLoad={() => loadSample(index)} />
                <SampleBlock title="Output" value={sample.output} />
              </div>
              {sample.note && (
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-2.5 text-[12.5px] leading-6 text-[var(--text-secondary)]">
                  <span className="mr-1.5 font-medium text-[var(--text-prose)]">Note:</span>
                  <MathProse text={sample.note} />
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </article>
  );
});

function EditorialContent({
  problem,
  revealed,
  reveal,
}: {
  problem: Problem;
  revealed: number[];
  reveal: (index: number) => void;
}) {
  return (
    <div className="mx-auto max-w-[700px]">
      <div className="mb-5 flex items-center gap-2">
        <Sparkles size={15} className="text-[var(--accent)]" />
        <h1 className="text-base font-semibold text-[var(--text)]">Editorial & Hints</h1>
      </div>
      {problem.hints.length === 0 ? (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-0)] px-5 py-12 text-center">
          <p className="text-sm font-medium text-[var(--text-prose)]">No editorial published yet</p>
          <p className="mt-1.5 text-xs leading-5 text-[var(--text-muted)]">
            No walkthrough has been authored for <span className="font-mono text-[var(--text-secondary)]">{problem.id}</span> yet.
            Analyze the constraints and samples in the Statement tab, or share an approach in Discuss.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {problem.hints.map((hint, index) => {
            const isOpen = revealed.includes(index);
            return (
              <div
                key={hint.label}
                className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-0)]"
              >
                <button
                  type="button"
                  onClick={() => reveal(index)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-[var(--surface-2)]"
                >
                  <span className="font-mono text-[10.5px] text-[var(--text-muted)]">0{index + 1}</span>
                  <span className="flex-1 text-[13px] font-medium text-[var(--text-prose)]">{hint.label}</span>
                  {isOpen ? (
                    <ChevronDown size={14} className="text-[var(--text-muted)]" />
                  ) : (
                    <ChevronRight size={14} className="text-[var(--text-muted)]" />
                  )}
                </button>
                {isOpen && (
                  <div className="fade-in border-t border-[var(--border-subtle)] px-4 py-3 text-[13.5px] leading-6 text-[var(--text-secondary)]">
                    <MathProse text={hint.content} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function WorkspaceSubmissions({
  problem,
  submissions,
  expanded,
  toggleExpanded,
}: {
  problem: Problem;
  submissions: ReturnType<typeof useAppStore.getState>['submissions'];
  expanded: string | null;
  toggleExpanded: (id: string) => void;
}) {
  const user = useAppStore((state) => state.user);
  const submissionCodeById = useAppStore((state) => state.submissionCodeById);
  const setSubmissionCode = useAppStore((state) => state.setSubmissionCode);
  const [loadError, setLoadError] = useState<{ id: string; message: string } | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const expandedCode = expanded ? submissionCodeById[expanded] : undefined;

  useEffect(() => {
    if (!expanded || expandedCode !== undefined) {
      setLoadError((prev) => (prev && prev.id === expanded ? null : prev));
      return;
    }

    const controller = new AbortController();
    let active = true;
    setLoadError((prev) => (prev && prev.id === expanded ? null : prev));

    void fetchSubmissionDetail(user, expanded, { signal: controller.signal })
      .then((detail) => {
        if (!active) return;
        if (detail) {
          setSubmissionCode(expanded, detail.code);
        } else {
          setLoadError({ id: expanded, message: 'Source code for this submission could not be found.' });
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setLoadError({
          id: expanded,
          message: error instanceof Error ? error.message : 'Failed to load submission code.',
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [expanded, expandedCode, user, setSubmissionCode, retryToken]);

  const items = submissions
    .filter((submission) => submission.problemId === problem.id)
    .sort((a, b) => b.createdAt - a.createdAt);
  return (
    <div className="mx-auto max-w-[700px]">
      <div className="mb-4">
        <h1 className="text-base font-semibold text-[var(--text)]">My submissions</h1>
        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
          {items.length} submission{items.length === 1 ? '' : 's'} for {problem.id}
        </p>
      </div>
      {items.length === 0 ? (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-0)] py-12 text-center text-xs text-[var(--text-muted)]">
          No submissions yet. Press Run or Submit when ready.
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-0)]">
          {items.map((submission) => {
            const draft = useAppStore.getState().drafts[draftKey(problem.id, submission.language)] ?? '';
            const code = submissionCodeById[submission.id];
            const errorMsg = loadError?.id === submission.id ? loadError.message : null;
            return (
              <div key={submission.id}>
                <button
                  type="button"
                  onClick={() => toggleExpanded(submission.id)}
                  className="grid w-full grid-cols-[96px_1fr_92px_72px] items-center gap-2 px-3.5 py-2.5 text-left transition hover:bg-[var(--surface-2)]"
                >
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    #{submission.id}
                  </span>
                  <span>
                    <VerdictBadge verdict={submission.verdict} compact />
                  </span>
                  <span className="text-[11px] text-[var(--text-secondary)]">{submission.language}</span>
                  <span className="text-right font-mono text-[10.5px] tabular-nums text-[var(--text-muted)]">
                    {timeAgo(submission.createdAt)}
                  </span>
                </button>
                {expanded === submission.id && (
                  <div className="fade-in grid gap-2.5 border-t border-[var(--border-subtle)] bg-[var(--surface-1)] p-3 xl:grid-cols-2">
                    <div>
                      <div className="mb-1.5 text-[10.5px] font-medium text-[var(--text-muted)]">Submitted source</div>
                      {code !== undefined ? (
                        <CodeViewer code={code} className="max-h-[220px] rounded-md border border-[var(--border)]" />
                      ) : errorMsg !== null ? (
                        <div className="flex h-[120px] flex-col items-center justify-center gap-2.5 rounded-md border border-[var(--border)] bg-[var(--canvas)] px-3 text-center">
                          <span className="text-xs text-[var(--text-secondary)]">{errorMsg}</span>
                          <Button
                            size="sm"
                            onClick={() => setRetryToken((count) => count + 1)}
                            icon={<RotateCcw size={12} />}
                          >
                            Retry
                          </Button>
                        </div>
                      ) : (
                        <div className="flex h-[120px] flex-col items-center justify-center gap-2 rounded-md border border-[var(--border)] bg-[var(--canvas)] text-xs text-[var(--text-muted)]">
                          <Loader2 size={14} className="animate-spin text-[var(--accent)]" aria-hidden="true" />
                          <span>Loading source code…</span>
                        </div>
                      )}
                    </div>
                    <div>
                      <div className="mb-1.5 text-[10.5px] font-medium text-[var(--text-muted)]">Current editor</div>
                      <CodeViewer code={draft} className="max-h-[220px] rounded-md border border-[var(--border)]" />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function DiscussionContent({
  problem,
  votes,
  setVotes,
  setNewThread,
  extraThreads,
}: {
  problem: Problem;
  votes: Record<string, number>;
  setVotes: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  setNewThread: (show: boolean) => void;
  extraThreads: DiscussThread[];
}) {
  const all = [...extraThreads, ...problem.threads];
  return (
    <div className="mx-auto max-w-[700px]">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-base font-semibold text-[var(--text)]">Discuss / Hacks</h1>
        <Button size="sm" onClick={() => setNewThread(true)} icon={<MessageSquare size={12} />}>
          New thread
        </Button>
      </div>
      {all.length === 0 ? (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-0)] py-12 text-center text-xs text-[var(--text-muted)]">
          No discussions yet for {problem.id}.
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-0)]">
          {all.map((thread) => (
            <div key={thread.id} className="flex gap-3 px-4 py-3.5">
              <button
                type="button"
                onClick={() =>
                  setVotes((value) => ({ ...value, [thread.id]: (value[thread.id] ?? thread.votes) + 1 }))
                }
                className="flex h-9 w-9 shrink-0 flex-col items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)] transition hover:border-[var(--border-strong)] hover:text-[var(--accent)]"
              >
                <ThumbsUp size={11} />
                <span className="font-mono text-[9.5px] tabular-nums">
                  {votes[thread.id] ?? thread.votes}
                </span>
              </button>
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex items-center gap-2">
                  <span
                    className={`rounded px-1.5 py-[1px] text-[9.5px] font-medium ${
                      thread.kind === 'Hack'
                        ? 'verdict-tle'
                        : 'bg-[var(--surface-2)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {thread.kind}
                  </span>
                  <span className="truncate text-[13px] font-medium text-[var(--text)]">{thread.title}</span>
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  by {thread.author} · {thread.replies} replies
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RunnerDrawer({
  height,
  samples,
  customCases,
  selectedCaseKey,
  onSelectCase,
  onAddCustom,
  onRemoveCustom,
  close,
  tab,
  setTab,
  inputValue,
  setInputValue,
  isCustom,
  result,
  execution,
}: {
  height: number;
  samples: Problem['samples'];
  customCases: CustomCase[];
  selectedCaseKey: string;
  onSelectCase: (key: string) => void;
  onAddCustom: () => void;
  onRemoveCustom: (id: string) => void;
  close: () => void;
  tab: 'Testcases' | 'Test Result';
  setTab: (tab: 'Testcases' | 'Test Result') => void;
  inputValue: string;
  setInputValue: (value: string) => void;
  isCustom: boolean;
  result: RunResult | null;
  execution: WorkspaceExecutionState;
}) {
  const isBusy = execution.status !== 'idle';
  const isSubmitting = execution.status === 'submitting';
  return (
    <section
      style={{ height }}
      className="drawer-enter flex shrink-0 flex-col border-t border-[var(--border)] bg-[var(--surface-1)]"
    >
      {/* Tier 1: Primary drawer mode tabs only */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5">
        <div className="flex h-full items-stretch gap-4">
          {(['Testcases', 'Test Result'] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setTab(item)}
              className={`relative inline-flex h-full items-center gap-1.5 text-[11.5px] font-medium transition-colors ${
                tab === item
                  ? 'text-[var(--text)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-prose)]'
              }`}
            >
              {item}
              {item === 'Test Result' && result && (
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    result.verdict === 'Accepted'
                      ? 'bg-[var(--positive)]'
                      : result.verdict === 'Ran'
                        ? 'bg-[var(--accent)]'
                        : 'bg-[var(--negative)]'
                  }`}
                />
              )}
              {tab === item && (
                <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[var(--accent)]" />
              )}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={close}
          className="rounded-[5px] p-1 text-[var(--text-muted)] transition hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
          aria-label="Collapse test drawer"
        >
          <ChevronDown size={14} />
        </button>
      </div>

      {/* Tier 2: View content */}
      {tab === 'Testcases' ? (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 p-3.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {samples.map((_, index) => {
              const key = `sample-${index}`;
              const active = selectedCaseKey === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSelectCase(key)}
                  className={`h-7 rounded-md border px-2.5 text-[11.5px] font-medium transition ${
                    active
                      ? 'border-[var(--border-strong)] bg-[var(--surface-3)] text-[var(--text)] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                      : 'border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-prose)]'
                  }`}
                >
                  Case {index + 1}
                </button>
              );
            })}
            {customCases.map((c) => {
              const active = selectedCaseKey === c.id;
              return (
                <span
                  key={c.id}
                  className={`group inline-flex h-7 items-center rounded-md border text-[11.5px] font-medium transition ${
                    active
                      ? 'border-[var(--border-strong)] bg-[var(--surface-3)] text-[var(--text)]'
                      : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-prose)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectCase(c.id)}
                    className="h-full pl-2.5 pr-1"
                  >
                    {c.label}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveCustom(c.id)}
                    className="mr-1 rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--surface-1)] hover:text-[var(--text)]"
                    aria-label={`Remove ${c.label}`}
                  >
                    <X size={10} />
                  </button>
                </span>
              );
            })}
            <button
              type="button"
              onClick={onAddCustom}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-transparent px-2 text-[11.5px] font-medium text-[var(--text-muted)] transition hover:bg-[var(--surface-2)] hover:text-[var(--text-prose)]"
            >
              <Plus size={11} />
              Custom
            </button>
          </div>
          <label className="flex min-h-0 flex-1 flex-col gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
            <span>{isCustom ? 'Custom stdin' : `Input · Sample ${Number(selectedCaseKey.replace('sample-', '')) + 1}`}</span>
            <textarea
              value={inputValue}
              onChange={(event) => setInputValue(event.target.value)}
              spellCheck={false}
              placeholder={isCustom ? 'Paste custom input here…' : ''}
              className="thin-scrollbar min-h-0 flex-1 resize-none rounded-lg border border-[var(--border)] bg-[var(--canvas)] px-3 py-2.5 font-mono text-[12px] leading-[1.6] text-[var(--text)] outline-none transition placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]"
              aria-label="Editable testcase input"
            />
          </label>
        </div>
      ) : (
        <div className="thin-scrollbar min-h-0 flex-1 overflow-auto p-3.5">
          {isBusy ? (
            isSubmitting && execution.totalCases > 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-xs text-[var(--text-secondary)]">
                <div className="flex items-center gap-2.5">
                  <Loader2 size={14} className="animate-spin text-[var(--accent)]" aria-hidden="true" />
                  <span className="font-medium text-[var(--text)]">
                    Judging sample {Math.max(1, execution.currentCase)} of {execution.totalCases}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    ({execution.passedCount}/{execution.totalCases} passed)
                  </span>
                </div>
                {execution.outcomes.length > 0 && (
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {execution.outcomes.map((item) => (
                      <span
                        key={item.index}
                        className={`inline-flex items-center gap-1 rounded-[5px] border px-2 py-0.5 font-mono text-[10.5px] tabular-nums ${
                          item.status === 'passed'
                            ? 'border-emerald-500/25 bg-emerald-500/10 text-[var(--positive)]'
                            : item.status === 'failed'
                              ? 'border-red-500/25 bg-red-500/10 text-[var(--negative)]'
                              : item.status === 'running'
                                ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--text)]'
                                : 'border-[var(--border)] bg-[var(--surface-0)] text-[var(--text-muted)]'
                        }`}
                      >
                        {item.status === 'passed' && <Check size={10} strokeWidth={2.5} aria-hidden="true" />}
                        {item.status === 'failed' && <X size={10} strokeWidth={2.5} aria-hidden="true" />}
                        {item.status === 'running' && (
                          <Loader2 size={10} className="animate-spin text-[var(--accent)]" aria-hidden="true" />
                        )}
                        {item.status === 'pending' && (
                          <span className="h-1.5 w-1.5 rounded-full bg-[var(--text-muted)]/50" aria-hidden="true" />
                        )}
                        Sample {item.index}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex h-full items-center justify-center gap-2.5 text-xs text-[var(--text-secondary)]">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--border-strong)] border-t-[var(--accent)]" />
                Running on Piston…
              </div>
            )
          ) : !result ? (
            <div className="flex h-full flex-col items-center justify-center gap-1 text-center">
              <span className="text-xs font-medium text-[var(--text-secondary)]">No run output yet</span>
              <span className="text-[11px] text-[var(--text-muted)]">Press Run (⌘↵) to execute your code on Piston.</span>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <VerdictBadge verdict={result.verdict} />
                {typeof result.totalCases === 'number' && result.totalCases > 0 && (
                  <span className="rounded-[5px] border border-[var(--border)] bg-[var(--surface-2)] px-2 py-[2px] font-mono text-[11px] tabular-nums text-[var(--text-prose)]">
                    {result.passedCount ?? 0}/{result.totalCases} samples passed
                  </span>
                )}
                <span className="font-mono text-[11.5px] tabular-nums text-[var(--text-secondary)]">
                  {result.timeMs} ms wall{typeof result.cpuMs === 'number' ? ` · ${result.cpuMs} ms cpu` : ''}
                </span>
                {result.reason && (
                  <span className="text-[11px] text-[var(--text-muted)]">{result.reason}</span>
                )}
                <span className="ml-auto text-[11px] text-[var(--text-muted)]">{result.caseLabel}</span>
              </div>

              {result.outcomes && result.outcomes.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {result.outcomes.map((item) => (
                    <span
                      key={item.index}
                      className={`inline-flex items-center gap-1 rounded-[5px] border px-2 py-0.5 font-mono text-[10.5px] tabular-nums ${
                        item.status === 'passed'
                          ? 'border-emerald-500/25 bg-emerald-500/10 text-[var(--positive)]'
                          : item.status === 'failed'
                            ? 'border-red-500/25 bg-red-500/10 text-[var(--negative)]'
                            : 'border-[var(--border)] bg-[var(--surface-0)] text-[var(--text-muted)]'
                      }`}
                    >
                      {item.status === 'passed' && <Check size={10} strokeWidth={2.5} aria-hidden="true" />}
                      {item.status === 'failed' && <X size={10} strokeWidth={2.5} aria-hidden="true" />}
                      {item.status === 'pending' && (
                        <span className="h-1.5 w-1.5 rounded-full bg-[var(--text-muted)]/40" aria-hidden="true" />
                      )}
                      Sample {item.index}
                    </span>
                  ))}
                </div>
              )}

              {result.stderr && (
                <div className="rounded-lg border border-red-500/25 bg-red-500/[0.05] p-2.5 text-[11.5px]">
                  <div className="mb-1 text-[10.5px] font-medium uppercase tracking-[0.06em] text-red-300">
                    Stderr / Diagnostics
                  </div>
                  <pre className="max-h-[120px] overflow-auto whitespace-pre-wrap font-mono leading-5 text-red-200">
                    {result.stderr}
                  </pre>
                </div>
              )}

              <div className={`runner-grid grid gap-2.5 text-[11.5px] ${result.expected !== null ? 'grid-cols-3' : 'grid-cols-2'}`}>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--canvas)] p-2.5">
                  <div className="mb-1.5 flex items-center justify-between text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
                    Input
                    <CopyButton text={result.input} />
                  </div>
                  <pre className="max-h-[110px] overflow-auto whitespace-pre-wrap font-mono leading-5 text-[var(--text-prose)]">
                    {result.input || '(empty)'}
                  </pre>
                </div>
                {result.expected !== null && (
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--canvas)] p-2.5">
                    <div className="mb-1.5 flex items-center justify-between text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
                      Expected
                      <CopyButton text={result.expected} />
                    </div>
                    <pre className="max-h-[110px] overflow-auto whitespace-pre-wrap font-mono leading-5 text-[#9ee7c5]">
                      {result.expected}
                    </pre>
                  </div>
                )}
                <div
                  className={`rounded-lg border p-2.5 ${
                    result.verdict === 'Accepted'
                      ? 'border-emerald-500/20 bg-emerald-500/[0.04]'
                      : result.verdict === 'Ran'
                        ? 'border-[var(--border)] bg-[var(--canvas)]'
                        : 'border-red-500/25 bg-red-500/[0.04]'
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
                    Actual
                    <CopyButton text={result.actual} />
                  </div>
                  <pre
                    className={`max-h-[110px] overflow-auto whitespace-pre-wrap font-mono leading-5 ${
                      result.verdict === 'Accepted'
                        ? 'text-[#9ee7c5]'
                        : result.verdict === 'Ran'
                          ? 'text-[var(--text)]'
                          : 'text-red-300'
                    }`}
                  >
                    {result.actual || '(empty stdout)'}
                  </pre>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
