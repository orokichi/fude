// Fetch a public web page and return readable text (Deep Research).
import { userFrom } from './_lib/session.js';
export const config = { runtime: 'edge' };
const PRIVATE = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[?::1|\[?f[cd])/i;
export default async function handler(req) {
  if (!(await userFrom(req))) return Response.json({ error: 'GitHub でログインしてください' }, { status: 401 });
  let target;
  try { target = new URL(new URL(req.url).searchParams.get('url')); } catch { return Response.json({ error: 'bad url' }, { status: 400 }); }
  if (!/^https?:$/.test(target.protocol) || PRIVATE.test(target.hostname)) return Response.json({ error: 'blocked' }, { status: 400 });
  try {
    const r = await fetch(target, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CodeStudioResearch/1.0)', Accept: 'text/html,text/plain,*/*', 'Accept-Language': 'ja,en;q=0.8' }, redirect: 'follow', signal: AbortSignal.timeout(12000) });
    const type = r.headers.get('content-type') || '';
    if (!/text|html|json|xml/.test(type)) return Response.json({ url: target.href, title: '', text: `(${type} は読めません)` });
    let h = (await r.text()).slice(0, 1_500_000);
    const title = ((h.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').trim();
    h = h.replace(/<(script|style|noscript|svg|nav|footer|header|aside|form|iframe)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\/(p|div|li|h[1-6]|tr|br|section|article)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
    return Response.json({ url: r.url || target.href, status: r.status, title, text: h.slice(0, 14000) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) { return Response.json({ url: target.href, error: String(e.message || e) }, { status: 502 }); }
}
