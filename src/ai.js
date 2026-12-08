import { settings } from './settings.js';
import * as localllm from './localllm.js';

/** Offline Codepilot (ChromeOS beta) can be used: downloaded and beta enabled. */
export const localReady = () => localllm.isDownloaded() && document.documentElement.classList.contains('cros-beta');

// Curated Groq chat models (from console.groq.com/docs/models, Dec 2026)
export const CURATED = [
  { id: 'openai/gpt-oss-120b', vendor: 'OpenAI', tags: ['おすすめ', '推論', 'コード強い'], speed: 500, ctx: 131072, note: 'いちばん賢い。Codepilot の標準' },
  { id: 'openai/gpt-oss-20b', vendor: 'OpenAI', tags: ['推論', '超高速'], speed: 1000, ctx: 131072, note: '速さ重視。軽い質問に' },
  { id: 'qwen/qwen3.8-27b', vendor: 'Alibaba Cloud', tags: ['推論', '画像対応'], speed: 450, ctx: 131072, note: '丁寧な説明が得意' },
  { id: 'llama-3.3-70b-versatile', vendor: 'Meta', tags: ['汎用'], speed: 280, ctx: 131072, note: 'バランス型' },
  { id: 'llama-3.1-8b-instant', vendor: 'Meta', tags: ['軽量', '高速'], speed: 560, ctx: 131072, note: '小さく速い' },
  { id: 'minimaxai/minimax-m2.7', vendor: 'MiniMax', tags: ['長文脈'], speed: 260, ctx: 196608, note: '長いコードも読める' },
  { id: 'meta-models/muse-spark-open', vendor: 'Meta', tags: ['新しい'], speed: 350, ctx: 131072, note: '新しいオープンモデル' },
  { id: 'gemini-4-carbon', vendor: 'Google', provider: 'gemini', tags: ['最強', '推論'], ctx: 1048576, note: 'Gemini でいちばん賢い' },
  { id: 'gemini-4-neon', vendor: 'Google', provider: 'gemini', tags: ['おすすめ', 'コード強い'], ctx: 1048576, note: '賢くて速い' },
  { id: 'gemini-4-hydrogen', vendor: 'Google', provider: 'gemini', tags: ['高速'], ctx: 1048576, note: '普段使いに速い' },
  { id: 'gemini-3.8-flash', vendor: 'Google', provider: 'gemini', tags: ['前世代'], ctx: 1048576, note: 'バランス型' },
  { id: 'gemini-3.5-flash-lite', vendor: 'Google', provider: 'gemini', tags: ['軽量', '低コスト'], ctx: 1048576, note: '軽い質問に' },
  { id: 'arena:coding-router-preview', vendor: 'Arena', provider: 'arena', tags: ['おすすめ', '自動選択'], note: 'Arena が質問ごとに最適なモデルを選ぶ' },
  { id: 'openai/gpt-oss-safeguard-20b', vendor: 'OpenAI', tags: ['安全'], speed: 1000, ctx: 131072, note: '安全性チェック向け' },
];

const SPECIAL = { gemini: 'Gemini', flash: 'Flash', pro: 'Pro', carbon: 'Carbon', neon: 'Neon', hydrogen: 'Hydrogen', gpt: 'GPT', oss: 'OSS', llama: 'Llama', qwen: 'Qwen', minimax: 'MiniMax', kimi: 'Kimi', mixtral: 'Mixtral', gemma: 'Gemma', deepseek: 'DeepSeek', compound: 'Compound', groq: 'Groq', ai: 'AI', instruct: 'Instruct', instant: 'Instant', versatile: 'Versatile', mini: 'Mini', safeguard: 'Safeguard', muse: 'Muse', spark: 'Spark', open: 'Open', maverick: 'Maverick', scout: 'Scout', allam: 'ALLaM' };
const NAME_OVERRIDE = { 'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite', 'openai/gpt-oss-safeguard-20b': 'Safety GPT OSS 20B', 'qwen/qwen3.8-27b': 'Qwen3.8 27B', 'local:qwen2.5-coder-0.5b': 'Qwen2.5 Coder 0.5B', 'minimaxai/minimax-m2.7': 'MiniMax M2.7' };

