// Project mode: VS Code / Xcode style multi-file workspace.
import { createEditor, langOf } from '../editor.js';
import { HOOK } from '../preview.js';
import { renderMarkdown } from '../md.js';
import { projects, docs, notes, newProject, bundle, esc, download, fmtDate } from './store.js';

export function mount(el, app, st) {
  const { icon, toast } = app;
  let proj = null, view = null, side = 'files', collapsed = new Set(), logs = [], runT, saveT;
  const editorStates = {}; // path -> EditorView doc snapshot (we reuse one view)

  el.innerHTML = `${st.header('<span class="pj-name" contenteditable="true" spellcheck="false"></span>', `
      <button class="icon-btn" data-a="quick" title="ファイルを開く (Ctrl+P)">${icon('search')}</button>
      <button class="btn" data-a="run" title="実行 (Ctrl+Enter)">${icon('play')}<span>実行</span></button>
      <button class="btn" data-a="agent" title="エージェントに任せる">${icon('spark')}<span>エージェント</span></button>
      <button class="icon-btn" data-a="export" title="1 つの HTML に書き出す">${icon('download')}</button>
      <button class="icon-btn" data-a="preview" title="プレビュー表示切替">${icon('eye')}</button>`)}
    <div class="pj">
      <nav class="pj-act">
        <button data-side="files" class="on" title="エクスプローラー">${icon('folder', 20)}</button>
        <button data-side="search" title="すべてのファイルを検索 (Ctrl+Shift+F)">${icon('search', 20)}</button>
        <button data-side="projects" title="プロジェクト一覧">${icon('grid', 20)}</button>
      </nav>
      <aside class="pj-side"></aside>
      <div class="pj-main">
        <div class="pj-tabs" role="tablist"></div>
        <div class="pj-crumbs"></div>
        <div class="pj-ed"></div>
        <div class="pj-panel"><div class="pj-panel-head">${icon('terminal', 14)}<b>コンソール</b><span class="pj-errs"></span><button class="link" data-a="clear">クリア</button></div><div class="pj-log"></div></div>
      </div>
      <div class="pj-prev"><div class="pj-prev-head">${icon('eye', 14)}<span>プレビュー</span><select class="pj-entry"></select></div><iframe sandbox="allow-scripts allow-modals allow-forms allow-popups" title="プレビュー"></iframe></div>
    </div>`;
  const $ = (s) => el.querySelector(s);
  const sideEl = $('.pj-side'), tabsEl = $('.pj-tabs'), edEl = $('.pj-ed'), frame = $('iframe'), logEl = $('.pj-log');

  function open(id) {
    proj = projects.get(id) || projects.list()[0] || newProject();
    $('.pj-name').textContent = proj.name;
    proj.open = (proj.open || []).filter((f) => proj.files[f] != null);
    if (!proj.active || proj.files[proj.active] == null) proj.active = proj.open[0] || Object.keys(proj.files)[0];
    if (proj.active && !proj.open.includes(proj.active)) proj.open.push(proj.active);
    Object.keys(editorStates).forEach((k) => delete editorStates[k]);
    showFile(proj.active); renderSide(); run();
  }
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => projects.put(proj), 400); };

  function showFile(path) {
    if (!path) { edEl.innerHTML = '<p class="muted pj-empty">ファイルがありません</p>'; view = null; renderTabs(); return; }
    proj.active = path;
    if (!proj.open.includes(path)) proj.open.push(path);
    view?.destroy();
    edEl.innerHTML = '';
    view = createEditor(edEl, {
      lang: langOf(path), doc: proj.files[path] ?? '',
      onChange: (text) => { proj.files[proj.active] = text; save(); clearTimeout(runT); runT = setTimeout(run, 700); },
    });
    view.dom.classList.add('pj-cm');
    app.activeEditor = view;
    renderTabs(); renderCrumbs(); highlightTree(); save();
  }
  function renderTabs() {
    tabsEl.innerHTML = proj.open.map((f) => `<div class="pj-tab ${f === proj.active ? 'on' : ''}" data-f="${esc(f)}" title="${esc(f)}">${fileIcon(f)}<span>${esc(f.split('/').pop())}</span><button data-x="${esc(f)}" title="閉じる">${icon('close', 12)}</button></div>`).join('');
  }
  function renderCrumbs() { $('.pj-crumbs').innerHTML = (proj.active || '').split('/').map((p) => `<span>${esc(p)}</span>`).join('<i>›</i>'); }
  const fileIcon = (f) => `<span class="fi fi-${langOf(f)}">${({ html: '<>', css: '#', js: 'JS', ts: 'TS', jsx: 'JSX', json: '{}', md: 'M↓', text: '≡' })[langOf(f)]}</span>`;

  // ---------- sidebar ----------
  function tree() {
    const root = { dirs: {}, files: [] };
    for (const p of Object.keys(proj.files).sort()) {
      const parts = p.split('/'); let n = root;
      parts.slice(0, -1).forEach((d, i) => { n = n.dirs[d] ||= { dirs: {}, files: [], path: parts.slice(0, i + 1).join('/') }; });
      if (parts[parts.length - 1] !== '.keep') n.files.push(p);
    }
    const draw = (n, depth) => Object.entries(n.dirs).map(([name, d]) => `<div class="pj-row dir ${collapsed.has(d.path) ? 'shut' : ''}" data-dir="${esc(d.path)}" style="--d:${depth}"><i>▾</i>${icon('folder', 14)}<span>${esc(name)}</span></div>${collapsed.has(d.path) ? '' : draw(d, depth + 1)}`).join('')
      + n.files.map((f) => `<div class="pj-row file" data-f="${esc(f)}" style="--d:${depth}" draggable="false">${fileIcon(f)}<span>${esc(f.split('/').pop())}</span></div>`).join('');
    return draw(root, 0);
  }
  function renderSide() {
    el.querySelectorAll('[data-side]').forEach((b) => b.classList.toggle('on', b.dataset.side === side));
    if (side === 'files') {
      sideEl.innerHTML = `<div class="pj-side-head"><b>エクスプローラー</b><span><button class="icon-btn sm" data-a="newfile" title="新しいファイル">${icon('plus', 15)}</button><button class="icon-btn sm" data-a="newdir" title="新しいフォルダー">${icon('folder', 15)}</button></span></div><div class="pj-tree">${tree()}</div><p class="pj-hint">右クリックで名前の変更・削除</p>${links()}`;
      highlightTree();
    } else if (side === 'search') {
      sideEl.innerHTML = `<div class="pj-side-head"><b>検索</b></div><input class="pj-q" placeholder="すべてのファイルを検索" spellcheck="false"><div class="pj-results"></div>`;
      const q = $('.pj-q'); q.focus();
      q.oninput = () => {
        const s = q.value; if (!s) { $('.pj-results').innerHTML = ''; return; }
        const out = [];
        for (const [f, c] of Object.entries(proj.files)) c.split('\n').forEach((line, i) => { if (line.toLowerCase().includes(s.toLowerCase()) && out.length < 200) out.push(`<div class="pj-hit" data-f="${esc(f)}" data-line="${i + 1}"><b>${esc(f)}:${i + 1}</b><span>${esc(line.trim().slice(0, 90))}</span></div>`); });
        $('.pj-results').innerHTML = out.join('') || '<p class="muted">見つかりません</p>';
      };
    } else {
      sideEl.innerHTML = `<div class="pj-side-head"><b>プロジェクト</b><button class="icon-btn sm" data-a="newproj" title="新しいプロジェクト">${icon('plus', 15)}</button></div>${projects.list().map((p) => `<div class="pj-row proj ${p.id === proj.id ? 'sel' : ''}" data-p="${p.id}">${icon('folder', 14)}<span>${esc(p.name)}</span><small>${fmtDate(p.updated)}</small></div>`).join('')}`;
    }
  }
  function links() {
    const ls = (proj.links || []).map((l) => { const it = l.kind === 'doc' ? docs.get(l.id) : notes.get(l.id); if (!it) return ''; const t = l.kind === 'doc' ? it.title : (it.body || '').split('\n')[0].replace(/^#+\s*/, '').slice(0, 40); return `<div class="pj-row" data-go="${l.kind === 'doc' ? 'docs' : 'notes'}" data-oid="${l.id}">${icon(l.kind === 'doc' ? 'edit' : 'bookmark', 14)}<span>${esc(t || '無題')}</span></div>`; }).join('');
    return ls ? `<div class="pj-side-head"><b>関連ドキュメント・ノート</b></div>${ls}` : '';
  }
  const highlightTree = () => el.querySelectorAll('.pj-row.file').forEach((r) => r.classList.toggle('sel', r.dataset.f === proj.active));

  function createFile(dir = '') {
    const name = prompt('ファイル名（例: js/app.js）', dir ? dir + '/' : '');
    if (!name) return; const p = name.replace(/^\/+/, '');
    if (proj.files[p] != null) return toast('同じ名前のファイルがあります', 'error');
    proj.files[p] = ''; delete proj.files[p.split('/').slice(0, -1).concat('.keep').join('/')];
    renderSide(); showFile(p);
  }
  function rename(path, isDir) {
    const to = prompt('新しい名前', path); if (!to || to === path) return;
    for (const f of Object.keys(proj.files)) {
      if (isDir ? f.startsWith(path + '/') : f === path) { const nf = isDir ? to + f.slice(path.length) : to; proj.files[nf] = proj.files[f]; delete proj.files[f]; proj.open = proj.open.map((o) => (o === f ? nf : o)); if (proj.active === f) proj.active = nf; }
    }
    save(); renderSide(); showFile(proj.active); run();
  }
  function remove(path, isDir) {
    if (!confirm(`「${path}」を削除しますか？`)) return;
    for (const f of Object.keys(proj.files)) if (isDir ? f.startsWith(path + '/') : f === path) delete proj.files[f];
    proj.open = proj.open.filter((f) => proj.files[f] != null);
    save(); renderSide(); showFile(proj.files[proj.active] != null ? proj.active : proj.open[0] || Object.keys(proj.files)[0]); run();
  }

  // ---------- run / console ----------
  function entries() { return Object.keys(proj.files).filter((f) => f.endsWith('.html')); }
  function run() {
    logs = []; renderLogs();
    const sel = $('.pj-entry'); const es = entries();
    const cur = es.includes(sel.value) ? sel.value : es.includes('index.html') ? 'index.html' : es[0];
    sel.innerHTML = es.map((f) => `<option ${f === cur ? 'selected' : ''}>${esc(f)}</option>`).join('');
    if (proj.active?.endsWith('.md')) { frame.srcdoc = mdDoc(proj.files[proj.active]); return; }
    frame.srcdoc = bundle(proj.files, cur, HOOK);
  }
  const mdDoc = (md) => `<!doctype html><meta charset="utf-8"><style>body{font:15px/1.7 system-ui;max-width:760px;margin:24px auto;padding:0 20px;color:#111}pre{background:#f4f4f4;padding:12px;border-radius:8px;overflow:auto}code{font-family:ui-monospace,monospace}</style><body>${renderMarkdown(md, { blockActions: false })}`;
  addEventListener('message', (e) => {
    if (e.source !== frame.contentWindow || !e.data?.__fude) return;
    const d = e.data; if (d.type === 'loaded') return; if (d.type === 'clear') { logs = []; renderLogs(); return; }
    logs.push(d); renderLogs();
  });
  function renderLogs() {
    logEl.innerHTML = logs.slice(-300).map((l) => `<div class="pj-l ${l.type}">${esc(l.args.join(' '))}</div>`).join('');
    logEl.scrollTop = logEl.scrollHeight;
    const n = logs.filter((l) => l.type === 'error').length;
    $('.pj-errs').textContent = n ? `${n} 件のエラー` : '';
  }

  // ---------- quick open ----------
  function quickOpen() {
    const { el: m, close } = app.modal(`<div class="pal-in">${icon('search', 16)}<input placeholder="ファイル名を入力" spellcheck="false"></div><div class="pal-list"></div>`, { cls: 'palette qo' });
    const inp = m.querySelector('input'), list = m.querySelector('.pal-list'); let idx = 0, shown = [];
    const draw = () => { const q = inp.value.toLowerCase(); shown = Object.keys(proj.files).filter((f) => !f.endsWith('.keep') && f.toLowerCase().includes(q)).slice(0, 40); idx = Math.min(idx, shown.length - 1); list.innerHTML = shown.map((f, i) => `<button class="pal-item ${i === idx ? 'sel' : ''}" data-f="${esc(f)}">${fileIcon(f)}<span>${esc(f.split('/').pop())}</span><small>${esc(f)}</small></button>`).join(''); };
    inp.oninput = () => { idx = 0; draw(); };
    inp.onkeydown = (e) => { if (e.key === 'ArrowDown') { idx = Math.min(shown.length - 1, idx + 1); draw(); e.preventDefault(); } if (e.key === 'ArrowUp') { idx = Math.max(0, idx - 1); draw(); e.preventDefault(); } if (e.key === 'Enter' && shown[idx]) { close(); showFile(shown[idx]); } };
    list.onclick = (e) => { const b = e.target.closest('[data-f]'); if (b) { close(); showFile(b.dataset.f); } };
    draw(); inp.focus();
  }

  // ---------- events ----------
  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'run') run();
    if (a === 'clear') { logs = []; renderLogs(); }
    if (a === 'quick') quickOpen();
    if (a === 'preview') el.classList.toggle('no-prev');
    if (a === 'newfile') createFile();
    if (a === 'newdir') { const d = prompt('フォルダー名'); if (d) { proj.files[d.replace(/\/+$/, '') + '/.keep'] = ''; save(); renderSide(); } }
    if (a === 'newproj') { const n = prompt('プロジェクト名', '新しいプロジェクト'); if (n) open(newProject(n).id); }
    if (a === 'export') { download((proj.name || 'project') + '.html', bundle(proj.files, $('.pj-entry').value || 'index.html'), 'text/html'); toast('HTML に書き出しました'); }
    if (a === 'agent') st.show('agent', { target: 'project:' + proj.id });
    const x = e.target.closest('[data-x]');
    if (x) { e.stopPropagation(); const f = x.dataset.x; proj.open = proj.open.filter((o) => o !== f); if (proj.active === f) showFile(proj.open[proj.open.length - 1]); else renderTabs(); save(); return; }
    const sd = e.target.closest('[data-side]'); if (sd) { side = sd.dataset.side; renderSide(); }
    const f = e.target.closest('.pj-tab[data-f], .pj-row.file[data-f]'); if (f) showFile(f.dataset.f);
    const h = e.target.closest('.pj-hit'); if (h) { showFile(h.dataset.f); const line = view.state.doc.line(+h.dataset.line); view.dispatch({ selection: { anchor: line.from, head: line.to }, scrollIntoView: true }); view.focus(); }
    const d = e.target.closest('.pj-row.dir'); if (d) { collapsed.has(d.dataset.dir) ? collapsed.delete(d.dataset.dir) : collapsed.add(d.dataset.dir); renderSide(); }
    const p = e.target.closest('.pj-row.proj'); if (p) open(p.dataset.p);
  });
  el.addEventListener('contextmenu', (e) => {
    const r = e.target.closest('.pj-row.file, .pj-row.dir'); if (!r) return; e.preventDefault();
    const isDir = r.classList.contains('dir'); const path = isDir ? r.dataset.dir : r.dataset.f;
    const act = prompt(`「${path}」\n1: 名前の変更　2: 削除${isDir ? '　3: この中に新しいファイル' : ''}`, '1');
    if (act === '1') rename(path, isDir); if (act === '2') remove(path, isDir); if (act === '3' && isDir) createFile(path);
  });
  $('.pj-entry').onchange = run;
  $('.pj-name').addEventListener('input', () => { proj.name = $('.pj-name').textContent.trim() || '無題'; save(); });
  $('.pj-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });
  addEventListener('keydown', (e) => {
    if (st.current() !== 'project') return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'p' && !e.shiftKey) { e.preventDefault(); quickOpen(); }
    if (mod && e.key === 'Enter') { e.preventDefault(); run(); }
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); projects.put(proj); toast('保存しました'); }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); side = 'search'; renderSide(); }
  }, true);

  return {
    refresh(arg) { if (arg?.id || !proj) open(arg?.id); else { proj = projects.get(proj.id) || proj; showFile(proj.active); renderSide(); run(); } },
    get project() { return proj; },
  };
}
