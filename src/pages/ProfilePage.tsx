import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUpRight, Settings, SlidersHorizontal, X } from 'lucide-react';
import { problems, topicMastery } from '../data/seed';
import { languageOptions, templates as defaultTemplates } from '../data/templates';
import type { Language } from '../data/types';
import { useAppStore, type Preferences, type VerdictMode } from '../store/useAppStore';
import { Avatar, Button, RatingText, Select, Toggle, VerdictBadge, timeAgo } from '../components/primitives';

type TopicSort = 'rating' | 'solved' | 'topic';

export default function ProfilePage() {
  const navigate = useNavigate();
  const user = useAppStore((state) => state.user);
  const submissions = useAppStore((state) => state.submissions);
  const preferences = useAppStore((state) => state.preferences);
  const customTemplates = useAppStore((state) => state.customTemplates);
  const updatePreferences = useAppStore((state) => state.updatePreferences);
  const updateTemplate = useAppStore((state) => state.updateTemplate);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [ratingMode, setRatingMode] = useState<'Official' | 'Virtual'>('Official');
  const [sortBy, setSortBy] = useState<TopicSort>('rating');
  const [sortAscending, setSortAscending] = useState(false);
  const [masteryFilter, setMasteryFilter] = useState(false);
  const personalSubmissions = submissions.filter((submission) => submission.mine).sort((a, b) => b.createdAt - a.createdAt);
  const sortedTopics = useMemo(() => [...topicMastery].sort((a, b) => {
    const direction = sortAscending ? 1 : -1;
    if (sortBy === 'topic') return a.topic.localeCompare(b.topic) * direction;
    if (sortBy === 'solved') return (a.solved / a.total - b.solved / b.total) * direction;
    return (a.rating - b.rating) * direction;
  }).filter((topic) => !masteryFilter || topic.solved / topic.total >= 0.7), [sortBy, sortAscending, masteryFilter]);

  const chooseSort = (key: TopicSort) => {
    if (sortBy === key) setSortAscending((value) => !value);
    else { setSortBy(key); setSortAscending(false); }
  };

  return (
    <div className="mx-auto max-w-[1320px] px-5 pb-12 pt-8">
      <section className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-4">
        <Avatar size="lg" src={user?.picture} name={user?.name} className="rounded-xl" />
        <div className="min-w-[150px]">
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--text)]">
            {user?.name || 'user_0x'}
          </h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {user?.email ? `${user.email} · ` : ''}
            {new Set(personalSubmissions.filter((s) => s.verdict === 'Accepted').map((s) => s.problemId)).size} solved
          </p>
        </div>
        <div className="h-10 w-px bg-[var(--border)]" />
        <div>
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-xl font-medium tabular-nums text-[var(--text)]">1842</span>
            <span className="text-xs text-[var(--text-muted)]">
              Peak <span className="font-mono text-[var(--text-prose)]">1910</span>
            </span>
            <span className="rounded border border-[var(--border)] bg-[var(--surface-2)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-prose)]">
              Expert
            </span>
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">Global rank #3,412</div>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <span className="hidden text-xs text-[var(--text-muted)] sm:inline-flex sm:items-center sm:gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--positive)]" />
            Online
          </span>
          <Button size="sm" onClick={() => setSettingsOpen(true)} icon={<Settings size={13} />}>
            Settings
          </Button>
        </div>
      </section>

      <RatingCurve mode={ratingMode} setMode={setRatingMode} />

      <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_1fr]">
        <section className="topic-table panel overflow-hidden rounded-lg">
          <div className="flex min-h-12 items-center justify-between border-b border-[#222226] px-4"><h2 className="text-sm font-semibold text-zinc-100">Topic Mastery</h2><button onClick={() => setMasteryFilter((value) => !value)} className={`rounded-md border p-1.5 transition ${masteryFilter ? 'border-blue-500/50 bg-blue-500/10 text-blue-300' : 'border-[#2c2c32] text-zinc-500 hover:text-zinc-200'}`} aria-label="Toggle stronger topics"><SlidersHorizontal size={13} /></button></div>
          <div className="grid grid-cols-[minmax(150px,1.4fr)_minmax(115px,1fr)_100px_85px] items-center border-b border-[#222226] bg-[#151518] px-4 py-2.5 text-[11px] font-medium text-zinc-500"><button onClick={() => chooseSort('topic')} className="text-left">Topic {sortBy === 'topic' && (sortAscending ? '↑' : '↓')}</button><button onClick={() => chooseSort('solved')} className="text-left">Solved {sortBy === 'solved' && (sortAscending ? '↑' : '↓')}</button><button onClick={() => chooseSort('rating')} className="flex items-center gap-1 text-left">Effective Rating {sortBy === 'rating' && (sortAscending ? <ArrowUpRight size={11} /> : <ArrowDown size={11} />)}</button><span className="text-right">Median</span></div>
          <div>{sortedTopics.map((topic) => <div key={topic.topic} className="grid min-h-[50px] grid-cols-[minmax(150px,1.4fr)_minmax(115px,1fr)_100px_85px] items-center border-b border-[#1e1e22] px-4 last:border-b-0">
            <span className="truncate text-[13px] text-zinc-200">{topic.topic}</span>
            <div className="pr-4"><div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-zinc-300"><span>{topic.solved}</span><span className="text-zinc-600">/ {topic.total}</span></div><div className="mt-1 h-1 overflow-hidden rounded bg-[#26262a]"><span className="block h-full rounded bg-zinc-400" style={{ width: `${topic.solved / topic.total * 100}%` }} /></div></div>
            <span className="w-fit rounded bg-[#1a1a1e] px-2 py-0.5 font-mono text-[11px]"><RatingText rating={topic.rating} /></span><span className="text-right font-mono text-[11px] text-zinc-400">{topic.median}</span>
          </div>)}</div>
          {sortedTopics.length === 0 && <div className="py-8 text-center text-xs text-zinc-600">No topics match that filter.</div>}
        </section>

        <section className="panel overflow-hidden rounded-lg">
          <div className="flex min-h-12 items-center justify-between border-b border-[#222226] px-4"><h2 className="text-sm font-semibold text-zinc-100">365-Day Activity</h2><span className="text-xs text-zinc-500">{(1421 + Math.max(0, personalSubmissions.length - 5)).toLocaleString()} submissions in the past year</span></div>
          <ActivityHeatmap />
          <div className="border-t border-[#222226]">
            <div className="flex h-11 items-center justify-between px-4"><h2 className="text-sm font-semibold text-zinc-100">Recent Submissions</h2><button onClick={() => navigate('/submissions?mine=1')} className="text-xs text-zinc-500 transition hover:text-zinc-200">View all</button></div>
            <div className="divide-y divide-[#1e1e22] border-t border-[#1e1e22]">
              {personalSubmissions.slice(0, 5).map((submission) => {
                const problem = problems.find((item) => item.id === submission.problemId);
                return <button key={submission.id} onClick={() => navigate(`/submissions?open=${submission.id}`)} className="grid min-h-[44px] w-full grid-cols-[minmax(140px,1fr)_100px_62px_58px] items-center gap-2 px-4 text-left transition hover:bg-[#19191d]"><span className="truncate font-mono text-xs text-zinc-200">{submission.problemId}. {problem?.title}</span><span className="justify-self-start"><VerdictBadge verdict={submission.verdict} compact /></span><span className="rounded bg-[#1a1a1e] px-1.5 py-0.5 text-center font-mono text-[10px]"><RatingText rating={problem?.rating ?? 0} /></span><span className="text-right text-[11px] text-zinc-500">{timeAgo(submission.createdAt)}</span></button>;
              })}
              {personalSubmissions.length === 0 && <div className="px-4 py-8 text-center text-xs text-zinc-600">Your submissions will appear here.</div>}
            </div>
          </div>
        </section>
      </div>

      {settingsOpen && <SettingsModal
        defaultLanguage={preferences.defaultLanguage}
        vimEnabled={preferences.vimEnabled}
        verdictMode={preferences.verdictMode}
        customTemplates={customTemplates}
        onClose={() => setSettingsOpen(false)}
        onSave={(next, templateLanguage, template) => { updatePreferences(next); updateTemplate(templateLanguage, template); setSettingsOpen(false); }}
      />}
    </div>
  );
}

