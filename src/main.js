import * as fs from './storage.js';
import './styles.css';
import LZString from 'lz-string';
import { settings } from './settings.js';
import { icon, brandIcon } from './icons.js';
import { initLaptop } from './laptop.js';
import { initBeta } from './beta.js';
import { initStudio } from './studio/index.js';
import { createEditor, applyEditorCssVars } from './editor.js';
import { indentSelection } from '@codemirror/commands';
import { buildDocument, DEVICES, escapeHtml } from './preview.js';
import { openSettings } from './settings-ui.js';
import { initPilot } from './pilot.js';
import { initTrace } from './trace.js';
import { modelList } from './ai.js';

const LANGS = [
  { id: 'html', label: 'HTML', color: '#e34f26' },
  { id: 'css', label: 'CSS', color: '#2965f1' },
  { id: 'js', label: 'JS', color: '#e8b500' },
];

const STARTER = {
  title: 'はじめてのペン',
  html: `<main class="card">
  <h1>こんにちは、Code Studio！</h1>
  <p>左上のエディターで HTML・CSS・JS を書くと、ここにすぐ反映されます。</p>
  <button id="btn">押してみて</button>
</main>`,
  css: `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  font-family: system-ui, sans-serif;
  background: #f4f4f4;
}

.card {
  padding: 32px 40px;
  border-radius: 20px;
  background: white;
  box-shadow: 0 20px 50px rgb(0 0 0 / 0.08);
  text-align: center;
}

button {
  padding: 10px 22px;
  border: 0;
  border-radius: 999px;
  background: #111;
  color: white;
  font-size: 16px;
  cursor: pointer;
}`,
  js: `const btn = document.getElementById('btn');
let count = 0;

btn.addEventListener('click', () => {
  count++;
  btn.textContent = count + ' 回押しました';
  console.log('クリック', count);
});`,
};

// ---------------- state ----------------
const app = {
  editors: {},
  pen: null,
  activeTab: 'html',
  traceActive: false,
  previewSource: 'mine', // or 'ref'
  device: 'auto',
  rotated: false,
  zoom: 'fit',
  customW: null,
  consoleFilter: 'all',
  logs: [],
  icon,
  settings,
  toast,
  LANGS,
};
window.fude = app; // handy for debugging

// ---------------- pens storage ----------------
const PENS = 'fude.pens';
const loadPens = () => { try { return JSON.parse(localStorage.getItem(PENS)) || {}; } catch { return {}; } };
const savePens = (p) => localStorage.setItem(PENS, JSON.stringify(p));
const fsWrite = (pen) => fs.writePen(pen).catch((e) => { console.warn(e); toast('フォルダーへの保存に失敗しました: ' + e.message, 'error'); });
const uid = () => Math.random().toString(36).slice(2, 10);

function newPen(data = STARTER) {
  return { id: uid(), title: data.title || '無題のペン', html: data.html || '', css: data.css || '', js: data.js || '', created: Date.now(), updated: Date.now() };
}
app.currentCode = () => ({ html: app.editors.html.state.doc.toString(), css: app.editors.css.state.doc.toString(), js: app.editors.js.state.doc.toString() });

function persist(silent) {
  const pens = loadPens();
  Object.assign(app.pen, app.currentCode(), { title: titleInput.value || '無題のペン', updated: Date.now() });
  pens[app.pen.id] = app.pen;
  savePens(pens);
  localStorage.setItem('fude.current', app.pen.id);
  fsWrite({ ...app.pen });
  setSaved(true);
  if (!silent) toast(fs.fsState() === 'connected' ? `「${fs.folderName()}」フォルダーに保存しました` : '保存しました（ブラウザ内）');
}
app.persist = persist;

function loadPen(pen) {
  app.pen = pen;
  titleInput.value = pen.title;
  for (const l of LANGS) app.editors[l.id].setDoc(pen[l.id] || '', 'load');
  localStorage.setItem('fude.current', pen.id);
  setSaved(true);
  run();
}
app.loadPen = loadPen;
app.getPen = (id) => loadPens()[id];

// ---------------- DOM ----------------
const root = document.getElementById('app');

// view-only (公開ページ)
const hash = location.hash;

function decodePen(s) {
  try { return JSON.parse(LZString.decompressFromEncodedURIComponent(s)); } catch { return null; }
}
function encodePen(p) {
  return LZString.compressToEncodedURIComponent(JSON.stringify({ title: p.title, html: p.html, css: p.css, js: p.js }));
}

function renderPublished(data) {
  const pen = decodePen(data);
  document.title = (pen?.title || 'Code Studio Pen') + ' — Code Studio';
  if (!pen) { root.innerHTML = '<div class="pub-error">このリンクは壊れているようです。</div>'; return; }
  root.innerHTML = `<div class="pub"><iframe class="pub-frame" sandbox="allow-scripts allow-modals allow-forms allow-popups allow-popups-to-escape-sandbox" title="${escapeHtml(pen.title)}"></iframe>
  <a class="pub-badge" href="/#/p/${data}" title="Code Studio でコードを見る・編集する"><img src="/icon.svg" alt="" width="20" height="20"><span>${escapeHtml(pen.title)}</span><b>コードを見る</b></a></div>`;
  root.querySelector('.pub-frame').srcdoc = buildDocument(pen, { hook: false, title: pen.title });
}

let titleInput, stage, editorsEl, previewEl, frame, viewport, deviceBox, consoleEl, consoleList, sizeReadout, statusEl;

