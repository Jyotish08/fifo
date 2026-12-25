import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, CornerDownLeft, Search, Terminal } from 'lucide-react';
import { contests, problems } from '../data/seed';
import { useAppStore } from '../store/useAppStore';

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
  const inputRef = useRef<HTMLInputElement>(null);
  const toggleVim = useAppStore((state) => state.toggleVim);
  const submissions = useAppStore((state) => state.submissions);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelected(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const trimmed = query.trim();
    if (trimmed.startsWith('>')) {
      const commandText = trimmed.slice(1).trim().toLowerCase();
      const commands: PaletteItem[] = [
        { id: 'vim', title: 'Toggle Vim mode', detail: '> toggle vim', icon: '⌘', action: toggleVim },
        { id: 'focus', title: 'Toggle Focus Mode', detail: '> focus mode', icon: '⌘', action: () => window.dispatchEvent(new CustomEvent('codebase:focus-toggle')) },
        { id: 'random', title: 'Open a random unsolved problem', detail: '> random unsolved', icon: '↗', action: () => {
          const solved = new Set(submissions.filter((submission) => submission.mine && submission.verdict === 'Accepted').map((submission) => submission.problemId));
          const choices = problems.filter((problem) => !solved.has(problem.id));
          const next = choices[Math.floor(Math.random() * choices.length)] ?? problems[0];
          navigate(`/problems/${next.id}`);
        } },
      ];
      if (!commandText) return commands;
      return commands.filter((item) => `${item.title} ${item.detail}`.toLowerCase().includes(commandText));
    }

    const needle = trimmed.toLowerCase();
    const problemItems = problems
      .filter((problem) => !needle || `${problem.id} ${problem.title} ${problem.tags.join(' ')}`.toLowerCase().includes(needle))
      .slice(0, 7)
      .map((problem) => ({ id: `p-${problem.id}`, title: `${problem.id}. ${problem.title}`, detail: `${problem.rating} rating · ${problem.tags.slice(0, 2).join(', ')}`, route: `/problems/${problem.id}`, icon: '◇' }));
    const contestItems = contests
      .filter((contest) => !needle || `${contest.id} ${contest.title}`.toLowerCase().includes(needle))
      .slice(0, 3)
      .map((contest) => ({ id: `c-${contest.id}`, title: contest.title, detail: `${contest.status.toUpperCase()} · ${contest.duration}`, route: `/contests/${contest.id}/standings`, icon: '◉' }));
    const routes: PaletteItem[] = [
      { id: 'route-problems', title: 'Problemset', detail: '/problems', route: '/problems', icon: '⌕' },
      { id: 'route-contests', title: 'Contests', detail: '/contests', route: '/contests', icon: '◷' },
      { id: 'route-submissions', title: 'Global submissions', detail: '/submissions', route: '/submissions', icon: '↗' },
      { id: 'route-profile', title: 'Your profile', detail: '/u/user_0x', route: '/u/user_0x', icon: '◎' },
    ].filter((item) => !needle || `${item.title} ${item.detail}`.toLowerCase().includes(needle));
    return [...problemItems, ...contestItems, ...routes].slice(0, 12);
  }, [query, navigate, submissions, toggleVim]);

  const choose = (item: PaletteItem) => {
    item.action?.();
    if (item.route) navigate(item.route);
    onClose();
  };

  if (!open) return null;

  return (
    <div className="modal-backdrop fixed inset-0 z-[100] flex items-start justify-center px-4 pt-[12vh]" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal-elevation w-full max-w-[620px] overflow-hidden rounded-xl border border-[#323238] bg-[#141417]" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="flex items-center gap-3 border-b border-[#28282d] px-4">
          <Search size={17} className="text-zinc-500" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => { setQuery(event.target.value); setSelected(0); }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') onClose();
              if (event.key === 'ArrowDown') { event.preventDefault(); setSelected((value) => Math.min(value + 1, items.length - 1)); }
              if (event.key === 'ArrowUp') { event.preventDefault(); setSelected((value) => Math.max(value - 1, 0)); }
              if (event.key === 'Enter' && items[selected]) choose(items[selected]);
            }}
            placeholder="Search problems, contests, routes, or type > for commands"
            className="h-14 min-w-0 flex-1 bg-transparent text-sm text-zinc-100 outline-none placeholder:text-zinc-600"
            aria-label="Search CODEBASE"
          />
          <kbd className="rounded border border-[#333338] bg-[#202024] px-1.5 py-1 text-[10px] text-zinc-500">ESC</kbd>
        </div>
        <div className="max-h-[min(62vh,520px)] overflow-y-auto p-2 thin-scrollbar">
          {items.length === 0 ? (
            <div className="px-3 py-10 text-center text-sm text-zinc-500">No matching results. Try an ID like 1924D.</div>
          ) : (
            <>
              <div className="flex items-center justify-between px-2 pb-2 pt-1 text-[10px] font-semibold uppercase tracking-[.12em] text-zinc-600">
                <span>{query.trim().startsWith('>') ? 'Quick commands' : 'Jump to'}</span>
                {query.trim().startsWith('>') && <Terminal size={13} />}
              </div>
              {items.map((item, index) => (
                <button
                  key={item.id}
                  onMouseEnter={() => setSelected(index)}
                  onClick={() => choose(item)}
                  className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left transition-colors ${selected === index ? 'bg-[#222226]' : 'hover:bg-[#1c1c20]'}`}
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-[#303036] bg-[#18181b] font-mono text-xs text-zinc-400">{item.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-zinc-200">{item.title}</span>
                    <span className="mt-0.5 block truncate text-[11px] text-zinc-500">{item.detail}</span>
                  </span>
                  {selected === index && <CornerDownLeft size={14} className="text-zinc-500" />}
                </button>
              ))}
            </>
          )}
        </div>
        <div className="flex items-center gap-4 border-t border-[#28282d] px-4 py-2 text-[10px] text-zinc-600">
          <span className="inline-flex items-center gap-1"><ArrowUp size={12} /><ArrowDown size={12} /> Navigate</span>
          <span className="inline-flex items-center gap-1"><CornerDownLeft size={12} /> Select</span>
          <span className="ml-auto">⌘K to open</span>
        </div>
      </div>
    </div>
  );
}
