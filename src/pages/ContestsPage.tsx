import { Link } from 'react-router-dom';
import { ArrowRight, CalendarClock, ShieldCheck } from 'lucide-react';
import { Button } from '../components/primitives';

export default function ContestsPage() {
  return (
    <div className="mx-auto max-w-[1000px] px-5 pb-16 pt-10">
      <div className="mb-7 flex items-baseline gap-3">
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--text)]">Contests</h1>
        <span className="font-mono text-xs text-[var(--text-muted)]">0 live</span>
      </div>

      <section className="panel rounded-xl px-6 py-14 text-center">
        <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-secondary)]">
          <CalendarClock size={18} />
        </div>
        <h2 className="text-base font-semibold text-[var(--text)]">No live rated contests scheduled</h2>
        <p className="mx-auto mt-2 max-w-[520px] text-[13px] leading-6 text-[var(--text-secondary)]">
          We removed placeholder leaderboards and simulated rounds. Rated contests will open only once full
          hidden-test suites and anti-plagiarism checks are active across the judge backend.
        </p>

        <div className="mx-auto mt-6 flex max-w-[500px] items-start gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-0)] p-3.5 text-left text-xs leading-5 text-[var(--text-muted)]">
          <ShieldCheck size={15} className="mt-0.5 shrink-0 text-[var(--positive)]" />
          <span>
            Practice against all <strong className="font-medium text-[var(--text-prose)]">6,220 FIFO problems</strong>{' '}
            with real Piston execution in C++20, Python 3, and Java 21. Every submission you make is recorded to your
            real D1 history with honest timing and sample verdicts.
          </span>
        </div>

        <div className="mt-7 flex justify-center gap-2.5">
          <Link to="/problems">
            <Button variant="primary" size="md">
              Open Problemset <ArrowRight size={14} />
            </Button>
          </Link>
          <Link to="/submissions">
            <Button size="md">View Submissions</Button>
          </Link>
        </div>
      </section>
    </div>
  );
}
