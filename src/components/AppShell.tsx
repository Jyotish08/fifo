import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronLeft, ChevronRight, Clock3, Loader2, Play, Search, Send } from 'lucide-react';
import { problems } from '../data/seed';
import { useAppStore, type VerdictMode } from '../store/useAppStore';
import { Avatar, Button, CheckerBadge, Logo, Popover, RatingText, Select, Toggle } from './primitives';
import { CommandPalette } from './CommandPalette';
import { GoogleSignInButton } from './GoogleSignInButton';
import { fetchProblemDetail } from '../utils/api';

export interface OutletContextValue {
  focusMode: boolean;
  setFocusMode: (enabled: boolean) => void;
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

function WorkspaceHeader({
  onOpen,
  focusMode,
  setFocusMode,
}: {
  onOpen: () => void;
  focusMode: boolean;
  setFocusMode: (enabled: boolean) => void;
}) {
  const location = useLocation();
  const user = useAppStore((s) => s.user);
  const id = decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1) ?? 'FIFO-0001');
  const seedMatch = problems.find((entry) => entry.id === id);
  const [remoteMeta, setRemoteMeta] = useState<{
    id: string;
    title: string;
    outputType?: string;
    rating?: number;
    prevId?: string | null;
    nextId?: string | null;
  } | null>(null);

  useEffect(() => {
    if (seedMatch) {
      setRemoteMeta(null);
      return;
    }
    let active = true;
    void fetchProblemDetail(id).then((detail) => {
      if (!active) return;
      if (detail) {
        setRemoteMeta({
          id: detail.id,
          title: detail.title,
          outputType: detail.outputType,
          rating: detail.rating,
          prevId: detail.prevId ?? null,
          nextId: detail.nextId ?? null,
        });
      } else {
        setRemoteMeta(null);
      }
    });
    return () => {
      active = false;
    };
  }, [id, seedMatch]);

  const problemTitle = seedMatch?.title ?? remoteMeta?.title ?? '';
  const problemRating = seedMatch?.rating ?? remoteMeta?.rating ?? 0;
  const seedIndex = seedMatch ? problems.findIndex((entry) => entry.id === seedMatch.id) : -1;
  const prevProblemId = seedMatch
    ? (seedIndex > 0 ? problems[seedIndex - 1].id : null)
    : (remoteMeta?.prevId ?? null);
  const nextProblemId = seedMatch
    ? (seedIndex >= 0 && seedIndex < problems.length - 1 ? problems[seedIndex + 1].id : null)
    : (remoteMeta?.nextId ?? null);
  const [remaining, setRemaining] = useState(18 * 60 + 42);
  const [activePopover, setActivePopover] = useState<'timer' | 'mode' | null>(null);
  const [timerPaused, setTimerPaused] = useState(false);
  const [timerHidden, setTimerHidden] = useState(false);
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

  useEffect(() => {
    if (timerPaused || timerHidden) return;
    const interval = window.setInterval(() => setRemaining((time) => Math.max(0, time - 1)), 1000);
    return () => window.clearInterval(interval);
  }, [timerPaused, timerHidden]);

  const timer = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
  const chooseMode = (nextMode: VerdictMode) => {
    setMode(nextMode);
    setActivePopover(null);
  };

  return (
    <header className="workspace-header sticky top-0 z-40 flex h-12 items-center border-b border-[var(--border)] bg-[var(--surface-0)] px-4">
      <Link to="/problems" className="mr-3.5 flex shrink-0 items-center">
        <Logo compact />
      </Link>
      <span className="mr-3.5 h-4 w-px bg-[var(--border)]" />
      <div className="workspace-breadcrumb flex min-w-0 items-center gap-2 overflow-hidden text-[12px]">
        <Link to="/problems" className="shrink-0 text-[var(--text-muted)] transition hover:text-[var(--text)]">
          Problems
        </Link>
        <div className="hidden shrink-0 items-center gap-0.5 sm:flex">
          {prevProblemId ? (
            <Link
              to={`/problems/${encodeURIComponent(prevProblemId)}`}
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
              to={`/problems/${encodeURIComponent(nextProblemId)}`}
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
        <span className="text-[var(--text-muted)]/60">/</span>
        <span className="truncate font-medium text-[var(--text)]">
          <span className="font-mono text-[11.5px] text-[var(--text-secondary)]">{id}</span>
          {problemTitle && <span className="ml-2">{problemTitle}</span>}
        </span>
        {problemRating > 0 ? (
          <span className="hidden shrink-0 rounded bg-[var(--surface-2)] px-1.5 py-0.5 text-[10.5px] font-medium sm:inline">
            <RatingText rating={problemRating} />
          </span>
        ) : remoteMeta?.outputType ? (
          <span className="hidden shrink-0 sm:inline-flex">
            <CheckerBadge type={remoteMeta.outputType} />
          </span>
        ) : null}
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-2">
        <Popover
          open={activePopover === 'timer'}
          onOpenChange={(next) =>
            setActivePopover((curr) => (next ? 'timer' : curr === 'timer' ? null : curr))
          }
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
              setActivePopover(null);
            }}
            className="w-full rounded-[5px] px-2.5 py-1.5 text-left text-xs text-[var(--text-secondary)] hover:bg-[#252833] hover:text-[var(--text)]"
          >
            {timerHidden ? 'Show timer' : 'Hide timer'}
          </button>
        </Popover>

        <div className="hidden lg:flex">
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
}: {
  onOpenPalette: () => void;
  focusMode: boolean;
  setFocusMode: (enabled: boolean) => void;
}) {
  const { pathname } = useLocation();
  const isWorkspace = /^\/problems\/[^/]+$/.test(pathname);
  if (isWorkspace) return <WorkspaceHeader onOpen={onOpenPalette} focusMode={focusMode} setFocusMode={setFocusMode} />;
  return <StandardHeader onOpen={onOpenPalette} />;
}

export function AppLayout() {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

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
        location.pathname.startsWith('/contests/') &&
        location.pathname.includes('/problems/')
      ) {
        event.preventDefault();
        const contestId = location.pathname.match(/^\/contests\/([^/]+)/)?.[1] ?? '942';
        navigate(`/contests/${contestId}/standings`);
      }
    };
    const onFocusToggle = () => setFocusMode((value) => !value);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('codebase:focus-toggle', onFocusToggle);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('codebase:focus-toggle', onFocusToggle);
    };
  }, [location.pathname, navigate]);

  return (
    <>
      <AppShell onOpenPalette={() => setPaletteOpen(true)} focusMode={focusMode} setFocusMode={setFocusMode} />
      <main className="min-h-[calc(100vh-48px)]">
        <Outlet context={{ focusMode, setFocusMode } satisfies OutletContextValue} />
      </main>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </>
  );
}
