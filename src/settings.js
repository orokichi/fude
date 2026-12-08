// Settings schema & store
export const SECTIONS = [
  { id: 'appearance', label: '外観' },
  { id: 'editor', label: 'エディター' },
  { id: 'typing', label: '入力補助' },
  { id: 'preview', label: 'プレビュー' },
  { id: 'ai', label: 'AI・Codepilot' },
  { id: 'trace', label: 'Trace Mode' },
  { id: 'data', label: 'データ' },
  { id: 'beta', label: 'ベータ版', cros: true },
];

export const SCHEMA = [
  { key: 'betaLocalSearch', section: 'beta', label: 'ローカル AI で検索を強化', desc: 'コマンドパレット（🔍 / Ctrl+K）で、言葉の意味が近いコマンド・ペン・トレースも見つけます。AI はこの端末の中だけで動き、オフラインでも使えます', type: 'toggle', default: false },
  // appearance
  { key: 'theme', section: 'appearance', label: 'テーマ', desc: 'ライト・ダーク・システムに合わせて自動', type: 'segment', options: [['light', 'ライト'], ['dark', 'ダーク'], ['auto', '自動']], default: 'auto' },
  { key: 'accent', section: 'appearance', label: 'アクセントカラー', desc: 'ボタンや選択色に使われる色', type: 'swatch', options: ['mono', '#2563eb', '#0d9488', '#16a34a', '#ea580c', '#e11d48', '#6d4cf6', '#475569'], default: 'mono' },
  { key: 'editorTheme', section: 'appearance', label: 'エディターの配色', desc: 'シンタックスハイライトの色テーマ', type: 'select', options: [['mono', 'モノクロ（標準）'], ['fude', 'カラー'], ['midnight', 'Midnight'], ['forest', 'Forest'], ['paper', 'Paper'], ['contrast', 'ハイコントラスト']], default: 'mono' },
  { key: 'uiDensity', section: 'appearance', label: 'UIの密度', desc: 'ヘッダーやパネルの余白', type: 'segment', options: [['compact', 'コンパクト'], ['normal', '標準'], ['comfy', 'ゆったり']], default: 'normal' },
  { key: 'dynamicColor', section: 'appearance', label: 'ダイナミックカラー', desc: 'アクセントやシステムの色から、画面全体の配色を自動で作ります（モノクロのアクセントなら白黒のまま）', type: 'segment', options: [['accent', 'アクセントから'], ['system', 'システムの色'], ['off', 'オフ']], default: 'accent' },
  { key: 'motion', section: 'appearance', label: '動き（Expressive モーション）', desc: 'ボタンの形の変化やバネのようなアニメーション', type: 'segment', options: [['full', 'たっぷり'], ['subtle', '控えめ'], ['off', 'オフ']], default: 'full' },
  { key: 'layout', section: 'appearance', label: 'レイアウト', desc: 'エディターとプレビューの配置', type: 'segment', options: [['top', '上にエディター'], ['left', '左にエディター'], ['right', '右にエディター']], default: 'top' },
  { key: 'editorArrange', section: 'appearance', label: 'エディターの並べ方', desc: '3つを並べるか、タブで切り替えるか', type: 'segment', options: [['columns', '並べる'], ['tabs', 'タブ']], default: 'columns' },
  // editor
  { key: 'fontFamily', section: 'editor', label: 'フォント', type: 'select', options: [['JetBrains Mono', 'JetBrains Mono'], ['Fira Code', 'Fira Code'], ['Source Code Pro', 'Source Code Pro'], ['ui-monospace', 'システム等幅']], default: 'JetBrains Mono' },
  { key: 'fontSize', section: 'editor', label: 'フォントサイズ', type: 'range', min: 10, max: 24, step: 1, unit: 'px', default: 14 },
  { key: 'lineHeight', section: 'editor', label: '行の高さ', type: 'range', min: 1.2, max: 2.2, step: 0.1, unit: '', default: 1.6 },
  { key: 'ligatures', section: 'editor', label: 'リガチャ', desc: '=> や !== をつなげて表示', type: 'toggle', default: true },
  { key: 'lineNumbers', section: 'editor', label: '行番号', type: 'toggle', default: true },
  { key: 'activeLine', section: 'editor', label: '現在行をハイライト', type: 'toggle', default: true },
  { key: 'lineWrap', section: 'editor', label: '行を折り返す', type: 'toggle', default: false },
  { key: 'folding', section: 'editor', label: 'コードの折りたたみ', type: 'toggle', default: true },
  { key: 'showWhitespace', section: 'editor', label: '空白文字を表示', type: 'toggle', default: false },
  { key: 'indentGuides', section: 'editor', label: 'インデントの縦線', type: 'toggle', default: true },
  { key: 'cursorBlink', section: 'editor', label: 'カーソル点滅の速さ', type: 'range', min: 0, max: 1600, step: 100, unit: 'ms', desc: '0 で点滅しない', default: 1200 },
  { key: 'keymap', section: 'editor', label: 'キーバインド', type: 'segment', options: [['default', '標準'], ['vim', 'Vim']], default: 'default' },
  // typing
  { key: 'tabSize', section: 'typing', label: 'タブ幅', type: 'segment', options: [[2, '2'], [4, '4'], [8, '8']], default: 2 },
  { key: 'useTabs', section: 'typing', label: 'タブ文字でインデント', type: 'toggle', default: false },
  { key: 'closeBrackets', section: 'typing', label: '括弧・クォートを自動で閉じる', type: 'toggle', default: true },
  { key: 'autocomplete', section: 'typing', label: '入力候補を表示', type: 'toggle', default: true },
  { key: 'emmet', section: 'typing', label: 'Emmet', desc: 'div.box>p*3 を Tab で展開', type: 'toggle', default: true },
  { key: 'autoSave', section: 'typing', label: '自動保存', desc: '書いた内容をブラウザに自動保存', type: 'toggle', default: true },
  // preview
  { key: 'autoRun', section: 'preview', label: '自動でプレビュー更新', type: 'toggle', default: true },
  { key: 'runDelay', section: 'preview', label: '更新までの待ち時間', type: 'range', min: 100, max: 3000, step: 100, unit: 'ms', default: 600 },
  { key: 'showConsole', section: 'preview', label: 'コンソールを表示', type: 'toggle', default: true },
  { key: 'previewBg', section: 'preview', label: 'プレビューの背景', type: 'segment', options: [['white', '白'], ['checker', 'チェッカー'], ['theme', 'テーマ色']], default: 'white' },
  // ai
  { key: 'groqKey', section: 'ai', label: 'Groq Console API キー', desc: 'console.groq.com/keys で発行。このブラウザ内だけに保存されます', type: 'secret', default: '' },
  { key: 'arenaKey', section: 'ai', label: 'Arena API キー', desc: 'platform.arena.ai の Keys で発行（Arena API、招待制プレビュー）。このブラウザ内だけに保存されます', type: 'secret', default: '' },
  { key: 'geminiKey', section: 'ai', label: 'Gemini API キー', desc: 'aistudio.google.com/apikey で発行（「AQ.」で始まるキー）。このブラウザ内だけに保存されます', type: 'secret', default: '' },
  { key: 'model', section: 'ai', label: 'AI モデル', type: 'model', default: 'openai/gpt-oss-120b' },
  { key: 'reasoning', section: 'ai', label: '推論の深さ', desc: 'GPT OSS などの推論モデルで使われます', type: 'segment', options: [['low', '速い'], ['medium', '標準'], ['high', 'じっくり']], default: 'low' },
  { key: 'temperature', section: 'ai', label: '創造性（temperature）', type: 'range', min: 0, max: 1.5, step: 0.1, unit: '', default: 0.4 },
  { key: 'autoApply', section: 'ai', label: 'AIの編集をリアルタイムで自動反映', desc: 'オフにすると「適用」ボタンを押すまで反映しません', type: 'toggle', default: true },
  { key: 'aiLanguage', section: 'ai', label: 'AIの返答言語', type: 'segment', options: [['ja', '日本語'], ['en', 'English']], default: 'ja' },
  { key: 'useProxy', section: 'ai', label: 'プロキシ経由で接続', desc: 'ネットワークで直接つながらない時だけオン', type: 'toggle', default: false },
  // trace
  { key: 'ghostOpacity', section: 'trace', label: 'Ghost の透け具合', type: 'range', min: 0.1, max: 0.8, step: 0.05, unit: '', default: 0.35 },
  { key: 'traceLevel', section: 'trace', label: 'トレースモードの難しさ', type: 'segment', options: [['beginner', 'はじめて'], ['basic', '初級'], ['intermediate', '中級']], default: 'beginner' },
  { key: 'traceComments', section: 'trace', label: 'トレースモードに解説コメントを入れる', type: 'toggle', default: true },
  { key: 'ghostDiff', section: 'trace', label: 'Ghost 中に違う行をマーク', type: 'toggle', default: true },
];

const KEY = 'fude.settings';
const defaults = Object.fromEntries(SCHEMA.map((s) => [s.key, s.default]));
let state = { ...defaults, ...safeParse(localStorage.getItem(KEY)) };
if (!state.v2) { // v2: monochrome rebrand
  if (state.accent === '#6d4cf6') state.accent = 'mono';
  if (state.editorTheme === 'fude') state.editorTheme = 'mono';
  state.v2 = true;
  localStorage.setItem(KEY, JSON.stringify(state));
}
const listeners = new Set();

function safeParse(s) { try { return JSON.parse(s) || {}; } catch { return {}; } }

export const settings = {
  get: (k) => state[k],
  all: () => ({ ...state }),
  set(k, v) {
    state[k] = v;
    localStorage.setItem(KEY, JSON.stringify(state));
    listeners.forEach((fn) => fn(k, v));
  },
  reset() {
    const key = state.groqKey, gkey = state.geminiKey, akey = state.arenaKey;
    state = { ...defaults, groqKey: key, geminiKey: gkey, arenaKey: akey };
    localStorage.setItem(KEY, JSON.stringify(state));
    listeners.forEach((fn) => fn('*'));
  },
  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};
