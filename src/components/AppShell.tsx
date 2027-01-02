import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronLeft, ChevronRight, Clock3, Loader2, Play, Search, Send } from 'lucide-react';
import { contests, problems } from '../data/seed';
import type { Problem } from '../data/types';
import { useAppStore, type VerdictMode } from '../store/useAppStore';
import { Avatar, Button, CheckerBadge, Logo, Popover, RatingText, Select, Toggle } from './primitives';
import { CommandPalette } from './CommandPalette';
import { GoogleSignInButton } from './GoogleSignInButton';
import {
  fetchProblemDetail,
  getCachedProblemDetail,
  prefetchProblemDetail,
  type RemoteProblemDetail,
} from '../utils/api';
import { buildWorkspaceProblemPath, matchWorkspaceRoute } from '../utils/workspaceRoute';

export type WorkspaceProblem = Problem & {
  timeLimitMs?: number;
  memoryLimitMb?: number;
  outputType?: string;
  prevId?: string | null;
  nextId?: string | null;
};

export interface OutletContextValue {
  focusMode: boolean;
  setFocusMode: (enabled: boolean) => void;
  problemId: string | null;
  contestId: string | null;
  problem: WorkspaceProblem | null;
  remoteProblem: WorkspaceProblem | null;
  seedProblem: Problem | null;
  problemLoading: boolean;
  problemError: string | null;
}

function toWorkspaceProblem(detail: RemoteProblemDetail): WorkspaceProblem {
  return {
    id: detail.id,
    title: detail.title,
    rating: detail.rating || 0,
    acRate: 0,
    solves: detail.sourceBatch || 'FIFO',
    tags: detail.tags,
    ioMode: 'Standard',
    statement: detail.statement,
    input: detail.inputFormat,
    output: detail.outputFormat,
    constraints: detail.constraints,
    samples: detail.samples.length ? detail.samples : [],
    hints: [],
    threads: [],
    timeLimitMs: detail.timeLimitMs,
    memoryLimitMb: detail.memoryLimitMb,
    outputType: detail.outputType,
    prevId: detail.prevId ?? null,
    nextId: detail.nextId ?? null,
  };
}

const dispatchAction = (name: string) => window.dispatchEvent(new CustomEvent(`codebase:${name}`));

function SearchTrigger({ onOpen, workspace = false }: { onOpen: () => void; workspace?: boolean }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onOpen();
      }}
      className={`flex h-8 cursor-pointer items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--surface-1)] px-2.5 text-xs text-[var(--text-muted)] transition hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)] hover:text-[var(--text-prose)] ${
        workspace ? 'w-8 justify-center px-0' : 'w-[216px]'
      }`}
      aria-label="Open command palette"
    >
      <Search size={13} />
      {!workspace && (
        <>
          <span className="flex-1 truncate text-left">Search problems…</span>
          <kbd className="rounded-[4px] border border-[var(--border)] bg-[var(--surface-2)] px-1.5 py-[1px] font-mono text-[10px] text-[var(--text-secondary)]">
            ⌘K
          </kbd>
        </>
      )}
    </button>
  );
}

