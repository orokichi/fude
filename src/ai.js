import { settings } from './settings.js';

// Curated Groq chat models (from console.groq.com/docs/models, Dec 2026)
export const CURATED = [
  { id: 'openai/gpt-oss-120b', vendor: 'OpenAI', tags: ['おすすめ', '推論', 'コード強い'], speed: 500, ctx: 131072, note: 'いちばん賢い。Codepilot の標準' },
  { id: 'openai/gpt-oss-20b', vendor: 'OpenAI', tags: ['推論', '超高速'], speed: 1000, ctx: 131072, note: '速さ重視。軽い質問に' },
  { id: 'qwen/qwen3.8-27b', vendor: 'Alibaba Cloud', tags: ['推論', '画像対応'], speed: 450, ctx: 131072, note: '丁寧な説明が得意' },
  { id: 'llama-3.3-70b-versatile', vendor: 'Meta', tags: ['汎用'], speed: 280, ctx: 131072, note: 'バランス型' },
  { id: 'llama-3.1-8b-instant', vendor: 'Meta', tags: ['軽量', '高速'], speed: 560, ctx: 131072, note: '小さく速い' },
  { id: 'minimaxai/minimax-m2.7', vendor: 'MiniMax', tags: ['長文脈'], speed: 260, ctx: 196608, note: '長いコードも読める' },
  { id: 'meta-models/muse-spark-open', vendor: 'Meta', tags: ['新しい'], speed: 350, ctx: 131072, note: '新しいオープンモデル' },
  { id: 'openai/gpt-oss-safeguard-20b', vendor: 'OpenAI', tags: ['安全'], speed: 1000, ctx: 131072, note: '安全性チェック向け' },
];

const SPECIAL = { gpt: 'GPT', oss: 'OSS', llama: 'Llama', qwen: 'Qwen', minimax: 'MiniMax', kimi: 'Kimi', mixtral: 'Mixtral', gemma: 'Gemma', deepseek: 'DeepSeek', compound: 'Compound', groq: 'Groq', ai: 'AI', instruct: 'Instruct', instant: 'Instant', versatile: 'Versatile', mini: 'Mini', safeguard: 'Safeguard', muse: 'Muse', spark: 'Spark', open: 'Open', maverick: 'Maverick', scout: 'Scout', allam: 'ALLaM' };
const NAME_OVERRIDE = { 'openai/gpt-oss-safeguard-20b': 'Safety GPT OSS 20B', 'qwen/qwen3.8-27b': 'Qwen3.8 27B', 'minimaxai/minimax-m2.7': 'MiniMax M2.7' };

/** "openai/gpt-oss-120b" -> "GPT OSS 120B" */
export function prettyName(id) {
  if (NAME_OVERRIDE[id]) return NAME_OVERRIDE[id];
  const base = id.split('/').pop();
  return base.split(/[-_]/).filter(Boolean).map((t) => {
    const low = t.toLowerCase();
    if (SPECIAL[low]) return SPECIAL[low];
    if (/^\d+(\.\d+)?[bmk]$/i.test(t)) return t.toUpperCase();
    if (/^\d+x\d+b$/i.test(t)) return t.toUpperCase();
    if (/^v\d/i.test(t)) return t.toUpperCase();
    if (/^\d/.test(t)) return t;
    const m = low.match(/^([a-z]+)(\d.*)$/);
    if (m && SPECIAL[m[1]]) return SPECIAL[m[1]] + m[2];
    return t.charAt(0).toUpperCase() + t.slice(1);
  }).join(' ');
}

const NON_CHAT = /(whisper|orpheus|tts|guard-2|prompt-guard|playai|distil)/i;

export function modelList() {
  const live = JSON.parse(localStorage.getItem('fude.liveModels') || 'null');
  const list = CURATED.map((m) => ({ ...m, name: prettyName(m.id), available: live ? live.includes(m.id) : null }));
  if (live) {
    for (const id of live) {
      if (NON_CHAT.test(id) || list.find((m) => m.id === id)) continue;
      list.push({ id, name: prettyName(id), vendor: id.includes('/') ? id.split('/')[0] : 'Groq', tags: ['新着'], note: 'アカウントで利用可能', available: true });
    }
  }
  return list;
}

