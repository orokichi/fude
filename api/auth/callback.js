import { sign, cookie, getCookie, COOKIE } from '../_lib/session.js';
export const config = { runtime: 'edge' };

const back = (msg) => new Response(null, { status: 302, headers: { Location: '/?login_error=' + encodeURIComponent(msg), 'Set-Cookie': cookie('cp_state', '', 0) } });

export default async function handler(req) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (url.searchParams.get('error')) return back('ログインがキャンセルされました');
  if (!code || !state || state !== getCookie(req, 'cp_state')) return back('ログインの確認に失敗しました。もう一度お試しください');

  const tokRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: process.env.GITHUB_CLIENT_ID, client_secret: process.env.GITHUB_CLIENT_SECRET, code, redirect_uri: `${url.origin}/api/auth/callback` }),
  });
  const tok = await tokRes.json().catch(() => ({}));
  if (!tok.access_token) return back('GitHub からトークンを取得できませんでした');

  const uRes = await fetch('https://api.github.com/user', { headers: { Authorization: `Bearer ${tok.access_token}`, 'User-Agent': 'Codepilot', Accept: 'application/vnd.github+json' } });
  if (!uRes.ok) return back('GitHub のユーザー情報を取得できませんでした');
  const u = await uRes.json();

  const maxAge = 60 * 60 * 24 * 30;
  const session = await sign({ id: u.id, login: u.login, name: u.name || u.login, avatar: u.avatar_url, exp: Date.now() + maxAge * 1000 });
  const headers = new Headers({ Location: '/' });
  headers.append('Set-Cookie', cookie(COOKIE, session, maxAge));
  headers.append('Set-Cookie', cookie('cp_state', '', 0));
  return new Response(null, { status: 302, headers });
}
