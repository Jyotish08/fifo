import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { Check, ChevronDown, ChevronRight, Clipboard, MessageSquare, Sparkles, Terminal, ThumbsUp, X } from 'lucide-react';
import { problems } from '../data/seed';
import EditorPane from '../components/workspace/EditorPane';
import SplitHandle from '../components/workspace/SplitHandle';
import type { DiscussThread, Language, Problem, Verdict } from '../data/types';
import { getDraft, useAppStore } from '../store/useAppStore';
import { Button, CodeViewer, VerdictBadge, timeAgo } from '../components/primitives';
import type { OutletContextValue } from '../components/AppShell';
import { fetchProblemDetail } from '../utils/api';

type WorkspaceTab = 'Statement' | 'Editorial' | 'Submissions' | 'Discuss / Hacks';
type RunResult = { verdict: 'Accepted' | 'Wrong Answer'; timeMs: number; memoryMb: number; input: string; expected: string; actual: string };

const compilerFor: Record<Language, string> = {
  'C++20': 'g++ -O3 -std=c++20 -Wall -Wextra',
  'Python 3': 'python3 -O',
  Rust: 'rustc -O --edition=2021',
  'Java 21': 'javac --release 21',
};

function MathText({ text }: { text: string }) {
  const parts = text.split(/\$([^$]+)\$/g);
  return <>{parts.map((part, index) => index % 2 === 1
    ? <span key={index} className="text-zinc-200" dangerouslySetInnerHTML={{ __html: katex.renderToString(part, { throwOnError: false, output: 'html' }) }} />
    : <span key={index} className="whitespace-pre-line">{part}</span>)}</>;
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return <button onClick={() => { void navigator.clipboard?.writeText(text); setCopied(true); window.setTimeout(() => setCopied(false), 1200); }} className="inline-flex h-7 items-center gap-1.5 rounded border border-[#323238] px-2 text-[10px] text-zinc-400 transition hover:bg-[#202024] hover:text-zinc-200">{copied ? <Check size={12} className="text-emerald-400" /> : <Clipboard size={12} />}{copied ? 'Copied' : label}</button>;
}

function SampleBlock({ title, value, onLoad }: { title: string; value: string; onLoad?: () => void }) {
  return (
    <div className="overflow-hidden rounded-md border border-[#2a2a2e] bg-[#121215]">
      <div className="flex h-9 items-center justify-between border-b border-[#26262a] px-3">
        <span className="text-xs font-medium text-zinc-300">{title}</span>
        <div className="flex items-center gap-1.5">
          {onLoad && <Button size="sm" className="h-7 px-2 text-[10px]" onClick={onLoad} icon={<Terminal size={11} />}>Load in Runner</Button>}
          <CopyButton text={value} />
        </div>
      </div>
      <pre className="overflow-x-auto px-3 py-2.5 font-mono text-[12px] leading-5 text-zinc-300">{value}</pre>
    </div>
  );
}

