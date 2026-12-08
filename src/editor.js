import { EditorState, Prec, Compartment, StateEffect, StateField, RangeSetBuilder } from '@codemirror/state';
import {
  EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection,
  dropCursor, rectangularSelection, crosshairCursor, highlightSpecialChars, highlightWhitespace,
  ViewPlugin, Decoration, GutterMarker, gutter,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap, acceptCompletion } from '@codemirror/autocomplete';
import { extraCompletions } from './completions.js';
import {
  syntaxHighlighting, HighlightStyle, indentOnInput, bracketMatching, foldGutter, foldKeymap, indentUnit,
} from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { javascript } from '@codemirror/lang-javascript';
import { markdown } from '@codemirror/lang-markdown';
// 軽量化: Vim と Emmet は使うときだけ読み込む
const lazy = { vim: null, emmet: null };
const views = new Set();
function need(name) {
  if (lazy[name] !== null) return;
  lazy[name] = false; // loading
  const p = name === 'vim' ? import('@replit/codemirror-vim') : import('@emmetio/codemirror6-plugin');
  p.then((m) => { lazy[name] = m; views.forEach((v) => v.reconfigure()); }).catch(() => { lazy[name] = null; });
}
import { settings } from './settings.js';

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.moduleKeyword, t.controlKeyword, t.operatorKeyword], color: 'var(--tk-keyword)' },
  { tag: [t.tagName], color: 'var(--tk-tag)' },
  { tag: [t.attributeName, t.propertyName], color: 'var(--tk-attr)' },
  { tag: [t.string, t.special(t.string), t.attributeValue, t.regexp], color: 'var(--tk-string)' },
  { tag: [t.number, t.bool, t.null, t.atom, t.unit], color: 'var(--tk-number)' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--tk-comment)', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--tk-fn)' },
  { tag: [t.definition(t.variableName), t.variableName], color: 'var(--tk-var)' },
  { tag: [t.className, t.typeName, t.constant(t.variableName)], color: 'var(--tk-class)' },
  { tag: [t.operator, t.punctuation, t.bracket, t.angleBracket], color: 'var(--tk-punct)' },
  { tag: [t.color, t.keyword], color: 'var(--tk-keyword)' },
  { tag: t.heading, fontWeight: '700', color: 'var(--tk-tag)' },
  { tag: t.invalid, color: 'var(--danger)' },
]);

const baseTheme = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--ed-bg)', color: 'var(--ed-fg)', fontSize: 'var(--ed-size)' },
  '.cm-scroller': { fontFamily: 'var(--ed-font)', lineHeight: 'var(--ed-lh)', fontVariantLigatures: 'var(--ed-lig)' },
  '.cm-content': { caretColor: 'var(--accent)', padding: '10px 0' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--ed-sel) !important' },
  '.cm-gutters': { backgroundColor: 'var(--ed-bg)', color: 'var(--ed-gutter)', border: 'none' },
  '.cm-activeLine': { backgroundColor: 'var(--ed-active)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--ed-fg)' },
  '.cm-matchingBracket': { backgroundColor: 'var(--ed-match)', outline: 'none' },
  '.cm-foldPlaceholder': { background: 'var(--surface-3)', border: 'none', color: 'var(--muted)' },
  '.cm-tooltip': { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: '10px', boxShadow: 'var(--shadow)', overflow: 'hidden' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { background: 'var(--accent)', color: 'var(--on-accent)' },
  '.cm-panels': { background: 'var(--surface-2)', color: 'var(--fg)' },
  '.cm-searchMatch': { backgroundColor: 'var(--ed-match)' },
  '.cm-highlightSpace': { backgroundImage: 'radial-gradient(circle at 50% 55%, var(--ed-gutter) 12%, transparent 15%)', opacity: '.7' },
});

// ---- indent guides ----
function indentGuidePlugin() {
  return ViewPlugin.fromClass(class {
    constructor(view) { this.decorations = this.build(view); }
    update(u) { if (u.docChanged || u.viewportChanged) this.decorations = this.build(u.view); }
    build(view) {
      const b = new RangeSetBuilder();
      const size = view.state.tabSize;
      for (const { from, to } of view.visibleRanges) {
        for (let pos = from; pos <= to;) {
          const line = view.state.doc.lineAt(pos);
          const m = line.text.match(/^ +/);
          if (m) for (let k = 0; k + size <= m[0].length; k += size) b.add(line.from + k, line.from + k + 1, guideMark);
          pos = line.to + 1;
        }
      }
      return b.finish();
    }
  }, { decorations: (v) => v.decorations });
}
const guideMark = Decoration.mark({ class: 'cm-guide' });

// ---- line marks (used by Ghost diff and "自分で直す") ----
export const setLineMarks = StateEffect.define();
const lineMarkDeco = { diff: Decoration.line({ class: 'cm-line-diff' }), focus: Decoration.line({ class: 'cm-line-focus' }), extra: Decoration.line({ class: 'cm-line-extra' }) };
class DotMarker extends GutterMarker { constructor(k) { super(); this.k = k; } toDOM() { const s = document.createElement('span'); s.className = 'cm-diff-dot ' + this.k; return s; } }
const lineMarkField = StateField.define({
  create: () => Decoration.none,
  update(val, tr) {
    val = val.map(tr.changes);
    for (const e of tr.effects) if (e.is(setLineMarks)) {
      const b = new RangeSetBuilder();
      const doc = tr.state.doc;
      for (const { line, kind } of e.value.sort((a, b) => a.line - b.line)) {
        if (line < 1 || line > doc.lines) continue;
        b.add(doc.line(line).from, doc.line(line).from, lineMarkDeco[kind] || lineMarkDeco.diff);
      }
      val = b.finish();
    }
    return val;
  },
  provide: (f) => EditorView.decorations.from(f),
});
const markGutter = gutter({
  class: 'cm-mark-gutter',
  markers: (view) => {
    const b = new RangeSetBuilder();
    view.state.field(lineMarkField).between(0, view.state.doc.length, (from, _to, deco) => {
      const k = deco.spec.class.replace('cm-line-', '');
      b.add(from, from, new DotMarker(k));
    });
    return b.finish();
  },
});