function boot() {
  applyTheme();
  applyEditorCssVars();
  root.innerHTML = `
  <header class="topbar">
    <a class="brand" href="/#/home" title="ホーム (Ctrl+Shift+H)">
      <img src="/icon.svg" alt="" width="30" height="30"><span>Code Studio</span>
    </a>
    <div class="title-wrap"><input class="pen-title" maxlength="80" spellcheck="false" aria-label="ペンのタイトル"><span class="saved-dot" title="保存状態"></span></div>
    <div class="top-actions">
      <span class="offline-badge" title="オフライン">${icon('offline', 15)}<span>オフライン</span></span>
      <button class="btn ghost-btn" data-act="pilot" title="AI アシスタント (Ctrl+I)">${icon('pilot')}<span>AI</span></button>
      <button class="btn ghost-btn" data-act="trace" title="Trace Mode">${icon('trace')}<span>Trace Mode</span></button>
      <span class="sep"></span>
      <button class="icon-btn" data-act="preview" title="プレビューを隠す (Ctrl+Shift+P)">${icon('eye')}</button>
      <button class="btn" data-act="run" title="実行 (Ctrl+Enter)">${icon('play')}<span>実行</span></button>
      <button class="btn" data-act="save" title="保存 (Ctrl+S)">${icon('save')}<span>保存</span></button>
      <button class="btn primary" data-act="share" title="公開">${icon('share')}<span>公開</span></button>
      <span class="sep"></span>
      <button class="icon-btn" data-act="pens" title="マイペン">${icon('folder')}</button>
      <button class="icon-btn" data-act="new" title="新しいペン">${icon('plus')}</button>
      <button class="icon-btn wco-only" data-act="layout" title="レイアウト切替">${icon('layoutTop')}</button>
      <button class="icon-btn wco-only" data-act="console" title="コンソール表示切替">${icon('terminal')}</button>
      <button class="icon-btn wco-only" data-act="format" title="整形">${icon('format')}</button>
      <button class="icon-btn" data-act="theme" title="テーマ切替"></button>
      <button class="icon-btn" data-act="palette" title="コマンド (Esc)">${icon('search')}</button>
      <button class="icon-btn" data-act="settings" title="設定 (Ctrl+,)">${icon('settings')}</button>
      <button class="user-btn" data-act="user" title="@${escapeHtml(app.user?.login || '')}"><img src="${escapeHtml(app.user?.avatar || '/icon.svg')}" alt="" width="28" height="28"></button>
    </div>
  </header>
  <div class="shell">
    <aside class="pilot" hidden></aside>
    <div class="resizer pilot-resizer" hidden></div>
    <section class="stage">
      <div class="code-area">
        <div class="trace-ref" hidden></div>
        <div class="editors"></div>
      </div>
      <div class="resizer stage-resizer"></div>
      <div class="preview">
        <div class="pv-bar">
          <div class="pv-left">
            <span class="pv-status"><i></i><span>準備中</span></span>
            <div class="seg pv-source" hidden><button data-src="mine" class="on">自分</button><button data-src="ref">トレースモード</button></div>
          </div>
          <div class="seg pv-devices">${DEVICES.map((d) => `<button data-dev="${d.id}" title="${d.label}" class="${d.id === 'auto' ? 'on' : ''}">${icon(d.icon, 16)}</button>`).join('')}</div>
          <div class="pv-right">
            <span class="pv-size"></span>
            <button class="icon-btn sm" data-pv="zoomOut" title="縮小">${icon('zoomOut', 16)}</button>
            <button class="pv-zoom" data-pv="zoomFit" title="フィット">Fit</button>
            <button class="icon-btn sm" data-pv="zoomIn" title="拡大">${icon('zoomIn', 16)}</button>
            <button class="icon-btn sm" data-pv="rotate" title="回転">${icon('rotate', 16)}</button>
            <button class="icon-btn sm" data-pv="grid" title="背景切替">${icon('grid', 16)}</button>
            <button class="icon-btn sm" data-pv="reload" title="再読み込み">${icon('refresh', 16)}</button>
            <button class="icon-btn sm" data-pv="open" title="新しいタブで開く">${icon('external', 16)}</button>
            <button class="icon-btn sm" data-pv="full" title="全画面">${icon('fullscreen', 16)}</button>
          </div>
        </div>
        <div class="pv-viewport">
          <div class="pv-device"><div class="pv-notch"></div><iframe class="pv-frame" title="プレビュー" sandbox="allow-scripts allow-modals allow-forms allow-popups allow-pointer-lock"></iframe><div class="pv-handle" title="ドラッグで幅を変更"></div></div>
        </div>
        <div class="console">
          <div class="console-head">
            <button class="console-toggle">${icon('terminal', 15)}<span>コンソール</span><b class="cnt err" hidden></b><b class="cnt warn" hidden></b></button>
            <div class="seg tiny console-filter"><button data-f="all" class="on">すべて</button><button data-f="error">エラー</button><button data-f="warn">警告</button><button data-f="log">ログ</button></div>
            <button class="icon-btn sm" data-c="clear" title="クリア">${icon('trash', 15)}</button>
          </div>
          <div class="console-list"></div>
          <form class="console-input"><span>›</span><input placeholder="JavaScript を実行（例: document.title）" spellcheck="false"></form>
        </div>
      </div>
    </section>
  </div>
  <div class="sel-bubble" hidden>
    <button data-sb="ask">${icon('chat', 15)}質問</button>
    <button data-sb="edit">${icon('wand', 15)}AIで編集</button>
    <button data-sb="ctx">${icon('attach', 15)}コンテキストに追加</button>
  </div>
  <div class="toasts"></div>`;

  titleInput = root.querySelector('.pen-title');
  stage = root.querySelector('.stage');
  editorsEl = root.querySelector('.editors');
  previewEl = root.querySelector('.preview');
  frame = root.querySelector('.pv-frame');
  viewport = root.querySelector('.pv-viewport');
  deviceBox = root.querySelector('.pv-device');
  consoleEl = root.querySelector('.console');
  consoleList = root.querySelector('.console-list');
  sizeReadout = root.querySelector('.pv-size');
  statusEl = root.querySelector('.pv-status');
  app.frame = frame;

  app.previewHidden = localStorage.getItem('cp.previewHidden') === '1';
  buildEditors();
  wireTopbar();
  wirePreview();
  wireResizers();
  wireSelectionBubble();
  applyLayout();
  updateThemeButton();

  app.pilot = initPilot(app, root.querySelector('.pilot'));
  app.trace = initTrace(app, root.querySelector('.trace-ref'));

  // load pen
  let pen = null;
  if (hash.startsWith('#/p/')) {
    const d = decodePen(hash.slice(4));
    if (d) { pen = newPen(d); pen.title = d.title + '（コピー）'; toast('共有されたペンを開きました。編集すると自分のペンとして保存されます'); }
    history.replaceState(null, '', '/');
  }
  if (!pen) {
    const pens = loadPens();
    pen = pens[localStorage.getItem('fude.current')] || Object.values(pens).sort((a, b) => b.updated - a.updated)[0] || newPen();
  }
  loadPen(pen);
  initStorage();

  settings.on(onSettingChange);
  const netState = () => {
    const off = !navigator.onLine;
    app.offline = off;
    document.documentElement.classList.toggle('offline', off);
    if (off) app.pilot?.close();
  };
  netState();
  window.addEventListener('online', () => { netState(); toast('オンラインに戻りました'); });
  window.addEventListener('offline', () => { netState(); toast(document.documentElement.classList.contains('local-ai') ? 'オフラインです。ローカル Codepilot に切り替えました' : 'オフラインです。AI 機能は使えませんが、編集とトレースは続けられます'); });
  app.trace.restore();
  app.formatEditor = formatEditor;
  app.laptop = initLaptop(app, root, { icon, settings, brandIcon });
  initBeta(app).then(() => app.syncLocalAi?.());
  initStudio(app);
  app.syncLocalAi = async () => { const { localReady } = await import('./ai.js'); document.documentElement.classList.toggle('local-ai', localReady()); };
  app.listPens = () => Object.values(loadPens()).sort((a, b) => b.updated - a.updated);
  app.openPen = (id) => { const p = loadPens()[id]; if (p) { persist(true); loadPen(p); toast(`「${p.title}」を開きました`); } };
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { applyTheme(); });
  new ResizeObserver(() => fitDevice()).observe(viewport);
  window.addEventListener('keydown', globalKeys);
  window.addEventListener('beforeunload', () => { if (settings.get('autoSave')) persist(true); });
}

