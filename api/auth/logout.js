import { cookie, COOKIE } from '../_lib/session.js';
export const config = { runtime: 'edge' };
export default async function handler() {
  return new Response(null, { status: 302, headers: { Location: '/', 'Set-Cookie': cookie(COOKIE, '', 0) } });
}
