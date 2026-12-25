import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, CalendarClock, Check, Clock3, Search, X } from 'lucide-react';
import { contests } from '../data/seed';
import { useAppStore } from '../store/useAppStore';
import { Button } from '../components/primitives';

export default function ContestsPage() {
  const navigate = useNavigate();
  const registered = useAppStore((state) => state.registeredContests);
  const toggleRegistration = useAppStore((state) => state.toggleRegistration);
  const [query, setQuery] = useState('');
  const [virtualTarget, setVirtualTarget] = useState<string | null>(null);
  const live = contests.filter((contest) => contest.status === 'live');
  const upcoming = contests.filter((contest) => contest.status === 'upcoming');
  const allPast = contests.filter((contest) => contest.status === 'past');
  const past = useMemo(() => allPast.filter((contest) => `${contest.id} ${contest.title}`.toLowerCase().includes(query.toLowerCase())), [query]);

  return (
    <div className="mx-auto max-w-[1220px] px-5 pb-12 pt-8">
      <div className="mb-7 flex items-center gap-3">
        <h1 className="text-[22px] font-semibold tracking-tight text-zinc-100">Contests Hub</h1>
        <span className="rounded bg-[#18181b] px-2.5 py-1 text-[11px] font-medium text-zinc-400">{live.length} live · {allPast.length} past</span>
      </div>

      <section className="mb-9">
        <div className="mb-3 flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-emerald-400" /><h2 className="text-sm font-semibold text-zinc-200">Live & upcoming</h2></div>
        <div className="contest-table overflow-hidden rounded-lg border border-[#242428] bg-[#111114]">
          <div className="grid grid-cols-[74px_minmax(220px,1.5fr)_minmax(150px,1fr)_110px_120px_140px] items-center bg-[#151518] px-4 py-2.5 text-[11px] font-medium text-zinc-500">
            <span>ID</span><span>Contest</span><span>Start Time</span><span>Duration</span><span>Format</span><span className="text-right">Action</span>
          </div>
          {[...live, ...upcoming].map((contest) => (
            <div key={contest.id} className="grid min-h-[56px] grid-cols-[74px_minmax(220px,1.5fr)_minmax(150px,1fr)_110px_120px_140px] items-center border-t border-[#1e1e22] px-4 text-[13px] transition-colors hover:bg-[#17171b]">
              <span className="font-mono text-xs text-zinc-500">#{contest.id}</span>
              <button onClick={() => navigate(`/contests/${contest.id}/standings`)} className="truncate text-left font-medium text-zinc-200 hover:text-blue-300">{contest.title}</button>
              <span className="truncate text-xs text-zinc-400">{contest.status === 'live' ? <span className="text-red-300">Live now</span> : contest.date}</span>
              <span className="font-mono text-xs text-zinc-300">{contest.duration}</span>
              <span className="text-xs text-zinc-400">{contest.format}</span>
              <div className="flex justify-end">
                {contest.status === 'live' ? <Button size="sm" variant="primary" onClick={() => navigate(`/contests/${contest.id}/standings`)}>Enter <ArrowRight size={13} /></Button> : <Button size="sm" variant={registered.includes(contest.id) ? 'secondary' : 'primary'} onClick={() => toggleRegistration(contest.id)}>{registered.includes(contest.id) ? <><Check size={13} /> Registered</> : 'Register'}</Button>}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-zinc-200">Past & virtual rounds</h2>
          <div className="relative">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter contests by name..." className="h-8 w-[240px] rounded-md border border-[#2a2a2e] bg-[#141417] pl-8 pr-3 text-xs text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-[#44444c]" />
          </div>
        </div>
        <div className="contest-table overflow-hidden rounded-lg border border-[#242428] bg-[#111114]">
          <div className="grid grid-cols-[76px_minmax(240px,1fr)_110px_150px_120px] items-center bg-[#151518] px-4 py-2.5 text-[11px] font-medium text-zinc-500"><span>ID</span><span>Contest</span><span>Duration</span><span>Rated Range</span><span className="text-right">Action</span></div>
          {past.map((contest) => <div key={contest.id} className="grid min-h-[52px] grid-cols-[76px_minmax(240px,1fr)_110px_150px_120px] items-center border-t border-[#1e1e22] px-4 text-[13px] transition-colors hover:bg-[#17171b]">
            <span className="font-mono text-xs text-zinc-500">#{contest.id}</span><button onClick={() => setVirtualTarget(contest.id)} className="truncate text-left font-medium text-zinc-200 hover:text-blue-300">{contest.title}</button><span className="font-mono text-xs text-zinc-300">{contest.duration}</span><span className="font-mono text-xs text-zinc-400">{contest.ratedRange}</span><div className="flex justify-end"><Button size="sm" onClick={() => setVirtualTarget(contest.id)}>Virtual</Button></div>
          </div>)}
          {past.length === 0 && <div className="py-12 text-center text-xs text-zinc-600">No past contests match that search.</div>}
          <div className="flex min-h-11 items-center justify-between border-t border-[#1e1e22] bg-[#131316] px-4 text-[11px] text-zinc-500"><span>Showing 1–{past.length} of {allPast.length} past contests</span><div className="flex gap-2"><button className="cursor-not-allowed text-zinc-600" disabled>Previous</button><button className="cursor-not-allowed text-zinc-600" disabled>Next</button></div></div>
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
    <div className="modal-backdrop fixed inset-0 z-[90] flex justify-end" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <aside className="drawer-enter flex h-full w-full max-w-[420px] flex-col border-l border-[#323238] bg-[#141417] p-6 modal-elevation" role="dialog" aria-modal="true" aria-label="Virtual contest setup">
        <div className="flex items-start justify-between"><div><div className="mb-1 font-mono text-[10px] uppercase tracking-[.14em] text-blue-400">Virtual setup</div><h2 className="text-lg font-semibold text-zinc-100">{contest.title}</h2><p className="mt-1 text-xs text-zinc-500">Configure a private attempt before the clock starts.</p></div><button onClick={onClose} className="rounded p-1 text-zinc-500 hover:bg-[#222226] hover:text-zinc-100" aria-label="Close virtual setup"><X size={17} /></button></div>
        <div className="mt-8 space-y-6">
          <div><div className="mb-2 flex items-center gap-2 text-xs font-medium text-zinc-300"><Clock3 size={14} className="text-zinc-500" />Duration</div><div className="grid grid-cols-3 gap-2">{[90, 120, 180].map((minutes) => <button key={minutes} onClick={() => setDuration(minutes)} className={`h-10 rounded-md border text-xs transition ${duration === minutes ? 'border-blue-500/70 bg-blue-500/10 text-blue-200' : 'border-[#303036] bg-[#18181b] text-zinc-400 hover:border-[#45454d]'}`}>{minutes / 60}h {minutes % 60 ? `${minutes % 60}m` : '00m'}</button>)}</div></div>
          <div><div className="mb-2 text-xs font-medium text-zinc-300">Start from</div><div className="flex items-center justify-between border-y border-[#28282d] py-3 text-xs"><span className="text-zinc-500">Contest beginning</span><span className="font-mono text-zinc-300">00:00</span></div></div>
          <button onClick={() => setStrict((value) => !value)} className="flex w-full items-center justify-between border-y border-[#28282d] py-3 text-left"><span><span className="block text-xs font-medium text-zinc-300">Contest Strict verdicts</span><span className="mt-1 block text-[10px] text-zinc-600">Use strict judge feedback for the virtual attempt</span></span><span className={`relative h-[18px] w-8 rounded-full border transition ${strict ? 'border-blue-500 bg-blue-500' : 'border-[#3d3d44] bg-[#28282d]'}`}><span className={`absolute left-[2px] top-[2px] h-3 w-3 rounded-full bg-zinc-100 transition-transform ${strict ? 'translate-x-[14px]' : 'translate-x-0'}`} /></span></button>
          <div className="flex items-center gap-2 text-[10px] text-zinc-600"><CalendarClock size={13} /> Virtual rating and standings are isolated from official results.</div>
        </div>
        <div className="mt-auto border-t border-[#29292e] pt-4"><Button size="lg" variant="primary" className="w-full" onClick={launch}>Start virtual round <ArrowRight size={14} /></Button><p className="mt-2 text-center text-[10px] text-zinc-600">The contest timer begins immediately.</p></div>
      </aside>
    </div>
  );
}
