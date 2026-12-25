import { useEffect, useMemo, useState } from 'react';
import CodeMirror, { type ViewUpdate } from '@uiw/react-codemirror';
import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { python } from '@codemirror/lang-python';
import { rust } from '@codemirror/lang-rust';
import { getCM, vim } from '@replit/codemirror-vim';
import { RotateCcw } from 'lucide-react';
import { languageOptions, templates } from '../../data/templates';
import type { Language } from '../../data/types';
import { draftKey, useAppStore } from '../../store/useAppStore';
import { Button } from '../primitives';
import { editorTheme } from './editorTheme';

const langs = { 'C++20': [cpp, 'cpp'], 'Python 3': [python, 'py'], Rust: [rust, 'rs'], 'Java 21': [java, 'java'] } as const;

export default function EditorPane({ problemId, language, onReset }: { problemId: string; language: Language; strict?: boolean; onReset: () => void }) {
  const template = useAppStore((s) => s.customTemplates[language]) ?? templates[language];
  const code = useAppStore((s) => s.drafts[draftKey(problemId, language)]) ?? template;
  const vimOn = useAppStore((s) => s.preferences.vimEnabled);
  const { updateDraft, setLanguage, updatePreferences } = useAppStore.getState();
  const [saved, setSaved] = useState(true);
  const [cursor, setCursor] = useState('Ln 1, Col 1');
  const [mode, setMode] = useState('NORMAL');
  const extensions = useMemo(() => [...(vimOn ? [vim()] : []), langs[language][0](), editorTheme], [language, vimOn]);

  useEffect(() => {
    const timer = window.setTimeout(() => setSaved(true), 400);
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
      <div className="flex h-11 shrink-0 items-center gap-3 border-b border-[#222226] bg-[#131316] px-3.5 text-[12px]">
        <span className="truncate font-mono text-xs text-zinc-300">solution.{langs[language][1]}</span>
        <select value={language} onChange={(e) => setLanguage(problemId, e.target.value as Language)} className="control ml-auto h-7 rounded-md px-2 text-xs text-zinc-300">
          {languageOptions.map((option) => <option key={option}>{option}</option>)}
        </select>
        <button onClick={() => updatePreferences({ vimEnabled: !vimOn })} className="flex items-center gap-1.5 text-xs text-zinc-400 transition hover:text-zinc-100" aria-pressed={vimOn}>
          <span>Vim</span>
          <span className={`relative h-[16px] w-7 rounded-full border transition-colors ${vimOn ? 'border-blue-500 bg-blue-500' : 'border-[#3a3a42] bg-[#242428]'}`}><span className={`absolute left-[2px] top-[2px] h-2.5 w-2.5 rounded-full bg-zinc-100 transition-transform ${vimOn ? 'translate-x-[12px]' : 'translate-x-0'}`} /></span>
        </button>
        <span className="flex items-center gap-1.5 whitespace-nowrap text-xs text-zinc-500">
          <span className={`h-1.5 w-1.5 rounded-full ${saved ? 'bg-emerald-400' : 'bg-zinc-500'}`} />
          {saved ? 'Saved' : 'Saving'}
        </span>
        <Button size="sm" className="h-7 px-2 text-xs" onClick={() => { updateDraft(problemId, language, template); onReset(); }} icon={<RotateCcw size={11} />}>Reset</Button>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        <CodeMirror key={`${problemId}:${language}`} value={code} height="100%" theme="none" extensions={extensions} onUpdate={track}
          onChange={(value) => { setSaved(false); updateDraft(problemId, language, value); }} aria-label="Code editor" />
      </div>
      <div className="flex h-7 shrink-0 items-center justify-between border-t border-[#222226] bg-[#131316] px-3.5 font-mono text-[11px] tabular-nums text-zinc-500">
        <span>{cursor}</span><span>{vimOn ? `VIM · ${mode}` : language}</span>
      </div>
    </>
  );
}
