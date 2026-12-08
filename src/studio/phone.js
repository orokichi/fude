// "スマホ" view: pair with Code Studio for Android and run agent tasks on the phone from the Chromebook.
import { phone } from './phone-link.js';
import { notes, projects, uid, esc, fmtDate } from './store.js';

const ACT = { tap: 'タップ', long_press: '長押し', type: 'キーボード入力', key: 'キー', scroll: 'スクロール', back: '戻る', home: 'ホーム', launch: 'アプリ起動', open_url: 'URL を開く', wait: '待機', web_search: 'Web 検索', fetch_page: 'ページを読む', note: 'ノートに記録', finish: '完了', recents: '最近のアプリ', notifications: '通知' };
const ST = { sent: '送信済み', running: '実行中', waiting_unlock: 'ロック解除待ち', done: '完了', stopped: '停止', error: 'エラー', rejected: '実行されませんでした', denied: '拒否', 'no-reply': '応答なし', timeout: '時間切れ' };

export function saveRunAsNote(r, projectId) {
  const body = `# スマホでの実行: ${r.task}\n\n状態: ${ST[r.status] || r.status} ・ ${new Date().toLocaleString('ja-JP')}\n\n## 結果\n${r.summary || '(なし)'}\n\n${r.plan ? `## 計画\n${r.plan}\n\n` : ''}## 操作ログ\n${r.steps.map((s) => `- ${s.n}. ${ACT[s.action] || s.action} ${s.thought ? '— ' + s.thought : ''}${s.result ? `\n  → ${s.result}` : ''}`).join('\n') || '(なし)'}\n\n#スマホ #エージェント\n`;
  const n = notes.put({ id: uid(), body, projectId, created: Date.now() });
  const p = projectId && projects.get(projectId);
  if (p) { p.links = p.links || []; p.links.push({ kind: 'note', id: n.id }); projects.put(p); }
  return n;
}

export function mount(el, app, st) {
  const { icon, toast } = app;
  let cur = null;
  el.innerHTML = `${st.header('スマホ', `<button class="btn" data-a="hello" title="スマホの状態を確認">${icon('refresh')}<span>状態を確認</span></button>`)}<div class="ph"></div>`;
  const root = el.querySelector('.ph');

  function draw() {
    if (!phone.paired) {
      root.innerHTML = `<div class="ph-pair">
        <div class="ph-hero">${icon('mobile', 40)}</div>
        <h2>スマホをエージェントで操作</h2>
        <p>Android の <b>Code Studio 3.0</b> → リモート →「ペアリングコードを作成」で表示された 16 文字のコードを入力してください。通信はこのコードから作った鍵で端末間暗号化されます。</p>
        <form class="ph-pair-form"><input name="code" placeholder="ABCD-EFGH-JKLM-NPQR" autocomplete="off" spellcheck="false" maxlength="19"><button class="btn primary">接続</button></form>
      </div>`;
      root.querySelector('form').onsubmit = async (e) => { e.preventDefault(); try { await phone.pair(e.target.code.value); toast('スマホとペアリングしました'); draw(); } catch (err) { toast(err.message, 'error'); } };
      return;
    }
    const s = phone.status;
    const seen = phone.lastSeen ? fmtDate(phone.lastSeen) : '未確認';
    const chips = s ? [
      [s.a11y ? 'check' : 'bug', s.a11y ? 'ユーザー補助 オン' : 'ユーザー補助 オフ'],
      [s.locked ? 'lock' : 'check', s.locked ? 'ロック中' : 'ロック解除中'],
      [s.busy ? 'spark' : 'check', s.busy ? '実行中' : '待機中'],
      ['spark', s.models || 'モデル未設定'],
    ] : [];
    const r = cur && phone.runs.get(cur);
    root.innerHTML = `<div class="ph-grid">
      <section class="ph-card">
        <div class="ph-dev">${icon('mobile', 22)}<div><b>${esc(s?.device || 'スマートフォン')}</b><small>コード ${esc(phone.code)} ・ 最終応答 ${seen}</small></div><button class="link" data-a="unpair">解除</button></div>
        <div class="ph-chips">${chips.map(([i, t]) => `<span class="chip">${icon(i, 13)}${esc(t)}</span>`).join('') || '<span class="muted">「状態を確認」でスマホの状態を取得します</span>'}</div>
        <form class="ph-task"><textarea name="task" rows="3" placeholder="例: Chrome で明日の井原市の天気を調べてノートにまとめて"></textarea>
          <div class="ph-row"><select name="proj"><option value="">結果をノートに保存</option>${projects.list().map((p) => `<option value="${p.id}">ノートに保存して「${esc(p.name)}」に紐づけ</option>`).join('')}</select>
          <button class="btn primary" ${r && ['sent', 'running', 'waiting_unlock'].includes(r.status) ? 'disabled' : ''}>${icon('play')}<span>スマホで実行</span></button></div></form>
      </section>
      <section class="ph-card ph-live">${r ? `
        <div class="ph-live-head"><b>${esc(r.task)}</b><span class="chip">${ST[r.status] || r.status}</span>${['running', 'waiting_unlock', 'sent'].includes(r.status) ? `<button class="btn" data-a="stop">${icon('stop')}<span>停止</span></button>` : ''}</div>
        ${r.status === 'waiting_unlock' ? '<p class="muted">スマホのロックが解除されると自動で始まります。</p>' : ''}
        ${r.plan ? `<pre class="ph-plan">${esc(r.plan)}</pre>` : ''}
        <ol class="ph-steps">${r.steps.map((x) => `<li><b>${ACT[x.action] || esc(x.action)}</b> ${esc(x.thought || '')}<small>${esc(x.result || '')}${x.model ? ' ・ ' + esc(x.model) : ''}</small></li>`).join('')}</ol>
        ${r.summary ? `<div class="ph-sum">${esc(r.summary)}</div>` : ''}` : `<p class="muted">実行するとスマホの操作がここにリアルタイムで表示されます。</p>`}</section>
    </div>`;
    root.querySelector('.ph-task').onsubmit = async (e) => {
      e.preventDefault();
      const task = e.target.task.value.trim(); if (!task) return;
      const proj = e.target.proj.value || undefined;
      const res = await phone.run(app, task, { onUpdate: (x) => { cur = x.id; draw(); } });
      if (res.id) cur = res.id;
      if (res.status === 'denied') return toast('キャンセルしました');
      if (res.steps?.length || res.status === 'done') { const n = saveRunAsNote(res, proj); toast(`結果をノートに保存しました`); app.studio?.refreshHome?.(); n; }
      else toast(res.summary || ST[res.status], 'error');
      draw();
    };
  }

  el.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    try {
      if (a === 'hello') { await phone.hello(); toast('スマホに問い合わせました'); }
      if (a === 'unpair' && confirm('スマホとのペアリングを解除しますか？')) { phone.unpair(); draw(); }
      if (a === 'stop' && cur) { await phone.stop(cur); toast('停止を送りました'); }
    } catch (err) { toast(err.message, 'error'); }
  });
  phone.on(() => { if (st.current() === 'phone') draw(); });
  phone.connect().then(() => phone.paired && phone.hello()).catch(() => {});
  draw();
  return { refresh: () => { phone.connect().catch(() => {}); draw(); } };
}
