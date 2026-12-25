import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, ChevronDown, Search, Swords } from 'lucide-react';
import { contests, problems, standingsUsers } from '../data/seed';
import type { Submission } from '../data/types';
import { useAppStore } from '../store/useAppStore';
import { Button, RatingText, VerdictBadge, timeAgo } from '../components/primitives';

const roundPoints = [100, 250, 500, 750, 1000];
type StandingsFilter = 'All' | 'Virtual Ghost' | 'Friends';

export default function ContestPage() {
  const { contestId = '942' } = useParams();
  const contest = contests.find((entry) => entry.id === contestId) ?? contests[0];
  const location = useLocation();
  const navigate = useNavigate();
  const localSubmissions = useAppStore((state) => state.submissions);
  const isStandings = location.pathname.endsWith('/standings');
  const isProblems = location.pathname.endsWith('/problems');
  const isHacks = location.pathname.endsWith('/hacks');
  const isSubmissions = location.pathname.endsWith('/submissions');
  const [standingsFilter, setStandingsFilter] = useState<StandingsFilter>('All');
  const [handleQuery, setHandleQuery] = useState('');
  const [region, setRegion] = useState('All regions');
  const [virtualView, setVirtualView] = useState(false);
  const [liveUpdating, setLiveUpdating] = useState(true);
  const [tick, setTick] = useState(0);
  const [showHackForm, setShowHackForm] = useState(false);
  const [hackText, setHackText] = useState('');
  const [hacks, setHacks] = useState([
    { id: 'h1', author: 'algo_tonic', problem: '942C', text: 'Check the zero / zero pair separately before applying the XOR transform.', votes: 18, status: 'Accepted' },
    { id: 'h2', author: 'proof_by_case', problem: '942D', text: 'A chain with the root at an endpoint catches double-counted paths.', votes: 11, status: 'Under review' },
  ]);
  const problemEntries = contest.problemIds.map((id, index) => ({ problem: problems.find((entry) => entry.id === id) ?? problems[0], letter: String.fromCharCode(65 + index), points: roundPoints[index] ?? 1000 }));

  useEffect(() => {
    if (!liveUpdating) return;
    const interval = window.setInterval(() => setTick((value) => value + 1), 5000);
    return () => window.clearInterval(interval);
  }, [liveUpdating]);

  const filteredUsers = useMemo(() => {
    const others = standingsUsers.filter((user) => user.handle.toLowerCase().includes(handleQuery.toLowerCase()));
    const inRegion = region === 'All regions' ? others : others.filter((user) => user.region === region);
    const filtered = standingsFilter === 'Friends' ? inRegion.filter((user) => ['tourist', 'code_ninja', 'skywalker', 'Benq'].includes(user.handle))
      : standingsFilter === 'Virtual Ghost' ? inRegion.slice(0, 7) : inRegion;
    return filtered;
  }, [standingsFilter, handleQuery, region]);

  const openProblem = (id: string) => navigate(`/contests/${contestId}/problems/${id}`);

  if (isStandings) return <StandingsPage
    contest={contest}
    problemEntries={problemEntries}
    users={filteredUsers}
    filter={standingsFilter}
    setFilter={setStandingsFilter}
    search={handleQuery}
    setSearch={setHandleQuery}
    region={region}
    setRegion={setRegion}
    virtualView={virtualView}
    setVirtualView={setVirtualView}
    liveUpdating={liveUpdating}
    setLiveUpdating={setLiveUpdating}
    tick={tick}
    openProblem={openProblem}
  />;

  if (isProblems) return <ContestProblems contest={contest} entries={problemEntries} openProblem={openProblem} />;
  if (isHacks) return <div className="mx-auto max-w-[1200px] px-5 py-7"><div className="mb-6 flex items-end justify-between"><h1 className="text-[22px] font-semibold tracking-tight text-zinc-100">Hacks & challenges</h1><Button variant="primary" onClick={() => setShowHackForm(true)} icon={<Swords size={14} />}>Propose a hack</Button></div>
    <div className="divide-y divide-[#1e1e22] overflow-hidden rounded-lg border border-[#242428] bg-[#111114]">{hacks.map((hack) => <div key={hack.id} className="grid grid-cols-[100px_minmax(0,1fr)_125px] gap-4 px-5 py-4"><div><span className="font-mono text-xs text-zinc-300">{hack.problem}</span><div className="mt-1 text-[11px] text-zinc-500">{hack.votes} votes</div></div><div><p className="text-sm text-zinc-200">{hack.text}</p><p className="mt-1 text-[11px] text-zinc-500">by {hack.author} · 12m ago</p></div><span className={`self-start rounded px-2 py-1 text-[10px] ${hack.status === 'Accepted' ? 'verdict-accepted' : 'verdict-neutral'}`}>{hack.status}</span></div>)}</div>
    {showHackForm && <div className="modal-backdrop fixed inset-0 z-[80] flex items-center justify-center p-4" onMouseDown={(event) => event.target === event.currentTarget && setShowHackForm(false)}><form onSubmit={(event) => { event.preventDefault(); if (!hackText.trim()) return; setHacks((items) => [{ id: `${Date.now()}`, author: 'user_0x', problem: problemEntries[0]?.problem.id ?? '942A', text: hackText.trim(), votes: 1, status: 'Under review' }, ...items]); setHackText(''); setShowHackForm(false); }} className="w-full max-w-[460px] rounded-lg border border-[#323238] bg-[#18181b] p-5 modal-elevation"><div className="mb-4 flex justify-between"><h2 className="text-sm font-semibold">Propose a test case</h2><button type="button" onClick={() => setShowHackForm(false)} className="text-zinc-500">×</button></div><label className="text-xs text-zinc-400">Describe the case<textarea value={hackText} onChange={(event) => setHackText(event.target.value)} className="mt-2 h-28 w-full resize-none rounded border border-[#323238] bg-[#101013] p-3 text-sm text-zinc-200 outline-none focus:border-blue-500" /></label><div className="mt-4 flex justify-end"><Button variant="primary" type="submit">Send for review</Button></div></form></div>}
  </div>;

  if (isSubmissions) {
    const logs = localSubmissions.filter((submission) => contest.problemIds.includes(submission.problemId)).sort((a, b) => b.createdAt - a.createdAt);
    return <div className="mx-auto max-w-[1200px] px-5 py-7"><div className="mb-6"><h1 className="text-[22px] font-semibold tracking-tight text-zinc-100">Round submissions</h1></div><div className="overflow-hidden rounded-lg border border-[#242428] bg-[#111114]">{logs.length ? logs.map((submission) => <SubmissionRow key={submission.id} submission={submission} onClick={() => navigate(`/submissions?open=${submission.id}`)} />) : <div className="py-14 text-center text-sm text-zinc-500">No round submissions yet.</div>}</div></div>;
  }

  return <ContestDashboard contest={contest} entries={problemEntries} navigate={navigate} />;
}

