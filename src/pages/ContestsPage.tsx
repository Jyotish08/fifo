import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, CalendarClock, Check, Clock3, Search, X } from 'lucide-react';
import { contests } from '../data/seed';
import { useAppStore } from '../store/useAppStore';
import { Button, Toggle } from '../components/primitives';

export default function ContestsPage() {
  const navigate = useNavigate();
  const registered = useAppStore((state) => state.registeredContests);
  const toggleRegistration = useAppStore((state) => state.toggleRegistration);
  const [query, setQuery] = useState('');
  const [virtualTarget, setVirtualTarget] = useState<string | null>(null);
  const live = contests.filter((contest) => contest.status === 'live');
  const upcoming = contests.filter((contest) => contest.status === 'upcoming');
  const allPast = contests.filter((contest) => contest.status === 'past');
  const past = useMemo(
    () => allPast.filter((contest) => `${contest.id} ${contest.title}`.toLowerCase().includes(query.toLowerCase())),
    [query],
  );

  return (
    <div className="mx-auto max-w-[1180px] px-5 pb-14 pt-9">
      <div className="mb-7 flex items-baseline gap-3">
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--text)]">Contests</h1>
        <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
          {live.length} live · {allPast.length} past
        </span>
      </div>

      <section className="mb-9">
        <div className="mb-3 flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--positive)]" />
          <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--text-secondary)]">
            Live & upcoming
          </h2>
        </div>
        <div className="contest-table panel overflow-x-auto rounded-lg">
          <div className="min-w-[700px]">
            <div className="grid grid-cols-[72px_minmax(220px,1.5fr)_minmax(140px,1fr)_100px_110px_132px] items-center border-b border-[var(--border)] bg-[var(--surface-0)] px-4 py-2.5 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[var(--text-muted)]">
              <span>ID</span>
              <span>Contest</span>
              <span>Start</span>
              <span>Duration</span>
              <span>Format</span>
              <span className="text-right">Action</span>
            </div>
            <div className="divide-y divide-[var(--border-subtle)]">
              {[...live, ...upcoming].map((contest) => (
                <div
                  key={contest.id}
                  className="grid min-h-[54px] grid-cols-[72px_minmax(220px,1.5fr)_minmax(140px,1fr)_100px_110px_132px] items-center px-4 text-[13px] transition-colors hover:bg-[var(--surface-hover)]"
                >
                  <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">#{contest.id}</span>
                  <button
                    type="button"
                    onClick={() => navigate(`/contests/${contest.id}/standings`)}
                    className="truncate text-left font-medium text-[var(--text)] transition hover:text-[#7eb2ff]"
                  >
                    {contest.title}
                  </button>
                  <span className="truncate text-xs text-[var(--text-secondary)]">
                    {contest.status === 'live' ? (
                      <span className="inline-flex items-center gap-1.5 font-medium text-red-400">
                        <span className="h-1.5 w-1.5 rounded-full bg-red-400" />
                        Live now
                      </span>
                    ) : (
                      contest.date
                    )}
                  </span>
                  <span className="font-mono text-xs tabular-nums text-[var(--text-prose)]">{contest.duration}</span>
                  <span className="text-xs text-[var(--text-secondary)]">{contest.format}</span>
                  <div className="flex justify-end">
                    {contest.status === 'live' ? (
                      <Button size="sm" variant="primary" onClick={() => navigate(`/contests/${contest.id}/standings`)}>
                        Enter <ArrowRight size={12} />
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant={registered.includes(contest.id) ? 'secondary' : 'primary'}
                        onClick={() => toggleRegistration(contest.id)}
                      >
                        {registered.includes(contest.id) ? (
                          <>
                            <Check size={12} /> Registered
                          </>
                        ) : (
                          'Register'
                        )}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--text-secondary)]">
            Past & virtual rounds
          </h2>
          <div className="relative">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter contests…"
              className="h-8 w-[220px] rounded-md border border-[var(--border)] bg-[var(--surface-0)] pl-8 pr-3 text-xs text-[var(--text)] outline-none transition placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]"
            />
          </div>
        </div>
        <div className="contest-table panel overflow-x-auto rounded-lg">
          <div className="min-w-[600px]">
            <div className="grid grid-cols-[72px_minmax(240px,1fr)_100px_140px_110px] items-center border-b border-[var(--border)] bg-[var(--surface-0)] px-4 py-2.5 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[var(--text-muted)]">
              <span>ID</span>
              <span>Contest</span>
              <span>Duration</span>
              <span>Rated range</span>
              <span className="text-right">Action</span>
            </div>
            <div className="divide-y divide-[var(--border-subtle)]">
              {past.map((contest) => (
                <div
                  key={contest.id}
                  className="grid min-h-[50px] grid-cols-[72px_minmax(240px,1fr)_100px_140px_110px] items-center px-4 text-[13px] transition-colors hover:bg-[var(--surface-hover)]"
                >
                  <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">#{contest.id}</span>
                  <button
                    type="button"
                    onClick={() => setVirtualTarget(contest.id)}
                    className="truncate text-left font-medium text-[var(--text)] transition hover:text-[#7eb2ff]"
                  >
                    {contest.title}
                  </button>
                  <span className="font-mono text-xs tabular-nums text-[var(--text-prose)]">{contest.duration}</span>
                  <span className="font-mono text-xs tabular-nums text-[var(--text-secondary)]">{contest.ratedRange}</span>
                  <div className="flex justify-end">
                    <Button size="sm" onClick={() => setVirtualTarget(contest.id)}>Virtual</Button>
                  </div>
                </div>
              ))}
            </div>
            {past.length === 0 && (
              <div className="py-12 text-center text-xs text-[var(--text-muted)]">No past contests match that search.</div>
            )}
            <div className="flex min-h-11 items-center justify-between border-t border-[var(--border)] bg-[var(--surface-0)] px-4 text-[11.5px] text-[var(--text-muted)]">
              <span>
                Showing <span className="text-[var(--text-secondary)]">1–{past.length}</span> of {allPast.length}
              </span>
            </div>
          </div>
        </div>
      </section>

      {virtualTarget && <VirtualSetupModal contestId={virtualTarget} onClose={() => setVirtualTarget(null)} />}
    </div>
  );
}

function VirtualSetupModal({ contestId, onClose }: { contestId: string; onClose: () => void }) {
  const navigate = useNavigate();
  const contest = contests.find((entry) => entry.id === contestId) ?? contests[0];
  const startContest = useAppStore((state) => state.startContest);
  const [duration, setDuration] = useState(120);
  const [strict, setStrict] = useState(true);
  const launch = () => {
    startContest(contest.id, duration, true, strict);
    navigate(`/contests/${contest.id}/standings`);
  };

  return (
    <div
      className="modal-backdrop fixed inset-0 z-[90] flex justify-end"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <aside
        className="drawer-enter modal-elevation flex h-full w-full max-w-[420px] flex-col border-l border-[var(--border-strong)] bg-[var(--surface-1)] p-6"
        role="dialog"
        aria-modal="true"
        aria-label="Virtual contest setup"
      >
        <div className="flex items-start justify-between">
          <div>
            <div className="mb-1 font-mono text-[10.5px] uppercase tracking-[0.12em] text-[var(--accent)]">
              Virtual setup
            </div>
            <h2 className="text-lg font-semibold text-[var(--text)]">{contest.title}</h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">Configure a private attempt before the clock starts.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
            aria-label="Close virtual setup"
          >
            <X size={16} />
          </button>
        </div>

        <div className="mt-8 space-y-6">
          <div>
            <div className="mb-2 flex items-center gap-2 text-xs font-medium text-[var(--text-prose)]">
              <Clock3 size={13} className="text-[var(--text-muted)]" />
              Duration
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[90, 120, 180].map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  onClick={() => setDuration(minutes)}
                  className={`h-9 rounded-md border font-mono text-xs tabular-nums transition ${
                    duration === minutes
                      ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)] text-[#9ec2ff]'
                      : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                  }`}
                >
                  {Math.floor(minutes / 60)}h {minutes % 60 ? `${minutes % 60}m` : '00m'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between border-y border-[var(--border)] py-3 text-xs">
            <span className="text-[var(--text-muted)]">Start from</span>
            <span className="font-mono text-[var(--text-prose)]">00:00</span>
          </div>

          <div className="flex items-center justify-between border-b border-[var(--border)] pb-4">
            <div>
              <span className="block text-xs font-medium text-[var(--text-prose)]">Contest Strict verdicts</span>
              <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">
                Use strict judge feedback during the attempt
              </span>
            </div>
            <Toggle checked={strict} onChange={setStrict} />
          </div>

          <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
            <CalendarClock size={13} />
            Virtual rating and standings are isolated from official results.
          </div>
        </div>

        <div className="mt-auto border-t border-[var(--border)] pt-4">
          <Button size="lg" variant="primary" className="w-full" onClick={launch}>
            Start virtual round <ArrowRight size={14} />
          </Button>
          <p className="mt-2 text-center text-[11px] text-[var(--text-muted)]">The timer begins immediately.</p>
        </div>
      </aside>
    </div>
  );
}
