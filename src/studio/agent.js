// Agent mode: Codex-style autonomous workflow. The AI plans, reads and writes files, runs the preview,
// reads console errors and iterates until done. Every step is shown; writes can require approval.
import { diffLines } from 'diff';
import { HOOK } from '../preview.js';
import { prettyName } from '../ai.js';
import { projects, docs, notes, runs, newProject, uid, esc, fmtDate, bundle } from './store.js';
import { deepResearch, webSearch, fetchPage } from './research.js';
import { android, androidAvailable } from './android.js';
import { phone } from './phone-link.js';
import { saveRunAsNote } from './phone.js';
import { ask, md } from './ai-util.js';

const MAX_STEPS = 30;
const SYSTEM = (hasAndroid, hasPhone) => `あなたは Code Studio の統合エージェント（エージェント 2.0）です。ユーザーの指示を、下のツール群を自律的に選んで連続実行し、最後までやり遂げます。

毎回、次の形の JSON オブジェクトを 1 つだけ返してください（前後に文章を書かない）:
{"thought": "今の状況と次にやることを日本語で 1〜2 文", "action": "<ツール名>", "args": { ... }}

## 1. ワークスペース（ドキュメント・ノート・プロジェクト）
- list_projects {} / create_project {"name": "..."}  … 作るとそれが作業対象のプロジェクトになる
- list_files {} / read_file {"path"} / write_file {"path", "content": "全文"} / delete_file {"path"}  … 作業対象のプロジェクト内
- run_preview {"entry": "index.html"}  … 実行してコンソールのエラーと画面の文字を確認
- list_docs {} / read_doc {"id"} / create_doc {"title", "body": "Markdown", "project_id"?} / update_doc {"id", "body"}
- list_notes {} / read_note {"id"} / create_note {"body", "project_id"?} / append_note {"id", "text"}
- link_project {"project_id", "doc_id"?, "note_id"?}  … ドキュメント・ノートをプロジェクトに紐づける

## 2. ディープリサーチ
- deep_research {"question", "depth": "quick|standard|deep", "save": "doc|note", "project_id"?}  … 複数クエリで検索・ページを読み、出典 URL 付きレポートを作って自動保存（結果に要約と保存先 id が返る）
- web_search {"query"}  … 単発の検索（タイトル・URL・抜粋）
- fetch_page {"url"}  … ページ本文を読む
${hasAndroid ? `
## 3. Android 画面操作（ユーザー補助）
- android_screen {}  … 今の画面の UI 要素一覧（[番号] 種類 "文字" 座標 操作可否）
- android_tap {"node": 番号} または {"x", "y"}
- android_type {"text", "node"?: 番号（省略時はフォーカス中の入力欄）, "enter"?: true}
- android_scroll {"direction": "down|up|left|right", "node"?: 番号}
- android_back {} / android_home {}
- android_launch {"app": "Chrome などのアプリ名かパッケージ名"} / android_open_url {"url"}
- android_return {}  … Code Studio に戻る
操作のたびに android_screen で結果を確かめてから次へ進む。パスワード入力・購入・送信・削除などの取り返しのつかない操作は、必ず finish でユーザーに確認を求めて止まる。` : `
## 3. Android 画面操作
この端末では使えません（Code Studio の Android アプリでユーザー補助を有効にすると使えます）。`}
${hasPhone ? `
## 4. スマホ（Code Studio for Android をリモート操作）
- phone_task {"task": "スマホでやってほしいことを具体的に"}  … ペアリング済みの Android で、スマホ側のエージェントが画面を読み取りながらタップ・キーボード入力・スクロール・アプリ起動を自律実行し、結果の要約と操作ログを返す（ユーザーの許可ポップアップが出る。結果はノートに自動保存）` : ''}

## 終了
- finish {"summary": "やったことの要約（Markdown、日本語）"}

ルール:
- 状況が分からないときはまず一覧系ツールで確認する。プロジェクトのファイルは読んでから書く。
- HTML から CSS/JS は相対パスで読み込む。書いたら run_preview で確認し、エラーを直す。
- 調べものは deep_research を使い、結果を関連プロジェクトに紐づける。
- 秘密情報は使わない。完了したら finish。`;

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
            <label class="ag-lognote" title="Android 画面操作の読み取り結果と操作ログをリアルタイムでノートに書き出す"><input type="checkbox" name="lognote" checked>操作ログをノートへ</label>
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
    const opts = [['new', 'おまかせ（必要ならプロジェクトを作成）'], ...projects.list().map((p) => ['project:' + p.id, 'プロジェクト: ' + p.name]), ['pen', '開いているペン: ' + (app.pen?.title || '')]];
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
      feed.innerHTML = `<div class="ag-empty">${icon('spark', 34)}<h2>エージェントに任せる</h2><p>ドキュメント・ノート・プロジェクトの編集、出典付きディープリサーチ、Android の画面操作を、AI が自分で選んで連続実行します。</p>
        <div class="ag-sugs">${['ポモドーロタイマーを作って', '最新の Web フレームワークを比較調査してドキュメントにまとめて', 'Chrome で今日の天気を調べてノートに書いて', '調べた内容をもとにランディングページを作って'].map((s) => `<button data-sug="${s}">${s}</button>`).join('')}</div></div>`;
      return;
    }
    feed.innerHTML = `<div class="ag-task"><b>${esc(run.task)}</b><span>${esc(run.targetName || '')} ・ ${prettyName(run.model || '')}</span></div>` + run.steps.map(stepHtml).join('')
      + (run.status === 'running' ? `<div class="ag-step working"><span class="spinner"></span><span>${pendingApproval ? '承認を待っています' : '考えています…'}</span><button class="btn sm" data-a="stop">${icon('stop', 13)}停止</button></div>` : '')
      + (run.status !== 'running' ? `<div class="ag-end ${run.status}">${run.status === 'done' ? icon('check', 15) + ' 完了' : run.status === 'stopped' ? '停止しました' : 'エラーで止まりました'}<button class="link" data-a="again">続きを頼む</button></div>` : '');
    feed.querySelectorAll('.ag-sum').forEach(async (n) => { n.innerHTML = await md(n.dataset.md); });
    feed.scrollTop = feed.scrollHeight;
  }
  function stepHtml(s, i) {
    const ic = { list_files: 'folder', read_file: 'eye', write_file: 'edit', delete_file: 'trash', run_preview: 'play', finish: 'check', error: 'bug', phone_task: 'mobile', deep_research: 'search', web_search: 'search', fetch_page: 'external', create_doc: 'edit', update_doc: 'edit', create_note: 'bookmark', append_note: 'bookmark', list_projects: 'grid', create_project: 'folder' }[s.action] || (s.action.startsWith('android_') ? 'mobile' : 'spark');
    const label = { list_files: 'ファイル一覧', read_file: '読み込み', write_file: '書き込み', delete_file: '削除', run_preview: '実行して確認', finish: '完了', error: 'エラー', note: '追加の指示', list_projects: 'プロジェクト一覧', create_project: 'プロジェクト作成', list_docs: 'ドキュメント一覧', read_doc: 'ドキュメントを読む', create_doc: 'ドキュメント作成', update_doc: 'ドキュメント更新', list_notes: 'ノート一覧', read_note: 'ノートを読む', create_note: 'ノート作成', append_note: 'ノートに追記', link_project: 'プロジェクトに紐づけ', deep_research: 'ディープリサーチ', web_search: 'Web 検索', fetch_page: 'ページを読む', android_screen: '画面を読み取り', android_tap: 'タップ', android_type: '文字入力', android_scroll: 'スクロール', android_back: '戻る', android_home: 'ホーム', android_launch: 'アプリを起動', android_open_url: 'URL を開く', android_return: 'Code Studio に戻る', phone_task: 'スマホで実行' }[s.action] || s.action;
    let body = '';
    if (s.action === 'write_file' && s.diff) body = `<details ${s.pending ? 'open' : ''}><summary>${esc(s.args.path)} <span class="add">+${s.diff.add}</span> <span class="del">−${s.diff.del}</span></summary><pre class="ag-diff">${s.diff.html}</pre></details>`;
    if ((s.action === 'run_preview' || s.action.startsWith('android_screen')) && s.result) body = `<pre class="ag-out">${esc(s.result)}</pre>`;
    if (s.action.startsWith('android_') && s.action !== 'android_screen') body = `<code class="ag-args">${esc(JSON.stringify(s.args))}</code>`;
    if (s.action === 'web_search' || s.action === 'deep_research' || s.action === 'fetch_page') body = (s.args.question || s.args.query || s.args.url ? `<p class="ag-q">${esc(s.args.question || s.args.query || s.args.url)}</p>` : '');
    if (s.progress) body += `<p class="ag-prog"><span class="spinner"></span>${esc(s.progress)}</p>`;
    if (s.sources?.length) body += `<div class="ag-srcs">${s.sources.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">[${x.n}] ${esc(x.title.slice(0, 60))}</a>`).join('')}</div>`;
    if (s.link) body += `<button class="link ag-open" data-go="${s.link.kind}" data-oid="${s.link.id}">${s.link.kind === 'docs' ? 'ドキュメントを開く' : 'ノートを開く'} →</button>`;
    if (s.result && s.action !== 'run_preview' && s.action !== 'android_screen' && s.action !== 'error' && /^ツールのエラー/.test(s.result)) body += `<pre class="ag-out err">${esc(s.result)}</pre>`;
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
  const clip = (t, n = 6000) => (t.length > n ? t.slice(0, n) + `\n…（${t.length - n} 文字省略）` : t);
  async function start(task, target, approve, cont) {
    if (ctrl) return;
    const hasAndroid = androidAvailable();
    let ws = target === 'new' ? null : workspace(target);
    const ensureWs = () => { if (!ws) { const p = newProject(run.task.slice(0, 24) || 'エージェントのプロジェクト', {}); run.target = target = 'project:' + p.id; run.targetName = p.name; ws = workspace(target); } return ws; };
    if (!cont) run = runs.put({ id: uid(), task, target, targetName: ws?.name || '（必要なら自動作成）', approve, logNote: form.lognote?.checked, model: app.settings.get('model'), steps: [], history: [], status: 'running', created: Date.now() });
    else { run.status = 'running'; run.history.push({ role: 'user', content: '追加の指示: ' + task }); run.steps.push({ action: 'note', thought: '追加の指示: ' + task }); }
    ctrl = new AbortController(); list(); draw();
    if (hasAndroid) android.keepAlive(true);
    // live Android operation log → a note
    let logNoteId = run.logNoteId;
    const logToNote = (line) => {
      if (!run.logNote) return;
      let n = logNoteId && notes.get(logNoteId);
      if (!n) { n = notes.put({ id: uid(), body: `# 画面操作ログ\n\nタスク: ${run.task}\n\n#エージェント #android\n\n`, created: Date.now(), projectId: run.target?.startsWith('project:') ? run.target.slice(8) : undefined }); logNoteId = run.logNoteId = n.id; }
      n.body += `- ${new Date().toLocaleTimeString('ja-JP')} ${line}\n`; notes.put(n);
    };
    const projId = (args) => args.project_id || (run.target?.startsWith('project:') ? run.target.slice(8) : undefined);
    const linkTo = (pid, kind, id) => { const p = pid && projects.get(pid); if (!p) return; p.links = p.links || []; if (!p.links.some((l) => l.kind === kind && l.id === id)) p.links.push({ kind, id }); projects.put(p); };
    const msgs = () => [{ role: 'system', content: SYSTEM(hasAndroid, phone.paired) }, { role: 'user', content: `タスク: ${run.task}\n作業対象のプロジェクト: ${ws ? ws.name + (target === 'pen' ? '（ペン: index.html / style.css / script.js の 3 ファイル固定）' : ` (id: ${target.slice(8)})`) : 'まだなし（ファイルを書くと自動で作られます）'}` }, ...run.history.slice(-28)];

    async function tool(action, args, s) {
      const A = android;
      switch (action) {
        case 'list_projects': return projects.list().map((p) => `${p.id}  ${p.name}  (${Object.keys(p.files).length} ファイル)`).join('\n') || '(なし)';
        case 'create_project': { const p = newProject(args.name || '新しいプロジェクト'); target = run.target = 'project:' + p.id; run.targetName = p.name; ws = workspace(target); return `作成して作業対象にしました: ${p.id} ${p.name}（index.html, css/style.css, js/main.js, README.md）`; }
        case 'list_files': { if (!ws) return '(作業対象のプロジェクトがまだありません)'; return Object.entries(ws.files()).filter(([f]) => !f.endsWith('.keep')).map(([f, c]) => `${f} (${c.length} 文字)`).join('\n') || '(空のプロジェクト)'; }
        case 'read_file': { const f = ws?.files() || {}; return f[args.path] != null ? clip(f[args.path], 20000) : `見つかりません: ${args.path}`; }
        case 'write_file': {
          if (!args.path || typeof args.content !== 'string') return 'path と content が必要です';
          const w = ensureWs(); s.diff = diffOf(w.files()[args.path], args.content);
          if (run.approve === 'ask') { s.pending = true; run.steps.push(s); draw(); const ok = await new Promise((r) => (pendingApproval = r)); pendingApproval = null; s.pending = false; if (!ok) { s.skipped = true; return 'ユーザーがこの変更をスキップしました'; } }
          w.write(args.path, args.content); return `書き込みました: ${args.path} (+${s.diff.add} −${s.diff.del} 行)`;
        }
        case 'delete_file': if (!ws) return '対象がありません'; ws.remove(args.path); return `削除しました: ${args.path}`;
        case 'run_preview': { if (!ws) return '対象がありません'; const r = await preview(ws, args.entry); return s.result = (r.logs.length ? 'コンソール:\n' + r.logs.slice(-20).join('\n') : 'コンソール: エラーなし') + '\n画面の文字:\n' + (r.text || '(なし)'); }
        case 'list_docs': return docs.list().map((d) => `${d.id}  ${d.title}${d.projectId ? '  [project ' + d.projectId + ']' : ''}`).join('\n') || '(なし)';
        case 'read_doc': { const d = docs.get(args.id); return d ? `# ${d.title}\n${clip(d.body, 16000)}` : '見つかりません'; }
        case 'create_doc': { const d = docs.put({ id: uid(), title: args.title || '無題', body: args.body || '', projectId: projId(args), created: Date.now() }); linkTo(d.projectId, 'doc', d.id); s.link = { kind: 'docs', id: d.id }; return `作成しました: ${d.id}`; }
        case 'update_doc': { const d = docs.get(args.id); if (!d) return '見つかりません'; d.body = args.body ?? d.body; if (args.title) d.title = args.title; docs.put(d); s.link = { kind: 'docs', id: d.id }; return '更新しました'; }
        case 'list_notes': return notes.list().map((n) => `${n.id}  ${(n.body || '').split('\n')[0].slice(0, 50)}`).join('\n') || '(なし)';
        case 'read_note': { const n = notes.get(args.id); return n ? clip(n.body, 12000) : '見つかりません'; }
        case 'create_note': { const n = notes.put({ id: uid(), body: args.body || '', projectId: projId(args), created: Date.now() }); linkTo(n.projectId, 'note', n.id); s.link = { kind: 'notes', id: n.id }; return `作成しました: ${n.id}`; }
        case 'append_note': { const n = notes.get(args.id); if (!n) return '見つかりません'; n.body += (n.body.endsWith('\n') ? '' : '\n') + (args.text || '') + '\n'; notes.put(n); s.link = { kind: 'notes', id: n.id }; return '追記しました'; }
        case 'link_project': { if (!projects.get(args.project_id)) return 'プロジェクトが見つかりません'; if (args.doc_id) { const d = docs.get(args.doc_id); if (d) { d.projectId = args.project_id; docs.put(d); linkTo(args.project_id, 'doc', d.id); } } if (args.note_id) { const n = notes.get(args.note_id); if (n) { n.projectId = args.project_id; notes.put(n); linkTo(args.project_id, 'note', n.id); } } return '紐づけました'; }
        case 'deep_research': {
          const q = args.question || run.task;
          s.progress = '調査を計画しています…'; draw();
          const r = await deepResearch(app, q, { depth: args.depth || 'standard', signal: ctrl.signal, onProgress: (p) => { s.progress = p.stage === 'plan' ? '調査を計画しています…' : p.stage === 'search' ? '検索中: ' + p.queries.join(' / ') : p.stage === 'read' ? `${p.urls.length} 件のページを読んでいます…` : `${p.count} 件の資料からレポートを書いています…`; draw(); } });
          delete s.progress;
          const pid = projId(args);
          let saved;
          if (args.save === 'note') { const n = notes.put({ id: uid(), body: r.report + '\n#リサーチ\n', projectId: pid, created: Date.now() }); linkTo(pid, 'note', n.id); saved = `ノート ${n.id}`; s.link = { kind: 'notes', id: n.id }; }
          else { const d = docs.put({ id: uid(), title: r.title, body: r.report, projectId: pid, created: Date.now() }); linkTo(pid, 'doc', d.id); saved = `ドキュメント ${d.id}`; s.link = { kind: 'docs', id: d.id }; }
          s.sources = r.sources;
          return `レポートを${saved}に保存しました${pid ? `（プロジェクト ${pid} に紐づけ）` : ''}。出典 ${r.sources.length} 件。\n要約:\n${clip(r.report, 2500)}`;
        }
        case 'phone_task': {
          if (!phone.paired) return 'スマホとペアリングされていません（ホーム → スマホ でペアリング）';
          s.progress = 'スマホの使用を確認しています…'; draw();
          const r = await phone.run(app, args.task || run.task, { onUpdate: (x) => { s.progress = `スマホ: ${x.status === 'waiting_unlock' ? 'ロック解除待ち' : `${x.steps.length} ステップ実行`}${x.steps.at(-1)?.thought ? ' — ' + x.steps.at(-1).thought : ''}`; draw(); } });
          delete s.progress;
          if (r.status === 'denied') return 'ユーザーがスマホの使用を拒否しました。スマホを使わない方法を考えるか finish してください。';
          if (r.steps?.length || r.status === 'done') { const n = saveRunAsNote(r, projId(args)); s.link = { kind: 'notes', id: n.id }; }
          return `スマホでの結果（${r.status}）:\n${clip(r.summary || '', 3000)}\n操作 ${r.steps?.length || 0} ステップ`;
        }
        case 'web_search': { const rs = await webSearch(args.query || '', ctrl.signal); return rs.map((h, i) => `[${i + 1}] ${h.title}\n${h.url}\n${h.snippet}`).join('\n\n') || '(結果なし)'; }
        case 'fetch_page': { const pg = await fetchPage(args.url, ctrl.signal); return pg.error ? 'エラー: ' + pg.error : `${pg.title}\n${pg.url}\n\n${clip(pg.text || '', 8000)}`; }
      }
      if (action.startsWith('android_')) {
        if (!hasAndroid) return 'この端末では Android 操作は使えません';
        if (!A.enabled()) { A.openSettings(); return 'ユーザー補助が無効です。設定画面を開いたので、ユーザーに「Code Studio」を有効にしてもらう必要があります。finish で依頼してください。'; }
        let r;
        if (action === 'android_screen') { r = A.screen(); logToNote(`画面を読み取り: ${r.package || ''}（${r.count ?? 0} 要素）`); s.result = clip(r.text || r.error || '', 1500); return clip(r.text || r.error || '', 9000); }
        if (action === 'android_tap') r = args.node != null ? A.tapNode(+args.node) : A.tap(+args.x, +args.y);
        else if (action === 'android_type') r = A.type(args.node ?? -1, String(args.text ?? ''), !!args.enter);
        else if (action === 'android_scroll') r = A.scroll(args.direction || 'down', args.node ?? -1);
        else if (action === 'android_back') r = A.back();
        else if (action === 'android_home') r = A.home();
        else if (action === 'android_launch') r = A.launch(String(args.app || ''));
        else if (action === 'android_open_url') r = A.openUrl(String(args.url || ''));
        else if (action === 'android_return') r = A.returnToApp();
        else return `不明なツール: ${action}`;
        await new Promise((res) => setTimeout(res, args.wait ? Math.min(8000, +args.wait) : 900));
        const line = `${action.replace('android_', '')} ${JSON.stringify(args)} → ${r?.ok ? 'OK' : 'NG'} ${r?.message || ''}`;
        logToNote(line);
        return line + '\n（次は android_screen で画面を確認）';
      }
      return `不明なツール: ${action}`;
    }

    try {
      for (let n = 0; n < MAX_STEPS && !ctrl.signal.aborted; n++) {
        const out = await ask(app, msgs(), { signal: ctrl.signal, json: true, temperature: 0.2 });
        let step;
        try { step = parse(out); } catch (e) { run.history.push({ role: 'assistant', content: out.slice(0, 2000) }, { role: 'user', content: `エラー: ${e.message}。JSON オブジェクト 1 つだけで返してください。` }); continue; }
        const { action = '', args = {}, thought = '' } = step;
        const s = { action, args, thought };
        run.history.push({ role: 'assistant', content: JSON.stringify({ thought, action, args: action === 'write_file' ? { path: args.path, content: `(${(args.content || '').length} 文字)` } : ['create_doc', 'update_doc'].includes(action) ? { ...args, body: `(${(args.body || '').length} 文字)` } : args }) });
        if (action === 'finish') { run.steps.push(s); run.status = 'done'; logToNote('完了: ' + (args.summary || '').split('\n')[0]); break; }
        run.steps.push(s); draw();
        let obs;
        try { obs = await tool(action, args, s); } catch (e) { if (ctrl.signal.aborted) throw e; obs = 'ツールのエラー: ' + e.message; s.result = obs; }
        run.history.push({ role: 'user', content: '結果: ' + obs }); runs.put(run); draw();
      }
      if (run.status === 'running') { run.status = ctrl.signal.aborted ? 'stopped' : 'done'; if (!ctrl.signal.aborted) run.steps.push({ action: 'finish', args: { summary: `最大 ${MAX_STEPS} ステップに達したので止めました。「続きを頼む」で再開できます。` } }); }
      if (ws && target !== 'pen') await preview(ws, 'index.html');
    } catch (e) {
      if (e.name === 'AbortError' || ctrl.signal.aborted) run.status = 'stopped';
      else { run.status = 'error'; if (e.message !== 'no-key') run.steps.push({ action: 'error', result: e.message }); }
    }
    ctrl = null; runs.put(run); list(); draw();
    if (hasAndroid) android.keepAlive(false);
    if (run.status === 'done') { toast('エージェントのタスクが完了しました'); android.notify?.('Code Studio', 'エージェントのタスクが完了しました'); }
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
