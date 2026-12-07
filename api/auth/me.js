import { userFrom } from '../_lib/session.js';
export const config = { runtime: 'edge' };

export default async function handler(req) {
  const u = await userFrom(req);
  const h = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  if (!u) return new Response(JSON.stringify({ user: null }), { status: 401, headers: h });
  const { id, login, name, avatar } = u;
  return new Response(JSON.stringify({ user: { id, login, name, avatar } }), { headers: h });
}
