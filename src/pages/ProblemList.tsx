import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronLeft, ChevronRight, Search } from "lucide-react";
import type { HealthResponse, ProblemListResponse, ProblemSummary } from "../types";
import { getSolvedSet } from "../storage";

const PAGE_LIMIT = 25;

function formatLimit(ms: number): string {
  if (ms % 1000 === 0) return `${ms / 1000}s`;
  return `${ms}ms`;
}

export default function ProblemList() {
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<ProblemSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [solved, setSolved] = useState<Set<string>>(() => getSolvedSet());

  useEffect(() => {
    setSolved(getSolvedSet());
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setHealth(d))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setQuery(queryInput.trim());
    }, 180);
    return () => clearTimeout(t);
  }, [queryInput]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      q: query,
      page: String(page),
      limit: String(PAGE_LIMIT),
    });
    fetch(`/api/problems?${params.toString()}`, { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) {
          const body = await r.json().catch(() => ({}));
          throw new Error(body.error || `HTTP ${r.status}`);
        }
        return r.json() as Promise<ProblemListResponse>;
      })
      .then((data) => {
        setItems(data.items);
        setTotal(data.total);
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          setError(err.message || "Failed to load problems");
        }
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [query, page]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_LIMIT));

  return (
    <div className="min-h-screen bg-[#111113] text-zinc-100">
      <header className="sticky top-0 z-10 border-b border-[#27272A] bg-[#111113]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
          <div className="flex items-center gap-3">
            <span className="font-mono text-sm font-semibold tracking-wider text-zinc-100">
              FIFO
            </span>
            <span className="h-3.5 w-px bg-[#27272A]" />
            <span className="text-xs text-zinc-400 tabular-nums">
              {health ? `${health.problems_count.toLocaleString()} problems` : "Catalog"}
            </span>
          </div>
          <div className="flex items-center gap-4 text-xs text-zinc-400 tabular-nums">
            <span>{solved.size} solved</span>
            <div className="flex items-center gap-1.5">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  health?.status === "ok" && health?.piston_ok
                    ? "bg-emerald-500"
                    : health
                    ? "bg-amber-500"
                    : "bg-zinc-600"
                }`}
              />
              <span>
                {health?.status === "ok" && health?.piston_ok
                  ? "Judge online"
                  : health
                  ? "Degraded"
                  : "Connecting"}
              </span>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-6">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Search by FIFO ID or title..."
              className="w-full rounded-md border border-[#27272A] bg-[#18181B] py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition-colors focus:border-zinc-500"
            />
          </div>
          <div className="text-xs text-zinc-500 tabular-nums">
            {total.toLocaleString()} matching · Page {page} of {totalPages}
          </div>
        </div>

        <div className="overflow-hidden rounded-md border border-[#27272A] bg-[#18181B]">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#27272A] text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                  <th className="w-10 px-4 py-2.5 text-center"></th>
                  <th className="w-28 px-3 py-2.5">ID</th>
                  <th className="px-3 py-2.5">Title</th>
                  <th className="w-32 px-3 py-2.5">Style</th>
                  <th className="w-28 px-3 py-2.5">Output</th>
                  <th className="w-32 px-4 py-2.5 text-right">Limits</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#27272A]">
                {loading && items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-sm text-zinc-500">
                      Loading problems...
                    </td>
                  </tr>
                ) : error ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-sm text-rose-400">
                      {error}
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-12 text-center text-sm text-zinc-500">
                      No problems found.
                    </td>
                  </tr>
                ) : (
                  items.map((p) => {
                    const isSolved = solved.has(p.id);
                    return (
                      <tr
                        key={p.id}
                        className="group transition-colors hover:bg-zinc-800/40"
                      >
                        <td className="px-4 py-2.5 text-center">
                          {isSolved ? (
                            <Check
                              className="mx-auto h-4 w-4 text-emerald-500"
                              aria-label="Solved"
                            />
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-zinc-400 tabular-nums">
                          <Link
                            to={`/problem/${encodeURIComponent(p.id)}`}
                            className="hover:text-zinc-100"
                          >
                            {p.id}
                          </Link>
                        </td>
                        <td className="px-3 py-2.5">
                          <Link
                            to={`/problem/${encodeURIComponent(p.id)}`}
                            className="font-medium text-zinc-200 transition-colors group-hover:text-white"
                          >
                            {p.title}
                          </Link>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="inline-block rounded border border-[#27272A] bg-[#111113] px-1.5 py-0.5 font-mono text-[11px] text-zinc-400">
                            {p.asking_style}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[11px] ${
                              p.multi_output
                                ? "border-amber-900/60 bg-amber-950/30 text-amber-400"
                                : "border-[#27272A] bg-[#111113] text-zinc-400"
                            }`}
                          >
                            {p.output_type}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs text-zinc-400 tabular-nums">
                          {formatLimit(p.time_limit_ms)} / {p.memory_limit_mb} MB
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#27272A] bg-[#18181B] px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Previous
          </button>
          <span className="font-mono text-xs text-zinc-500 tabular-nums">
            {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages || loading}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#27272A] bg-[#18181B] px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </main>
    </div>
  );
}
