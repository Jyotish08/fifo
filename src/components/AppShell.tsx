import { useMemo, useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, Clock3, Play, Search, Send, ArrowLeft } from 'lucide-react';
import { contests, problems } from '../data/seed';
import { useAppStore, type VerdictMode } from '../store/useAppStore';
import { Avatar, Button, Logo, RatingText } from './primitives';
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
  } catch { /* storage unavailable */ }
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
  return `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor((seconds % 3600) / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function SearchTrigger({ onOpen, workspace = false }: { onOpen: () => void; workspace?: boolean }) {
  return (
    <button onClick={onOpen} className={`flex h-8 items-center gap-2 rounded-md border border-[#2a2a2e] bg-[#141417] px-2.5 text-xs text-zinc-500 transition hover:border-[#3a3a40] hover:text-zinc-300 ${workspace ? 'w-8 justify-center px-0' : 'w-[210px]'}`} aria-label="Open command palette">
      <Search size={14} />
      {!workspace && <><span className="flex-1 truncate text-left">Search...</span><kbd className="rounded bg-[#242428] px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">⌘K</kbd></>}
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
    <header className="standard-header sticky top-0 z-40 flex h-12 items-stretch border-b border-[#222226] bg-[#0e0e10]/95 px-5 backdrop-blur-sm">
      <Link to="/problems" className="mr-8 flex shrink-0 items-center"><Logo /></Link>
      <nav className="standard-nav flex h-full min-w-0 items-stretch gap-1" aria-label="Main navigation">
        {routes.map((route) => (
          <Link key={route.to} to={route.to} className={`relative flex items-center px-3 text-[13px] transition-colors ${route.active ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-200'}`}>
            {route.label}
            {route.active && <span className="absolute inset-x-3 bottom-0 h-[2px] bg-zinc-100" />}
          </Link>
        ))}
      </nav>
      <select className="mobile-nav control h-8 w-[124px] self-center rounded-md px-2 text-xs outline-none" value={routes.find((route) => route.active)?.to ?? '/problems'} onChange={(event) => navigate(event.target.value)} aria-label="Navigate">
        {routes.map((route) => <option key={route.to} value={route.to}>{route.label}</option>)}
      </select>
      <div className="ml-auto flex items-center gap-3">
        <div className="standard-search"><SearchTrigger onOpen={onOpen} /></div>
        <GoogleSignInButton />
      </div>
    </header>
  );
}

