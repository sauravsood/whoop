import { json } from '../_lib/auth.js';
import { tables, days } from '../_lib/tables.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
// POST { days: [{ day, data }] }: what the app worked out for each day.
export async function onRequestPost({ request, env }) {
  let b; try { b = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  const list = b && b.days;
  if (!Array.isArray(list) || !list.length || list.length > 60) return json({ error: 'bad days' }, 400);
  const now = Date.now(), stmts = [];
  await tables(env);
  for (const d of list) {
    const data = d && d.data && typeof d.data === 'object' ? JSON.stringify(d.data) : '';
    if (!data || !DAY.test(d.day) || data.length > 12000) return json({ error: 'bad days' }, 400);
    stmts.push(env.DB.prepare('INSERT INTO daily (day, data, updated_ms) VALUES (?1, ?2, ?3) ON CONFLICT(day) DO UPDATE SET data = excluded.data, updated_ms = excluded.updated_ms').bind(d.day, data, now));
  }
  await env.DB.batch(stmts);
  return json({ ok: true, days: list.length });
}
// GET ?days=7: the newest days first.
export async function onRequestGet({ request, env }) {
  await tables(env);
  const n = Math.min(60, Math.max(1, +new URL(request.url).searchParams.get('days') || 7));
  return json({ days: await days(env, n) });
}
