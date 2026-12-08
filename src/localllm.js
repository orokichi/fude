// Offline Codepilot (ChromeOS beta): the smallest code-specialized chat model, run on-device with transformers.js.
// WebGPU + fp16 → q4f16 (~554 MB); otherwise WASM q8 (~639 MB). Files are kept in the browser cache.
const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
export const MODEL = 'onnx-community/Qwen2.5-Coder-0.5B-Instruct';
export const MODEL_ID = 'local:qwen2.5-coder-0.5b';
export const SIZE_LABEL = '約 550〜640 MB';
const READY = 'cp.localLlm.ready';

let gen = null, T = null, loading = null;
export const isDownloaded = () => localStorage.getItem(READY) === '1';
export const isLoaded = () => !!gen;

async function pickDevice() {
  try {
    const a = await navigator.gpu?.requestAdapter();
    if (a?.features?.has('shader-f16')) return { device: 'webgpu', dtype: 'q4f16' };
  } catch {}
  return { device: 'wasm', dtype: 'q8' };
}

export async function load(onProgress) {
  if (gen) return gen;
  if (loading) return loading;
  loading = (async () => {
    T = await import(/* @vite-ignore */ LIB);
    T.env.allowLocalModels = false;
    T.env.useBrowserCache = true;
    const files = {};
    const opt = await pickDevice();
    gen = await T.pipeline('text-generation', MODEL, {
      ...opt,
      progress_callback: (p) => {
        if (p.status === 'progress' && p.total) files[p.file] = [p.loaded, p.total];
        const v = Object.values(files); const a = v.reduce((s, x) => s + x[0], 0), b = v.reduce((s, x) => s + x[1], 0);
        if (b) onProgress?.(Math.min(1, a / b));
      },
    });
    gen.cpDevice = opt.device;
    localStorage.setItem(READY, '1');
    return gen;
  })();
  try { return await loading; } catch (e) { gen = null; throw e; } finally { loading = null; }
}

const MAX_CHARS = 12000; // keep the prompt inside a small model's comfortable context
function fit(messages) {
  const sys = messages.filter((m) => m.role === 'system');
  const rest = messages.filter((m) => m.role !== 'system').slice(-6);
  const out = [...sys.map((m) => ({ ...m })), ...rest.map((m) => ({ ...m }))];
  let total = out.reduce((s, m) => s + m.content.length, 0);
  for (const m of out) {
    if (total <= MAX_CHARS) break;
    if (m.content.length > 3000) { const cut = Math.min(m.content.length - 3000, total - MAX_CHARS); m.content = m.content.slice(0, m.content.length - cut) + '\n…（長いため省略）'; total -= cut; }
  }
  out.unshift({ role: 'system', content: 'You are Codepilot, a concise coding assistant for HTML/CSS/JavaScript. Answer in Japanese unless asked otherwise. Put code in fenced blocks with the language (html, css, js).' });
  return out;
}

export async function stream(messages, { onDelta, signal, temperature } = {}) {
  const p = await load();
  let text = '';
  const stop = new T.InterruptableStoppingCriteria();
  const onAbort = () => stop.interrupt();
  signal?.addEventListener('abort', onAbort);
  const streamer = new T.TextStreamer(p.tokenizer, {
    skip_prompt: true, skip_special_tokens: true,
    callback_function: (t) => { if (!t) return; text += t; onDelta?.(text, t); },
  });
  try {
    await p(fit(messages), {
      max_new_tokens: 1536,
      do_sample: (temperature ?? 0) > 0.05, temperature: Math.max(0.05, temperature ?? 0.2), top_p: 0.9,
      repetition_penalty: 1.05, streamer, stopping_criteria: stop,
    });
  } finally { signal?.removeEventListener('abort', onAbort); }
  if (signal?.aborted && !text) throw new DOMException('Aborted', 'AbortError');
  return text;
}

/** Bytes this model occupies in the browser cache (from Content-Length). */
export async function size() { return cacheBytes('Qwen2.5-Coder'); }
export async function cacheBytes(match) {
  let n = 0;
  try { for (const k of await caches.keys()) { if (!/transformers/.test(k)) continue; const c = await caches.open(k); for (const r of await c.keys()) if (!match || r.url.includes(match)) { const res = await c.match(r); n += +(res?.headers.get('content-length') || 0); } } } catch {}
  return n;
}

export async function remove() {
  gen = null;
  localStorage.removeItem(READY);
  try { for (const k of await caches.keys()) if (/transformers/.test(k)) { const c = await caches.open(k); for (const r of await c.keys()) if (r.url.includes('Qwen2.5-Coder')) await c.delete(r); } } catch {}
}
