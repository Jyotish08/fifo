import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { problems as fallbackProblems } from '../data/seed';
import { useAppStore } from '../store/useAppStore';
import { Button, CheckerBadge, Select, StatusIcon, Toggle } from '../components/primitives';
import { fetchProblems, type RemoteProblemSummary } from '../utils/api';

type StatusFilter = 'All' | 'Solved' | 'Attempted' | 'Unseen';
const PAGE_SIZE = 50;

const CHECKER_TYPES = new Set(['exact', 'multi', 'yes_no', 'yes/no', 'float', 'standard', 'function']);

function formatLimit(ms: number): string {
  return ms % 1000 === 0 ? `${ms / 1000}s` : `${ms}ms`;
}

/**
 * Extracts a clean, non-redundant setting label from raw problem tags,
 * stripping duplicated checker names and awkward mid-word truncations.
 */
function extractSetting(tags: string[], outputType: string): string {
  const normalizedType = (outputType || '').toLowerCase();
  const candidate = tags.find((tag) => {
    const clean = tag.trim().toLowerCase();
    return clean && clean !== normalizedType && !CHECKER_TYPES.has(clean);
  });
  if (!candidate) return '';
  const trimmed = candidate.trim();
  // Clean up truncated phrases from raw metadata (e.g. "Neighborhood Study Club Partnerships in ")
  const cleaned = trimmed.replace(/\s+(?:in|of|the|a|an|for|and|with|where|who|on|to|at|by)$/i, '').trim();
  if (cleaned.length <= 42) return cleaned;
  const slice = cleaned.slice(0, 42);
  const lastSpace = slice.lastIndexOf(' ');
  return `${(lastSpace > 20 ? slice.slice(0, lastSpace) : slice).trim()}…`;
}

