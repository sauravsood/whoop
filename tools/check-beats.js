// Is the night's HRV real or beat-detection noise? Prints summary numbers only.
//   node tools/check-beats.js data.json 2026-12-30      (same data.json as screens.js; run with TZ set to the wearer's zone)
const S = require('../src/scores.js'), d = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8'));
const o = S.analyzeDay(process.argv[3], d, {}), s = o.sleep; if (!s) { console.log('no sleep found'); process.exit(); }
const rr = d.rr.filter((r) => r[0] >= s.bed && r[0] < s.wake).sort((a, b) => a[0] - b[0]), med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1], r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);
console.log('app: resting rate', r1(s.rhr), 'HRV', r1(s.hrv), 'windows', s.windows, 'breathing', r1(s.resp));
const wins = {}; for (const r of rr) (wins[Math.floor((r[0] - s.bed) / 3e5)] ||= []).push(r);
const W = Object.values(wins).filter((w) => w.length > 60);
console.log('beats covering each 5 minutes: median', r1(med(W.map((w) => w.reduce((a, r) => a + r[1], 0) / 3000))) + '%', 'lowest', r1(Math.min(...W.map((w) => w.reduce((a, r) => a + r[1], 0) / 3000))) + '%');
console.log('heart rate from beats minus heart rate from band:', r1(60000 / (rr.reduce((a, r) => a + r[1], 0) / rr.length) - med(d.hr.filter((x) => x[0] >= s.bed && x[0] < s.wake).map((x) => x[1]))));
for (const cap of [1e9, 200, 150, 100, 60]) {
  let kept = 0, all = 0; const v = [], lag = [], mad = [];
  for (const w of W) {
    const ok = w.map((r, i) => Math.abs(r[1] - med(w.slice(Math.max(0, i - 2), i + 3).map((x) => x[1]))) <= Math.min(cap, 0.2 * r[1])); all += w.length; kept += ok.filter(Boolean).length;
    const df = w.map((r, i) => (i && r[2] && ok[i] && ok[i - 1] ? r[1] - w[i - 1][1] : null)), g = df.filter((x) => x != null); if (g.length < 50) continue;
    v.push(Math.sqrt(g.reduce((a, x) => a + x * x, 0) / g.length)); mad.push(1.4826 * med(g.map(Math.abs)));
    lag.push([1, 2, 3, 4].map((l) => { let c = 0, q = 0; for (let i = l; i < df.length; i++) if (df[i] != null && df[i - l] != null) { c += df[i] * df[i - l]; q += (df[i] ** 2 + df[i - l] ** 2) / 2; } return c / q; }));
  }
  console.log('cap', cap === 1e9 ? 'none' : cap + ' ms', '| beats kept', r1(100 * kept / all) + '%', '| RMSSD median', r1(med(v)), '| from typical change', r1(med(mad)), '| changes 1 to 4 beats apart correlate', [0, 1, 2, 3].map((l) => Math.round(100 * med(lag.map((x) => x[l]))) / 100).join(' '));
}
const bpm = 60000 / (rr.reduce((a, r) => a + r[1], 0) / rr.length);
console.log('pure detection noise would give -0.5 0 0 0;', s.resp ? 'pure breathing rhythm ' + [1, 2, 3, 4].map((l) => Math.round(100 * Math.cos((2 * Math.PI * l * s.resp) / bpm)) / 100).join(' ') : 'breathing rate unknown');
