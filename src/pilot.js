import { streamChat, parseBlocks, normLang, prettyName, langRule, hasKey, missingKeyMessage, providerOf, modelList, PROVIDERS, localReady } from './ai.js';
import { brandIcon } from './icons.js';
import { renderMarkdown } from './md.js';
import { escapeHtml } from './preview.js';
import { openSettings } from './settings-ui.js';
import { diffLines } from 'diff';

const LABEL = { html: 'HTML', css: 'CSS', js: 'JS' };

export function initPilot(app, el) {
  const { icon, settings } = app;
  const shell = document.querySelector('.shell');
  const resizer = document.querySelector('.pilot-resizer');
  const state = { mode: 'ask', ctx: [], history: [], busy: null, chat: null };
  const CHATS = 'cp.chats';
  const loadChats = () => { try { return JSON.parse(localStorage.getItem(CHATS)) || []; } catch { return []; } };
  const saveChats = (c) => { try { localStorage.setItem(CHATS, JSON.stringify(c.slice(0, 100))); } catch { localStorage.setItem(CHATS, JSON.stringify(c.slice(0, 20))); } };
  const newChat = () => ({ id: Math.random().toString(36).slice(2, 10), title: '', created: Date.now(), updated: Date.now(), log: [] });
  state.chat = newChat();
  function logMsg(entry) {
    const c = state.chat;
    c.log.push(entry);
    if (!c.title && entry.role === 'user') c.title = entry.text.replace(/\s+/g, ' ').slice(0, 40);
    c.updated = Date.now();
    const all = loadChats().filter((x) => x.id !== c.id);
    all.unshift(c);
    saveChats(all);
  }

  el.innerHTML = `
    <div class="pl-head">
      <div class="pl-title">${icon('pilot')}<b>Codepilot</b></div>
      <button class="model-chip" title="モデルを変更" aria-haspopup="menu" aria-expanded="false"></button>
      <button class="icon-btn sm" data-pl="history" title="チャット履歴">${icon('history', 16)}</button>
      <button class="icon-btn sm" data-pl="new" title="新しい会話">${icon('plus', 16)}</button>
      <button class="icon-btn sm" data-pl="close" title="閉じる">${icon('close', 16)}</button>
    </div>
    <div class="pl-msgs"></div>
    <div class="pl-history" hidden></div>
    <div class="pl-compose">
      <div class="seg pl-mode"><button data-mode="ask" class="on">${icon('chat', 14)}質問</button><button data-mode="edit">${icon('wand', 14)}編集</button></div>
      <div class="pl-ctx"></div>
      <form class="pl-form">
        <textarea rows="3" placeholder="コードについて質問…（Enterで送信 / Shift+Enterで改行）"></textarea>
        <div class="pl-form-foot">
          <div class="pl-attach">
            <button type="button" class="chip-btn" data-att="html">＋HTML</button>
            <button type="button" class="chip-btn" data-att="css">＋CSS</button>
            <button type="button" class="chip-btn" data-att="js">＋JS</button>
          </div>
          <button class="send-btn" type="submit" title="送信">${icon('send', 17)}</button>
        </div>
      </form>
    </div>`;

  const msgs = el.querySelector('.pl-msgs');
  const ta = el.querySelector('textarea');
  const sendBtn = el.querySelector('.send-btn');
  const ctxEl = el.querySelector('.pl-ctx');

  function refreshModel() { el.querySelector('.model-chip').innerHTML = `${brandIcon(providerOf(settings.get('model')), 14)}${escapeHtml(prettyName(settings.get('model')))}`; }
  refreshModel();

  function emptyState() {
    if (msgs.children.length && !(msgs.children.length === 1 && msgs.firstElementChild.classList.contains('pl-empty'))) return;
    const keyOk = hasKey();
    msgs.innerHTML = `<div class="pl-empty">
      <div class="pl-hero">${icon('pilot', 36)}</div>
      <h3>Codepilot</h3>
      <p>コードを選択して質問したり、AI にそのまま編集させたりできます。編集はエディターにリアルタイムで反映されます。</p>
      ${keyOk ? `<div class="pl-suggest">${['このコードを説明して', 'スマホでも見やすくして', 'ダークモードに対応して', 'バグがないか見て', 'アニメーションを加えて'].map((s) => `<button data-sug="${s}">${s}</button>`).join('')}</div>`
        : `<div class="pl-setup"><b>${icon('key', 16)}まずは API キーを設定</b><span>Groq（GPT OSS 120B など）・Gemini・Arena のキーを無料で発行できます。今のモデル: ${escapeHtml(prettyName(settings.get('model')))}</span><button class="btn primary sm" data-setup>キーを設定する</button></div>`}
    </div>`;
  }
  emptyState();
  settings.on((k) => { if (['groqKey', 'geminiKey', 'arenaKey', 'model', '*'].includes(k)) emptyState(); });

  // ---- open / close ----
  function open() { if (!navigator.onLine && !localReady()) { app.toast('オフラインのため AI は使えません'); return; } el.hidden = false; resizer.hidden = false; shell.classList.add('pilot-open'); emptyState(); app.applyLayout(); }
  function close() { el.hidden = true; resizer.hidden = true; shell.classList.remove('pilot-open'); app.applyLayout(); }
  function toggle() { el.hidden ? (open(), ta.focus()) : close(); }
  function setMode(m) {
    state.mode = m;
    el.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
    ta.placeholder = m === 'edit' ? 'どう変えたいか書いてください（例: ボタンを丸くして影をつけて）' : 'コードについて質問…（Enterで送信 / Shift+Enterで改行）';
    el.classList.toggle('edit-mode', m === 'edit');
  }
  function focus(m) { if (m) setMode(m); ta.focus(); }

  // ---- context ----
  function addContext(c) {
    if (c.whole) { if (state.ctx.some((x) => x.whole && x.lang === c.lang)) return; }
    else {
      const doc = app.editors[c.lang].state.doc;
      c.l1 = doc.lineAt(c.from).number; c.l2 = doc.lineAt(c.to).number;
    }
    c.id = Math.random().toString(36).slice(2);
    state.ctx.push(c);
    renderCtx();
  }
  function renderCtx() {
    ctxEl.innerHTML = state.ctx.map((c) => `<span class="ctx-chip ${c.lang}" title="${escapeHtml(c.text?.slice(0, 400) || '')}">${icon('attach', 12)}${LABEL[c.lang]} ${c.whole ? '全体' : c.l1 === c.l2 ? `${c.l1}行目` : `${c.l1}–${c.l2}行目`}<button data-rm="${c.id}">×</button></span>`).join('');
  }
  ctxEl.addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (b) { state.ctx = state.ctx.filter((c) => c.id !== b.dataset.rm); renderCtx(); } });

  // ---- quick model menu (M3 Expressive) ----
  let mm = null;
  function closeModelMenu() { if (!mm) return; const m = mm; mm = null; m.classList.add('out'); setTimeout(() => m.remove(), 180); el.querySelector('.model-chip').setAttribute('aria-expanded', 'false'); }
  function toggleModelMenu() {
    if (mm) return closeModelMenu();
    const cur = settings.get('model');
    const list = modelList().filter((m) => m.available !== false);
    const group = (prov) => list.filter((m) => (m.provider || 'groq') === prov).map((m) => {
      const keyOk = !!settings.get(PROVIDERS[prov].key);
      return `<button class="mm-item ${m.id === cur ? 'on' : ''} ${keyOk ? '' : 'nokey'}" data-mm-id="${escapeHtml(m.id)}" role="menuitemradio" aria-checked="${m.id === cur}">
        <span class="mm-name">${escapeHtml(m.name)}</span><span class="mm-note">${escapeHtml(keyOk ? (m.note || '') : 'キー未設定')}</span>${m.id === cur ? `<i>${icon('check', 14)}</i>` : ''}</button>`;
    }).join('');
    mm = document.createElement('div');
    mm.className = 'model-menu'; mm.setAttribute('role', 'menu');
    mm.innerHTML = ['local', 'groq', 'gemini', 'arena'].filter((p) => (p !== 'arena' || settings.get('arenaKey')) && (p !== 'local' || localReady()) && (p === 'local' || navigator.onLine)).map((p) => `<div class="mm-group"><div class="mm-head">${brandIcon(p, 14)}${PROVIDERS[p].label}</div>${group(p)}</div>`).join('')
      + `<button class="mm-more" data-mm="more">${icon('settings', 15)}すべてのモデルと設定</button>`;
    el.querySelector('.pl-head').appendChild(mm);
    el.querySelector('.model-chip').setAttribute('aria-expanded', 'true');
    mm.querySelector('.mm-item.on')?.scrollIntoView({ block: 'nearest' });
  }
  document.addEventListener('pointerdown', (e) => { if (mm && !e.target.closest('.model-menu, .model-chip')) closeModelMenu(); });
  document.addEventListener('keydown', (e) => { if (mm && e.key === 'Escape') closeModelMenu(); });

  // ---- events ----
  el.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('[data-pl="close"]')) close();
    if (t.closest('[data-pl="new"]')) { resetChat(); hideHistory(); }
    if (t.closest('[data-pl="history"]')) { histEl.hidden ? showHistory() : hideHistory(); }
    if (t.closest('[data-setup]') || t.closest('[data-mm="more"]')) { closeModelMenu(); openSettings(app, 'ai'); }
    const pick = t.closest('[data-mm-id]'); if (pick) { settings.set('model', pick.dataset.mmId); closeModelMenu(); app.toast?.(`モデル: ${prettyName(pick.dataset.mmId)}`); }
    else if (t.closest('.model-chip')) toggleModelMenu();
    const md = t.closest('[data-mode]'); if (md) setMode(md.dataset.mode);
    const att = t.closest('[data-att]'); if (att) addContext({ lang: att.dataset.att, whole: true });
    const sug = t.closest('[data-sug]'); if (sug) { ta.value = sug.dataset.sug; if (/して$/.test(sug.dataset.sug) && !/説明|見て/.test(sug.dataset.sug)) setMode('edit'); submit(); }
  });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } });
  el.querySelector('.pl-form').addEventListener('submit', (e) => { e.preventDefault(); submit(); });

  function submit() {
    if (state.busy) { state.busy.abort(); return; }
    const text = ta.value.trim();
    if (!text) return;
    ta.value = '';
    if (state.mode === 'edit') edit(text); else ask(text);
  }

  // ---- message rendering ----
  function addMsg(role, html) {
    msgs.querySelector('.pl-empty')?.remove();
    const m = document.createElement('div');
    m.className = 'msg ' + role;
    m.innerHTML = html;
    msgs.appendChild(m);
    msgs.scrollTop = msgs.scrollHeight;
    return m;
  }
  function userMsg(text, ctx) {
    logMsg({ role: 'user', text, ctx: ctx.map((c) => ({ lang: c.lang, whole: c.whole, l1: c.l1, l2: c.l2 })) });
    const chips = ctx.map((c) => `<span class="ctx-chip ${c.lang}">${LABEL[c.lang]} ${c.whole ? '全体' : `${c.l1}–${c.l2}行目`}</span>`).join('');
    addMsg('user', `${chips ? `<div class="msg-ctx">${chips}</div>` : ''}<div class="bubble">${escapeHtml(text).replace(/\n/g, '<br>')}</div>`);
  }
  function setBusy(ctrl) {
    state.busy = ctrl;
    sendBtn.innerHTML = ctrl ? icon('stop', 17) : icon('send', 17);
    sendBtn.classList.toggle('stop', !!ctrl);
    el.classList.toggle('busy', !!ctrl);
  }

  function filesBlock(onlyLangs) {
    const code = app.currentCode();
    return ['html', 'css', 'js'].filter((l) => !onlyLangs || onlyLangs.includes(l)).map((l) => `### ${LABEL[l]}\n\`\`\`${l}\n${code[l]}\n\`\`\``).join('\n\n');
  }
  function ctxBlock(ctx) {
    return ctx.map((c) => c.whole ? `【添付: ${LABEL[c.lang]} 全体】` : `【添付: ${LABEL[c.lang]} ${c.l1}〜${c.l2}行目の選択範囲】\n\`\`\`${c.lang}\n${c.text}\n\`\`\``).join('\n\n');
  }

  const BASE = `あなたは「Codepilot」。ブラウザで動くコードエディター Code Studio に組み込まれた、GitHub Copilot のようなコーディング相棒です。ユーザーは HTML / CSS / JavaScript の3ファイルで1つのページ（ペン）を作っています。外部ライブラリが必要なら CDN の <script>/<link> を HTML に書きます。初心者にも分かる言葉で、短く的確に答えます。`;

  // ---- ASK ----
  async function ask(text, { includeAll } = {}) {
    if (!hasKey()) { emptyState(); app.toast(missingKeyMessage(), 'error'); openSettings(app, 'ai'); return; }
    open();
    const ctx = state.ctx.splice(0); renderCtx();
    userMsg(text, ctx);
    const sys = `${BASE}\n質問に答えるモードです。コード例はフェンス付きコードブロック（\`\`\`html / \`\`\`css / \`\`\`js）で示してください。${langRule()}\n\n# 現在のファイル\n${filesBlock()}`;
    const user = (ctx.length ? ctxBlock(ctx) + '\n\n' : '') + text;
    state.history.push({ role: 'user', content: user });
    const m = addMsg('assistant', `<div class="md"><span class="thinking">${icon('pilot', 15)}考えています…</span></div>`);
    const mdEl = m.querySelector('.md');
    const ctrl = new AbortController(); setBusy(ctrl);
    let out = '';
    try {
      out = await streamChat([{ role: 'system', content: sys }, ...state.history.slice(-10)], {
        signal: ctrl.signal,
        onThinking: (on) => { if (on && !out) mdEl.innerHTML = `<span class="thinking">${icon('pilot', 15)}推論中…</span>`; },
        onDelta: (t) => { out = t; mdEl.innerHTML = renderMarkdown(t) + '<span class="caret"></span>'; stick(); },
      });
      mdEl.innerHTML = renderMarkdown(out);
      state.history.push({ role: 'assistant', content: out });
      logMsg({ role: 'assistant', text: out });
    } catch (err) {
      if (err.name === 'AbortError') mdEl.innerHTML = renderMarkdown(out) + '<p class="muted">（停止しました）</p>';
      else mdEl.innerHTML = `<div class="err">${escapeHtml(err.message)}</div>`;
    } finally { setBusy(null); }
    wireCodeActions(m, out);
  }
  function stick() { if (msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 160) msgs.scrollTop = msgs.scrollHeight; }

  function wireCodeActions(m, text) {
    const blocks = parseBlocks(text);
    m.querySelectorAll('.md-code').forEach((box) => {
      const b = blocks[Number(box.dataset.idx)]; if (!b) return;
      box.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-act]'); if (!btn) return;
        const lang = ['html', 'css', 'js'].includes(b.lang) ? b.lang : app.lastFocused || app.activeTab;
        const v = app.editors[lang];
        if (btn.dataset.act === 'copy') { await navigator.clipboard.writeText(b.code); btn.textContent = 'コピー済み'; }
        if (btn.dataset.act === 'insert') { const p = v.state.selection.main; v.dispatch({ changes: { from: p.from, to: p.to, insert: b.code }, userEvent: 'ai' }); app.toast(`${LABEL[lang]} に挿入しました`); }
        if (btn.dataset.act === 'apply') { const snap = app.currentCode(); v.setDoc(b.code, 'ai'); flashChanges(snap); app.toast(`${LABEL[lang]} を置き換えました（Ctrl+Z で戻せます）`); }
      });
    });
  }

  // ---- EDIT (real-time) ----
  async function edit(instruction, { lang: forceLang, extra = '', label } = {}) {
    if (!hasKey()) { emptyState(); app.toast(missingKeyMessage(), 'error'); openSettings(app, 'ai'); return; }
    open();
    const ctx = state.ctx.splice(0); renderCtx();
    userMsg(label || instruction, ctx);
    const sel = ctx.filter((c) => !c.whole);
    const selMode = sel.length === 1 && !forceLang;
    const snapshot = app.currentCode();
    const auto = settings.get('autoApply');

    let sys;
    if (selMode) {
      sys = `${BASE}\nあなたは今、エディター上の「選択範囲」を直接書き換えます。\n出力ルール:\n1. 最初に何をするか1文だけ書く。\n2. 次に \`\`\`replace のコードブロックを1つだけ出し、その中身は選択範囲を置き換える新しいコードだけにする（前後の行は含めない。インデントは元に合わせる）。\n3. ブロックの後に変更点を1〜2文で書く。${langRule()}\n\n# 現在のファイル（参考）\n${filesBlock()}`;
    } else {
      sys = `${BASE}\nあなたは今、ファイルを直接書き換えて、エディターにリアルタイムで反映させます。\n出力ルール:\n1. 最初に何をするか1文だけ書く。\n2. 変更が必要なファイルだけを、\`\`\`html / \`\`\`css / \`\`\`js のコードブロックで「ファイル全体の完成形」として出す（省略や「...」は禁止。変更しない行もすべて書く）。順番は html → css → js。\n3. 最後に変更点を短い箇条書きで書く。${langRule()}${forceLang ? `\n今回は ${LABEL[forceLang]} だけを変更してください。` : ''}\n\n# 現在のファイル\n${filesBlock()}`;
    }
    const user = (ctx.length ? ctxBlock(ctx) + '\n\n' : '') + extra + instruction;
    const m = addMsg('assistant', `<div class="edit-live"><div class="el-status"><span class="spinner"></span><span class="el-text">考えています…</span></div><div class="el-files"></div><div class="md"></div><div class="el-actions" hidden></div></div>`);
    const statusText = m.querySelector('.el-text');
    const filesEl = m.querySelector('.el-files');
    const mdEl = m.querySelector('.md');
    const actions = m.querySelector('.el-actions');
    const ctrl = new AbortController(); setBusy(ctrl);
    el.classList.add('editing');

    // selection target
    let selFrom = 0, selTo = 0, selView = null;
    if (selMode) {
      const c = sel[0];
      selView = app.editors[c.lang];
      const doc = selView.state.doc.toString();
      if (doc.slice(c.from, c.to) === c.text) { selFrom = c.from; selTo = c.to; }
      else { const i = doc.indexOf(c.text); selFrom = i < 0 ? c.from : i; selTo = i < 0 ? c.to : i + c.text.length; }
      selView.dom.classList.add('ai-writing');
    }

    const touched = new Set();
    let out = '', raf = 0;
    const applyLive = (final) => {
      raf = 0;
      const blocks = parseBlocks(out);
      // narrative text (outside code blocks)
      const narrative = out.replace(/```[\s\S]*?(```|$)/g, '\n').trim();
      mdEl.innerHTML = renderMarkdown(narrative, { blockActions: false });
      for (const b of (selMode ? blocks.slice(0, 1) : blocks)) {
        const lang = selMode ? 'replace' : normLang(b.lang);
        if (selMode) {
          if (!auto && !final) continue;
          selView.dispatch({ changes: { from: selFrom, to: selTo, insert: b.code.replace(/\n$/, '') }, userEvent: 'ai', scrollIntoView: true });
          selTo = selFrom + b.code.replace(/\n$/, '').length;
          touched.add(selView.fudeLang);
          statusText.textContent = `${LABEL[selView.fudeLang]} の選択範囲を書き換え中…`;
        } else if (!selMode && ['html', 'css', 'js'].includes(lang)) {
          touched.add(lang);
          if (auto || final) {
            const v = app.editors[lang];
            v.setDoc(b.code.replace(/\n$/, ''), 'ai');
            if (!b.done) { const end = v.state.doc.length; v.dispatch({ effects: [], selection: { anchor: Math.min(end, b.code.length) }, scrollIntoView: true }); }
            v.dom.classList.toggle('ai-writing', !b.done);
          }
          statusText.textContent = b.done ? `${LABEL[lang]} を反映しました` : `${LABEL[lang]} を書き換え中… ${b.code.split('\n').length} 行`;
          if (app.settings.get('editorArrange') === 'tabs' || app.traceActive) { if (!b.done && app.activeTab !== lang) app.setActiveTab(lang); }
        }
      }
      filesEl.innerHTML = [...touched].map((l) => `<span class="ctx-chip ${l}">${LABEL[l]}</span>`).join('');
      stick();
    };
    try {
      out = await streamChat([{ role: 'system', content: sys }, ...state.history.slice(-6), { role: 'user', content: user }], {
        signal: ctrl.signal,
        onThinking: (on) => { if (on) statusText.textContent = '推論中…'; },
        onDelta: (t) => { out = t; if (!raf) raf = requestAnimationFrame(() => applyLive(false)); },
      });
      cancelAnimationFrame(raf);
      applyLive(true);
      state.history.push({ role: 'user', content: user }, { role: 'assistant', content: out.replace(/```[\s\S]*?```/g, '[コードを反映済み]') });
      logMsg({ role: 'assistant', text: out, edit: true, files: [...touched] });
      m.querySelector('.el-status').innerHTML = touched.size ? `${icon('check', 15)}<span>${[...touched].map((l) => LABEL[l]).join('・')} を更新しました</span>` : `<span>変更はありませんでした</span>`;
    } catch (err) {
      cancelAnimationFrame(raf);
      m.querySelector('.el-status').innerHTML = err.name === 'AbortError' ? '<span>停止しました</span>' : `<span class="err">${escapeHtml(err.message)}</span>`;
    } finally {
      setBusy(null);
      el.classList.remove('editing');
      Object.values(app.editors).forEach((v) => v.dom.classList.remove('ai-writing'));
    }
    if (touched.size) {
      const stats = diffStats(snapshot, app.currentCode());
      filesEl.innerHTML = [...touched].map((l) => `<span class="ctx-chip ${l}">${LABEL[l]} <em class="plus">+${stats[l].add}</em> <em class="minus">−${stats[l].del}</em></span>`).join('');
      actions.hidden = false;
      actions.innerHTML = `<button class="btn sm" data-undo>${icon('undo', 14)}元に戻す</button><button class="btn sm" data-redo hidden>やり直す</button>`;
      const after = app.currentCode();
      actions.querySelector('[data-undo]').addEventListener('click', (e) => { setAll(snapshot); e.target.closest('button').hidden = true; actions.querySelector('[data-redo]').hidden = false; app.toast('AI の編集を元に戻しました'); });
      actions.querySelector('[data-redo]').addEventListener('click', (e) => { setAll(after); e.target.hidden = true; actions.querySelector('[data-undo]').hidden = false; });
      flashChanges(snapshot);
      app.run();
      app.trace?.onUserChange();
    }
  }

  function setAll(code) { for (const l of ['html', 'css', 'js']) app.editors[l].setDoc(code[l], 'ai'); app.run(); }

  function diffStats(a, b) {
    const r = {};
    for (const l of ['html', 'css', 'js']) {
      let add = 0, del = 0;
      for (const p of diffLines(a[l], b[l])) { if (p.added) add += p.count; if (p.removed) del += p.count; }
      r[l] = { add, del };
    }
    return r;
  }

  function flashChanges(snapshot) {
    const now = app.currentCode();
    for (const l of ['html', 'css', 'js']) {
      if (snapshot[l] === now[l]) continue;
      const marks = []; let line = 1;
      for (const p of diffLines(snapshot[l], now[l])) {
        if (p.removed) continue;
        if (p.added) for (let i = 0; i < p.count; i++) marks.push({ line: line + i, kind: 'focus' });
        line += p.count;
      }
      app.editors[l].markLines(marks.slice(0, 400));
      setTimeout(() => { if (!app.trace?.ghostOn) app.editors[l].markLines([]); else app.trace.refreshDiff(); }, 2600);
    }
  }

  // ---- trace issues ----
  function showIssues(issues, onFixAll) {
    open();
    if (!issues.length) { addMsg('assistant', `<div class="md"><p>${icon('check', 15)} トレースモードのコードとの大きな違いは見つかりませんでした。いい感じです！</p></div>`); return; }
    const m = addMsg('assistant', `<div class="issues"><div class="is-head">${icon('ghost', 16)}<b>トレースモードとの違い ${issues.length} 件</b></div>
      ${issues.map((it, i) => `<div class="issue" data-i="${i}">
        <div class="is-top"><span class="ctx-chip ${it.lang}">${LABEL[it.lang] || it.lang} ${it.line ? it.line + '行目' : ''}</span><b>${escapeHtml(it.title || '')}</b></div>
        <p>${escapeHtml(it.message || '')}</p>
        ${it.hint ? `<p class="hint">ヒント: ${escapeHtml(it.hint)}</p>` : ''}
        <div class="is-actions"><button class="btn sm" data-self>${icon('edit', 14)}自分で直す</button><button class="btn sm primary" data-ai>${icon('wand', 14)}AIに直してもらう</button></div>
      </div>`).join('')}
      <div class="is-all"><button class="btn sm" data-all>${icon('wand', 14)}まとめて AI に直してもらう</button></div></div>`);
    m.addEventListener('click', (e) => {
      const card = e.target.closest('.issue');
      if (e.target.closest('[data-all]')) { onFixAll?.(issues); return; }
      if (!card) return;
      const it = issues[Number(card.dataset.i)];
      if (e.target.closest('[data-self]')) { app.trace.jumpTo(it); card.classList.add('self'); }
      if (e.target.closest('[data-ai]')) { card.classList.add('done'); app.trace.fixIssue(it); }
    });
  }

  // ---- chat history ----
  const histEl = el.querySelector('.pl-history');
  function resetChat() { state.history = []; msgs.innerHTML = ''; state.ctx = []; renderCtx(); state.chat = newChat(); emptyState(); }
  function hideHistory() { histEl.hidden = true; el.querySelector('[data-pl="history"]').classList.remove('on'); }
  function showHistory() {
    const chats = loadChats();
    el.querySelector('[data-pl="history"]').classList.add('on');
    histEl.hidden = false;
    const fmt = (t) => new Date(t).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    histEl.innerHTML = `<div class="ph-head"><b>${icon('history', 16)}チャット履歴</b><small>${chats.length}</small><button class="icon-btn xs" data-ph="close" title="閉じる">${icon('close', 14)}</button></div>
      <div class="ph-list">${chats.length ? chats.map((c) => `<div class="ph-item ${c.id === state.chat.id ? 'on' : ''}" data-id="${c.id}">
        <div><b>${escapeHtml(c.title || '無題の会話')}</b><span>${fmt(c.updated)} ・ ${c.log.length} 件</span></div>
        <button class="icon-btn xs" data-ph="del" title="削除">${icon('trash', 14)}</button></div>`).join('')
        : '<p class="ph-empty">まだ会話がありません</p>'}</div>
      ${chats.length ? `<button class="btn sm ph-clear" data-ph="clear">${icon('trash', 14)}すべて削除</button>` : ''}`;
  }
  histEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ph]');
    const item = e.target.closest('.ph-item');
    if (b?.dataset.ph === 'close') return hideHistory();
    if (b?.dataset.ph === 'clear') { if (confirm('チャット履歴をすべて削除しますか？')) { saveChats([]); resetChat(); showHistory(); } return; }
    if (b?.dataset.ph === 'del' && item) { saveChats(loadChats().filter((c) => c.id !== item.dataset.id)); if (item.dataset.id === state.chat.id) resetChat(); showHistory(); return; }
    if (item) { const c = loadChats().find((x) => x.id === item.dataset.id); if (c) restoreChat(c); hideHistory(); }
  });
  function restoreChat(c) {
    if (state.busy) state.busy.abort();
    msgs.innerHTML = ''; state.ctx = []; renderCtx();
    state.chat = c; state.history = [];
    for (const m of c.log) {
      if (m.role === 'user') {
        const chips = (m.ctx || []).map((x) => `<span class="ctx-chip ${x.lang}">${LABEL[x.lang]} ${x.whole ? '全体' : `${x.l1}–${x.l2}行目`}</span>`).join('');
        addMsg('user', `${chips ? `<div class="msg-ctx">${chips}</div>` : ''}<div class="bubble">${escapeHtml(m.text).replace(/\n/g, '<br>')}</div>`);
        state.history.push({ role: 'user', content: m.text });
      } else if (m.edit) {
        const narrative = m.text.replace(/```[\s\S]*?(```|$)/g, '\n').trim();
        addMsg('assistant', `<div class="edit-live"><div class="el-status">${icon('check', 15)}<span>${(m.files || []).map((l) => LABEL[l]).join('・') || '変更なし'}${m.files?.length ? ' を更新しました' : ''}</span></div><div class="md">${renderMarkdown(narrative, { blockActions: false })}</div></div>`);
        state.history.push({ role: 'assistant', content: m.text.replace(/```[\s\S]*?```/g, '[コードを反映済み]') });
      } else {
        const mm = addMsg('assistant', `<div class="md">${renderMarkdown(m.text)}</div>`);
        wireCodeActions(mm, m.text);
        state.history.push({ role: 'assistant', content: m.text });
      }
    }
    if (!c.log.length) emptyState();
    msgs.scrollTop = msgs.scrollHeight;
  }

  function note(html) { return addMsg('assistant', `<div class="md">${html}</div>`); }

  setMode('ask');
  return { open, close, toggle, focus, addContext, ask, edit, refreshModel, showIssues, note, setMode, flashChanges, get busy() { return !!state.busy; } };
}