function WorkspaceHeader({ onOpen, focusMode, setFocusMode }: { onOpen: () => void; focusMode: boolean; setFocusMode: (enabled: boolean) => void }) {
  const location = useLocation();
  const id = decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1) ?? 'FIFO-0001');
  const seedMatch = problems.find((entry) => entry.id === id);
  const [remoteMeta, setRemoteMeta] = useState<{ id: string; title: string; outputType?: string; rating?: number } | null>(null);

  useEffect(() => {
    if (seedMatch) {
      setRemoteMeta(null);
      return;
    }
    let active = true;
    void fetchProblemDetail(id).then((detail) => {
      if (!active) return;
      if (detail) {
        setRemoteMeta({ id: detail.id, title: detail.title, outputType: detail.outputType, rating: detail.rating });
      } else {
        setRemoteMeta(null);
      }
    });
    return () => {
      active = false;
    };
  }, [id, seedMatch]);

  const problemTitle = seedMatch?.title ?? remoteMeta?.title ?? id;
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
  const chooseMode = (nextMode: VerdictMode) => { setMode(nextMode); setModeMenu(false); };

  return (
    <header className="workspace-header sticky top-0 z-40 flex h-12 items-center border-b border-[#222226] bg-[#0e0e10]/95 px-4 backdrop-blur-sm">
      <Link to="/problems" className="mr-4 flex shrink-0 items-center"><Logo compact /></Link>
      <span className="mr-4 h-4 w-px bg-[#2a2a30]" />
      {!focusMode && <div className="workspace-breadcrumb flex min-w-0 items-center gap-2 overflow-hidden text-[12px]">
        <Link to="/problems" className="shrink-0 text-zinc-500 transition hover:text-zinc-200">Problems</Link>
        <span className="text-zinc-700">/</span>
        <span className="truncate font-medium text-zinc-200">{id}. {problemTitle}</span>
        {problemRating > 0 ? (
          <span className="hidden shrink-0 rounded bg-[#18181b] px-1.5 py-0.5 text-[11px] font-medium sm:inline"><RatingText rating={problemRating} /></span>
        ) : remoteMeta?.outputType ? (
          <span className="hidden shrink-0 rounded bg-[#18181b] px-1.5 py-0.5 font-mono text-[11px] text-zinc-400 sm:inline">{remoteMeta.outputType}</span>
        ) : null}
      </div>}
      <div className="ml-auto flex shrink-0 items-center gap-2.5">
        <div className="relative">
          <button onClick={() => setTimerOpen((value) => !value)} className="inline-flex h-8 items-center gap-1.5 px-1.5 font-mono text-xs tabular-nums text-zinc-400 transition hover:text-zinc-100" aria-label="Timer controls">
            <Clock3 size={14} />{timerHidden ? <span className="sr-only">Timer hidden</span> : <span className="timer-label">{timer}</span>}
          </button>
          {timerOpen && <div className="absolute right-0 top-10 z-50 w-40 rounded-lg border border-[#323238] bg-[#18181b] p-1.5 modal-elevation">
            <button onClick={() => setTimerPaused((value) => !value)} className="w-full rounded px-2.5 py-2 text-left text-xs text-zinc-300 hover:bg-[#252529]">{timerPaused ? 'Resume timer' : 'Pause timer'}</button>
            <button onClick={() => { setRemaining(18 * 60 + 42); setTimerPaused(false); }} className="w-full rounded px-2.5 py-2 text-left text-xs text-zinc-300 hover:bg-[#252529]">Reset to 18:42</button>
            <button onClick={() => { setTimerHidden((value) => !value); setTimerOpen(false); }} className="w-full rounded px-2.5 py-2 text-left text-xs text-zinc-400 hover:bg-[#252529]">{timerHidden ? 'Show timer' : 'Hide timer'}</button>
          </div>}
        </div>
        <button onClick={() => setFocusMode(!focusMode)} className="flex h-8 items-center gap-2 text-xs text-zinc-400 hover:text-zinc-100" aria-pressed={focusMode}>
          <span className={`relative h-[18px] w-8 rounded-full border transition-colors ${focusMode ? 'border-blue-500 bg-blue-500' : 'border-[#414149] bg-[#26262a]'}`}><span className={`absolute left-[2px] top-[2px] h-3 w-3 rounded-full bg-zinc-100 transition-transform ${focusMode ? 'translate-x-[14px]' : 'translate-x-0'}`} /></span>
          <span className="hidden lg:inline">Focus</span>
        </button>
        <Button size="sm" onClick={() => dispatchAction('run')} icon={<Play size={12} />} title="Run tests (⌘↵)">Run</Button>
        <div className="relative flex h-8">
          <Button size="sm" variant="primary" className="rounded-r-none" onClick={() => dispatchAction('submit')} icon={<Send size={12} />} title="Submit solution (⌘⇧↵)">Submit</Button>
          <button onClick={() => setModeMenu((value) => !value)} className="primary rounded-r-md border-l border-blue-300/30 px-1.5 hover:bg-[#2563eb]" aria-label="Choose submit mode"><ChevronDown size={13} /></button>
          {modeMenu && <div className="absolute right-0 top-10 z-50 w-44 rounded-lg border border-[#323238] bg-[#18181b] p-1.5 modal-elevation">
            {(['Practice Assist', 'Contest Strict'] as VerdictMode[]).map((item) => <button key={item} onClick={() => chooseMode(item)} className={`w-full rounded px-2.5 py-2 text-left text-xs transition hover:bg-[#252529] ${mode === item ? 'text-zinc-100' : 'text-zinc-400'}`}>{item}{mode === item && <span className="float-right text-blue-400">✓</span>}</button>)}
          </div>}
        </div>
        <button onClick={onOpen} className="hidden rounded-md p-1.5 text-zinc-500 hover:bg-[#18181b] hover:text-zinc-200 lg:inline-flex" aria-label="Search"><Search size={14} /></button>
        <Link to="/u/user_0x"><Avatar size="sm" /></Link>
      </div>
    </header>
  );
}

