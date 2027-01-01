import { useEffect, useMemo, useState } from 'react';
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

const langs = {
  'C++20': [cpp, 'solution.cpp'],
  'Python 3': [python, 'solution.py'],
  Rust: [rust, 'solution.rs'],
  'Java 21': [java, 'Main.java'],
} as const;

export default function EditorPane({
  problemId,
  language,
  isMultiTest = false,
  onReset,
}: {
  problemId: string;
  language: Language;
  isMultiTest?: boolean;
  strict?: boolean;
  onReset: () => void;
}) {
  const customTemplate = useAppStore((s) => s.customTemplates[language]);
  const template = customTemplate ?? getStarterTemplate(language, isMultiTest);
  const code = useAppStore((s) => s.drafts[draftKey(problemId, language)]) ?? template;
  const vimOn = useAppStore((s) => s.preferences.vimEnabled);
  const { updateDraft, setLanguage, updatePreferences } = useAppStore.getState();
  const [saved, setSaved] = useState(true);
  const [cursor, setCursor] = useState('Ln 1, Col 1');
  const [mode, setMode] = useState('NORMAL');
  const extensions = useMemo(
    () => [...(vimOn ? [vim()] : []), langs[language][0](), editorTheme],
    [language, vimOn],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setSaved(true), 420);
    return () => window.clearTimeout(timer);
  }, [code]);

  const track = (u: ViewUpdate) => {
    const head = u.state.selection.main.head;
    const line = u.state.doc.lineAt(head);
    setCursor(`Ln ${line.number}, Col ${head - line.from + 1}`);
    const state = getCM(u.view)?.state.vim;
    setMode(state?.insertMode ? 'INSERT' : state?.visualMode ? 'VISUAL' : 'NORMAL');
  };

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
        <CodeMirror
          key={`${problemId}:${language}`}
          value={code}
          height="100%"
          theme="none"
          extensions={extensions}
          onUpdate={track}
          onChange={(value) => {
            setSaved(false);
            updateDraft(problemId, language, value);
          }}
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
}