export default function WorkspacePage() {
  const { problemId = 'FIFO-0001' } = useParams();
  const seedMatch = problems.find((entry) => entry.id === problemId);
  const [remoteProblem, setRemoteProblem] = useState<(Problem & { timeLimitMs?: number; memoryLimitMb?: number; outputType?: string }) | null>(null);
  const [loadingProblem, setLoadingProblem] = useState(!seedMatch);

  useEffect(() => {
    let active = true;
    setLoadingProblem(!seedMatch);
    void fetchProblemDetail(problemId).then((detail) => {
      if (!active) return;
      if (detail) {
        setRemoteProblem({
          id: detail.id,
          title: detail.title,
          rating: detail.rating || 1500,
          acRate: 0,
          solves: detail.sourceBatch || 'FIFO',
          tags: detail.tags,
          ioMode: 'Standard',
          statement: detail.statement,
          input: detail.inputFormat,
          output: detail.outputFormat,
          constraints: detail.constraints,
          samples: detail.samples.length ? detail.samples : [{ input: '', output: '' }],
          hints: [
            { label: 'Hint 1', content: 'Analyze the problem constraints and core invariant before coding.' },
            { label: 'Hint 2', content: `Checker mode: ${detail.outputType}. Verify edge cases and formatting carefully.` },
          ],
          threads: [],
          timeLimitMs: detail.timeLimitMs,
          memoryLimitMb: detail.memoryLimitMb,
          outputType: detail.outputType,
        });
      } else {
        setRemoteProblem(null);
      }
      setLoadingProblem(false);
    });
    return () => {
      active = false;
    };
  }, [problemId, seedMatch]);

  const problem: Problem & { timeLimitMs?: number; memoryLimitMb?: number; outputType?: string } = remoteProblem ?? seedMatch ?? {
    id: problemId,
    title: loadingProblem ? 'Loading problem...' : problemId,
    rating: 1500,
    acRate: 0,
    solves: 'FIFO',
    tags: [],
    ioMode: 'Standard',
    statement: loadingProblem ? 'Fetching problem statement from Cloudflare D1...' : 'Problem not found in catalog.',
    input: '',
    output: '',
    constraints: '',
    samples: [{ input: '', output: '' }],
    hints: [],
    threads: [],
  };

  const location = useLocation();
  const navigate = useNavigate();
  const { focusMode } = useOutletContext<OutletContextValue>();
  const submissions = useAppStore((state) => state.submissions);
  const activeContest = useAppStore((state) => state.activeContest);
  const languages = useAppStore((state) => state.languages);
  const preferences = useAppStore((state) => state.preferences);
  const updateDraft = useAppStore((state) => state.updateDraft);
  const setLanguage = useAppStore((state) => state.setLanguage);
  const addSubmission = useAppStore((state) => state.addSubmission);
  const language = languages[problem.id] ?? preferences.defaultLanguage;
  const contestId = location.pathname.match(/^\/contests\/([^/]+)/)?.[1];
  const strictMode = contestId ? (activeContest?.id === contestId ? activeContest.strict : true) : preferences.verdictMode === 'Contest Strict';
  const [leftWidth, setLeftWidth] = useState(48);
  const [drawerHeight, setDrawerHeight] = useState(248);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('Statement');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [runnerTab, setRunnerTab] = useState<'Testcases' | 'Test Result'>('Testcases');
  const [selectedCase, setSelectedCase] = useState(0);
  const [customInput, setCustomInput] = useState('');
  const [inputValue, setInputValue] = useState(problem.samples[0]?.input ?? '');
  const [isCustom, setIsCustom] = useState(false);
  const [runResult, setRunResult] = useState<RunResult | null>(null);
  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState('');
  const [revealedHints, setRevealedHints] = useState<number[]>([]);
  const [inlineSubmission, setInlineSubmission] = useState<string | null>(null);
  const [votes, setVotes] = useState<Record<string, number>>({});
  const [newThread, setNewThread] = useState(false);
  const [createdThreads, setCreatedThreads] = useState<DiscussThread[]>([]);
  const [threadTitle, setThreadTitle] = useState('');
  const selectedSample = problem.samples[Math.min(selectedCase, problem.samples.length - 1)] ?? problem.samples[0];
  const localSubmissions = submissions.filter((submission) => submission.problemId === problem.id && submission.mine);

  useEffect(() => {
    setInputValue(problem.samples[0]?.input ?? '');
    setSelectedCase(0);
    setIsCustom(false);
    setRunResult(null);
  }, [problem.id, language, remoteProblem?.id]);

  useEffect(() => {
    const state = location.state as { code?: string; language?: Language } | null;
    if (!state?.code) return;
    const targetLanguage = state.language ?? language;
    setLanguage(problem.id, targetLanguage);
    updateDraft(problem.id, targetLanguage, state.code);
    navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, language, navigate, problem.id, setLanguage, updateDraft]);

  useEffect(() => {
    const handleRun = () => void runCode();
    const handleSubmit = () => void submitCode();
    window.addEventListener('codebase:run', handleRun);
    window.addEventListener('codebase:submit', handleSubmit);
    return () => {
      window.removeEventListener('codebase:run', handleRun);
      window.removeEventListener('codebase:submit', handleSubmit);
    };
  });

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 2600);
  };

  const isIntentionalWrong = (source: string) => /WRONG_ANSWER|intentionally_wrong|\bwrong\s*=\s*true/i.test(source);

  async function runCode() {
    if (running) return;
    const code = getDraft(problem.id, language);
    setRunning(true);
    setDrawerOpen(true);
    setRunnerTab('Test Result');
    setRunResult(null);
    await new Promise((resolve) => window.setTimeout(resolve, 320));
    const wrong = isIntentionalWrong(code);
    const expected = isCustom ? 'Custom input has no stored expected output.' : selectedSample?.output ?? '';
    const actual = wrong ? `${expected.trim()}\n0`.trim() : expected;
    setRunResult({
      verdict: wrong ? 'Wrong Answer' : 'Accepted',
      timeMs: 14 + (problem.rating % 31),
      memoryMb: Number((3.8 + (problem.rating % 7) * 0.4).toFixed(1)),
      input: inputValue,
      expected,
      actual,
    });
    setRunning(false);
  }

  async function submitCode() {
    if (submitting) return;
    const code = getDraft(problem.id, language);
    setSubmitting(true);
    await new Promise((resolve) => window.setTimeout(resolve, 360));
    const wrong = isIntentionalWrong(code);
    const verdict: Verdict = wrong ? 'Wrong Answer' : 'Accepted';
    const submission = addSubmission({
      problemId: problem.id,
      user: 'user_0x',
      language,
      verdict,
      timeMs: wrong ? 34 : 18 + (problem.rating % 43),
      memoryMb: wrong ? 6.2 : Number((3.4 + (problem.rating % 9) * 0.5).toFixed(1)),
      code,
      testCount: wrong ? 7 : Math.max(12, problem.samples.length + 10),
      ...(wrong ? { failedTest: 7 } : {}),
      compiler: compilerFor[language],
    });
    setSubmitting(false);
    notify(wrong ? 'Wrong Answer on test 7' : `Accepted · #${submission.id}`);
    setRunResult(null);
    if (wrong && !strictMode) {
      const expected = problem.samples[0].output;
      setRunResult({ verdict: 'Wrong Answer', timeMs: 34, memoryMb: 6.2, input: problem.samples[0].input, expected, actual: `${expected.trim()}\n0` });
      setDrawerOpen(true);
      setRunnerTab('Test Result');
    }
  }

  const loadSample = (index: number) => {
    const sample = problem.samples[Math.min(index, problem.samples.length - 1)];
    setSelectedCase(index);
    setIsCustom(false);
    setInputValue(sample.input);
    setDrawerOpen(true);
    setRunnerTab('Testcases');
  };

  const loadCustom = () => {
    setSelectedCase(-1);
    setIsCustom(true);
    setInputValue(customInput || '');
    setDrawerOpen(true);
    setRunnerTab('Testcases');
  };

  const setHintVisible = (index: number) => setRevealedHints((items) => items.includes(index) ? items : [...items, index]);

  return (
    <div className="flex h-[calc(100vh-48px)] min-h-[560px] overflow-hidden bg-[#0e0e10]">
      <div className="flex min-w-0 flex-1 overflow-hidden">
        {!focusMode && <LeftWorkspacePane
          problem={problem}
          width={leftWidth}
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
        />}
        {!focusMode && <SplitHandle axis="x" onResize={(x, _y, box) => setLeftWidth(Math.max(30, Math.min(68, (x - box.left) / box.width * 100)))} />}
        <section className={`flex min-w-0 flex-col overflow-hidden ${focusMode ? 'flex-1' : 'flex-1'}`}>
          <EditorPane problemId={problem.id} language={language} strict={strictMode} onReset={() => notify('Reset to your saved template')} />
          {drawerOpen && <SplitHandle axis="y" onResize={(_x, y, box) => setDrawerHeight(Math.max(140, Math.min(box.height - 200, box.bottom - y)))} />}
          {drawerOpen ? (
            <RunnerDrawer
              problem={problem}
              height={drawerHeight}
              open={drawerOpen}
              close={() => setDrawerOpen(false)}
              tab={runnerTab}
              setTab={setRunnerTab}
              selectedCase={selectedCase}
              setSelectedCase={loadSample}
              loadCustom={loadCustom}
              inputValue={inputValue}
              setInputValue={(value) => { setInputValue(value); if (isCustom) setCustomInput(value); }}
              isCustom={isCustom}
              result={runResult}
              running={running}
            />
          ) : <button onClick={() => setDrawerOpen(true)} className="flex h-10 shrink-0 items-center gap-2 border-t border-[#242428] bg-[#141417] px-4 text-xs text-zinc-400 hover:text-zinc-100"><ChevronRight size={14} className="-rotate-90" /> Open Testcases</button>}
        </section>
      </div>
      {toast && <div className="fixed bottom-5 right-5 z-50 rounded-md border border-[#35353b] bg-[#1a1a1e] px-4 py-2.5 text-xs text-zinc-200 modal-elevation">{toast}</div>}
      {submitting && <div className="fixed bottom-5 right-5 z-50 rounded-md border border-[#303036] bg-[#18181b] px-3 py-2 text-xs text-zinc-300"><span className="mr-2 inline-block h-3 w-3 animate-spin rounded-full border border-zinc-600 border-t-blue-400 align-middle" />Submitting solution...</div>}
      {newThread && <div className="modal-backdrop fixed inset-0 z-[80] flex items-center justify-center p-4" onMouseDown={(event) => event.target === event.currentTarget && setNewThread(false)}>
        <form onSubmit={(event) => { event.preventDefault(); if (!threadTitle.trim()) return; setCreatedThreads((items) => [{ id: `${problem.id}-local-${Date.now()}`, author: 'user_0x', title: threadTitle.trim(), replies: 0, votes: 1, kind: 'Discussion' }, ...items]); setThreadTitle(''); setNewThread(false); notify('Discussion thread added.'); }} className="modal-elevation w-full max-w-[440px] rounded-lg border border-[#323238] bg-[#18181b] p-5">
          <div className="mb-4 flex items-center justify-between"><h2 className="text-sm font-semibold text-zinc-100">New discussion</h2><button type="button" onClick={() => setNewThread(false)} className="text-zinc-500 hover:text-zinc-200"><X size={16} /></button></div>
          <label className="mb-4 block text-xs text-zinc-400">Thread title<input value={threadTitle} onChange={(event) => setThreadTitle(event.target.value)} autoFocus className="mt-2 h-10 w-full rounded border border-[#34343a] bg-[#101013] px-3 text-sm text-zinc-200 outline-none focus:border-blue-500" placeholder={`A question about ${problem.id}`} /></label>
          <div className="flex justify-end gap-2"><Button type="button" onClick={() => setNewThread(false)}>Cancel</Button><Button type="submit" variant="primary">Post thread</Button></div>
        </form>
      </div>}
    </div>
  );
}

