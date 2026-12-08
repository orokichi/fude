// Encrypted Chromebook ⇄ phone link (Code Studio 3.0 for Android).
// The phone shows a pairing code; both sides derive a relay topic + AES-GCM key from it and talk through an ntfy relay.
// Every task needs the Chromebook-side approval popup; once approved, the phone runs it without asking (only while unlocked).
const RELAY = 'https://ntfy.sh';
const KEY = 'cs.phone';
const te = new TextEncoder();
const b64 = (u8) => btoa(String.fromCharCode(...new Uint8Array(u8)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const sha = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(s)));
const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, '0')).join('');

const listeners = new Set();
let es = null, key = null, topic = '', status = null, lastSeen = 0;
const runs = new Map(); // id -> {task, steps, status, summary, plan, resolve}

export const phone = {
  get paired() { return !!load().code; },
  get code() { return load().code || ''; },
  get status() { return status; },
  get lastSeen() { return lastSeen; },
  runs,
  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  pair, unpair, hello, stop, connect,
  /** Ask on the Chromebook, then send. Resolves with the run when the phone finishes. */
  run: requestTask,
};

function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
const emit = (ev) => listeners.forEach((f) => { try { f(ev); } catch {} });

async function derive(code) {
  const raw = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (raw.length !== 16) throw new Error('ペアリングコードは 16 文字です（例: ABCD-EFGH-JKLM-NPQR）');
  topic = 'cs-' + hex((await sha('codestudio-topic:' + raw)).slice(0, 12));
  key = await crypto.subtle.importKey('raw', await sha('codestudio-key:' + raw), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return raw;
}
async function enc(obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(obj)));
  return b64(iv) + '.' + b64(ct);
}
async function dec(s) {
  try { const [iv, ct] = s.trim().split('.'); return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(ct)))); } catch { return null; }
}
async function send(obj) {
  if (!key) await connect();
  const body = await enc({ ...obj, from: 'pc', pc: navigator.userAgent.includes('CrOS') ? 'Chromebook' : 'パソコン', ts: Date.now(), id: obj.id || Math.random().toString(36).slice(2, 10) });
  const r = await fetch(`${RELAY}/${topic}`, { method: 'POST', body });
  if (!r.ok) throw new Error('中継サーバーに送れませんでした (HTTP ' + r.status + ')');
}

async function pair(code) {
  const raw = await derive(code);
  localStorage.setItem(KEY, JSON.stringify({ code: raw.match(/.{4}/g).join('-') }));
  status = null; await connect(true); await hello();
}
function unpair() { localStorage.removeItem(KEY); es?.close(); es = null; key = null; status = null; emit({ t: 'unpaired' }); }
async function hello() { await send({ t: 'hello' }); }
async function stop(id) { await send({ t: 'stop', id: 'stop-' + id }); }

async function connect(force) {
  const c = load().code; if (!c) return;
  if (es && !force) return;
  await derive(c);
  es?.close();
  es = new EventSource(`${RELAY}/${topic}/sse?since=2m`);
  es.onopen = () => emit({ t: 'link', ok: true });
  es.onerror = () => emit({ t: 'link', ok: false });
  es.onmessage = async (e) => {
    let ev; try { ev = JSON.parse(e.data); } catch { return; }
    if (ev.event && ev.event !== 'message') return;
    const m = await dec(ev.message || ''); if (!m || m.from !== 'phone') return;
    lastSeen = Date.now();
    if (m.t === 'status') status = m;
    const r = m.id && runs.get(m.id);
    if (r) {
      if (m.t === 'ack') r.status = m.locked ? 'waiting_unlock' : 'running';
      if (m.t === 'waiting') r.status = 'waiting_unlock';
      if (m.t === 'plan') r.plan = m.plan;
      if (m.t === 'step' && !r.steps.some((s) => s.n === m.n && s.action === m.action)) { r.steps.push(m); r.status = 'running'; }
      if (m.t === 'rejected') { r.status = 'rejected'; r.summary = m.reason; r.resolve?.(r); }
      if (m.t === 'done') { r.status = m.status; r.summary = m.summary; if (m.plan) r.plan = m.plan; r.resolve?.(r); }
    }
    emit(m);
  };
}

/** Chromebook-side consent popup. Returns true only when the user presses 許可. */
function confirmUse(app, task) {
  return new Promise((resolve) => {
    let ok = false;
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const { el, close } = app.modal(`
      <div class="ph-ask">
        <div class="ph-ask-icon">${app.icon('mobile', 28)}</div>
        <h2>AIエージェントでスマートフォンを使用していいですか？</h2>
        <p>許可すると、ペアリングした${esc(status?.device || 'スマートフォン')}で、エージェントがこのタスクのために画面の読み取り・タップ・キーボード入力・アプリの起動を行います。スマホ側での確認はありません（ロック解除中のみ実行）。</p>
        <blockquote>${esc(task)}</blockquote>
        <div class="modal-actions"><button class="btn" data-no>拒否</button><button class="btn primary" data-yes>許可</button></div>
      </div>`, { cls: 'ph-ask-modal', onClose: () => resolve(ok) });
    el.querySelector('[data-no]').onclick = () => close();
    el.querySelector('[data-yes]').onclick = () => { ok = true; close(); };
    el.querySelector('[data-yes]').focus();
  });
}

async function requestTask(app, task, { onUpdate } = {}) {
  if (!phone.paired) throw new Error('スマホとペアリングされていません（ホーム → スマホ）');
  await connect();
  const allowed = await confirmUse(app, task);
  if (!allowed) return { status: 'denied', summary: 'Chromebook で拒否されました', steps: [] };
  const id = 'pc' + Date.now().toString(36);
  const r = { id, task, steps: [], status: 'sent', summary: '', plan: '', created: Date.now() };
  runs.set(id, r);
  const off = onUpdate ? phone.on((m) => (m.id === id || m.t === 'sent') && onUpdate(r)) : null;
  const res = await new Promise((resolve) => {
    let t1, t2;
    r.resolve = (x) => { clearTimeout(t1); clearTimeout(t2); resolve(x); };
    t1 = setTimeout(() => { if (r.status === 'sent') { r.status = 'no-reply'; r.summary = 'スマホから応答がありません。スマホの Code Studio → リモートで「バックグラウンドで待機」がオンか確認してください。'; r.resolve(r); } }, 45000);
    t2 = setTimeout(() => { r.status = 'timeout'; r.summary ||= '30 分たっても終わらなかったので待つのをやめました'; r.resolve(r); }, 30 * 60_000);
    send({ t: 'task', id, task, approved: true, approvedAt: Date.now() }).then(() => emit({ t: 'sent', id })).catch((e) => { r.status = 'error'; r.summary = e.message; r.resolve(r); });
  });
  off?.();
  return res;
}
