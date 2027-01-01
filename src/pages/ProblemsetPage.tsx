import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { problems as fallbackProblems } from '../data/seed';
import { useAppStore } from '../store/useAppStore';
import { Button, StatusIcon } from '../components/primitives';
import { fetchProblems, type RemoteProblemSummary } from '../utils/api';

type StatusFilter = 'All' | 'Solved' | 'Attempted' | 'Unseen';
const PAGE_SIZE = 50;

function formatLimit(ms: number): string {
  return ms % 1000 === 0 ? `${ms / 1000}s` : `${ms}ms`;
}

export default function ProblemsetPage() {
  const submissions = useAppStore((state) => state.submissions);
  const [status, setStatus] = useState<StatusFilter>('All');
  const [outputType, setOutputType] = useState('All');
  const [hideTags, setHideTags] = useState(false);
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [remoteItems, setRemoteItems] = useState<RemoteProblemSummary[] | null>(null);
  const [remoteTotal, setRemoteTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setPage(1);
      setQuery(queryInput.trim());
    }, 180);
    return () => window.clearTimeout(t);
  }, [queryInput]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetchProblems({ q: query, outputType, page, limit: PAGE_SIZE }).then((data) => {
      if (!active) return;
      if (data && data.total > 0) {
        setRemoteItems(data.items);
        setRemoteTotal(data.total);
      } else if (data && (query || outputType !== 'All')) {
        setRemoteItems([]);
        setRemoteTotal(0);
      } else {
        setRemoteItems(null);
        setRemoteTotal(0);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [query, outputType, page]);

  const usingRemote = remoteItems !== null;

  const sourceRows = useMemo<RemoteProblemSummary[]>(() => {
    if (usingRemote) return remoteItems;
    return fallbackProblems.map((p) => ({
      id: p.id,
      title: p.title,
      tags: p.tags,
      askingStyle: p.ioMode,
      outputType: 'exact',
      timeLimitMs: 2000,
      memoryLimitMb: 256,
      rating: p.rating,
      sourceBatch: 'seed',
    }));
  }, [usingRemote, remoteItems]);

  const statuses = useMemo(() => {
    const result = new Map<string, 'solved' | 'attempted' | 'unseen'>();
    sourceRows.forEach((problem) => {
      const mine = submissions.filter((submission) => submission.mine && submission.problemId === problem.id);
      result.set(
        problem.id,
        mine.some((submission) => submission.verdict === 'Accepted')
          ? 'solved'
          : mine.length
            ? 'attempted'
            : 'unseen',
      );
    });
    return result;
  }, [sourceRows, submissions]);

  const filtered = useMemo(() => {
    return sourceRows.filter((problem) => {
      const problemStatus = statuses.get(problem.id) ?? 'unseen';
      if (status === 'Solved' && problemStatus !== 'solved') return false;
      if (status === 'Attempted' && problemStatus !== 'attempted') return false;
      if (status === 'Unseen' && problemStatus !== 'unseen') return false;
      if (!usingRemote && query && !`${problem.id} ${problem.title} ${problem.tags.join(' ')}`.toLowerCase().includes(query.toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [sourceRows, statuses, status, usingRemote, query]);

  const totalCount = usingRemote ? remoteTotal : filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const rangeStart = totalCount === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(totalCount, (page - 1) * PAGE_SIZE + filtered.length);

  const clearFilters = () => {
    setStatus('All');
    setOutputType('All');
    setQueryInput('');
    setQuery('');
    setPage(1);
  };

  return (
    <div className="mx-auto w-full max-w-[1320px] px-5 pb-12 pt-8">
      <div className="mb-5 flex flex-wrap items-baseline gap-3">
        <h1 className="text-[22px] font-semibold tracking-tight text-zinc-100">Problemset</h1>
        <span className="font-mono text-xs tabular-nums text-zinc-500">
          {loading ? 'Loading...' : `${totalCount.toLocaleString()} ${usingRemote ? 'FIFO problems' : 'problems'}`}
        </span>
      </div>

      <section className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-[#242428] bg-[#131316] px-4 py-3" aria-label="Problem filters">
        <select aria-label="Status" value={status} onChange={(event) => setStatus(event.target.value as StatusFilter)} className="control h-8 min-w-[116px] rounded-md px-2.5 text-xs outline-none">
          {['All', 'Solved', 'Attempted', 'Unseen'].map((value) => <option key={value} value={value}>Status: {value}</option>)}
        </select>
        <select aria-label="Output type" value={outputType} onChange={(event) => { setOutputType(event.target.value); setPage(1); }} className="control h-8 min-w-[132px] rounded-md px-2.5 text-xs outline-none">
          {['All', 'exact', 'multi', 'yes_no', 'float'].map((value) => <option key={value} value={value}>Checker: {value}</option>)}
        </select>
        <button onClick={() => setHideTags((value) => !value)} className="flex items-center gap-2 text-xs text-zinc-400 transition hover:text-zinc-100" aria-pressed={hideTags}>
          <span className={`relative h-[18px] w-8 rounded-full border transition-colors ${hideTags ? 'border-emerald-500 bg-emerald-500/85' : 'border-[#414149] bg-[#252529]'}`}>
            <span className={`absolute left-[2px] top-[2px] h-3 w-3 rounded-full bg-zinc-100 transition-transform ${hideTags ? 'translate-x-[14px]' : 'translate-x-0'}`} />
          </span>
          Hide Tags
        </button>
        <div className="ml-auto flex items-center gap-3">
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-600" />
            <input value={queryInput} onChange={(event) => setQueryInput(event.target.value)} placeholder="Search ID or title..." className="h-8 w-[190px] rounded-md border border-[#2a2a2e] bg-[#18181b] pl-8 pr-2 text-xs text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-[#44444c]" />
          </div>
          <button onClick={clearFilters} className="text-xs text-zinc-500 transition hover:text-zinc-200">Clear filters</button>
        </div>
      </section>

      <div className="problemset-table overflow-x-auto rounded-lg border border-[#242428] bg-[#111114]">
        <div className="min-w-[640px]">
          <div className={`grid items-center border-b border-[#26262a] bg-[#151518] px-4 py-2.5 text-[11px] font-medium uppercase tracking-[.06em] text-zinc-500 ${hideTags ? 'grid-cols-[40px_112px_minmax(200px,1fr)_96px_116px]' : 'grid-cols-[40px_112px_minmax(200px,1fr)_minmax(160px,240px)_96px_116px]'}`}>
            <span aria-label="Status"><Check size={13} /></span>
            <span>ID</span>
            <span>Title</span>
            {!hideTags && <span>Context</span>}
            <span>Checker</span>
            <span className="text-right">Limits</span>
          </div>
          {loading ? (
            <div className="px-5 py-14 text-center text-sm text-zinc-500">Loading FIFO problemset...</div>
          ) : (
            filtered.map((problem) => {
              const problemStatus = statuses.get(problem.id) ?? 'unseen';
              return (
                <Link
                  key={problem.id}
                  to={`/problems/${encodeURIComponent(problem.id)}`}
                  className={`grid min-h-[46px] items-center border-b border-[#1e1e22] px-4 text-[13px] transition-colors last:border-b-0 hover:bg-[#17171b] ${hideTags ? 'grid-cols-[40px_112px_minmax(200px,1fr)_96px_116px]' : 'grid-cols-[40px_112px_minmax(200px,1fr)_minmax(160px,240px)_96px_116px]'}`}
                >
                  <span><StatusIcon status={problemStatus} /></span>
                  <span className="font-mono text-[12px] text-zinc-400">{problem.id}</span>
                  <span className="min-w-0 truncate pr-3 font-medium text-zinc-200">{problem.title}</span>
                  {!hideTags && (
                    <span className="flex min-w-0 gap-1.5 overflow-hidden pr-3">
                      {problem.tags.slice(0, 2).map((tag) => (
                        <span key={tag} className="truncate rounded bg-[#18181b] px-1.5 py-0.5 text-[10px] text-zinc-400">
                          {tag}
                        </span>
                      ))}
                    </span>
                  )}
                  <span className="font-mono text-[11px] text-zinc-400">{problem.outputType}</span>
                  <span className="text-right font-mono text-xs tabular-nums text-zinc-400">
                    {formatLimit(problem.timeLimitMs)} · <span className="text-zinc-500">{problem.memoryLimitMb}MB</span>
                  </span>
                </Link>
              );
            })
          )}
          {!loading && filtered.length === 0 && (
            <div className="px-5 py-14 text-center text-sm text-zinc-500">No problems match these filters.</div>
          )}
          <div className="flex min-h-11 items-center justify-between border-t border-[#222226] bg-[#131316] px-4 text-[11px] text-zinc-500">
            <span>Showing {rangeStart}–{rangeEnd} of {totalCount.toLocaleString()} problems</span>
            <div className="flex items-center gap-1">
              <Button size="sm" className="h-7" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} icon={<ChevronLeft size={12} />}>Previous</Button>
              <span className="px-2 font-mono text-zinc-300">{page} / {totalPages}</span>
              <Button size="sm" className="h-7" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>Next <ChevronRight size={12} /></Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
