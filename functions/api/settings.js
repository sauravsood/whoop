import { json } from '../_lib/auth.js';
import { tables } from '../_lib/tables.js';

// Your details and choices in the app (src/app.js, "settings copy"), one row per
// setting in the small `outside` table, so a new or cleared phone gets them back.
// Main key only (see _middleware.js). The newest change of each setting wins.
const NAME = /^strap\.[a-z.]{2,40}\.v\d$/, PRE = 'set:';

export async function onRequestGet({ env }) {
  await tables(env);
  const { results } = await env.DB.prepare("SELECT k, v FROM outside WHERE k LIKE 'set:%'").all();
  return json({ settings: Object.fromEntries(results.map((r) => [r.k.slice(PRE.length), JSON.parse(r.v)])) });
}

// POST { settings: { name: { v, at } } }
export async function onRequestPost({ request, env }) {
  let b;
  try { b = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  const list = b && b.settings && typeof b.settings === 'object' ? Object.entries(b.settings) : [];
  if (!list.length || list.length > 30) return json({ error: 'bad settings' }, 400);
  const rows = [];
  for (const [k, x] of list) {
    if (!NAME.test(k) || !x || x.v == null || !Number.isFinite(x.at)) return json({ error: 'bad settings' }, 400);
    const v = JSON.stringify({ v: x.v, at: x.at });
    if (v.length > 20000) return json({ error: 'bad settings' }, 400);
    rows.push([PRE + k, v]);
  }
  await tables(env);
  await env.DB.batch(rows.map(([k, v]) => env.DB.prepare(`INSERT INTO outside (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = excluded.v
    WHERE json_extract(excluded.v, '$.at') >= json_extract(outside.v, '$.at')`).bind(k, v)));
  return json({ ok: true });
}