function ContestHeader({ onOpen }: { onOpen: () => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const contestId = location.pathname.match(/^\/contests\/([^/]+)/)?.[1] ?? '942';
  const contest = contests.find((entry) => entry.id === contestId) ?? contests[0];
  const activeContest = useAppStore((state) => state.activeContest);
  const clearContest = useAppStore((state) => state.clearContest);
  const fallbackDeadline = useMemo(() => storedDeadline(contestId), [contestId]);
  const countdown = useCountdown(activeContest?.id === contestId ? activeContest.endAt : fallbackDeadline);
  const path = location.pathname;
  const inWorkspace = path.includes('/problems/');
  const currentTab = path.includes('/standings') ? 'Standings'
    : path.includes('/hacks') ? 'Hacks'
      : path.includes('/submissions') ? 'Submissions'
        : path.includes('/problems') ? 'Problems' : 'Dashboard';
  const tabs = [
    { name: 'Dashboard', suffix: '' },
    { name: 'Problems', suffix: '/problems' },
    { name: 'Standings', suffix: '/standings' },
    { name: 'Hacks', suffix: '/hacks' },
    { name: 'Submissions', suffix: '/submissions' },
  ];
  const label = activeContest?.id === contestId ? (activeContest.virtual ? 'VIRTUAL' : 'LIVE') : contest.status === 'live' ? 'LIVE' : contest.status === 'upcoming' ? 'UPCOMING' : 'PAST';

  return (
    <header className="contest-header sticky top-0 z-40 flex h-12 items-center gap-3 border-b border-[#222226] bg-[#0e0e10]/95 px-4 backdrop-blur-sm">
      <button onClick={() => { clearContest(); navigate('/contests'); }} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs text-zinc-400 transition hover:bg-[#18181b] hover:text-zinc-100"><ArrowLeft size={14} /> Exit</button>
      <span className="h-4 w-px bg-[#2a2a30]" />
      <Link to={`/contests/${contestId}/standings`} className="hidden shrink-0 items-center sm:flex"><Logo /></Link>
      <div className="mx-auto hidden shrink-0 flex-col items-center leading-tight md:flex">
        <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-zinc-200">
          Round #{contestId}
          <span className={`inline-flex items-center gap-1 text-[10px] font-medium ${label === 'LIVE' ? 'text-red-400' : label === 'VIRTUAL' ? 'text-blue-400' : 'text-zinc-500'}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${label === 'LIVE' ? 'bg-red-400' : label === 'VIRTUAL' ? 'bg-blue-400' : 'bg-zinc-500'}`} />
            {label}
          </span>
        </span>
        <span className="font-mono text-[10px] tabular-nums text-zinc-500">{label === 'UPCOMING' ? 'Starts tomorrow' : `${countdown} left`}</span>
      </div>
      <nav className="contest-nav flex min-w-0 items-center gap-1 overflow-x-auto" aria-label="Contest navigation">
        {tabs.map((tab) => <Link key={tab.name} to={`/contests/${contestId}${tab.suffix}`} className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-[12px] transition-colors ${currentTab === tab.name ? 'bg-[#202024] text-zinc-100' : 'text-zinc-500 hover:bg-[#18181b] hover:text-zinc-200'}`}>{tab.name}</Link>)}
      </nav>
      {inWorkspace && <div className="flex shrink-0 items-center gap-1.5"><Button size="sm" onClick={() => dispatchAction('run')} icon={<Play size={12} />}>Run</Button><Button size="sm" variant="primary" onClick={() => dispatchAction('submit')} icon={<Send size={12} />}>Submit</Button></div>}
      <button onClick={onOpen} className="hidden rounded p-1.5 text-zinc-500 hover:bg-[#18181b] hover:text-zinc-200 xl:inline-flex" aria-label="Search"><Search size={14} /></button>
      <Link to="/u/user_0x" className="flex shrink-0 items-center gap-1.5 rounded-md bg-[#18181b] px-2 py-1 text-[11px] text-zinc-300 transition hover:bg-[#202024]"><Avatar size="xs" /><span className="font-mono text-[#60a5fa]">1842</span></Link>
    </header>
  );
}

function AppShell({ onOpenPalette, focusMode, setFocusMode }: { onOpenPalette: () => void; focusMode: boolean; setFocusMode: (enabled: boolean) => void }) {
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
      if (command && event.key.toLowerCase() === 'k') { event.preventDefault(); setPaletteOpen(true); return; }
      if (command && event.shiftKey && event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); dispatchAction('submit'); return; }
      if (command && event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); dispatchAction('run'); return; }
      if (command && event.key === '\\') { event.preventDefault(); setFocusMode((value) => !value); return; }
      const activeElement = document.activeElement;
      const textField = !!target.closest?.('input, textarea, select, [contenteditable="true"], .cm-editor') || !!activeElement?.closest('.cm-editor');
      if (!textField && !event.metaKey && !event.ctrlKey && !event.altKey && event.key.toLowerCase() === 's' && location.pathname.startsWith('/contests/') && location.pathname.includes('/problems/')) {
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
      <main className="min-h-[calc(100vh-48px)]"><Outlet context={{ focusMode, setFocusMode } satisfies OutletContextValue} /></main>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </>
  );
}