function StandingsPage({ contest, problemEntries, users, filter, setFilter, search, setSearch, region, setRegion, virtualView, setVirtualView, liveUpdating, setLiveUpdating, openProblem }: {
  contest: (typeof contests)[number]; problemEntries: { problem: (typeof problems)[number]; letter: string; points: number }[];
  users: typeof standingsUsers; filter: StandingsFilter; setFilter: (filter: StandingsFilter) => void; search: string; setSearch: (value: string) => void;
  region: string; setRegion: (region: string) => void; virtualView: boolean; setVirtualView: React.Dispatch<React.SetStateAction<boolean>>;
  liveUpdating: boolean; setLiveUpdating: React.Dispatch<React.SetStateAction<boolean>>; tick: number; openProblem: (id: string) => void;
}) {
  const [sortBy, setSortBy] = useState<'rank' | 'score' | 'penalty'>('rank');
  const sortedUsers = sortBy === 'score' ? [...users].sort((a, b) => b.score - a.score) : sortBy === 'penalty' ? [...users].sort((a, b) => a.penalty - b.penalty) : users;
  const personalMatches = !search || 'user_0x'.includes(search.toLowerCase());
  return (
    <div className="flex h-[calc(100vh-48px)] min-h-[580px] flex-col overflow-hidden">
      <div className="flex min-h-[68px] shrink-0 items-center gap-2 overflow-x-auto border-b border-[#222226] px-5 py-3">
        {problemEntries.map(({ problem, letter, points }) => <button key={problem.id} onClick={() => openProblem(problem.id)} className="min-w-[110px] rounded-md border border-[#2a2a30] bg-[#141417] px-3 py-2 text-left transition hover:border-[#42424a] hover:bg-[#19191d]"><span className="block text-xs font-semibold text-zinc-200">{letter} <span className="font-mono font-normal text-zinc-400">({points})</span></span><span className="mt-0.5 block font-mono text-[10px] text-zinc-500">{problem.solves} solved</span></button>)}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <div className="inline-flex rounded-md border border-[#2c2c32] bg-[#18181b] p-0.5">{(['All', 'Virtual Ghost', 'Friends'] as StandingsFilter[]).map((item) => <button key={item} onClick={() => setFilter(item)} className={`rounded px-3 py-1.5 text-xs transition ${filter === item ? 'bg-[#2a2a2f] text-zinc-100' : 'text-zinc-500 hover:text-zinc-200'}`}>{item}</button>)}</div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search handle..." className="h-8 w-[180px] rounded-md border border-[#2a2a2e] bg-[#141417] pl-8 pr-3 text-xs text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-[#494950]" /></div>
          <select value={region} onChange={(event) => setRegion(event.target.value)} className="control h-8 rounded-md px-2.5 text-xs outline-none"><option>All regions</option><option>North America</option><option>Europe</option><option>Asia</option></select>
          <button onClick={() => setVirtualView((value) => !value)} className="control inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs">{virtualView ? 'Virtual' : 'Official'} <ChevronDown size={13} className="text-zinc-500" /></button>
          <button onClick={() => setLiveUpdating((value) => !value)} className="control flex h-8 items-center gap-2 rounded-md px-2.5 text-xs"><span className={`h-1.5 w-1.5 rounded-full ${liveUpdating ? 'bg-emerald-400' : 'bg-zinc-600'}`} />{liveUpdating ? 'Live · 5s' : 'Paused'}</button>
        </div>
      </div>
      <div className="thin-scrollbar mx-5 min-h-0 flex-1 overflow-auto rounded-lg border border-[#26262a] bg-[#111114]">
        <table className="w-full min-w-[940px] border-collapse text-xs">
          <thead className="sticky top-0 z-20 bg-[#151518] text-zinc-400"><tr className="h-10 border-b border-[#26262a]">
            <th className="w-[76px] px-3 text-center font-medium"><button onClick={() => setSortBy('rank')}>Rank</button></th><th className="min-w-[220px] px-3 text-left font-medium">Handle</th><th className="w-[120px] px-3 text-right font-medium"><button onClick={() => setSortBy('score')}>Score</button></th><th className="w-[110px] border-r border-[#26262a] px-3 text-right font-medium"><button onClick={() => setSortBy('penalty')}>Penalty</button></th>
            {problemEntries.map(({ letter }) => <th key={letter} className="w-[120px] border-r border-[#1e1e22] px-3 text-center font-medium last:border-r-0">{letter}</th>)}
          </tr></thead>
          <tbody>
            {personalMatches && <tr className="sticky top-10 z-10 h-[48px] border-b border-[#263241] bg-[#131d28] text-zinc-200"><td className="border-l-2 border-blue-400 px-3 text-center font-mono tabular-nums">142</td><td className="px-3"><Link to="/u/user_0x" className="font-mono font-medium text-blue-300 hover:text-blue-200">user_0x</Link><span className="ml-2 rounded bg-blue-500/15 px-1.5 py-0.5 text-[9px] text-blue-300">You</span></td><td className="px-3 text-right font-mono tabular-nums">{virtualView ? '1,450' : '1,100'}</td><td className="border-r border-[#263241] px-3 text-right font-mono tabular-nums">128′</td>{problemEntries.map((entry, index) => <td key={entry.letter} className="border-r border-[#1f2a37] px-3 text-center last:border-r-0"><ScoreCell value={index < 3 ? [14, 38, 72][index] : index === 3 ? -2 : 0} attempts={index} /></td>)}</tr>}
            {sortedUsers.map((user, index) => <tr key={user.handle} className="h-[46px] border-b border-[#1c1c20] text-zinc-300 transition-colors last:border-b-0 hover:bg-[#17171b]"><td className="px-3 text-center font-mono tabular-nums text-zinc-500">{index + 1}</td><td className="px-3"><span className="font-mono font-medium" style={{ color: user.color }}>{user.handle}</span></td><td className="px-3 text-right font-mono tabular-nums">{user.score.toLocaleString()}</td><td className="border-r border-[#222226] px-3 text-right font-mono tabular-nums text-zinc-400">{user.penalty}′</td>{problemEntries.map((entry, cell) => <td key={entry.letter} className="border-r border-[#1c1c20] px-3 text-center last:border-r-0"><ScoreCell value={user.solved[cell] ?? 0} attempts={index + cell} /></td>)}</tr>)}
            {sortedUsers.length === 0 && !personalMatches && <tr><td colSpan={9} className="py-14 text-center text-zinc-600">No handles match this search.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="flex h-10 shrink-0 items-center justify-center border-t border-[#1e1e22] px-5 text-[11px] text-zinc-500">Showing 1–{sortedUsers.length + (personalMatches ? 1 : 0)} of 12,402 contestants <span className="mx-2">·</span> Page 1 of 497 <span className="mx-2">·</span> {liveUpdating ? 'Auto-refreshing' : 'Paused'} <span className="mx-2">·</span> {contest.status === 'live' ? 'Live data' : 'Virtual data'}</div>
    </div>
  );
}

function ScoreCell({ value, attempts }: { value: number; attempts: number }) {
  if (value === 0) return <span className="text-zinc-700">·</span>;
  if (value < 0) return <span className="font-mono text-red-400">{value}</span>;
  const suffix = attempts % 4 === 1 ? '+1' : attempts % 4 === 2 ? '+2' : '+';
  return <span className="inline-flex flex-col items-center leading-tight"><span className="font-mono font-medium text-emerald-400">{suffix}</span><span className="mt-0.5 font-mono text-[10px] tabular-nums text-zinc-500">{value}′</span></span>;
}

function ContestProblems({ contest, entries, openProblem }: { contest: (typeof contests)[number]; entries: { problem: (typeof problems)[number]; letter: string; points: number }[]; openProblem: (id: string) => void }) {
  return <div className="mx-auto max-w-[1180px] px-5 py-8"><div className="mb-6"><h1 className="text-[22px] font-semibold tracking-tight text-zinc-100">Problems · Round #{contest.id}</h1></div><div className="contest-table divide-y divide-[#1e1e22] overflow-hidden rounded-lg border border-[#242428] bg-[#111114]">{entries.map(({ problem, letter, points }) => <button key={problem.id} onClick={() => openProblem(problem.id)} className="grid w-full grid-cols-[52px_80px_minmax(200px,1fr)_90px_100px_110px] items-center gap-3 px-4 py-4 text-left transition hover:bg-[#17171b]"><span className="font-mono text-xs text-zinc-500">{letter}</span><span className="font-mono text-sm text-zinc-300">{points}</span><span className="truncate text-sm font-medium text-zinc-200">{problem.title}</span><RatingText rating={problem.rating} className="text-xs font-medium" /><span className="font-mono text-xs text-zinc-500">{problem.acRate.toFixed(1)}% AC</span><span className="justify-self-end"><Button size="sm">Open <ArrowRight size={12} /></Button></span></button>)}</div></div>;
}

function ContestDashboard({ contest, entries, navigate }: { contest: (typeof contests)[number]; entries: { problem: (typeof problems)[number]; letter: string; points: number }[]; navigate: ReturnType<typeof useNavigate> }) {
  const isLive = contest.status === 'live';
  return <div className="mx-auto max-w-[1180px] px-5 py-8"><div className="mb-8 flex flex-wrap items-center justify-between gap-4"><div className="flex items-center gap-3"><h1 className="text-[22px] font-semibold tracking-tight text-zinc-100">{contest.title}</h1><span className={`rounded px-2 py-1 text-[10px] font-medium ${isLive ? 'bg-red-500/10 text-red-300' : 'bg-[#202024] text-zinc-400'}`}>{isLive ? 'LIVE' : contest.status.toUpperCase()}</span></div><Button variant="primary" onClick={() => navigate(`/contests/${contest.id}/standings`)}>Open standings <ArrowRight size={14} /></Button></div>
    <div className="mb-8 grid grid-cols-2 overflow-hidden rounded-lg border border-[#242428] bg-[#111114] sm:grid-cols-4">{[['Duration', contest.duration], ['Format', contest.format], ['Rated range', contest.ratedRange], ['Problems', String(entries.length)]].map(([label, value]) => <div key={label} className="border-r border-[#1e1e22] px-4 py-4 last:border-r-0"><div className="text-[11px] text-zinc-500">{label}</div><div className="mt-1 font-mono text-sm text-zinc-200">{value}</div></div>)}</div>
    <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold text-zinc-200">Problem set</h2><Link to={`/contests/${contest.id}/problems`} className="text-xs text-zinc-500 hover:text-zinc-200">View all</Link></div><div className="contest-table divide-y divide-[#1e1e22] overflow-hidden rounded-lg border border-[#242428] bg-[#111114]">{entries.map(({ problem, letter, points }) => <button key={problem.id} onClick={() => navigate(`/contests/${contest.id}/problems/${problem.id}`)} className="grid w-full grid-cols-[42px_minmax(200px,1fr)_100px_100px] items-center gap-3 px-4 py-3.5 text-left transition hover:bg-[#17171b]"><span className="font-mono text-xs text-zinc-500">{letter}</span><span className="text-sm font-medium text-zinc-200">{problem.title}</span><span className="font-mono text-xs text-zinc-400">{points} pts</span><span className="justify-self-end text-xs text-zinc-500">{problem.solves} solves</span></button>)}</div>
  </div>;
}

function SubmissionRow({ submission, onClick }: { submission: Submission; onClick: () => void }) {
  const problem = problems.find((entry) => entry.id === submission.problemId);
  return <button onClick={onClick} className="grid min-h-[48px] w-full grid-cols-[100px_1fr_100px_130px] items-center gap-3 border-b border-[#242428] px-4 text-left last:border-b-0 hover:bg-[#151518]"><span className="font-mono text-[11px] text-zinc-500">#{submission.id}</span><span className="truncate text-xs text-zinc-200">{submission.problemId} · {problem?.title}</span><VerdictBadge verdict={submission.verdict} compact /><span className="text-right text-[10px] text-zinc-600">{timeAgo(submission.createdAt)}</span></button>;
}
