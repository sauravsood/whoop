const assert = require('assert');
const S = require('../src/scores.js'), M = require('../src/sample.js');
let n = 0;
const t = (name, fn) => { try { fn(); n++; console.log('ok  ' + name); } catch (e) { process.exitCode = 1; console.log('FAIL ' + name + '\n  ' + e.stack); } };
const near = (a, b, tol, m) => assert.ok(a != null && Math.abs(a - b) <= tol, (m || '') + ' got ' + a + ', want ' + b + ' +/- ' + tol);
const P = { age: 40, sex: 'm', weight: 75 }, K = '2026-06-10', H = 3600000;
const opts = { bed: -1, wake: 6.5, sleepHr: 52, rmssd: 60, resp: 14.4, workout: [18, 45, 148] };
const full = M.day(K, opts, 3), one = S.analyzeDay(K, full, P);

t('finds the night from heart rate alone, within 30 minutes', () => {
  near((one.sleep.bed - S.dayStart(K)) / H, -1, 0.5, 'bed'); near((one.sleep.wake - S.dayStart(K)) / H, 6.5, 0.5, 'wake'); assert.strictEqual(one.sleep.how, 'hr');
});
t('HRV, breathing and resting rate match the generated night', () => { near(one.sleep.hrv, 60, 6); near(one.sleep.resp, 14.4, 0.5); near(one.sleep.rhr, 52, 2.5); });
t('RMSSD equals a hand calculation and ignores a missed beat', () => {
  const rows = Array.from({ length: 200 }, (_, i) => [i * 1000, i % 2 ? 1000 : 1040, 1]);
  near(S.windowRmssd(rows), 40, 1e-9); rows[100][1] = 2000; near(S.windowRmssd(rows), 40, 1e-9);
  assert.strictEqual(S.windowRmssd(rows.map((r, i) => (i % 5 ? r : [r[0], 1900, 1]))), null);
});
t('noise has no breathing rate', () => {
  let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647, ps = [];
  for (let w = 0; w < 40; w++) { let c = 0; const rows = []; while (c < 300000) { const v = 1000 + (r() - 0.5) * 80; c += v; rows.push([c, v, 1]); } ps.push(S.windowPsd(rows, 0)); }
  assert.strictEqual(S.respFrom(ps), null);
});
t('strain reference days', () => {
  const at = (x, min) => S.strainOf({ [50 + x * 100]: min * 60 }, 50, 150, 'm').strain;
  assert.strictEqual(at(0.1, 900), 0); near(at(0.35, 30), 2.3, 0.2); near(at(0.75, 45), 11.8, 0.2); near(at(0.75, 180), 20.2, 0.2);
});
t('the 45 minute workout is found', () => { assert.strictEqual(one.workouts.length, 1); near((one.workouts[0].end - one.workouts[0].start) / 60000, 45, 3); });
t('an evening on the sofa is not a night', () => {
  const d = { hr: full.hr.filter((x) => x[0] > S.dayStart(K) - 5 * H && x[0] < S.dayStart(K) - 2.2 * H), rr: [] };
  assert.strictEqual(S.analyzeDay(K, d, P).sleep, undefined);
});
t('a night with a two hour hole gives no sleep time or score', () => {
  const cut = (a) => a.filter((x) => x[0] < S.dayStart(K) + 1 * H || x[0] > S.dayStart(K) + 3 * H);
  const d = S.analyzeDay(K, { hr: cut(full.hr), rr: cut(full.rr) }, P, { bed: S.dayStart(K) - H, wake: S.dayStart(K) + 6.5 * H });
  assert.ok(d.sleep.coverage < 0.8); const short = S.analyzeDay(K, { hr: cut(full.hr), rr: cut(full.rr) }, P);
  assert.ok(!short.sleep || short.sleep.wake - short.sleep.bed < 6 * H);
});
t('no data gives no numbers', () => {
  const d = S.finalize([S.analyzeDay(K, { hr: [], rr: [] }, P)], P)[0];
  for (const k of ['recovery', 'strain', 'sleepPct', 'kcal', 'vo2']) assert.strictEqual(d[k], undefined, k);
});
t('band sleep state wins, and motion, temperature and steps are used', () => {
  const ds = S.dayStart(K), sleep = [], temp = [], steps = [], motion = [];
  for (let x = ds - 3 * H; x < ds + 9 * H; x += 1000) { const a = x >= ds && x < ds + 7 * H; sleep.push([x, a ? 2 : 0]); temp.push([x, 34]); motion.push([x, a ? 0.01 : 0.3]); }
  for (let i = 0; i < 100; i++) steps.push([ds + 10 * H + i * 1000, (65500 + i * 2) % 65536]);
  const d = S.analyzeDay(K, Object.assign({ sleep, temp, steps, motion }, full), P);
  assert.strictEqual(d.sleep.how, 'band'); near(d.sleep.asleep, 420, 2); assert.strictEqual(d.sleep.temp, 34); assert.strictEqual(d.steps, 198);
});
t('recovery: hidden for 4 nights, centred on 50, full spread, right direction', () => {
  assert.strictEqual(S.normCdf(0).toFixed(4), '0.5000'); near(S.normCdf(1), 0.8413, 1e-4);
  const b = { hrv: { mean: 4, sd: 0.15 }, rhr: { mean: 55, sd: 2 } }, go = (h, r) => S.recoveryOf({ lnrmssd: h, rhr: r }, b, null).score;
  assert.strictEqual(go(4, 55), 50); assert.ok(go(4.2, 53) > 80); assert.ok(go(3.8, 58) < 20);
  let s = 11; const u = () => (s = (s * 16807) % 2147483647) / 2147483647, g = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
  let c = [0, 0, 0]; for (let i = 0; i < 6000; i++) { const a = g(), e = 0.5 * a + Math.sqrt(0.75) * g(); const x = go(4 + 0.15 * a, 55 - 2 * e); c[x >= 67 ? 0 : x >= 34 ? 1 : 2]++; }
  c.forEach((x) => near(x / 6000, 1 / 3, 0.03));
});
t('a month of sample data scores end to end', () => {
  const m = M.month(K, 30), t0 = Date.now();
  const days = S.finalize(Object.keys(m.days).map((k) => S.analyzeDay(k, m.days[k](), P)), P);
  assert.strictEqual(days[3].recovery, undefined); assert.ok(days[4].recovery != null);
  const rec = days.slice(5).map((d) => d.recovery); assert.ok(Math.max(...rec) - Math.min(...rec) > 40, rec.join());
  assert.ok(S.impact(days, m.journal, 'alcohol').diff < -10); console.log('    31 days in ' + (Date.now() - t0) + ' ms; recovery ' + rec.join(' '));
});
console.log(n + ' passed');
