import { json } from '../_lib/auth.js';
import { tables } from '../_lib/tables.js';
import { vapid, pushHost, sendAll, unb64 } from '../_lib/push.js';

export async function onRequestGet({ env }) { await tables(env); return json({ key: (await vapid(env)).pub }); }
// POST { subscription } to switch on, { remove: endpoint } to switch off, { test: true } to try it.
export async function onRequestPost({ request, env }) {
  let b; try { b = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  await tables(env);
  if (b && b.test) return json(await sendAll(env, { title: 'Strap', body: 'Notifications work.', tag: 'test' }));
  if (b && typeof b.remove === 'string') { await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?1').bind(b.remove).run(); return json({ ok: true }); }
  const s = b && b.subscription, k = s && s.keys;
  try { if (!pushHost(s.endpoint) || s.endpoint.length > 1000 || unb64(k.p256dh).length !== 65 || unb64(k.auth).length !== 16) throw 0; }
  catch (e) { return json({ error: 'bad subscription' }, 400); }
  await env.DB.prepare('INSERT INTO push_subs (endpoint, p256dh, auth, created_ms) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth').bind(s.endpoint, k.p256dh, k.auth, Date.now()).run();
  return json({ ok: true });
}
