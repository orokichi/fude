// Extra autocomplete sources on top of CodeMirror's built-in HTML/CSS/JS completion.
import { snippetCompletion as s, completeFromList } from '@codemirror/autocomplete';
import { htmlLanguage } from '@codemirror/lang-html';
import { cssLanguage } from '@codemirror/lang-css';
import { javascriptLanguage, scopeCompletionSource } from '@codemirror/lang-javascript';
import { syntaxTree } from '@codemirror/language';

// ---- HTML: タグ名を "<" なしで打っても候補が出る ----
const BLOCK = ['div', 'section', 'main', 'header', 'footer', 'nav', 'article', 'aside', 'ul', 'ol', 'form', 'table', 'figure'];
const INLINE = ['h1', 'h2', 'h3', 'h4', 'p', 'span', 'a', 'button', 'li', 'label', 'strong', 'em', 'small', 'code', 'td', 'th', 'tr', 'option', 'textarea', 'select', 'title', 'figcaption'];
const htmlSnips = [
  s('<!DOCTYPE html>\n<html lang="ja">\n<head>\n  <meta charset="UTF-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1.0">\n  <title>${タイトル}</title>\n</head>\n<body>\n  ${}\n</body>\n</html>', { label: '!', detail: 'HTML の雛形', type: 'keyword', boost: 10 }),
  s('<!DOCTYPE html>\n<html lang="ja">\n<head>\n  <meta charset="UTF-8">\n  <title>${タイトル}</title>\n</head>\n<body>\n  ${}\n</body>\n</html>', { label: 'html:5', detail: 'HTML の雛形', type: 'keyword' }),
  ...BLOCK.map((t) => s(`<${t}>\n  \${}\n</${t}>`, { label: t, detail: `<${t}>`, type: 'type' })),
  ...INLINE.map((t) => s(`<${t}>\${}</${t}>`, { label: t, detail: `<${t}>`, type: 'type' })),
  s('<a href="${#}">${リンク}</a>', { label: 'a:link', detail: 'リンク', type: 'type' }),
  s('<img src="${}" alt="${}">', { label: 'img', detail: '<img>', type: 'type' }),
  s('<input type="${text}" placeholder="${}">', { label: 'input', detail: '<input>', type: 'type' }),
  s('<br>', { label: 'br', detail: '改行', type: 'type' }),
  s('<link rel="stylesheet" href="${style.css}">', { label: 'link:css', detail: 'CSS 読み込み', type: 'type' }),
  s('<script src="${}"></script>', { label: 'script:src', detail: 'JS 読み込み', type: 'type' }),
];
function htmlText(ctx) {
  const node = syntaxTree(ctx.state).resolveInner(ctx.pos, -1);
  if (/Tag|Attribute|AttributeValue|TagName/.test(node.name) && node.name !== 'Text') {
    // inside a tag → leave it to the built-in source
    let n = node; while (n) { if (/^(OpenTag|SelfClosingTag|CloseTag)$/.test(n.name)) return null; n = n.parent; }
  }
  const w = ctx.matchBefore(/[!\w:]+/);
  if (!w || (w.from === w.to && !ctx.explicit)) return null;
  const before = ctx.state.sliceDoc(w.from - 1, w.from);
  if (before === '<' || before === '/') return null;
  return { from: w.from, options: htmlSnips, validFor: /^[!\w:]*$/ };
}

// ---- CSS: よく使う組み合わせ ----
const cssSnips = [
  s('display: flex;\njustify-content: ${center};\nalign-items: ${center};', { label: 'flex-center', detail: '中央寄せ (flex)', type: 'keyword' }),
  s('display: grid;\nplace-items: center;', { label: 'grid-center', detail: '中央寄せ (grid)', type: 'keyword' }),
  s('display: grid;\ngrid-template-columns: repeat(${3}, 1fr);\ngap: ${16px};', { label: 'grid-cols', detail: 'グリッド列', type: 'keyword' }),
  s('@media (max-width: ${600px}) {\n  ${}\n}', { label: '@media', detail: 'レスポンシブ', type: 'keyword' }),
  s('transition: ${all} ${0.2s} ease;', { label: 'transition', detail: 'アニメーション', type: 'keyword' }),
  s('@keyframes ${name} {\n  from { ${} }\n  to { }\n}', { label: '@keyframes', detail: 'キーフレーム', type: 'keyword' }),
  s('box-shadow: 0 ${4px} ${12px} rgb(0 0 0 / .15);', { label: 'shadow', detail: '影', type: 'keyword' }),
];
const cssSource = completeFromList(cssSnips);

