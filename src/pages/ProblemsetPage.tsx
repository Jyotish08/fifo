import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronDown, Search } from 'lucide-react';
import { problems } from '../data/seed';
import { useAppStore } from '../store/useAppStore';
import { Button, RatingText, StatusIcon } from '../components/primitives';

type StatusFilter = 'All' | 'Solved' | 'Attempted' | 'Unseen';

export default function ProblemsetPage() {
  const submissions = useAppStore((state) => state.submissions);
  const [minimum, setMinimum] = useState('800');
  const [maximum, setMaximum] = useState('3500');
  const [status, setStatus] = useState<StatusFilter>('All');
  const [list, setList] = useState('All Problems');
  const [ioMode, setIoMode] = useState('All');
  const [hideTags, setHideTags] = useState(true);
  const [query, setQuery] = useState('');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const statuses = useMemo(() => {
    const result = new Map<string, 'solved' | 'attempted' | 'unseen'>();
    problems.forEach((problem) => {
      const mine = submissions.filter((submission) => submission.mine && submission.problemId === problem.id);
      result.set(problem.id, mine.some((submission) => submission.verdict === 'Accepted') ? 'solved' : mine.length ? 'attempted' : 'unseen');
    });
    return result;
  }, [submissions]);

  const filtered = useMemo(() => problems.filter((problem) => {
    const problemStatus = statuses.get(problem.id) ?? 'unseen';
    if (problem.rating < Number(minimum || 0) || problem.rating > Number(maximum || 10000)) return false;
    if (status === 'Solved' && problemStatus !== 'solved') return false;
    if (status === 'Attempted' && problemStatus !== 'attempted') return false;
    if (status === 'Unseen' && problemStatus !== 'unseen') return false;
    if (list === 'Round #942' && !['942A', '942B', '942C', '942D', '942E'].includes(problem.id)) return false;
    if (list === 'Fundamentals' && !['1001A', '1542B', '942A', '942B', '1985D'].includes(problem.id)) return false;
    if (list === 'Dynamic Programming' && !problem.tags.includes('Dynamic Programming')) return false;
    if (ioMode !== 'All' && problem.ioMode !== ioMode) return false;
    if (query && !`${problem.id} ${problem.title} ${problem.tags.join(' ')}`.toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  }).sort((a, b) => sortDirection === 'asc' ? a.rating - b.rating : b.rating - a.rating), [minimum, maximum, status, list, ioMode, query, sortDirection, statuses]);

  const clearFilters = () => {
    setMinimum('800'); setMaximum('3500'); setStatus('All'); setList('All Problems'); setIoMode('All'); setQuery('');
  };

  return (
    <div className="mx-auto w-full max-w-[1320px] px-5 pb-12 pt-8">
      <div className="mb-5 flex items-baseline gap-3">
        <h1 className="text-[22px] font-semibold tracking-tight text-zinc-100">Problemset</h1>
        <span className="font-mono text-xs tabular-nums text-zinc-500">{problems.length} problems</span>
      </div>

      <section className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-[#242428] bg-[#131316] px-4 py-3" aria-label="Problem filters">
        <div className="flex items-center gap-2 text-xs text-zinc-500">
          <span>Rating</span>
          <input aria-label="Minimum rating" type="number" value={minimum} onChange={(event) => setMinimum(event.target.value)} className="h-8 w-[72px] rounded-md border border-[#2c2c32] bg-[#18181b] px-2 font-mono text-xs text-zinc-200 outline-none focus:border-[#4b4b54]" />
          <span className="text-zinc-600">to</span>
          <input aria-label="Maximum rating" type="number" value={maximum} onChange={(event) => setMaximum(event.target.value)} className="h-8 w-[72px] rounded-md border border-[#2c2c32] bg-[#18181b] px-2 font-mono text-xs text-zinc-200 outline-none focus:border-[#4b4b54]" />
        </div>
        <select aria-label="Status" value={status} onChange={(event) => setStatus(event.target.value as StatusFilter)} className="control h-8 min-w-[116px] rounded-md px-2.5 text-xs outline-none">
          {['All', 'Solved', 'Attempted', 'Unseen'].map((value) => <option key={value} value={value}>Status: {value}</option>)}
        </select>
        <select aria-label="Curated list" value={list} onChange={(event) => setList(event.target.value)} className="control h-8 min-w-[152px] rounded-md px-2.5 text-xs outline-none">
          {['All Problems', 'Round #942', 'Fundamentals', 'Dynamic Programming'].map((value) => <option key={value}>{value}</option>)}
        </select>
        <select aria-label="I/O mode" value={ioMode} onChange={(event) => setIoMode(event.target.value)} className="control h-8 min-w-[112px] rounded-md px-2.5 text-xs outline-none">
          {['All', 'Standard', 'Function'].map((value) => <option key={value} value={value}>I/O: {value}</option>)}
        </select>
        <button onClick={() => setHideTags((value) => !value)} className="flex items-center gap-2 text-xs text-zinc-400 transition hover:text-zinc-100" aria-pressed={hideTags}>
          <span className={`relative h-[18px] w-8 rounded-full border transition-colors ${hideTags ? 'border-emerald-500 bg-emerald-500/85' : 'border-[#414149] bg-[#252529]'}`}><span className={`absolute left-[2px] top-[2px] h-3 w-3 rounded-full bg-zinc-100 transition-transform ${hideTags ? 'translate-x-[14px]' : 'translate-x-0'}`} /></span>
          Hide Tags
        </button>
        <div className="ml-auto flex items-center gap-3">
          <div className="relative hidden sm:block">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-600" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter..." className="h-8 w-[160px] rounded-md border border-[#2a2a2e] bg-[#18181b] pl-8 pr-2 text-xs text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-[#44444c]" />
          </div>
          <button onClick={clearFilters} className="text-xs text-zinc-500 transition hover:text-zinc-200">Clear filters</button>
        </div>
      </section>

      <div className="problemset-table overflow-hidden rounded-lg border border-[#242428] bg-[#111114]">
        <div className={`grid items-center border-b border-[#26262a] bg-[#151518] px-4 py-2.5 text-[11px] font-medium uppercase tracking-[.06em] text-zinc-500 ${hideTags ? 'grid-cols-[40px_88px_minmax(180px,1fr)_96px_124px]' : 'grid-cols-[40px_88px_minmax(180px,1fr)_minmax(160px,220px)_96px_124px]'}`}>
          <span aria-label="Status"><Check size={13} /></span><span>ID</span><span>Title</span>{!hideTags && <span>Tags</span>}
          <button className="flex items-center gap-1 text-left uppercase transition hover:text-zinc-200" onClick={() => setSortDirection((direction) => direction === 'asc' ? 'desc' : 'asc')}>Rating <ChevronDown size={12} className={sortDirection === 'desc' ? 'rotate-180' : ''} /></button>
          <span className="text-right">AC Rate</span>
        </div>
        {filtered.map((problem) => {
          const problemStatus = statuses.get(problem.id) ?? 'unseen';
          return (
            <Link key={problem.id} to={`/problems/${problem.id}`} className={`grid min-h-[46px] items-center border-b border-[#1e1e22] px-4 text-[13px] transition-colors last:border-b-0 hover:bg-[#17171b] ${hideTags ? 'grid-cols-[40px_88px_minmax(180px,1fr)_96px_124px]' : 'grid-cols-[40px_88px_minmax(180px,1fr)_minmax(160px,220px)_96px_124px]'}`}>
              <span><StatusIcon status={problemStatus} /></span>
              <span className="font-mono text-[12px] text-zinc-400">{problem.id}</span>
              <span className="min-w-0 truncate font-medium text-zinc-200">{problem.title}</span>
              {!hideTags && <span className="flex min-w-0 gap-1.5 overflow-hidden">{problem.tags.slice(0, 2).map((tag) => <span key={tag} className="truncate rounded bg-[#18181b] px-1.5 py-0.5 text-[10px] text-zinc-400">{tag}</span>)}</span>}
              <span><RatingText rating={problem.rating} className="text-xs font-medium" /></span>
              <span className="text-right font-mono text-xs tabular-nums text-zinc-400">{problem.acRate.toFixed(1)}% <span className="text-zinc-600">({problem.solves})</span></span>
            </Link>
          );
        })}
        {filtered.length === 0 && <div className="px-5 py-14 text-center text-sm text-zinc-500">No problems match these filters.</div>}
        <div className="flex min-h-11 items-center justify-between border-t border-[#222226] bg-[#131316] px-4 text-[11px] text-zinc-500">
          <span>Showing 1–{filtered.length} of {problems.length} problems</span>
          <div className="flex items-center gap-1"><Button size="sm" className="h-7" disabled>Previous</Button><span className="px-2 font-mono text-zinc-300">1</span><Button size="sm" className="h-7" disabled>Next</Button></div>
        </div>
      </div>
    </div>
  );
}
