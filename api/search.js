// Web search for the Deep Research agent (no key needed). Bing RSS, DuckDuckGo HTML as fallback.
import { userFrom } from './_lib/session.js';
export const config = { runtime: 'edge' };
const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Mobile Safari/537.36';
const dec = (s) => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/<[^>]+>/g, '').trim();
async function bing(q, n) {
  const r = await fetch(`https://www.bing.com/search?format=rss&setlang=ja&cc=JP&count=${n}&q=${encodeURIComponent(q)}`, { headers: { 'User-Agent': UA } });
  const x = await r.text();
  return [...x.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => ({
    title: dec((m[1].match(/<title>([\s\S]*?)<\/title>/) || [])[1] || ''),
    url: dec((m[1].match(/<link>([\s\S]*?)<\/link>/) || [])[1] || ''),
    snippet: dec((m[1].match(/<description>([\s\S]*?)<\/description>/) || [])[1] || ''),
  })).filter((r) => r.url.startsWith('http'));
}
async function ddg(q) {
  const r = await fetch('https://html.duckduckgo.com/html/?kl=jp-jp&q=' + encodeURIComponent(q), { headers: { 'User-Agent': UA } });
  const h = await r.text();
  return [...h.matchAll(/class="result__a" href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => {
    let url = dec(m[1]); const u = url.match(/uddg=([^&]+)/); if (u) url = decodeURIComponent(u[1]);
    return { title: dec(m[2]), url, snippet: dec(m[3]) };
  });
}
export default async function handler(req) {
  if (!(await userFrom(req))) return Response.json({ error: 'GitHub でログインしてください' }, { status: 401 });
  const u = new URL(req.url); const q = (u.searchParams.get('q') || '').slice(0, 200); const n = Math.min(10, +u.searchParams.get('n') || 8);
  if (!q) return Response.json({ results: [] });
  let results = [];
  try { results = await bing(q, n); } catch {}
  if (!results.length) { try { results = await ddg(q); } catch {} }
  return Response.json({ query: q, results: results.slice(0, n) }, { headers: { 'Cache-Control': 'no-store' } });
}
