// What the band itself said in a short window: its events, its own log lines, and any
// jump in the per-second records. Read-only, prints decoded text. Long ids are masked.
//   npx wrangler d1 execute whoop --remote --json --command "SELECT seq, n, rec_len, enc, received_ms, hex(data) AS hex FROM band_records WHERE received_ms BETWEEN <from ms> AND <to ms> ORDER BY seq" > rows.json
//   node tools/band-events.js rows.json 2026-12-30T06:29:00Z 2026-12-30T06:35:00Z
// For a long span, give words to look for as well: ... 'cert|lock|token|firmware|connect'
const C = require('../src/core.js'), S = require('../src/store.js');
const NAMES = { 3: 'battery', 7: 'charging', 8: 'off charger', 9: 'on wrist', 10: 'off wrist', 13: 'clock lost', 14: 'double tap', 15: 'start-up', 16: 'clock set', 28: 'memory ready', 29: 'condition report', 31: 'paired', 63: 'battery detail', 111: 'temperature' };
const [file, a, b, words] = process.argv.slice(2), want = words ? new RegExp(words, 'i') : null, from = Date.parse(a) / 1000, to = Date.parse(b) / 1000;
if (!file || !(from < to)) { console.error('Usage: node tools/band-events.js rows.json <from, ISO time> <to, ISO time>'); process.exit(1); }
const j = JSON.parse(require('fs').readFileSync(file, 'utf8')), rows = Array.isArray(j) ? (j[0] && j[0].results) || j : j.results;
const hms = (t) => new Date(t * 1000).toISOString().slice(11, 19), mask = (s) => s.replace(/\b(?=\w*\d)[A-Za-z0-9]{8,}\b/g, '#').replace(/([0-9a-f]{2}[:-]){3,}[0-9a-f]{2}/gi, '#');
(async () => {
  const lines = [], recs = new Map(), seen = new Set(); let undated = 0, lag = null;
  for (const r of rows) {
    const list = await S.unpack({ enc: r.enc, n: r.n, len: r.rec_len, data: Buffer.from(r.hex, 'hex').toString('base64') });
    let newest = 0;
    for (const p of list) {
      if (p[0] === C.PT.history) {
        const x = C.parseRecord(p);
        if (x && x.ok && x.version === 18) { recs.set(C.recordKey(p), x); newest = Math.max(newest, x.t / 1000); }
        continue;
      }
      const key = C.hex(p); if (seen.has(key) || p.length < 12) continue; seen.add(key);
      const id = C.u16(p, 2), t = C.u32(p, 4);
      if (t < 1577836800) { undated++; if (p[0] === C.PT.event) lines.push([Infinity, 'no valid time (' + t + ')  event ' + id + ' ' + (NAMES[id] || '')]); continue; }
      if (t < from || t > to) continue;
      if (p[0] === C.PT.event) lines.push([t, 'event ' + id + ' ' + (NAMES[id] || 'unknown') + ', body ' + mask(C.hex(p.subarray(12, 24)).replace(/\s/g, '').replace(/(..)/g, '$1 ').trim())]);
      else if (p[0] === 0x32) lines.push([t, 'log   ' + mask(Array.from(p.subarray(13), (c) => (c > 31 && c < 127 ? String.fromCharCode(c) : ' ')).join('').replace(/\s+/g, ' ').trim()).slice(0, 300)]);
      else lines.push([t, 'packet 0x' + p[0].toString(16)]);
    }
    if (newest) { const l = r.received_ms / 1000 - newest; lag = lag == null ? l : Math.min(lag, l); }
  }
  const R = [...recs.values()].sort((x, y) => x.index - y.index);
  for (let i = 1; i < R.length; i++) {
    const p = R[i - 1], r = R[i], t = r.t / 1000, d = t - p.t / 1000; if (t < from || t > to) continue;
    if (d > 2 || d < 0) lines.push([t, 'RECORD time moves ' + Math.round(d) + ' s after ' + hms(p.t / 1000) + ', record number +' + (r.index - p.index)]);
    if (r.steps < p.steps) lines.push([t, 'RECORD steps ' + p.steps + ' -> ' + r.steps + ', record number +' + (r.index - p.index)]);
  }
  if (want) console.log('Only lines with: ' + words);
  let last = '', same = 0;
  lines.filter((x) => !want || want.test(x[1])).sort((x, y) => x[0] - y[0]).forEach(([t, s]) => {
    if (s === last) { same++; return; }
    if (same) console.log('          (' + same + ' more like it)');
    last = s; same = 0; console.log((t === Infinity ? '--:--:--' : hms(t)) + '  ' + s);
  });
  if (same) console.log('          (' + same + ' more like it)');
  console.log(rows.length + ' rows, ' + R.length + ' health records, ' + undated + ' other packets without a valid time.');
  console.log('Clock: the newest record in a batch was at best ' + (lag == null ? '?' : Math.round(lag)) + ' s older than its arrival (below 0 means the band\'s clock runs ahead).');
})();