function StandardHeader({ onOpen }: { onOpen: () => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const routes = [
    { label: 'Problems', to: '/problems', active: location.pathname.startsWith('/problems') },
    { label: 'Contests', to: '/contests', active: location.pathname.startsWith('/contests') },
    { label: 'Submissions', to: '/submissions', active: location.pathname.startsWith('/submissions') },
    { label: 'Profile', to: '/u/user_0x', active: location.pathname.startsWith('/u/') },
  ];
  return (
    <header className="standard-header sticky top-0 z-40 flex h-12 items-stretch border-b border-[var(--border)] bg-[var(--surface-0)] px-5">
      <Link to="/problems" className="mr-7 flex shrink-0 items-center">
        <Logo />
      </Link>
      <nav className="standard-nav flex h-full min-w-0 items-stretch gap-1" aria-label="Main navigation">
        {routes.map((route) => (
          <Link
            key={route.to}
            to={route.to}
            className={`relative flex items-center px-3 text-[13px] font-medium transition-colors ${
              route.active
                ? 'text-[var(--text)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-prose)]'
            }`}
          >
            {route.label}
            {route.active && (
              <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-[var(--accent)]" />
            )}
          </Link>
        ))}
      </nav>
      <div className="mobile-nav self-center">
        <Select
          ariaLabel="Navigate"
          value={routes.find((route) => route.active)?.to ?? '/problems'}
          onChange={(to) => navigate(to)}
          options={routes.map((r) => ({ value: r.to, label: r.label }))}
          minWidthClass="min-w-[118px]"
        />
      </div>
      <div className="ml-auto flex items-center gap-2.5">
        <div className="standard-search">
          <SearchTrigger onOpen={onOpen} />
        </div>
        <GoogleSignInButton />
      </div>
    </header>
  );
}

function WorkspaceTimer({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
}) {
  const [remaining, setRemaining] = useState(18 * 60 + 42);
  const [timerPaused, setTimerPaused] = useState(false);
  const [timerHidden, setTimerHidden] = useState(false);

  useEffect(() => {
    if (timerPaused || timerHidden) return;
    const interval = window.setInterval(() => setRemaining((time) => Math.max(0, time - 1)), 1000);
    return () => window.clearInterval(interval);
  }, [timerPaused, timerHidden]);

  const timer = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;

  return (
    <Popover
      open={open}
      onOpenChange={onOpenChange}
      triggerAriaLabel="Timer controls"
      triggerClassName="inline-flex h-8 items-center gap-1.5 rounded-md px-2 font-mono text-[12px] tabular-nums text-[var(--text-secondary)] transition hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
      contentClassName="w-40"
      trigger={
        <>
          <Clock3 size={13} />
          {timerHidden ? (
            <span className="sr-only">Timer hidden</span>
          ) : (
            <span className="timer-label">{timer}</span>
          )}
        </>
      }
    >
      <button
        type="button"
        role="menuitem"
        onClick={() => setTimerPaused((value) => !value)}
        className="w-full rounded-[5px] px-2.5 py-1.5 text-left text-xs text-[var(--text-prose)] hover:bg-[#252833] hover:text-[var(--text)]"
      >
        {timerPaused ? 'Resume timer' : 'Pause timer'}
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          setRemaining(18 * 60 + 42);
          setTimerPaused(false);
        }}
        className="w-full rounded-[5px] px-2.5 py-1.5 text-left text-xs text-[var(--text-prose)] hover:bg-[#252833] hover:text-[var(--text)]"
      >
        Reset to 18:42
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          setTimerHidden((value) => !value);
          onOpenChange(false);
        }}
        className="w-full rounded-[5px] px-2.5 py-1.5 text-left text-xs text-[var(--text-secondary)] hover:bg-[#252833] hover:text-[var(--text)]"
      >
        {timerHidden ? 'Show timer' : 'Hide timer'}
      </button>
    </Popover>
  );
}

