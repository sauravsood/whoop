import { json } from '../_lib/auth.js';

// GET: the newest sessions with sample counts, for checking what reached the cloud.
//   ?before=<start_ms> goes on from there (a new phone pages through all of them).
// GET ?id=<session id>&after=<n>: the session's samples, a few chunks at a time,
//   so a new or wiped phone gets its live sessions back. after = chunks already read.
export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  if (q.get('id') != null) {
    const id = Number(q.get('id')), after = Math.max(0, Number(q.get('after')) || 0);
    if (!Number.isSafeInteger(id)) return json({ error: 'bad id' }, 400);
    const { results } = await env.DB.prepare(`SELECT hr_from, rr_from, hr_count, rr_count, hr, rr FROM chunks
      WHERE session_id = ?1 ORDER BY hr_from, rr_from LIMIT 20 OFFSET ?2`).bind(id, after).all();
    return json({ chunks: results.map((c) => ({ hr_from: c.hr_from, rr_from: c.rr_from, hr: JSON.parse(c.hr), rr: JSON.parse(c.rr) })) });
  }
  const limit = Math.min(500, Number(q.get('limit')) || 100), before = Number(q.get('before')) || 8.64e15;
  const { results } = await env.DB.prepare(`SELECT s.id, s.start_ms, s.end_ms, s.source, s.serial, s.firmware,
      coalesce(sum(c.hr_count), 0) AS hr_samples, coalesce(sum(c.rr_count), 0) AS rr_samples
    FROM sessions s LEFT JOIN chunks c ON c.session_id = s.id
    WHERE s.start_ms < ?2
    GROUP BY s.id ORDER BY s.start_ms DESC LIMIT ?1`).bind(limit, before).all();
  return json({ sessions: results });
}