// ---------------- editors ----------------
function buildEditors() {
  editorsEl.innerHTML = `<div class="ed-tabs">${LANGS.map((l) => `<button data-tab="${l.id}"><i style="background:${l.color}"></i>${l.label}</button>`).join('')}<button class="focus-exit" data-focus-exit title="集中モードを終了 (Esc)">${icon('close', 14)}<span>集中モードを終了</span></button></div>` +
    LANGS.map((l) => `<div class="pane" data-lang="${l.id}">
      <div class="pane-head"><span class="pane-label"><i style="background:${l.color}"></i>${l.label}</span>
        <span class="pane-actions">
          <button class="icon-btn xs" data-pa="ctx" title="このファイルをCodepilotに添付">${icon('attach', 14)}</button>
          <button class="icon-btn xs" data-pa="format" title="インデントを整える">${icon('format', 14)}</button>
          <button class="icon-btn xs" data-pa="focus" title="このコードに集中（全画面で編集） Ctrl+Shift+F">${icon('fullscreen', 14)}</button>
        </span></div>
      <div class="pane-body"><div class="ghost-layer" hidden></div><div class="ed-host"></div></div>
    </div>`).join('');
  for (const l of LANGS) {
    const host = editorsEl.querySelector(`.pane[data-lang="${l.id}"] .ed-host`);
    app.editors[l.id] = createEditor(host, {
      lang: l.id,
      onChange: (_doc, u) => {
        setSaved(false);
        if (u.transactions.some((tr) => tr.isUserEvent('load'))) return;
        if (u.transactions.some((tr) => tr.isUserEvent('ai'))) { app.aiDirty = true; scheduleRun(); }
        else scheduleRun();
        app.trace?.onUserChange(l.id);
      },
      onSelection: (view) => updateBubble(view),
    });
    app.editors[l.id].dom.addEventListener('focusin', () => { app.activeTab = l.id; app.lastFocused = l.id; });
  }
  editorsEl.addEventListener('click', (e) => {
    if (e.target.closest('[data-focus-exit]')) return setFocus(null);
    const tab = e.target.closest('[data-tab]');
    if (tab) { setActiveTab(tab.dataset.tab); if (app.focusLang) { app.focusLang = tab.dataset.tab; app.editors[app.focusLang].focus(); } return; }
    const pa = e.target.closest('[data-pa]');
    if (!pa) return;
    const lang = pa.closest('.pane').dataset.lang;
    if (pa.dataset.pa === 'ctx') { app.pilot.open(); app.pilot.addContext({ lang, whole: true }); }
    if (pa.dataset.pa === 'format') formatEditor(lang);
    if (pa.dataset.pa === 'focus') setFocus(app.focusLang ? null : lang);
  });
  setActiveTab('html');
}

function setActiveTab(lang) {
  app.activeTab = lang;
  editorsEl.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === lang));
  editorsEl.querySelectorAll('.pane').forEach((p) => p.classList.toggle('active', p.dataset.lang === lang));
  app.trace?.onTab(lang);
  requestAnimationFrame(() => app.editors[lang].requestMeasure());
}
app.setActiveTab = setActiveTab;

function formatEditor(lang) {
  // light-weight re-indent of the whole document using the language's indentation rules
  const v = app.editors[lang];
  const sel = v.state.selection;
  v.dispatch({ selection: { anchor: 0, head: v.state.doc.length } });
  indentSelection(v);
  v.dispatch({ selection: { anchor: Math.min(sel.main.anchor, v.state.doc.length) } });
  toast(`${lang.toUpperCase()} のインデントを整えました`);
}

// ---------------- run / preview ----------------
let runTimer;
function scheduleRun() {
  if (settings.get('autoSave')) { clearTimeout(app.saveTimer); app.saveTimer = setTimeout(() => persist(true), 1200); }
  if (!settings.get('autoRun')) { setStatus('stale', '未実行の変更あり'); return; }
  clearTimeout(runTimer);
  setStatus('pending', '入力中…');
  runTimer = setTimeout(run, settings.get('runDelay'));
}
app.scheduleRun = scheduleRun;

function run() {
  clearTimeout(runTimer);
  const code = app.previewSource === 'ref' && app.trace?.refCode() ? app.trace.refCode() : app.currentCode();
  const t0 = performance.now();
  app.logs = [];
  renderConsole();
  frame.srcdoc = buildDocument(code, { title: titleInput.value });
  app.runStart = t0;
  setStatus('pending', '読み込み中…');
}
app.run = run;

function setStatus(kind, text) {
  statusEl.className = 'pv-status ' + kind;
  statusEl.querySelector('span').textContent = text;
}

window.addEventListener('message', (e) => {
  const d = e.data;
  if (!d || !d.__fude || e.source !== frame.contentWindow) return;
  if (d.type === 'loaded') {
    const ms = Math.round(performance.now() - (app.runStart || performance.now()));
    const now = new Date();
    setStatus('ok', `更新 ${now.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} ・ ${ms}ms`);
    return;
  }
  if (d.type === 'clear') { app.logs = []; renderConsole(); return; }
  app.logs.push({ type: d.type, text: d.args.join(' '), t: Date.now() });
  if (app.logs.length > 500) app.logs.shift();
  renderConsole();
});

function renderConsole() {
  if (!consoleList) return;
  const f = app.consoleFilter;
  const rows = app.logs.filter((l) => f === 'all' || (f === 'log' ? ['log', 'info', 'debug', 'result'].includes(l.type) : l.type === f));
  consoleList.innerHTML = rows.length
    ? rows.map((l) => `<div class="log ${l.type}"><span class="lt">${l.type === 'result' ? '←' : l.type === 'error' ? '✕' : l.type === 'warn' ? '!' : '•'}</span><pre>${escapeHtml(l.text)}</pre>${l.type === 'error' ? '<button class="log-fix" title="Codepilotに相談">Codepilotで直す</button>' : ''}</div>`).join('')
    : '<div class="log-empty">ここに console.log の出力やエラーが表示されます</div>';
  consoleList.scrollTop = consoleList.scrollHeight;
  const err = app.logs.filter((l) => l.type === 'error').length;
  const warn = app.logs.filter((l) => l.type === 'warn').length;
  const ce = consoleEl.querySelector('.cnt.err'), cw = consoleEl.querySelector('.cnt.warn');
  ce.hidden = !err; ce.textContent = err; cw.hidden = !warn; cw.textContent = warn;
  if (err) setStatus('error', `エラー ${err} 件`);
}

