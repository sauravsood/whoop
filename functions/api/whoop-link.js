// The app's side of the one-off WHOOP API fetch (behind the sync key).
// POST { action: 'start' } gives WHOOP's sign-in address.
// POST { action: 'pull', type, next } fetches up to 20 pages of one record type and
//   saves each record whole as a whoop_rows row of kind 'api_<type>'.
// POST { action: 'done' } deletes the access token.
import { json } from '../_lib/auth.js';
import { WHOOP, SCOPES, TABLE, makeState, redirectOf } from '../_lib/whoop-link.js';

const PATHS = { workout: '/developer/v2/activity/workout', sleep: '/developer/v2/activity/sleep', recovery: '/developer/v2/recovery', cycle: '/developer/v2/cycle',
  profile: '/developer/v2/user/profile/basic', body: '/developer/v2/user/measurement/body' };
const ONE = { profile: 1, body: 1 }, PAGES = 20;

// The local date a record starts on, from its own offset ("+05:30").
function dayOf(rec) {
  const s = rec.start || rec.created_at; if (!s) return '';
  const t = Date.parse(s); if (!Number.isFinite(t)) return '';
  const m = /^([+-])(\d\d):?(\d\d)$/.exec(rec.timezone_offset || ''), off = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
  return new Date(t + off * 60000).toISOString().slice(0, 10);
}
const keyOf = (type, rec) => String(type === 'recovery' ? (rec.cycle_id != null ? rec.cycle_id : rec.sleep_id) : rec.id != null ? rec.id : rec.user_id != null ? rec.user_id : 'one');

export async function onRequestPost({ request, env }) {
  let b; try { b = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  if (b.action === 'start') {
    if (!env.WHOOP_CLIENT_ID || !env.WHOOP_CLIENT_SECRET) return json({ error: 'keys missing' }, 503);
    const u = new URL(WHOOP + '/oauth/oauth2/auth');
    u.search = new URLSearchParams({ response_type: 'code', client_id: env.WHOOP_CLIENT_ID, redirect_uri: redirectOf(request), scope: SCOPES, state: await makeState(env) }).toString();
    return json({ url: u.toString() });
  }
  await env.DB.prepare(TABLE).run();
  if (b.action === 'done') { await env.DB.prepare(`DELETE FROM whoop_rows WHERE kind = 'link'`).run(); return json({ ok: true }); }
  if (b.action !== 'pull' || !Object.hasOwn(PATHS, b.type)) return json({ error: 'bad action' }, 400);
  const row = (await env.DB.prepare(`SELECT data FROM whoop_rows WHERE kind = 'link' AND key = 'token'`).all()).results[0];
  const tok = row && JSON.parse(row.data);
  if (!tok || !tok.access || tok.until < Date.now()) return json({ error: 'not linked' }, 409);
  let next = typeof b.next === 'string' ? b.next : '', saved = 0, pages = 0;
  const stmts = [], now = Date.now(); let wait = false;
  const save = (rec) => {
    const key = keyOf(b.type, rec), data = JSON.stringify({ kind: 'api_' + b.type, key, day: dayOf(rec), raw: rec });
    if (data.length > 8000) return; // never seen; a record this big is left for the next fetch to report
    stmts.push(env.DB.prepare(`INSERT INTO whoop_rows (kind, key, day, data, updated_ms) VALUES (?1, ?2, ?3, ?4, ?5)
      ON CONFLICT(kind, key) DO UPDATE SET day = excluded.day, data = excluded.data, updated_ms = excluded.updated_ms WHERE data <> excluded.data`)
      .bind('api_' + b.type, key, dayOf(rec), data, now));
    saved++;
  };
  do {
    const u = new URL(WHOOP + PATHS[b.type]);
    if (!ONE[b.type]) { u.searchParams.set('limit', '25'); if (next) u.searchParams.set('nextToken', next); }
    const r = await fetch(u, { headers: { authorization: 'Bearer ' + tok.access } });
    if (r.status === 401) return json({ error: 'not linked' }, 409);
    if (r.status === 429) { wait = true; break; } // too fast: the app waits and goes on from the same page
    if (!r.ok) return json({ error: 'whoop ' + r.status, saved }, 502);
    const j = await r.json(); pages++;
    if (ONE[b.type]) { save(j); next = ''; break; }
    (j.records || []).forEach(save); next = j.next_token || '';
  } while (next && pages < PAGES);
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  return json({ saved, next: next || null, pages, wait });
}