function WorkspaceHeader({
  onOpen,
  focusMode,
  setFocusMode,
  problemId,
  contestId,
  problem,
  remoteProblem,
  seedProblem,
}: {
  onOpen: () => void;
  focusMode: boolean;
  setFocusMode: (enabled: boolean) => void;
  problemId: string;
  contestId: string | null;
  problem: WorkspaceProblem | null;
  remoteProblem: WorkspaceProblem | null;
  seedProblem: Problem | null;
}) {
  const user = useAppStore((s) => s.user);
  const problemTitle = problem?.title ?? '';
  const problemRating = problem?.rating ?? 0;
  const contest = contestId ? contests.find((entry) => entry.id === contestId) ?? null : null;
  const contestIndex = contest ? contest.problemIds.indexOf(problemId) : -1;
  const seedIndex = seedProblem ? problems.findIndex((entry) => entry.id === seedProblem.id) : -1;

  const prevProblemId =
    contest && contestIndex >= 0
      ? contestIndex > 0
        ? contest.problemIds[contestIndex - 1]
        : null
      : remoteProblem && remoteProblem.prevId !== undefined
        ? remoteProblem.prevId
        : seedProblem
          ? seedIndex > 0
            ? problems[seedIndex - 1].id
            : null
          : null;

  const nextProblemId =
    contest && contestIndex >= 0
      ? contestIndex < contest.problemIds.length - 1
        ? contest.problemIds[contestIndex + 1]
        : null
      : remoteProblem && remoteProblem.nextId !== undefined
        ? remoteProblem.nextId
        : seedProblem
          ? seedIndex >= 0 && seedIndex < problems.length - 1
            ? problems[seedIndex + 1].id
            : null
          : null;

  const breadcrumbHref = contestId ? `/contests/${encodeURIComponent(contestId)}` : '/problems';
  const breadcrumbLabel = contestId ? `Round #${contestId}` : 'Problems';
  const [activePopover, setActivePopover] = useState<'timer' | 'mode' | null>(null);
  const mode = useAppStore((state) => state.preferences.verdictMode);
  const setMode = useAppStore((state) => state.setVerdictMode);
  const executionStatus = useAppStore((state) => state.workspaceExecution.status);
  const isBusy = executionStatus !== 'idle';
  const isRunning = executionStatus === 'running';
  const isSubmitting = executionStatus === 'submitting';

  useEffect(() => {
    if (isBusy && activePopover === 'mode') {
      setActivePopover(null);
    }
  }, [isBusy, activePopover]);

  const chooseMode = (nextMode: VerdictMode) => {
    setMode(nextMode);
    setActivePopover(null);
  };

  return (
    <header className="workspace-header sticky top-0 z-40 flex h-12 items-center border-b border-[var(--border)] bg-[var(--surface-0)] px-4">
      <Link to="/problems" className="mr-3.5 flex shrink-0 items-center">
        <Logo compact />
      </Link>
      <span className="mr-1.5 h-4 w-px shrink-0 bg-[var(--border)] sm:mr-3.5" />
      <div className="workspace-breadcrumb flex min-w-0 items-center gap-1.5 overflow-hidden text-[12px] sm:gap-2">
        <Link to={breadcrumbHref} className="hidden shrink-0 text-[var(--text-muted)] transition hover:text-[var(--text)] sm:inline">
          {breadcrumbLabel}
        </Link>
        <div className="hidden shrink-0 items-center gap-0.5 sm:flex">
          {prevProblemId ? (
            <Link
              to={buildWorkspaceProblemPath(prevProblemId, contestId)}
              className="flex h-6 w-6 items-center justify-center rounded border border-[var(--border)] bg-[var(--surface-1)] text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
              aria-label={`Previous problem ${prevProblemId}`}
            >
              <ChevronLeft size={13} />
            </Link>
          ) : (
            <span
              className="flex h-6 w-6 items-center justify-center rounded border border-[var(--border-subtle)] text-[var(--text-muted)]/40"
              aria-disabled="true"
            >
              <ChevronLeft size={13} />
            </span>
          )}
          {nextProblemId ? (
            <Link
              to={buildWorkspaceProblemPath(nextProblemId, contestId)}
              className="flex h-6 w-6 items-center justify-center rounded border border-[var(--border)] bg-[var(--surface-1)] text-[var(--text-secondary)] transition hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
              aria-label={`Next problem ${nextProblemId}`}
            >
              <ChevronRight size={13} />
            </Link>
          ) : (
            <span
              className="flex h-6 w-6 items-center justify-center rounded border border-[var(--border-subtle)] text-[var(--text-muted)]/40"
              aria-disabled="true"
            >
              <ChevronRight size={13} />
            </span>
          )}
        </div>
        <span className="hidden text-[var(--text-muted)]/60 sm:inline">/</span>
        <span className="flex min-w-0 items-center font-medium text-[var(--text)]">
          <span className="shrink-0 font-mono text-[11.5px] text-[var(--text-secondary)]">{problemId}</span>
          {problemTitle && <span className="ml-1.5 truncate sm:ml-2">{problemTitle}</span>}
        </span>
        {problemRating > 0 ? (
          <span className="hidden shrink-0 rounded bg-[var(--surface-2)] px-1.5 py-0.5 text-[10.5px] font-medium sm:inline">
            <RatingText rating={problemRating} />
          </span>
        ) : remoteProblem?.outputType ? (
          <span className="hidden shrink-0 sm:inline-flex">
            <CheckerBadge type={remoteProblem.outputType} />
          </span>
        ) : null}
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1.5 lg:gap-2">
        <WorkspaceTimer
          open={activePopover === 'timer'}
          onOpenChange={(next) =>
            setActivePopover((curr) => (next ? 'timer' : curr === 'timer' ? null : curr))
          }
        />

        <div className="hidden md:flex">
          <Toggle checked={focusMode} onChange={setFocusMode} label="Focus" />
        </div>

        <span className="mx-0.5 hidden h-4 w-px bg-[var(--border)] sm:block" />

        <Button
          size="sm"
          disabled={isBusy}
          aria-busy={isRunning}
          onClick={() => {
            if (!isBusy) dispatchAction('run');
          }}
          icon={
            isRunning ? (
              <Loader2 size={11} className="animate-spin" aria-hidden="true" />
            ) : (
              <Play size={11} aria-hidden="true" />
            )
          }
          aria-label="Run tests"
        >
          Run
        </Button>

        <div className="relative flex h-8">
          <Button
            size="sm"
            variant="primary"
            className="rounded-r-none"
            disabled={isBusy}
            aria-busy={isSubmitting}
            onClick={() => {
              if (!isBusy) dispatchAction('submit');
            }}
            icon={
              isSubmitting ? (
                <Loader2 size={11} className="animate-spin" aria-hidden="true" />
              ) : (
                <Send size={11} aria-hidden="true" />
              )
            }
            aria-label="Submit solution"
          >
            Submit
          </Button>
          <Popover
            open={activePopover === 'mode'}
            onOpenChange={(next) =>
              setActivePopover((curr) => (next ? 'mode' : curr === 'mode' ? null : curr))
            }
            triggerDisabled={isBusy}
            triggerAriaLabel="Choose submit mode"
            className="flex h-8"
            triggerClassName="primary flex h-8 items-center rounded-l-none rounded-r-md border-l border-white/20 px-1.5 disabled:cursor-not-allowed disabled:opacity-45"
            contentClassName="w-44"
            trigger={<ChevronDown size={12} />}
          >
            {(['Practice Assist', 'Contest Strict'] as VerdictMode[]).map((item) => (
              <button
                key={item}
                type="button"
                role="menuitem"
                onClick={() => chooseMode(item)}
                className={`flex w-full items-center justify-between rounded-[5px] px-2.5 py-1.5 text-left text-xs transition ${
                  mode === item
                    ? 'bg-[#1f2f4d] font-medium text-[#9ec2ff]'
                    : 'text-[var(--text-prose)] hover:bg-[#252833] hover:text-[var(--text)]'
                }`}
              >
                {item}
                {mode === item && <span className="text-[var(--accent)]">✓</span>}
              </button>
            ))}
          </Popover>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onOpen();
          }}
          className="hidden h-8 w-8 items-center justify-center rounded-md text-[var(--text-muted)] transition hover:bg-[var(--surface-2)] hover:text-[var(--text)] lg:inline-flex"
          aria-label="Search"
        >
          <Search size={13} />
        </button>

        <Link to="/u/user_0x" title={user?.email ?? 'Profile'}>
          <Avatar size="sm" src={user?.picture} name={user?.name} />
        </Link>
      </div>
    </header>
  );
}