function wirePreview() {
  const bar = root.querySelector('.pv-bar');
  bar.addEventListener('click', (e) => {
    const dev = e.target.closest('[data-dev]');
    if (dev) { app.device = dev.dataset.dev; app.customW = null; app.zoom = 'fit'; bar.querySelectorAll('[data-dev]').forEach((b) => b.classList.toggle('on', b === dev)); fitDevice(); return; }
    const src = e.target.closest('[data-src]');
    if (src) { app.previewSource = src.dataset.src; bar.querySelectorAll('[data-src]').forEach((b) => b.classList.toggle('on', b === src)); run(); return; }
    const pv = e.target.closest('[data-pv]');
    if (!pv) return;
    const a = pv.dataset.pv;
    const cur = typeof app.zoom === 'number' ? app.zoom : app.fitScale || 1;
    if (a === 'zoomIn') { app.zoom = Math.min(2, Math.round((cur + 0.1) * 10) / 10); fitDevice(); }
    if (a === 'zoomOut') { app.zoom = Math.max(0.25, Math.round((cur - 0.1) * 10) / 10); fitDevice(); }
    if (a === 'zoomFit') { app.zoom = 'fit'; fitDevice(); }
    if (a === 'rotate') { app.rotated = !app.rotated; fitDevice(); }
    if (a === 'grid') { const order = ['white', 'checker', 'theme']; settings.set('previewBg', order[(order.indexOf(settings.get('previewBg')) + 1) % 3]); }
    if (a === 'reload') run();
    if (a === 'open') {
      const blob = new Blob([buildDocument(app.currentCode(), { hook: false, title: titleInput.value })], { type: 'text/html' });
      window.open(URL.createObjectURL(blob), '_blank');
    }
    if (a === 'full') previewEl.requestFullscreen?.();
  });
  consoleEl.querySelector('.console-toggle').addEventListener('click', () => consoleEl.classList.toggle('collapsed'));
  consoleEl.querySelector('.console-filter').addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]'); if (!b) return;
    app.consoleFilter = b.dataset.f;
    consoleEl.querySelectorAll('[data-f]').forEach((x) => x.classList.toggle('on', x === b));
    renderConsole();
  });
  consoleEl.querySelector('[data-c="clear"]').addEventListener('click', () => { app.logs = []; renderConsole(); setStatus('ok', 'クリアしました'); });
  consoleEl.querySelector('.console-input').addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = e.target.querySelector('input');
    if (!inp.value.trim()) return;
    app.logs.push({ type: 'log', text: '› ' + inp.value });
    frame.contentWindow.postMessage({ __fudeEval: 1, code: inp.value }, '*');
    inp.value = '';
    renderConsole();
  });
  consoleList.addEventListener('click', (e) => {
    const b = e.target.closest('.log-fix'); if (!b) return;
    const text = b.parentElement.querySelector('pre').textContent;
    app.pilot.open();
    app.pilot.ask(`プレビューでこのエラーが出ました。原因と直し方を教えてください。\n\n${text}`, { includeAll: true });
  });

  // drag handle to resize device width
  const handle = root.querySelector('.pv-handle');
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX, startW = deviceBox.getBoundingClientRect().width / (app.scale || 1);
    viewport.classList.add('dragging');
    const move = (ev) => { app.customW = Math.max(240, Math.round(startW + (ev.clientX - startX) * 2 / (app.scale || 1))); app.device = 'custom'; fitDevice(); };
    const up = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); viewport.classList.remove('dragging'); };
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up);
  });
}

function fitDevice() {
  if (!viewport) return;
  const vw = viewport.clientWidth - 32, vh = viewport.clientHeight - 32;
  const dev = DEVICES.find((d) => d.id === app.device);
  let w, h;
  if (app.device === 'custom') { w = app.customW; h = vh / (typeof app.zoom === 'number' ? app.zoom : 1); }
  else if (!dev || !dev.w) { w = null; h = null; }
  else { w = dev.w; h = dev.h; if (app.rotated) [w, h] = [h, w]; }
  deviceBox.className = 'pv-device ' + (app.device === 'mobile' && !app.rotated ? 'is-phone' : app.device === 'tablet' ? 'is-tablet' : app.device === 'auto' ? 'is-auto' : 'is-desktop');
  viewport.dataset.bg = settings.get('previewBg');
  if (!w) {
    deviceBox.style.width = ''; deviceBox.style.height = ''; deviceBox.style.transform = '';
    app.scale = 1;
    const r = frame.getBoundingClientRect();
    sizeReadout.textContent = `${Math.round(r.width)} × ${Math.round(r.height)}`;
    root.querySelector('.pv-zoom').textContent = '100%';
    return;
  }
  const fit = Math.min(1, vw / w, vh / h);
  app.fitScale = fit;
  const scale = app.zoom === 'fit' ? fit : app.zoom;
  app.scale = scale;
  deviceBox.style.width = w + 'px';
  deviceBox.style.height = Math.round(app.device === 'custom' ? vh / scale : h) + 'px';
  deviceBox.style.transform = `scale(${scale})`;
  sizeReadout.textContent = `${w} × ${Math.round(app.device === 'custom' ? vh / scale : h)}`;
  root.querySelector('.pv-zoom').textContent = app.zoom === 'fit' ? `Fit ${Math.round(fit * 100)}%` : `${Math.round(scale * 100)}%`;
}

// ---------------- layout / resizers ----------------
function applyLayout() {
  const s = settings.all();
  stage.dataset.layout = s.layout;
  if (!stage.style.getPropertyValue('--split')) stage.style.setProperty('--split', s.layout === 'top' ? '46%' : '50%');
  const arrange = app.traceActive || app.focusLang ? 'tabs' : s.editorArrange;
  stage.classList.toggle('focus', !!app.focusLang);
  stage.classList.toggle('no-preview', !!app.focusLang || !!app.previewHidden);
  const pb = root.querySelector('[data-act="preview"]');
  if (pb) { pb.innerHTML = icon(app.previewHidden ? 'eyeOff' : 'eye'); pb.title = app.previewHidden ? 'プレビューを表示 (Ctrl+Shift+P)' : 'プレビューを隠す (Ctrl+Shift+P)'; pb.classList.toggle('on', !!app.previewHidden); }
  editorsEl.dataset.arrange = arrange;
  document.documentElement.dataset.density = s.uiDensity;
  consoleEl.hidden = !s.showConsole;
  requestAnimationFrame(() => { Object.values(app.editors).forEach((v) => v.requestMeasure()); fitDevice(); });
}
app.applyLayout = applyLayout;

