import { cookie } from '../_lib/session.js';
export const config = { runtime: 'edge' };

export default async function handler(req) {
  const id = process.env.GITHUB_CLIENT_ID;
  if (!id) return new Response('GitHub ログインが未設定です（GITHUB_CLIENT_ID）', { status: 500 });
  const url = new URL(req.url);
  const state = crypto.randomUUID();
  const auth = new URL('https://github.com/login/oauth/authorize');
  auth.searchParams.set('client_id', id);
  auth.searchParams.set('redirect_uri', `${url.origin}/api/auth/callback`);
  auth.searchParams.set('scope', 'read:user');
  auth.searchParams.set('state', state);
  auth.searchParams.set('allow_signup', 'true');
  return new Response(null, { status: 302, headers: { Location: auth.toString(), 'Set-Cookie': cookie('cp_state', state, 600) } });
}
