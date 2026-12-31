// Web Push without a library: VAPID (RFC 8292) and message encryption (RFC 8291, 8188).
import { get } from './tables.js';

const enc = new TextEncoder(), S = crypto.subtle;
export const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const EC = { name: 'ECDSA', namedCurve: 'P-256' }, DH = { name: 'ECDH', namedCurve: 'P-256' };

// The key pair is made once and kept in the private database.
export async function vapid(env) {
  let v = await get(env, 'vapid');
  if (!v) {
    const k = await S.generateKey(EC, true, ['sign', 'verify']);
    await env.DB.prepare('INSERT OR IGNORE INTO outside (k, v) VALUES (?1, ?2)').bind('vapid', JSON.stringify({ priv: await S.exportKey('jwk', k.privateKey), pub: b64(await S.exportKey('raw', k.publicKey)) })).run();
    v = await get(env, 'vapid'); // two at once: both use the one that was kept
  }
  return JSON.parse(v);
}
// Only the push services of the big browsers: this must not become a way to call other addresses.
export function pushHost(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && !u.username && (['web.push.apple.com', 'fcm.googleapis.com', 'updates.push.services.mozilla.com'].includes(u.hostname) || /\.(push\.apple\.com|notify\.windows\.com)$/.test(u.hostname));
  } catch (e) { return false; }
}
const hkdf = async (salt, ikm, info, len) => new Uint8Array(await S.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await S.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), len * 8));
export async function encrypt(text, p256dh, auth) {
  const theirs = unb64(p256dh), eph = await S.generateKey(DH, true, ['deriveBits']), mine = new Uint8Array(await S.exportKey('raw', eph.publicKey));
  const shared = new Uint8Array(await S.deriveBits({ name: 'ECDH', public: await S.importKey('raw', theirs, DH, false, []) }, eph.privateKey, 256));
  const ikm = await hkdf(unb64(auth), shared, cat(enc.encode('WebPush: info\0'), theirs, mine), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16), nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const body = new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv: nonce }, await S.importKey('raw', key, 'AES-GCM', false, ['encrypt']), cat(enc.encode(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, mine.length]), mine, body);
}
export async function token(v, endpoint, now = Date.now()) {
  const part = (o) => b64(enc.encode(JSON.stringify(o)));
  const head = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: 'https://whoop.sauravsood.com' });
  const k = await S.importKey('jwk', v.priv, EC, false, ['sign']);
  return head + '.' + b64(await S.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, enc.encode(head)));
}
// Sends to every phone that asked for it. A subscription that is gone is removed.
export async function sendAll(env, note, http = fetch) {
  const v = await vapid(env), { results } = await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subs ORDER BY created_ms LIMIT 10').all();
  let sent = 0;
  for (const s of results) {
    try {
      const r = await http(s.endpoint, { method: 'POST', body: await encrypt(JSON.stringify(note), s.p256dh, s.auth),
        headers: { authorization: 'vapid t=' + await token(v, s.endpoint) + ', k=' + v.pub, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '14400', urgency: 'normal' } });
      if (r.status === 404 || r.status === 410) await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?1').bind(s.endpoint).run();
      else if (r.ok) sent++;
    } catch (e) {}
  }
  return { sent, of: results.length };
}