function RatingCurve({ mode, setMode }: { mode: 'Official' | 'Virtual'; setMode: (mode: 'Official' | 'Virtual') => void }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const official = [1420, 1460, 1480, 1505, 1488, 1472, 1472, 1510, 1548, 1560, 1528, 1540, 1578, 1620, 1640, 1600, 1570, 1555, 1590, 1620, 1605, 1548, 1582, 1570, 1610, 1804, 1842];
  const virtual = [1420, 1450, 1464, 1490, 1480, 1508, 1540, 1530, 1555, 1576, 1580, 1600, 1590, 1618, 1660, 1642, 1620, 1672, 1700, 1678, 1690, 1712, 1688, 1732, 1740, 1804, 1842, 1884];
  const values = mode === 'Official' ? official : virtual;
  const points = values.map((value, index) => ({ x: 28 + index * (844 / (values.length - 1)), y: 142 - ((value - 1380) / 500) * 105, value }));
  const path = points.map((point) => `${point.x},${point.y}`).join(' ');
  const activeIndex = hovered ?? points.length - 1;
  const active = points[activeIndex];
  return (
    <section className="panel overflow-hidden rounded-lg">
      <div className="flex min-h-12 items-center justify-between border-b border-[#222226] px-4"><h2 className="text-sm font-semibold text-zinc-100">Rating Curve</h2><div className="inline-flex rounded-md border border-[#2c2c32] bg-[#18181b] p-0.5">{(['Official', 'Virtual'] as const).map((item) => <button key={item} onClick={() => { setMode(item); setHovered(null); }} className={`rounded px-2.5 py-1 text-[11px] font-medium transition ${mode === item ? 'bg-zinc-200 text-zinc-900' : 'text-zinc-500 hover:text-zinc-200'}`}>{item}</button>)}</div></div>
      <div className="flex gap-6 px-4 py-3 text-xs text-zinc-500"><span>Current: <strong className="font-mono font-medium text-zinc-100">{mode === 'Official' ? '1842' : '1884'}</strong></span><span>Peak: <strong className="font-mono font-medium text-zinc-100">1910</strong></span><span>Contests: <strong className="font-mono font-medium text-zinc-100">94</strong></span></div>
      <div className="relative px-3 pb-2">
        <svg viewBox="0 0 900 190" className="h-[180px] w-full" role="img" aria-label={`${mode} rating curve`} onMouseLeave={() => setHovered(null)}>
          {[35, 75, 115, 155].map((y) => <line key={y} x1="15" y1={y} x2="885" y2={y} stroke="#222226" strokeWidth="1" />)}
          <polyline points={path} fill="none" stroke="#b4b4bc" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
          {hovered !== null && <line x1={active.x} y1="20" x2={active.x} y2="162" stroke="#52525b" strokeWidth="1" strokeDasharray="3 3" />}
          <circle cx={active.x} cy={active.y} r="4.5" fill="#f4f4f5" stroke="#0e0e10" strokeWidth="2" />
          {points.map((point, index) => <rect key={index} x={point.x - 16} y="15" width="32" height="150" fill="transparent" onMouseEnter={() => setHovered(index)} />)}
          {['Jan 23', 'Apr 23', 'Jul 23', 'Oct 23', 'Jan 24', 'Apr 24', 'Jul 24', 'Oct 24'].map((label, index) => <text key={label} x={50 + index * 116} y="181" fill="#71717a" fontSize="10" fontFamily="var(--mono)">{label}</text>)}
        </svg>
        {hovered !== null && (
          <div className="pointer-events-none absolute top-3 rounded-md border border-[#323238] bg-[#18181b] px-2.5 py-1.5 text-[11px] text-zinc-200 modal-elevation" style={{ left: `${Math.min(76, Math.max(4, (activeIndex / (points.length - 1)) * 88))}%` }}>
            {activeIndex === points.length - 1 ? `Round #942 · +${active.value - (values[activeIndex - 1] ?? active.value)} (${active.value})` : `Round #${906 + activeIndex} · ${active.value - (values[activeIndex - 1] ?? active.value) >= 0 ? '+' : ''}${active.value - (values[activeIndex - 1] ?? active.value)} (${active.value})`}
          </div>
        )}
      </div>
    </section>
  );
}

