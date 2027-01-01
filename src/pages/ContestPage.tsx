import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarClock } from 'lucide-react';
import { Button } from '../components/primitives';

export default function ContestPage() {
  const { contestId } = useParams();
  return (
    <div className="mx-auto max-w-[760px] px-5 pb-16 pt-14 text-center">
      <div className="panel rounded-xl px-6 py-14">
        <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-secondary)]">
          <CalendarClock size={18} />
        </div>
        <h1 className="text-lg font-semibold text-[var(--text)]">
          {contestId ? `Round #${contestId} is not active` : 'Contest unavailable'}
        </h1>
        <p className="mx-auto mt-2 max-w-[460px] text-xs leading-6 text-[var(--text-secondary)]">
          Simulated standings, fake handles, and placeholder hacks have been removed. Live rounds will return once
          hidden-test judging and real participant standings are backed by the database.
        </p>
        <div className="mt-6 flex justify-center gap-2.5">
          <Link to="/contests">
            <Button size="sm" icon={<ArrowLeft size={12} />}>Back to Contests</Button>
          </Link>
          <Link to="/problems">
            <Button size="sm" variant="primary">Practice Problems</Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
