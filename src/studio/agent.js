// Agent mode: Codex-style autonomous workflow. The AI plans, reads and writes files, runs the preview,
// reads console errors and iterates until done. Every step is shown; writes can require approval.
import { diffLines } from 'diff';
import { HOOK } from '../preview.js';
import { prettyName } from '../ai.js';
import { projects, runs, newProject, uid, esc, fmtDate, bundle } from './store.js';
import { ask, md } from './ai-util.js';

const MAX_STEPS = 16;
const SYSTEM = `あなたは Code Studio のコーディングエージェントです。ユーザーのタスクを、ツールを使って自律的に最後までやり遂げます。
対象はブラウザで動く Web プロジェクト（HTML / CSS / JavaScript / Markdown など）です。

毎回、次の形の JSON オブジェクトを 1 つだけ返してください（前後に文章を書かない）:
{"thought": "今の状況と次にやることを日本語で 1〜2 文", "action": "<ツール名>", "args": { ... }}

ツール:
- list_files {}  … ファイル一覧とサイズ
- read_file {"path": "index.html"}
- write_file {"path": "css/style.css", "content": "ファイル全体の新しい内容"}  … 新規作成または上書き（必ず全文）
- delete_file {"path": "old.js"}
- run_preview {"entry": "index.html"}  … 実行してコンソールのエラーと画面の文字を確認
- finish {"summary": "やったことの要約（Markdown、日本語）"}

ルール:
- まず list_files で状況を把握し、必要なファイルを読んでから書く。
- HTML から CSS/JS は相対パスの <link> / <script src> で読み込む。
- 書いたら run_preview で確認し、エラーがあれば直す。
- 外部 API キーや秘密情報は使わない。完了したら finish。`;