function ActivityHeatmap() {
  const [hovered, setHovered] = useState<{ date: string; count: number; x: number } | null>(null);
  const cells = useMemo(() => Array.from({ length: 365 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (364 - index));
    const count = Math.abs(Math.round(Math.sin(index * 12.9898) * 7 + Math.cos(index * 0.147) * 3)) % 9;
    const intensity = count === 0 ? 0 : count < 3 ? 1 : count < 5 ? 2 : count < 7 ? 3 : 4;
    return { date: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }), count, intensity };
  }), []);
  const palette = ['#202024', '#24382e', '#315843', '#47785b', '#5d9b75'];
  return (
    <div className="relative px-4 pb-3 pt-4" onMouseLeave={() => setHovered(null)}>
      <div className="grid h-[90px] gap-[3px]" style={{ gridTemplateRows: 'repeat(7, minmax(0, 1fr))', gridAutoFlow: 'column', gridAutoColumns: 'minmax(0, 1fr)' }}>
        {cells.map((cell, index) => <button key={index} onMouseEnter={(event) => { const container = event.currentTarget.parentElement?.parentElement?.getBoundingClientRect(); const rect = event.currentTarget.getBoundingClientRect(); setHovered({ ...cell, x: rect.left - (container?.left ?? 0) }); }} title={`${cell.count} submissions on ${cell.date}`} className="min-w-0 rounded-[2px] transition-colors hover:ring-1 hover:ring-zinc-300/70" style={{ backgroundColor: palette[cell.intensity] }} aria-label={`${cell.count} submissions on ${cell.date}`} />)}
      </div>
      <div className="mt-2 flex justify-between px-0.5 text-[10px] text-zinc-500"><span>Nov</span><span>Dec</span><span>Jan</span><span>Feb</span><span>Mar</span><span>Apr</span><span>May</span><span>Jun</span><span>Jul</span><span>Aug</span><span>Sep</span><span>Oct</span></div>
      {hovered && <div className="pointer-events-none absolute top-1 z-10 rounded-md border border-[#323238] bg-[#18181b] px-2 py-1 text-[10px] text-zinc-200 modal-elevation" style={{ left: `min(calc(100% - 165px), max(12px, ${hovered.x - 40}px))` }}>{hovered.count} submissions · {hovered.date}</div>}
    </div>
  );
}

