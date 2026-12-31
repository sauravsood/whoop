// Compares ways of finding sleep stages on real nights, and shows what the stress line rests on after waking.
//   node tools/compare-nights.js data.json profile.json YYYY-MM-DD [YYYY-MM-DD ...]
// data.json as for tools/screens.js, profile.json as for its --profile. Prints summaries only: keep them out of the repo.
// stage-candidate.json is a model trained on the same lab nights as src/scores.js, with varied copies of them
// (larger swings, restless spells, waking in between). The app does not use it.
process.env.TZ = process.env.STRAP_TZ || 'Asia/Kolkata'; // days are cut at the wearer's midnight, wherever this runs
const fs = require('fs'), path = require('path'), app = path.join(__dirname, '..'), [file, prof, ...keys] = process.argv.slice(2);
const appAt = path.resolve(app); const S = require(path.join(appAt, 'src/scores.js')), p = require(path.join(appAt, 'tools/profile.js'))(prof), MODEL = JSON.parse(fs.readFileSync(path.join(__dirname, 'stage-candidate.json')));
const SRC = fs.readFileSync(path.join(appAt, 'src/scores.js'), 'utf8'), i0 = SRC.indexOf('  const SM = {'), i1 = SRC.indexOf(' };', i0) + 3, cut0 = SRC.indexOf('    b: [', i0);
const sm = SRC.slice(i0, i1), rest = /, a: \[\[[\s\S]*?pi: \[[^\]]*\]/.exec(sm)[0];
const m2 = { exports: {} }; new Function('module', 'exports', SRC.slice(0, i0) + '  const SM = { w: ' + JSON.stringify(MODEL.w) + ', b: ' + JSON.stringify(MODEL.b) + rest + ' };' + SRC.slice(i1))(m2, m2.exports); const V = m2.exports;
const d = JSON.parse(fs.readFileSync(path.resolve(file))), pct = (v) => Math.round(100 * v) + '%', qt = (v, q) => { const x = v.slice().sort((a, b) => a - b); return x.length ? x[Math.min(x.length - 1, Math.floor(q * x.length))] : null; }, f1 = (v) => (v == null ? '--' : (+v).toFixed(1));
const NAMES = ['hr', 'rr', 'motion', 'accel', 'temp', 'steps', 'sleep', 'activity', 'quality', 'spo2'], days = [], MIN = 60000;
for (const key of keys) { const w = S.dayWindow(key), cut = {}; for (const k of NAMES) cut[k] = (d[k] || []).filter((x) => x[0] >= w.from && x[0] < w.to).sort((a, b) => a[0] - b[0]); days.push([key, cut, S.analyzeDay(key, cut, p)]); }
const done = S.finalize(days.map((x) => x[2]), p);
days.forEach(([key, cut], di) => {
  const o = done[di], s = o.sleep; console.log('\n===== ' + key); if (!s) return console.log('no sleep');
  const n = Math.floor((s.wake - s.bed) / 30000), sum = Array(n).fill(0), c = Array(n).fill(0);
  for (const x of cut.hr) { const i = Math.floor((x[0] - s.bed) / 30000); if (i >= 0 && i < n && x[1] >= 25 && x[1] <= 230) { sum[i] += x[1]; c[i]++; } }
  const h = sum.map((x, i) => (c[i] ? x / c[i] : null)); for (let i = 1; i < n; i++) if (h[i] == null) h[i] = h[i - 1]; for (let i = n - 2; i >= 0; i--) if (h[i] == null) h[i] = h[i + 1];
  const st = s.stages || '', wake = st.split('').map((x) => x === 'w'); // as the app settled it, with the band's flags
  const lay = s.lay || 0, step = h.map((x, i) => (i ? Math.abs(x - h[i - 1]) : 0)), sm = h.map((_, i) => { const l = h.slice(Math.max(0, i - 2), i + 3); return l.reduce((a, x) => a + x, 0) / l.length; }), spread = (qt(sm, 0.75) - qt(sm, 0.25)) / 1.35;
  const hm = (x) => new Date(x).toTimeString().slice(0, 5); console.log('in bed ' + hm(s.bed) + ' to ' + hm(s.wake) + ', ' + Math.round((s.wake - s.bed) / MIN) + ' min; cut-off for days: ' + process.env.TZ);
  console.log('source ' + s.how + ', stages by ' + s.by + ', lying awake before the block ' + lay + ' min, half minutes without heart rate ' + pct(c.filter((x) => !x).length / n));
  console.log('heart rate spread ' + f1(spread) + ' (lab 10/50/90: ' + MODEL.lab.spread.join('/') + '), usual change per half minute ' + f1(qt(step, 0.5)) + ' (lab ' + MODEL.lab.step.join('/') + ')');
  const scale = (l) => { const m = qt(l, 0.5); return l.map((x) => m + (x - m) * MODEL.sc / Math.max(1.5, spread)); };
  const only = (T, l, mv) => { let a = 0, b = n; while (a < n && wake[a]) a++; while (b && wake[b - 1]) b--; const keep = []; for (let i = Math.max(0, a - 20); i < Math.min(n, b + 20);) { if (!wake[i]) { keep.push(i++); continue; } let j = i; while (j < n && wake[j]) j++; if (!(j - i >= 20 && i > a && j < b)) for (let k = i; k < Math.min(j, b + 20); k++) keep.push(k); i = j; } const x = T.stagesOf(keep.map((i) => l[i]), mv && keep.map((i) => mv[i])), out = Array(n).fill('w'); if (x) keep.forEach((k, i) => { out[k] = x[i]; }); return out.join(''); };
  const fin = (x) => x.split('').map((q, i) => (wake[i] ? 'w' : q === 'w' ? 'l' : q)).join('');
  const show = (name, x) => { x = fin(x); const k = (q) => x.split(q).length - 1, t = k('l') + k('d') + k('r'); console.log('  ' + name.padEnd(46) + 'light ' + pct(k('l') / t) + ', deep ' + pct(k('d') / t) + ' (' + Math.round(k('d') / 2) + ' min), REM ' + pct(k('r') / t)); return x; };
  const mv = S.moves(cut.accel, s.bed, n), out = {};
  show('as shown in the app', st); out.now = show('model now', S.stagesOf(h)); show('model now, sleep only', only(S, h)); show('model now, own spread', S.stagesOf(scale(h))); show('model now, own spread, sleep only', only(S, scale(h)));
  out.v = show('varied model', V.stagesOf(h)); show('varied model, sleep only', only(V, h)); show('varied model, own spread', V.stagesOf(scale(h)));
  for (const k of [2, 4]) show('model now, heart rate evened out over ' + k * 2 + ' pieces', S.stagesOf(h.map((_, i) => { const l = h.slice(Math.max(0, i - k), i + k + 1); return qt(l, 0.5); })));
  if (mv) { show('with movement', S.stagesOf(h, mv)); show('with movement, own spread', S.stagesOf(scale(h), mv)); show('movement, no turning', S.stagesOf(h, mv.map((x) => [x[0], x[1], 0]))); } else console.log('  no movement data');
  const P = S.stageProbs(h), rr = cut.rr.filter((x) => x[0] >= s.bed && x[0] < s.wake && x[1] > 300 && x[1] < 2000);
  console.log('per 20 min: heart rate, lowest-highest half minute | RMSSD | breathing-like share of beat change | awake min | chance of light, deep, REM | minutes deep: now, varied');
  for (let i = 0; i < n; i += 40) { const e = Math.min(n, i + 40), l = h.slice(i, e), a = s.bed + i * 30000, b = s.bed + e * 30000, x = []; let q = 0; for (let j = 1; j < rr.length; j++) if (rr[j][0] >= a && rr[j][0] < b && rr[j][2]) { const v = rr[j][1] - rr[j - 1][1]; if (Math.abs(v) < 300) x.push(v); } for (let j = 1; j < x.length; j++) if (x[j] * x[j - 1] < 0) q++;
    const av = (c) => pct(P.slice(i, e).reduce((t, y) => t + y[c], 0) / (e - i)), k = (t, z) => t.slice(i, e).split(z).length - 1; console.log('  ' + String(i / 2).padStart(3) + ' | ' + Math.round(l.reduce((t, y) => t + y, 0) / l.length) + ', ' + Math.round(Math.min(...l)) + '-' + Math.round(Math.max(...l)) + ' | ' + (x.length > 100 ? Math.round(Math.sqrt(x.reduce((t, y) => t + y * y, 0) / x.length)) : '--') + ' | ' + (x.length > 100 ? pct(q / x.length) : '--') + ' | ' + k(st, 'w') / 2 + ' | ' + av(1) + ' ' + av(2) + ' ' + av(3) + ' | ' + k(out.now, 'd') / 2 + ', ' + k(out.v, 'd') / 2); }
  const q = o.stress; console.log('stress: ' + (q ? 'early ' + !!q.early + ', calm windows from earlier days ' + (o.stressWait == null ? 'enough' : o.stressWait) + ', resting ' + Math.round(o.rest) : 'none') + '; activities found: ' + ((o.workouts || []).map((a) => (a.type || 'Activity') + ' ' + Math.round((a.start - s.wake) / MIN) + ' to ' + Math.round((a.end - s.wake) / MIN) + ' min after waking').join('; ') || 'none'));
  if (q) { console.log('per 15 min after waking: heart rate | stress | in an activity or walking'); const ds = S.dayStart(key), busy = new Set(o.busy || []); for (let i = Math.floor((s.wake - ds) / (5 * MIN)); i < 288; i += 3) { const l = (o.curve || []).slice(i, i + 3).filter((x) => x != null), z = (q.curve || []).slice(i, i + 3).filter((x) => x != null); if (!l.length) continue; const t = ds + i * 5 * MIN; console.log('  ' + Math.round((t - s.wake) / MIN) + ' | ' + Math.round(l.reduce((a, x) => a + x, 0) / l.length) + ' | ' + (z.length ? f1(z.reduce((a, x) => a + x, 0) / z.length) : '--') + ' | ' + ((o.workouts || []).some((a) => t < a.end && t + 15 * MIN > a.start) ? 'activity ' : '') + ([0, 1, 2].some((k) => busy.has(i + k)) ? 'walking' : '')); } }
});
