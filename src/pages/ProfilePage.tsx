import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Settings, X } from 'lucide-react';
import { languageOptions, templates as defaultTemplates } from '../data/templates';
import type { Language, SubmissionSummary } from '../data/types';
import { stripLegacySeedSubmissions, useAppStore, type Preferences, type VerdictMode } from '../store/useAppStore';
import { Avatar, Button, Select, Toggle, VerdictBadge, timeAgo } from '../components/primitives';

export default function ProfilePage() {
  const navigate = useNavigate();
  const user = useAppStore((state) => state.user);
  const rawSubmissions = useAppStore((state) => state.submissions);
  const preferences = useAppStore((state) => state.preferences);
  const customTemplates = useAppStore((state) => state.customTemplates);
  const updatePreferences = useAppStore((state) => state.updatePreferences);
  const updateTemplate = useAppStore((state) => state.updateTemplate);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const personalSubmissions = useMemo(
    () => stripLegacySeedSubmissions(rawSubmissions).filter((s) => s.mine).sort((a, b) => b.createdAt - a.createdAt),
    [rawSubmissions],
  );

  const solvedCount = useMemo(
    () => new Set(personalSubmissions.filter((s) => s.verdict === 'Accepted').map((s) => s.problemId)).size,
    [personalSubmissions],
  );

  const acceptedRuns = useMemo(
    () => personalSubmissions.filter((s) => s.verdict === 'Accepted').length,
    [personalSubmissions],
  );

  const acceptRate = personalSubmissions.length > 0
    ? `${((acceptedRuns / personalSubmissions.length) * 100).toFixed(0)}%`
    : '—';

  const languageStats = useMemo(() => {
    const counts = new Map<Language, { total: number; accepted: number }>();
    for (const s of personalSubmissions) {
      const prev = counts.get(s.language) ?? { total: 0, accepted: 0 };
      prev.total += 1;
      if (s.verdict === 'Accepted') prev.accepted += 1;
      counts.set(s.language, prev);
    }
    return [...counts.entries()].sort((a, b) => b[1].total - a[1].total);
  }, [personalSubmissions]);

  const verdictStats = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of personalSubmissions) {
      counts.set(s.verdict, (counts.get(s.verdict) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [personalSubmissions]);

  return (
    <div className="mx-auto max-w-[1180px] px-5 pb-14 pt-9">
      <section className="mb-7 flex flex-wrap items-center gap-x-6 gap-y-4">
        <Avatar size="lg" src={user?.picture} name={user?.name} className="rounded-xl" />
        <div className="min-w-[160px]">
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--text)]">
            {user?.name || 'Guest'}
          </h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {user?.email || 'Sign in with Google to sync progress across devices'}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2.5">
          <Button size="sm" onClick={() => setSettingsOpen(true)} icon={<Settings size={13} />}>
            Settings
          </Button>
        </div>
      </section>

      {/* Honest, live-computed summary cards — zero fake ratings or placeholder counts */}
      <section className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Solved" value={String(solvedCount)} detail="unique problems" />
        <StatCard label="Submissions" value={String(personalSubmissions.length)} detail="total recorded runs" />
        <StatCard label="Accepted Runs" value={String(acceptedRuns)} detail="passed sample checks" />
        <StatCard label="Accept Rate" value={acceptRate} detail="across your runs" />
      </section>

      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <section className="panel overflow-hidden rounded-lg">
          <div className="flex min-h-12 items-center justify-between border-b border-[var(--border)] bg-[var(--surface-0)] px-4">
            <h2 className="text-[13px] font-semibold text-[var(--text)]">365-Day Activity</h2>
            <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
              {personalSubmissions.length} run{personalSubmissions.length === 1 ? '' : 's'}
            </span>
          </div>
          <ActivityHeatmap submissions={personalSubmissions} />
        </section>

        <section className="panel overflow-hidden rounded-lg">
          <div className="flex min-h-12 items-center justify-between border-b border-[var(--border)] bg-[var(--surface-0)] px-4">
            <h2 className="text-[13px] font-semibold text-[var(--text)]">Languages & Verdicts</h2>
            <span className="text-[11px] text-[var(--text-muted)]">Live breakdown</span>
          </div>
          {personalSubmissions.length === 0 ? (
            <div className="flex h-[156px] flex-col items-center justify-center px-6 text-center">
              <p className="text-xs font-medium text-[var(--text-secondary)]">No submission history yet</p>
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">Run and submit solutions to populate your stats.</p>
            </div>
          ) : (
            <div className="grid gap-5 p-4 sm:grid-cols-2">
              <div className="space-y-2.5">
                <div className="text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[var(--text-muted)]">
                  Languages
                </div>
                {languageStats.map(([lang, stat]) => (
                  <div key={lang} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--text-prose)]">{lang}</span>
                      <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {stat.accepted}/{stat.total} AC
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent)]"
                        style={{ width: `${Math.max(4, (stat.total / personalSubmissions.length) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <div className="space-y-2">
                <div className="text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[var(--text-muted)]">
                  Verdicts
                </div>
                {verdictStats.map(([v, count]) => (
                  <div key={v} className="flex items-center justify-between text-xs">
                    <VerdictBadge verdict={v as SubmissionSummary['verdict']} compact />
                    <span className="font-mono text-[11.5px] tabular-nums text-[var(--text-secondary)]">{count}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      <section className="panel mt-4 overflow-hidden rounded-lg">
        <div className="flex min-h-12 items-center justify-between border-b border-[var(--border)] bg-[var(--surface-0)] px-4">
          <h2 className="text-[13px] font-semibold text-[var(--text)]">Recent Submissions</h2>
          <Link to="/submissions?mine=1" className="text-xs text-[var(--text-muted)] transition hover:text-[var(--text)]">
            View all
          </Link>
        </div>
        {personalSubmissions.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
            <p className="text-xs font-medium text-[var(--text-secondary)]">No submissions recorded yet</p>
            <Link to="/problems" className="mt-3">
              <Button size="sm" variant="primary">Browse problems</Button>
            </Link>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {personalSubmissions.slice(0, 8).map((submission) => (
              <button
                key={submission.id}
                type="button"
                onClick={() => navigate(`/submissions?open=${encodeURIComponent(submission.id)}`)}
                className="grid min-h-[46px] w-full grid-cols-[minmax(120px,1fr)_110px_88px_74px] items-center gap-3 px-4 text-left text-xs transition hover:bg-[var(--surface-hover)]"
              >
                <span className="truncate font-mono text-[var(--text-prose)]">{submission.problemId}</span>
                <span><VerdictBadge verdict={submission.verdict} compact /></span>
                <span className="text-[var(--text-secondary)]">{submission.language}</span>
                <span className="text-right font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {timeAgo(submission.createdAt)}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {settingsOpen && (
        <SettingsModal
          defaultLanguage={preferences.defaultLanguage}
          vimEnabled={preferences.vimEnabled}
          verdictMode={preferences.verdictMode}
          customTemplates={customTemplates}
          onClose={() => setSettingsOpen(false)}
          onSave={(next, templateLanguage, template) => {
            updatePreferences(next);
            updateTemplate(templateLanguage, template);
            setSettingsOpen(false);
          }}
        />
      )}
    </div>
  );
}

function StatCard({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="panel rounded-lg px-4 py-3.5">
      <div className="text-[11px] font-medium text-[var(--text-muted)]">{label}</div>
      <div className="mt-1 font-mono text-[22px] font-semibold tabular-nums text-[var(--text)]">{value}</div>
      <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{detail}</div>
    </div>
  );
}

function ActivityHeatmap({ submissions }: { submissions: SubmissionSummary[] }) {
  const [hovered, setHovered] = useState<{ date: string; count: number; x: number } | null>(null);
  const countsByDay = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of submissions) {
      const key = new Date(s.createdAt).toISOString().slice(0, 10);
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [submissions]);

  const cells = useMemo(
    () =>
      Array.from({ length: 365 }, (_, index) => {
        const date = new Date();
        date.setDate(date.getDate() - (364 - index));
        const key = date.toISOString().slice(0, 10);
        const count = countsByDay.get(key) ?? 0;
        const intensity = count === 0 ? 0 : count < 2 ? 1 : count < 4 ? 2 : count < 7 ? 3 : 4;
        return {
          date: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
          count,
          intensity,
        };
      }),
    [countsByDay],
  );

  const palette = ['#1b1d23', '#1e3a2f', '#275943', '#307c59', '#34d399'];

  return (
    <div className="relative px-4 pb-4 pt-5" onMouseLeave={() => setHovered(null)}>
      <div
        className="grid h-[90px] gap-[3px]"
        style={{
          gridTemplateRows: 'repeat(7, minmax(0, 1fr))',
          gridAutoFlow: 'column',
          gridAutoColumns: 'minmax(0, 1fr)',
        }}
      >
        {cells.map((cell, index) => (
          <button
            key={index}
            type="button"
            onMouseEnter={(event) => {
              const container = event.currentTarget.parentElement?.parentElement?.getBoundingClientRect();
              const rect = event.currentTarget.getBoundingClientRect();
              setHovered({ ...cell, x: rect.left - (container?.left ?? 0) });
            }}
            className="min-w-0 rounded-[2px] transition-colors hover:ring-1 hover:ring-[var(--text-secondary)]"
            style={{ backgroundColor: palette[cell.intensity] }}
            aria-label={`${cell.count} submissions on ${cell.date}`}
          />
        ))}
      </div>
      <div className="mt-2.5 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
        <span>1 year ago</span>
        <span className="inline-flex items-center gap-1">
          Less
          {palette.map((bg) => (
            <span key={bg} className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ backgroundColor: bg }} />
          ))}
          More
        </span>
        <span>Today</span>
      </div>
      {hovered && (
        <div
          className="popover-elevation pointer-events-none absolute top-1 z-10 rounded-md border border-[#323642] bg-[#191b22] px-2 py-1 text-[10.5px] text-[var(--text)]"
          style={{ left: `min(calc(100% - 170px), max(12px, ${hovered.x - 40}px))` }}
        >
          {hovered.count} submission{hovered.count === 1 ? '' : 's'} · {hovered.date}
        </div>
      )}
    </div>
  );
}

function SettingsModal({
  defaultLanguage,
  vimEnabled,
  verdictMode,
  customTemplates,
  onClose,
  onSave,
}: {
  defaultLanguage: Language;
  vimEnabled: boolean;
  verdictMode: VerdictMode;
  customTemplates: Partial<Record<Language, string>>;
  onClose: () => void;
  onSave: (settings: Preferences, templateLanguage: Language, template: string) => void;
}) {
  const [language, setLanguage] = useState(defaultLanguage);
  const [vim, setVim] = useState(vimEnabled);
  const [mode, setMode] = useState(verdictMode);
  const [templateLanguage, setTemplateLanguage] = useState(defaultLanguage);
  const [template, setTemplate] = useState(customTemplates[defaultLanguage] ?? defaultTemplates[defaultLanguage]);
  return (
    <div
      className="modal-backdrop fixed inset-0 z-[90] flex items-center justify-center p-4"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        className="modal-elevation fade-in w-full max-w-[480px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-1)]"
        role="dialog"
        aria-modal="true"
        aria-label="Profile settings"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text)]">Settings</h2>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">Editor preferences are synced across workspaces.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
            aria-label="Close"
          >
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
              <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">
                Use Vim key bindings in CodeMirror workspaces.
              </span>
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
          <Button
            size="sm"
            variant="primary"
            onClick={() =>
              onSave({ defaultLanguage: language, vimEnabled: vim, verdictMode: mode }, templateLanguage, template)
            }
          >
            Save preferences
          </Button>
        </div>
      </div>
    </div>
  );
}
