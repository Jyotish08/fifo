import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Clipboard, ExternalLink, Loader2, RotateCcw, Search, X } from 'lucide-react';
import { problems } from '../data/seed';
import type { Language, SubmissionSummary, Verdict } from '../data/types';
import { stripLegacySeedSubmissions, useAppStore } from '../store/useAppStore';
import { Button, CodeViewer, Select, VerdictBadge, timeAgo } from '../components/primitives';
import { fetchSubmissionDetail, fetchSubmissions } from '../utils/api';

const verdictOptions: Verdict[] = ['Accepted', 'Wrong Answer', 'Time Limit Exceeded', 'Memory Limit Exceeded', 'Compilation Error'];
const languages: Language[] = ['C++20', 'Python 3', 'Rust', 'Java 21'];

export default function SubmissionsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const user = useAppStore((state) => state.user);
  const storedSubmissions = useAppStore((state) => state.submissions);
  const [remoteSubmissions, setRemoteSubmissions] = useState<SubmissionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [mineOnly, setMineOnly] = useState(() => searchParams.get('mine') === '1');
  const [verdict, setVerdict] = useState('All');
  const [language, setLanguage] = useState('All');
  const [problemId, setProblemId] = useState('All');
  const [query, setQuery] = useState('');
  const queryOpen = searchParams.get('open');

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetchSubmissions(user, { mine: mineOnly }).then((rows) => {
      if (!active) return;
      if (rows) setRemoteSubmissions(rows);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [user, mineOnly]);

  const allSubmissions = useMemo(() => {
    const byId = new Map<string, SubmissionSummary>();
    [...stripLegacySeedSubmissions(storedSubmissions), ...remoteSubmissions].forEach((submission) => {
      byId.set(submission.id, submission);
    });
    return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt);
  }, [storedSubmissions, remoteSubmissions]);

  const problemOptions = useMemo(() => {
    const ids = Array.from(new Set(allSubmissions.map((s) => s.problemId))).sort();
    return [{ value: 'All', label: 'All' }, ...ids.map((id) => ({ value: id, label: id }))];
  }, [allSubmissions]);

  const filtered = useMemo(
    () =>
      allSubmissions.filter((submission) => {
        const problem = problems.find((entry) => entry.id === submission.problemId);
        if (mineOnly && !submission.mine) return false;
        if (verdict !== 'All' && submission.verdict !== verdict) return false;
        if (language !== 'All' && submission.language !== language) return false;
        if (problemId !== 'All' && submission.problemId !== problemId) return false;
        if (
          query &&
          !`${submission.id} ${submission.user} ${submission.problemId} ${problem?.title ?? ''}`
            .toLowerCase()
            .includes(query.toLowerCase())
        )
          return false;
        return true;
      }),
    [allSubmissions, mineOnly, verdict, language, problemId, query],
  );

  const selected = queryOpen ? allSubmissions.find((submission) => submission.id === queryOpen) ?? null : null;

  useEffect(() => {
    if (!queryOpen) return;
    const submission = allSubmissions.find((item) => item.id === queryOpen);
    if (submission && !filtered.some((item) => item.id === submission.id)) {
      setMineOnly(false);
      setVerdict('All');
      setLanguage('All');
      setProblemId('All');
      setQuery('');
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
    <div className="flex h-[calc(100vh-48px)] min-h-[560px] overflow-hidden bg-[var(--canvas)]">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="px-6 pb-4 pt-8">
          <div className="flex items-baseline gap-3">
            <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--text)]">Submissions</h1>
            <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
              {loading ? '—' : `${filtered.length.toLocaleString()} run${filtered.length === 1 ? '' : 's'}`}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 border-y border-[var(--border)] bg-[var(--surface-0)] px-6 py-2.5">
          <div className="inline-flex h-8 items-center rounded-md border border-[var(--border)] bg-[var(--surface-1)] p-0.5">
            <button
              type="button"
              onClick={() => setMineOnly(false)}
              className={`h-7 rounded-[4px] px-2.5 text-[11.5px] font-medium transition ${
                !mineOnly
                  ? 'bg-[var(--surface-3)] text-[var(--text)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-prose)]'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setMineOnly(true)}
              className={`h-7 rounded-[4px] px-2.5 text-[11.5px] font-medium transition ${
                mineOnly
                  ? 'bg-[var(--surface-3)] text-[var(--text)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-prose)]'
              }`}
            >
              Mine
            </button>
          </div>
          <Select
            ariaLabel="Verdict filter"
            prefix="Verdict:"
            value={verdict}
            onChange={setVerdict}
            options={['All', ...verdictOptions]}
            minWidthClass="min-w-[140px]"
          />
          <Select
            ariaLabel="Language filter"
            prefix="Lang:"
            value={language}
            onChange={setLanguage}
            options={['All', ...languages]}
            minWidthClass="min-w-[116px]"
          />
          <Select
            ariaLabel="Problem filter"
            prefix="Problem:"
            value={problemId}
            onChange={setProblemId}
            options={problemOptions}
            minWidthClass="min-w-[126px]"
          />
          <div className="relative ml-auto">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search handle or ID…"
              className="h-8 w-[190px] rounded-md border border-[var(--border)] bg-[var(--surface-1)] pl-8 pr-2.5 text-xs text-[var(--text)] outline-none transition placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]"
            />
          </div>
        </div>

        <div className="thin-scrollbar min-h-0 flex-1 overflow-auto px-6 py-4">
          <div className="panel overflow-x-auto rounded-lg">
            <table className="w-full min-w-[720px] border-collapse text-xs">
              <thead className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--surface-0)] text-[var(--text-muted)]">
                <tr className="h-9 text-[10.5px] font-semibold uppercase tracking-[0.07em]">
                  <th className="px-4 text-left">Run ID</th>
                  <th className="px-4 text-left">When</th>
                  <th className="px-4 text-left">Problem</th>
                  <th className="px-4 text-left">Language</th>
                  <th className="px-4 text-left">Verdict</th>
                  <th className="px-4 text-right">Time</th>
                  <th className="px-4 text-right">Memory</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {!loading &&
                  filtered.map((submission) => {
                    const problem = problems.find((entry) => entry.id === submission.problemId);
                    return (
                      <tr
                        key={submission.id}
                        tabIndex={0}
                        aria-label={`Inspect submission ${submission.id}`}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            openSubmission(submission.id);
                          }
                        }}
                        onClick={() => openSubmission(submission.id)}
                        className={`h-[46px] cursor-pointer transition-colors hover:bg-[var(--surface-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
                          queryOpen === submission.id ? 'bg-[var(--accent-soft)]' : ''
                        }`}
                      >
                        <td className="px-4 font-mono text-[11.5px] tabular-nums text-[var(--text-muted)]">
                          {submission.id}
                        </td>
                        <td className="px-4 text-[var(--text-muted)]">{timeAgo(submission.createdAt)}</td>
                        <td className="px-4">
                          <span className="font-mono text-[var(--text-secondary)]">{submission.problemId}</span>
                          {problem?.title && <span className="ml-2 text-[var(--text-prose)]">{problem.title}</span>}
                        </td>
                        <td className="px-4 text-[var(--text-secondary)]">{submission.language}</td>
                        <td className="px-4">
                          <VerdictBadge verdict={submission.verdict} compact />
                        </td>
                        <td className="px-4 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                          {submission.verdict === 'Compilation Error' ? '—' : `${submission.timeMs} ms`}
                        </td>
                        <td className="px-4 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                          {submission.verdict === 'Compilation Error' || submission.memoryMb <= 0
                            ? '—'
                            : `${submission.memoryMb.toFixed(1)} MB`}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
            {loading && (
              <div className="divide-y divide-[var(--border-subtle)]">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="flex h-[46px] items-center gap-6 px-4">
                    <span className="skeleton h-3 w-16 rounded" />
                    <span className="skeleton h-3 w-14 rounded" />
                    <span className="skeleton h-3 w-36 rounded" />
                    <span className="skeleton h-3 w-16 rounded" />
                    <span className="skeleton h-4 w-16 rounded" />
                  </div>
                ))}
              </div>
            )}
            {!loading && filtered.length === 0 && (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <p className="text-sm font-medium text-[var(--text-prose)]">
                  {allSubmissions.length === 0 ? 'No submissions yet' : 'No matching submissions'}
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  {allSubmissions.length === 0
                    ? 'Open a problem and submit a solution to see your runs recorded here.'
                    : 'Try adjusting your filters or search query.'}
                </p>
                {allSubmissions.length === 0 && (
                  <Link to="/problems" className="mt-4">
                    <Button size="sm" variant="primary">Browse problems</Button>
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {selected && (
        <SubmissionDrawer
          submission={selected}
          onClose={closeSubmission}
          onOpenWorkspace={(code) =>
            navigate(`/problems/${encodeURIComponent(selected.problemId)}`, {
              state: { code, language: selected.language },
            })
          }
        />
      )}
    </div>
  );
}

function SubmissionDrawer({
  submission,
  onClose,
  onOpenWorkspace,
}: {
  submission: SubmissionSummary;
  onClose: () => void;
  onOpenWorkspace: (code: string) => void;
}) {
  const user = useAppStore((state) => state.user);
  const cachedCode = useAppStore((state) => state.submissionCodeById[submission.id]);
  const setSubmissionCode = useAppStore((state) => state.setSubmissionCode);
  const [compilerCopied, setCompilerCopied] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [loadError, setLoadError] = useState<{ id: string; message: string } | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const problem = problems.find((entry) => entry.id === submission.problemId);

  useEffect(() => {
    setCodeCopied(false);
    setCompilerCopied(false);
  }, [submission.id]);

  useEffect(() => {
    if (cachedCode !== undefined) {
      setLoadError((prev) => (prev && prev.id === submission.id ? null : prev));
      return;
    }

    const controller = new AbortController();
    let active = true;
    setLoadError((prev) => (prev && prev.id === submission.id ? null : prev));

    void fetchSubmissionDetail(user, submission.id, { signal: controller.signal })
      .then((detail) => {
        if (!active) return;
        if (detail) {
          setSubmissionCode(submission.id, detail.code);
        } else {
          setLoadError({
            id: submission.id,
            message: 'Source code for this submission could not be found.',
          });
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setLoadError({
          id: submission.id,
          message: error instanceof Error ? error.message : 'Failed to load submission code.',
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [submission.id, cachedCode, user, setSubmissionCode, retryToken]);

  const codeReady = cachedCode !== undefined;
  const activeError = loadError?.id === submission.id ? loadError.message : null;
  const copy = async () => {
    await navigator.clipboard?.writeText(submission.compiler);
    setCompilerCopied(true);
    window.setTimeout(() => setCompilerCopied(false), 1200);
  };
  const filename =
    submission.language === 'C++20'
      ? 'solution.cpp'
      : submission.language === 'Python 3'
        ? 'solution.py'
        : submission.language === 'Rust'
          ? 'solution.rs'
          : 'Main.java';

  return (
    <aside
      className="drawer-enter fixed bottom-0 right-0 top-12 z-30 flex w-full max-w-[460px] flex-col border-l border-[var(--border-strong)] bg-[var(--surface-1)] shadow-[-16px_0_48px_rgba(0,0,0,.45)] md:static md:top-auto md:z-auto md:border-l-[var(--border)] md:shadow-none"
      aria-label={`Submission ${submission.id} inspection drawer`}
    >
      <div className="flex items-start justify-between border-b border-[var(--border)] px-5 py-4">
        <div className="min-w-0">
          <h2 className="font-mono text-sm font-semibold text-[var(--text)]">Submission #{submission.id}</h2>
          <p className="mt-1 truncate text-xs text-[var(--text-muted)]">
            {submission.problemId}
            {problem?.title ? ` · ${problem.title}` : ''} · {timeAgo(submission.createdAt)}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="ml-3 rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
          aria-label="Close inspection drawer"
        >
          <X size={15} />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--border)] bg-[var(--surface-0)] px-5 py-2.5 text-[11px] text-[var(--text-muted)]">
        <span className="text-[var(--text-secondary)]">{submission.language}</span>
        <span className="text-[var(--border-strong)]">|</span>
        <span>
          Wall <b className="font-mono font-medium text-[var(--text)]">{submission.timeMs} ms</b>
        </span>
        {submission.memoryMb > 0 && (
          <>
            <span className="text-[var(--border-strong)]">|</span>
            <span>
              Mem <b className="font-mono font-medium text-[var(--text)]">{submission.memoryMb.toFixed(1)} MB</b>
            </span>
          </>
        )}
        <span className="ml-auto">
          <VerdictBadge verdict={submission.verdict} compact />
        </span>
      </div>
      <div className="space-y-3 px-5 pt-4">
        <button
          type="button"
          onClick={() => void copy()}
          className="control flex h-8 w-full items-center justify-between rounded-md px-3 text-left font-mono text-[11px]"
        >
          <span className="truncate">{submission.compiler}</span>
          {compilerCopied ? (
            <span className="ml-2 text-[10px] text-[var(--positive)]">Copied</span>
          ) : (
            <Clipboard size={12} className="ml-2 shrink-0 text-[var(--text-muted)]" />
          )}
        </button>
        {/* Honest summary telemetry — never fabricate per-test timings */}
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-md border border-[var(--border)] bg-[var(--surface-0)] px-3 py-2">
            <div className="text-[10px] uppercase tracking-[0.06em] text-[var(--text-muted)]">Samples</div>
            <div className="mt-0.5 font-mono text-xs tabular-nums text-[var(--text)]">
              {submission.testCount > 0 ? submission.testCount : '—'}
            </div>
          </div>
          <div className="rounded-md border border-[var(--border)] bg-[var(--surface-0)] px-3 py-2">
            <div className="text-[10px] uppercase tracking-[0.06em] text-[var(--text-muted)]">Failed case</div>
            <div className="mt-0.5 font-mono text-xs tabular-nums text-[var(--text)]">
              {submission.failedTest ? `#${submission.failedTest}` : 'None'}
            </div>
          </div>
          <div className="rounded-md border border-[var(--border)] bg-[var(--surface-0)] px-3 py-2">
            <div className="text-[10px] uppercase tracking-[0.06em] text-[var(--text-muted)]">Peak wall</div>
            <div className="mt-0.5 font-mono text-xs tabular-nums text-[var(--text)]">
              {submission.verdict === 'Compilation Error' ? '—' : `${submission.timeMs} ms`}
            </div>
          </div>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden px-5 pb-3 pt-4">
        <div className="flex h-full flex-col overflow-hidden rounded-lg border border-[var(--border)]">
          <div className="border-b border-[var(--border)] bg-[var(--surface-0)] px-3 py-1.5 font-mono text-[10.5px] text-[var(--text-muted)]">
            {filename}
          </div>
          {codeReady ? (
            <CodeViewer code={cachedCode} className="min-h-0 flex-1" />
          ) : activeError !== null ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 bg-[var(--canvas)] px-5 py-8 text-center">
              <p className="text-xs text-[var(--text-secondary)]">{activeError}</p>
              <Button
                size="sm"
                onClick={() => setRetryToken((count) => count + 1)}
                icon={<RotateCcw size={12} />}
              >
                Retry
              </Button>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 bg-[var(--canvas)] px-4 py-8 text-xs text-[var(--text-muted)]">
              <Loader2 size={16} className="animate-spin text-[var(--accent)]" aria-hidden="true" />
              <span>Loading source code…</span>
            </div>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 border-t border-[var(--border)] bg-[var(--surface-0)] p-4">
        <Button
          size="sm"
          variant="primary"
          disabled={!codeReady}
          onClick={() => {
            if (!codeReady) return;
            onOpenWorkspace(cachedCode);
          }}
          icon={<ExternalLink size={12} />}
        >
          Open in Workspace
        </Button>
        <Button
          size="sm"
          disabled={!codeReady}
          onClick={() => {
            if (!codeReady) return;
            void navigator.clipboard?.writeText(cachedCode);
            setCodeCopied(true);
            window.setTimeout(() => setCodeCopied(false), 1200);
          }}
          icon={<Clipboard size={12} />}
        >
          {codeCopied ? 'Copied' : 'Copy Code'}
        </Button>
      </div>
    </aside>
  );
}