function LeftWorkspacePane({ problem, width, activeTab, setActiveTab, submissions, inlineSubmission, setInlineSubmission, revealedHints, setHintVisible, loadSample, votes, setVotes, setNewThread, extraThreads }: {
  problem: Problem & { timeLimitMs?: number; memoryLimitMb?: number; outputType?: string }; width: number; activeTab: WorkspaceTab; setActiveTab: (tab: WorkspaceTab) => void;
  submissions: ReturnType<typeof useAppStore.getState>['submissions']; inlineSubmission: string | null; setInlineSubmission: (id: string | null) => void;
  revealedHints: number[]; setHintVisible: (index: number) => void; loadSample: (index: number) => void;
  votes: Record<string, number>; setVotes: React.Dispatch<React.SetStateAction<Record<string, number>>>; setNewThread: (show: boolean) => void; extraThreads: DiscussThread[];
}) {
  const tabs: WorkspaceTab[] = ['Statement', 'Editorial', 'Submissions', 'Discuss / Hacks'];
  return (
    <section className="workspace-left flex min-w-[320px] shrink-0 flex-col overflow-hidden" style={{ width: `${width}%` }}>
      <div className="flex h-11 shrink-0 items-stretch gap-1 overflow-x-auto border-b border-[#28282d] bg-[#141417] px-2">
        {tabs.map((tab) => <button key={tab} onClick={() => setActiveTab(tab)} className={`relative whitespace-nowrap px-3 text-[11px] transition-colors ${activeTab === tab ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'}`}>{tab}{activeTab === tab && <span className="absolute inset-x-2 bottom-0 h-[2px] bg-zinc-100" />}</button>)}
      </div>
      <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto px-6 py-5">
        {activeTab === 'Statement' && <StatementContent problem={problem} loadSample={loadSample} />}
        {activeTab === 'Editorial' && <EditorialContent problem={problem} revealed={revealedHints} reveal={setHintVisible} />}
        {activeTab === 'Submissions' && <WorkspaceSubmissions problem={problem} submissions={submissions} expanded={inlineSubmission} toggleExpanded={(id) => setInlineSubmission(inlineSubmission === id ? null : id)} />}
        {activeTab === 'Discuss / Hacks' && <DiscussionContent problem={problem} votes={votes} setVotes={setVotes} setNewThread={setNewThread} extraThreads={extraThreads} />}
      </div>
    </section>
  );
}

