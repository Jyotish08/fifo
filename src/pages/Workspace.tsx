import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import CodeMirror from "@uiw/react-codemirror";
import { python } from "@codemirror/lang-python";
import { cpp } from "@codemirror/lang-cpp";
import { java } from "@codemirror/lang-java";
import { oneDark } from "@codemirror/theme-one-dark";
import { EditorView } from "@codemirror/view";
import { ArrowLeft, Check, Copy, Play, Send } from "lucide-react";
import type { JudgeResponse, Language, ProblemDetail } from "../types";
import {
  getSolvedSet,
  loadSavedCode,
  loadSavedLang,
  markSolved,
  saveCode,
  saveLang,
} from "../storage";

const LANG_OPTIONS: { value: Language; label: string }[] = [
  { value: "python", label: "Python 3" },
  { value: "cpp", label: "C++ 17" },
  { value: "java", label: "Java 15" },
];

const editorTheme = EditorView.theme({
  "&": {
    backgroundColor: "#111113",
    height: "100%",
    fontSize: "13px",
  },
  ".cm-scroller": {
    fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
    lineHeight: "1.55",
  },
  ".cm-gutters": {
    backgroundColor: "#111113",
    borderRight: "1px solid #27272A",
    color: "#52525b",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "#18181B",
    color: "#a1a1aa",
  },
  ".cm-activeLine": {
    backgroundColor: "#18181B80",
  },
});

function formatLimit(ms: number): string {
  if (ms % 1000 === 0) return `${ms / 1000}s`;
  return `${ms}ms`;
}

