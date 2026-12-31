// Why do stages with movement differ from stages by heart rate, and are oxygen readings lost?
// node tools/check-night.js data.json YYYY-MM-DD    (same data.json as tools/screens.js, with accel and spo2)
// Prints summaries only. Keep the output out of the repo.
process.env.TZ = process.env.STRAP_TZ || 'Asia/Kolkata'; // days are cut at the wearer's midnight, wherever this runs
const fs = require('fs'), path = require('path'), S = require(path.join(__dirname, '../src/scores.js')), C = require(path.join(__dirname, '../src/core.js'));
const d = JSON.parse(fs.readFileSync(process.argv[2])), key = process.argv[3], w = S.dayWindow(key), cut = {};
for (const k of ['hr', 'rr', 'motion', 'accel', 'temp', 'steps', 'sleep', 'spo2']) cut[k] = (d[k] || []).filter((x) => x[0] >= w.from && x[0] < w.to).sort((a, b) => a[0] - b[0]);
const s = S.analyzeDay(key, cut, {}).sleep; if (!s) { console.log('no sleep found on ' + key); process.exit(); }
const n = Math.floor((s.wake - s.bed) / 30000), sum = Array(n).fill(0), c = Array(n).fill(0), pct = (v) => Math.round(100 * v) + '%', q = (v, p) => { const x = v.slice().sort((a, b) => a - b); return x.length ? +x[Math.min(x.length - 1, Math.floor(p * x.length))].toFixed(4) : null; };
for (const x of cut.hr) { const i = Math.floor((x[0] - s.bed) / 30000); if (i >= 0 && i < n && x[1] >= 25 && x[1] <= 230) { sum[i] += x[1]; c[i]++; } }
const h = sum.map((x, i) => (c[i] ? x / c[i] : null)); for (let i = 1; i < n; i++) if (h[i] == null) h[i] = h[i - 1]; for (let i = n - 2; i >= 0; i--) if (h[i] == null) h[i] = h[i + 1];
const night = cut.accel.filter((x) => x[0] >= s.bed && x[0] < s.wake), step = [], size = [], jump = [];
night.forEach((x, i) => { size.push(Math.hypot(x[1], x[2], x[3])); if (i) { step.push((x[0] - night[i - 1][0]) / 1000); jump.push(Math.hypot(x[1] - night[i - 1][1], x[2] - night[i - 1][2], x[3] - night[i - 1][3])); } });
console.log('movement: ' + night.length + ' samples for ' + Math.round((s.wake - s.bed) / 1000) + ' s. Seconds apart 5/50/95/max: ' + [0.05, 0.5, 0.95, 1].map((p) => q(step, p)).join(' / '));
console.log('size of the vector, should be near 1 g, 5/50/95: ' + [0.05, 0.5, 0.95].map((p) => q(size, p)).join(' / '));
console.log('change a second in g, 50/75/90/95/99/max: ' + [0.5, 0.75, 0.9, 0.95, 0.99, 1].map((p) => q(jump, p)).join(' / '));
const m = S.moves(cut.accel, s.bed, n); if (!m) { console.log('too little movement data'); process.exit(); }
const share = (l, f) => l.filter(f).length / l.length;
console.log('30 s pieces that moved: more than a tenth of the seconds over 0.02 g ' + pct(share(m, (x) => x[0] > 0.1)) + ' (lab 7%), any second over 0.1 g ' + pct(share(m, (x) => x[1] > 0)) + ' (lab 7%), arm turned over 0.05 ' + pct(share(m, (x) => x[2] > 0.05)) + ' (lab 6%)');
let run = 0, runs = []; m.forEach((x) => { if (x[0] > 0.1) { if (run) runs.push(run / 2); run = 0; } else run++; }); if (run) runs.push(run / 2);
console.log('still stretches: ' + runs.length + ', longest ' + Math.max(...runs) + ' min (lab, middle night 57)');
const show = (name, st) => { const k = (x) => st.split(x).length - 1, t = k('l') + k('d') + k('r'); console.log(name.padEnd(34) + 'awake ' + k('w') / 2 + ' min, of sleep: light ' + pct(k('l') / t) + ', deep ' + pct(k('d') / t) + ', REM ' + pct(k('r') / t)); return st; };
const by = show('heart rate alone', S.stagesOf(h)), full = show('with movement', S.stagesOf(h, m));
show('movement, no turning', S.stagesOf(h, m.map((x) => [x[0], x[1], 0]))); show('movement, turning only', S.stagesOf(h, m.map((x) => [0, 0, x[2]]))); show('movement, only over 0.1 g', S.stagesOf(h, m.map((x) => [x[1], x[1], 0]))); show('movement set to none', S.stagesOf(h, m.map(() => [0, 0, 0])));
console.log('by half hour: heart rate | moved, over 0.1 g, turned | stages by heart rate | with movement');
for (let i = 0; i < n; i += 60) { const p = m.slice(i, i + 60), one = (st) => { const x = st.slice(i, i + 60); return ['w', 'l', 'd', 'r'].map((k) => k + Math.round((x.split(k).length - 1) / 2)).join(' '); }; console.log(String(i / 2).padStart(4) + ' min | ' + Math.round(h.slice(i, i + 60).reduce((a, x) => a + x, 0) / p.length) + ' | ' + pct(share(p, (x) => x[0] > 0.1)) + ' ' + pct(share(p, (x) => x[1] > 0)) + ' ' + pct(share(p, (x) => x[2] > 0.05)) + ' | ' + one(by) + ' | ' + one(full)); }
// oxygen: every run of possible values, split where nothing possible came for 5 s
const wins = []; for (const x of cut.spo2) { if (x[1] < 70 || x[1] > 100) continue; const l = wins[wins.length - 1]; if (l && x[0] - l[l.length - 1][0] <= 5000) l.push(x); else wins.push([x]); }
const kept = C.oxygenOf(cut.spo2).filter((x) => x[0] >= s.bed && x[0] < s.wake);
console.log('oxygen: ' + kept.length + ' readings kept in bed. Runs of possible values, minutes from bed: length in s, lowest-highest, share that is one same value, kept or not');
wins.forEach((l) => { const v = l.map((x) => x[1]), t = {}; v.forEach((x) => { t[x] = (t[x] || 0) + 1; }); console.log('  ' + Math.round((l[0][0] - s.bed) / 60000) + ': ' + l.length + ' s, ' + Math.min(...v) + '-' + Math.max(...v) + ', ' + pct(Math.max(...Object.values(t)) / v.length) + ', ' + (kept.some((x) => x[0] >= l[0][0] && x[0] <= l[l.length - 1][0]) ? 'kept' : 'dropped')); });
