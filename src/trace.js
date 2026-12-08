import { createEditor } from './editor.js';
import { streamChat, parseBlocks, normLang, langRule, prettyName, hasKey, missingKeyMessage } from './ai.js';
import { renderMarkdown } from './md.js';
import { escapeHtml } from './preview.js';
import { openSettings } from './settings-ui.js';
import { diffLines } from 'diff';

const LABEL = { html: 'HTML', css: 'CSS', js: 'JS' };
const SAVED = 'cp.traces', ACTIVE = 'cp.traceActive';
const loadSaved = () => { try { return JSON.parse(localStorage.getItem(SAVED)) || []; } catch { return []; } };
const storeSaved = (l) => { try { localStorage.setItem(SAVED, JSON.stringify(l.slice(0, 40))); } catch {} };
const EXAMPLES = ['自己紹介のプロフィールカード', 'カフェのメニューページ', 'ToDo リスト', 'ストップウォッチ', 'じゃんけんゲーム', 'おみくじアプリ', '画像ギャラリー', 'ポートフォリオのトップページ'];

export function initTrace(app, el) {
  const { icon, settings } = app;
  const st = { id: null, level: 'beginner', steps: '', ref: null, refEds: {}, ghostEds: {}, ghostOn: false, tab: 'html', prompt: '', diffTimer: 0, gen: null };

  el.innerHTML = `
    <div class="tr-head">
      <div class="tr-title">${icon('trace', 16)}<b>トレースモード</b><span class="tr-prompt"></span></div>
      <div class="tr-actions">
        <button class="icon-btn sm tr-mark" data-tr="mark" title="このトレースを保存（オフラインでも再開できます）">${icon('bookmark', 15)}</button>
        <button class="btn sm ghost-toggle" data-tr="ghost" title="トレースモードのコードを自分のコードに重ねる">${icon('ghost', 15)}<span>Ghost</span></button>
        <button class="btn sm ai-only" data-tr="check" title="Codepilot が違いをチェック">${icon('bug', 15)}<span>チェック</span></button>
        <button class="icon-btn sm ai-only" data-tr="regen" title="トレースモードのコードを作り直す">${icon('refresh', 15)}</button>
        <button class="icon-btn sm" data-tr="exit" title="Trace Mode を終了">${icon('close', 15)}</button>
      </div>
    </div>
    <div class="ed-tabs tr-tabs">${['html', 'css', 'js'].map((l) => `<button data-ttab="${l}"><i class="dot-${l}"></i>${LABEL[l]}<em></em></button>`).join('')}</div>
    <details class="tr-steps" hidden><summary>作り方の流れ</summary><div class="md"></div></details>
    <div class="tr-body">${['html', 'css', 'js'].map((l) => `<div class="tr-pane" data-lang="${l}"></div>`).join('')}
      <div class="tr-gen" hidden><div class="tr-gen-card"><span class="spinner lg"></span><b>Codepilot がトレースモードのコードを書いています</b><span class="tr-gen-sub"></span></div></div>
    </div>`;

  for (const l of ['html', 'css', 'js']) st.refEds[l] = createEditor(el.querySelector(`.tr-pane[data-lang="${l}"]`), { lang: l, readOnly: true });

  el.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tr],[data-ttab]'); if (!t) return;
    if (t.dataset.ttab) return app.setActiveTab(t.dataset.ttab);
    const a = t.dataset.tr;
    if (a === 'ghost') toggleGhost();
    if (a === 'check') check();
    if (a === 'regen') start(st.prompt);
    if (a === 'exit') exit();
    if (a === 'mark') toggleMark();
  });

  function onTab(lang) {
    st.tab = lang;
    el.querySelectorAll('[data-ttab]').forEach((b) => b.classList.toggle('on', b.dataset.ttab === lang));
    el.querySelectorAll('.tr-pane').forEach((p) => p.classList.toggle('active', p.dataset.lang === lang));
    st.refEds[lang].requestMeasure();
  }

  // ---------- setup modal ----------
  function start(prefill = '') {
    if (!navigator.onLine) return openSaved();
    if (!hasKey() && loadSaved().length) return openSaved();
    return startSetup(prefill);
  }
  function startSetup(prefill = '') {
    if (!hasKey()) { app.toast('Trace Mode には ' + missingKeyMessage().replace('先に ', '').replace('を設定してください', 'が必要です'), 'error'); openSettings(app, 'ai'); return; }
    const level = settings.get('traceLevel');
    const { el: m, close } = app.modal(`
      <div class="modal-head"><h3>${icon('trace')}Trace Mode</h3><button class="icon-btn" data-close>${icon('close')}</button></div>
      <div class="modal-body trace-setup">
        <div class="ts-hero">
          <div class="ts-illus"><span class="a">トレースモード</span><span class="arrow">→</span><span class="b">自分で書く</span></div>
          <p>作りたいサイトを教えてください。Codepilot がトレースモードのコードを左に用意します。右のエディターで真似して書き、<b>Ghost</b> を押すとトレースモードのコードが透けて重なり、違うところを教えてくれます。</p>
        </div>
        <label>どんなサイトを作る？</label>
        <textarea class="ts-prompt" rows="3" placeholder="例: 猫の写真が並ぶギャラリーで、クリックすると大きく表示される">${escapeHtml(prefill)}</textarea>
        <div class="ts-examples">${EXAMPLES.map((x) => `<button data-ex="${x}">${x}</button>`).join('')}</div>
        <div class="ts-row"><label>難しさ</label><div class="seg">${[['beginner', 'はじめて'], ['basic', '初級'], ['intermediate', '中級']].map(([v, l]) => `<button data-lv="${v}" class="${v === level ? 'on' : ''}">${l}</button>`).join('')}</div></div>
        <label class="ts-check"><input type="checkbox" class="ts-fresh" checked> 新しいペンで始める（今のコードは保存されます）</label>
        ${loadSaved().length ? `<button class="ts-saved" data-saved>${icon('bookmark', 16)}<span>保存したトレース（${loadSaved().length}）から再開</span></button>` : ''}
        <div class="ts-foot"><span class="muted">${icon('model', 14)} ${escapeHtml(prettyName(settings.get('model')))}</span><button class="btn primary" data-go>${icon('spark', 16)}トレースモードを始める</button></div>
      </div>`, { cls: 'w-600' });
    let lv = level;
    m.addEventListener('click', (e) => {
      if (e.target.closest('[data-saved]')) { close(); openSaved(); return; }
      const ex = e.target.closest('[data-ex]'); if (ex) m.querySelector('.ts-prompt').value = ex.dataset.ex;
      const l = e.target.closest('[data-lv]'); if (l) { lv = l.dataset.lv; settings.set('traceLevel', lv); m.querySelectorAll('[data-lv]').forEach((b) => b.classList.toggle('on', b === l)); }
      if (e.target.closest('[data-go]')) {
        const p = m.querySelector('.ts-prompt').value.trim();
        if (!p) { m.querySelector('.ts-prompt').focus(); return; }
        const fresh = m.querySelector('.ts-fresh').checked;
        close();
        generate(p, lv, fresh);
      }
    });
    setTimeout(() => m.querySelector('.ts-prompt').focus(), 50);
  }

  function enter() {
    app.traceActive = true;
    el.hidden = false;
    document.querySelector('.code-area').classList.add('tracing');
    document.querySelector('.pv-source').hidden = false;
    app.applyLayout();
    onTab(app.activeTab);
  }

  function exit() {
    st.gen?.abort();
    localStorage.removeItem(ACTIVE);
    if (st.ghostOn) toggleGhost();
    app.traceActive = false;
    el.hidden = true;
    document.querySelector('.code-area').classList.remove('tracing');
    document.querySelector('.pv-source').hidden = true;
    if (app.previewSource === 'ref') document.querySelector('[data-src="mine"]').click();
    app.applyLayout();
  }

  async function generate(prompt, level, fresh) {
    st.prompt = prompt; st.level = level; st.id = Math.random().toString(36).slice(2, 10); st.steps = '';
    markBtn();
    if (fresh) {
      app.persist(true);
      app.loadPen({ id: Math.random().toString(36).slice(2, 10), title: 'Trace: ' + prompt.slice(0, 30), html: '', css: '', js: '', created: Date.now(), updated: Date.now() });
    }
    enter();
    el.querySelector('.tr-prompt').textContent = prompt;
    st.ref = { html: '', css: '', js: '' };
    for (const l of ['html', 'css', 'js']) st.refEds[l].setDoc('');
    const gen = el.querySelector('.tr-gen'); gen.hidden = false;
    const sub = el.querySelector('.tr-gen-sub');
    const steps = el.querySelector('.tr-steps');
    steps.hidden = true;
    const lvText = { beginner: 'プログラミングがはじめての人向け。HTML は30〜50行、CSS は基本プロパティ中心、JS は必要な時だけ短く。', basic: '初級者向け。HTML/CSS/JS それぞれ素直な書き方で、全体で150行程度まで。', intermediate: '中級者向け。Flexbox/Grid、CSS 変数、モダンな JS を使ってよいが、全体で250行程度まで。' }[level];
    const sys = `あなたは「Codepilot」。初心者が写経（トレース）して学ぶための「お手本コード」を書く先生です。\n要件: ${lvText}\n- 外部画像は https://picsum.photos/ のURLを使う。外部ライブラリは使わない。\n- HTML は <body> の中身だけを書く（<!doctype> や <head> は書かない）。\n- ${settings.get('traceComments') ? '大事な行の上に、初心者向けの短い日本語コメントを入れる。' : 'コメントは最小限にする。'}\n- 一行ずつ真似しやすいよう、インデントは2スペース、1行1つのことを書く。\n出力形式: まず「作り方の流れ」を3〜5個の箇条書きで書き、そのあと \`\`\`html、\`\`\`css、\`\`\`js の3つのコードブロックをこの順で出す。JS が不要なら \`\`\`js ブロックには短いコメントだけ書く。${langRule()}`;
    const ctrl = new AbortController(); st.gen = ctrl;
    let raf = 0, out = '';
    const live = () => {
      raf = 0;
      const blocks = parseBlocks(out);
      const intro = out.split('```')[0].trim();
      if (intro) { st.steps = intro; steps.hidden = false; steps.querySelector('.md').innerHTML = renderMarkdown(intro, { blockActions: false }); }
      for (const b of blocks) {
        const l = normLang(b.lang); if (!st.ref.hasOwnProperty(l)) continue;
        st.ref[l] = b.code.replace(/\n$/, '');
        st.refEds[l].setDoc(st.ref[l]);
        if (!b.done) { gen.hidden = true; if (app.activeTab !== l) app.setActiveTab(l); sub.textContent = ''; }
        updateCounts();
      }
      if (!blocks.length) sub.textContent = intro ? '流れを考えています…' : '';
    };
    try {
      out = await streamChat([{ role: 'system', content: sys }, { role: 'user', content: `作りたいサイト: ${prompt}` }], {
        signal: ctrl.signal, temperature: 0.5,
        onThinking: (on) => { if (on) sub.textContent = '推論中…'; },
        onDelta: (t) => { out = t; if (!raf) raf = requestAnimationFrame(live); },
      });
      cancelAnimationFrame(raf); live();
      app.setActiveTab('html');
      app.pilot.note(`<p>${icon('trace', 15)} <b>トレースモードの準備ができました。</b>左のコードを見ながら、右のエディターで同じように書いてみましょう。迷ったら <b>Ghost</b> でコードを重ねたり、<b>チェック</b>で違いを教えてもらえます。</p>`);
      if (fresh) app.pen.title = 'Trace: ' + prompt.slice(0, 30);
      saveActive();
    } catch (err) {
      if (err.name !== 'AbortError') app.toast(err.message, 'error');
    } finally { gen.hidden = true; st.gen = null; }
  }

  function updateCounts() {
    el.querySelectorAll('[data-ttab]').forEach((b) => { const n = (st.ref?.[b.dataset.ttab] || '').split('\n').filter((x) => x.trim()).length; b.querySelector('em').textContent = n ? n : ''; });
  }

  // ---------- saved traces (localStorage, works offline) ----------
  function session() {
    return { id: st.id, prompt: st.prompt, level: st.level, steps: st.steps, ref: st.ref, penId: app.pen?.id, mine: app.currentCode(), updated: Date.now() };
  }
  function saveActive() { if (st.ref && st.id) try { localStorage.setItem(ACTIVE, JSON.stringify(session())); } catch {} }
  function isMarked() { return !!st.id && loadSaved().some((x) => x.id === st.id); }
  function markBtn() { const b = el.querySelector('.tr-mark'); const on = isMarked(); b.classList.toggle('on', on); b.title = on ? '保存済み（押すと保存を解除）' : 'このトレースを保存（オフラインでも再開できます）'; }
  function toggleMark() {
    if (!st.ref) return;
    app.persist(true);
    let list = loadSaved();
    if (isMarked()) { list = list.filter((x) => x.id !== st.id); app.toast('保存を解除しました'); }
    else { list.unshift(session()); app.toast('トレースを保存しました。オフラインでも再開できます'); }
    storeSaved(list); markBtn();
  }
  function updateMarked() {
    if (!isMarked()) return;
    storeSaved(loadSaved().map((x) => (x.id === st.id ? session() : x)));
  }
  function resume(t) {
    if (st.ghostOn) toggleGhost();
    st.gen?.abort();
    app.persist(true);
    const pen = app.getPen(t.penId) || { id: t.penId || Math.random().toString(36).slice(2, 10), title: 'Trace: ' + t.prompt.slice(0, 30), ...t.mine, created: Date.now(), updated: Date.now() };
    app.loadPen(pen);
    show(t);
    saveActive();
  }
  function show(t) {
    Object.assign(st, { id: t.id, prompt: t.prompt, level: t.level || 'beginner', steps: t.steps || '', ref: { html: '', css: '', js: '', ...t.ref } });
    enter();
    el.querySelector('.tr-prompt').textContent = st.prompt;
    for (const l of ['html', 'css', 'js']) st.refEds[l].setDoc(st.ref[l]);
    const steps = el.querySelector('.tr-steps');
    steps.hidden = !st.steps;
    if (st.steps) steps.querySelector('.md').innerHTML = renderMarkdown(st.steps, { blockActions: false });
    updateCounts(); markBtn();
  }
  /** Bring back the trace that was open before reload. */
  function restore() {
    let t = null; try { t = JSON.parse(localStorage.getItem(ACTIVE)); } catch {}
    if (!t?.ref) return;
    if (t.penId && app.pen?.id !== t.penId) { const pen = app.getPen(t.penId); if (pen) app.loadPen(pen); }
    show(t);
  }
  function openSaved() {
    const list = loadSaved();
    const off = !navigator.onLine;
    const { el: m, close } = app.modal(`
      <div class="modal-head"><h3>${icon('bookmark')}保存したトレース</h3><button class="icon-btn" data-close>${icon('close')}</button></div>
      <div class="modal-body">
        ${off ? `<p class="muted ts-off">${icon('offline', 15)} オフラインです。保存したトレースから作業を再開できます。</p>` : ''}
        ${list.length ? `<div class="saved-traces">${list.map((t) => `
          <div class="st-item" data-id="${t.id}">
            <button class="st-open" data-open="${t.id}"><b>${escapeHtml(t.prompt)}</b><span>${new Date(t.updated).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} ・ ${['html', 'css', 'js'].map((l) => (t.ref?.[l] || '').split('\n').filter((x) => x.trim()).length).reduce((a, b) => a + b, 0)} 行</span></button>
            <button class="icon-btn sm" data-del="${t.id}" title="削除">${icon('trash', 15)}</button>
          </div>`).join('')}</div>`
        : `<p class="muted">まだ保存したトレースはありません。トレースモードの ${icon('bookmark', 14)} ボタンで保存できます。</p>`}
        ${off ? '' : `<div class="ts-foot"><span></span><button class="btn primary" data-new>${icon('spark', 16)}新しくトレースを始める</button></div>`}
      </div>`, { cls: 'w-600' });
    m.addEventListener('click', (e) => {
      const o = e.target.closest('[data-open]'); if (o) { const t = loadSaved().find((x) => x.id === o.dataset.open); if (t) { close(); resume(t); app.toast('トレースを再開しました'); } }
      const d = e.target.closest('[data-del]'); if (d) { storeSaved(loadSaved().filter((x) => x.id !== d.dataset.del)); d.closest('.st-item').remove(); if (d.dataset.del === st.id) markBtn(); }
      if (e.target.closest('[data-new]')) { close(); if (!hasKey()) { openSettings(app, 'ai'); return; } startSetup(); }
    });
  }

  // ---------- Ghost ----------
  function toggleGhost() {
    if (!st.ref) return;
    st.ghostOn = !st.ghostOn;
    el.querySelector('.ghost-toggle').classList.toggle('on', st.ghostOn);
    document.querySelectorAll('.editors .pane').forEach((pane) => {
      const lang = pane.dataset.lang;
      const layer = pane.querySelector('.ghost-layer');
      pane.classList.toggle('ghosting', st.ghostOn);
      layer.hidden = !st.ghostOn;
      if (st.ghostOn) {
        if (!st.ghostEds[lang]) {
          st.ghostEds[lang] = createEditor(layer, { lang, readOnly: true });
          const userScroller = app.editors[lang].scrollDOM;
          userScroller.addEventListener('scroll', () => { const g = st.ghostEds[lang]; if (g) { g.scrollDOM.scrollTop = userScroller.scrollTop; g.scrollDOM.scrollLeft = userScroller.scrollLeft; } });
        }
        st.ghostEds[lang].setDoc(st.ref[lang]);
        requestAnimationFrame(() => { st.ghostEds[lang].scrollDOM.scrollTop = app.editors[lang].scrollDOM.scrollTop; });
      }
    });
    applyGhostOpacity();
    if (st.ghostOn) { refreshDiff(); app.toast('Ghost: トレースモードのコードを重ねました。色のついた行が違うところです'); }
    else Object.values(app.editors).forEach((v) => v.markLines([]));
  }
  function applyGhostOpacity() { document.documentElement.style.setProperty('--ghost-op', settings.get('ghostOpacity')); }
  applyGhostOpacity();

  function refreshDiff() {
    if (!st.ghostOn || !st.ref) return;
    const code = app.currentCode();
    let total = 0;
    for (const l of ['html', 'css', 'js']) {
      if (!settings.get('ghostDiff')) { app.editors[l].markLines([]); continue; }
      const marks = []; let line = 1;
      const mine = code[l], ref = st.ref[l];
      if (!mine.trim()) { app.editors[l].markLines([]); continue; }
      for (const p of diffLines(mine, ref, { ignoreWhitespace: true })) {
        if (p.added) { marks.push({ line: Math.max(1, line), kind: 'extra' }); continue; }
        if (p.removed) for (let i = 0; i < p.count; i++) marks.push({ line: line + i, kind: 'diff' });
        line += p.count;
      }
      // last line still being typed: don't shout about it
      const uniq = new Map(); for (const mk of marks) if (!uniq.has(mk.line) || mk.kind === 'diff') uniq.set(mk.line, mk);
      total += [...uniq.values()].filter((x) => x.kind === 'diff').length;
      app.editors[l].markLines([...uniq.values()]);
    }
    el.querySelector('.ghost-toggle span').textContent = total ? `Ghost ・ ${total}` : 'Ghost';
  }

  function onUserChange() {
    if (app.traceActive) { clearTimeout(st.saveTimer); st.saveTimer = setTimeout(() => { saveActive(); updateMarked(); }, 1500); }
    if (!st.ghostOn) return;
    clearTimeout(st.diffTimer);
    st.diffTimer = setTimeout(refreshDiff, 350);
  }

  // ---------- Codepilot check ----------
  async function check() {
    if (!st.ref) return;
    const code = app.currentCode();
    if (!code.html.trim() && !code.css.trim() && !code.js.trim()) { app.toast('まずは右のエディターでトレースモードのコードを真似して書いてみましょう'); return; }
    app.pilot.open();
    const wait = app.pilot.note(`<span class="thinking">${icon('bug', 15)}トレースモードのコードと見比べています…</span>`);
    const numbered = (s) => s.split('\n').map((x, i) => `${String(i + 1).padStart(3)}| ${x}`).join('\n');
    const sys = `あなたは初心者の写経をチェックする先生「Codepilot」です。生徒のコードとお手本を比べ、動作や見た目に影響する「間違い」を最大8個見つけます。\n- 生徒がまだ書いていない部分は「未完成」として最大1件にまとめる。\n- 空白やインデントの違い、コメントの有無は無視する。\n- line は生徒のコードの行番号（左の数字）。\n- 優しい言葉で、答えを全部言わずにヒントを出す。\n必ず次の JSON だけを返す: {"issues":[{"lang":"html|css|js","line":数値,"title":"短い見出し","message":"何が違うか","hint":"直し方のヒント"}]}。${langRule()}`;
    const user = ['html', 'css', 'js'].map((l) => `## ${LABEL[l]}\n### お手本\n${st.ref[l]}\n### 生徒のコード\n${numbered(code[l])}`).join('\n\n');
    try {
      const out = await streamChat([{ role: 'system', content: sys }, { role: 'user', content: user }], { json: true, temperature: 0.2 });
      const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1));
      wait.remove();
      const issues = (j.issues || []).filter((x) => ['html', 'css', 'js'].includes(x.lang));
      app.pilot.showIssues(issues, fixAll);
      if (!st.ghostOn) toggleGhost();
      for (const l of ['html', 'css', 'js']) {
        const extra = issues.filter((x) => x.lang === l && x.line).map((x) => ({ line: x.line, kind: 'focus' }));
        if (extra.length) app.editors[l].markLines(extra);
      }
      setTimeout(refreshDiff, 4000);
    } catch (err) {
      wait.innerHTML = `<div class="md"><div class="err">${escapeHtml(err.message)}</div></div>`;
    }
  }

  function jumpTo(it) {
    app.setActiveTab(it.lang);
    const v = app.editors[it.lang];
    const line = Math.min(Math.max(1, it.line || 1), v.state.doc.lines);
    const pos = v.state.doc.line(line);
    v.dispatch({ selection: { anchor: pos.to }, scrollIntoView: true });
    v.markLines([{ line, kind: 'focus' }]);
    v.focus();
    app.toast(`${LABEL[it.lang]} ${line}行目: ${it.hint || it.message}`);
  }

  function refBlock(langs) { return langs.map((l) => `# お手本の ${LABEL[l]}\n\`\`\`${l}\n${st.ref[l]}\n\`\`\``).join('\n\n') + '\n\n'; }

  function fixIssue(it) {
    app.pilot.setMode('edit');
    app.pilot.edit(`お手本を参考に、${LABEL[it.lang]} の ${it.line || ''}行目付近の間違いだけを直してください: ${it.title} — ${it.message}。それ以外の行は生徒が書いたまま残すこと。`, { lang: it.lang, extra: refBlock([it.lang]), label: `「${it.title}」を AI で修正` });
  }
  function fixAll(issues) {
    app.pilot.setMode('edit');
    const list = issues.map((x) => `- ${LABEL[x.lang]} ${x.line}行目: ${x.title} — ${x.message}`).join('\n');
    app.pilot.edit(`お手本を参考に、次の間違いをすべて直してください。生徒が正しく書けている部分はそのまま残すこと。\n${list}`, { extra: refBlock(['html', 'css', 'js']), label: `${issues.length} 件の違いをまとめて AI で修正` });
  }

  function reconfigure() { Object.values(st.refEds).forEach((v) => v.reconfigure()); Object.values(st.ghostEds).forEach((v) => v.reconfigure()); }

  return {
    start, exit, restore, openSaved, list: () => loadSaved(), resumeById: (id) => { const t = loadSaved().find((x) => x.id === id); if (t) resume(t); }, onTab, onUserChange, refreshDiff, reconfigure, applyGhostOpacity, jumpTo, fixIssue,
    refCode: () => st.ref, get ghostOn() { return st.ghostOn; },
  };
}
