// Document mode: Markdown writing with live preview and AI writing tools.
import { createEditor } from '../editor.js';
import { docs, uid, esc, fmtDate, download } from './store.js';
import { ask, md } from './ai-util.js';

const TEMPLATES = {
  blank: { title: '無題のドキュメント', body: '# 無題のドキュメント\n\n' },
  readme: { title: 'README', body: '# プロジェクト名\n\n## 概要\n\n## 使い方\n\n```bash\nnpm install\nnpm run dev\n```\n\n## ライセンス\n\nMIT\n' },
  report: { title: 'レポート', body: '# レポート\n\n## はじめに\n\n## 方法\n\n## 結果\n\n| 項目 | 値 |\n| --- | --- |\n|  |  |\n\n## まとめ\n' },
  spec: { title: '仕様書', body: '# 仕様書\n\n## 目的\n\n## 要件\n\n- [ ] \n\n## 画面\n\n## データ\n\n## スケジュール\n' },
};
const AI = [
  ['continue', '続きを書く'], ['improve', '読みやすく'], ['proof', '誤字を直す'], ['summary', '要約'], ['toc', '目次を作る'], ['en', '英語に翻訳'],
];
const PROMPT = {
  continue: 'この文書の続きを、同じ文体・Markdown 形式で自然に書いてください。続き部分だけを出力。',
  improve: '選択部分（なければ全体）を、意味を変えずに読みやすく書き直してください。Markdown で、書き直した本文だけを出力。',
  proof: '選択部分（なければ全体）の誤字脱字・文法を直してください。直した本文だけを Markdown で出力。',
  summary: 'この文書を 3〜5 行の箇条書きで要約してください。要約だけを Markdown で出力。',
  toc: 'この文書の見出しから Markdown の目次（リンク付きリスト）を作ってください。目次だけを出力。',
  en: '選択部分（なければ全体）を自然な英語に翻訳してください。Markdown を保ち、翻訳だけを出力。',
};

