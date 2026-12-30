export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

async function digest(s) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
}
const bearer = (request) => {
  const h = request.headers.get('authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
};
// Compare SHA-256 digests so lengths always match and timing reveals nothing.
async function same(given, wanted) {
  if (!given || !wanted) return false;
  const a = await digest(given), b = await digest(wanted);
  if (crypto.subtle.timingSafeEqual) return crypto.subtle.timingSafeEqual(a, b);
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
export const authorized = (request, env) => same(bearer(request), env.SYNC_TOKEN);

// A second key for widgets, Shortcuts and the Home Screen copy. It is worked out from the
// main key, so there is nothing more to store, and the main key can't be worked out from it.
export async function readKey(env) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(env.SYNC_TOKEN), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const m = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode('strap read key v1')));
  return 'r_' + Array.from(m.slice(0, 24), (x) => x.toString(16).padStart(2, '0')).join('');
}
export const readable = async (request, env) => same(bearer(request), await readKey(env));
