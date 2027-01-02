import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type MutableRefObject,
} from 'react';
import { Annotation, Compartment, EditorState, Transaction, type Extension } from '@codemirror/state';
import { EditorView, type ViewUpdate } from '@codemirror/view';
import { getDefaultExtensions } from '@uiw/react-codemirror';
import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { python } from '@codemirror/lang-python';
import { rust } from '@codemirror/lang-rust';
import { getCM, Vim, vim, type CodeMirrorV } from '@replit/codemirror-vim';
import { RotateCcw } from 'lucide-react';
import { getStarterTemplate, languageOptions } from '../../data/templates';
import type { Language } from '../../data/types';
import { draftKey, useAppStore } from '../../store/useAppStore';
import { Button, Select, Toggle } from '../primitives';
import { editorTheme } from './editorTheme';

const DRAFT_DEBOUNCE_MS = 350;

const ProgrammaticSync = Annotation.define<boolean>();

const LANGUAGE_META: Record<Language, { filename: string; extension: Extension }> = {
  'C++20': { filename: 'solution.cpp', extension: cpp() },
  'Python 3': { filename: 'solution.py', extension: python() },
  Rust: { filename: 'solution.rs', extension: rust() },
  'Java 21': { filename: 'Main.java', extension: java() },
};

const VIM_EXTENSION: Extension = vim();

const BASE_EXTENSIONS: Extension[] = [
  ...getDefaultExtensions({ theme: 'none' }),
  EditorView.theme({
    '&': { height: '100%' },
    '& .cm-scroller': { height: '100% !important' },
  }),
  EditorView.contentAttributes.of({ 'aria-label': 'Code editor' }),
  editorTheme,
];

interface EditorStatusStore {
  subscribe: (listener: () => void) => () => void;
  getSaved: () => boolean;
  getCursor: () => string;
  getMode: () => string;
  setSaved: (saved: boolean) => void;
  setCursor: (cursor: string) => void;
  setMode: (mode: string) => void;
  reset: () => void;
}

function createEditorStatusStore(): EditorStatusStore {
  let saved = true;
  let cursor = 'Ln 1, Col 1';
  let mode = 'NORMAL';
  const listeners = new Set<() => void>();

  const emit = () => {
    listeners.forEach((listener) => listener());
  };

  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSaved: () => saved,
    getCursor: () => cursor,
    getMode: () => mode,
    setSaved: (next) => {
      if (saved === next) return;
      saved = next;
      emit();
    },
    setCursor: (next) => {
      if (cursor === next) return;
      cursor = next;
      emit();
    },
    setMode: (next) => {
      if (mode === next) return;
      mode = next;
      emit();
    },
    reset: () => {
      if (saved && cursor === 'Ln 1, Col 1' && mode === 'NORMAL') return;
      saved = true;
      cursor = 'Ln 1, Col 1';
      mode = 'NORMAL';
      emit();
    },
  };
}

function resetVimMode(view: EditorView, vimEnabled: boolean) {
  if (!vimEnabled) return;
  const cm = getCM(view);
  const vimState = cm?.state.vim;
  if (!cm || !vimState) return;
  if (vimState.insertMode) {
    Vim.exitInsertMode(cm as CodeMirrorV, true);
  }
  if (vimState.visualMode) {
    Vim.exitVisualMode(cm as CodeMirrorV, false);
  }
}

const SaveIndicator = memo(function SaveIndicator({ store }: { store: EditorStatusStore }) {
  const saved = useSyncExternalStore(store.subscribe, store.getSaved, store.getSaved);
  return (
    <span
      role="status"
      aria-label={saved ? 'Saved' : 'Saving'}
      title={saved ? 'Saved' : 'Saving…'}
      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11.5px] text-[var(--text-muted)]"
    >
      <span
        className={`h-1.5 w-1.5 rounded-full transition-colors ${
          saved ? 'bg-[var(--positive)]' : 'bg-[var(--warning)]'
        }`}
      />
      <span className="hidden @[480px]:inline">{saved ? 'Saved' : 'Saving…'}</span>
    </span>
  );
});

