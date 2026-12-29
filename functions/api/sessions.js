import { json } from '../_lib/auth.js';

// The newest sessions with sample counts, for checking what reached the cloud.
export async function onRequestGet({ request, env }) {
  const limit = Math.min(500, Number(new URL(request.url).searchParams.get('limit')) || 100);
  const { results } = await env.DB.prepare(`SELECT s.id, s.start_ms, s.end_ms, s.source, s.serial, s.firmware,
      coalesce(sum(c.hr_count), 0) AS hr_samples, coalesce(sum(c.rr_count), 0) AS rr_samples
    FROM sessions s LEFT JOIN chunks c ON c.session_id = s.id
    GROUP BY s.id ORDER BY s.start_ms DESC LIMIT ?1`).bind(limit).all();
  return json({ sessions: results });
}