const LANGS = { html: () => html({ autoCloseTags: true }), css: () => css(), js: () => javascript(), ts: () => javascript({ typescript: true }), jsx: () => javascript({ jsx: true }), json: () => javascript(), md: () => markdown(), text: () => [] };
/** file extension → editor language */
export const langOf = (path = '') => ({ html: 'html', htm: 'html', svg: 'html', xml: 'html', vue: 'html', css: 'css', scss: 'css', js: 'js', mjs: 'js', cjs: 'js', ts: 'ts', tsx: 'jsx', jsx: 'jsx', json: 'json', md: 'md', markdown: 'md' })[path.split('.').pop().toLowerCase()] || 'text';
const EMMET_SYNTAX = { html: 'html', css: 'css' };

function configured(lang, ro) {
  const s = settings.all();
  const ext = [];
  if (s.keymap === 'vim' && !ro) { if (lazy.vim) ext.push(lazy.vim.vim()); else need('vim'); }
  if (s.lineNumbers) ext.push(lineNumbers(), highlightActiveLineGutter());
  if (s.activeLine && !ro) ext.push(highlightActiveLine());
  if (s.lineWrap) ext.push(EditorView.lineWrapping);
  if (s.folding) ext.push(foldGutter({ openText: '▾', closedText: '▸' }));
  if (s.showWhitespace) ext.push(highlightWhitespace());
  if (s.indentGuides) ext.push(indentGuidePlugin());
  ext.push(EditorState.tabSize.of(Number(s.tabSize)), indentUnit.of(s.useTabs ? '\t' : ' '.repeat(Number(s.tabSize))));
  if (s.closeBrackets && !ro) ext.push(closeBrackets(), keymap.of(closeBracketsKeymap));
  if (s.autocomplete && !ro) ext.push(extraCompletions[lang] || [], autocompletion({ icons: true, activateOnTyping: true, maxRenderedOptions: 40 }), Prec.highest(keymap.of([{ key: 'Tab', run: acceptCompletion }, ...completionKeymap])));
  if (s.emmet && EMMET_SYNTAX[lang] && !ro) { if (lazy.emmet) ext.push(lazy.emmet.abbreviationTracker({ syntax: EMMET_SYNTAX[lang] }), keymap.of([{ key: 'Tab', run: lazy.emmet.expandAbbreviation }])); else need('emmet'); }
  ext.push(drawSelection({ cursorBlinkRate: Number(s.cursorBlink) }));
  return ext;
}

export function createEditor(parent, { lang, doc = '', onChange, onSelection, readOnly = false } = {}) {
  const conf = new Compartment();
  const roComp = new Compartment();
  const state = EditorState.create({
    doc,
    extensions: [
      conf.of(configured(lang, readOnly)),
      highlightSpecialChars(), history(), dropCursor(), EditorState.allowMultipleSelections.of(true),
      indentOnInput(), syntaxHighlighting(highlight), bracketMatching(), rectangularSelection(), crosshairCursor(),
      highlightSelectionMatches(), lineMarkField, markGutter,
      keymap.of([...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, indentWithTab]),
      (LANGS[lang] || LANGS.text)(), baseTheme,
      roComp.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) onChange?.(u.state.doc.toString(), u);
        if (u.selectionSet || u.focusChanged || u.geometryChanged) onSelection?.(u.view);
      }),
    ],
  });
  const view = new EditorView({ state, parent });
  view.fudeLang = lang;
  views.add(view);
  const destroy = view.destroy.bind(view); view.destroy = () => { views.delete(view); destroy(); };
  view.reconfigure = () => view.dispatch({ effects: conf.reconfigure(configured(lang, readOnly)) });
  view.setDoc = (text, userEvent = 'set') => {
    const cur = view.state.doc.toString();
    if (cur === text) return;
    // minimal change: keep common prefix/suffix so scroll/cursor feel natural while AI streams
    let a = 0; while (a < cur.length && a < text.length && cur[a] === text[a]) a++;
    let b = 0; while (b < cur.length - a && b < text.length - a && cur[cur.length - 1 - b] === text[text.length - 1 - b]) b++;
    view.dispatch({ changes: { from: a, to: cur.length - b, insert: text.slice(a, text.length - b) }, userEvent });
  };
  view.markLines = (marks) => view.dispatch({ effects: setLineMarks.of(marks) });
  return view;
}

export function applyEditorCssVars() {
  const s = settings.all();
  const r = document.documentElement.style;
  r.setProperty('--ed-font', `'${s.fontFamily}', 'JetBrains Mono', ui-monospace, monospace`);
  r.setProperty('--ed-size', s.fontSize + 'px');
  r.setProperty('--ed-lh', String(s.lineHeight));
  r.setProperty('--ed-lig', s.ligatures ? 'normal' : 'none');
  document.documentElement.dataset.etheme = s.editorTheme;
}
