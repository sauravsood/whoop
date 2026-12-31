import { json } from '../_lib/auth.js';

const MAX = 5000;
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : null);
const okPairs = (a, w) => Array.isArray(a) && a.length <= MAX &&
  a.every((x) => Array.isArray(x) && x.length >= w && x.slice(0, w).every(num));

// POST { session, from: {hr, rr}, hr: [[t,bpm]], rr: [[t,ms,adj]] }
//   or { records: {...} } | { historyCheck: {...} } | { journal: {...} } | { diagnostic: {...} }
export async function onRequestPost({ request, env }) {
  let b;
  try { b = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }

  if (b && b.records) {
    const r = b.records;
    if (typeof r.id !== 'string' || !r.id || r.id.length > 200 || ![r.t0, r.t1, r.n, r.len].every(num) ||
        !/^(col|seq)(\+gz)?$/.test(r.enc) || typeof r.data !== 'string' || !r.data || r.data.length > 1500000) {
      return json({ error: 'bad records' }, 400);
    }
    let bytes;
    try { bytes = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0)); } catch (e) { return json({ error: 'bad records' }, 400); }
    const hashOf = async (x) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', x)), (v) => v.toString(16).padStart(2, '0')).join('');
    const sent = await hashOf(bytes);
    // Another browser may compress the same packets differently. Never overwrite: keep both.
    for (const id of [r.id, r.id + '.' + sent.slice(0, 16)]) {
      // Both statements go in one trip to the database: the band waits for each answer.
      const answers = await env.DB.batch([env.DB.prepare(`INSERT OR IGNORE INTO band_records (id, serial, t_first, t_last, n, rec_len, enc, data, received_ms)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`)
        .bind(id, str(r.serial, 40), r.t0, r.t1, r.n, r.len, r.enc, bytes, Date.now()),
      // Read it back: the band may erase its copy on the strength of this answer.
      env.DB.prepare('SELECT n, data FROM band_records WHERE id = ?1').bind(id)]);
      const row = answers[1].results[0];
      if (!row) continue;
      const kept = new Uint8Array(row.data), sha256 = await hashOf(kept);
      if (row.n === r.n && sha256 === sent) return json({ ok: true, stored: { n: row.n, bytes: kept.length, sha256 } });
    }
    return json({ error: 'not stored' }, 500);
  }

  if (b && b.journal) {
    const j = b.journal;
    const answers = j.answers && typeof j.answers === 'object' ? JSON.stringify(j.answers) : null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(j.day) || !answers || answers.length > 20000 || !num(j.updated)) return json({ error: 'bad journal' }, 400);
    await env.DB.prepare(`INSERT INTO journal (day, answers, updated_ms) VALUES (?1, ?2, ?3)
      ON CONFLICT(day) DO UPDATE SET answers = excluded.answers, updated_ms = excluded.updated_ms
      WHERE excluded.updated_ms >= updated_ms`).bind(j.day, answers, j.updated).run();
    return json({ ok: true });
  }

  if (b && b.historyCheck) {
    const h = b.historyCheck;
    if (!num(h.t)) return json({ error: 'bad history check' }, 400);
    await env.DB.prepare('INSERT OR REPLACE INTO history_checks (t_ms, serial, firmware, records, used, status) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(h.t, str(h.serial, 40), str(h.firmware, 40), num(h.records) ? h.records : null, num(h.used) ? h.used : null, str(h.status, 40))
      .run();
    return json({ ok: true });
  }

  if (b && b.diagnostic) {
    const d = b.diagnostic;
    if (!num(d.t) || typeof d.text !== 'string') return json({ error: 'bad diagnostic' }, 400);
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS diagnostics (t_ms INTEGER PRIMARY KEY, version TEXT, text TEXT NOT NULL)').run();
    // Two logs from the same millisecond are both kept, and a long one loses its oldest lines.
    await env.DB.prepare(`INSERT INTO diagnostics (t_ms, version, text) VALUES (
      CASE WHEN EXISTS (SELECT 1 FROM diagnostics WHERE t_ms = ?1) THEN (SELECT max(t_ms) + 1 FROM diagnostics) ELSE ?1 END, ?2, ?3)`)
      .bind(d.t, str(d.version, 20), d.text.slice(-60000)).run();
    // Logs are only for fault finding: keep the newest 300, so they never fill the database.
    await env.DB.prepare('DELETE FROM diagnostics WHERE t_ms <= (SELECT t_ms FROM diagnostics ORDER BY t_ms DESC LIMIT 1 OFFSET 300)').run();
    return json({ ok: true });
  }

  const s = b && b.session, from = (b && b.from) || {};
  const hr = (b && b.hr) || [], rr = (b && b.rr) || [];
  if (!s || !num(s.id) || !num(s.start) || !num(s.end) || !num(from.hr) || !num(from.rr) ||
      !okPairs(hr, 2) || !okPairs(rr, 2)) {
    return json({ error: 'bad session' }, 400);
  }
  const now = Date.now();
  const stmts = [
    env.DB.prepare(`INSERT INTO sessions (id, start_ms, end_ms, source, serial, firmware, updated_ms)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
      ON CONFLICT(id) DO UPDATE SET end_ms = max(end_ms, excluded.end_ms),
        serial = coalesce(excluded.serial, serial), firmware = coalesce(excluded.firmware, firmware),
        updated_ms = excluded.updated_ms`)
      .bind(s.id, s.start, s.end, s.source === 'demo' ? 'demo' : 'band', str(s.serial, 40), str(s.firmware, 40), now),
  ];
  if (hr.length || rr.length) {
    const ts = hr.map((x) => x[0]).concat(rr.map((x) => x[0]));
    // A retry from the same place may carry more points than the copy that already arrived
    // (the session grew while the answer was lost): the longer one replaces it, never the shorter.
    stmts.push(env.DB.prepare(`INSERT INTO chunks
      (session_id, hr_from, rr_from, t_first, t_last, hr_count, rr_count, hr, rr, received_ms)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
      ON CONFLICT(session_id, hr_from, rr_from) DO UPDATE SET t_first = excluded.t_first, t_last = excluded.t_last,
        hr_count = excluded.hr_count, rr_count = excluded.rr_count, hr = excluded.hr, rr = excluded.rr, received_ms = excluded.received_ms
      WHERE excluded.hr_count >= chunks.hr_count AND excluded.rr_count >= chunks.rr_count
        AND (excluded.hr_count > chunks.hr_count OR excluded.rr_count > chunks.rr_count)`)
      .bind(s.id, from.hr, from.rr, Math.min(...ts), Math.max(...ts), hr.length, rr.length,
        JSON.stringify(hr.map((x) => [x[0], x[1]])), JSON.stringify(rr.map((x) => [x[0], x[1], x[2] ? 1 : 0])), now));
    // Read it back in the same trip: the phone carries on from what the database really holds.
    stmts.push(env.DB.prepare('SELECT hr_count, rr_count FROM chunks WHERE session_id = ?1 AND hr_from = ?2 AND rr_from = ?3').bind(s.id, from.hr, from.rr));
  }
  const answers = await env.DB.batch(stmts);
  const row = stmts.length > 1 ? answers[2].results[0] : null;
  if (stmts.length > 1 && !row) return json({ error: 'not stored' }, 500);
  return json({ ok: true, stored: row ? { hr: row.hr_count, rr: row.rr_count } : { hr: 0, rr: 0 } });
}
