// Deep Research: AI writes queries → web search → read pages → synthesize a cited Markdown report.
import { ask } from './ai-util.js';

async function getJson(url, signal) {
  const r = await fetch(url, { signal, credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
export const webSearch = (q, signal, n = 8) => getJson(`/api/search?n=${n}&q=${encodeURIComponent(q)}`, signal).then((j) => j.results || []);
export const fetchPage = (url, signal) => getJson(`/api/fetch?url=${encodeURIComponent(url)}`, signal);

function json(text) { const s = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1); return JSON.parse(s); }
async function pool(items, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]).catch((e) => ({ error: e.message })); } })); return out; }

/**
 * @returns {Promise<{title:string, report:string, sources:{n:number,title:string,url:string}[]}>}
 */
export async function deepResearch(app, question, { depth = 'standard', signal, onProgress = () => {} } = {}) {
  const rounds = depth === 'deep' ? 2 : 1;
  const perRound = depth === 'quick' ? 4 : 7;
  const sources = []; const seen = new Set(); let notes = '';
  let queries = [];
  for (let round = 0; round < rounds; round++) {
    onProgress({ stage: 'plan', round });
    const plan = await ask(app, [
      { role: 'system', content: 'あなたは調査の計画担当です。JSON だけを返します。' },
      { role: 'user', content: `調査テーマ: ${question}\n${round ? `これまでに分かったこと（要約）:\n${notes.slice(0, 4000)}\n足りない観点を埋める` : '多角的に調べるための'}Web 検索クエリを ${round ? 3 : 4} 個、日本語と英語を混ぜて作ってください。既出: ${queries.join(' / ') || 'なし'}\n形式: {"title":"レポートの短いタイトル","queries":["..."]}` },
    ], { signal, json: true, temperature: 0.3 });
    let p; try { p = json(plan); } catch { p = { queries: [question] }; }
    const qs = (p.queries || [question]).slice(0, 5); queries.push(...qs);
    if (!round && p.title) sources.title = p.title;
    onProgress({ stage: 'search', queries: qs });
    const hits = (await pool(qs, 3, (q) => webSearch(q, signal, 6))).flat().filter((h) => h && h.url && !h.error);
    const pick = [];
    for (const h of hits) { const key = h.url.replace(/[#?].*$/, ''); if (seen.has(key) || /\.(pdf|zip|mp4)$/i.test(key)) continue; seen.add(key); pick.push(h); if (pick.length >= perRound) break; }
    onProgress({ stage: 'read', urls: pick.map((h) => h.url) });
    const pages = await pool(pick, 4, (h) => fetchPage(h.url, signal));
    pick.forEach((h, i) => {
      const pg = pages[i] || {};
      const text = (pg.text || '').trim();
      sources.push({ n: sources.length + 1, title: pg.title || h.title || h.url, url: pg.url || h.url, text: text.length > 200 ? text.slice(0, 5000) : h.snippet || '' });
    });
    notes = sources.map((s) => `[${s.n}] ${s.title}: ${s.text.slice(0, 300)}`).join('\n');
  }
  if (!sources.length) throw new Error('検索結果が得られませんでした');
  onProgress({ stage: 'write', count: sources.length });
  const ctx = sources.map((s) => `### [${s.n}] ${s.title}\nURL: ${s.url}\n${s.text}`).join('\n\n').slice(0, 60000);
  const report = await ask(app, [
    { role: 'system', content: 'あなたはリサーチアナリストです。与えられた資料だけを根拠に、日本語で正確な調査レポートを Markdown で書きます。主張には必ず [番号] で出典を付け、資料にないことは書かず、情報が食い違う場合は比較して示します。' },
    { role: 'user', content: `調査テーマ: ${question}\n\n資料:\n${ctx}\n\n次の構成でレポートを書いてください:\n# タイトル\n## 要約（3〜5 行）\n## 詳細（観点ごとに見出し）\n## 比較（表が有効なら Markdown の表）\n## 結論・おすすめ\n## 出典（[番号] タイトル — URL の一覧）` },
  ], { signal, temperature: 0.2 });
  let body = report.replace(/^```(?:markdown|md)?\n?|```\s*$/g, '').trim();
  if (!/##\s*出典/.test(body)) body += '\n\n## 出典\n' + sources.map((s) => `${s.n}. [${s.title}](${s.url})`).join('\n');
  const title = (body.match(/^#\s+(.+)$/m) || [])[1] || sources.title || question.slice(0, 40);
  return { title, report: body + '\n', sources: sources.map(({ n, title, url }) => ({ n, title, url })) };
}
