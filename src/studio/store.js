// Code Studio local stores (localStorage). Keys use the cs.* prefix.
export const uid = () => Math.random().toString(36).slice(2, 10);
function make(key) {
  const all = () => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; } };
  const write = (o) => { try { localStorage.setItem(key, JSON.stringify(o)); } catch (e) { alert('ブラウザの保存領域がいっぱいです: ' + e.message); } };
  return {
    all, list: () => Object.values(all()).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updated - a.updated),
    get: (id) => all()[id],
    put(item) { const o = all(); item.updated = Date.now(); o[item.id] = item; write(o); return item; },
    del(id) { const o = all(); delete o[id]; write(o); },
  };
}
export const projects = make('cs.projects');
export const docs = make('cs.docs');
export const notes = make('cs.notes');
export const runs = make('cs.agentRuns');

export function newProject(name = '新しいプロジェクト', files) {
  return projects.put({
    id: uid(), name, created: Date.now(), open: ['index.html'], active: 'index.html',
    files: files || {
      'index.html': '<!doctype html>\n<html lang="ja">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width,initial-scale=1">\n  <title>' + name + '</title>\n  <link rel="stylesheet" href="css/style.css">\n</head>\n<body>\n  <main>\n    <h1>' + name + '</h1>\n    <p>Code Studio で作りましょう。</p>\n  </main>\n  <script src="js/main.js"></script>\n</body>\n</html>\n',
      'css/style.css': 'body {\n  font-family: system-ui, sans-serif;\n  margin: 0;\n  display: grid;\n  place-items: center;\n  min-height: 100vh;\n}\n',
      'js/main.js': "console.log('こんにちは、Code Studio');\n",
      'README.md': '# ' + name + '\n\nこのプロジェクトの説明を書きましょう。\n',
    },
  });
}

/** Resolve a relative path against a file's folder. */
export function resolvePath(from, rel) {
  if (/^(https?:|data:|blob:|\/\/|#|mailto:)/i.test(rel)) return null;
  const base = rel.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const part of rel.replace(/^\//, '').split(/[?#]/)[0].split('/')) {
    if (part === '..') base.pop(); else if (part && part !== '.') base.push(part);
  }
  return base.join('/');
}

/** Turn a multi-file project into one HTML document (links, scripts, images inlined). */
export function bundle(files, entry = 'index.html', hook = '') {
  let html = files[entry];
  if (html == null) {
    const first = Object.keys(files).find((f) => f.endsWith('.html'));
    if (!first) return `<!doctype html><meta charset="utf-8"><body style="font:14px system-ui;padding:24px;color:#666">index.html がありません。HTML ファイルを作るとここに表示されます。</body>`;
    entry = first; html = files[first];
  }
  const mods = {};
  for (const [p, c] of Object.entries(files)) if (/\.m?js$/.test(p)) mods[p] = c;
  html = html.replace(/<link\b([^>]*?)href=["']([^"']+)["']([^>]*)>/gi, (m, a, href, b) => {
    if (!/stylesheet/i.test(a + b)) return m;
    const p = resolvePath(entry, href); return p && files[p] != null ? `<style data-file="${p}">\n${files[p]}\n</style>` : m;
  });
  html = html.replace(/<script\b([^>]*?)src=["']([^"']+)["']([^>]*)><\/script>/gi, (m, a, src, b) => {
    const p = resolvePath(entry, src); if (!p || files[p] == null) return m;
    const isMod = /type=["']module["']/i.test(a + b);
    const code = isMod ? rewriteImports(p, files[p], files) : files[p];
    return `<script${isMod ? ' type="module"' : ''} data-file="${p}">\n${code.replace(/<\/script>/gi, '<\\/script>')}\n<\/script>`;
  });
  html = html.replace(/(<img\b[^>]*?src=["'])([^"']+)(["'])/gi, (m, a, src, b) => {
    const p = resolvePath(entry, src); return p && files[p] != null && p.endsWith('.svg') ? a + 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(files[p]) + b : m;
  });
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + hook) : hook + html;
}
// ES modules: inline relative imports as data: URLs (one level of nesting handled recursively)
function rewriteImports(from, code, files, depth = 0) {
  if (depth > 6) return code;
  return code.replace(/(\bfrom\s*|\bimport\s*\(?\s*)(["'])(\.{1,2}\/[^"']+)\2/g, (m, pre, q, rel) => {
    const p = resolvePath(from, rel); if (!p || files[p] == null) return m;
    return pre + q + 'data:text/javascript;charset=utf-8,' + encodeURIComponent(rewriteImports(p, files[p], files, depth + 1)) + q;
  });
}

export const fmtDate = (t) => { const d = new Date(t), n = new Date(); return d.toDateString() === n.toDateString() ? d.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('ja-JP', { month: 'short', day: 'numeric' }); };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export function download(name, text, type = 'text/plain') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