export function mount(el, app, st) {
  const { icon, toast } = app;
  let run = null, ctrl = null, pendingApproval = null;
  el.innerHTML = `${st.header('エージェント', `<span class="ag-model muted"></span>`)}
    <div class="ag">
      <aside class="ag-side"><div class="pj-side-head"><b>タスク</b><button class="icon-btn sm" data-a="new" title="新しいタスク">${icon('plus', 15)}</button></div><div class="ag-list"></div></aside>
      <div class="ag-main">
        <div class="ag-feed"></div>
        <form class="ag-compose">
          <textarea name="task" rows="3" placeholder="やってほしいことを書いてください（例: 天気カードのページを作って、ダークモードにも対応して）"></textarea>
          <div class="ag-opts">
            <label>${icon('folder', 14)}<select name="target"></select></label>
            <label>${icon('check', 14)}<select name="approve"><option value="auto">自動で実行</option><option value="ask">書き込み前に確認</option></select></label>
            <span class="grow"></span>
            <button class="btn primary ag-go" type="submit">${icon('play', 15)}<span>実行</span></button>
          </div>
        </form>
      </div>
      <div class="ag-prev"><div class="pj-prev-head">${icon('eye', 14)}<span>プレビュー</span><button class="link" data-a="openproj">プロジェクトで開く</button></div><iframe sandbox="allow-scripts allow-modals allow-forms" title="プレビュー"></iframe></div>
    </div>`;
  const $ = (s) => el.querySelector(s);
  const form = $('.ag-compose'), feed = $('.ag-feed');

  function targets(sel) {
    const opts = [['new', '新しいプロジェクト'], ...projects.list().map((p) => ['project:' + p.id, 'プロジェクト: ' + p.name]), ['pen', '開いているペン: ' + (app.pen?.title || '')]];
    form.target.innerHTML = opts.map(([v, l]) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');
  }
  function list() {
    $('.ag-list').innerHTML = runs.list().map((r) => `<div class="pj-row ${r.id === run?.id ? 'sel' : ''}" data-r="${r.id}"><span class="ag-dot ${r.status}"></span><span>${esc(r.task.slice(0, 40))}</span><small>${fmtDate(r.updated)}</small></div>`).join('') || '<p class="muted pad">まだタスクはありません</p>';
  }

  // ---------- workspace adapter ----------
  function workspace(target) {
    if (target === 'pen') {
      const map = { 'index.html': 'html', 'style.css': 'css', 'script.js': 'js' };
      return {
        name: app.pen?.title || 'ペン',
        files() { const c = app.currentCode(); return { 'index.html': c.html, 'style.css': c.css, 'script.js': c.js }; },
        write(p, content) { if (!map[p]) throw new Error('ペンでは index.html / style.css / script.js だけ使えます'); app.editors[map[p]].setDoc(content, 'ai'); app.persist(true); },
        remove(p) { if (map[p]) app.editors[map[p]].setDoc('', 'ai'); app.persist(true); },
        doc() { const c = app.currentCode(); return bundle({ 'index.html': `<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body>${c.html}<script src="script.js"></script></body></html>`, 'style.css': c.css, 'script.js': c.js }, 'index.html', HOOK + TEXT_HOOK); },
      };
    }
    const id = target.slice(8);
    return {
      get name() { return projects.get(id)?.name; },
      files: () => ({ ...projects.get(id).files }),
      write(p, content) { const pr = projects.get(id); pr.files[p] = content; if (!pr.open.includes(p)) pr.open.push(p); projects.put(pr); },
      remove(p) { const pr = projects.get(id); delete pr.files[p]; projects.put(pr); },
      doc: (entry) => bundle(projects.get(id).files, entry || 'index.html', HOOK + TEXT_HOOK),
    };
  }
  const TEXT_HOOK = `<script>addEventListener('load',function(){setTimeout(function(){try{parent.postMessage({__cs:1,text:(document.body&&document.body.innerText||'').slice(0,1500)},'*')}catch(e){}},400)})<\/script>`;

  function preview(ws, entry) {
    return new Promise((resolve) => {
      const frame = $('.ag-prev iframe'); const logs = []; let text = '';
      const on = (e) => { if (e.source !== frame.contentWindow) return; if (e.data?.__fude && !['loaded', 'clear'].includes(e.data.type)) logs.push(`[${e.data.type}] ${e.data.args.join(' ')}`); if (e.data?.__cs) text = e.data.text; };
      addEventListener('message', on);
      frame.srcdoc = ws.doc(entry);
      setTimeout(() => { removeEventListener('message', on); resolve({ logs, text }); }, 2200);
    });
  }

  // ---------- feed ----------
  function draw() {
    if (!run) {
      feed.innerHTML = `<div class="ag-empty">${icon('spark', 34)}<h2>エージェントに任せる</h2><p>タスクを書くと、AI が計画 → ファイル作成 → 実行 → エラー修正 を自動で繰り返します。</p>
        <div class="ag-sugs">${['ポモドーロタイマーを作って', 'Markdown メモ帳アプリを作って', 'このページをレスポンシブにして', 'コンソールのエラーを全部直して'].map((s) => `<button data-sug="${s}">${s}</button>`).join('')}</div></div>`;
      return;
    }
    feed.innerHTML = `<div class="ag-task"><b>${esc(run.task)}</b><span>${esc(run.targetName || '')} ・ ${prettyName(run.model || '')}</span></div>` + run.steps.map(stepHtml).join('')
      + (run.status === 'running' ? `<div class="ag-step working"><span class="spinner"></span><span>${pendingApproval ? '承認を待っています' : '考えています…'}</span><button class="btn sm" data-a="stop">${icon('stop', 13)}停止</button></div>` : '')
      + (run.status !== 'running' ? `<div class="ag-end ${run.status}">${run.status === 'done' ? icon('check', 15) + ' 完了' : run.status === 'stopped' ? '停止しました' : 'エラーで止まりました'}<button class="link" data-a="again">続きを頼む</button></div>` : '');
    feed.querySelectorAll('.ag-sum').forEach(async (n) => { n.innerHTML = await md(n.dataset.md); });
    feed.scrollTop = feed.scrollHeight;
  }
  function stepHtml(s, i) {
    const ic = { list_files: 'folder', read_file: 'eye', write_file: 'edit', delete_file: 'trash', run_preview: 'play', finish: 'check', error: 'bug' }[s.action] || 'spark';
    const label = { list_files: 'ファイル一覧', read_file: '読み込み', write_file: '書き込み', delete_file: '削除', run_preview: '実行して確認', finish: '完了', error: 'エラー' }[s.action] || s.action;
    let body = '';
    if (s.action === 'write_file' && s.diff) body = `<details ${s.pending ? 'open' : ''}><summary>${esc(s.args.path)} <span class="add">+${s.diff.add}</span> <span class="del">−${s.diff.del}</span></summary><pre class="ag-diff">${s.diff.html}</pre></details>`;
    if (s.action === 'run_preview' && s.result) body = `<pre class="ag-out">${esc(s.result)}</pre>`;
    if (s.action === 'finish') body = `<div class="ag-sum md-doc" data-md="${esc(s.args.summary || '')}"></div>`;
    if (s.action === 'error') body = `<pre class="ag-out err">${esc(s.result)}</pre>`;
    const appr = s.pending ? `<div class="ag-appr"><button class="btn sm primary" data-ok="${i}">${icon('check', 13)}適用</button><button class="btn sm" data-ng="${i}">スキップ</button></div>` : '';
    return `<div class="ag-step"><div class="ag-ic">${icon(ic, 14)}</div><div class="ag-b"><div class="ag-h"><b>${label}</b>${s.args?.path ? `<code>${esc(s.args.path)}</code>` : ''}${s.skipped ? '<em>スキップ</em>' : ''}</div>${s.thought ? `<p>${esc(s.thought)}</p>` : ''}${body}${appr}</div></div>`;
  }
  function diffOf(a, b) {
    let add = 0, del = 0; const html = diffLines(a || '', b || '').map((p) => { const n = p.count || 0; if (p.added) add += n; if (p.removed) del += n; const lines = p.value.replace(/\n$/, '').split('\n'); if (!p.added && !p.removed) return lines.length > 6 ? `<span class="ctx">${esc(lines.slice(0, 2).join('\n'))}\n…\n${esc(lines.slice(-2).join('\n'))}</span>\n` : `<span class="ctx">${esc(p.value)}</span>`; return `<span class="${p.added ? 'add' : 'del'}">${esc(lines.map((l) => (p.added ? '+ ' : '- ') + l).join('\n'))}</span>\n`; }).join('');
    return { add, del, html };
  }
  function parse(text) {
    const s = text.replace(/^```(?:json)?/m, '').replace(/```\s*$/m, '');
    const start = s.indexOf('{'); if (start < 0) throw new Error('JSON がありません');
    let depth = 0, inStr = false, escp = false;
    for (let i = start; i < s.length; i++) {
      const c = s[i];
      if (inStr) { if (escp) escp = false; else if (c === '\\') escp = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) return JSON.parse(s.slice(start, i + 1));
    }
    throw new Error('JSON が途中で終わっています');
  }

  // ---------- loop ----------
  async function start(task, target, approve, cont) {
    if (ctrl) return;
    if (target === 'new' && !cont) { const p = newProject(task.slice(0, 24) || 'エージェントのプロジェクト', {}); target = 'project:' + p.id; }
    const ws = workspace(target);
    if (!cont) run = runs.put({ id: uid(), task, target, targetName: ws.name, approve, model: app.settings.get('model'), steps: [], history: [], status: 'running', created: Date.now() });
    else { run.status = 'running'; run.history.push({ role: 'user', content: '追加の指示: ' + task }); run.steps.push({ action: 'note', thought: '追加の指示: ' + task }); }
    ctrl = new AbortController(); list(); draw();
    const msgs = () => [{ role: 'system', content: SYSTEM }, { role: 'user', content: `タスク: ${run.task}\n対象: ${ws.name}${target === 'pen' ? '（ペン: index.html / style.css / script.js の 3 ファイル固定）' : ''}` }, ...run.history.slice(-24)];
    try {
      for (let n = 0; n < MAX_STEPS && !ctrl.signal.aborted; n++) {
        const out = await ask(app, msgs(), { signal: ctrl.signal, json: true, temperature: 0.2 });
        let step;
        try { step = parse(out); } catch (e) { run.history.push({ role: 'assistant', content: out.slice(0, 2000) }, { role: 'user', content: `エラー: ${e.message}。JSON オブジェクト 1 つだけで返してください。` }); continue; }
        const { action, args = {}, thought = '' } = step;
        const s = { action, args, thought };
        run.history.push({ role: 'assistant', content: JSON.stringify({ thought, action, args: action === 'write_file' ? { path: args.path, content: `(${(args.content || '').length} 文字)` } : args }) });
        let obs = '';
        const files = ws.files();
        if (action === 'list_files') obs = Object.entries(files).filter(([f]) => !f.endsWith('.keep')).map(([f, c]) => `${f} (${c.length} 文字)`).join('\n') || '(空のプロジェクト)';
        else if (action === 'read_file') obs = files[args.path] != null ? files[args.path].slice(0, 20000) : `見つかりません: ${args.path}`;
        else if (action === 'write_file') {
          if (!args.path || typeof args.content !== 'string') obs = 'path と content が必要です';
          else {
            s.diff = diffOf(files[args.path], args.content);
            if (run.approve === 'ask') { s.pending = true; run.steps.push(s); draw(); const ok = await new Promise((r) => (pendingApproval = r)); pendingApproval = null; s.pending = false; if (!ok) { s.skipped = true; obs = 'ユーザーがこの変更をスキップしました'; } }
            if (!s.skipped) { ws.write(args.path, args.content); obs = `書き込みました: ${args.path} (+${s.diff.add} −${s.diff.del} 行)`; }
            if (run.steps.includes(s)) { run.history.push({ role: 'user', content: '結果: ' + obs }); runs.put(run); draw(); continue; }
          }
        } else if (action === 'delete_file') { ws.remove(args.path); obs = `削除しました: ${args.path}`; }
        else if (action === 'run_preview') { const r = await preview(ws, args.entry); obs = (r.logs.length ? 'コンソール:\n' + r.logs.slice(-20).join('\n') : 'コンソール: エラーなし') + '\n画面の文字:\n' + (r.text || '(なし)'); s.result = obs; }
        else if (action === 'finish') { run.steps.push(s); run.status = 'done'; break; }
        else obs = `不明なツール: ${action}`;
        run.steps.push(s); run.history.push({ role: 'user', content: '結果: ' + obs }); runs.put(run); draw();
      }
      if (run.status === 'running') { run.status = ctrl.signal.aborted ? 'stopped' : 'done'; if (!ctrl.signal.aborted) run.steps.push({ action: 'finish', args: { summary: `最大 ${MAX_STEPS} ステップに達したので止めました。「続きを頼む」で再開できます。` } }); }
      await preview(ws, 'index.html');
    } catch (e) {
      if (e.name === 'AbortError' || ctrl.signal.aborted) run.status = 'stopped';
      else { run.status = 'error'; if (e.message !== 'no-key') run.steps.push({ action: 'error', result: e.message }); }
    }
    ctrl = null; runs.put(run); list(); draw();
    if (run.status === 'done') toast('エージェントのタスクが完了しました');
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault(); const task = form.task.value.trim(); if (!task) return;
    form.task.value = '';
    if (run && run.status !== 'running' && form.dataset.cont === run.id) { delete form.dataset.cont; start(task, run.target, run.approve, true); }
    else start(task, form.target.value, form.approve.value);
  });
  form.task.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) form.requestSubmit(); });
  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'new') { run = null; delete form.dataset.cont; targets('new'); list(); draw(); form.task.focus(); }
    if (a === 'stop') { ctrl?.abort(); pendingApproval?.(false); }
    if (a === 'again') { form.dataset.cont = run.id; form.task.placeholder = '追加でやってほしいこと'; form.task.focus(); }
    if (a === 'openproj' && run?.target?.startsWith('project:')) st.show('project', { id: run.target.slice(8) });
    if (a === 'openproj' && run?.target === 'pen') st.show('code');
    const ok = e.target.closest('[data-ok]'); if (ok) pendingApproval?.(true);
    const ng = e.target.closest('[data-ng]'); if (ng) pendingApproval?.(false);
    const sug = e.target.closest('[data-sug]'); if (sug) { form.task.value = sug.dataset.sug; form.task.focus(); }
    const r = e.target.closest('[data-r]'); if (r && !ctrl) { run = runs.get(r.dataset.r); list(); draw(); if (run.target) { try { preview(workspace(run.target)); } catch {} } }
  });

  return {
    refresh(arg) {
      $('.ag-model').innerHTML = `${icon('model', 13)} ${esc(prettyName(app.settings.get('model')))}`;
      if (!ctrl) { targets(arg?.target || run?.target || 'new'); if (arg?.id) run = runs.get(arg.id); }
      list(); draw();
      if (arg?.task && !ctrl) { form.task.value = arg.task; form.requestSubmit(); }
    },
  };
}