export function mount(el, app, st) {
  const { icon, toast } = app;
  let doc = null, view = null, saveT, prevT, busy = null;
  el.innerHTML = `${st.header('<input class="dc-title" spellcheck="false" aria-label="タイトル">', `
      <span class="dc-count muted"></span>
      <button class="icon-btn" data-a="view" title="表示切替（編集・両方・プレビュー）">${icon('layoutLeft')}</button>
      <button class="icon-btn" data-a="md" title=".md で書き出す">${icon('download')}</button>
      <button class="btn" data-a="html" title="HTML で書き出す">${icon('share')}<span>HTML</span></button>`)}
    <div class="dc">
      <aside class="dc-side"><div class="pj-side-head"><b>ドキュメント</b><button class="icon-btn sm" data-a="new" title="新規">${icon('plus', 15)}</button></div><div class="dc-list"></div></aside>
      <div class="dc-main">
        <div class="dc-tools">
          ${[['h', 'H', '見出し'], ['b', '<b>B</b>', '太字 (Ctrl+B)'], ['i', '<i>I</i>', '斜体 (Ctrl+I)'], ['ul', '•', '箇条書き'], ['ol', '1.', '番号付き'], ['task', '☐', 'チェックリスト'], ['quote', '❝', '引用'], ['code', '&lt;/&gt;', 'コード'], ['link', '🔗', 'リンク'], ['table', '▦', '表']].map(([k, l, t]) => `<button data-fmt="${k}" title="${t}">${l}</button>`).join('')}
          <span class="sep"></span>
          <span class="dc-ai ai-only">${icon('spark', 14)}${AI.map(([k, l]) => `<button data-ai="${k}">${l}</button>`).join('')}</span>
        </div>
        <div class="dc-split"><div class="dc-ed"></div><article class="dc-prev md-doc"></article></div>
      </div>
    </div>`;
  const $ = (s) => el.querySelector(s);
  const modes = ['both', 'edit', 'read']; let mode = 0;

  function list() {
    $('.dc-list').innerHTML = docs.list().map((d) => `<div class="pj-row ${d.id === doc?.id ? 'sel' : ''}" data-d="${d.id}">${icon('edit', 14)}<span>${esc(d.title || '無題')}</span><small>${fmtDate(d.updated)}</small><button class="dc-del" data-del="${d.id}" title="削除">${icon('trash', 13)}</button></div>`).join('');
  }
  function create(tpl = 'blank') { const t = TEMPLATES[tpl]; return docs.put({ id: uid(), title: t.title, body: t.body, created: Date.now() }); }
  function open(id) {
    doc = docs.get(id) || docs.list()[0] || create();
    $('.dc-title').value = doc.title;
    view?.destroy(); $('.dc-ed').innerHTML = '';
    view = createEditor($('.dc-ed'), { lang: 'md', doc: doc.body, onChange: (t) => { doc.body = t; save(); preview(); } });
    view.dom.classList.add('dc-cm');
    list(); preview(true);
  }
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { docs.put(doc); list(); }, 500); };
  function preview(now) {
    clearTimeout(prevT);
    prevT = setTimeout(async () => {
      $('.dc-prev').innerHTML = await md(doc.body);
      const chars = doc.body.replace(/\s/g, '').length;
      $('.dc-count').textContent = `${chars.toLocaleString()} 文字 ・ 約 ${Math.max(1, Math.round(chars / 500))} 分`;
    }, now ? 0 : 150);
  }
  function wrap(before, after = before, placeholder = '') {
    const s = view.state.selection.main; const text = view.state.sliceDoc(s.from, s.to) || placeholder;
    view.dispatch({ changes: { from: s.from, to: s.to, insert: before + text + after }, selection: { anchor: s.from + before.length, head: s.from + before.length + text.length } }); view.focus();
  }
  function linePrefix(p) {
    const s = view.state.selection.main; const a = view.state.doc.lineAt(s.from), b = view.state.doc.lineAt(s.to); const ch = [];
    for (let n = a.number, i = 1; n <= b.number; n++, i++) { const l = view.state.doc.line(n); ch.push({ from: l.from, insert: typeof p === 'function' ? p(i) : p }); }
    view.dispatch({ changes: ch }); view.focus();
  }
  const FMT = {
    h: () => linePrefix('## '), b: () => wrap('**', '**', '太字'), i: () => wrap('*', '*', '斜体'), ul: () => linePrefix('- '), ol: () => linePrefix((i) => i + '. '),
    task: () => linePrefix('- [ ] '), quote: () => linePrefix('> '), code: () => wrap('\n```\n', '\n```\n', 'コード'), link: () => wrap('[', '](https://)', 'リンク'),
    table: () => wrap('\n| 見出し | 見出し |\n| --- | --- |\n| ', ' |  |\n', 'セル'),
  };
  async function runAi(k) {
    if (busy) { busy.abort(); return; }
    const s = view.state.selection.main; const sel = view.state.sliceDoc(s.from, s.to);
    const user = `${PROMPT[k]}\n\n${sel ? `## 選択部分\n${sel}\n\n## 文書全体（参考）\n` : '## 文書\n'}${doc.body.slice(0, 24000)}`;
    busy = new AbortController();
    const btn = el.querySelector(`[data-ai="${k}"]`); btn.classList.add('busy');
    const replace = ['improve', 'proof', 'en'].includes(k) && sel;
    const at = replace ? s.from : k === 'continue' ? doc.body.length : ['summary', 'toc'].includes(k) ? (doc.body.indexOf('\n') + 1 || doc.body.length) : s.to;
    const end = replace ? s.to : at;
    const prefix = k === 'continue' ? (doc.body.endsWith('\n') ? '' : '\n') : ['summary', 'toc'].includes(k) ? '\n' : (!replace && !sel ? '' : '');
    let inserted = 0, first = true;
    try {
      await ask(app, [{ role: 'system', content: 'あなたは日本語の文章作成アシスタントです。指示された出力だけを返し、前置きや説明は書かないでください。' }, { role: 'user', content: user }], {
        signal: busy.signal,
        onDelta: (text) => {
          const out = prefix + text.replace(/^```(?:markdown|md)?\n?/, '').replace(/\n?```\s*$/, '') + (['summary', 'toc'].includes(k) ? '\n' : '');
          if (!replace && !sel && !['continue', 'summary', 'toc'].includes(k)) { /* whole-doc rewrite */ view.setDoc(out.trim() + '\n', 'ai'); return; }
          view.dispatch({ changes: { from: at, to: first ? end : at + inserted, insert: out }, userEvent: 'ai' }); first = false; inserted = out.length;
        },
      });
      toast('AI が書きました（Ctrl+Z で元に戻せます）');
    } catch (e) { if (e.name !== 'AbortError' && e.message !== 'no-key') toast('AI エラー: ' + e.message, 'error'); }
    btn.classList.remove('busy'); busy = null;
  }
  el.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'new') {
      const { el: m, close } = app.modal(`<div class="modal-head"><h3>${icon('edit')}新しいドキュメント</h3><button class="icon-btn" data-close>${icon('close')}</button></div><div class="dc-tpls">${Object.entries(TEMPLATES).map(([k, t]) => `<button class="home-card" data-tpl="${k}"><b>${t.title === '無題のドキュメント' ? '白紙' : t.title}</b><span>${esc(t.body.split('\n').slice(2, 5).join(' ').slice(0, 40))}</span></button>`).join('')}</div>`, { cls: 'sm' });
      m.querySelector('[data-close]').onclick = close;
      m.onclick = (ev) => { const b = ev.target.closest('[data-tpl]'); if (b) { close(); open(create(b.dataset.tpl).id); } };
    }
    if (a === 'view') { mode = (mode + 1) % 3; $('.dc-split').dataset.mode = modes[mode]; }
    if (a === 'md') download((doc.title || 'document') + '.md', doc.body, 'text/markdown');
    if (a === 'html') download((doc.title || 'document') + '.html', `<!doctype html><html lang="ja"><meta charset="utf-8"><title>${esc(doc.title)}</title><style>body{font:16px/1.75 system-ui;max-width:760px;margin:40px auto;padding:0 20px}pre{background:#f4f4f4;padding:12px;border-radius:8px;overflow:auto}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:6px 10px}</style><body>${await md(doc.body)}`, 'text/html');
    const f = e.target.closest('[data-fmt]'); if (f) FMT[f.dataset.fmt]();
    const ai = e.target.closest('[data-ai]'); if (ai) runAi(ai.dataset.ai);
    const del = e.target.closest('[data-del]'); if (del) { e.stopPropagation(); if (confirm('このドキュメントを削除しますか？')) { docs.del(del.dataset.del); if (doc.id === del.dataset.del) open(); else list(); } return; }
    const d = e.target.closest('[data-d]'); if (d) open(d.dataset.d);
  });
  $('.dc-title').addEventListener('input', (e) => { doc.title = e.target.value; save(); });
  addEventListener('keydown', (e) => {
    if (st.current() !== 'docs' || !(e.ctrlKey || e.metaKey)) return;
    if (e.key === 'b') { e.preventDefault(); FMT.b(); } if (e.key === 'i' && view?.hasFocus) { e.preventDefault(); e.stopPropagation(); FMT.i(); }
    if (e.key === 's') { e.preventDefault(); docs.put(doc); toast('保存しました'); }
  }, true);
  return { refresh(arg) { if (arg?.create) { open(create().id); } else if (arg?.id || !doc) open(arg?.id); } };
}
