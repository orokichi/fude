import { SCHEMA, SECTIONS, settings } from './settings.js';
import * as localai from './localai.js';
import * as localllm from './localllm.js';
import { modelList, refreshModels, refreshArenaModels, testGemini, prettyName, PROVIDERS, providerOf, geminiKeyKind } from './ai.js';
import { escapeHtml } from './preview.js';
import { brandIcon } from './icons.js';

export function openSettings(app, startSection = 'appearance') {
  const { icon } = app;
  const { el } = app.modal(`
    <div class="modal-head"><h3>${icon('settings')}設定 <small>${SCHEMA.length} 項目</small></h3>
      <input class="set-search" placeholder="設定を検索" spellcheck="false">
      <button class="icon-btn" data-close>${icon('close')}</button></div>
    <div class="settings">
      <nav class="set-nav">${SECTIONS.filter((s) => !s.cros || app.beta?.eligible).map((s) => `<button data-sec="${s.id}">${s.label}<small>${SCHEMA.filter((x) => x.section === s.id).length || ''}</small></button>`).join('')}
        <div class="set-nav-foot"><button class="link" data-reset>すべて初期値に戻す</button>
        <a class="link" href="https://github.com/orokichi/fude" target="_blank" rel="noopener">${icon('github', 14)} GitHub</a></div></nav>
      <div class="set-body"></div>
    </div>`, { cls: 'w-860 settings-modal' });

  const body = el.querySelector('.set-body');
  let section = startSection;
  let query = '';

  function row(s) {
    const v = settings.get(s.key);
    let ctl = '';
    if (s.type === 'toggle') ctl = `<label class="switch"><input type="checkbox" data-k="${s.key}" ${v ? 'checked' : ''}><span></span></label>`;
    if (s.type === 'segment') ctl = `<div class="seg">${s.options.map(([val, lab]) => `<button data-k="${s.key}" data-v="${val}" class="${String(v) === String(val) ? 'on' : ''}">${lab}</button>`).join('')}</div>`;
    if (s.type === 'select') ctl = `<select data-k="${s.key}">${s.options.map(([val, lab]) => `<option value="${val}" ${v === val ? 'selected' : ''}>${lab}</option>`).join('')}</select>`;
    if (s.type === 'range') ctl = `<div class="range"><input type="range" data-k="${s.key}" min="${s.min}" max="${s.max}" step="${s.step}" value="${v}"><output>${fmt(v, s)}</output></div>`;
    if (s.type === 'swatch') ctl = `<div class="swatches">${s.options.map((c) => `<button data-k="${s.key}" data-v="${c}" class="${v === c ? 'on' : ''} ${c === 'mono' ? 'mono' : ''}" style="--c:${c === 'mono' ? 'var(--fg)' : c}" title="${c === 'mono' ? 'モノクロ（黒白）' : c}"></button>`).join('')}<label class="sw-custom" title="カスタム"><input type="color" data-k="${s.key}" value="${v === 'mono' ? '#111111' : v}"></label></div>`;
    if (s.type === 'secret') {
      const prov = s.key.replace('Key', '');
      const url = PROVIDERS[prov].keyUrl;
      ctl = `<div class="secret">
        <input type="password" data-k="${s.key}" value="${escapeHtml(v)}" placeholder="${prov === 'gemini' ? 'AQ.Ab...' : prov === 'arena' ? 'Arena API キー' : 'gsk_...'}" autocomplete="off" spellcheck="false">
        <button class="btn sm" data-test="${prov}">${icon('key', 15)}接続テスト</button>
      </div><div class="secret-status muted" data-status="${prov}">${v ? (prov === 'gemini' ? geminiKeyNote(v) : '保存済み') : `<a href="${url}" target="_blank" rel="noopener">${url.replace('https://', '')}</a> で無料で発行できます`}</div>`;
    }
    if (s.type === 'model') return `<div class="set-row col" data-row="${s.key}"><div class="set-label"><b>${s.label}</b><span>Codepilot と Trace Mode で使うモデル。キーを設定すると、あなたのアカウントで使えるモデルを自動で確認します</span></div>${modelPicker()}</div>`;
    const lead = s.type === 'secret' ? brandIcon(s.key.replace('Key', ''), 18) : '';
    return `<div class="set-row ${s.type === 'secret' ? 'col' : ''}" data-row="${s.key}"><div class="set-label"><b class="${lead ? 'with-brand' : ''}">${lead}${s.label}</b>${s.desc ? `<span>${s.desc}</span>` : ''}</div><div class="set-ctl">${ctl}</div></div>`;
  }

  function modelPicker() {
    const cur = settings.get('model');
    const list = modelList();
    const hasLive = !!localStorage.getItem('fude.liveModels');
    return `<div class="model-grid">${list.map((m) => `
      <button class="model-card ${m.id === cur ? 'on' : ''} ${m.available === false ? 'na' : ''}" data-model="${m.id}">
        <span class="mc-top"><b>${escapeHtml(m.name)}</b>${m.id === cur ? `<i class="mc-check">${icon('check', 14)}</i>` : ''}</span>
        <span class="mc-vendor">${brandIcon(m.provider, 13)}${escapeHtml(m.vendor)}${m.speed ? ` ・ 約${m.speed} tok/s` : ''}</span>
        <span class="mc-note">${escapeHtml(m.note || '')}</span>
        <span class="mc-tags">${(m.tags || []).map((t) => `<em>${t}</em>`).join('')}${m.available === false ? '<em class="warn">このキーでは利用不可</em>' : m.available ? '<em class="ok">利用可</em>' : ''}</span>
        <code>${escapeHtml(m.id)}</code>
      </button>`).join('')}</div>
      <div class="model-foot"><button class="btn sm" data-refresh-models>${icon('refresh', 15)}モデル一覧を更新</button><span class="muted">${hasLive ? 'あなたのキーで使えるモデルを確認済み' : 'キーを設定すると自動で確認します'}</span></div>`;
  }

  function fmt(v, s) { return (s.step < 1 ? Number(v).toFixed(s.step < 0.1 ? 2 : 1) : v) + (s.unit || ''); }

  function render() {
    el.querySelectorAll('[data-sec]').forEach((b) => b.classList.toggle('on', !query && b.dataset.sec === section));
    const items = query
      ? SCHEMA.filter((s) => (s.section !== 'beta' || app.beta?.eligible) && (s.label + (s.desc || '') + s.key).toLowerCase().includes(query.toLowerCase()))
      : SCHEMA.filter((s) => s.section === section);
    const title = query ? `「${escapeHtml(query)}」の検索結果` : SECTIONS.find((s) => s.id === section).label;
    body.innerHTML = `<h4 class="set-title">${title}</h4>${items.map(row).join('') || '<p class="muted">見つかりませんでした</p>'}
      ${!query && section === 'appearance' ? themePreview() : ''}${!query && section === 'data' ? storagePanel() + dataPanel() : ''}${!query && section === 'beta' ? betaPanel() : ''}`;
    if (!query && section === 'data') fillStorage();
    if (!query && section === 'beta') { body.insertAdjacentHTML('afterbegin', `<div class="beta-hero">${icon('spark', 18)}<div><b>ChromeOS ベータ版（第 ${app.beta?.wave || 1} 弾）</b><span>Chromebook に順番に届けている試験中の機能です。不具合があれば GitHub で教えてください。</span></div></div>`); }
  }

  function betaPanel() {
    const dl = localai.isDownloaded();
    return `<div class="set-row col" data-row="localai"><div class="set-label"><b>軽量ローカル AI</b><span>多言語の検索用モデル（約 ${localai.MODEL_MB} MB）。一度ダウンロードすると端末に保存され、オフラインでも使えます</span></div>
      <div class="set-ctl lai">${dl ? `<span class="lai-status"><span class="ok-dot"></span> ダウンロード済み</span><button class="btn sm danger" data-lai="remove">${icon('trash', 15)}削除</button>` : `<button class="btn sm primary" data-lai="get">${icon('download', 15)}ダウンロード（約 ${localai.MODEL_MB} MB）</button>`}<div class="lai-bar" hidden><i></i></div></div></div>
    <div class="set-row col" data-row="localllm"><div class="set-label"><b>ローカル Codepilot（オフライン）<em class="beta-tag">NEW</em></b><span>コード特化のいちばん軽いモデル（Qwen2.5 Coder 0.5B、${localllm.SIZE_LABEL}）。オフラインの Chromebook でも Codepilot との会話と、選択して使う「質問・編集」が使えます。WebGPU があれば高速に動きます</span></div>
      <div class="set-ctl lai">${localllm.isDownloaded() ? `<span class="lai-status"><span class="ok-dot"></span> ダウンロード済み</span><button class="btn sm" data-llm="use">${icon('spark', 15)}このモデルを使う</button><button class="btn sm danger" data-llm="remove">${icon('trash', 15)}削除</button>` : `<button class="btn sm primary" data-llm="get">${icon('download', 15)}ダウンロード（${localllm.SIZE_LABEL}）</button>`}<div class="lai-bar llm-bar" hidden><i></i></div></div></div>`;
  }

  function storagePanel() {
    return `<div class="set-row col stor" data-row="storage"><div class="set-label"><b>ストレージの掃除</b><span>ダウンロードしたオフライン AI や作業データが使っている容量です。AI モデルは削除しても、あとでもう一度ダウンロードできます</span></div>
      <div class="stor-list"><p class="muted"><span class="spinner"></span> 計算中…</p></div></div>`;
  }
  const fmtB = (b) => b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(0) + ' MB' : b >= 1e3 ? (b / 1e3).toFixed(0) + ' KB' : b + ' B';
  async function fillStorage() {
    const box = body.querySelector('.stor-list'); if (!box) return;
    const [llm, emb, est] = await Promise.all([localllm.size(), localai.size(), navigator.storage?.estimate?.().catch(() => null)]);
    const ls = (k) => (localStorage.getItem(k) || '').length * 2;
    const rows = [
      { id: 'llm', label: 'ローカル Codepilot（Qwen2.5 Coder 0.5B）', bytes: llm, on: llm > 0 || localllm.isDownloaded() },
      { id: 'emb', label: 'ローカル AI 検索モデル', bytes: emb, on: emb > 0 || localai.isDownloaded() },
      { id: 'work', label: 'プロジェクト・ドキュメント・ノート', bytes: ls('cs.projects') + ls('cs.docs') + ls('cs.notes'), keep: true },
      { id: 'agent', label: 'エージェントの履歴', bytes: ls('cs.agentRuns'), on: ls('cs.agentRuns') > 4 },
      { id: 'chats', label: 'Codepilot の会話履歴', bytes: ls('cp.chats'), on: ls('cp.chats') > 4 },
    ];
    const total = est ? `<div class="stor-total"><div class="stor-meter"><i style="width:${Math.min(100, (est.usage / est.quota) * 100).toFixed(1)}%"></i></div><span>このアプリの使用量 <b>${fmtB(est.usage || 0)}</b> ／ 上限 ${fmtB(est.quota || 0)}</span></div>` : '';
    box.innerHTML = total + rows.map((r) => `<div class="stor-row"><span class="stor-name">${r.label}</span><span class="stor-size">${r.on || r.keep ? fmtB(r.bytes) : '未使用'}</span>${r.keep ? '<span class="muted stor-keep">マイデータ</span>' : `<button class="btn sm ${r.on ? 'danger' : ''}" data-stor="${r.id}" ${r.on ? '' : 'disabled'}>${icon('trash', 14)}削除</button>`}</div>`).join('')
      + `<div class="stor-row stor-all"><span class="stor-name"><b>オフライン AI をすべて削除</b></span><span class="stor-size">${fmtB(llm + emb)}</span><button class="btn sm danger" data-stor="allai" ${llm + emb > 0 || localllm.isDownloaded() || localai.isDownloaded() ? '' : 'disabled'}>${icon('trash', 14)}すべて削除</button></div>`;
  }

  function dataPanel() {
    const pens = Object.keys(JSON.parse(localStorage.getItem('fude.pens') || '{}')).length;
    return `<div class="set-row"><div class="set-label"><b>ペンを書き出す</b><span>保存されている ${pens} 個のペンを JSON ファイルにバックアップ</span></div><button class="btn sm" data-data="export">${icon('download', 15)}書き出す</button></div>
    <div class="set-row"><div class="set-label"><b>ペンを読み込む</b><span>書き出した JSON ファイルから復元（同じペンは上書き）</span></div><label class="btn sm" style="margin:0">${icon('folder', 15)}ファイルを選ぶ<input type="file" accept="application/json" data-data="import" hidden></label></div>
    <div class="set-row"><div class="set-label"><b>保存場所</b><span>ペン・設定・API キーはこのブラウザの中（localStorage）だけに保存され、サーバーには送られません</span></div></div>
    <div class="set-row"><div class="set-label"><b>すべてのペンを削除</b><span>元に戻せません</span></div><button class="btn sm danger" data-data="wipe">${icon('trash', 15)}削除</button></div>`;
  }

  function themePreview() {
    return `<div class="theme-preview"><div class="tp-line"><span style="color:var(--tk-comment)">// エディターの配色プレビュー</span></div>
    <div class="tp-line"><span style="color:var(--tk-keyword)">const</span> <span style="color:var(--tk-var)">greet</span> <span style="color:var(--tk-punct)">=</span> <span style="color:var(--tk-punct)">(</span><span style="color:var(--tk-var)">name</span><span style="color:var(--tk-punct)">)</span> <span style="color:var(--tk-punct)">=&gt;</span> <span style="color:var(--tk-string)">\`Hello \${name}\`</span><span style="color:var(--tk-punct)">;</span></div>
    <div class="tp-line"><span style="color:var(--tk-punct)">&lt;</span><span style="color:var(--tk-tag)">div</span> <span style="color:var(--tk-attr)">class</span><span style="color:var(--tk-punct)">=</span><span style="color:var(--tk-string)">"card"</span><span style="color:var(--tk-punct)">&gt;</span><span style="color:var(--tk-number)">42</span><span style="color:var(--tk-punct)">&lt;/</span><span style="color:var(--tk-tag)">div</span><span style="color:var(--tk-punct)">&gt;</span></div></div>`;
  }

  el.querySelector('.set-nav').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sec]');
    if (b) { section = b.dataset.sec; query = ''; el.querySelector('.set-search').value = ''; render(); }
    if (e.target.closest('[data-reset]') && confirm('API キー以外の設定をすべて初期値に戻しますか？')) { settings.reset(); render(); app.toast('初期値に戻しました'); }
  });
  el.querySelector('.set-search').addEventListener('input', (e) => { query = e.target.value.trim(); render(); });

  body.addEventListener('click', async (e) => {
    const so = e.target.closest('[data-stor]');
    if (so) {
      const k = so.dataset.stor;
      const msg = { llm: 'ローカル Codepilot のモデルを削除しますか？', emb: 'ローカル AI 検索モデルを削除しますか？', allai: 'ダウンロードしたオフライン AI をすべて削除しますか？', agent: 'エージェントの履歴を削除しますか？', chats: 'Codepilot の会話履歴を削除しますか？' }[k];
      if (!confirm(msg)) return;
      so.disabled = true; so.innerHTML = '<span class="spinner"></span>';
      if (k === 'llm' || k === 'allai') { await localllm.remove(); if (settings.get('model') === localllm.MODEL_ID) settings.set('model', 'openai/gpt-oss-120b'); }
      if (k === 'emb' || k === 'allai') { await localai.remove(); settings.set('betaLocalSearch', false); }
      if (k === 'allai') { try { for (const c of await caches.keys()) if (/transformers/.test(c)) await caches.delete(c); const rt = await caches.keys(); for (const c of rt) { const ca = await caches.open(c); for (const r of await ca.keys()) if (/@huggingface\/transformers|onnxruntime/.test(r.url)) await ca.delete(r); } } catch {} }
      if (k === 'agent') localStorage.removeItem('cs.agentRuns');
      if (k === 'chats') localStorage.removeItem('cp.chats');
      await app.syncLocalAi?.();
      app.toast('削除して容量を空けました'); render(); return;
    }
    const llm = e.target.closest('[data-llm]');
    if (llm?.dataset.llm === 'get') {
      if (!navigator.onLine) { app.toast('ダウンロードにはインターネット接続が必要です', 'error'); return; }
      llm.disabled = true; llm.innerHTML = '<span class="spinner"></span> 準備中…';
      const bar = body.querySelector('.llm-bar'); bar.hidden = false;
      try {
        await localllm.load((p) => { bar.firstElementChild.style.width = Math.round(p * 100) + '%'; llm.textContent = `ダウンロード中 ${Math.round(p * 100)}%`; });
        await app.syncLocalAi?.();
        app.toast('ローカル Codepilot の準備ができました。オフラインでも使えます');
      } catch (err) { app.toast('ダウンロードに失敗しました: ' + err.message, 'error'); }
      render(); return;
    }
    if (llm?.dataset.llm === 'use') { settings.set('model', localllm.MODEL_ID); app.toast('Codepilot のモデルを Qwen2.5 Coder 0.5B（ローカル）にしました'); return; }
    if (llm?.dataset.llm === 'remove') { await localllm.remove(); if (settings.get('model') === localllm.MODEL_ID) settings.set('model', 'openai/gpt-oss-120b'); await app.syncLocalAi?.(); app.toast('ローカル Codepilot を削除しました'); render(); return; }
    const lai = e.target.closest('[data-lai]');
    if (lai?.dataset.lai === 'get') {
      if (!navigator.onLine) { app.toast('ダウンロードにはインターネット接続が必要です', 'error'); return; }
      lai.disabled = true; lai.innerHTML = '<span class="spinner"></span> 準備中…';
      const bar = body.querySelector('.lai-bar'); bar.hidden = false;
      try {
        await localai.load((p) => { bar.firstElementChild.style.width = Math.round(p * 100) + '%'; lai.textContent = `ダウンロード中 ${Math.round(p * 100)}%`; });
        settings.set('betaLocalSearch', true);
        app.toast('ローカル AI の準備ができました。検索が賢くなります');
      } catch (err) { app.toast('ダウンロードに失敗しました: ' + err.message, 'error'); }
      render(); return;
    }
    if (lai?.dataset.lai === 'remove') { await localai.remove(); settings.set('betaLocalSearch', false); app.toast('ローカル AI を削除しました'); render(); return; }
    const seg = e.target.closest('button[data-k][data-v]');
    if (seg) {
      const s = SCHEMA.find((x) => x.key === seg.dataset.k);
      const raw = seg.dataset.v;
      const opt = s.options.find((o) => String(Array.isArray(o) ? o[0] : o) === raw);
      settings.set(s.key, Array.isArray(opt) ? opt[0] : opt);
      render();
    }
    const mc = e.target.closest('[data-model]');
    if (mc) { settings.set('model', mc.dataset.model); render(); app.toast(`モデル: ${prettyName(mc.dataset.model)}`); }
    if (e.target.closest('[data-refresh-models]')) await testKey(true);
    if (e.target.closest('[data-test]')) await testKey(false, e.target.closest('[data-test]').dataset.test);
    const dd = e.target.closest('button[data-data]');
    if (dd?.dataset.data === 'export') {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([localStorage.getItem('fude.pens') || '{}'], { type: 'application/json' }));
      a.download = `fude-pens-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    }
    if (dd?.dataset.data === 'wipe' && confirm('すべてのペンを削除します。よろしいですか？')) { localStorage.removeItem('fude.pens'); app.toast('すべてのペンを削除しました'); location.reload(); }
  });
  body.addEventListener('input', (e) => {
    const inp = e.target.closest('[data-k]'); if (!inp) return;
    const s = SCHEMA.find((x) => x.key === inp.dataset.k);
    if (inp.type === 'checkbox') settings.set(s.key, inp.checked);
    else if (inp.type === 'range') { settings.set(s.key, Number(inp.value)); inp.nextElementSibling.textContent = fmt(inp.value, s); }
    else if (inp.type === 'color') settings.set(s.key, inp.value);
    else if (inp.tagName === 'SELECT') settings.set(s.key, inp.value);
    else if (s.type === 'secret') {
      const val = inp.value.trim();
      // Gemini の AQ./AIza キーを Groq 欄に貼った場合は Gemini 欄へ移す
      if (s.key === 'groqKey' && geminiKeyKind(val) && geminiKeyKind(val) !== 'unknown') {
        settings.set('groqKey', ''); settings.set('geminiKey', val); inp.value = '';
        app.toast('Gemini のキーなので Gemini 欄に入れました'); render(); testKey(false, 'gemini'); return;
      }
      settings.set(s.key, val);
      if (s.key === 'groqKey') localStorage.removeItem('fude.liveModels');
      if (s.key === 'arenaKey') localStorage.removeItem('fude.arenaModels');
      if (s.key === 'geminiKey') { const st = body.querySelector('[data-status="gemini"]'); if (st) st.innerHTML = val ? geminiKeyNote(val) : ''; }
    }
  });
  body.addEventListener('change', async (e) => {
    if (e.target.matches('input[data-data="import"]')) {
      try {
        const data = JSON.parse(await e.target.files[0].text());
        const cur = JSON.parse(localStorage.getItem('fude.pens') || '{}');
        localStorage.setItem('fude.pens', JSON.stringify({ ...cur, ...data }));
        app.toast(`${Object.keys(data).length} 個のペンを読み込みました`); render();
      } catch { app.toast('読み込めないファイルです', 'error'); }
      return;
    }
    const inp = e.target.closest('[data-k]');
    if (inp?.type === 'color' || inp?.tagName === 'SELECT') render();
    if (inp && SCHEMA.find((x) => x.key === inp.dataset.k)?.type === 'secret' && inp.value.trim()) testKey(false, inp.dataset.k.replace('Key', ''));
  });

  async function testKey(isRefresh, prov = 'groq') {
    if (prov === 'gemini') return testGeminiKey();
    if (prov === 'arena') return testArenaKey();
    const st = body.querySelector('[data-status="groq"]');
    if (st) st.innerHTML = '<span class="spinner"></span> 確認中…';
    try {
      const ids = await refreshModels();
      const chat = ids.filter((id) => !/(whisper|orpheus|guard-2)/.test(id)).length;
      app.toast(`接続OK。使えるモデル ${chat} 個を確認しました`);
      if (!ids.includes(settings.get('model'))) {
        const pick = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'llama-3.3-70b-versatile'].find((m) => ids.includes(m));
        if (pick) settings.set('model', pick);
      }
      if (!isRefresh && section !== 'ai') section = 'ai';
      render();
      const st2 = body.querySelector('[data-status="groq"]');
      if (st2) st2.innerHTML = `<span class="ok-dot"></span> 接続できました（${chat} モデル利用可）`;
    } catch (err) {
      const st2 = body.querySelector('[data-status="groq"]');
      if (st2) st2.innerHTML = `<span class="err-dot"></span> ${escapeHtml(err.message)}`;
      else app.toast(err.message, 'error');
    }
  }

  function geminiKeyNote(v) {
    const k = geminiKeyKind(v);
    if (k === 'AQ') return '保存済み（AQ. 認証キー）';
    if (k === 'AIza') return '保存済み（旧形式 AIza キー。今後は AQ. キー推奨）';
    return '<span class="err-dot"></span> 形式が違うようです。AI Studio のキーは「AQ.」で始まります';
  }

  async function testArenaKey() {
    const st = body.querySelector('[data-status="arena"]');
    if (st) st.innerHTML = '<span class="spinner"></span> 確認中…';
    try {
      const ids = await refreshArenaModels();
      app.toast(`Arena に接続できました（${ids.length} モデル）`);
      if (!settings.get('groqKey') && !settings.get('geminiKey')) settings.set('model', 'arena:coding-router-preview');
      section = 'ai'; render();
      const st2 = body.querySelector('[data-status="arena"]');
      if (st2) st2.innerHTML = `<span class="ok-dot"></span> 接続できました（${ids.length} モデル利用可）`;
    } catch (err) {
      const st2 = body.querySelector('[data-status="arena"]');
      if (st2) st2.innerHTML = `<span class="err-dot"></span> ${escapeHtml(err.message)}`;
      else app.toast(err.message, 'error');
    }
  }

  async function testGeminiKey() {
    const st = body.querySelector('[data-status="gemini"]');
    if (st) st.innerHTML = '<span class="spinner"></span> 確認中…';
    try {
      const ids = await testGemini();
      app.toast('Gemini に接続できました');
      if (providerOf(settings.get('model')) === 'groq' && !settings.get('groqKey')) settings.set('model', 'gemini-4-neon');
      section = 'ai'; render();
      const st2 = body.querySelector('[data-status="gemini"]');
      if (st2) st2.innerHTML = `<span class="ok-dot"></span> 接続できました（${geminiKeyKind(settings.get('geminiKey')) === 'AQ' ? 'AQ. 認証キー' : 'キー'}${ids.length ? ` ・ ${ids.length} モデル` : ''}）`;
    } catch (err) {
      const st2 = body.querySelector('[data-status="gemini"]');
      if (st2) st2.innerHTML = `<span class="err-dot"></span> ${escapeHtml(err.message)}`;
      else app.toast(err.message, 'error');
    }
  }

  render();
  return el;
}