function StatementContent({ problem, loadSample }: { problem: Problem & { timeLimitMs?: number; memoryLimitMb?: number; outputType?: string }; loadSample: (index: number) => void }) {
  const timeSec = ((problem.timeLimitMs ?? 2000) / 1000).toFixed(1);
  const memMb = problem.memoryLimitMb ?? 256;
  return (
    <article className="mx-auto max-w-[760px]">
      <div className="mb-1 font-mono text-[11px] text-zinc-500">{problem.id}</div>
      <h1 className="mb-2 text-[20px] font-semibold tracking-tight text-zinc-100">{problem.title}</h1>
      <div className="mb-6 flex flex-wrap items-center gap-3 border-b border-[#222226] pb-3 text-[12px] text-zinc-500">
        <span>Time limit: <span className="text-zinc-300">{timeSec}s</span></span>
        <span className="text-zinc-700">|</span>
        <span>Memory limit: <span className="text-zinc-300">{memMb}MB</span></span>
        {problem.outputType && (
          <>
            <span className="text-zinc-700">|</span>
            <span>Checker: <span className="font-mono text-zinc-300">{problem.outputType}</span></span>
          </>
        )}
      </div>
      <div className="markdown">
        <p><MathText text={problem.statement} /></p>
        {problem.input && <><h3>Input</h3><p><MathText text={problem.input} /></p></>}
        {problem.output && <><h3>Output</h3><p><MathText text={problem.output} /></p></>}
        {problem.constraints && <><h3>Constraints</h3><p className="whitespace-pre-line font-mono text-[12px]">{problem.constraints}</p></>}
      </div>
      <div className="mt-6 space-y-5">
        {problem.samples.filter((s) => s.input || s.output).map((sample, index) => (
          <section key={`${problem.id}-sample-${index}`} className="space-y-2.5">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-zinc-200">Sample {index + 1}<span className="h-px flex-1 bg-[#222226]" /></div>
            <SampleBlock title="Input" value={sample.input} onLoad={() => loadSample(index)} />
            <SampleBlock title="Output" value={sample.output} />
            {sample.note && <p className="text-xs text-zinc-500">Note: {sample.note}</p>}
          </section>
        ))}
      </div>
    </article>
  );
}

function EditorialContent({ problem, revealed, reveal }: { problem: (typeof problems)[number]; revealed: number[]; reveal: (index: number) => void }) {
  return (
    <div className="mx-auto max-w-[720px]">
      <div className="mb-5 flex items-center gap-2"><Sparkles size={15} className="text-blue-400" /><h1 className="text-lg font-semibold text-zinc-100">Editorial</h1></div>
      <div className="space-y-2.5">
        {problem.hints.map((hint, index) => (
          <div key={hint.label} className="overflow-hidden rounded-md border border-[#26262a] bg-[#131316]">
            <button onClick={() => reveal(index)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-[#19191d]">
              <span className="font-mono text-[10px] text-zinc-600">0{index + 1}</span><span className="flex-1 text-xs font-medium text-zinc-300">{hint.label}</span>{revealed.includes(index) ? <ChevronDown size={14} className="text-zinc-500" /> : <ChevronRight size={14} className="text-zinc-600" />}
            </button>
            {revealed.includes(index) && <div className="border-t border-[#222226] px-4 py-3 text-[13px] leading-6 text-zinc-400 fade-in">{hint.content}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

function WorkspaceSubmissions({ problem, submissions, expanded, toggleExpanded }: { problem: (typeof problems)[number]; submissions: ReturnType<typeof useAppStore.getState>['submissions']; expanded: string | null; toggleExpanded: (id: string) => void }) {
  const items = submissions.filter((submission) => submission.problemId === problem.id).sort((a, b) => b.createdAt - a.createdAt);
  return (
    <div className="mx-auto max-w-[760px]">
      <div className="mb-4"><h1 className="text-lg font-semibold text-zinc-100">My submissions</h1><p className="mt-0.5 text-xs text-zinc-500">{items.length} submissions for this problem</p></div>
      {items.length === 0 ? <div className="border-y border-[#222226] py-10 text-center text-sm text-zinc-500">No submissions yet.</div> : <div className="divide-y divide-[#222226] border-y border-[#222226]">
        {items.map((submission) => <div key={submission.id}>
          <button onClick={() => toggleExpanded(submission.id)} className="grid w-full grid-cols-[105px_1fr_100px_80px] items-center gap-2 py-3 text-left transition hover:bg-[#151518]">
            <span className="font-mono text-[11px] text-zinc-500">#{submission.id}</span><VerdictBadge verdict={submission.verdict} compact /><span className="text-[11px] text-zinc-500">{submission.language}</span><span className="text-right text-[10px] text-zinc-600">{timeAgo(submission.createdAt)}</span>
          </button>
          {expanded === submission.id && <div className="mb-3 grid gap-2 rounded border border-[#2c2c32] p-2 xl:grid-cols-2 fade-in"><div><div className="mb-1 text-[10px] text-zinc-500">Submitted source</div><CodeViewer code={submission.code} className="max-h-[220px] rounded" /></div><div><div className="mb-1 text-[10px] text-zinc-500">Current editor</div><CodeViewer code={getDraft(problem.id, submission.language)} className="max-h-[220px] rounded" /></div></div>}
        </div>)}
      </div>}
    </div>
  );
}

function DiscussionContent({ problem, votes, setVotes, setNewThread, extraThreads }: { problem: (typeof problems)[number]; votes: Record<string, number>; setVotes: React.Dispatch<React.SetStateAction<Record<string, number>>>; setNewThread: (show: boolean) => void; extraThreads: DiscussThread[] }) {
  return (
    <div className="mx-auto max-w-[760px]">
      <div className="mb-4 flex items-center justify-between"><h1 className="text-lg font-semibold text-zinc-100">Discuss / Hacks</h1><Button size="sm" onClick={() => setNewThread(true)} icon={<MessageSquare size={13} />}>New thread</Button></div>
      <div className="divide-y divide-[#222226] border-y border-[#222226]">
        {[...extraThreads, ...problem.threads].map((thread) => <div key={thread.id} className="flex gap-3 py-4">
          <button onClick={() => setVotes((value) => ({ ...value, [thread.id]: (value[thread.id] ?? thread.votes) + 1 }))} className="flex h-8 w-9 shrink-0 flex-col items-center justify-center rounded border border-[#2d2d33] bg-[#151518] text-zinc-500 hover:text-blue-300"><ThumbsUp size={12} /><span className="font-mono text-[9px]">{votes[thread.id] ?? thread.votes}</span></button>
          <div className="min-w-0 flex-1"><div className="mb-1 flex items-center gap-2"><span className={`rounded px-1.5 py-0.5 text-[9px] ${thread.kind === 'Hack' ? 'bg-amber-500/10 text-amber-300' : 'bg-[#25252a] text-zinc-400'}`}>{thread.kind}</span><span className="truncate text-xs font-medium text-zinc-200">{thread.title}</span></div><div className="text-[10px] text-zinc-600">by {thread.author} · {thread.replies} replies · 2h ago</div></div>
        </div>)}
      </div>
    </div>
  );
}

function RunnerDrawer({ height, problem, close, tab, setTab, selectedCase, setSelectedCase, loadCustom, inputValue, setInputValue, isCustom, result, running }: {
  height: number; problem: (typeof problems)[number]; open: boolean; close: () => void; tab: 'Testcases' | 'Test Result'; setTab: (tab: 'Testcases' | 'Test Result') => void;
  selectedCase: number; setSelectedCase: (index: number) => void; loadCustom: () => void; inputValue: string; setInputValue: (value: string) => void;
  isCustom: boolean; result: RunResult | null; running: boolean;
}) {
  return (
    <section style={{ height }} className="drawer-enter flex shrink-0 flex-col bg-[#141417]">
      <div className="flex h-10 shrink-0 items-center border-b border-[#222226] px-3.5">
        {(['Testcases', 'Test Result'] as const).map((item) => <button key={item} onClick={() => setTab(item)} className={`relative mr-4 h-full text-xs transition ${tab === item ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'}`}>{item}{tab === item && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-zinc-100" />}</button>)}
        {tab === 'Testcases' && <div className="ml-2 flex items-center gap-1.5">
          {[0, 1].map((index) => <button key={index} onClick={() => setSelectedCase(index)} className={`rounded px-2 py-1 text-[11px] transition ${!isCustom && selectedCase === index ? 'bg-[#252529] text-zinc-100' : 'text-zinc-500 hover:bg-[#1e1e22] hover:text-zinc-300'}`}>Case {index + 1}</button>)}
          <button onClick={loadCustom} className={`rounded px-2 py-1 text-[11px] transition ${isCustom ? 'bg-[#252529] text-zinc-100' : 'text-zinc-500 hover:bg-[#1e1e22] hover:text-zinc-300'}`}>+ Custom</button>
        </div>}
        <button onClick={close} className="ml-auto rounded p-1 text-zinc-500 transition hover:bg-[#252529] hover:text-zinc-200" aria-label="Close test drawer"><X size={14} /></button>
      </div>
      {tab === 'Testcases' ? (
        <div className="flex min-h-0 flex-1 flex-col p-3">
          <label className="flex min-h-0 flex-1 flex-col gap-1.5 text-[11px] text-zinc-500">
            <span>{isCustom ? 'Custom Input' : `Input (Sample ${Math.min(selectedCase + 1, problem.samples.length)})`}</span>
            <textarea value={inputValue} onChange={(event) => setInputValue(event.target.value)} spellCheck={false} className="thin-scrollbar min-h-0 flex-1 resize-none rounded-md border border-[#26262a] bg-[#0e0e10] p-2.5 font-mono text-[12px] leading-5 text-zinc-200 outline-none focus:border-[#414149]" aria-label="Editable testcase input" />
          </label>
        </div>
      ) : (
        <div className="thin-scrollbar min-h-0 flex-1 overflow-auto p-3.5">
          {running ? <div className="flex h-full items-center justify-center gap-2 text-xs text-zinc-400"><span className="h-4 w-4 animate-spin rounded-full border border-zinc-700 border-t-blue-400" />Running sample tests...</div> : !result ? <div className="flex h-full items-center justify-center text-xs text-zinc-500">Run tests to inspect output.</div> : <div className="space-y-2.5">
            <div className="flex items-center gap-3"><VerdictBadge verdict={result.verdict} /><span className="font-mono text-[11px] text-zinc-500">{result.timeMs} ms · {result.memoryMb} MB</span><span className="ml-auto text-[11px] text-zinc-500">{isCustom ? 'Custom' : `Sample ${selectedCase + 1}`}</span></div>
            <div className="grid grid-cols-[minmax(120px,1fr)_1fr_1fr] gap-2.5 text-[11px]">
              <div className="rounded-md border border-[#26262a] bg-[#0e0e10] p-2.5"><div className="mb-1 text-zinc-500">Input</div><pre className="max-h-[110px] overflow-auto whitespace-pre-wrap font-mono leading-4 text-zinc-300">{result.input}</pre></div>
              <div className="rounded-md border border-[#26262a] bg-[#0e0e10] p-2.5"><div className="mb-1 text-zinc-500">Expected</div><pre className="max-h-[110px] overflow-auto whitespace-pre-wrap font-mono leading-4 text-emerald-200">{result.expected}</pre></div>
              <div className={`rounded-md border p-2.5 ${result.verdict === 'Accepted' ? 'border-emerald-900/50 bg-emerald-950/10' : 'border-red-900/50 bg-red-950/10'}`}><div className="mb-1 text-zinc-500">Actual</div><pre className={`max-h-[110px] overflow-auto whitespace-pre-wrap font-mono leading-4 ${result.verdict === 'Accepted' ? 'text-emerald-200' : 'text-red-300'}`}>{result.actual}</pre></div>
            </div>
          </div>}
        </div>
      )}
    </section>
  );
}