function wireResizers() {
  const sr = root.querySelector('.stage-resizer');
  sr.addEventListener('pointerdown', (e) => {
    e.preventDefault(); sr.setPointerCapture(e.pointerId);
    const layout = stage.dataset.layout;
    const rect = stage.getBoundingClientRect();
    document.body.classList.add('resizing');
    const move = (ev) => {
      let ratio;
      if (layout === 'top') ratio = (ev.clientY - rect.top) / rect.height;
      else if (layout === 'left') ratio = (ev.clientX - rect.left) / rect.width;
      else ratio = 1 - (ev.clientX - rect.left) / rect.width;
      ratio = Math.min(0.85, Math.max(0.15, ratio));
      stage.style.setProperty('--split', (ratio * 100).toFixed(2) + '%');
      fitDevice();
    };
    const up = () => { sr.removeEventListener('pointermove', move); sr.removeEventListener('pointerup', up); document.body.classList.remove('resizing'); };
    sr.addEventListener('pointermove', move); sr.addEventListener('pointerup', up);
  });
  const pr = root.querySelector('.pilot-resizer');
  pr.addEventListener('pointerdown', (e) => {
    e.preventDefault(); pr.setPointerCapture(e.pointerId);
    document.body.classList.add('resizing');
    const move = (ev) => { root.querySelector('.shell').style.setProperty('--pilot-w', Math.min(640, Math.max(280, ev.clientX)) + 'px'); fitDevice(); };
    const up = () => { pr.removeEventListener('pointermove', move); pr.removeEventListener('pointerup', up); document.body.classList.remove('resizing'); };
    pr.addEventListener('pointermove', move); pr.addEventListener('pointerup', up);
  });
}

// ---------------- selection bubble ----------------
const bubbleState = {};
function wireSelectionBubble() {
  const b = root.querySelector('.sel-bubble');
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sb]'); if (!btn) return;
    const { view } = bubbleState; if (!view) return;
    const sel = view.state.selection.main;
    const ctx = { lang: view.fudeLang, from: sel.from, to: sel.to, text: view.state.sliceDoc(sel.from, sel.to) };
    app.pilot.open();
    app.pilot.addContext(ctx);
    if (btn.dataset.sb === 'ask') app.pilot.focus('ask');
    if (btn.dataset.sb === 'edit') app.pilot.focus('edit');
    b.hidden = true;
  });
}
function updateBubble(view) {
  const b = root.querySelector('.sel-bubble');
  const sel = view.state.selection.main;
  if (sel.empty || !view.hasFocus || view.state.readOnly) { if (bubbleState.view === view || !view.hasFocus) b.hidden = true; return; }
  const c = view.coordsAtPos(sel.head);
  if (!c) return;
  bubbleState.view = view;
  b.hidden = false;
  const bw = b.offsetWidth || 300;
  b.style.left = Math.max(8, Math.min(window.innerWidth - bw - 8, c.left - bw / 2)) + 'px';
  const above = sel.head === sel.from;
  b.style.top = (above ? c.top - 44 : c.bottom + 8) + 'px';
}

// ---------------- topbar / theme ----------------
function wireTopbar() {
  titleInput.addEventListener('input', () => setSaved(false));
  titleInput.addEventListener('change', () => settings.get('autoSave') && persist(true));
  root.querySelector('.top-actions').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const a = b.dataset.act;
    if (a === 'run') run();
    if (a === 'preview') togglePreview();
    if (a === 'save') persist();
    if (a === 'share') openShare();
    if (a === 'pens') openPens();
    if (a === 'user') openUserMenu(b);
    if (a === 'new') { persist(true); loadPen(newPen({ title: '無題のペン', html: '', css: '', js: '' })); toast('新しいペンを作りました'); }
    if (a === 'theme') { const order = ['light', 'dark', 'auto']; settings.set('theme', order[(order.indexOf(settings.get('theme')) + 1) % 3]); toast('テーマ: ' + { light: 'ライト', dark: 'ダーク', auto: '自動' }[settings.get('theme')]); }
    if (a === 'settings') openSettings(app);
    if (a === 'palette') app.openPalette?.();
    if (a === 'pilot') app.pilot.toggle();
    if (a === 'trace') app.trace.start();
    if (a === 'layout') { const o = ['top', 'left', 'right']; const n = o[(o.indexOf(settings.get('layout')) + 1) % 3]; settings.set('layout', n); b.innerHTML = icon({ top: 'layoutTop', left: 'layoutLeft', right: 'layoutRight' }[n]); }
    if (a === 'console') settings.set('showConsole', !settings.get('showConsole'));
    if (a === 'format') formatEditor(app.lastFocused || app.activeTab || 'html');
  });
  // PWA のタイトルバー統合（Window Controls Overlay）
  const wco = navigator.windowControlsOverlay;
  if (wco) {
    const upd = () => document.documentElement.classList.toggle('wco', wco.visible);
    wco.addEventListener('geometrychange', upd); upd();
  }
}

function setFocus(lang) {
  app.focusLang = lang;
  if (lang) setActiveTab(lang);
  applyLayout();
  if (lang) { app.editors[lang].focus(); toast('集中モード: Esc で終了'); }
  else run();
}
app.setFocus = setFocus;
function togglePreview() {
  app.previewHidden = !app.previewHidden;
  localStorage.setItem('cp.previewHidden', app.previewHidden ? '1' : '');
  applyLayout();
  if (!app.previewHidden) run();
}
function globalKeys(e) {
  const mod = e.ctrlKey || e.metaKey;
  if (e.key === 'Escape' && app.focusLang && !document.querySelector('.modal-wrap') && !document.querySelector('.cm-tooltip-autocomplete')) { setFocus(null); return; }
  if (mod && e.shiftKey && (e.key === 'F' || e.key === 'f')) { e.preventDefault(); setFocus(app.focusLang ? null : (app.lastFocused || app.activeTab || 'html')); return; }
  if (mod && e.shiftKey && (e.key === 'P' || e.key === 'p')) { e.preventDefault(); togglePreview(); return; }
  if (mod && e.key === 's') { e.preventDefault(); persist(); }
  if (mod && e.key === 'Enter') { e.preventDefault(); run(); }
  if (mod && e.key === ',') { e.preventDefault(); openSettings(app); }
  if (mod && (e.key === 'i' || e.key === 'I')) { e.preventDefault(); app.pilot.toggle(); }
}

