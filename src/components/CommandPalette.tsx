import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, CornerDownLeft, Search, Terminal } from 'lucide-react';
import { contests } from '../data/seed';
import { useAppStore } from '../store/useAppStore';
import { fetchProblems, type RemoteProblemSummary } from '../utils/api';

interface PaletteItem {
  id: string;
  title: string;
  detail: string;
  route?: string;
  action?: () => void;
  icon: string;
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const [remoteProblems, setRemoteProblems] = useState<RemoteProblemSummary[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const toggleVim = useAppStore((state) => state.toggleVim);
  const submissions = useAppStore((state) => state.submissions);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelected(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  useEffect(() => {
    if (!open || query.trim().startsWith('>')) return;
    let active = true;
    const t = window.setTimeout(() => {
      void fetchProblems({ q: query.trim(), limit: 7, page: 1 }).then((data) => {
        if (!active || !data) return;
        setRemoteProblems(data.items);
      });
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(t);
    };
  }, [open, query]);

  const items = useMemo<PaletteItem[]>(() => {
    const trimmed = query.trim();
    if (trimmed.startsWith('>')) {
      const commandText = trimmed.slice(1).trim().toLowerCase();
      const commands: PaletteItem[] = [
        { id: 'vim', title: 'Toggle Vim mode', detail: 'Editor keybindings', icon: '⌘', action: toggleVim },
        {
          id: 'focus',
          title: 'Toggle Focus Mode',
          detail: 'Hide problem statement pane',
          icon: '⌘',
          action: () => window.dispatchEvent(new CustomEvent('codebase:focus-toggle')),
        },
        {
          id: 'random',
          title: 'Open a random unsolved problem',
          detail: 'Jump to next FIFO problem',
          icon: '↗',
          action: () => {
            const solved = new Set(
              submissions
                .filter((submission) => submission.mine && submission.verdict === 'Accepted')
                .map((submission) => submission.problemId),
            );
            const choices = remoteProblems.filter((problem) => !solved.has(problem.id));
            const next = choices[Math.floor(Math.random() * choices.length)] ?? remoteProblems[0];
            navigate(`/problems/${next ? encodeURIComponent(next.id) : 'FIFO-0001'}`);
          },
        },
      ];
      if (!commandText) return commands;
      return commands.filter((item) => `${item.title} ${item.detail}`.toLowerCase().includes(commandText));
    }

    const needle = trimmed.toLowerCase();
    const problemItems: PaletteItem[] = remoteProblems.slice(0, 7).map((problem) => ({
      id: `p-${problem.id}`,
      title: `${problem.id} · ${problem.title}`,
      detail: `${problem.outputType} checker · ${problem.timeLimitMs % 1000 === 0 ? `${problem.timeLimitMs / 1000}s` : `${problem.timeLimitMs}ms`} · ${problem.memoryLimitMb}MB`,
      route: `/problems/${encodeURIComponent(problem.id)}`,
      icon: '◇',
    }));
    const contestItems = contests
      .filter((contest) => !needle || `${contest.id} ${contest.title}`.toLowerCase().includes(needle))
      .slice(0, 2)
      .map((contest) => ({
        id: `c-${contest.id}`,
        title: contest.title,
        detail: `${contest.status.toUpperCase()} · ${contest.duration}`,
        route: `/contests/${contest.id}/standings`,
        icon: '◉',
      }));
    const routes: PaletteItem[] = [
      { id: 'route-problems', title: 'Problemset', detail: '/problems', route: '/problems', icon: '⌕' },
      { id: 'route-contests', title: 'Contests', detail: '/contests', route: '/contests', icon: '◷' },
      { id: 'route-submissions', title: 'Submissions', detail: '/submissions', route: '/submissions', icon: '↗' },
      { id: 'route-profile', title: 'Profile', detail: '/u/user_0x', route: '/u/user_0x', icon: '◎' },
    ].filter((item) => !needle || `${item.title} ${item.detail}`.toLowerCase().includes(needle));
    return [...problemItems, ...contestItems, ...routes].slice(0, 11);
  }, [query, navigate, submissions, toggleVim, remoteProblems]);

  const choose = (item: PaletteItem) => {
    item.action?.();
    if (item.route) navigate(item.route);
    onClose();
  };

  if (!open) return null;

  return (
    <div
      className="modal-backdrop fixed inset-0 z-[100] flex items-start justify-center px-4 pt-[12vh]"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        className="modal-elevation fade-in w-full max-w-[600px] overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--surface-1)]"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
      >
        <div className="flex items-center gap-3 border-b border-[var(--border)] px-4">
          <Search size={15} className="text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelected(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') onClose();
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setSelected((value) => Math.min(value + 1, Math.max(0, items.length - 1)));
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault();
                setSelected((value) => Math.max(value - 1, 0));
              }
              if (event.key === 'Enter' && items[selected]) choose(items[selected]);
            }}
            placeholder="Search FIFO problems, contests, routes, or > for commands"
            className="h-13 min-w-0 flex-1 bg-transparent text-[13.5px] text-[var(--text)] outline-none placeholder:text-[var(--text-muted)]"
            aria-label="Search FIFO"
          />
          <kbd className="rounded-[4px] border border-[var(--border)] bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>
        <div className="thin-scrollbar max-h-[min(60vh,480px)] overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="px-3 py-10 text-center text-xs text-[var(--text-muted)]">
              No matching results. Try an ID like <span className="font-mono text-[var(--text-secondary)]">FIFO-0001</span>.
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between px-2.5 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--text-muted)]">
                <span>{query.trim().startsWith('>') ? 'Quick commands' : 'Jump to'}</span>
                {query.trim().startsWith('>') && <Terminal size={12} />}
              </div>
              {items.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelected(index)}
                  onClick={() => choose(item)}
                  className={`flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left transition-colors ${
                    selected === index ? 'bg-[var(--surface-3)]' : 'hover:bg-[var(--surface-2)]'
                  }`}
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface-0)] font-mono text-[11px] text-[var(--text-secondary)]">
                    {item.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-[var(--text)]">{item.title}</span>
                    <span className="mt-0.5 block truncate text-[11px] text-[var(--text-muted)]">{item.detail}</span>
                  </span>
                  {selected === index && <CornerDownLeft size={13} className="text-[var(--text-muted)]" />}
                </button>
              ))}
            </>
          )}
        </div>
        <div className="flex items-center gap-4 border-t border-[var(--border)] bg-[var(--surface-0)] px-4 py-2 text-[10.5px] text-[var(--text-muted)]">
          <span className="inline-flex items-center gap-1">
            <ArrowUp size={11} />
            <ArrowDown size={11} /> Navigate
          </span>
          <span className="inline-flex items-center gap-1">
            <CornerDownLeft size={11} /> Select
          </span>
          <span className="ml-auto font-mono">⌘K</span>
        </div>
      </div>
    </div>
  );
}
