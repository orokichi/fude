// Pens are saved as real files in a dedicated "Codepilot" folder on the user's PC
// (File System Access API). localStorage keeps a mirror so the app still opens instantly.
//
//   <選んだ場所>/Codepilot/
//     <ペン名>-<id>/index.html, style.css, script.js, pen.json

const DB = 'codepilot-fs', STORE = 'handles', KEY = 'root';
export const ROOT_NAME = 'Codepilot';
export const supported = typeof window !== 'undefined' && 'showDirectoryPicker' in window;

function idb(mode, fn) {
  return new Promise((res, rej) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode);
      const r = fn(tx.objectStore(STORE));
      tx.oncomplete = () => res(r?.result);
      tx.onerror = () => rej(tx.error);
    };
  });
}
const getHandle = () => idb('readonly', (s) => s.get(KEY)).catch(() => null);
const setHandle = (h) => idb('readwrite', (s) => s.put(h, KEY));
const clearHandle = () => idb('readwrite', (s) => s.delete(KEY));

let root = null;      // FileSystemDirectoryHandle of the Codepilot folder (granted)
let pending = null;   // handle we know about but need a click to re-grant

export const fsState = () => (root ? 'connected' : pending ? 'needs-permission' : 'none');
export const folderName = () => (root || pending)?.name || '';

/** On start: restore the saved folder. Returns 'connected' | 'needs-permission' | 'none'. */
export async function restore() {
  if (!supported) return 'none';
  const h = await getHandle();
  if (!h) return 'none';
  const p = await h.queryPermission({ mode: 'readwrite' });
  if (p === 'granted') root = h; else pending = h;
  return fsState();
}

/** Must be called from a click. Re-grants access to the saved folder. */
export async function reconnect() {
  if (!pending) return false;
  const p = await pending.requestPermission({ mode: 'readwrite' });
  if (p !== 'granted') return false;
  root = pending; pending = null;
  return true;
}

/** Must be called from a click. User picks a place; we create the dedicated Codepilot folder inside it. */
export async function chooseFolder() {
  const parent = await window.showDirectoryPicker({ id: 'codepilot', mode: 'readwrite', startIn: 'documents' });
  const dir = parent.name === ROOT_NAME ? parent : await parent.getDirectoryHandle(ROOT_NAME, { create: true });
  root = dir; pending = null;
  await setHandle(dir);
  const readme = await dir.getFileHandle('README.txt', { create: true });
  const w = await readme.createWritable();
  await w.write('Codepilot のペン保存フォルダーです。\nペンごとにフォルダーがあり、index.html / style.css / script.js をそのまま開いたり編集したりできます。\npen.json はタイトルなどの情報です。\n');
  await w.close();
  return dir.name;
}

export async function disconnect() { root = null; pending = null; await clearHandle(); }

const safe = (t) => (t || '無題のペン').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 60) || 'pen';
const dirName = (pen) => `${safe(pen.title)}-${pen.id}`;

async function findDir(id) {
  for await (const [name, h] of root.entries()) if (h.kind === 'directory' && name.endsWith('-' + id)) return [name, h];
  return [null, null];
}
async function writeText(dir, name, text) {
  const f = await dir.getFileHandle(name, { create: true });
  const w = await f.createWritable();
  await w.write(text);
  await w.close();
}
async function readText(dir, name) {
  try { return await (await (await dir.getFileHandle(name)).getFile()).text(); } catch { return null; }
}

export async function writePen(pen) {
  if (!root) return false;
  const want = dirName(pen);
  let [name, dir] = await findDir(pen.id);
  if (name && name !== want) { // title changed → rename the folder (copy + delete)
    try { await root.removeEntry(name, { recursive: true }); } catch {}
    dir = null;
  }
  if (!dir) dir = await root.getDirectoryHandle(want, { create: true });
  await writeText(dir, 'index.html', pen.html || '');
  await writeText(dir, 'style.css', pen.css || '');
  await writeText(dir, 'script.js', pen.js || '');
  await writeText(dir, 'pen.json', JSON.stringify({ id: pen.id, title: pen.title, created: pen.created, updated: pen.updated, app: 'Codepilot' }, null, 2));
  return true;
}

export async function deletePen(id) {
  if (!root) return;
  const [name] = await findDir(id);
  if (name) await root.removeEntry(name, { recursive: true });
}

export async function readAll() {
  if (!root) return null;
  const out = {};
  for await (const [name, dir] of root.entries()) {
    if (dir.kind !== 'directory') continue;
    let meta = {};
    try { meta = JSON.parse((await readText(dir, 'pen.json')) || '{}'); } catch {}
    const id = meta.id || name.split('-').pop();
    out[id] = {
      id, title: meta.title || name.replace(/-[^-]+$/, ''),
      html: (await readText(dir, 'index.html')) ?? '', css: (await readText(dir, 'style.css')) ?? '', js: (await readText(dir, 'script.js')) ?? '',
      created: meta.created || Date.now(), updated: meta.updated || Date.now(),
    };
  }
  return out;
}