// ---- dynamic color: tonal palette from a seed (OKLCH) ----
const DYN_VARS = ['--accent', '--on-accent', '--bg', '--surface', '--surface-2', '--surface-3', '--line', '--muted', '--ed-bg', '--ed-active'];
function hexToOklch(hex) {
  const n = parseInt(hex.replace('#', '').replace(/^(.)(.)(.)$/, '$1$1$2$2$3$3'), 16);
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const r = lin(n >> 16 & 255), g = lin(n >> 8 & 255), b = lin(n & 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s2 = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s2;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s2;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s2;
  return { L, C: Math.hypot(A, B), H: (Math.atan2(B, A) * 180 / Math.PI + 360) % 360 };
}
function systemAccent() {
  try {
    if (!CSS.supports('color', 'AccentColor')) return null;
    const p = document.createElement('i'); p.style.color = 'AccentColor'; document.body.append(p);
    const c = getComputedStyle(p).color; p.remove();
    const m = c.match(/\d+(\.\d+)?/g); if (!m) return null;
    return '#' + m.slice(0, 3).map((x) => Math.round(+x).toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}
function seedColor() {
  const mode = settings.get('dynamicColor');
  if (mode === 'off') return null;
  if (mode === 'system') return systemAccent() || (settings.get('accent') !== 'mono' ? settings.get('accent') : null);
  const ac = settings.get('accent');
  return ac && ac !== 'mono' ? ac : null;
}
function applyTheme() {
  const t = settings.get('theme');
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  const st = document.documentElement.style;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.motion = settings.get('motion');
  DYN_VARS.forEach((v) => st.removeProperty(v));
  const ac = settings.get('accent');
  const seed = seedColor();
  let bar = dark ? '#141414' : '#ffffff';
  if (seed) {
    const { C, H } = hexToOklch(seed);
    const c = Math.min(C, 0.22);
    const o = (L, k) => `oklch(${L} ${(c * k).toFixed(4)} ${H.toFixed(1)})`;
    const pal = dark
      ? { '--accent': o(0.80, 0.75), '--on-accent': o(0.22, 0.6), '--bg': o(0.15, 0.10), '--surface': o(0.19, 0.12), '--surface-2': o(0.17, 0.10), '--surface-3': o(0.26, 0.16), '--line': o(0.30, 0.14), '--muted': o(0.70, 0.12), '--ed-bg': o(0.17, 0.10), '--ed-active': o(0.22, 0.14) }
      : { '--accent': o(0.50, 1), '--on-accent': '#ffffff', '--bg': o(0.955, 0.10), '--surface': o(0.99, 0.03), '--surface-2': o(0.972, 0.06), '--surface-3': o(0.925, 0.12), '--line': o(0.90, 0.10), '--muted': o(0.50, 0.15), '--ed-bg': o(0.995, 0.02), '--ed-active': o(0.965, 0.08) };
    Object.entries(pal).forEach(([k, v]) => st.setProperty(k, v));
  } else if (ac && ac !== 'mono') { st.setProperty('--accent', ac); st.setProperty('--on-accent', '#fff'); }
  // タイトルバー（PWA）の色を画面と合わせる
  requestAnimationFrame(() => {
    const top = document.querySelector('.topbar');
    if (top) bar = getComputedStyle(top).backgroundColor;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', bar);
  });
  updateThemeButton();
}
if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => settings.get('theme') === 'auto' && applyTheme());
function updateThemeButton() {
  const b = root.querySelector('[data-act="theme"]');
  if (b) b.innerHTML = icon({ light: 'sun', dark: 'moon', auto: 'auto' }[settings.get('theme')]);
}

const EDITOR_KEYS = ['keymap', 'lineNumbers', 'activeLine', 'lineWrap', 'folding', 'showWhitespace', 'indentGuides', 'tabSize', 'useTabs', 'closeBrackets', 'autocomplete', 'emmet', 'cursorBlink'];
function onSettingChange(k) {
  if (k === '*' || ['theme', 'accent', 'dynamicColor', 'motion'].includes(k)) applyTheme();
  if (k === '*' || ['fontFamily', 'fontSize', 'lineHeight', 'ligatures', 'editorTheme'].includes(k)) { applyEditorCssVars(); Object.values(app.editors).forEach((v) => v.requestMeasure()); }
  if (k === '*' || EDITOR_KEYS.includes(k)) { Object.values(app.editors).forEach((v) => v.reconfigure()); app.trace?.reconfigure(); }
  if (k === '*' || ['layout', 'editorArrange', 'uiDensity', 'showConsole'].includes(k)) applyLayout();
  if (k === 'previewBg') fitDevice();
  if (k === 'model') app.pilot?.refreshModel();
  if (k === 'ghostOpacity') app.trace?.applyGhostOpacity();
}

let savedFlag = true;
function setSaved(v) {
  savedFlag = v;
  root.querySelector('.saved-dot')?.classList.toggle('dirty', !v);
}

// ---------------- modals ----------------
export function modal(html, { cls = '', onClose } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal ${cls}" role="dialog">${html}</div>`;
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('in'));
  const close = () => { wrap.classList.remove('in'); setTimeout(() => wrap.remove(), 180); document.removeEventListener('keydown', esc); onClose?.(); };
  const esc = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', esc);
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
  wrap.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  return { el: wrap.firstElementChild, close };
}
app.modal = modal;

function openShare() {
  persist(true);
  const data = encodePen(app.pen);
  const viewUrl = `${location.origin}/#/v/${data}`;
  const editUrl = `${location.origin}/#/p/${data}`;
  const embed = `<iframe src="${viewUrl}" style="width:100%;height:420px;border:0;border-radius:12px" loading="lazy" title="${escapeHtml(app.pen.title)}"></iframe>`;
  const { el } = modal(`
    <div class="modal-head"><h3>${icon('share')}公開する</h3><button class="icon-btn" data-close>${icon('close')}</button></div>
    <div class="modal-body share">
      <p class="muted">サーバーに保存せず、コードをまるごとリンクの中に圧縮して公開します。リンクを知っている人なら誰でも見られます。</p>
      <label>公開ページ（サイトとして見せる）</label>
      <div class="copy-row"><input readonly value="${viewUrl}"><button class="btn" data-copy="0">${icon('copy', 16)}コピー</button><a class="btn" href="${viewUrl}" target="_blank" rel="noopener">${icon('external', 16)}開く</a></div>
      <label>エディターで開くリンク（コードを共有）</label>
      <div class="copy-row"><input readonly value="${editUrl}"><button class="btn" data-copy="1">${icon('copy', 16)}コピー</button></div>
      <label>埋め込みコード</label>
      <div class="copy-row"><input readonly value="${escapeHtml(embed)}"><button class="btn" data-copy="2">${icon('copy', 16)}コピー</button></div>
      <div class="share-foot"><span class="muted">リンクの長さ: ${viewUrl.length.toLocaleString()} 文字</span><button class="btn" data-dl>${icon('download', 16)}HTML ファイルで保存</button></div>
    </div>`, { cls: 'w-560' });
  const vals = [viewUrl, editUrl, embed];
  el.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => { await navigator.clipboard.writeText(vals[b.dataset.copy]); b.innerHTML = icon('check', 16) + 'コピー済み'; }));
  el.querySelector('[data-dl]').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([buildDocument(app.currentCode(), { hook: false, title: app.pen.title })], { type: 'text/html' }));
    a.download = (app.pen.title || 'pen').replace(/[\\/:*?"<>|]/g, '_') + '.html';
    a.click();
  });
}