export default function ProblemsetPage() {
  const submissions = useAppStore((state) => state.submissions);
  const [status, setStatus] = useState<StatusFilter>('All');
  const [outputType, setOutputType] = useState('All');
  const [showContext, setShowContext] = useState(false);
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
      if (
        !usingRemote &&
        query &&
        !`${problem.id} ${problem.title} ${problem.tags.join(' ')}`.toLowerCase().includes(query.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [sourceRows, statuses, status, usingRemote, query]);

  const totalCount = usingRemote ? remoteTotal : filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const rangeStart = totalCount === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(totalCount, (page - 1) * PAGE_SIZE + filtered.length);
  const hasActiveFilters = status !== 'All' || outputType !== 'All' || queryInput.trim() !== '';

  const clearFilters = () => {
    setStatus('All');
    setOutputType('All');
    setQueryInput('');
    setQuery('');
    setPage(1);
  };

  return (
    <div className="mx-auto w-full max-w-[1180px] px-5 pb-14 pt-9">
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--text)]">Problemset</h1>
          <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
            {loading ? '—' : `${totalCount.toLocaleString()} problems`}
          </span>
        </div>
      </div>

      {/* Unified toolbar with consistent 32px control rhythm */}
      <section
        className="panel mb-4 flex flex-wrap items-center gap-2.5 rounded-lg px-3 py-2.5"
        aria-label="Problem filters"
      >
        <Select
          ariaLabel="Status filter"
          prefix="Status:"
          value={status}
          onChange={(v) => setStatus(v as StatusFilter)}
          options={['All', 'Solved', 'Attempted', 'Unseen']}
          minWidthClass="min-w-[126px]"
        />
        <Select
          ariaLabel="Checker filter"
          prefix="Checker:"
          value={outputType}
          onChange={(v) => {
            setOutputType(v);
            setPage(1);
          }}
          options={[
            { value: 'All', label: 'All' },
            { value: 'exact', label: 'exact' },
            { value: 'multi', label: 'multi' },
            { value: 'yes_no', label: 'yes/no' },
            { value: 'float', label: 'float' },
          ]}
          minWidthClass="min-w-[132px]"
        />
        <div className="mx-1 hidden h-4 w-px bg-[var(--border)] sm:block" />
        <Toggle checked={showContext} onChange={setShowContext} label="Show setting" />

        <div className="ml-auto flex items-center gap-2">
          <div className="relative">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={queryInput}
              onChange={(event) => setQueryInput(event.target.value)}
              placeholder="Search ID or title..."
              className="h-8 w-[210px] rounded-md border border-[var(--border)] bg-[var(--surface-0)] pl-8 pr-7 text-xs text-[var(--text)] outline-none transition placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]"
            />
            {queryInput && (
              <button
                type="button"
                onClick={() => {
                  setQueryInput('');
                  setQuery('');
                  setPage(1);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text)]"
                aria-label="Clear search"
              >
                <X size={12} />
              </button>
            )}
          </div>
          {hasActiveFilters && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              Reset
            </Button>
          )}
        </div>
      </section>

      {/* Balanced, noise-free table with zero duplicate columns */}
      <div className="problemset-table panel overflow-x-auto rounded-lg">
        <div className="min-w-[600px]">
          <div className="grid grid-cols-[44px_108px_minmax(240px,1fr)_96px_124px] items-center border-b border-[var(--border)] bg-[var(--surface-0)] px-4 py-2.5 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[var(--text-muted)]">
            <span className="flex items-center" aria-label="Status">
              <Check size={12} />
            </span>
            <span>ID</span>
            <span>Title</span>
            <span>Checker</span>
            <span className="text-right">Limits</span>
          </div>

          {loading ? (
            <div className="divide-y divide-[var(--border-subtle)]">
              {Array.from({ length: 10 }).map((_, i) => (
                <div
                  key={i}
                  className="grid h-[48px] grid-cols-[44px_108px_minmax(240px,1fr)_96px_124px] items-center px-4"
                >
                  <span className="skeleton h-3 w-3 rounded-full" />
                  <span className="skeleton h-3 w-16 rounded" />
                  <span className="skeleton h-3.5 w-52 rounded" />
                  <span className="skeleton h-4 w-12 rounded" />
                  <span className="skeleton ml-auto h-3 w-16 rounded" />
                </div>
              ))}
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {filtered.map((problem) => {
                const problemStatus = statuses.get(problem.id) ?? 'unseen';
                const setting = showContext ? extractSetting(problem.tags, problem.outputType) : '';
                return (
                  <Link
                    key={problem.id}
                    to={`/problems/${encodeURIComponent(problem.id)}`}
                    className="group grid min-h-[48px] grid-cols-[44px_108px_minmax(240px,1fr)_96px_124px] items-center px-4 py-2.5 text-[13.5px] transition-colors hover:bg-[var(--surface-hover)]"
                  >
                    <span className="flex items-center">
                      <StatusIcon status={problemStatus} />
                    </span>
                    <span className="font-mono text-[12px] tabular-nums text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-prose)]">
                      {problem.id}
                    </span>
                    <span className="min-w-0 pr-4">
                      <span className="block truncate font-medium text-[var(--text)] transition-colors group-hover:text-white">
                        {problem.title}
                      </span>
                      {setting && (
                        <span className="mt-0.5 block truncate text-[11.5px] text-[var(--text-muted)]">
                          {setting}
                        </span>
                      )}
                    </span>
                    <span>
                      <CheckerBadge type={problem.outputType} />
                    </span>
                    <span className="text-right font-mono text-[12px] tabular-nums text-[var(--text-secondary)]">
                      {formatLimit(problem.timeLimitMs)}
                      <span className="mx-1.5 text-[var(--text-muted)]">·</span>
                      <span className="text-[var(--text-muted)]">{problem.memoryLimitMb}MB</span>
                    </span>
                  </Link>
                );
              })}
            </div>
          )}

          {!loading && filtered.length === 0 && (
            <div className="flex flex-col items-center justify-center px-5 py-16 text-center">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)]">
                <Search size={16} />
              </div>
              <p className="text-sm font-medium text-[var(--text-prose)]">No matching problems</p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">Try clearing filters or searching another FIFO ID.</p>
              {hasActiveFilters && (
                <Button size="sm" className="mt-4" onClick={clearFilters}>
                  Reset filters
                </Button>
              )}
            </div>
          )}

          <div className="flex min-h-11 items-center justify-between border-t border-[var(--border)] bg-[var(--surface-0)] px-4 text-[11.5px] text-[var(--text-muted)]">
            <span className="tabular-nums">
              Showing <span className="text-[var(--text-secondary)]">{rangeStart}–{rangeEnd}</span> of{' '}
              <span className="text-[var(--text-secondary)]">{totalCount.toLocaleString()}</span>
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                className="h-7 px-2 text-[11.5px]"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                icon={<ChevronLeft size={12} />}
              >
                Prev
              </Button>
              <span className="min-w-[54px] text-center font-mono text-[11.5px] tabular-nums text-[var(--text-secondary)]">
                {page} / {totalPages}
              </span>
              <Button
                size="sm"
                className="h-7 px-2 text-[11.5px]"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next <ChevronRight size={12} />
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
