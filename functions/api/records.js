import { json } from '../_lib/auth.js';

function toB64(data) {
  const b = data instanceof Uint8Array ? data : new Uint8Array(data);
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
  return btoa(s);
}

// GET /api/records?after=<seq>: stored band records, a few rows at a time, so a
// new or wiped phone can fetch its history back.
export async function onRequestGet({ request, env }) {
  const after = Number(new URL(request.url).searchParams.get('after')) || 0;
  const { results } = await env.DB.prepare(`SELECT seq, id, t_first, t_last, n, rec_len, enc, data
    FROM band_records WHERE seq > ?1 ORDER BY seq LIMIT 5`).bind(after).all();
  return json({ records: results.map((r) => ({ seq: r.seq, id: r.id, t0: r.t_first, t1: r.t_last, n: r.n, len: r.rec_len, enc: r.enc, data: toB64(r.data) })) });
}
