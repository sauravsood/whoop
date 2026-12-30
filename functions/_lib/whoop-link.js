// One-off link to WHOOP's own developer API, to fetch what WHOOP's export leaves
// out (above all recovery activities, which have no strain). Read access only,
// no 'offline' scope, so no refresh token: the access token lasts about an hour
// and is deleted when the fetch is done. The app's id and secret are Cloudflare
// secrets (WHOOP_CLIENT_ID, WHOOP_CLIENT_SECRET), never in the repo.
export const WHOOP = 'https://api.prod.whoop.com';
export const SCOPES = 'read:workout read:sleep read:recovery read:cycles read:profile read:body_measurement';
export const redirectOf = (request) => new URL('/whoop-link', request.url).toString();

async function sign(env, text) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(env.SYNC_TOKEN), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const m = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode('whoop link v1 ' + text)));
  return Array.from(m.slice(0, 16), (x) => x.toString(16).padStart(2, '0')).join('');
}
// The state WHOOP hands back: when it was made, signed with the sync key, so only a
// sign-in started from our own app (which has the key) is accepted, for 30 minutes.
export async function makeState(env) { const t = Date.now().toString(36); return t + '.' + (await sign(env, t)); }
export async function checkState(env, s) {
  const m = /^([0-9a-z]{6,12})\.([0-9a-f]{32})$/.exec(s || ''); if (!m) return false;
  const age = Date.now() - parseInt(m[1], 36);
  return age >= 0 && age < 30 * 60000 && (await sign(env, m[1])) === m[2];
}

export const TABLE = `CREATE TABLE IF NOT EXISTS whoop_rows (
  kind TEXT NOT NULL, key TEXT NOT NULL, day TEXT NOT NULL, data TEXT NOT NULL, updated_ms INTEGER NOT NULL,
  PRIMARY KEY (kind, key))`;
