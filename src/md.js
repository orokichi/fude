import { escapeHtml } from './preview.js';

// Tiny markdown renderer for Codepilot messages
export function renderMarkdown(src, { blockActions = true } = {}) {
  const parts = [];
  const re = /```([a-zA-Z0-9_-]*)[^\n]*\n([\s\S]*?)(```|$)/g;
  let last = 0, m, i = 0;
  while ((m = re.exec(src))) {
    parts.push(inline(src.slice(last, m.index)));
    const lang = (m[1] || 'code').toLowerCase();
    parts.push(`<div class="md-code" data-idx="${i++}"><div class="md-code-head"><span>${escapeHtml(lang)}</span>${blockActions ? `<span class="md-code-actions"><button data-act="copy">コピー</button><button data-act="insert">カーソル位置に挿入</button><button data-act="apply">ファイルに適用</button></span>` : ''}</div><pre><code>${escapeHtml(m[2])}</code></pre></div>`);
    last = re.lastIndex;
    if (m[3] !== '```') { last = src.length; break; }
  }
  parts.push(inline(src.slice(last)));
  return parts.join('');
}

function inline(text) {
  if (!text.trim()) return '';
  const lines = escapeHtml(text).split('\n');
  let out = '', list = null;
  const flush = () => { if (list) { out += `</${list}>`; list = null; } };
  for (const raw of lines) {
    let l = raw
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    let mm;
    if ((mm = l.match(/^#{1,4}\s+(.*)/))) { flush(); out += `<h4>${mm[1]}</h4>`; continue; }
    if ((mm = l.match(/^\s*[-*・]\s+(.*)/))) { if (list !== 'ul') { flush(); out += '<ul>'; list = 'ul'; } out += `<li>${mm[1]}</li>`; continue; }
    if ((mm = l.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { flush(); out += '<ol>'; list = 'ol'; } out += `<li>${mm[1]}</li>`; continue; }
    flush();
    if (l.trim()) out += `<p>${l}</p>`;
  }
  flush();
  return out;
}
