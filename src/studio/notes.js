// Notes mode: quick notes with tags, pins, search, colors, and AI tidy-up.
import { createEditor } from '../editor.js';
import { notes, docs, uid, esc, fmtDate } from './store.js';
import { ask, md } from './ai-util.js';

export function mount(el, app, st) {
  const { icon, toast } = app;
  let cur = null, view = null, q = '', tag = '', saveT, editing = false;
  el.innerHTML = `${st.header('ノート', `<button class="btn primary" data-a="new" title="新しいノート (Alt+N)">${icon('plus')}<span>ノート</span></button>`)}
    <div class="nt">
      <aside class="nt-side"><input class="nt-q" placeholder="ノートを検索" spellcheck="false"><div class="nt-tags"></div><div class="nt-list"></div></aside>
      <div class="nt-main"><div class="nt-bar"></div><div class="nt-body"></div></div>
    </div>`;
  const $ = (s) => el.querySelector(s);
  const tagsOf = (b) => [...new Set((b.match(/(^|\s)#([^\s#]+)/g) || []).map((t) => t.trim().slice(1)))];
  const title = (n) => (n.body || '').split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '').slice(0, 60) || '空のノート';

  function list() {
    const all = notes.list();
    const tags = [...new Set(all.flatMap((n) => tagsOf(n.body)))];
    $('.nt-tags').innerHTML = tags.length ? [`<button class="${!tag ? 'on' : ''}" data-tag="">すべて</button>`, ...tags.map((t) => `<button class="${tag === t ? 'on' : ''}" data-tag="${esc(t)}">#${esc(t)}</button>`)].join('') : '';
    const shown = all.filter((n) => (!q || n.body.toLowerCase().includes(q.toLowerCase())) && (!tag || tagsOf(n.body).includes(tag)));
    $('.nt-list').innerHTML = shown.map((n) => `<div class="nt-card ${n.id === cur?.id ? 'sel' : ''}" data-n="${n.id}">${n.pinned ? `<span class="nt-pin">${icon('bookmark', 12)}</span>` : ''}<b>${esc(title(n))}</b><p>${esc(n.body.split('\n').slice(1).join(' ').replace(/[#*`>-]/g, '').trim().slice(0, 90))}</p><small>${fmtDate(n.updated)}</small></div>`).join('') || '<p class="muted pad">ノートがありません</p>';
  }
  function create(body = '') { const n = notes.put({ id: uid(), body, created: Date.now() }); q = ''; $('.nt-q').value = ''; open(n.id, true); }
  async function open(id, edit = false) {
    cur = notes.get(id) || notes.list()[0];
    if (!cur) { $('.nt-bar').innerHTML = ''; $('.nt-body').innerHTML = `<div class="nt-empty">${icon('bookmark', 30)}<p>思いついたことを、すぐメモ。<br><code>#タグ</code> で整理できます。</p><button class="btn primary" data-a="new">${icon('plus')}最初のノート</button></div>`; list(); return; }
    editing = edit || !cur.body;
    $('.nt-bar').innerHTML = `<span class="muted">${new Date(cur.updated).toLocaleString('ja-JP')}</span><span class="grow"></span>
      <button class="icon-btn" data-a="toggle" title="${editing ? '表示' : '編集'}">${icon(editing ? 'eye' : 'edit')}</button>
      <button class="icon-btn ${cur.pinned ? 'on' : ''}" data-a="pin" title="ピン留め">${icon('bookmark')}</button>
      <button class="btn sm ai-only" data-a="tidy" title="AI で整理">${icon('spark', 14)}<span>AI で整理</span></button>
      <button class="icon-btn" data-a="todoc" title="ドキュメントにする">${icon('external')}</button>
      <button class="icon-btn" data-a="del" title="削除">${icon('trash')}</button>`;
    view?.destroy(); view = null;
    if (editing) {
      $('.nt-body').innerHTML = '<div class="nt-ed"></div>';
      view = createEditor($('.nt-ed'), { lang: 'md', doc: cur.body, onChange: (t) => { cur.body = t; clearTimeout(saveT); saveT = setTimeout(() => { notes.put(cur); list(); }, 400); } });
      view.dom.classList.add('dc-cm'); view.focus();
    } else {
      $('.nt-body').innerHTML = `<article class="md-doc nt-read">${await md(cur.body)}</article>`;
      $('.nt-read').querySelectorAll('input[type=checkbox]').forEach((c, i) => { c.disabled = false; c.onchange = () => { let k = -1; cur.body = cur.body.replace(/- \[( |x)\]/g, (m) => (++k === i ? (c.checked ? '- [x]' : '- [ ]') : m)); notes.put(cur); }; });
    }
    list();
  }
  async function tidy() {
    const btn = el.querySelector('[data-a="tidy"]'); btn.classList.add('busy');
    try {
      const out = await ask(app, [{ role: 'system', content: 'メモを整理するアシスタントです。内容を変えずに、見出し・箇条書き・チェックリストで読みやすい Markdown に整えてください。最後に関連する #タグ を 1〜3 個。整えた本文だけを出力。' }, { role: 'user', content: cur.body }]);
      cur.body = out.replace(/^```(?:markdown|md)?\n?|```\s*$/g, '').trim() + '\n'; notes.put(cur); open(cur.id); toast('ノートを整理しました');
    } catch (e) { if (e.message !== 'no-key') toast('AI エラー: ' + e.message, 'error'); }
    btn?.classList.remove('busy');
  }
  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'new') create();
    if (a === 'toggle') open(cur.id, !editing);
    if (a === 'pin') { cur.pinned = !cur.pinned; notes.put(cur); open(cur.id, editing); }
    if (a === 'del' && confirm('このノートを削除しますか？')) { notes.del(cur.id); cur = null; open(); }
    if (a === 'tidy') tidy();
    if (a === 'todoc') { const d = docs.put({ id: uid(), title: title(cur), body: cur.body, created: Date.now() }); st.show('docs', { id: d.id }); }
    const t = e.target.closest('[data-tag]'); if (t) { tag = t.dataset.tag; list(); }
    const n = e.target.closest('[data-n]'); if (n) open(n.dataset.n);
  });
  $('.nt-q').addEventListener('input', (e) => { q = e.target.value; list(); });
  addEventListener('keydown', (e) => { if (st.current() === 'notes' && e.altKey && e.key.toLowerCase() === 'n') { e.preventDefault(); create(); } });
  return { refresh(arg) { if (arg?.create) create(); else open(arg?.id || cur?.id); } };
}
