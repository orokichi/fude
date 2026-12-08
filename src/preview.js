// Builds the sandboxed document for the preview iframe
export const HOOK = `<script>(function(){
var send=function(type,args){try{parent.postMessage({__fude:1,type:type,args:args.map(function(a){
 try{if(a instanceof Error)return a.name+': '+a.message;if(typeof a==='object'&&a!==null){if(a instanceof Element)return a.outerHTML.slice(0,300);return JSON.stringify(a,null,2)}return String(a)}catch(e){return String(a)}})},'*')}catch(e){}};
['log','info','warn','error','debug'].forEach(function(k){var o=console[k];console[k]=function(){send(k,[].slice.call(arguments));o&&o.apply(console,arguments)}});
console.clear=function(){parent.postMessage({__fude:1,type:'clear',args:[]},'*')};
window.addEventListener('error',function(e){send('error',[(e.message||'Error')+(e.lineno?'  (JS '+e.lineno+'行目)':'')])});
window.addEventListener('unhandledrejection',function(e){send('error',['Unhandled Promise: '+(e.reason&&e.reason.message||e.reason)])});
window.addEventListener('message',function(e){if(e.data&&e.data.__fudeEval){try{var r=(0,eval)(e.data.code);send('result',[r])}catch(err){send('error',[err.name+': '+err.message])}}});
window.addEventListener('load',function(){parent.postMessage({__fude:1,type:'loaded',args:[]},'*')});
})();<\/script>`;

export function buildDocument({ html = '', css = '', js = '' }, { hook = true, title = 'Code Studio Pen' } = {}) {
  const hasHtmlTag = /<html[\s>]/i.test(html);
  const style = `<style>\n${css}\n</style>`;
  const script = `<script>\n${js.replace(/<\/script>/gi, '<\\/script>')}\n<\/script>`;
  if (hasHtmlTag) {
    let doc = html;
    doc = /<\/head>/i.test(doc) ? doc.replace(/<\/head>/i, `${hook ? HOOK : ''}${style}</head>`) : doc.replace(/<html[^>]*>/i, (m) => `${m}<head>${hook ? HOOK : ''}${style}</head>`);
    doc = /<\/body>/i.test(doc) ? doc.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${script}</body>`) : doc + script;
    return doc;
  }
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title>${hook ? HOOK : ''}${style}</head><body>\n${html}\n${script}</body></html>`;
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const DEVICES = [
  { id: 'auto', label: '自動', icon: 'fit' },
  { id: 'desktop', label: 'デスクトップ', icon: 'desktop', w: 1280, h: 800 },
  { id: 'tablet', label: 'タブレット', icon: 'tablet', w: 820, h: 1180 },
  { id: 'mobile', label: 'スマホ', icon: 'mobile', w: 390, h: 844 },
];
