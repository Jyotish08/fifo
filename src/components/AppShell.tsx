import { useMemo, useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, Clock3, Play, Search, Send, ArrowLeft } from 'lucide-react';
import { contests, problems } from '../data/seed';
import { useAppStore, type VerdictMode } from '../store/useAppStore';
import { Avatar, Button, CheckerBadge, Logo, RatingText, Select, Toggle } from './primitives';
import { CommandPalette } from './CommandPalette';
import { GoogleSignInButton } from './GoogleSignInButton';
import { fetchProblemDetail } from '../utils/api';

export interface OutletContextValue {
  focusMode: boolean;
  setFocusMode: (enabled: boolean) => void;
}

const dispatchAction = (name: string) => window.dispatchEvent(new CustomEvent(`codebase:${name}`));

function storedDeadline(contestId: string) {
  const key = `codebase-clock-${contestId}`;
  const fresh = Date.now() + 6_138_000;
  try {
    const saved = Number(localStorage.getItem(key));
    if (saved) return saved;
    localStorage.setItem(key, String(fresh));
  } catch {
    /* storage unavailable */
  }
  return fresh;
}

function useCountdown(deadline: number) {
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.floor((deadline - Date.now()) / 1000)));
  useEffect(() => {
    const update = () => setSeconds(Math.max(0, Math.floor((deadline - Date.now()) / 1000)));
    update();
    const interval = window.setInterval(update, 1000);
    return () => window.clearInterval(interval);
  }, [deadline]);
  return `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(
    Math.floor((seconds % 3600) / 60),
  ).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function SearchTrigger({ onOpen, workspace = false }: { onOpen: () => void; workspace?: boolean }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex h-8 items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--surface-1)] px-2.5 text-xs text-[var(--text-muted)] transition hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)] hover:text-[var(--text-prose)] ${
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
    { label: 'Contests', to: '/contests', active: location.pathname === '/contests' },
    { label: 'Submissions', to: '/submissions', active: location.pathname.startsWith('/submissions') },
    { label: 'Profile', to: '/u/user_0x', active: location.pathname.startsWith('/u/') },
  ];
  return (
    <header className="standard-header sticky top-0 z-40 flex h-12 items-stretch border-b border-[var(--border)] bg-[var(--surface-0)]/95 px-5 backdrop-blur-md">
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
  const [remaining, setRemaining] = useState(18 * 60 + 42);
  const [timerOpen, setTimerOpen] = useState(false);
  const [timerPaused, setTimerPaused] = useState(false);
  const [timerHidden, setTimerHidden] = useState(false);
  const [modeMenu, setModeMenu] = useState(false);
  const mode = useAppStore((state) => state.preferences.verdictMode);
  const setMode = useAppStore((state) => state.setVerdictMode);

  useEffect(() => {
    if (timerPaused || timerHidden) return;
    const interval = window.setInterval(() => setRemaining((time) => Math.max(0, time - 1)), 1000);
    return () => window.clearInterval(interval);
  }, [timerPaused, timerHidden]);

  const timer = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
  const chooseMode = (nextMode: VerdictMode) => {
    setMode(nextMode);
    setModeMenu(false);
  };

  return (
    <header className="workspace-header sticky top-0 z-40 flex h-12 items-center border-b border-[var(--border)] bg-[var(--surface-0)]/95 px-4 backdrop-blur-md">
      <Link to="/problems" className="mr-3.5 flex shrink-0 items-center">
        <Logo compact />
      </Link>
      <span className="mr-3.5 h-4 w-px bg-[var(--border)]" />
      {!focusMode && (
        <div className="workspace-breadcrumb flex min-w-0 items-center gap-2 overflow-hidden text-[12px]">
          <Link to="/problems" className="shrink-0 text-[var(--text-muted)] transition hover:text-[var(--text)]">
            Problems
          </Link>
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
      )}

      <div className="ml-auto flex shrink-0 items-center gap-2">
        <div className="relative">
          <button
            type="button"
            onClick={() => setTimerOpen((value) => !value)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 font-mono text-[12px] tabular-nums text-[var(--text-secondary)] transition hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
            aria-label="Timer controls"
          >
            <Clock3 size={13} />
            {timerHidden ? <span className="sr-only">Timer hidden</span> : <span className="timer-label">{timer}</span>}
          </button>
          {timerOpen && (
            <div className="popover-elevation fade-in absolute right-0 top-[calc(100%+6px)] z-50 w-40 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-2)] p-1">
              <button
                type="button"
                onClick={() => setTimerPaused((value) => !value)}
                className="w-full rounded-[5px] px-2.5 py-1.5 text-left text-xs text-[var(--text-prose)] hover:bg-[var(--surface-3)] hover:text-[var(--text)]"
              >
                {timerPaused ? 'Resume timer' : 'Pause timer'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRemaining(18 * 60 + 42);
                  setTimerPaused(false);
                }}
                className="w-full rounded-[5px] px-2.5 py-1.5 text-left text-xs text-[var(--text-prose)] hover:bg-[var(--surface-3)] hover:text-[var(--text)]"
              >
                Reset to 18:42
              </button>
              <button
                type="button"
                onClick={() => {
                  setTimerHidden((value) => !value);
                  setTimerOpen(false);
                }}
                className="w-full rounded-[5px] px-2.5 py-1.5 text-left text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-3)] hover:text-[var(--text)]"
              >
                {timerHidden ? 'Show timer' : 'Hide timer'}
              </button>
            </div>
          )}
        </div>

        <div className="hidden lg:flex">
          <Toggle checked={focusMode} onChange={setFocusMode} label="Focus" />
        </div>

        <span className="mx-0.5 hidden h-4 w-px bg-[var(--border)] sm:block" />

        <Button
          size="sm"
          onClick={() => dispatchAction('run')}
          icon={<Play size={11} />}
          title="Run tests (⌘↵)"
        >
          Run
        </Button>

        <div className="relative flex h-8">
          <Button
            size="sm"
            variant="primary"
            className="rounded-r-none"
            onClick={() => dispatchAction('submit')}
            icon={<Send size={11} />}
            title="Submit solution (⌘⇧↵)"
          >
            Submit
          </Button>
          <button
            type="button"
            onClick={() => setModeMenu((value) => !value)}
            className="primary flex h-8 items-center rounded-l-none rounded-r-md border-l border-white/20 px-1.5"
            aria-label="Choose submit mode"
          >
            <ChevronDown size={12} />
          </button>
          {modeMenu && (
            <div className="popover-elevation fade-in absolute right-0 top-[calc(100%+6px)] z-50 w-44 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-2)] p-1">
              {(['Practice Assist', 'Contest Strict'] as VerdictMode[]).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => chooseMode(item)}
                  className={`flex w-full items-center justify-between rounded-[5px] px-2.5 py-1.5 text-left text-xs transition ${
                    mode === item
                      ? 'bg-[var(--accent-soft)] font-medium text-[#9ec2ff]'
                      : 'text-[var(--text-prose)] hover:bg-[var(--surface-3)] hover:text-[var(--text)]'
                  }`}
                >
                  {item}
                  {mode === item && <span className="text-[var(--accent)]">✓</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpen}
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

function ContestHeader({ onOpen }: { onOpen: () => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const contestId = location.pathname.match(/^\/contests\/([^/]+)/)?.[1] ?? '942';
  const contest = contests.find((entry) => entry.id === contestId) ?? contests[0];
  const activeContest = useAppStore((state) => state.activeContest);
  const clearContest = useAppStore((state) => state.clearContest);
  const fallbackDeadline = useMemo(() => storedDeadline(contestId), [contestId]);
  const countdown = useCountdown(activeContest?.id === contestId ? activeContest.endAt : fallbackDeadline);
  const path = location.pathname;
  const inWorkspace = path.includes('/problems/');
  const currentTab = path.includes('/standings')
    ? 'Standings'
    : path.includes('/hacks')
      ? 'Hacks'
      : path.includes('/submissions')
        ? 'Submissions'
        : path.includes('/problems')
          ? 'Problems'
          : 'Dashboard';
  const tabs = [
    { name: 'Dashboard', suffix: '' },
    { name: 'Problems', suffix: '/problems' },
    { name: 'Standings', suffix: '/standings' },
    { name: 'Hacks', suffix: '/hacks' },
    { name: 'Submissions', suffix: '/submissions' },
  ];
  const label =
    activeContest?.id === contestId
      ? activeContest.virtual
        ? 'VIRTUAL'
        : 'LIVE'
      : contest.status === 'live'
        ? 'LIVE'
        : contest.status === 'upcoming'
          ? 'UPCOMING'
          : 'PAST';

  return (
    <header className="contest-header sticky top-0 z-40 flex h-12 items-center gap-3 border-b border-[var(--border)] bg-[var(--surface-0)]/95 px-4 backdrop-blur-md">
      <button
        type="button"
        onClick={() => {
          clearContest();
          navigate('/contests');
        }}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs text-[var(--text-secondary)] transition hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
      >
        <ArrowLeft size={13} /> Exit
      </button>
      <span className="h-4 w-px bg-[var(--border)]" />
      <Link to={`/contests/${contestId}/standings`} className="hidden shrink-0 items-center sm:flex">
        <Logo />
      </Link>
      <div className="mx-auto hidden shrink-0 flex-col items-center leading-tight md:flex">
        <span className="inline-flex items-center gap-2 text-[12.5px] font-semibold text-[var(--text)]">
          Round #{contestId}
          <span
            className={`inline-flex items-center gap-1 text-[10px] font-medium ${
              label === 'LIVE'
                ? 'text-red-400'
                : label === 'VIRTUAL'
                  ? 'text-[var(--accent)]'
                  : 'text-[var(--text-muted)]'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                label === 'LIVE'
                  ? 'bg-red-400'
                  : label === 'VIRTUAL'
                    ? 'bg-[var(--accent)]'
                    : 'bg-[var(--text-muted)]'
              }`}
            />
            {label}
          </span>
        </span>
        <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
          {label === 'UPCOMING' ? 'Starts tomorrow' : `${countdown} left`}
        </span>
      </div>
      <nav className="contest-nav flex min-w-0 items-center gap-1 overflow-x-auto" aria-label="Contest navigation">
        {tabs.map((tab) => (
          <Link
            key={tab.name}
            to={`/contests/${contestId}${tab.suffix}`}
            className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
              currentTab === tab.name
                ? 'bg-[var(--surface-2)] text-[var(--text)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--surface-1)] hover:text-[var(--text-prose)]'
            }`}
          >
            {tab.name}
          </Link>
        ))}
      </nav>
      {inWorkspace && (
        <div className="flex shrink-0 items-center gap-1.5">
          <Button size="sm" onClick={() => dispatchAction('run')} icon={<Play size={11} />}>Run</Button>
          <Button size="sm" variant="primary" onClick={() => dispatchAction('submit')} icon={<Send size={11} />}>Submit</Button>
        </div>
      )}
      <button
        type="button"
        onClick={onOpen}
        className="hidden h-8 w-8 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] xl:inline-flex"
        aria-label="Search"
      >
        <Search size={13} />
      </button>
      <Link
        to="/u/user_0x"
        className="flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-1.5 py-1 text-[11px] text-[var(--text-prose)] transition hover:bg-[var(--surface-3)]"
      >
        <Avatar size="xs" src={user?.picture} name={user?.name} />
        <span className="font-mono tabular-nums text-[#7eb2ff]">{user ? user.name.split(/\s+/)[0] : 'Profile'}</span>
      </Link>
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
  const isContest = pathname.startsWith('/contests/') && pathname !== '/contests';
  const isWorkspace = !isContest && /^\/problems\/[^/]+$/.test(pathname);
  if (isContest) return <ContestHeader onOpen={onOpenPalette} />;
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
        dispatchAction('submit');
        return;
      }
      if (command && event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        dispatchAction('run');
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