function openPens() {
  persist(true);
  const pens = Object.values(loadPens()).sort((a, b) => b.updated - a.updated);
  const { el, close } = modal(`
    <div class="modal-head"><h3>${icon('folder')}マイペン <small>${pens.length}</small></h3><button class="icon-btn" data-close>${icon('close')}</button></div>
    <div class="modal-body">${folderBar()}<div class="pen-grid">${pens.map((p) => `
      <div class="pen-card ${p.id === app.pen.id ? 'current' : ''}" data-id="${p.id}">
        <div class="pen-thumb"><iframe sandbox tabindex="-1" loading="lazy"></iframe></div>
        <div class="pen-meta"><b>${escapeHtml(p.title)}</b><span>${new Date(p.updated).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span></div>
        <button class="icon-btn xs pen-del" title="削除">${icon('trash', 14)}</button>
      </div>`).join('')}</div></div>`, { cls: 'w-820' });
  wireFolderBar(el, () => { close(); openPens(); });
  el.querySelectorAll('.pen-card').forEach((card, i) => {
    const p = pens[i];
    if (i < 24) card.querySelector('iframe').srcdoc = buildDocument(p, { hook: false });
    card.addEventListener('click', (e) => {
      if (e.target.closest('.pen-del')) {
        if (!confirm(`「${p.title}」を削除しますか？`)) return;
        const all = loadPens(); delete all[p.id]; savePens(all); fs.deletePen(p.id).catch(() => {}); card.remove();
        if (p.id === app.pen.id) loadPen(Object.values(all)[0] || newPen());
        return;
      }
      loadPen(loadPens()[p.id]);
      close();
    });
  });
}

// ---------------- toast ----------------
function toast(msg, kind = '') {
  const box = document.querySelector('.toasts');
  if (!box) return;
  const t = document.createElement('div');
  t.className = 'toast ' + kind;
  t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => t.classList.add('out'), 2600);
  setTimeout(() => t.remove(), 3000);
}

// ---------------- GitHub login gate ----------------
async function start() {
  const params = new URLSearchParams(location.search);
  const err = params.get('login_error');
  if (err) history.replaceState(null, '', '/' + location.hash);
  let user = null;
  let netFail = !navigator.onLine;
  if (!netFail) {
    try {
      const r = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' });
      if (r.ok) user = (await r.json()).user;
      if (user) localStorage.setItem('cp.user', JSON.stringify(user));
      else if (r.status === 401) localStorage.removeItem('cp.user');
      else netFail = true;
    } catch { netFail = true; }
  }
  // Offline: keep working as the last signed-in user
  if (!user && netFail) { try { user = JSON.parse(localStorage.getItem('cp.user')); } catch {} }
  if (!user) return renderLogin(err);
  app.user = user;
  boot();
}

function renderLogin(err) {
  applyTheme();
  document.title = 'ログイン — Code Studio';
  root.innerHTML = `
  <div class="login">
    <div class="login-card">
      <img src="/icon.svg" alt="" width="76" height="76" class="login-logo">
      <h1>Code Studio</h1>
      <p class="muted">HTML・CSS・JS をブラウザで書いて、AI と一緒に作れるコードエディター</p>
      ${err ? `<div class="login-err">${escapeHtml(err)}</div>` : ''}
      <a class="btn primary login-gh" href="/api/auth/login">${icon('github', 20)}<span>GitHub でログイン</span></a>
      <p class="login-note">使うには GitHub アカウントでのログインが必要です。<br>取得するのは公開プロフィール（ユーザー名とアイコン）だけです。</p>
      <a class="login-src" href="https://github.com/orokichi/fude" target="_blank" rel="noopener">オープンソース（MIT）</a>
    </div>
  </div>`;
}

function openUserMenu(anchor) {
  document.querySelector('.user-menu')?.remove();
  const r = anchor.getBoundingClientRect();
  const m = document.createElement('div');
  m.className = 'user-menu';
  m.style.top = r.bottom + 8 + 'px';
  m.style.right = innerWidth - r.right + 'px';
  m.innerHTML = `<div class="um-head"><img src="${escapeHtml(app.user.avatar)}" alt="" width="36" height="36"><div><b>${escapeHtml(app.user.name)}</b><span>@${escapeHtml(app.user.login)}</span></div></div>
    <button data-um="folder">${icon('folder', 16)}保存フォルダー</button>
    <button data-um="guide">${icon('chat', 16)}はじめかたガイド</button>
    <a href="/api/auth/logout" data-um="logout">${icon('external', 16)}ログアウト</a>`;
  document.body.appendChild(m);
  const off = (e) => { if (!m.contains(e.target) && e.target !== anchor) { m.remove(); document.removeEventListener('mousedown', off); } };
  setTimeout(() => document.addEventListener('mousedown', off));
  m.addEventListener('click', (e) => {
    const b = e.target.closest('[data-um]'); if (!b) return;
    if (b.dataset.um === 'logout') { persist(true); return; }
    m.remove();
    if (b.dataset.um === 'folder') openPens();
    if (b.dataset.um === 'guide') openGuide();
  });
}

// ---------------- pens folder (File System Access) ----------------
async function initStorage() {
  const st = await fs.restore();
  if (st === 'connected') await syncFromFolder();
  else if (st === 'needs-permission') showReconnect();
  if (!localStorage.getItem('cp.setupDone')) openGuide();
}

async function syncFromFolder(migrate = false) {
  const fromDisk = await fs.readAll();
  if (!fromDisk) return;
  const local = loadPens();
  if (migrate) for (const p of Object.values(local)) if (!fromDisk[p.id]) { await fs.writePen(p); fromDisk[p.id] = p; }
  savePens(fromDisk);
  const cur = fromDisk[app.pen?.id] || Object.values(fromDisk).sort((a, b) => b.updated - a.updated)[0];
  if (cur && cur.id !== app.pen?.id) loadPen(cur);
  else if (!cur && app.pen) await fs.writePen({ ...app.pen, ...app.currentCode() });
}

function showReconnect() {
  document.querySelector('.fs-banner')?.remove();
  const b = document.createElement('div');
  b.className = 'fs-banner';
  b.innerHTML = `${icon('folder', 16)}<span>保存フォルダー「${escapeHtml(fs.folderName())}」への再接続が必要です</span><button class="btn sm primary">再接続</button><button class="icon-btn xs" title="閉じる">${icon('close', 14)}</button>`;
  document.body.appendChild(b);
  b.querySelector('.btn').addEventListener('click', async () => {
    if (await fs.reconnect()) { b.remove(); await syncFromFolder(); toast('保存フォルダーに再接続しました'); }
    else toast('アクセスが許可されませんでした', 'error');
  });
  b.querySelector('.icon-btn').addEventListener('click', () => b.remove());
}

