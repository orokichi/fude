// Signed, stateless session cookie (HMAC-SHA256). Works on the Edge runtime.
const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uStr = (s) => b64u(enc.encode(s));
const fromB64u = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

export const COOKIE = 'cp_session';
const secret = () => process.env.SESSION_SECRET || process.env.GITHUB_CLIENT_SECRET || '';

async function hmac(data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

export async function sign(payload) {
  const body = b64uStr(JSON.stringify(payload));
  return body + '.' + (await hmac(body));
}

export async function verify(token) {
  if (!token || !secret()) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig || (await hmac(body)) !== sig) return null;
  try {
    const p = JSON.parse(fromB64u(body));
    return p.exp && p.exp > Date.now() ? p : null;
  } catch { return null; }
}

export function getCookie(req, name) {
  const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? decodeURIComponent(m[1]) : null;
}

export const userFrom = async (req) => verify(getCookie(req, COOKIE));

export function cookie(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
