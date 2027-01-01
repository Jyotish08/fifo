import { memo, useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import CodeMirror, { type ViewUpdate } from '@uiw/react-codemirror';
import type { Extension } from '@codemirror/state';
import { RotateCcw } from 'lucide-react';
import { getStarterTemplate, languageOptions } from '../../data/templates';
import type { Language } from '../../data/types';
import { draftKey, useAppStore } from '../../store/useAppStore';
import { Button, Select, Toggle } from '../primitives';
import { editorTheme } from './editorTheme';

const DRAFT_DEBOUNCE_MS = 350;

const langFilenames: Record<Language, string> = {
  'C++20': 'solution.cpp',
  'Python 3': 'solution.py',
  Rust: 'solution.rs',
  'Java 21': 'Main.java',
};

const langLoaders: Record<Language, () => Promise<Extension>> = {
  'C++20': () => import('@codemirror/lang-cpp').then((m) => m.cpp()),
  'Python 3': () => import('@codemirror/lang-python').then((m) => m.python()),
  Rust: () => import('@codemirror/lang-rust').then((m) => m.rust()),
  'Java 21': () => import('@codemirror/lang-java').then((m) => m.java()),
};

const langCache = new Map<Language, Extension>();

type VimModule = typeof import('@replit/codemirror-vim');
let cachedVimModule: VimModule | null = null;
let vimModulePromise: Promise<VimModule> | null = null;

function loadVimModule(): Promise<VimModule> {
  if (cachedVimModule) return Promise.resolve(cachedVimModule);
  if (!vimModulePromise) {
    vimModulePromise = import('@replit/codemirror-vim')
      .then((mod) => {
        cachedVimModule = mod;
        return mod;
      })
      .catch((err) => {
        vimModulePromise = null;
        throw err;
      });
  }
  return vimModulePromise;
}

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
  const vimOn = useAppStore((s) => s.preferences.vimEnabled);
  const { updateDraft, setLanguage, updatePreferences } = useAppStore.getState();

  const [localDraft, setLocalDraft] = useState<{ key: string; value: string } | null>(null);
  const [saved, setSaved] = useState(true);
  const [cursor, setCursor] = useState('Ln 1, Col 1');
  const [mode, setMode] = useState('NORMAL');
  const [langExt, setLangExt] = useState<{ language: Language; ext: Extension } | null>(() => {
    const cached = langCache.get(language);
    return cached ? { language, ext: cached } : null;
  });
  const [vimMod, setVimMod] = useState<VimModule | null>(() => (vimOn ? cachedVimModule : null));

  const debounceTimerRef = useRef<number | null>(null);
  const pendingDraftRef = useRef<PendingDraft | null>(null);
  const lastCursorRef = useRef('Ln 1, Col 1');
  const lastModeRef = useRef('NORMAL');
  const vimOnRef = useRef(vimOn);
  vimOnRef.current = vimOn;
  const vimModRef = useRef<VimModule | null>(vimMod);
  vimModRef.current = vimMod;
  const langRequestIdRef = useRef(0);
  const vimRequestIdRef = useRef(0);

  const code = localDraft && localDraft.key === currentKey ? localDraft.value : storeCode;

  useEffect(() => {
    const requestId = ++langRequestIdRef.current;
    const cached = langCache.get(language);
    if (cached) {
      setLangExt((prev) => (prev?.language === language && prev.ext === cached ? prev : { language, ext: cached }));
      return;
    }

    let cancelled = false;
    langLoaders[language]()
      .then((ext) => {
        langCache.set(language, ext);
        if (!cancelled && langRequestIdRef.current === requestId) {
          setLangExt({ language, ext });
        }
      })
      .catch((err) => {
        if (!cancelled && langRequestIdRef.current === requestId) {
          console.error(`Failed to load ${language} syntax grammar:`, err);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [language]);

  useEffect(() => {
    const requestId = ++vimRequestIdRef.current;
    if (!vimOn) {
      setVimMod(null);
      lastModeRef.current = 'NORMAL';
      setMode('NORMAL');
      return;
    }

    if (cachedVimModule) {
      setVimMod(cachedVimModule);
      return;
    }

    let cancelled = false;
    loadVimModule()
      .then((mod) => {
        if (!cancelled && vimRequestIdRef.current === requestId) {
          setVimMod(mod);
        }
      })
      .catch((err) => {
        if (!cancelled && vimRequestIdRef.current === requestId) {
          console.error('Failed to load Vim mode extension:', err);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [vimOn]);

  const activeLangExt = langExt?.language === language ? langExt.ext : null;
  const vimExtension = useMemo(() => (vimOn && vimMod ? vimMod.vim() : null), [vimOn, vimMod]);

  const extensions = useMemo(
    () => [
      ...(vimExtension ? [vimExtension] : []),
      ...(activeLangExt ? [activeLangExt] : []),
      editorTheme,
    ],
    [vimExtension, activeLangExt],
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
    if (vimOnRef.current && vimModRef.current) {
      const state = vimModRef.current.getCM(u.view)?.state.vim;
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
            {langFilenames[language]}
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
            <span
              role="status"
              aria-label={saved ? 'Saved' : 'Saving'}
              title={saved ? 'Saved' : 'Saving…'}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11.5px] text-[var(--text-muted)]"
            >
              <span className={`h-1.5 w-1.5 rounded-full transition-colors ${saved ? 'bg-[var(--positive)]' : 'bg-[var(--warning)]'}`} />
              <span className="hidden @[480px]:inline">{saved ? 'Saved' : 'Saving…'}</span>
            </span>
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
