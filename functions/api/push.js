import { json, authorized } from '../_lib/auth.js';
import { tables, get, put } from '../_lib/tables.js';
import { vapid, pushHost, sendAll, unb64 } from '../_lib/push.js';

export async function onRequestGet({ env }) { await tables(env); return json({ key: (await vapid(env)).pub }); }
// POST { subscription } to switch on, { remove: endpoint } to switch off, { test: true } to try it.
export async function onRequestPost({ request, env }) {
  let b; try { b = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  await tables(env);
  const main = await authorized(request, env);
  if (b && b.test) {
    // A test from the read key (the Home Screen copy) at most once a minute.
    if (!main && Date.now() - Number((await get(env, 'push.test')) || 0) < 60000) return json({ error: 'wait a minute' }, 429);
    await put(env, 'push.test', String(Date.now()));
    return json(await sendAll(env, { title: 'Strap', body: 'Notifications work.', tag: 'test' }));
  }
  if (b && typeof b.remove === 'string') { await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?1').bind(b.remove).run(); return json({ ok: true }); }
  const s = b && b.subscription, k = s && s.keys;
  try { if (!pushHost(s.endpoint) || s.endpoint.length > 1000 || unb64(k.p256dh).length !== 65 || unb64(k.auth).length !== 16) throw 0; }
  catch (e) { return json({ error: 'bad subscription' }, 400); }
  // At most 10 phones (sendAll reaches 10). A known phone may always renew its keys.
  const { results: n } = await env.DB.prepare('SELECT count(*) AS c, sum(endpoint = ?1) AS me FROM push_subs').bind(s.endpoint).all();
  if (n[0].c >= 10 && !n[0].me) return json({ error: 'too many phones: switch one off first' }, 409);
  await env.DB.prepare('INSERT INTO push_subs (endpoint, p256dh, auth, created_ms) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth').bind(s.endpoint, k.p256dh, k.auth, Date.now()).run();
  return json({ ok: true });
}