/** "openai/gpt-oss-120b" -> "GPT OSS 120B" */
export function prettyName(id) {
  if (/^arena:/.test(id || '')) { const r = id.slice(6); if (r === 'coding-router-preview') return 'Arena Router'; id = r.replace(/(\d)-(\d)/g, '$1.$2'); }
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

export const providerOf = (id) => (/^local:/.test(id || '') ? 'local' : /^arena:/.test(id || '') ? 'arena' : /^(models\/)?gemini/.test(id || '') ? 'gemini' : 'groq');
export const PROVIDERS = {
  groq: { label: 'Groq', key: 'groqKey', base: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys' },
  arena: { label: 'Arena', key: 'arenaKey', base: 'https://api.arena.ai/v1', keyUrl: 'https://platform.arena.ai/dashboard' },
  local: { label: 'ローカル', key: null },
  gemini: { label: 'Gemini', key: 'geminiKey', base: 'https://generativelanguage.googleapis.com/v1beta', keyUrl: 'https://aistudio.google.com/apikey' },
};
/** Is there a key for the provider of the given (or current) model? */
export function hasKey(model) {
  const p = providerOf(model || settings.get('model'));
  if (p === 'local' || !navigator.onLine) return localReady();
  return !!settings.get(PROVIDERS[p].key);
}
export const anyKey = () => localReady() || !!(settings.get('groqKey') || settings.get('geminiKey') || settings.get('arenaKey'));
export function missingKeyMessage(model) { if (providerOf(model || settings.get('model')) === 'local' || !navigator.onLine) return 'オフラインで使うには、設定 → ベータ版 からローカル Codepilot をダウンロードしてください'; return `先に ${PROVIDERS[providerOf(model || settings.get('model'))].label} API キーを設定してください`; }

export function modelList() {
  const live = JSON.parse(localStorage.getItem('fude.liveModels') || 'null');
  const list = CURATED.map((m) => {
    const prov = m.provider || 'groq';
    const available = prov === 'gemini' ? (settings.get('geminiKey') ? true : null) : prov === 'arena' ? (settings.get('arenaKey') ? true : null) : (live ? live.includes(m.id) : null);
    return { ...m, provider: prov, name: prettyName(m.id), available };
  });
  if (live) {
    for (const id of live) {
      if (NON_CHAT.test(id) || list.find((m) => m.id === id)) continue;
      list.push({ id, name: prettyName(id), vendor: id.includes('/') ? id.split('/')[0] : 'Groq', tags: ['新着'], note: 'アカウントで利用可能', available: true });
    }
  }
  const arena = JSON.parse(localStorage.getItem('fude.arenaModels') || 'null');
  if (arena && settings.get('arenaKey')) {
    for (const raw of arena) {
      const id = 'arena:' + raw;
      if (list.find((m) => m.id === id)) continue;
      list.push({ id, provider: 'arena', name: prettyName(id), vendor: 'Arena', tags: ['Arena'], note: 'Arena API 経由', available: true });
    }
  }
  if (localReady()) list.unshift({ id: localllm.MODEL_ID, provider: 'local', name: 'Qwen2.5 Coder 0.5B', vendor: 'ローカル', tags: ['オフライン', 'ベータ'], note: 'この端末の中で動く。ネットなしで使える', available: true });
  return list;
}

/** Gemini keys: new "AQ." auth keys and legacy "AIza" keys. Both go in x-goog-api-key on the native API
 *  (AQ. keys fail with Bearer on the OpenAI-compatible endpoint). */
export function geminiKeyKind(key) {
  key = (key || '').trim();
  if (!key) return '';
  if (/^AQ\.[\w-]{20,}$/.test(key)) return 'AQ';
  if (/^AIza[\w-]{30,}$/.test(key)) return 'AIza';
  return 'unknown';
}

async function groqFetch(path, init, provider = 'groq') {
  const P = PROVIDERS[provider];
  const key = (settings.get(P.key) || '').trim();
  if (!key) throw new Error(`${P.label} API キーが未設定です。設定 → AI・Codepilot から登録してください。`);
  const headers = provider === 'gemini'
    ? { 'Content-Type': 'application/json', 'x-goog-api-key': key }
    : { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` };
  const direct = () => fetch(P.base + path, { ...init, headers });
  const proxy = () => fetch(`/api/groq?provider=${provider}&path=` + encodeURIComponent(path), { ...init, headers: { ...headers, 'x-groq-key': key } });
  let res;
  if (settings.get('useProxy') || provider === 'arena') res = await proxy(); // Arena: browser CORS not allowed
  else {
    try { res = await direct(); } catch (e) { if (init?.signal?.aborted) throw e; res = await proxy(); }
  }
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try { const j = await res.json(); msg = j.error?.message || msg; } catch {}
    if (res.status === 401 || res.status === 403 || /API key not valid|ACCESS_TOKEN_TYPE/i.test(msg)) msg = provider === 'arena' ? 'Arena API キーが正しくありません（' + res.status + '）' : provider === 'gemini' ? 'Gemini API キーが使えません。AQ. で始まるキーを AI Studio からそのままコピーしてください（' + res.status + '）' : 'API キーが正しくありません（401）';
    if (res.status === 429) msg = 'レート制限に達しました。少し待ってから試してください（429）';
    throw new Error(msg);
  }
  return res;
}

export async function testGemini() {
  const res = await groqFetch('/models?pageSize=200', { method: 'GET' }, 'gemini');
  const j = await res.json();
  return (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, '')).filter((id) => id.startsWith('gemini'));
}

/** Gemini native streaming (works with AQ. keys). Same callbacks as streamChat. */
async function streamGemini(messages, { onDelta, onThinking, signal, model, temperature, json }) {
  const sys = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const contents = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    const role = m.role === 'assistant' ? 'model' : 'user';
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push({ text: m.content });
    else contents.push({ role, parts: [{ text: m.content }] });
  }
  const level = settings.get('reasoning');
  const generationConfig = { temperature: temperature ?? settings.get('temperature'), maxOutputTokens: 32768 };
  if (!/flash-lite|2\.5/.test(model)) generationConfig.thinkingConfig = { thinkingLevel: level, includeThoughts: true };
  if (json) generationConfig.responseMimeType = 'application/json';
  const body = { contents, generationConfig };
  if (sys) body.systemInstruction = { parts: [{ text: sys }] };
  const res = await groqFetch(`/models/${model}:streamGenerateContent?alt=sse`, { method: 'POST', body: JSON.stringify(body), signal }, 'gemini');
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
      let j; try { j = JSON.parse(l.slice(5).trim()); } catch { continue; }
      if (j.error) throw new Error(j.error.message);
      for (const part of j.candidates?.[0]?.content?.parts || []) {
        if (!part.text) continue;
        if (part.thought) { if (!thinking) { thinking = true; onThinking?.(true); } continue; }
        if (thinking) { thinking = false; onThinking?.(false); }
        text += part.text;
        onDelta?.(text, part.text);
      }
    }
  }
  if (thinking) onThinking?.(false);
  return text;
}

export async function refreshArenaModels() {
  const res = await groqFetch('/models', { method: 'GET' }, 'arena');
  const j = await res.json();
  const ids = (j.data || []).map((m) => m.id).filter((id) => id && !NON_CHAT.test(id) && !/embed|image|audio|tts|whisper/i.test(id));
  localStorage.setItem('fude.arenaModels', JSON.stringify(ids));
  return ids;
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
  if (!navigator.onLine && localReady()) model = localllm.MODEL_ID;
  const provider = providerOf(model);
  if (provider === 'local') return localllm.stream(messages, { onDelta, signal, temperature });
  if (provider === 'gemini') return streamGemini(messages, { onDelta, onThinking, signal, model, temperature, json });
  const body = provider === 'arena'
    ? { model: model.replace(/^arena:/, ''), messages, stream: true, temperature: temperature ?? settings.get('temperature'), max_tokens: 16384 }
    : { model, messages, stream: true, temperature: temperature ?? settings.get('temperature'), max_completion_tokens: 16384 };
  if (provider === 'groq' && /gpt-oss/.test(model)) body.reasoning_effort = settings.get('reasoning');
  if (provider === 'groq' && /qwen3/.test(model)) body.reasoning_format = 'parsed';
  if (json) body.response_format = { type: 'json_object' };
  const res = await groqFetch('/chat/completions', { method: 'POST', body: JSON.stringify(body), signal }, provider);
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
        if ((d.reasoning || d.reasoning_content) && !thinking) { thinking = true; onThinking?.(true); }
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
