// Do the movement and raw blood oxygen fields hold real readings? Prints summary numbers only.
//   npx wrangler d1 execute whoop --remote --json --command "SELECT seq, n, rec_len, enc, received_ms, hex(data) AS hex FROM band_records ORDER BY seq" > rows.json
//   node tools/check-sensors.js rows.json
const C = require('../src/core.js'), S = require('../src/store.js');
const j = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8')), rows = Array.isArray(j) ? (j[0] && j[0].results) || j : j.results;
const q = (a, p) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const r3 = (x) => (x == null ? '-' : Math.round(x * 1000) / 1000), five = (a) => [0, 0.1, 0.5, 0.9, 1].map((p) => r3(q(a, p))).join(' / ');
const STATE = ['awake', 'still', 'asleep', 'up'];
(async () => {
  const seen = new Map();
  for (const row of rows) for (const p of await S.unpack({ enc: row.enc, n: row.n, len: row.rec_len, data: Buffer.from(row.hex, 'hex').toString('base64') })) {
    const x = C.parseRecord(p); if (x && x.ok && x.version === 18 && p.length >= 109) seen.set(C.recordKey(p), [x, p]);
  }
  const all = [...seen.values()].sort((a, b) => a[0].t - b[0].t), R = all.map((x) => x[0]); if (!R.length) return console.log('no records');
  console.log(R.length + ' records, ' + new Date(R[0].t).toISOString().slice(0, 16) + ' to ' + new Date(R[R.length - 1].t).toISOString().slice(0, 16));
  console.log('Spread shown as lowest / 10% / middle / 90% / highest.');
  const share = (f) => Math.round((1000 * R.filter(f).length) / R.length) / 10 + '%';
  console.log('\nMOVEMENT: acceleration present in ' + share((r) => r.accel) + ', motion value in ' + share((r) => r.motion != null));
  const turn = (i) => { const a = R[i - 1], b = R[i]; if (!a || !a.accel || !b.accel || b.t - a.t > 1500) return null; return Math.hypot(...b.accel.map((v, k) => v - a.accel[k])); };
  const T = R.map((_, i) => turn(i));
  console.log('size of the acceleration (gravity should make it about 1 when still): ' + five(R.filter((r) => r.accel).map((r) => Math.hypot(...r.accel))));
  const step = R.map((r, i) => i > 0 && r.t - R[i - 1].t < 1500 && r.steps > R[i - 1].steps && r.steps - R[i - 1].steps < 6);
  const group = (name, f) => { const ix = R.map((_, i) => i).filter(f); console.log('  ' + name.padEnd(8) + String(ix.length).padStart(7) + ' s | change per second ' + five(ix.map((i) => T[i]).filter((x) => x != null)) + ' | motion ' + five(ix.map((i) => R[i].motion).filter((x) => x != null)) + ' | heart rate middle ' + r3(q(ix.map((i) => R[i].hr).filter(Boolean), 0.5))); };
  STATE.forEach((n, k) => group(n, (i) => R[i].sleep === k)); group('stepping', (i) => step[i]);
  const O = R.filter((r) => r.spo2Raw);
  console.log('\nBLOOD OXYGEN, raw byte 74: not zero in ' + share((r) => r.spo2Raw) + ', different values: ' + new Set(R.map((r) => r.spo2Raw)).size);
  STATE.forEach((n, k) => { const a = O.filter((r) => r.sleep === k).map((r) => r.spo2Raw); console.log('  ' + n.padEnd(8) + String(a.length).padStart(7) + ' | ' + five(a)); });
  const cnt = {}; R.forEach((r) => (cnt[r.spo2Raw] = (cnt[r.spo2Raw] || 0) + 1));
  console.log('  most common values: ' + Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([v, n]) => v + ' x' + n).join(', '));
  console.log('  as bits, share set: ' + [7, 6, 5, 4, 3, 2, 1, 0].map((b) => 'b' + b + ' ' + share((r) => (r.spo2Raw >> b) & 1)).join(', '));
  let runs = 0; for (let i = 1; i < R.length; i++) if (R[i].spo2Raw !== R[i - 1].spo2Raw) runs++;
  console.log('  changes from one second to the next in ' + Math.round((1000 * runs) / R.length) / 10 + '% of seconds (a real reading moves slowly)');
  // Reported elsewhere: a percentage from 87 to 100 in windows of about 30 s, some 20 minutes apart, asleep; other values are status codes.
  const W0 = []; R.forEach((r) => { if (r.spo2Raw < 70 || r.spo2Raw > 100) return; const w = W0[W0.length - 1]; if (w && r.t - w.b < 5000) { w.b = r.t; w.v.push(r.spo2Raw); w.s.push(r.sleep); } else W0.push({ a: r.t, b: r.t, v: [r.spo2Raw], s: [r.sleep] }); });
  const gaps = W0.slice(1).map((w, i) => Math.round((w.a - W0[i].a) / 60000)), secs = W0.map((w) => w.v.length);
  console.log('  windows with values from 70 to 100: ' + W0.length + '; seconds in each ' + five(secs) + '; minutes between starts ' + five(gaps) + '; share asleep or still ' + (W0.length ? Math.round((100 * W0.filter((w) => q(w.s, 0.5) === 1 || q(w.s, 0.5) === 2).length) / W0.length) : '-') + '%');
  console.log('  middle value of each window ' + five(W0.map((w) => q(w.v, 0.5))) + '; spread inside a window ' + five(W0.map((w) => q(w.v, 0.95) - q(w.v, 0.05))));
  const near = {}; R.forEach((r, i) => { if (r.spo2Raw && (r.spo2Raw < 70 || r.spo2Raw > 100)) near[r.spo2Raw] = (near[r.spo2Raw] || 0) + 1; });
  console.log('  other values: ' + (Object.entries(near).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([v, n]) => v + ' x' + n).join(', ') || 'none'));
  console.log('\nUNDECODED BYTES asleep and awake (offset: different values, middle asleep, middle awake)');
  const known = (o) => (o >= 14 && o < 24) || (o >= 33 && o < 51) || o === 55 || o === 65 || o === 66 || o === 73 || o === 74 || o >= 105, out = [];
  const A = all.filter((x) => x[0].sleep === 2), W = all.filter((x) => x[0].sleep === 0);
  for (let o = 13; o < 109; o++) { if (known(o)) continue; const v = new Set(all.map((x) => x[1][o])).size; if (v > 1) out.push(o + ': ' + v + ', ' + q(A.map((x) => x[1][o]), 0.5) + ', ' + q(W.map((x) => x[1][o]), 0.5)); }
  for (let i = 0; i < out.length; i += 6) console.log('  ' + out.slice(i, i + 6).join('   '));
})();