// ---- JS: DOM・よく使う API ----
const jsSnips = [
  s('console.log(${});', { label: 'log', detail: 'console.log', type: 'function', boost: 5 }),
  s('console.log(${})', { label: 'console.log', detail: 'ログ出力', type: 'function' }),
  s("document.querySelector('${}')", { label: 'querySelector', detail: '要素を1つ取得', type: 'function' }),
  s("document.querySelectorAll('${}')", { label: 'querySelectorAll', detail: '要素をすべて取得', type: 'function' }),
  s("document.getElementById('${}')", { label: 'getElementById', detail: 'id で取得', type: 'function' }),
  s("document.createElement('${div}')", { label: 'createElement', detail: '要素を作成', type: 'function' }),
  s("addEventListener('${click}', (${e}) => {\n  ${}\n});", { label: 'addEventListener', detail: 'イベント', type: 'method' }),
  s('setTimeout(() => {\n  ${}\n}, ${1000});', { label: 'setTimeout', detail: 'タイマー', type: 'function' }),
  s('setInterval(() => {\n  ${}\n}, ${1000});', { label: 'setInterval', detail: '繰り返し', type: 'function' }),
  s("const ${res} = await fetch('${url}');\nconst ${data} = await ${res}.json();", { label: 'fetch', detail: 'データ取得', type: 'function' }),
  s('function ${name}(${}) {\n  ${}\n}', { label: 'function', detail: '関数', type: 'keyword' }),
  s('const ${name} = (${}) => {\n  ${}\n};', { label: 'arrow', detail: 'アロー関数', type: 'keyword' }),
  s('for (let ${i} = 0; ${i} < ${n}; ${i}++) {\n  ${}\n}', { label: 'for', detail: 'ループ', type: 'keyword' }),
  s('for (const ${item} of ${list}) {\n  ${}\n}', { label: 'forof', detail: 'for...of', type: 'keyword' }),
  s('if (${}) {\n  ${}\n}', { label: 'if', detail: '条件分岐', type: 'keyword' }),
  s('if (${}) {\n  ${}\n} else {\n  ${}\n}', { label: 'ifelse', detail: 'if / else', type: 'keyword' }),
  s('localStorage.setItem(${key}, ${value});', { label: 'localStorage.setItem', detail: '保存', type: 'function' }),
  s('localStorage.getItem(${key})', { label: 'localStorage.getItem', detail: '読み込み', type: 'function' }),
  ...['textContent', 'innerHTML', 'classList', 'style', 'value', 'dataset', 'appendChild', 'remove', 'forEach', 'map', 'filter', 'length', 'push', 'Math.random()', 'Math.floor', 'JSON.stringify', 'JSON.parse']
    .map((label) => ({ label, type: 'property' })),
];
function jsSource(ctx) {
  const node = syntaxTree(ctx.state).resolveInner(ctx.pos, -1);
  if (/String|Comment|Template/.test(node.name)) return null;
  const w = ctx.matchBefore(/[\w.$]+/);
  if (!w || (w.from === w.to && !ctx.explicit)) return null;
  const dot = w.text.lastIndexOf('.');
  const from = dot >= 0 && !jsSnips.some((o) => o.label.startsWith(w.text)) ? w.from + dot + 1 : w.from;
  return { from, options: jsSnips, validFor: /^[\w.$]*$/ };
}

export const extraCompletions = {
  html: htmlLanguage.data.of({ autocomplete: htmlText }),
  css: cssLanguage.data.of({ autocomplete: cssSource }),
  js: [javascriptLanguage.data.of({ autocomplete: jsSource }), javascriptLanguage.data.of({ autocomplete: scopeCompletionSource(globalThis) })],
};