function folderBar() {
  const st = fs.fsState();
  if (!fs.supported) return `<div class="folder-bar warn">${icon('folder', 16)}<span>このブラウザはフォルダー保存に未対応です（PC の Chrome / Edge で使えます）。今はブラウザ内に保存しています。</span></div>`;
  if (st === 'connected') return `<div class="folder-bar ok">${icon('folder', 16)}<span>保存先: <b>${escapeHtml(fs.folderName())}</b> フォルダー（ペンごとに index.html / style.css / script.js）</span><button class="btn sm" data-fs="change">変更</button></div>`;
  if (st === 'needs-permission') return `<div class="folder-bar warn">${icon('folder', 16)}<span>「${escapeHtml(fs.folderName())}」フォルダーへの再接続が必要です</span><button class="btn sm primary" data-fs="reconnect">再接続</button></div>`;
  return `<div class="folder-bar warn">${icon('folder', 16)}<span>保存フォルダーが未設定です。今はブラウザ内に保存しています。</span><button class="btn sm primary" data-fs="change">フォルダーを作成</button></div>`;
}
function wireFolderBar(el, refresh) {
  el.querySelector('[data-fs="change"]')?.addEventListener('click', async () => { if (await pickFolder()) refresh(); });
  el.querySelector('[data-fs="reconnect"]')?.addEventListener('click', async () => {
    if (await fs.reconnect()) { document.querySelector('.fs-banner')?.remove(); await syncFromFolder(); refresh(); }
  });
}
async function pickFolder() {
  try {
    const name = await fs.chooseFolder();
    persist(true);
    await syncFromFolder(true);
    document.querySelector('.fs-banner')?.remove();
    toast(`「${name}」フォルダーを作成して接続しました`);
    return true;
  } catch (e) {
    if (e?.name !== 'AbortError') toast('フォルダーを接続できませんでした: ' + (e?.message || e), 'error');
    return false;
  }
}

// ---------------- first-run guide ----------------
function openGuide() {
  let step = 0;
  const steps = [
    () => `<div class="g-hero"><img src="/icon.svg" alt="" width="64" height="64"></div>
      <h2>ようこそ、${escapeHtml(app.user?.name || '')} さん</h2>
      <p>Code Studio は HTML・CSS・JS を書くと右下にすぐ結果が出るエディターです。最初に、作ったペンを保存する<b>専用フォルダー</b>をパソコンに作ります。</p>
      <ul class="g-list"><li>${icon('check', 16)}GitHub でログイン済み（@${escapeHtml(app.user?.login || '')}）</li><li>${icon('folder', 16)}保存フォルダーを作る</li><li>${icon('key', 16)}AI を使うなら Groq キー（あとでも OK）</li></ul>`,
    () => fs.supported ? `<h2>${icon('folder', 22)} 保存フォルダーを作る</h2>
      <ol class="g-steps">
        <li><b>「フォルダーを選んで作成」</b>を押します</li>
        <li>保存したい場所（例: <b>ドキュメント</b>）を選んで<b>「フォルダーを選択」</b></li>
        <li>ブラウザに「ファイルの編集を許可しますか？」と出たら<b>「ファイルを編集できるようにする」</b>を押します</li>
        <li>選んだ場所の中に <code>Codepilot</code> フォルダーが作られ、ペンごとに <code>index.html</code>・<code>style.css</code>・<code>script.js</code> が保存されます</li>
      </ol>
      <p class="muted small">次にアプリを開いたとき「再接続」を求められたら、ボタンを押して許可するだけで続きから使えます。</p>
      <div class="g-status">${fs.fsState() === 'connected' ? `${icon('check', 16)}「${escapeHtml(fs.folderName())}」に接続済み` : ''}</div>`
      : `<h2>${icon('folder', 22)} 保存フォルダー</h2><p>このブラウザはフォルダーへの保存に対応していません。<b>パソコンの Chrome か Edge</b> で開くと、専用フォルダーに保存できます。</p><p class="muted small">それまではブラウザ内に保存されます。</p>`,
    () => `<h2>${icon('key', 22)} AI を使う準備（任意）</h2>
      <p>左の <b>Codepilot</b> や <b>Trace Mode</b> を使うには、無料の Groq か Gemini の API キーが必要です。</p>
      <ol class="g-steps"><li>console.groq.com または aistudio.google.com/apikey でキーを作成</li><li>設定 → AI にキーを貼り付け</li></ol>
      <p class="muted small">キーはこのブラウザにだけ保存されます。</p>`,
  ];
  const { el, close } = modal(`<div class="guide"><div class="g-body"></div><div class="g-foot"><div class="g-dots"></div><div class="g-btns"></div></div></div>`, { cls: 'w-560', onClose: () => localStorage.setItem('cp.setupDone', '1') });
  const render = () => {
    el.querySelector('.g-body').innerHTML = steps[step]();
    el.querySelector('.g-dots').innerHTML = steps.map((_, i) => `<i class="${i === step ? 'on' : ''}"></i>`).join('');
    const connected = fs.fsState() === 'connected';
    const btns = [];
    if (step > 0) btns.push(`<button class="btn" data-g="back">戻る</button>`);
    if (step === 1 && fs.supported && !connected) btns.push(`<button class="btn" data-g="skip">あとで</button><button class="btn primary" data-g="pick">${icon('folder', 16)}フォルダーを選んで作成</button>`);
    else if (step === steps.length - 1) btns.push(`<button class="btn" data-g="done">はじめる</button><button class="btn primary" data-g="key">キーを設定する</button>`);
    else btns.push(`<button class="btn primary" data-g="next">次へ</button>`);
    el.querySelector('.g-btns').innerHTML = btns.join('');
  };
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-g]'); if (!b) return;
    const g = b.dataset.g;
    if (g === 'back') step--;
    if (g === 'next' || g === 'skip') step++;
    if (g === 'pick') { if (await pickFolder()) step++; }
    if (g === 'done') return close();
    if (g === 'key') { close(); openSettings(app, 'ai'); return; }
    render();
  });
  render();
}

export { app, modelList };

// ---------------- start ----------------
if (hash.startsWith('#/v/')) renderPublished(hash.slice(4));
else start();
window.addEventListener('hashchange', () => { if (/^#\/(v|p)\//.test(location.hash)) location.reload(); });

if ('serviceWorker' in navigator && location.hostname !== 'localhost') {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('sw', e)));
}
