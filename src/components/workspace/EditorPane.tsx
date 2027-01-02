import { memo, useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import CodeMirror, { type ViewUpdate } from '@uiw/react-codemirror';
import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { python } from '@codemirror/lang-python';
import { rust } from '@codemirror/lang-rust';
import { getCM, vim } from '@replit/codemirror-vim';
import { RotateCcw } from 'lucide-react';
import { getStarterTemplate, languageOptions } from '../../data/templates';
import type { Language } from '../../data/types';
import { draftKey, useAppStore } from '../../store/useAppStore';
import { Button, Select, Toggle } from '../primitives';
import { editorTheme } from './editorTheme';

const DRAFT_DEBOUNCE_MS = 350;

const langs = {
  'C++20': [cpp, 'solution.cpp'],
  'Python 3': [python, 'solution.py'],
  Rust: [rust, 'solution.rs'],
  'Java 21': [java, 'Main.java'],
} as const;

type PendingDraft = {
  problemId: string;
  language: Language;
  value: string;
};

const EditorPane = memo(function EditorPane({
  problemId,
  language,
  isMultiTest = false,
  onReset,
  flushDraftRef,
}: {
  problemId: string;
  language: Language;
  isMultiTest?: boolean;
  strict?: boolean;
  onReset: () => void;
  flushDraftRef?: MutableRefObject<(() => void) | null>;
}) {
  const customTemplate = useAppStore((s) => s.customTemplates[language]);
  const template = customTemplate ?? getStarterTemplate(language, isMultiTest);
  const currentKey = draftKey(problemId, language);
  const storeCode = useAppStore((s) => s.drafts[currentKey]) ?? template;
  const draftSyncError = useAppStore((s) => s.draftSyncErrors[currentKey]);
  const draftSyncing = useAppStore((s) => Boolean(s.draftSyncing[currentKey]));
  const vimOn = useAppStore((s) => s.preferences.vimEnabled);
  const { updateDraft, setLanguage, updatePreferences, retryDraftSync } = useAppStore.getState();

  const [localDraft, setLocalDraft] = useState<{ key: string; value: string } | null>(null);
  const [saved, setSaved] = useState(true);
  const [cursor, setCursor] = useState('Ln 1, Col 1');
  const [mode, setMode] = useState('NORMAL');

  const debounceTimerRef = useRef<number | null>(null);
  const pendingDraftRef = useRef<PendingDraft | null>(null);
  const lastCursorRef = useRef('Ln 1, Col 1');
  const lastModeRef = useRef('NORMAL');
  const vimOnRef = useRef(vimOn);
  vimOnRef.current = vimOn;

  const code = localDraft && localDraft.key === currentKey ? localDraft.value : storeCode;

  const extensions = useMemo(
    () => [...(vimOn ? [vim()] : []), langs[language][0](), editorTheme],
    [language, vimOn],
  );

  const flushDraft = useCallback((updateUi = true) => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const pending = pendingDraftRef.current;
    if (!pending) return;
    pendingDraftRef.current = null;
    useAppStore.getState().updateDraft(pending.problemId, pending.language, pending.value);
    if (updateUi) {
      setLocalDraft(null);
      setSaved(true);
    }
  }, []);

  useEffect(() => {
    if (!flushDraftRef) return;
    flushDraftRef.current = () => flushDraft(true);
    return () => {
      flushDraftRef.current = null;
    };
  }, [flushDraftRef, flushDraft]);

  useEffect(() => {
    lastCursorRef.current = 'Ln 1, Col 1';
    lastModeRef.current = 'NORMAL';
    setCursor('Ln 1, Col 1');
    setMode('NORMAL');
    setSaved(true);
    return () => {
      flushDraft(false);
    };
  }, [problemId, language, flushDraft]);

  useEffect(() => {
    const handlePageHide = () => flushDraft(false);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [flushDraft]);

  const track = useCallback((u: ViewUpdate) => {
    if (u.selectionSet || u.docChanged) {
      const head = u.state.selection.main.head;
      const line = u.state.doc.lineAt(head);
      const nextCursor = `Ln ${line.number}, Col ${head - line.from + 1}`;
      if (nextCursor !== lastCursorRef.current) {
        lastCursorRef.current = nextCursor;
        setCursor(nextCursor);
      }
    }
    if (vimOnRef.current) {
      const state = getCM(u.view)?.state.vim;
      const nextMode = state?.insertMode ? 'INSERT' : state?.visualMode ? 'VISUAL' : 'NORMAL';
      if (nextMode !== lastModeRef.current) {
        lastModeRef.current = nextMode;
        setMode(nextMode);
      }
    }
  }, []);

  const handleChange = useCallback(
    (value: string) => {
      setLocalDraft({ key: currentKey, value });
      setSaved(false);
      pendingDraftRef.current = { problemId, language, value };
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        flushDraft(true);
      }, DRAFT_DEBOUNCE_MS);
    },
    [currentKey, problemId, language, flushDraft],
  );

  return (
    <>
      <div className="@container shrink-0 border-b border-[var(--border)] bg-[var(--surface-0)]">
        <div className="flex h-11 items-center gap-1.5 px-2.5 text-xs @[480px]:gap-2.5 @[480px]:px-3.5">
          <span className="hidden h-7 items-center gap-2 rounded-[5px] border border-[var(--border)] bg-[var(--surface-1)] px-2.5 font-mono text-[11.5px] text-[var(--text-prose)] @[480px]:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]/80" />
            {langs[language][1]}
          </span>

          <div className="ml-auto flex items-center gap-1.5 @[480px]:gap-2.5">
            <Select
              ariaLabel="Editor language"
              value={language}
              onChange={(v) => {
                flushDraft(true);
                const next = v as Language;
                setLanguage(problemId, next);
                // Persist choice across problems so switching language sticks
                updatePreferences({ defaultLanguage: next });
              }}
              options={[...languageOptions]}
              menuAlign="right"
              minWidthClass="min-w-[96px] @[480px]:min-w-[106px]"
            />
            <Toggle
              checked={vimOn}
              onChange={(next) => updatePreferences({ vimEnabled: next })}
              label="Vim"
            />
            <span className="hidden h-4 w-px bg-[var(--border)] @[480px]:block" />
            {draftSyncError && saved && !draftSyncing ? (
              <button
                type="button"
                role="status"
                onClick={() => void retryDraftSync(problemId, language)}
                aria-label={`Sync failed: ${draftSyncError.message}. Click to retry.`}
                title={`${draftSyncError.message} — Click to retry`}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded px-1.5 py-0.5 text-[11.5px] text-[var(--negative)] transition hover:bg-[var(--negative-soft)]"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--negative)]" />
                <span className="hidden @[480px]:inline">
                  {draftSyncError.status === 413 ? 'Draft too large' : 'Sync failed · Retry'}
                </span>
              </button>
            ) : (
              <span
                role="status"
                aria-label={saved && !draftSyncing ? 'Saved' : 'Saving'}
                title={saved && !draftSyncing ? 'Saved' : 'Saving…'}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11.5px] text-[var(--text-muted)]"
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full transition-colors ${
                    saved && !draftSyncing ? 'bg-[var(--positive)]' : 'bg-[var(--warning)]'
                  }`}
                />
                <span className="hidden @[480px]:inline">
                  {saved && !draftSyncing ? 'Saved' : 'Saving…'}
                </span>
              </span>
            )}
            <Button
              size="sm"
              variant="ghost"
              className="h-8 w-8 px-0 text-xs @[480px]:w-auto @[480px]:px-2"
              onClick={() => {
                if (debounceTimerRef.current !== null) {
                  window.clearTimeout(debounceTimerRef.current);
                  debounceTimerRef.current = null;
                }
                pendingDraftRef.current = null;
                setLocalDraft(null);
                updateDraft(problemId, language, template);
                setSaved(true);
                onReset();
              }}
              icon={<RotateCcw size={12} />}
              aria-label="Reset code to template"
              title="Reset code to template"
            >
              <span className="hidden @[480px]:inline">Reset</span>
            </Button>
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden bg-[var(--canvas)]">
        <CodeMirror
          key={`${problemId}:${language}`}
          value={code}
          height="100%"
          theme="none"
          extensions={extensions}
          onUpdate={track}
          onChange={handleChange}
          aria-label="Code editor"
        />
      </div>

      <div className="flex h-7 shrink-0 items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 font-mono text-[10.5px] tabular-nums text-[var(--text-muted)]">
        <span>{cursor}</span>
        <span className="flex items-center gap-3">
          {vimOn && (
            <span className="rounded bg-[var(--surface-2)] px-1.5 py-[1px] text-[10px] text-[var(--text-secondary)]">
              VIM · {mode}
            </span>
          )}
          <span>{language}</span>
        </span>
      </div>
    </>
  );
});

export default EditorPane;
