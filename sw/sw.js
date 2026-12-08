// Code Studio service worker — offline app shell. Generated at build time.
const VERSION = '__VERSION__';
const SHELL = 'cp-shell-' + VERSION;
const RUNTIME = 'cp-runtime';
const PRECACHE = ['/', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/icon-512.png', '/favicon-64.png', '/apple-touch-icon.png', ...__ASSETS__];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('cp-shell-') && k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.startsWith('/api/')) return; // never cache auth / AI
  // App pages: network first, fall back to the cached shell
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((r) => { if (r.ok && url.pathname === '/') caches.open(SHELL).then((c) => c.put('/', r.clone())); return r; })
      .catch(() => caches.match('/', { ignoreSearch: true })));
    return;
  }
  // Hashed assets + icons: cache first
  if (url.origin === location.origin) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => { if (r.ok) { const cp = r.clone(); caches.open(RUNTIME).then((c) => c.put(req, cp)); } return r; })));
    return;
  }
  // Local AI runtime (transformers.js + wasm from jsDelivr): cache first so it works offline
  if (url.hostname === 'cdn.jsdelivr.net' && /@huggingface\/transformers|onnxruntime/.test(url.pathname)) {
    e.respondWith(caches.open(RUNTIME).then((c) => c.match(req).then((hit) => hit || fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }))));
    return;
  }
  // Google Fonts: stale-while-revalidate
  if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    e.respondWith(caches.open(RUNTIME).then((c) => c.match(req).then((hit) => {
      const net = fetch(req).then((r) => { if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    })));
  }
});
