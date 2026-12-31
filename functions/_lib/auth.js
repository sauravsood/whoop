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

// Smaller keys, worked out from the main key: there is nothing more to store, and the main key
// can't be worked out from them. read (r_): Home Screen copy and Shortcut. widget (w_): only
// the three scores of the last two days, because it sits in a script that is easily shared.
async function derived(env, prefix, label) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(env.SYNC_TOKEN), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const m = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(label)));
  return prefix + Array.from(m.slice(0, 24), (x) => x.toString(16).padStart(2, '0')).join('');
}
// READ_KEY_VERSION (a Cloudflare setting) replaces the read key alone: set it to v2, v3, ... and the
// app hands out the new one. Left unset it is v1, the key given out before this setting existed.
export const readKey = (env) => derived(env, 'r_', 'strap read key ' + (env.READ_KEY_VERSION || 'v1'));
export const widgetKey = (env) => derived(env, 'w_', 'strap widget key ' + (env.WIDGET_KEY_VERSION || 'v1'));
export const readable = async (request, env) => same(bearer(request), await readKey(env));
export const widgetable = async (request, env) => same(bearer(request), await widgetKey(env));