function AppShell({
  onOpenPalette,
  focusMode,
  setFocusMode,
  problemId,
  contestId,
  problem,
  remoteProblem,
  seedProblem,
}: {
  onOpenPalette: () => void;
  focusMode: boolean;
  setFocusMode: (enabled: boolean) => void;
  problemId: string | null;
  contestId: string | null;
  problem: WorkspaceProblem | null;
  remoteProblem: WorkspaceProblem | null;
  seedProblem: Problem | null;
}) {
  if (problemId) {
    return (
      <WorkspaceHeader
        onOpen={onOpenPalette}
        focusMode={focusMode}
        setFocusMode={setFocusMode}
        problemId={problemId}
        contestId={contestId}
        problem={problem}
        remoteProblem={remoteProblem}
        seedProblem={seedProblem}
      />
    );
  }
  return <StandardHeader onOpen={onOpenPalette} />;
}

export function AppLayout() {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const workspaceMatch = useMemo(
    () => matchWorkspaceRoute(location.pathname),
    [location.pathname],
  );
  const activeProblemId = workspaceMatch?.problemId ?? null;
  const activeContestId = workspaceMatch?.contestId ?? null;
  const seedProblem = useMemo(
    () => (activeProblemId ? problems.find((entry) => entry.id === activeProblemId) ?? null : null),
    [activeProblemId],
  );

  const cachedDetail = useMemo(
    () => (activeProblemId ? getCachedProblemDetail(activeProblemId) : null),
    [activeProblemId],
  );
  const cachedRemoteProblem = useMemo(
    () => (cachedDetail ? toWorkspaceProblem(cachedDetail) : null),
    [cachedDetail],
  );

  const [fetchState, setFetchState] = useState<{
    problemId: string | null;
    remoteProblem: WorkspaceProblem | null;
    loading: boolean;
    error: string | null;
  }>(() => ({
    problemId: activeProblemId,
    remoteProblem: cachedRemoteProblem,
    loading: activeProblemId ? !cachedRemoteProblem && !seedProblem : false,
    error: null,
  }));
  const requestSeqRef = useRef(0);

  useEffect(() => {
    const seq = ++requestSeqRef.current;
    if (!activeProblemId) {
      setFetchState({
        problemId: null,
        remoteProblem: null,
        loading: false,
        error: null,
      });
      return;
    }

    const prefetchNeighbors = (detail: RemoteProblemDetail | null) => {
      if (activeContestId) {
        const contest = contests.find((entry) => entry.id === activeContestId) ?? null;
        const contestIndex = contest ? contest.problemIds.indexOf(activeProblemId) : -1;
        if (contest && contestIndex >= 0) {
          if (contestIndex > 0) prefetchProblemDetail(contest.problemIds[contestIndex - 1]);
          if (contestIndex < contest.problemIds.length - 1) {
            prefetchProblemDetail(contest.problemIds[contestIndex + 1]);
          }
          return;
        }
      }
      if (detail?.prevId) prefetchProblemDetail(detail.prevId);
      if (detail?.nextId) prefetchProblemDetail(detail.nextId);
    };

    const cached = getCachedProblemDetail(activeProblemId);
    if (cached) {
      setFetchState({
        problemId: activeProblemId,
        remoteProblem: toWorkspaceProblem(cached),
        loading: false,
        error: null,
      });
      prefetchNeighbors(cached);
      return;
    }

    const controller = new AbortController();
    setFetchState({
      problemId: activeProblemId,
      remoteProblem: null,
      loading: !seedProblem,
      error: null,
    });

    void fetchProblemDetail(activeProblemId, { signal: controller.signal })
      .then((detail) => {
        if (controller.signal.aborted || requestSeqRef.current !== seq) return;
        setFetchState({
          problemId: activeProblemId,
          remoteProblem: detail ? toWorkspaceProblem(detail) : null,
          loading: false,
          error: null,
        });
        prefetchNeighbors(detail);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || requestSeqRef.current !== seq) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const message = err instanceof Error ? err.message : 'Failed to load problem.';
        setFetchState({
          problemId: activeProblemId,
          remoteProblem: null,
          loading: false,
          error: message,
        });
      });

    return () => {
      controller.abort();
    };
  }, [activeProblemId, activeContestId, seedProblem]);

  const isCurrentProblemState = fetchState.problemId === activeProblemId;
  const remoteProblem = activeProblemId
    ? isCurrentProblemState
      ? fetchState.remoteProblem
      : cachedRemoteProblem
    : null;
  const problemLoading = activeProblemId
    ? isCurrentProblemState
      ? fetchState.loading
      : !cachedRemoteProblem && !seedProblem
    : false;
  const problemError = activeProblemId && isCurrentProblemState ? fetchState.error : null;
  const activeProblem: WorkspaceProblem | null = remoteProblem ?? seedProblem;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const command = event.metaKey || event.ctrlKey;
      if (command && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (command && event.shiftKey && event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        if (useAppStore.getState().workspaceExecution.status === 'idle') {
          dispatchAction('submit');
        }
        return;
      }
      if (command && event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        if (useAppStore.getState().workspaceExecution.status === 'idle') {
          dispatchAction('run');
        }
        return;
      }
      if (command && event.key === '\\') {
        event.preventDefault();
        setFocusMode((value) => !value);
        return;
      }
      const activeElement = document.activeElement;
      const textField =
        !!target.closest?.('input, textarea, select, [contenteditable="true"], .cm-editor') ||
        !!activeElement?.closest('.cm-editor');
      if (
        !textField &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        event.key.toLowerCase() === 's' &&
        activeContestId
      ) {
        event.preventDefault();
        navigate(`/contests/${encodeURIComponent(activeContestId)}/standings`);
      }
    };
    const onFocusToggle = () => setFocusMode((value) => !value);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('codebase:focus-toggle', onFocusToggle);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('codebase:focus-toggle', onFocusToggle);
    };
  }, [activeContestId, navigate]);

  const outletContext: OutletContextValue = {
    focusMode,
    setFocusMode,
    problemId: activeProblemId,
    contestId: activeContestId,
    problem: activeProblem,
    remoteProblem,
    seedProblem,
    problemLoading,
    problemError,
  };

  return (
    <>
      <AppShell
        onOpenPalette={() => setPaletteOpen(true)}
        focusMode={focusMode}
        setFocusMode={setFocusMode}
        problemId={activeProblemId}
        contestId={activeContestId}
        problem={activeProblem}
        remoteProblem={remoteProblem}
        seedProblem={seedProblem}
      />
      <main className="min-h-[calc(100vh-48px)]">
        <Outlet context={outletContext} />
      </main>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </>
  );
}
