import { json } from '../_lib/auth.js';

// The full GPS route of an activity (every point), so a new or cleared phone gets it back.
// The journal keeps a thinner copy that fits the day; this one is for the Strava file.
// Main key only (see _middleware.js): location is sensitive, so the read key can't open it.
// data is src/logging.js's encoding (Google polyline characters, about 10 per point):
// a 6-hour route is under 50 kB, so years of daily routes stay far below D1's 500 MB.
const SQL = 'CREATE TABLE IF NOT EXISTS routes (start INTEGER PRIMARY KEY, day TEXT NOT NULL, data TEXT NOT NULL, updated_ms INTEGER NOT NULL)';
const MAX = 1000000; // characters, about 100,000 points

// GET: { routes: [{ start, day, len }] }   GET ?start=N: { start, day, data }
export async function onRequestGet({ request, env }) {
  await env.DB.prepare(SQL).run();
  const s = new URL(request.url).searchParams.get('start');
  if (s != null) {
    const { results } = await env.DB.prepare('SELECT start, day, data FROM routes WHERE start = ?1').bind(Number(s)).all();
    return results[0] ? json(results[0]) : json({ error: 'not found' }, 404);
  }
  const { results } = await env.DB.prepare('SELECT start, day, length(data) AS len FROM routes ORDER BY start DESC').all();
  return json({ routes: results });
}

// POST { route: { start, day, data } }. The same start again replaces it.
export async function onRequestPost({ request, env }) {
  let b;
  try { b = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
  const r = b && b.route;
  if (!r || !Number.isSafeInteger(r.start) || r.start <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(r.day || '') || typeof r.data !== 'string' || !r.data.length || r.data.length > MAX || !/^[?-~]+$/.test(r.data)) return json({ error: 'bad route' }, 400);
  await env.DB.prepare(SQL).run();
  await env.DB.prepare(`INSERT INTO routes (start, day, data, updated_ms) VALUES (?1, ?2, ?3, ?4)
    ON CONFLICT(start) DO UPDATE SET day = excluded.day, data = excluded.data, updated_ms = excluded.updated_ms`).bind(r.start, r.day, r.data, Date.now()).run();
  return json({ ok: true });
}
