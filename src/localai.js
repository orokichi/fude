// Lightweight on-device AI for search (beta): multilingual sentence embeddings, runs fully local after download.
const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
export const MODEL = 'Xenova/multilingual-e5-small';
export const MODEL_MB = 118;
const READY = 'cp.localAi.ready';

let pipe = null, loading = null;
const vecCache = new Map();

export const isDownloaded = () => localStorage.getItem(READY) === '1';
export const isLoaded = () => !!pipe;

export async function load(onProgress) {
  if (pipe) return pipe;
  if (loading) return loading;
  loading = (async () => {
    const T = await import(/* @vite-ignore */ LIB);
    T.env.allowLocalModels = false;
    T.env.useBrowserCache = true;
    const files = {};
    pipe = await T.pipeline('feature-extraction', MODEL, {
      dtype: 'q8',
      progress_callback: (p) => {
        if (p.status === 'progress' && p.total) { files[p.file] = [p.loaded, p.total]; }
        const v = Object.values(files); const a = v.reduce((s, x) => s + x[0], 0), b = v.reduce((s, x) => s + x[1], 0);
        if (b) onProgress?.(Math.min(1, a / b));
      },
    });
    localStorage.setItem(READY, '1');
    return pipe;
  })();
  try { return await loading; } finally { loading = null; }
}

async function embed(texts, kind) {
  const p = await load();
  const out = []; const todo = [];
  texts.forEach((t, i) => { const k = kind + t; if (vecCache.has(k)) out[i] = vecCache.get(k); else todo.push(i); });
  if (todo.length) {
    const r = await p(todo.map((i) => `${kind}: ${texts[i]}`), { pooling: 'mean', normalize: true });
    const dim = r.dims[1];
    todo.forEach((i, j) => { const v = r.data.slice(j * dim, (j + 1) * dim); vecCache.set(kind + texts[i], v); out[i] = v; });
  }
  return out;
}

/** Score each text against the query (cosine, 0..1). */
export async function rank(query, texts) {
  const [q] = await embed([query], 'query');
  const docs = await embed(texts, 'passage');
  return docs.map((d) => { let s = 0; for (let i = 0; i < d.length; i++) s += d[i] * q[i]; return s; });
}

export async function size() { const { cacheBytes } = await import('./localllm.js'); return cacheBytes('multilingual-e5'); }

export async function remove() {
  pipe = null; vecCache.clear();
  localStorage.removeItem(READY);
  try { for (const k of await caches.keys()) if (/transformers/.test(k)) { const c = await caches.open(k); for (const r of await c.keys()) if (r.url.includes('multilingual-e5')) await c.delete(r); } } catch {}
}