function SettingsModal({ defaultLanguage, vimEnabled, verdictMode, customTemplates, onClose, onSave }: { defaultLanguage: Language; vimEnabled: boolean; verdictMode: VerdictMode; customTemplates: Partial<Record<Language, string>>; onClose: () => void; onSave: (settings: Preferences, templateLanguage: Language, template: string) => void }) {
  const [language, setLanguage] = useState(defaultLanguage);
  const [vim, setVim] = useState(vimEnabled);
  const [mode, setMode] = useState(verdictMode);
  const [templateLanguage, setTemplateLanguage] = useState(defaultLanguage);
  const [template, setTemplate] = useState(customTemplates[defaultLanguage] ?? defaultTemplates[defaultLanguage]);
  return (
    <div className="modal-backdrop fixed inset-0 z-[90] flex items-center justify-center p-4" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal-elevation fade-in w-full max-w-[480px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-1)]" role="dialog" aria-modal="true" aria-label="Profile settings">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text)]">Settings</h2>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">Editor preferences are synced across workspaces.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]" aria-label="Close">
            <X size={15} />
          </button>
        </div>
        <div className="space-y-5 px-5 py-5">
          <div>
            <span className="mb-2 block text-xs font-medium text-[var(--text-secondary)]">Default language</span>
            <Select
              ariaLabel="Default language"
              value={language}
              onChange={(val) => setLanguage(val as Language)}
              options={[...languageOptions]}
              className="w-full"
              minWidthClass="w-full"
            />
          </div>
          <div>
            <span className="mb-2 block text-xs font-medium text-[var(--text-secondary)]">Default template</span>
            <Select
              ariaLabel="Template language"
              value={templateLanguage}
              onChange={(val) => {
                const nextLanguage = val as Language;
                setTemplateLanguage(nextLanguage);
                setTemplate(customTemplates[nextLanguage] ?? defaultTemplates[nextLanguage]);
              }}
              options={[...languageOptions]}
              className="w-full"
              minWidthClass="w-full"
            />
            <textarea
              value={template}
              onChange={(event) => setTemplate(event.target.value)}
              spellCheck={false}
              className="thin-scrollbar mt-2.5 h-36 w-full resize-y rounded-lg border border-[var(--border)] bg-[var(--canvas)] p-3 font-mono text-[11.5px] leading-5 text-[var(--text-prose)] outline-none transition focus:border-[var(--accent)]"
              aria-label={`${templateLanguage} default template`}
            />
            <span className="mt-1.5 block text-[11px] text-[var(--text-muted)]">
              Workspace Reset restores this template for the selected language.
            </span>
          </div>
          <div className="flex items-center justify-between border-y border-[var(--border)] py-3.5">
            <div>
              <span className="block text-xs font-medium text-[var(--text-prose)]">Enable Vim mode by default</span>
              <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">Use Vim key bindings in CodeMirror workspaces.</span>
            </div>
            <Toggle checked={vim} onChange={setVim} />
          </div>
          <div>
            <span className="mb-2 block text-xs font-medium text-[var(--text-secondary)]">Default verdict mode</span>
            <div className="grid grid-cols-2 gap-2">
              {(['Practice Assist', 'Contest Strict'] as VerdictMode[]).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setMode(item)}
                  className={`h-9 rounded-md border text-xs font-medium transition ${
                    mode === item
                      ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)] text-[#9ec2ff]'
                      : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-[var(--border)] bg-[var(--surface-0)] px-5 py-3.5">
          <Button size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" variant="primary" onClick={() => onSave({ defaultLanguage: language, vimEnabled: vim, verdictMode: mode }, templateLanguage, template)}>
            Save preferences
          </Button>
        </div>
      </div>
    </div>
  );
}