const EditorStatusBar = memo(function EditorStatusBar({
  store,
  vimOn,
  language,
}: {
  store: EditorStatusStore;
  vimOn: boolean;
  language: Language;
}) {
  const cursor = useSyncExternalStore(store.subscribe, store.getCursor, store.getCursor);
  const mode = useSyncExternalStore(store.subscribe, store.getMode, store.getMode);
  return (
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
  );
});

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

  const statusStoreRef = useRef<EditorStatusStore | null>(null);
  if (statusStoreRef.current === null) {
    statusStoreRef.current = createEditorStatusStore();
  }
  const statusStore = statusStoreRef.current;

  const editorContainerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const languageCompartmentRef = useRef<Compartment | null>(null);
  const vimCompartmentRef = useRef<Compartment | null>(null);

  const debounceTimerRef = useRef<number | null>(null);
  const isDirtyRef = useRef(false);
  const activeDocRef = useRef<{ problemId: string; language: Language }>({ problemId, language });
  const lastSyncedDocRef = useRef(storeCode);
  const vimOnRef = useRef(vimOn);
  const lastVimOnRef = useRef(vimOn);
  vimOnRef.current = vimOn;

  const initialPropsRef = useRef({ problemId, language, storeCode, vimOn });
  initialPropsRef.current = { problemId, language, storeCode, vimOn };

  const flushDraft = useCallback(
    (updateUi = true) => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const view = viewRef.current;
      if (!isDirtyRef.current || !view) return;
      isDirtyRef.current = false;
      const value = view.state.doc.toString();
      lastSyncedDocRef.current = value;
      const { problemId: targetProblemId, language: targetLanguage } = activeDocRef.current;
      useAppStore.getState().updateDraft(targetProblemId, targetLanguage, value);
      if (updateUi) {
        statusStore.setSaved(true);
      }
    },
    [statusStore],
  );

  useLayoutEffect(() => {
    const container = editorContainerRef.current;
    if (!container) return;

    const {
      problemId: initProblemId,
      language: initLanguage,
      storeCode: initDoc,
      vimOn: initVimOn,
    } = initialPropsRef.current;

    const languageCompartment = new Compartment();
    const vimCompartment = new Compartment();
    languageCompartmentRef.current = languageCompartment;
    vimCompartmentRef.current = vimCompartment;
    activeDocRef.current = { problemId: initProblemId, language: initLanguage };
    lastSyncedDocRef.current = initDoc;
    lastVimOnRef.current = initVimOn;
    isDirtyRef.current = false;
    statusStore.reset();

    const updateListener = EditorView.updateListener.of((u: ViewUpdate) => {
      if (u.docChanged && !u.transactions.some((tr) => tr.annotation(ProgrammaticSync))) {
        isDirtyRef.current = true;
        statusStore.setSaved(false);
        if (debounceTimerRef.current !== null) {
          window.clearTimeout(debounceTimerRef.current);
        }
        debounceTimerRef.current = window.setTimeout(() => {
          flushDraft(true);
        }, DRAFT_DEBOUNCE_MS);
      }

      if (u.selectionSet || u.docChanged) {
        const head = u.state.selection.main.head;
        const line = u.state.doc.lineAt(head);
        statusStore.setCursor(`Ln ${line.number}, Col ${head - line.from + 1}`);
      }

      if (vimOnRef.current) {
        const state = getCM(u.view)?.state.vim;
        const nextMode = state?.insertMode ? 'INSERT' : state?.visualMode ? 'VISUAL' : 'NORMAL';
        statusStore.setMode(nextMode);
      }
    });

    const state = EditorState.create({
      doc: initDoc,
      extensions: [
        ...BASE_EXTENSIONS,
        updateListener,
        vimCompartment.of(initVimOn ? VIM_EXTENSION : []),
        languageCompartment.of(LANGUAGE_META[initLanguage].extension),
      ],
    });

    const view = new EditorView({ state, parent: container });
    viewRef.current = view;

    return () => {
      flushDraft(false);
      view.destroy();
      viewRef.current = null;
      languageCompartmentRef.current = null;
      vimCompartmentRef.current = null;
    };
  }, [flushDraft, statusStore]);

  useEffect(() => {
    const view = viewRef.current;
    const languageCompartment = languageCompartmentRef.current;
    if (!view || !languageCompartment) return;

    const prev = activeDocRef.current;
    const docTargetChanged = prev.problemId !== problemId || prev.language !== language;

    if (docTargetChanged) {
      flushDraft(false);
      const languageChanged = prev.language !== language;
      activeDocRef.current = { problemId, language };
      lastSyncedDocRef.current = storeCode;

      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: storeCode },
        selection: { anchor: 0 },
        effects: languageChanged
          ? languageCompartment.reconfigure(LANGUAGE_META[language].extension)
          : undefined,
        annotations: [ProgrammaticSync.of(true), Transaction.addToHistory.of(false)],
      });

      resetVimMode(view, vimOnRef.current);
      statusStore.reset();
      return;
    }

    if (!isDirtyRef.current && storeCode !== lastSyncedDocRef.current) {
      lastSyncedDocRef.current = storeCode;
      if (view.state.doc.toString() !== storeCode) {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: storeCode },
          selection: { anchor: 0 },
          annotations: [ProgrammaticSync.of(true), Transaction.addToHistory.of(false)],
        });
        resetVimMode(view, vimOnRef.current);
        statusStore.setCursor('Ln 1, Col 1');
      }
    }
  }, [problemId, language, storeCode, flushDraft, statusStore]);

  useEffect(() => {
    const view = viewRef.current;
    const vimCompartment = vimCompartmentRef.current;
    if (!view || !vimCompartment || lastVimOnRef.current === vimOn) return;
    lastVimOnRef.current = vimOn;
    view.dispatch({
      effects: vimCompartment.reconfigure(vimOn ? VIM_EXTENSION : []),
    });
    statusStore.setMode('NORMAL');
  }, [vimOn, statusStore]);

  useEffect(() => {
    if (!flushDraftRef) return;
    flushDraftRef.current = () => flushDraft(true);
    return () => {
      flushDraftRef.current = null;
    };
  }, [flushDraftRef, flushDraft]);

  useEffect(() => {
    const handlePageHide = () => flushDraft(false);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [flushDraft]);

  return (
    <>
      <div className="@container shrink-0 border-b border-[var(--border)] bg-[var(--surface-0)]">
        <div className="flex h-11 items-center gap-1.5 px-2.5 text-xs @[480px]:gap-2.5 @[480px]:px-3.5">
          <span className="hidden h-7 items-center gap-2 rounded-[5px] border border-[var(--border)] bg-[var(--surface-1)] px-2.5 font-mono text-[11.5px] text-[var(--text-prose)] @[480px]:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]/80" />
            {LANGUAGE_META[language].filename}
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
            <SaveIndicator store={statusStore} />
            <Button
              size="sm"
              variant="ghost"
              className="h-8 w-8 px-0 text-xs @[480px]:w-auto @[480px]:px-2"
              onClick={() => {
                if (debounceTimerRef.current !== null) {
                  window.clearTimeout(debounceTimerRef.current);
                  debounceTimerRef.current = null;
                }
                isDirtyRef.current = false;
                lastSyncedDocRef.current = template;
                const view = viewRef.current;
                if (view) {
                  view.dispatch({
                    changes: { from: 0, to: view.state.doc.length, insert: template },
                    selection: { anchor: 0 },
                    annotations: [ProgrammaticSync.of(true), Transaction.addToHistory.of(false)],
                  });
                  resetVimMode(view, vimOnRef.current);
                }
                statusStore.reset();
                updateDraft(problemId, language, template);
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
        <div ref={editorContainerRef} className="h-full" />
      </div>

      <EditorStatusBar store={statusStore} vimOn={vimOn} language={language} />
    </>
  );
});

export default EditorPane;
