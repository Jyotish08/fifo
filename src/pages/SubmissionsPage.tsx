import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Clipboard, ExternalLink, Search, X } from 'lucide-react';
import { initialSubmissions, problems } from '../data/seed';
import type { Language, Submission, Verdict } from '../data/types';
import { useAppStore } from '../store/useAppStore';
import { Button, CodeViewer, VerdictBadge, timeAgo } from '../components/primitives';

const verdictOptions: Verdict[] = ['Accepted', 'Wrong Answer', 'Time Limit Exceeded', 'Memory Limit Exceeded', 'Compilation Error'];
const languages: Language[] = ['C++20', 'Python 3', 'Rust', 'Java 21'];

export default function SubmissionsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const storedSubmissions = useAppStore((state) => state.submissions);
  const [mineOnly, setMineOnly] = useState(() => searchParams.get('mine') === '1');
  const [verdict, setVerdict] = useState('All verdicts');
  const [language, setLanguage] = useState('All languages');
  const [problemId, setProblemId] = useState('All problems');
  const [query, setQuery] = useState('');
  const queryOpen = searchParams.get('open');

  const allSubmissions = useMemo(() => {
    const byId = new Map<string, Submission>();
    [...initialSubmissions, ...storedSubmissions].forEach((submission) => byId.set(submission.id, submission));
    return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt);
  }, [storedSubmissions]);

  const filtered = useMemo(() => allSubmissions.filter((submission) => {
    const problem = problems.find((entry) => entry.id === submission.problemId);
    if (mineOnly && !submission.mine) return false;
    if (verdict !== 'All verdicts' && submission.verdict !== verdict) return false;
    if (language !== 'All languages' && submission.language !== language) return false;
    if (problemId !== 'All problems' && submission.problemId !== problemId) return false;
    if (query && !`${submission.id} ${submission.user} ${submission.problemId} ${problem?.title ?? ''}`.toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  }), [allSubmissions, mineOnly, verdict, language, problemId, query]);

  const selected = queryOpen ? allSubmissions.find((submission) => submission.id === queryOpen) ?? null : null;

  useEffect(() => {
    if (!queryOpen) return;
    const submission = allSubmissions.find((item) => item.id === queryOpen);
    if (submission && !filtered.some((item) => item.id === submission.id)) {
      setMineOnly(false); setVerdict('All verdicts'); setLanguage('All languages'); setProblemId('All problems'); setQuery('');
    }
  }, [queryOpen, allSubmissions]);

  const openSubmission = (id: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('open', id);
    setSearchParams(next, { replace: false });
  };
  const closeSubmission = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('open');
    setSearchParams(next, { replace: false });
  };

  return (
    <div className="flex h-[calc(100vh-48px)] min-h-[560px] overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="px-6 pb-4 pt-7">
          <div className="flex items-baseline gap-3">
            <h1 className="text-[22px] font-semibold tracking-tight text-zinc-100">Global Submissions</h1>
            <span className="font-mono text-xs tabular-nums text-zinc-500">{filtered.length.toLocaleString()} submissions</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-y border-[#222226] bg-[#121215] px-6 py-3">
          <div className="inline-flex rounded-md border border-[#2c2c32] bg-[#18181b] p-0.5"><button onClick={() => setMineOnly(false)} className={`rounded px-2.5 py-1 text-[11px] transition ${!mineOnly ? 'bg-[#2a2a2f] text-zinc-100' : 'text-zinc-500 hover:text-zinc-200'}`}>All</button><button onClick={() => setMineOnly(true)} className={`rounded px-2.5 py-1 text-[11px] transition ${mineOnly ? 'bg-[#2a2a2f] text-zinc-100' : 'text-zinc-500 hover:text-zinc-200'}`}>Mine</button></div>
          <select value={verdict} onChange={(event) => setVerdict(event.target.value)} className="control h-8 rounded-md px-2.5 text-[11px] outline-none"><option>All verdicts</option>{verdictOptions.map((item) => <option key={item}>{item}</option>)}</select>
          <select value={language} onChange={(event) => setLanguage(event.target.value)} className="control h-8 rounded-md px-2.5 text-[11px] outline-none"><option>All languages</option>{languages.map((item) => <option key={item}>{item}</option>)}</select>
          <select value={problemId} onChange={(event) => setProblemId(event.target.value)} className="control h-8 max-w-[160px] rounded-md px-2.5 text-[11px] outline-none"><option>All problems</option>{problems.map((problem) => <option key={problem.id} value={problem.id}>{problem.id} · {problem.title}</option>)}</select>
          <div className="relative ml-auto"><Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search..." className="h-8 w-[180px] rounded-md border border-[#2a2a2e] bg-[#18181b] pl-8 pr-2 text-[11px] text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-[#45454d]" /></div>
        </div>
        <div className="thin-scrollbar min-h-0 flex-1 overflow-auto px-6 py-4">
          <div className="overflow-hidden rounded-lg border border-[#242428] bg-[#111114]">
            <table className="w-full min-w-[760px] border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-[#151518] text-zinc-500"><tr className="h-9 border-b border-[#242428] text-[11px] font-medium"><th className="px-3.5 text-left font-medium">Run ID</th><th className="px-3.5 text-left font-medium">When</th><th className="px-3.5 text-left font-medium">Problem</th><th className="px-3.5 text-left font-medium">Language</th><th className="px-3.5 text-left font-medium">Verdict</th><th className="px-3.5 text-right font-medium">Time</th><th className="px-3.5 text-right font-medium">Memory</th></tr></thead>
              <tbody>{filtered.map((submission) => {
                const problem = problems.find((entry) => entry.id === submission.problemId);
                return <tr key={submission.id} tabIndex={0} aria-label={`Inspect submission ${submission.id}`} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openSubmission(submission.id); } }} onClick={() => openSubmission(submission.id)} className={`h-[48px] cursor-pointer border-b border-[#1e1e22] transition-colors last:border-b-0 hover:bg-[#17171b] focus-visible:outline-2 focus-visible:outline-blue-400 ${queryOpen === submission.id ? 'bg-[#171b21]' : ''}`}>
                  <td className="px-3.5 font-mono text-[11px] text-zinc-500">{submission.id}</td><td className="px-3.5 text-zinc-500">{timeAgo(submission.createdAt)}</td><td className="px-3.5"><span className="font-mono text-zinc-300">{submission.problemId}</span><span className="ml-1.5 text-zinc-400">{problem?.title}</span></td><td className="px-3.5 text-zinc-400">{submission.language}</td><td className="px-3.5"><VerdictBadge verdict={submission.verdict} compact /></td><td className="px-3.5 text-right font-mono tabular-nums text-zinc-400">{submission.verdict === 'Compilation Error' ? '--' : `${submission.timeMs} ms`}</td><td className="px-3.5 text-right font-mono tabular-nums text-zinc-400">{submission.verdict === 'Compilation Error' ? '--' : `${submission.memoryMb.toFixed(1)} MB`}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>
          {filtered.length === 0 && <div className="py-16 text-center text-sm text-zinc-600">No submissions match the current filters.</div>}
        </div>
      </div>
      {selected && <SubmissionDrawer submission={selected} onClose={closeSubmission} onOpenWorkspace={() => navigate(`/problems/${selected.problemId}`, { state: { code: selected.code, language: selected.language } })} />}
    </div>
  );
}

function SubmissionDrawer({ submission, onClose, onOpenWorkspace }: { submission: Submission; onClose: () => void; onOpenWorkspace: () => void }) {
  const [compilerCopied, setCompilerCopied] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const problem = problems.find((entry) => entry.id === submission.problemId);
  const failed = submission.failedTest;
  const copy = async () => { await navigator.clipboard?.writeText(submission.compiler); setCompilerCopied(true); window.setTimeout(() => setCompilerCopied(false), 1200); };

  return (
    <aside className="drawer-enter fixed bottom-0 right-0 top-12 z-30 flex w-full max-w-[460px] flex-col border-l border-[#323238] bg-[#111114] shadow-[-16px_0_40px_rgba(0,0,0,.22)] md:static md:top-auto md:z-auto md:shadow-none" aria-label={`Submission ${submission.id} inspection drawer`}>
      <div className="flex items-start justify-between border-b border-[#29292e] px-5 py-4"><div className="min-w-0"><h2 className="font-mono text-sm font-medium text-zinc-100">Submission #{submission.id}</h2><p className="mt-1 truncate text-xs text-zinc-500">{submission.problemId} · {problem?.title} · {timeAgo(submission.createdAt)}</p></div><button onClick={onClose} className="ml-3 rounded p-1 text-zinc-500 hover:bg-[#252529] hover:text-zinc-100" aria-label="Close inspection drawer"><X size={16} /></button></div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[#29292e] px-5 py-3 text-[10px] text-zinc-500"><span>{submission.language}</span><span className="text-zinc-700">|</span><span>Time: <b className="font-mono font-normal text-zinc-300">{submission.timeMs} ms</b></span><span className="text-zinc-700">|</span><span>Memory: <b className="font-mono font-normal text-zinc-300">{submission.memoryMb.toFixed(1)} MB</b></span><span className="text-zinc-700">|</span><span>Verdict: <VerdictBadge verdict={submission.verdict} compact /></span></div>
      <div className="px-5 pt-4">
        <button onClick={() => void copy()} className="flex h-9 w-full items-center justify-between rounded-md border border-[#303036] bg-[#17171a] px-3 text-left font-mono text-[11px] text-zinc-300 hover:border-[#42424a]"><span className="truncate">{submission.compiler}</span>{compilerCopied ? <span className="ml-2 text-[10px] text-emerald-400">Copied</span> : <Clipboard size={13} className="ml-2 shrink-0 text-zinc-500" />}</button>
        <div className="mt-3 grid grid-cols-7 gap-1.5">{Array.from({ length: 7 }, (_, index) => {
          const testNumber = index + 1;
          const didFail = Boolean(failed && testNumber === failed);
          const pending = submission.verdict !== 'Accepted' && !didFail && testNumber > (failed ?? 0);
          return <div key={testNumber} className={`flex min-h-[51px] flex-col justify-center rounded px-1 text-center ${pending ? 'border border-[#303036] bg-[#151518] text-zinc-600' : didFail ? 'bg-red-500/10 text-red-300' : 'bg-emerald-500/10 text-emerald-300'}`}><span className="font-mono text-[10px]">#{testNumber}</span><span className="mt-0.5 text-[9px]">{pending ? '—' : didFail ? `× ${submission.verdict === 'Wrong Answer' ? 'WA' : submission.verdict === 'Time Limit Exceeded' ? 'TLE' : 'MLE'}` : `✓ ${testNumber + 3}ms`}</span></div>;
        })}</div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden px-5 pb-3 pt-4">
        <div className="flex h-full flex-col overflow-hidden rounded-md border border-[#2c2c32]">
          <div className="border-b border-[#2c2c32] bg-[#18181b] px-3 py-2 text-[10px] text-zinc-500">solution.{submission.language === 'C++20' ? 'cpp' : submission.language === 'Python 3' ? 'py' : submission.language === 'Rust' ? 'rs' : 'java'}</div>
          <CodeViewer code={submission.code} className="min-h-0 flex-1" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 border-t border-[#29292e] p-4">
        <Button variant="primary" onClick={onOpenWorkspace} icon={<ExternalLink size={13} />}>Open in Workspace</Button>
        <Button onClick={() => { void navigator.clipboard?.writeText(submission.code); setCodeCopied(true); window.setTimeout(() => setCodeCopied(false), 1200); }} icon={<Clipboard size={13} />}>{codeCopied ? 'Copied Code' : 'Copy Code'}</Button>
      </div>
    </aside>
  );
}
