// GET /api/export: every sample as CSV (session_start, time, kind, value).
export async function onRequestGet({ env }) {
  const { results } = await env.DB.prepare(
    'SELECT session_id, hr, rr FROM chunks ORDER BY session_id, hr_from, rr_from').all();
  const iso = (t) => new Date(t).toISOString();
  let out = 'session_start,time,kind,value\n';
  for (const c of results) {
    const id = iso(c.session_id);
    for (const [t, v] of JSON.parse(c.hr)) out += `${id},${iso(t)},hr_bpm,${v}\n`;
    for (const [t, v] of JSON.parse(c.rr)) out += `${id},${iso(t)},rr_ms,${v}\n`;
  }
  return new Response(out, { headers: { 'content-type': 'text/csv', 'cache-control': 'no-store',
    'content-disposition': 'attachment; filename="whoop-export.csv"' } });
}
