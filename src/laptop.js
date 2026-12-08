// Laptop-focused chrome: status bar, command palette (Ctrl/⌘+K), hover tooltips with shortcut keys.
import { escapeHtml } from './preview.js';
import { modelList, prettyName, providerOf, PROVIDERS } from './ai.js';

const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const kbd = (s) => s.split('+').map((k) => `<kbd>${({ Ctrl: MAC ? '⌘' : 'Ctrl', Shift: MAC ? '⇧' : 'Shift', Alt: MAC ? '⌥' : 'Alt', Enter: '↵' })[k] || k}</kbd>`).join('');

export function initLaptop(app, root, { icon, settings, brandIcon }) {
  // ---------- status bar ----------
  const sb = document.createElement('footer');
  sb.className = 'statusbar';
  sb.innerHTML = `
    <div class="sb-l">
      <span class="sb-item sb-net"><i></i><span></span></span>
      <span class="sb-item sb-save"></span>
      <button class="sb-item sb-btn" data-sb-act="palette">${icon('search', 13)}<span>コマンド</span>${kbd('Esc')}</button>
    </div>
    <div class="sb-r">
      <span class="sb-item sb-pos"></span>
      <span class="sb-item sb-lang"></span>
      <button class="sb-item sb-btn sb-model ai-only" data-sb-act="model"></button>
      <button class="sb-item sb-btn" data-sb-act="layout" title="レイアウト切替"></button>
    </div>`;
  root.appendChild(sb);
  const LN = { html: 'HTML', css: 'CSS', js: 'JavaScript' };
  const $ = (s) => sb.querySelector(s);
  function update() {
    const off = !navigator.onLine;
    $('.sb-net').classList.toggle('off', off);
    $('.sb-net span').textContent = off ? 'オフライン' : 'オンライン';
    const dirty = root.querySelector('.saved-dot')?.classList.contains('dirty');
    $('.sb-save').textContent = dirty ? '未保存' : '保存済み';
    $('.sb-save').classList.toggle('dirty', !!dirty);
    const lang = app.lastFocused || app.activeTab || 'html';
    const v = app.editors?.[lang];
    if (v) {
      const sel = v.state.selection.main, line = v.state.doc.lineAt(sel.head);
      const n = Math.abs(sel.to - sel.from);
      $('.sb-pos').textContent = `${line.number} 行, ${sel.head - line.from + 1} 列${n ? `（${n} 文字選択）` : ''}`;
    }
    $('.sb-lang').textContent = LN[lang] || '';
    const m = settings.get('model');
    $('.sb-model').innerHTML = `${brandIcon(providerOf(m), 12)}<span>${escapeHtml(prettyName(m))}</span>`;
    $('[data-sb-act="layout"]').innerHTML = `${icon({ top: 'layoutTop', left: 'layoutLeft', right: 'layoutRight' }[settings.get('layout')] || 'layoutTop', 13)}<span>${{ top: '上下', left: '左右', right: '右左' }[settings.get('layout')] || ''}</span>`;
  }
  let raf = 0; const soon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; update(); }); };
  document.addEventListener('selectionchange', soon);
  root.addEventListener('keyup', soon); root.addEventListener('pointerup', soon); root.addEventListener('focusin', soon);
  addEventListener('online', soon); addEventListener('offline', soon);
  settings.on(soon);
  new MutationObserver(soon).observe(root.querySelector('.saved-dot'), { attributes: true });
  sb.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sb-act]'); if (!b) return;
    const a = b.dataset.sbAct;
    if (a === 'palette') openPalette();
    if (a === 'model') openPalette('model');
    if (a === 'layout') { const o = ['top', 'left', 'right']; settings.set('layout', o[(o.indexOf(settings.get('layout')) + 1) % 3]); }
  });
  update();

  // ---------- command palette ----------
  const click = (act) => () => root.querySelector(`[data-act="${act}"]`)?.click();
  const COMMANDS = () => [
    { id: 'home', label: 'ホームへ', icon: 'grid', keys: 'Ctrl+Shift+H', run: () => app.studio?.show('home') },
    { id: 'm-code', label: 'コード（ペン）モード', icon: 'grid', run: () => app.studio?.show('code') },
    { id: 'm-project', label: 'プロジェクトモード', icon: 'folder', run: () => app.studio?.show('project') },
    { id: 'm-docs', label: 'ドキュメントモード', icon: 'edit', run: () => app.studio?.show('docs') },
    { id: 'm-notes', label: 'ノートモード', icon: 'bookmark', run: () => app.studio?.show('notes') },
    { id: 'm-phone', label: 'スマホ（Android をエージェントで操作）', icon: 'mobile', run: () => app.studio?.show('phone') },
    { id: 'm-agent', label: 'エージェントモード', icon: 'spark', ai: true, run: () => app.studio?.show('agent') },
    { id: 'run', label: '実行', icon: 'play', keys: 'Ctrl+Enter', run: click('run') },
    { id: 'save', label: '保存', icon: 'save', keys: 'Ctrl+S', run: click('save') },
    { id: 'share', label: '公開リンクを作る', icon: 'share', run: click('share') },
    { id: 'new', label: '新しいペン', icon: 'plus', run: click('new') },
    { id: 'pens', label: 'マイペンを開く', icon: 'folder', run: click('pens') },
    { id: 'pilot', label: 'AI アシスタントを開く / 閉じる', icon: 'pilot', keys: 'Ctrl+I', ai: true, run: click('pilot') },
    { id: 'trace', label: 'トレースモードを始める', icon: 'trace', run: click('trace') },
    { id: 'traces', label: '保存したトレースを開く', icon: 'bookmark', run: () => app.trace.openSaved() },
    { id: 'model', label: 'モデルを切り替える…', icon: 'model', ai: true, run: () => openPalette('model') },
    { id: 'preview', label: 'プレビューを表示 / 隠す', icon: 'eye', keys: 'Ctrl+Shift+P', run: click('preview') },
    { id: 'focus', label: '集中モード', icon: 'fullscreen', keys: 'Ctrl+Shift+F', run: () => app.setFocus(app.focusLang ? null : (app.lastFocused || app.activeTab || 'html')) },
    { id: 'layout', label: 'レイアウトを切り替える', icon: 'layoutTop', run: () => { const o = ['top', 'left', 'right']; settings.set('layout', o[(o.indexOf(settings.get('layout')) + 1) % 3]); } },
    { id: 'console', label: 'コンソールを表示 / 隠す', icon: 'terminal', run: () => settings.set('showConsole', !settings.get('showConsole')) },
    { id: 'format', label: 'コードを整形', icon: 'format', run: () => app.formatEditor?.(app.lastFocused || app.activeTab || 'html') },
    { id: 'theme', label: 'テーマを切り替える（ライト / ダーク / 自動）', icon: 'moon', run: click('theme') },
    { id: 'settings', label: '設定', icon: 'settings', keys: 'Ctrl+,', run: click('settings') },
    ...['html', 'css', 'js'].map((l, i) => ({ id: 'tab-' + l, label: `${LN[l]} エディターへ移動`, icon: 'edit', keys: `Alt+${i + 1}`, run: () => { app.setActiveTab(l); app.editors[l].focus(); } })),
  ].filter((c) => !(c.ai && !navigator.onLine));

  function extraItems() {
    const pens = (app.listPens?.() || []).slice(0, 60).map((p) => ({ id: 'pen-' + p.id, label: p.title || '無題のペン', sub: 'ペン ・ ' + new Date(p.updated).toLocaleDateString('ja-JP'), icon: 'folder', group: 'pen',
      text: `${p.title} ${(p.html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 160)}`, run: () => app.openPen(p.id) }));
    const traces = (app.trace?.list?.() || []).map((t) => ({ id: 'tr-' + t.id, label: t.prompt, sub: '保存したトレース', icon: 'bookmark', group: 'trace', text: 'トレース ' + t.prompt, run: () => app.trace.resumeById(t.id) }));
    return [...traces, ...pens];
  }
  const smart = () => settings.get('betaLocalSearch') && app.beta?.features?.includes('localAiSearch');

  function modelItems() {
    return modelList().filter((m) => m.available !== false && settings.get(PROVIDERS[m.provider || 'groq'].key))
      .map((m) => ({ id: m.id, label: m.name, sub: PROVIDERS[m.provider || 'groq'].label + (m.note ? ' ・ ' + m.note : ''), brand: m.provider || 'groq', on: m.id === settings.get('model'), run: () => { settings.set('model', m.id); app.toast?.(`モデル: ${m.name}`); } }));
  }

  let pal = null;
  function openPalette(mode = 'cmd') {
    pal?.remove();
    const items = mode === 'model' ? modelItems() : [...COMMANDS(), ...extraItems()];
    let scores = null, ranking = 0;
    pal = document.createElement('div');
    pal.className = 'palette-wrap';
    pal.innerHTML = `<div class="palette" role="dialog" aria-label="コマンド">
      <div class="pal-in">${icon(mode === 'model' ? 'model' : 'search', 16)}<input placeholder="${mode === 'model' ? 'モデルを検索…' : 'コマンドを検索…'}" spellcheck="false" aria-label="検索">${kbd('Esc')}</div>
      <div class="pal-list" role="listbox"></div>${mode !== 'model' && smart() ? `<div class="pal-foot">${icon('spark', 12)}<span>ローカル AI 検索（ベータ）</span></div>` : ''}</div>`;
    document.body.appendChild(pal);
    const inp = pal.querySelector('input'), listEl = pal.querySelector('.pal-list');
    let shown = items, idx = 0;
    const norm = (s) => s.toLowerCase().replace(/\s+/g, '');
    function render() {
      const q = norm(inp.value);
      const hit = (c) => !q || norm(c.label + (c.sub || '') + c.id).includes(q);
      if (!q) shown = items.filter((c) => !c.group).concat(items.filter((c) => c.group === 'trace').slice(0, 3), items.filter((c) => c.group === 'pen').slice(0, 3));
      else if (scores) shown = items.map((c, i) => [c, (hit(c) ? 1 : 0) + scores[i]]).filter(([c, s]) => hit(c) || s > 0.82).sort((a, b) => b[1] - a[1]).map(([c]) => c).slice(0, 30);
      else shown = items.filter(hit);
      idx = Math.min(idx, Math.max(0, shown.length - 1));
      listEl.innerHTML = shown.length ? shown.map((c, i) => `<button class="pal-item ${i === idx ? 'sel' : ''} ${c.on ? 'on' : ''}" data-i="${i}" role="option">
        <span class="pi-ico">${c.brand ? brandIcon(c.brand, 15) : icon(c.icon, 15)}</span><span class="pi-label">${escapeHtml(c.label)}${c.sub ? `<small>${escapeHtml(c.sub)}</small>` : ''}</span>
        ${c.on ? `<span class="pi-on">${icon('check', 14)}</span>` : ''}${c.keys ? `<span class="pi-keys">${kbd(c.keys)}</span>` : ''}</button>`).join('')
        : `<div class="pal-empty">${mode === 'model' ? '使えるモデルがありません。設定 → AI でキーを登録してください' : '見つかりません'}</div>`;
      listEl.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
    }
    const close = () => { pal?.classList.add('out'); const p = pal; pal = null; setTimeout(() => p?.remove(), 140); };
    const go = (i) => { const c = shown[i]; if (!c) return; close(); setTimeout(c.run, 10); };
    inp.addEventListener('input', () => {
      idx = 0; scores = null; render();
      const q = inp.value.trim();
      if (mode === 'model' || !smart() || q.length < 2) return;
      const my = ++ranking;
      clearTimeout(pal._t);
      pal._t = setTimeout(async () => {
        pal?.classList.add('thinking');
        try {
          const { rank } = await import('./localai.js');
          const s = await rank(q, items.map((c) => c.text || `${c.label} ${c.sub || ''}`));
          if (my === ranking && pal) { scores = s; render(); }
        } catch (e) { console.warn('local ai', e); }
        pal?.classList.remove('thinking');
      }, 160);
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); idx = (idx + 1) % Math.max(1, shown.length); render(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); idx = (idx - 1 + shown.length) % Math.max(1, shown.length); render(); }
      else if (e.key === 'Enter') { e.preventDefault(); go(idx); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    listEl.addEventListener('pointermove', (e) => { const b = e.target.closest('[data-i]'); if (b && +b.dataset.i !== idx) { idx = +b.dataset.i; listEl.querySelectorAll('.pal-item').forEach((x, i) => x.classList.toggle('sel', i === idx)); } });
    listEl.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) go(+b.dataset.i); });
    pal.addEventListener('pointerdown', (e) => { if (e.target === pal) close(); });
    render(); inp.focus();
  }
  app.openPalette = openPalette;

  addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); pal ? pal.querySelector('input').focus() : openPalette(); }
    if (e.key === 'Escape' && !mod && !e.shiftKey && !e.altKey && !pal && escFree(e)) { e.preventDefault(); openPalette(); return; }
    if (e.altKey && !mod && ['1', '2', '3'].includes(e.key)) { e.preventDefault(); const l = ['html', 'css', 'js'][+e.key - 1]; app.setActiveTab(l); app.editors[l].focus(); }
  }, true);
  // Esc opens the palette only when nothing else wants it (dialogs, menus, autocomplete, focus mode, Vim)
  function escFree(e) {
    if (e.defaultPrevented || app.focusLang || settings.get('keymap') === 'vim') return false;
    if (document.querySelector('.modal-wrap, .model-menu, .cm-tooltip-autocomplete, .cm-panel.cm-search')) return false;
    const b = document.querySelector('.sel-bubble'); if (b && !b.hidden) return false;
    return true;
  }

  // ---------- hover tooltips (title → styled tip with shortcut keys) ----------
  const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; document.body.appendChild(tip);
  let timer = 0, cur = null;
  const hide = () => { clearTimeout(timer); tip.hidden = true; tip.classList.remove('in'); cur = null; };
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    let t = e.target.closest('[title],[data-tip]');
    if (!t || !t.closest('.topbar,.statusbar,.pv-bar,.tr-head,.pane-head,.pl-head,.console-head')) return;
    if (t.title) { t.dataset.tip = t.title; t.removeAttribute('title'); }
    if (t === cur) return;
    hide(); cur = t;
    timer = setTimeout(() => {
      if (!cur?.isConnected) return;
      const m = cur.dataset.tip.match(/^(.*?)\s*\((Ctrl[^)]*|Alt[^)]*)\)\s*$/);
      tip.innerHTML = m ? `${escapeHtml(m[1])}<span>${kbd(m[2])}</span>` : escapeHtml(cur.dataset.tip);
      tip.hidden = false;
      const r = cur.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
      const below = r.bottom + h + 10 < innerHeight;
      tip.style.left = Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2)) + 'px';
      tip.style.top = (below ? r.bottom + 8 : r.top - h - 8) + 'px';
      requestAnimationFrame(() => tip.classList.add('in'));
    }, 450);
  });
  document.addEventListener('pointerout', (e) => { if (cur && !cur.contains(e.relatedTarget)) hide(); });
  document.addEventListener('pointerdown', hide, true);
  addEventListener('blur', hide);

  return { update };
}