function verdictStyle(verdict: string): string {
  switch (verdict) {
    case "AC":
      return "border-emerald-800/70 bg-emerald-950/50 text-emerald-400";
    case "WA":
      return "border-rose-800/70 bg-rose-950/50 text-rose-400";
    case "TLE":
      return "border-amber-800/70 bg-amber-950/50 text-amber-400";
    case "RE":
    case "CE":
      return "border-orange-800/70 bg-orange-950/50 text-orange-400";
    default:
      return "border-[#27272A] bg-[#111113] text-zinc-300";
  }
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    });
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1 rounded border border-[#27272A] bg-[#18181B] px-1.5 py-0.5 text-[11px] text-zinc-400 transition-colors hover:border-zinc-500 hover:text-zinc-200"
      title="Copy"
    >
      {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

export default function Workspace() {
  const { id } = useParams<{ id: string }>();
  const fifoId = id || "";

  const [problem, setProblem] = useState<ProblemDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSolved, setIsSolved] = useState(() => getSolvedSet().has(fifoId));

  const [language, setLanguage] = useState<Language>(() => loadSavedLang(fifoId));
  const [code, setCode] = useState<string>(() => loadSavedCode(fifoId, loadSavedLang(fifoId)));

  const [runningMode, setRunningMode] = useState<"sample" | "submit" | null>(null);
  const [result, setResult] = useState<JudgeResponse | null>(null);
  const [judgeError, setJudgeError] = useState<string | null>(null);

  // Resizable split pane percentage (left pane width %)
  const [splitPct, setSplitPct] = useState(46);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  // Reload state when navigating to a new problem ID
  useEffect(() => {
    const savedLang = loadSavedLang(fifoId);
    setLanguage(savedLang);
    setCode(loadSavedCode(fifoId, savedLang));
    setIsSolved(getSolvedSet().has(fifoId));
    setResult(null);
    setJudgeError(null);

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetch(`/api/problems/${encodeURIComponent(fifoId)}`, { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) {
          const body = await r.json().catch(() => ({}));
          throw new Error(body.error || `HTTP ${r.status}`);
        }
        return r.json() as Promise<ProblemDetail>;
      })
      .then((data) => setProblem(data))
      .catch((err) => {
        if (err.name !== "AbortError") setError(err.message || "Failed to load problem");
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [fifoId]);

  const handleLanguageChange = (next: Language) => {
    saveCode(fifoId, language, code);
    setLanguage(next);
    saveLang(fifoId, next);
    setCode(loadSavedCode(fifoId, next));
  };

  const handleCodeChange = useCallback(
    (val: string) => {
      setCode(val);
      saveCode(fifoId, language, val);
    },
    [fifoId, language]
  );

  const runJudge = useCallback(
    async (mode: "sample" | "submit") => {
      if (!fifoId || runningMode) return;
      if (!code.trim()) {
        setJudgeError("Editor is empty.");
        return;
      }
      setRunningMode(mode);
      setJudgeError(null);
      try {
        const res = await fetch("/api/judge", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fifo_id: fifoId,
            language,
            code,
            mode,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        const jr = data as JudgeResponse;
        setResult(jr);
        if (mode === "submit" && jr.verdict === "AC") {
          markSolved(fifoId);
          setIsSolved(true);
        }
      } catch (err) {
        setJudgeError((err as Error).message || "Judge request failed");
      } finally {
        setRunningMode(null);
      }
    },
    [fifoId, language, code, runningMode]
  );

  // Keyboard shortcuts: Ctrl+Enter (Run Samples), Ctrl+Shift+Enter (Submit)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        if (e.shiftKey) {
          runJudge("submit");
        } else {
          runJudge("sample");
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [runJudge]);

  // Drag handler for split pane
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!draggingRef.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setSplitPct(Math.max(25, Math.min(72, pct)));
    };
    const onUp = () => {
      draggingRef.current = false;
      document.body.style.cursor = "";
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, []);

  const extensions = useMemo(() => {
    const langExt =
      language === "python" ? python() : language === "cpp" ? cpp() : java();
    return [langExt, editorTheme];
  }, [language]);

  return (
    <div className="flex h-screen flex-col bg-[#111113] text-zinc-100">
      {/* Top Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[#27272A] bg-[#18181B] px-4">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Problems
          </Link>
          <span className="h-4 w-px bg-[#27272A]" />
          <span className="font-mono text-xs text-zinc-400 tabular-nums">{fifoId}</span>
          {problem && (
            <span className="truncate text-sm font-medium text-zinc-100">
              {problem.title}
            </span>
          )}
          {isSolved && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded border border-emerald-800/70 bg-emerald-950/40 px-1.5 py-0.5 text-[11px] font-medium text-emerald-400">
              <Check className="h-3 w-3" />
              Solved
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <select
            value={language}
            onChange={(e) => handleLanguageChange(e.target.value as Language)}
            aria-label="Language"
            className="rounded border border-[#27272A] bg-[#111113] px-2.5 py-1 text-xs text-zinc-200 outline-none focus:border-zinc-500"
          >
            {LANG_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!!runningMode || !problem}
            onClick={() => runJudge("sample")}
            className="inline-flex items-center gap-1.5 rounded border border-[#27272A] bg-[#111113] px-3 py-1 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
            title="Run Samples (Ctrl+Enter)"
          >
            <Play className="h-3 w-3" />
            {runningMode === "sample" ? "Running..." : "Run Samples"}
          </button>
          <button
            type="button"
            disabled={!!runningMode || !problem}
            onClick={() => runJudge("submit")}
            className="inline-flex items-center gap-1.5 rounded border border-zinc-200 bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-950 transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
            title="Submit (Ctrl+Shift+Enter)"
          >
            <Send className="h-3 w-3" />
            {runningMode === "submit" ? "Judging..." : "Submit"}
          </button>
        </div>
      </header>

      {/* Split Pane Body */}
      <div ref={containerRef} className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Pane: Statement & Samples */}
        <section
          style={{ width: `${splitPct}%` }}
          className="h-full overflow-y-auto border-r border-[#27272A] bg-[#18181B] px-6 py-5"
        >
          {loading ? (
            <div className="py-12 text-center text-sm text-zinc-500">Loading problem...</div>
          ) : error || !problem ? (
            <div className="py-12 text-center text-sm text-rose-400">
              {error || "Problem not found"}
            </div>
          ) : (
            <div>
              <div className="mb-4 border-b border-[#27272A] pb-4">
                <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs text-zinc-400 tabular-nums">
                  <span className="font-mono">{problem.id}</span>
                  <span className="text-zinc-600">·</span>
                  <span>Time {formatLimit(problem.time_limit_ms)}</span>
                  <span className="text-zinc-600">·</span>
                  <span>Memory {problem.memory_limit_mb} MB</span>
                  <span className="text-zinc-600">·</span>
                  <span className="font-mono">{problem.output_type}</span>
                  {problem.multi_output && (
                    <span className="rounded border border-amber-900/70 bg-amber-950/30 px-1.5 py-0.5 font-mono text-[11px] text-amber-400">
                      multi_output
                    </span>
                  )}
                </div>
                <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
                  {problem.title}
                </h1>
              </div>

              <div className="fifo-prose">
                <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>
                  {problem.statement
                    .replace(/^\*\*(Input|Output|Constraints|Note|Notes)\*\*[ \t]*\n(?!\n)/gm, "\n\n### $1\n\n")
                    .replace(/\n\*\*(Input|Output|Constraints|Note|Notes)\*\*[ \t]*\n(?!\n)/g, "\n\n### $1\n\n")}
                </ReactMarkdown>
              </div>

              {problem.samples && problem.samples.length > 0 && (
                <div className="mt-6 space-y-4 border-t border-[#27272A] pt-5">
                  <h2 className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                    Samples
                  </h2>
                  {problem.samples.map((s, idx) => (
                    <div
                      key={idx}
                      className="overflow-hidden rounded-md border border-[#27272A] bg-[#111113]"
                    >
                      <div className="grid grid-cols-1 divide-y divide-[#27272A] md:grid-cols-2 md:divide-x md:divide-y-0">
                        <div>
                          <div className="flex items-center justify-between border-b border-[#27272A] px-3 py-1.5">
                            <span className="font-mono text-[11px] text-zinc-400">
                              Input {idx + 1}
                            </span>
                            <CopyButton text={s.input} />
                          </div>
                          <pre className="overflow-x-auto p-3 font-mono text-xs text-zinc-200">
                            {s.input}
                          </pre>
                        </div>
                        <div>
                          <div className="flex items-center justify-between border-b border-[#27272A] px-3 py-1.5">
                            <span className="font-mono text-[11px] text-zinc-400">
                              Output {idx + 1}
                            </span>
                            <CopyButton text={s.output} />
                          </div>
                          <pre className="overflow-x-auto p-3 font-mono text-xs text-zinc-200">
                            {s.output}
                          </pre>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Drag Divider */}
        <div
          role="separator"
          aria-orientation="vertical"
          onMouseDown={() => {
            draggingRef.current = true;
            document.body.style.cursor = "col-resize";
          }}
          className="w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-zinc-600"
        />

        {/* Right Pane: Editor + Verdict Panel */}
        <section className="flex min-w-0 flex-1 flex-col bg-[#111113]">
          <div className="min-h-0 flex-1 overflow-hidden">
            <CodeMirror
              value={code}
              height="100%"
              theme={oneDark}
              extensions={extensions}
              onChange={handleCodeChange}
              basicSetup={{
                lineNumbers: true,
                highlightActiveLineGutter: true,
                foldGutter: false,
                bracketMatching: true,
                closeBrackets: true,
                indentOnInput: true,
                autocompletion: false,
              }}
              className="h-full"
            />
          </div>

          {/* Verdict Panel */}
          <div className="max-h-[42%] shrink-0 overflow-y-auto border-t border-[#27272A] bg-[#18181B] px-4 py-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Verdict
              </span>
              <span className="text-[11px] text-zinc-500">
                Ctrl+Enter Run · Ctrl+Shift+Enter Submit
              </span>
            </div>

            {runningMode ? (
              <div className="py-3 text-xs text-zinc-400">
                {runningMode === "sample" ? "Running sample tests..." : "Judging full test suite..."}
              </div>
            ) : judgeError ? (
              <div className="rounded border border-rose-800/70 bg-rose-950/30 p-3 font-mono text-xs text-rose-300">
                {judgeError}
              </div>
            ) : !result ? (
              <div className="py-2 text-xs text-zinc-500">
                Run samples or submit to see results.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-3 tabular-nums">
                  <span
                    className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-xs font-semibold ${verdictStyle(
                      result.verdict
                    )}`}
                  >
                    {result.verdict}
                  </span>
                  <span className="font-mono text-xs text-zinc-200">
                    {result.passed}/{result.total} passed
                  </span>
                  <span className="text-xs text-zinc-500">·</span>
                  <span className="font-mono text-xs text-zinc-400">
                    {result.mode}
                  </span>
                  <span className="text-xs text-zinc-500">·</span>
                  <span className="font-mono text-xs text-zinc-400">
                    wall {result.wall_ms}ms
                  </span>
                  <span className="font-mono text-xs text-zinc-400">
                    cpu {result.cpu_ms}ms
                  </span>
                </div>

                {result.warning && (
                  <div className="rounded border border-amber-900/70 bg-amber-950/30 px-3 py-2 text-xs text-amber-300">
                    {result.warning}
                  </div>
                )}

                {result.error && (
                  <pre className="max-h-40 overflow-auto rounded border border-[#27272A] bg-[#111113] p-2.5 font-mono text-xs text-zinc-300">
                    {result.error}
                  </pre>
                )}

                {result.first_failure && (
                  <div className="overflow-hidden rounded border border-[#27272A] bg-[#111113]">
                    <div className="border-b border-[#27272A] px-3 py-1.5 font-mono text-[11px] text-zinc-400 tabular-nums">
                      First failure: test #{result.first_failure.index + 1}
                    </div>
                    <div className="grid grid-cols-1 divide-y divide-[#27272A] md:grid-cols-2 md:divide-x md:divide-y-0">
                      <div>
                        <div className="border-b border-[#27272A] px-3 py-1 text-[11px] text-zinc-500">
                          Expected
                        </div>
                        <pre className="max-h-40 overflow-auto p-2.5 font-mono text-xs text-emerald-300">
                          {result.first_failure.expected || "(empty)"}
                        </pre>
                      </div>
                      <div>
                        <div className="border-b border-[#27272A] px-3 py-1 text-[11px] text-zinc-500">
                          Actual
                        </div>
                        <pre className="max-h-40 overflow-auto p-2.5 font-mono text-xs text-rose-300">
                          {result.first_failure.actual || "(empty)"}
                        </pre>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
