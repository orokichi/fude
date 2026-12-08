// Optional pass-through proxy to Groq (the user's own key is sent per request; nothing is stored).
import { userFrom } from './_lib/session.js';

export const config = { runtime: 'edge' };

export default async function handler(req) {
  if (!(await userFrom(req))) return new Response(JSON.stringify({ error: { message: 'GitHub でログインしてください' } }), { status: 401 });
  const url = new URL(req.url);
  const path = url.searchParams.get('path') || '/chat/completions';
  const prov = url.searchParams.get('provider');
  const gemini = prov === 'gemini', arena = prov === 'arena';
  const ok = gemini ? /^\/models(\?pageSize=\d+|\/[\w.-]+:streamGenerateContent\?alt=sse)$/.test(path) : /^\/(chat\/completions|models)$/.test(path);
  if (!ok) return new Response('bad path', { status: 400 });
  const key = req.headers.get('x-groq-key');
  if (!key) return new Response(JSON.stringify({ error: { message: 'missing key' } }), { status: 401 });
  const upstream = await fetch((gemini ? 'https://generativelanguage.googleapis.com/v1beta' : arena ? 'https://api.arena.ai/v1' : 'https://api.groq.com/openai/v1') + path, {
    method: req.method,
    headers: gemini ? { 'Content-Type': 'application/json', 'x-goog-api-key': key } : { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: req.method === 'POST' ? await req.text() : undefined,
  });
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { 'Content-Type': upstream.headers.get('Content-Type') || 'application/json', 'Cache-Control': 'no-store' },
  });
}