const ENDPOINT = 'https://api.groq.com/openai/v1';

async function groqFetch(path, init) {
  const key = settings.get('groqKey');
  if (!key) throw new Error('Groq API キーが未設定です。設定 → AI・Codepilot から登録してください。');
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` };
  const direct = () => fetch(ENDPOINT + path, { ...init, headers });
  const proxy = () => fetch('/api/groq?path=' + encodeURIComponent(path), { ...init, headers: { ...headers, 'x-groq-key': key } });
  let res;
  if (settings.get('useProxy')) res = await proxy();
  else {
    try { res = await direct(); } catch (e) { if (init?.signal?.aborted) throw e; res = await proxy(); }
  }
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try { const j = await res.json(); msg = j.error?.message || msg; } catch {}
    if (res.status === 401) msg = 'API キーが正しくありません（401）';
    if (res.status === 429) msg = 'レート制限に達しました。少し待ってから試してください（429）';
    throw new Error(msg);
  }
  return res;
}

export async function refreshModels() {
  const res = await groqFetch('/models', { method: 'GET' });
  const j = await res.json();
  const ids = (j.data || []).filter((m) => m.active !== false).map((m) => m.id);
  localStorage.setItem('fude.liveModels', JSON.stringify(ids));
  return ids;
}

/**
 * Stream a chat completion. onDelta(textSoFar, chunk), onThinking(bool)
 */
export async function streamChat(messages, { onDelta, onThinking, signal, model, temperature, json } = {}) {
  model = model || settings.get('model');
  const body = { model, messages, stream: true, temperature: temperature ?? settings.get('temperature'), max_completion_tokens: 16384 };
  if (/gpt-oss/.test(model)) body.reasoning_effort = settings.get('reasoning');
  if (/qwen3/.test(model)) body.reasoning_format = 'parsed';
  if (json) body.response_format = { type: 'json_object' };
  const res = await groqFetch('/chat/completions', { method: 'POST', body: JSON.stringify(body), signal });
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '', text = '', thinking = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      const l = line.trim();
      if (!l.startsWith('data:')) continue;
      const data = l.slice(5).trim();
      if (data === '[DONE]') continue;
      try {
        const j = JSON.parse(data);
        const d = j.choices?.[0]?.delta || {};
        if (d.reasoning && !thinking) { thinking = true; onThinking?.(true); }
        if (d.content) {
          if (thinking) { thinking = false; onThinking?.(false); }
          text += d.content;
          onDelta?.(text, d.content);
        }
        if (j.error) throw new Error(j.error.message);
      } catch (e) { if (e.message && !/JSON/.test(e.message)) throw e; }
    }
  }
  if (thinking) onThinking?.(false);
  return text;
}

export function langRule() {
  return settings.get('aiLanguage') === 'en' ? 'Reply in English.' : '必ず日本語で答えてください。';
}

/** Parse fenced code blocks (also partial / unterminated ones while streaming). */
export function parseBlocks(text) {
  const out = [];
  const re = /```([a-zA-Z0-9_-]*)[^\n]*\n([\s\S]*?)(```|$)/g;
  let m;
  while ((m = re.exec(text))) {
    out.push({ lang: normLang(m[1]), code: m[2], done: m[3] === '```', index: m.index });
    if (m[3] !== '```') break;
  }
  return out;
}
export function normLang(l) {
  l = (l || '').toLowerCase();
  if (['html', 'htm', 'xml'].includes(l)) return 'html';
  if (['css', 'scss'].includes(l)) return 'css';
  if (['js', 'javascript', 'jsx', 'mjs'].includes(l)) return 'js';
  if (l === 'replace') return 'replace';
  return l;
}
