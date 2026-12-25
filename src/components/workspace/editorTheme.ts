import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

export const editorTheme = [
  EditorView.theme({
    '&': { backgroundColor: '#0e0e10', color: '#d4d4d8' },
    '.cm-cursor': { borderLeftColor: '#e4e4e7' },
    '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: '#18181b80' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: '#32323a !important' },
  }, { dark: true }),
  syntaxHighlighting(HighlightStyle.define([
    { tag: [t.keyword, t.modifier], color: '#a5a8d6' },
    { tag: [t.string, t.character], color: '#a3bf9a' },
    { tag: [t.number, t.bool], color: '#d1ab86' },
    { tag: [t.typeName, t.className], color: '#8fbcc4' },
    { tag: t.function(t.variableName), color: '#c9c3e0' },
    { tag: t.comment, color: '#71717a', fontStyle: 'italic' },
    { tag: [t.operator, t.punctuation], color: '#a1a1aa' },
  ])),
];
