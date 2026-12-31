import { json } from '../_lib/auth.js';

// Rows from WHOOP's own data export (src/whoop.js), kept apart from what the
// band recorded. One row per cycle, sleep, workout or journal answer, keyed by
// its start time, so a repeated import or upload is a no-op. A 'snapshot' row
// holds WHOOP's own totals and records as its app showed them on one date,
// and a 'badges' row the badge counts it showed (src/badges.js). A 'healthspan'
// row holds WHOOP's weekly ages and paces as read off its Healthspan graphs. Rows of kind
// 'api_<type>' come from WHOOP's developer API (whoop-link.js); its short-lived
// access token (kind 'link') is never sent out from here.
const TABLE = `CREATE TABLE IF NOT EXISTS whoop_rows (
  kind TEXT NOT NULL, key TEXT NOT NULL, day TEXT NOT NULL, data TEXT NOT NULL, updated_ms INTEGER NOT NULL,
  PRIMARY KEY (kind, key))`;
const KINDS = ['cycle', 'sleep', 'workout', 'journal', 'snapshot', 'badges', 'healthspan', 'trends'];
const PAGE = 500;

// POST { rows: [{ kind, key, day, data }] }, at most 500 at a time.
export async function onRequestPost({ request, env }) {
  let b;
  try { b = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  const rows = b && b.rows;
  if (!Array.isArray(rows) || !rows.length || rows.length > PAGE) return json({ error: 'bad rows' }, 400);
  const now = Date.now(), stmts = [];
  for (const r of rows) {
    const data = r && r.data && typeof r.data === 'object' ? JSON.stringify(r.data) : null;
    if (!KINDS.includes(r.kind) || typeof r.key !== 'string' || !r.key || r.key.length > 600 ||
        !(r.day === '' || /^\d{4}-\d{2}-\d{2}$/.test(r.day)) || !data || data.length > 8000) return json({ error: 'bad rows' }, 400);
    stmts.push(env.DB.prepare(`INSERT INTO whoop_rows (kind, key, day, data, updated_ms) VALUES (?1, ?2, ?3, ?4, ?5)
      ON CONFLICT(kind, key) DO UPDATE SET day = excluded.day, data = excluded.data, updated_ms = excluded.updated_ms
      WHERE data <> excluded.data`).bind(r.kind, r.key, r.day, data, now));
  }
  await env.DB.prepare(TABLE).run();
  await env.DB.batch(stmts);
  return json({ ok: true, rows: rows.length });
}

// GET /api/whoop?after=<kind>:<key> pages through every row, 500 at a time.
export async function onRequestGet({ request, env }) {
  await env.DB.prepare(TABLE).run();
  const after = new URL(request.url).searchParams.get('after') || '', i = after.indexOf(':');
  const k = i < 0 ? '' : after.slice(0, i), key = i < 0 ? '' : after.slice(i + 1);
  const { results } = await env.DB.prepare(`SELECT kind, key, day, data FROM whoop_rows
    WHERE kind <> 'link' AND (kind > ?1 OR (kind = ?1 AND key > ?2)) ORDER BY kind, key LIMIT ${PAGE}`).bind(k, key).all();
  const out = results.map((r) => ({ kind: r.kind, key: r.key, day: r.day, data: JSON.parse(r.data) }));
  const last = out[out.length - 1];
  return json({ rows: out, next: out.length === PAGE ? last.kind + ':' + last.key : null });
}
