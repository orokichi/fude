// Code Studio shell: home screen + full-screen workspaces (project, docs, notes, agent).
// The pen editor ("code" view) is the original screen and keeps its layout.
import { projects, docs, notes, runs, newProject, fmtDate, esc } from './store.js';

const VIEWS = {
  project: () => import('./project.js'),
  docs: () => import('./docs.js'),
  notes: () => import('./notes.js'),
  agent: () => import('./agent.js'),
  phone: () => import('./phone.js'),
};
const MODES = [
  { id: 'code', label: 'コード', sub: 'HTML・CSS・JS のペン', icon: 'grid' },
  { id: 'project', label: 'プロジェクト', sub: 'ファイルとフォルダーで本格開発', icon: 'folder' },
  { id: 'docs', label: 'ドキュメント', sub: 'Markdown で文書作成', icon: 'edit' },
  { id: 'notes', label: 'ノート', sub: 'すばやくメモ・アイデア', icon: 'bookmark' },
  { id: 'agent', label: 'エージェント', sub: 'AI が自律的に作業', icon: 'spark' },
  { id: 'phone', label: 'スマホ', sub: 'Android をエージェントで操作', icon: 'mobile' },
];

export function initStudio(app) {
  const { icon } = app;
  if (window.CodeStudioAndroid) document.documentElement.classList.add('android-app');
  const host = document.createElement('div');
  host.className = 'studio-host';
  document.body.appendChild(host);
  const mounted = {};
  let current = 'code';

  const st = app.studio = {
    current: () => current,
    async show(id, arg) {
      if (id === 'code') { host.querySelectorAll('.sv').forEach((v) => (v.hidden = true)); host.classList.remove('on'); current = 'code'; setHash(''); app.editors?.[app.activeTab]?.focus(); return; }
      host.classList.add('on');
      if (!mounted[id]) {
        const el = document.createElement('section');
        el.className = 'sv sv-' + id; host.appendChild(el);
        if (id === 'home') mounted.home = { el, refresh: () => renderHome(el) };
        else { const m = await VIEWS[id](); mounted[id] = { el, ...m.mount(el, app, st) }; }
      }
      host.querySelectorAll('.sv').forEach((v) => (v.hidden = v !== mounted[id].el));
      current = id; setHash(id);
      mounted[id].refresh?.(arg);
    },
    header(title, extra = '') {
      return `<header class="sv-top"><button class="sv-brand" data-home title="ホーム"><img src="/icon.svg" alt="" width="26" height="26"><span>Code Studio</span></button>
        <nav class="sv-modes">${MODES.map((m) => `<button data-go="${m.id}" title="${m.sub}">${icon(m.icon, 15)}<span>${m.label}</span></button>`).join('')}</nav>
        <div class="sv-title">${title}</div><div class="sv-actions">${extra}</div></header>`;
    },
  };
  const setHash = (id) => { const h = id && id !== 'home' ? '#/' + id : id === 'home' ? '#/home' : ''; if (location.hash !== h && !/^#\/(v|p)\//.test(location.hash)) history.replaceState(null, '', location.pathname + h); };

  host.addEventListener('click', (e) => {
    if (e.target.closest('[data-home]')) { st.show('home'); return; }
    const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); st.show(g.dataset.go, g.dataset.oid ? { id: g.dataset.oid } : g.dataset.arg); }
  });
  // brand icon on the code screen opens Home
  document.querySelector('.topbar .brand')?.addEventListener('click', (e) => { e.preventDefault(); st.show('home'); });
  addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'H' || e.key === 'h')) { e.preventDefault(); st.show('home'); } });

  function renderHome(el) {
    const hour = new Date().getHours();
    const greet = hour < 5 ? 'こんばんは' : hour < 11 ? 'おはようございます' : hour < 18 ? 'こんにちは' : 'こんばんは';
    const recent = [
      ...(app.listPens?.() || []).slice(0, 8).map((p) => ({ kind: 'code', id: p.id, title: p.title, t: p.updated, icon: 'grid', label: 'ペン' })),
      ...projects.list().map((p) => ({ kind: 'project', id: p.id, title: p.name, t: p.updated, icon: 'folder', label: `${Object.keys(p.files).length} ファイル` })),
      ...docs.list().map((d) => ({ kind: 'docs', id: d.id, title: d.title || '無題', t: d.updated, icon: 'edit', label: 'ドキュメント' })),
      ...notes.list().slice(0, 6).map((n) => ({ kind: 'notes', id: n.id, title: (n.body || '').split('\n')[0].slice(0, 40) || '空のノート', t: n.updated, icon: 'bookmark', label: 'ノート' })),
      ...runs.list().slice(0, 6).map((r) => ({ kind: 'agent', id: r.id, title: r.task.slice(0, 50), t: r.updated, icon: 'spark', label: r.status === 'done' ? '完了' : r.status === 'error' ? 'エラー' : '停止' })),
    ].sort((a, b) => b.t - a.t).slice(0, 16);
    el.innerHTML = `${st.header('ホーム')}
    <div class="home">
      <div class="home-hero"><h1>${greet}、${esc(app.user?.name?.split(' ')[0] || app.user?.login || '')}さん</h1><p>何を作りますか？</p>
        <form class="home-ask"><span>${icon('spark', 18)}</span><input name="q" placeholder="エージェントに頼む（例: ToDo アプリを作って）" autocomplete="off"><button class="btn primary">${icon('send', 15)}<span>実行</span></button></form></div>
      <div class="home-modes">${MODES.map((m) => `<button class="home-card" data-new="${m.id}">${icon(m.icon, 22)}<b>${m.label}</b><span>${m.sub}</span></button>`).join('')}</div>
      <h2 class="home-h">最近</h2>
      <div class="home-recent">${recent.map((r) => `<button class="home-item" data-open="${r.kind}" data-id="${r.id}">${icon(r.icon, 16)}<span class="hi-t">${esc(r.title)}</span><span class="hi-k">${r.label}</span><span class="hi-d">${fmtDate(r.t)}</span></button>`).join('') || '<p class="muted">まだ何もありません。上のカードから始めましょう。</p>'}</div>
      <p class="home-foot">${icon('info', 13)} ロゴでいつでもホームへ ・ Ctrl+Shift+H</p>
    </div>`;
    el.querySelector('.home-ask').onsubmit = (e) => { e.preventDefault(); const q = e.target.q.value.trim(); st.show('agent', q ? { task: q } : undefined); };
    el.querySelector('.home-modes').onclick = (e) => {
      const b = e.target.closest('[data-new]'); if (!b) return;
      const m = b.dataset.new;
      if (m === 'code') { st.show('code'); return; }
      if (m === 'project') { const p = newProject(); st.show('project', { id: p.id }); return; }
      st.show(m, { create: true });
    };
    el.querySelector('.home-recent').onclick = (e) => {
      const b = e.target.closest('[data-open]'); if (!b) return;
      if (b.dataset.open === 'code') { app.openPen(b.dataset.id); st.show('code'); return; }
      st.show(b.dataset.open, { id: b.dataset.id });
    };
  }

  const m = location.hash.match(/^#\/(home|project|docs|notes|agent|phone)$/);
  if (m) st.show(m[1]);
  return st;
}
