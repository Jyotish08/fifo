import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

export const editorTheme = [
  EditorView.theme(
    {
      '&': {
        backgroundColor: '#0b0b0d',
        color: '#d6dae2',
      },
      '.cm-content': {
        padding: '10px 0',
        caretColor: '#4c8dff',
      },
      '.cm-cursor, .cm-dropCursor': {
        borderLeftColor: '#4c8dff',
        borderLeftWidth: '1.5px',
      },
      '.cm-activeLine': {
        backgroundColor: 'rgba(255, 255, 255, 0.025)',
      },
      '.cm-activeLineGutter': {
        backgroundColor: 'rgba(255, 255, 255, 0.03)',
        color: '#8c92a0',
      },
      '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
        backgroundColor: 'rgba(76, 141, 255, 0.24) !important',
      },
      '.cm-matchingBracket': {
        backgroundColor: 'rgba(255, 255, 255, 0.09)',
        outline: '1px solid rgba(255, 255, 255, 0.16)',
        borderRadius: '2px',
      },
    },
    { dark: true },
  ),
  syntaxHighlighting(
    HighlightStyle.define([
      { tag: [t.keyword, t.modifier, t.controlKeyword], color: '#b4b9f7' },
      { tag: [t.string, t.character, t.special(t.string)], color: '#a9d1a0' },
      { tag: [t.number, t.bool, t.null], color: '#e3ba8c' },
      { tag: [t.typeName, t.className, t.namespace], color: '#82c4e8' },
      { tag: t.function(t.variableName), color: '#d4ccfa' },
      { tag: t.macroName, color: '#8ecae6' },
      { tag: t.comment, color: '#5d6371', fontStyle: 'italic' },
      { tag: [t.operator, t.punctuation], color: '#8c92a0' },
    ]),
  ),
];
