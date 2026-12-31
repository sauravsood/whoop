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
  near(S.windowRmssd(rows), 40, 1e-9); const miss = rows.map((r, i) => (i === 100 ? [r[0], 2000, 1] : r)); near(S.windowRmssd(miss), 40, 1e-9);
  assert.strictEqual(S.windowRmssd(rows.map((r, i) => (i % 5 ? r : [r[0], 1900, 1]))), null);
});
t('noise has no breathing rate', () => {
  let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647, ps = [];
  for (let w = 0; w < 40; w++) { let c = 0; const rows = []; while (c < 300000) { const v = 1000 + (r() - 0.5) * 80; c += v; rows.push([c, v, 1]); } ps.push(S.windowPsd(rows, 0)); }
  assert.strictEqual(S.respFrom(ps), null);
});
t('strain reference days', () => {
  // invented days: [bpm, minutes], resting 55, maximum 180
  const H1 = (l) => { const h = {}; l.forEach(([b, m]) => { h[b] = (h[b] || 0) + m * 60; }); return h; }, night = [[57, 450]], quiet = night.concat([[68, 300], [75, 350], [82, 200], [90, 80], [98, 30], [108, 10]]);
  const go = (l) => S.strainOf(H1(l), 55, 180, []).strain, wake = go(night), early = go(night.concat([[80, 15]]));
  assert.ok(wake > 1 && wake < 3, 'asleep only: ' + wake); assert.ok(early - wake < 1, 'no jump on getting up: ' + wake + ' ' + early); assert.ok(S.strainOf(H1(night.concat([[95, 12]])), 55, 180, [S.strainOf(H1([[95, 12]]), 55, 180).begun]).strain >= S.strainOf(H1([[95, 12]]), 55, 180).strain, 'never under its activities'); near(go(quiet), 8.1, 0.2); near(go([[57, 480], [64, 330], [70, 360], [76, 200], [84, 55], [94, 15]]), 5.9, 0.2); near(go(quiet.concat([[108, 45]])), 9.7, 0.2); near(go(quiet.concat([[155, 60]])), 17.2, 0.2);
  near(go(quiet.concat([[160, 240]])), 20.3, 0.2); near(go([[180, 1440]]), 20.9, 0.1);
  assert.ok(go(quiet.concat([[180, 2]])) - go(quiet) < 2, 'two noisy minutes');
});
t('easy activities score at least 4, a few minutes do not', () => {
  const go = (bpm, min) => S.strainOf({ [bpm]: min * 60 }, 55, 180).strain;
  near(go(95, 3), 1, 0.5); assert.ok(go(95, 12) >= 4 && go(95, 12) < 5); near(go(90, 60), 4.8, 0.4); assert.ok(go(100, 45) > go(90, 45) && go(56, 60) < 0.5);
  let was = 0; for (let m = 0; m < 200; m++) { const v = go(92, m); assert.ok(v >= was && v - was < 1.6); was = v; } // no jumps, never falls
});
t('lifting adds muscle load, recovery activities add nothing', () => {
  const h = { 100: 3600 }, plain = S.strainOf(h, 55, 180), lift = S.strainOf(h, 55, 180, null, S.liftOf({ type: 'Strength', start: 0, end: 36e5 }));
  assert.ok(lift.strain > plain.strain + 3 && lift.strain < 14); assert.strictEqual(S.liftOf({ type: 'Run', start: 0, end: 36e5 }), 0); assert.strictEqual(S.liftOf({ type: 'Weight sauna', recovery: true, start: 0, end: 36e5 }), 0);
  assert.strictEqual(S.hrMaxOf({ age: 40, hrSeen: 195 }, 0), 195); assert.strictEqual(S.hrMaxOf({ age: 40, hrSeen: 150 }, 0), 181); assert.strictEqual(S.hrMaxOf({ age: 40, hrMax: 178, hrSeen: 195 }, 0), 178);
});
t('saved activities count without the band and past midnight', () => {
  const K = '2026-01-10', ds = S.dayStart(K), H = 36e5, sauna = { id: 1, type: 'Sauna', recovery: true, start: ds + 10 * H, end: ds + 10.5 * H };
  let d = S.analyzeDay(K, { hr: [], rr: [] }, { age: 40 }, null, [sauna]); assert.deepStrictEqual(d.workouts.map((x) => [x.id, x.secs]), [[1, 0]]);
  assert.strictEqual(S.finalize([d], { age: 40 })[0].workouts.length, 1); assert.strictEqual(S.analyzeDay(K, { hr: [], rr: [] }, {}, null, []).workouts, undefined);
  const hr = []; for (let t = ds + 20 * H; t < ds + 25 * H; t += 3000) hr.push([t, t > ds + 23.5 * H && t < ds + 24.5 * H ? 150 : 65]);
  d = S.analyzeDay(K, { hr, rr: [] }, { age: 40 }, null, [{ id: 2, type: 'Run', start: ds + 23.5 * H, end: ds + 24.5 * H }]); assert.strictEqual(d.workouts.length, 1); near(d.workouts[0].secs, 3600, 10);
  d = S.analyzeDay(K, { hr: hr.map((x) => [x[0] - 24 * H, x[1]]).filter((x) => x[0] >= ds - 6 * H), rr: [] }, { age: 40 }, null, [{ id: 2, type: 'Run', carried: true, start: ds - 0.5 * H, end: ds + 0.5 * H }]); assert.strictEqual(d.workouts.length, 0, 'the day before has it');
});
t('body age counts fitness and lean mass once height and weight are known', () => {
  const ds = Array.from({ length: 30 }, () => ({ hrMin: 900, zones: [30, 0, 0, 0, 0], consistency: 81, sleep: { asleep: 450, rhr: 60 }, vo2: 50, workouts: [] })), p = { age: 40, sex: 'm', weight: 80, height: 180 };
  const ids = (q) => S.healthYears(ds, q).rows.map((r) => r.id), row = (q, id) => S.healthYears(ds, q).rows.find((r) => r.id === id).years;
  assert.ok(!ids({ age: 40 }).includes('lean')); assert.ok(ids(p).includes('lean') && ids(p).includes('vo2')); near(S.leanOf(p), 61.4, 0.1); near(S.leanOf({ ...p, fat: 10 }), 72, 0.01);
  assert.ok(row({ ...p, fat: 30 }, 'lean') > 0 && row({ ...p, fat: 10 }, 'lean') === 0, 'less lean mass than 80% adds years, more removes none'); assert.ok(row(p, 'vo2') < 0, 'fitter than the target');
  const est = S.healthYears(ds, p).rows.find((r) => r.id === 'lean'); assert.ok(est.off && est.years === 0, 'an estimate from height and weight is shown but not counted, as WHOOP needs body composition data');
  near(row({ ...p, age: 30 }, 'vo2'), -0.5 * (50 - 44), 1e-9, 'zero at the good level for age and sex');
});
t('activities add up like WHOOP\'s examples', () => {
  const load = (s) => { let a = 0, b = 1e7; for (let i = 0; i < 80; i++) { const m = (a + b) / 2; if (S.scaleOf(m) < s) a = m; else b = m; } return a; }, sum = (...l) => S.scaleOf(l.reduce((a, s) => a + load(s), 0));
  near(sum(20.4, 20.4), 20.6, 0.15); near(sum(10.2, 8.4, 5.1, 5.5), 14.1, 0.6); const two = sum(6, 6, 4.8); assert.ok(two >= 8 && two < 9.5, 'two of 6 and a light day: ' + two);
});
t('an hour of steady steps is a walk, even when the heart barely notices', () => {
  const ds = S.dayStart(K), go = (pace, bpm, len, acts) => { const hr = [], steps = []; let n = 0; for (let m = 480; m < 720; m += 1 / 12) { const on = m >= 600 && m < 600 + len; hr.push([ds + m * 6e4, on ? bpm : 72]); if (on) n += pace / 12; steps.push([ds + m * 6e4, Math.round(n)]); } return S.finalize([S.analyzeDay(K, { hr, rr: [], steps }, P, null, acts)], P)[0].workouts; };
  const w = go(100, 102, 60); assert.strictEqual(w.length, 1); assert.strictEqual(w[0].type, 'Walk'); near((w[0].end - w[0].start) / 6e4, 60, 2); assert.ok(w[0].strain >= 4);
  assert.deepStrictEqual(go(100, 102, 60, [{ id: 1, type: 'Walk', start: ds + 605 * 6e4, end: ds + 645 * 6e4 }]).map((x) => x.id), [1], 'not twice beside a saved one');
  assert.strictEqual(go(100, 102, 10).length, 0, 'ten minutes'); assert.strictEqual(go(30, 102, 60).length, 0, 'pottering'); assert.strictEqual(go(100, 74, 60).length, 0, 'at rest');
});
t('strain follows your own resting and maximum heart rate', () => {
  const s = (rest, top) => S.strainOf({ 110: 3600 }, rest, top).strain;
  assert.ok(s(50, 190) > s(65, 190) + 1, 'resting rate'); assert.ok(s(50, 165) > s(50, 190) + 1, 'maximum'); near(S.strainOf({ 100: 3600 }, 50, 150).strain, S.strainOf({ 120: 3600 }, 60, 180).strain, 1e-9);
});
t('the 45 minute workout is found', () => { assert.strictEqual(one.workouts.length, 1); near((one.workouts[0].end - one.workouts[0].start) / 60000, 45, 3); });
t('an evening on the sofa is not a night', () => {
  const d = { hr: full.hr.filter((x) => x[0] > S.dayStart(K) - 5 * H && x[0] < S.dayStart(K) - 2.2 * H), rr: [] };
  assert.strictEqual(S.analyzeDay(K, d, P).sleep, undefined);
});
t('an evening awake plus a late morning is not a night', () => {
  const d = { hr: full.hr.filter((x) => x[0] < S.dayStart(K) - 1 * H || (x[0] > S.dayStart(K) + 7 * H && x[0] < S.dayStart(K) + 11 * H)), rr: [] };
  assert.strictEqual(S.analyzeDay(K, d, P).sleep, undefined);
});
t('a dropout does not stretch the last heart rate', () => {
  const t0 = S.dayStart(K) + 12 * H, d = S.analyzeDay(K, { hr: [[t0, 170], [t0 + 60000, 80], [t0 + 61000, 80]], rr: [] }, P); assert.strictEqual(d.hist[170], 3);
});
t('a journal difference inside the noise is not called clear', () => {
  const mk = (a) => a.map((x, i) => ({ day: S.addDays(K, i), recovery: x })), j = (n) => Object.fromEntries(Array.from({ length: 12 }, (_, i) => [S.addDays(K, i - 1), { answers: { q: i % 2 === n } }]));
  assert.strictEqual(S.impact(mk([20, 80, 70, 30, 50, 60, 90, 20, 40, 75, 35, 60]), j(0), 'q').clear, false);
  assert.strictEqual(S.impact(mk([20, 80, 25, 75, 22, 78, 30, 70, 18, 85, 24, 79]), j(0), 'q').clear, true);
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
  const d = S.analyzeDay(K, Object.assign({}, full, { sleep, temp, steps, motion }), P);
  assert.strictEqual(d.sleep.how, 'band'); near(d.sleep.asleep, 420, 6); assert.strictEqual(d.sleep.temp, 34); assert.strictEqual(d.steps, 198);
});
t('recovery: hidden for 4 nights, averages 58 with a spread of 22, right direction', () => {
  assert.strictEqual(S.normCdf(0).toFixed(4), '0.5000'); near(S.normCdf(1), 0.8413, 1e-4);
  const b = { hrv: { mean: 4, sd: 0.15 }, rhr: { mean: 55, sd: 2 } }, go = (h, r) => S.recoveryOf({ lnrmssd: h, rhr: r }, b, null).score;
  assert.strictEqual(go(4, 55), 59); assert.ok(go(4.2, 53) > 80); assert.ok(go(3.8, 58) < 30);
  let s = 11; const u = () => (s = (s * 16807) % 2147483647) / 2147483647, g = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
  const all = []; for (let i = 0; i < 6000; i++) { const a = g(), e = 0.5 * a + Math.sqrt(0.75) * g(); const x = go(4 + 0.15 * a, 55 - 2 * e); all.push(x); }
  const m = S.mean(all); near(m, 58, 1.5); near(Math.sqrt(S.mean(all.map((x) => (x - m) ** 2))), 22, 1.5);
});
t('stress: usual is near 1.4, tense is high, exercise and sleep are blank', () => {
  const past = Array.from({ length: 200 }, (_, i) => ({ hr: 70 + (i % 11), ln: 3.4 + (i % 7) * 0.05 }));
  const at = (hr, ln) => S.stressOf([{ i: 0, hr, ln }], past).last;
  near(at(75, 3.55), 1.4, 0.1); assert.ok(at(92, 3.0) >= 2.2); assert.ok(at(62, 4.1) < 0.4); assert.ok(at(92, null) >= 2.1);
  const eff = [90, 115, 137, 150, 164, 190, 197, 200, 204].map((hr) => S.stressOf([{ i: 0, hr, ln: null }], past, 36, 190).last); // hard effort keeps its ups and downs, with 10 beats of room above the maximum
  assert.ok(eff.every((v, i) => !i || v > eff[i - 1] || i === 8), String(eff)); assert.ok(eff[0] >= 2 && eff[6] < 3 && eff[7] === 3 && eff[8] === 3, String(eff));
  assert.strictEqual(S.stressOf([{ i: 0, hr: 70, ln: 3 }], past.slice(0, 20)), null);
});
t('naps come off the next night and only from the band', () => {
  const ds = S.dayStart(K), sleep = [];
  for (let x = ds - 3 * H; x < ds + 18 * H; x += 1000) sleep.push([x, (x >= ds && x < ds + 7 * H) || (x >= ds + 14 * H && x < ds + 14.5 * H) ? 2 : 0]);
  const d = S.analyzeDay(K, Object.assign({}, full, { sleep }), P); assert.strictEqual(d.naps.length, 1); near((d.naps[0].end - d.naps[0].start) / 60000, 30, 2);
  near(S.finalize([d], P)[0].tonight.nap, 30, 2); assert.strictEqual(one.naps, undefined);
});
t('a logged activity gets its own strain and replaces the one found', () => {
  const a = one.workouts[0], d = S.finalize([S.analyzeDay(K, full, P, null, [{ id: 1, type: 'Run', start: a.start, end: a.end }])], P)[0];
  assert.strictEqual(d.workouts.length, 1); assert.strictEqual(d.workouts[0].type, 'Run'); assert.ok(d.workouts[0].strain > 5 && d.workouts[0].strain <= d.strain);
});
t('strain target rises with recovery and stays on the scale', () => { assert.ok(S.targetOf(10).hi < S.targetOf(90).lo); assert.ok(S.targetOf(100).hi < 21); });
t('a month of sample data scores end to end', () => {
  const m = M.month(K, 30), t0 = Date.now();
  const days = S.finalize(Object.keys(m.days).map((k) => S.analyzeDay(k, m.days[k](), P)), P);
  assert.strictEqual(days[3].recovery, undefined); assert.ok(days[4].recovery != null);
  const rec = days.slice(5).map((d) => d.recovery); assert.ok(Math.max(...rec) - Math.min(...rec) > 40, rec.join());
  assert.ok(S.impact(days, m.journal, 'alcohol').diff < -10); const last = days[29]; assert.ok(last.stress && last.stress.avg > 0.8 && last.stress.avg < 2.2, 'stress ' + JSON.stringify(last.stress && last.stress.avg)); assert.ok(last.stress.curve[36] < 0.5, 'calm at 3 am'); assert.ok(last.stress.day < last.stress.avg); assert.strictEqual(last.sleepStress.pct, 0); assert.ok(S.week(days, K).now.recovery.n === 7); assert.strictEqual(S.streak(days, K), 31);
  assert.ok(last.sleep.min.d > 20 && last.sleep.min.r > 20 && last.sleepPct > 60, JSON.stringify(last.sleep.min)); const h = S.bodyAge(days, K, 40); assert.ok(h.age > 25 && h.age < 45 && h.pace === null); assert.strictEqual(S.bodyAge(days.slice(-10), K, 40).age, null);
  console.log('    31 days in ' + (Date.now() - t0) + ' ms; recovery ' + rec.join(' '));
});
t('heart rate zones start at 40, 60, 70, 80 and 90% of reserve', () => {
  const z = (x) => S.strainOf({ [50 + x]: 60 }, 50, 150, 'm').zones.findIndex((m) => m > 0);
  assert.deepStrictEqual([39, 40, 59, 60, 69, 70, 79, 80, 89, 90, 100].map(z), [-1, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
});
t('sleep performance: four parts, published thresholds', () => {
  assert.strictEqual(S.sleepScore({ hours: 100, consistency: 100, efficiency: 100, stress: 0 }), 100); assert.strictEqual(S.sleepScore({ hours: null }), null); assert.strictEqual(S.sleepScore({ hours: 80 }), 80);
  near(S.sleepScore({ hours: 74, consistency: 45, efficiency: 98, stress: 0 }), 75, 1); // the day shown in WHOOP's own screenshot
  assert.deepStrictEqual([['hours', 69], ['hours', 70], ['hours', 85], ['consistency', 80], ['efficiency', 89], ['efficiency', 90], ['stress', 0], ['stress', 3], ['stress', 6]].map((x) => S.levelOf(...x)), [0, 1, 2, 2, 1, 2, 2, 1, 0]);
});
t('sleep consistency: same times 100, opposite times 0, three nights needed', () => {
  const a = [-60, 400], b = [420, 880]; assert.strictEqual(S.consistencyOf([a, a, a, a]), 100); assert.strictEqual(S.consistencyOf([a, b, a, b]), 0); assert.strictEqual(S.consistencyOf([null, null, a, a]), null);
  near(S.consistencyOf([[-60, 400], [0, 460], [-60, 400], [0, 460]]), 83, 1);
});
t('strain target passes 10 at 34%, 14 at 67% and 17 at 100%', () => { assert.deepStrictEqual([34, 67, 100].map((r) => S.targetOf(r).mid), [10, 14, 17]); });
t('averages count partly worn days, not the day in progress', () => {
  const d = (n, hrMin, strain) => ({ day: S.addDays(K, -n), hrMin, strain, steps: strain * 100 }), w = S.week([d(3, 1400, 12), d(2, 300, 6), d(1, 20, 1), d(0, 700, 3)], K, K).now;
  assert.deepStrictEqual([w.strain, w.steps], [{ v: 9, n: 2 }, { v: 900, n: 2 }]);
});
t('blood oxygen is the middle of at least three readings in the sleep', () => {
  const ds = S.dayStart(K), at = (h, v) => [ds + h * H, v], go = (oxygen) => S.analyzeDay(K, Object.assign({}, full, { oxygen }), P).sleep;
  const s = go([at(-6, 80), at(2, 95), at(3, 97), at(4, 96)]); assert.strictEqual(s.spo2, 96); assert.strictEqual(s.oxN, 3);
  assert.strictEqual(go([at(2, 95), at(3, 97)]).spo2, undefined);
});
t('muscle load follows the sets when there are any', () => {
  const one = (sets, o) => { const d = S.analyzeDay(K, full, P, null, [Object.assign({ id: 1, type: 'Strength', start: S.dayStart(K) + 15 * H, end: S.dayStart(K) + 16 * H, sets }, o)]), e = S.finalize([d], P); return e[e.length - 1].workouts.find((a) => a.id === 1); };
  const x = 'Back squat', n = (k, s) => Array(k).fill(s), plain = one(undefined), hard = one(n(24, { x, r: 5, kg: 100 })), easy = one([{ x, r: 5, kg: 100 }].concat(n(23, { x, r: 5, kg: 40 })));
  near(plain.muscle, 5400, 1); near(hard.muscle, 24 * 270 / 0.7225, 1); assert.ok(easy.muscle < plain.muscle && hard.strain > plain.strain && easy.strain < plain.strain);
  assert.ok(one(n(24, { x, r: 1, kg: 100 })).muscle < hard.muscle / 3, 'single lifts are less work than full sets');
  const at = (k, kg) => S.analyzeDay(k, { hr: full.hr.map((q) => [q[0] + S.dayStart(k) - S.dayStart(K), q[1]]), rr: [] }, P, null, [{ id: 1, type: 'Strength', start: S.dayStart(k) + 15 * H, end: S.dayStart(k) + 16 * H, sets: n(20, { x, r: 5, kg }) }]), late = (gap) => S.finalize([at(S.addDays(K, -gap), 100), at(K, 80)], P)[1].workouts.find((a) => a.id === 1).muscle;
  assert.ok(late(120) > 1.4 * late(30), 'a best from over 90 days ago no longer counts');
  near(one([{ x, r: 5, kg: 100 }]).muscle, 0.4 * 5400, 1); assert.ok(one(n(20, { x: 'Pull-up', r: 8, kg: 0, bw: true })).muscle > 0.9 * 20 * 270); assert.ok(isFinite(one([{ x, kg: 50 }, { x: 'Plank', s: 60 }]).strain));
});
t('monthly report: numbers per day and a readable PDF', () => {
  const R = require('../src/report.js'), day = (n, o) => Object.assign({ day: '2026-06-' + String(n).padStart(2, '0'), hrMin: 1400, strain: 10, recovery: 70, need: { total: 480 }, sleep: { asleep: 420, hrv: 50, rhr: 55 }, workouts: [{ type: 'Run', start: 0, end: 36e5, strain: 9, zones: [10, 20, 20, 10, 0] }, { type: 'Sauna', recovery: true, start: 0, end: 9e5 }] }, o);
  const m = R.monthData([day(1), day(8, { strain: 14 }), day(9, { hrMin: 300 }), day(16, { hrMin: 30, strain: 2 }), { day: '2026-05-20', sleep: { hrv: 60, rhr: 50 } }], '2026-06', '2026-06-20');
  assert.strictEqual(m.keys.length, 30); near(m.weekday[0].v, 12, 1e-9); near(m.weekday[1].v, 10, 1e-9); assert.ok(m.short[15] && !m.short[8] && !m.short[0], 'a partly worn day counts, one with under an hour does not');
  assert.deepStrictEqual(m.types.map((x) => [x.name, x.count, x.min]), [['Run', 4, 240]]); assert.deepStrictEqual(m.half.slice(-2).map((x) => x.hrv), [60, 50]); near(m.weeks[1].low, 100, 1e-9);
  const s = Buffer.from(R.pdf({ title: 'Zoë’s (30°)', sub: 'x', foot: 'f', items: [].concat(...Array(9).fill([{ h: 'A' }, { bars: [1, null, 3], hi: 4, color: '#112233', line: [2, 2, 2], labels: [[0, 'a']] }]), [{ table: [['a', 'b'], ['c', 'd']], w: [0.5, 0.5] }, { p: 'word '.repeat(80) }]) })).toString('latin1');
  assert.match(s, /^%PDF-1.4/); assert.match(s, /5a6feb9273/, 'accents and curly quotes are kept'); const n = Number(/\/Count (\d+)/.exec(s)[1]); assert.ok(n >= 2); assert.ok(!/NaN|undefined/.test(s));
  const at = Number(/startxref\n(\d+)/.exec(s)[1]); assert.strictEqual(s.slice(at, at + 4), 'xref'); s.slice(at).match(/\d{10} 00000 n/g).forEach((q, i) => assert.ok(s.slice(parseInt(q, 10)).startsWith(i + 1 + ' 0 obj')));
});
t('zones by maximum heart rate change the zones and nothing else', () => {
  const h = { 100: 600, 130: 600, 170: 600 }, a = S.strainOf(h, 50, 200, null, 0), b = S.strainOf(h, 50, 200, null, 0, true);
  assert.deepStrictEqual(a.zones.map(Math.round), [10, 0, 0, 10, 0]); assert.deepStrictEqual(b.zones.map(Math.round), [10, 10, 0, 10, 0]);
  assert.strictEqual(a.strain, b.strain); assert.deepStrictEqual(b.reserve, a.zones);
});
t('far-off breathing or skin temperature lowers recovery and never raises it', () => {
  const b = { hrv: { mean: 4, sd: 0.15 }, rhr: { mean: 55, sd: 2 }, resp: { mean: 14, sd: 0.5 } }, go = (x) => S.recoveryOf({ lnrmssd: 4, rhr: 55, resp: x }, b, null).score;
  near(go(14), 60, 3); assert.strictEqual(go(14.5), go(14)); assert.ok(go(16) < 40); assert.ok(go(12) < 40);
});
t('movement joins the sleep stages when most of the night has it', () => {
  const ds = S.dayStart(K), night = (upTo) => { const a = []; for (let x = ds - H; x < ds + upTo * H; x += 1000) { const up = x >= ds + 3 * H && x < ds + 3.2 * H; a.push([x, up ? Math.sin(x / 1300) : 0.001 * ((x / 1000) % 2), 0, 1]); } return a; };
  const go = (accel) => { S.BEATS.on = false; const s = S.analyzeDay(K, Object.assign({}, full, { accel }), P).sleep; S.BEATS.on = true; return s; }, off = go(night(9)); S.MOVE.on = true; const a = go(night(9)), b = go(night(2)), c = go([]); S.MOVE.on = false;
  assert.strictEqual(off.by, 'hr', 'off until it is right on this band'); assert.strictEqual(off.stages, c.stages);
  assert.strictEqual(a.by, 'move'); assert.strictEqual(b.by, 'hr'); assert.strictEqual(b.stages, c.stages);
  const i = Math.round((ds + 3.1 * H - a.bed) / 30000); assert.strictEqual(a.stages[i], 'w', 'twelve restless minutes read as awake');
  const m = S.moves(night(9), ds, 480); assert.ok(m[10][0] === 0 && m[370][1] > 0.8); assert.strictEqual(S.moves(night(2), ds, 960), null);
});
t('stages from heartbeats: cover the night, keep the band\'s waking, lean on the usual amount', () => {
  const B = require('../src/stages.js'), n = 900, rr = []; let x = 0, s = 5; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647 - 0.5;
  while (x < n * 30000) { const h = x / 36e5, deep = Math.floor(h * 2) % 4 === 1, ms = 1100 + (deep ? 45 : 25) * Math.sin(x / 1000 * 2 * Math.PI * 0.24) + (deep ? 5 : 60) * Math.sin(x / 1000 * 2 * Math.PI * 0.02) + 30 * rnd(); x += ms; rr.push([x, Math.round(ms), 1]); }
  const wake = Array.from({ length: n }, (_, i) => i >= 400 && i < 420), go = (u) => B.stages(rr, 0, n, wake, u), sh = (st, c) => (100 * (st.split(c).length - 1)) / (n - 20), a = go({ d: 12, r: 20 }), b = go({ d: 28, r: 20 });
  assert.strictEqual(a.length, n); assert.ok(/^w{20}$/.test(a.slice(400, 420)) && !a.slice(0, 400).includes('w')); assert.ok(sh(b, 'd') > sh(a, 'd') + 8, sh(a, 'd') + ' ' + sh(b, 'd'));
  assert.strictEqual(B.stages(rr.slice(0, 5000), 0, n, wake), null, 'too few beats');
});
t('sleep stages: too short gives none, and the labels cover the whole night', () => {
  assert.strictEqual(S.stagesOf([50, 51]), null); const s = one.sleep; assert.strictEqual(s.stages.length, Math.floor((s.wake - s.bed) / 30000)); near(s.min.w + s.min.l + s.min.d + s.min.r, s.stages.length / 2, 0.01); assert.ok(/^[wldr]+$/.test(s.stages));
});
t('body age: better habits read younger, each part has a cap', () => {
  const d = (o) => ({ hrMin: 900, zones: [o.z + 50, 0, 0, 0, 0], consistency: o.c, sleep: { asleep: o.h * 60, rhr: o.r }, workouts: [{ type: 'Run', start: 0, end: 0, zones: [o.z, 0, 0, 0, 0] }] }), y = (o) => S.healthYears(Array(30).fill(d(o))).years;
  assert.ok(y({ z: 40, c: 88, h: 7.5, r: 52 }) < -2); assert.ok(y({ z: 0, c: 60, h: 5, r: 80 }) > 4);
  // zero at each target: 7-9 h, 70%, 108 min of zones 1-3 a week, 60 bpm; no strength costs 2 years
  const rows = (o) => S.healthYears(Array(30).fill(d(o)), { sex: 'm' }).rows, yy = (o, id) => rows(o).find((r) => r.id === id).years;
  near(yy({ z: 108 / 7, c: 70, h: 8, r: 60 }, 'hours'), 0, 1e-9); near(yy({ z: 108 / 7, c: 70, h: 8, r: 60 }, 'consistency'), 0, 1e-9); near(yy({ z: 108 / 7, c: 70, h: 8, r: 60 }, 'easy'), 0, 1e-9); near(yy({ z: 108 / 7, c: 70, h: 8, r: 60 }, 'rhr'), 0, 1e-9); near(yy({ z: 108 / 7, c: 70, h: 8, r: 60 }, 'strength'), 2, 1e-9);
  near(yy({ z: 10, c: 70, h: 6, r: 60 }, 'hours'), 0.8, 1e-9); assert.ok(yy({ z: 10, c: 100, h: 7, r: 60 }, 'consistency') === -3, 'one habit is capped at 3 years');
  near(rows({ z: 108 / 7, c: 70, h: 8, r: 60 }).find((r) => r.id === 'easy').value, 108, 1e-9, 'zone time counts activities only, not the 50 minutes outside them');
  near(S.healthYears(Array(30).fill(d({ z: 108 / 7, c: 70, h: 8, r: 60 })), { sex: 'm' }).years, 2.75, 1e-9, 'a plain sum: no strength 2, no zone 4-5 time 0.75');
});
t('maximum heart rate: Gellish by age, own value first, a higher one seen after', () => { assert.deepStrictEqual([S.hrMaxOf({ age: 40 }), S.hrMaxOf({ age: 60 }), S.hrMaxOf({ age: 40, hrMax: 190 }), S.hrMaxOf({ age: 40 }, 188)], [181, 167, 190, 188]); });
t('one odd day does not raise the maximum heart rate, two do', () => {
  const go = (...pk) => S.finalize(pk.map((peak, i) => ({ day: S.addDays(K, i), peak, hrMin: 0, workouts: [] })), { age: 40 })[0].hrMax;
  assert.deepStrictEqual([go(120, 205, 130), go(120, 190, 188)], [181, 188]);
});
t('VO2 max: Jurca 2005, only with height and weight', () => {
  const p = { age: 40, sex: 'm', weight: 75, height: 178 }, d = (z) => Array(28).fill({ hrMin: 900, zones: [0, z, 0, 0, 0] });
  near(S.vo2Of(p, 60, d(0)), 3.5 * (18.07 + 2.77 - 4 - 0.17 * 23.671 - 1.8), 0.05); near(S.vo2Of(p, 60, d(10)) - S.vo2Of(p, 60, d(0)), 3.5 * 1.76, 0.01);
  assert.strictEqual(S.vo2Of({ age: 40, sex: 'm', weight: 75 }, 60, d(0)), null);
});
t('calories: a full day at rest is the resting burn, and effort adds to it', () => {
  const p = { age: 40, sex: 'm', weight: 75, height: 178 }, rest = S.dayCalories({ 60: 86400 }, 55, 181, p); near(rest, 1720.3, 1);
  assert.ok(S.dayCalories({ 60: 82800, 140: 3600 }, 55, 181, p) > rest + 300); near(S.dayCalories({ 60: 86400 }, 55, 181, { age: 40, sex: 'm', weight: 75 }), 1733.5, 1);
});
t('body age reads six months, pace sets the last month against them', () => {
  const day = (i, h) => ({ day: S.addDays(K, -i), hrMin: 900, zones: [10, 0, 0, 0, 0], consistency: 81, sleep: { asleep: h * 60, rhr: 60 }, workouts: [] });
  const go = (now, old) => S.bodyAge(Array.from({ length: 180 }, (_, i) => day(179 - i, 179 - i < 30 ? now : old)), K, 40);
  assert.ok(go(5, 7.5).pace > go(7.5, 7.5).pace && go(7.5, 5).pace < go(7.5, 7.5).pace); near(go(7.5, 7.5).pace, 1, 1e-9, 'steady habits read 1.0x'); assert.ok(go(7.5, 5).age > go(7.5, 7.5).age);
});
t('time to fall asleep counts as time in bed', () => {
  const ds = S.dayStart(K), d = (lay) => S.finalize([{ day: K, hrMin: 0, workouts: [], sleep: { bed: ds, wake: ds + 480 * 6e4, asleep: 432, lay, how: 'band', curve: [], ln5: [] } }], {})[0];
  assert.deepStrictEqual([d(0).efficiency, d(20).efficiency, d(20).inBed], [90, 86, 500]);
});
t('a few ill nights do not widen the usual range', () => {
  const v = Array.from({ length: 27 }, (_, i) => 55 + (i % 5) - 2), a = S.baseline(v, 2.5), b = S.baseline(v.concat([75, 78, 76]), 2.5);
  assert.ok(b.sd < 1.7 * a.sd, b.sd + ' ' + a.sd); assert.ok(b.mean - a.mean < 1);
});
t('a first night cut off by the recording says so and gives no time to fall asleep', () => {
  const k = '2026-03-10', ds = S.dayStart(k), m = require('../src/sample.js').day(k, { bed: -1.5, wake: 6.8, sleepHr: 54, rmssd: 58, resp: 14.6, workout: null }, 5), cut = (a, b) => ({ hr: m.hr.filter((x) => x[0] >= ds + a * 36e5 && x[0] < ds + b * 36e5), rr: [] });
  const a = S.analyzeDay(k, cut(-1.2, 7.2), {}).sleep, b = S.analyzeDay(k, cut(-4, 6), {}).sleep;
  assert.ok(a.early && !a.late && a.latency === null); assert.ok(!b.early && b.late);
  const flags = Array.from({ length: 480 }, (_, i) => [ds - 36e5 + i * 6e4, 2]); assert.ok(!S.analyzeDay(k, { hr: [], rr: [], sleep: flags }, {}).sleep.early);
});
t('band sleep: a lingering "up" at rest is not time awake, a real one is; lying still first is time to fall asleep', () => {
  const k = '2026-03-10', ds = S.dayStart(k), go = (bpm, g) => { // asleep 0:30 to 6:30, "up" 3:00 to 3:25, still from 0:00
    const d = { hr: [], rr: [], motion: [], sleep: [] };
    for (let m = -60; m < 420; m += 1 / 12) { const x = ds + m * 6e4, up = m >= 180 && m < 205, on = m >= 30 && m < 390; d.hr.push([x, up ? bpm : on ? 50 + Math.round(2 * Math.sin(m / 9)) : m >= 0 && m < 30 ? 51 : 72]); d.motion.push([x, up ? g : 0.005]); d.sleep.push([x, up ? 3 : on ? 2 : m >= 0 && m < 30 ? 1 : 0]); }
    return S.analyzeDay(k, d, {}).sleep;
  };
  const rest = go(51, 0.006), awake = go(68, 0.2);
  near(awake.min.w, 25, 2); assert.ok(rest.min.w < 8, String(rest.min.w)); near(rest.latency, 30, 2); near((rest.bed - ds) / 6e4, 30, 1);
});
t('usual range: nothing before four earlier days, then mean and spread without the day itself', () => {
  const ds = [10, 12, 14, 16, 99].map((v, i) => ({ day: '2026-03-0' + (i + 1), v })), pick = (d) => d.v;
  assert.deepStrictEqual(S.usual(ds, '2026-03-04', pick), { n: 3, lo: null, hi: null });
  const u = S.usual(ds, '2026-03-05', pick); near((u.lo + u.hi) / 2, 13, 0.01); assert.ok(u.hi < 17 && u.lo > 9);
  assert.strictEqual(S.usual(ds, '2026-03-05', pick, 5).hi, 18);
});
t('steps: a counter that drops out and comes back is not counted twice, a real walk in a gap is', () => {
  const ds = S.dayStart(K) + 10 * 36e5, go = (l) => S.analyzeDay(K, { hr: [], rr: [], steps: l.map((q) => [ds + q[0] * 1000, q[1]]) }, {}).steps;
  assert.strictEqual(go([[0, 8000], [1, 8010], [2, 0], [3, 5], [4, 5], [5, 0], [6, 4]]), 19, 'the counter starts again at 0, twice');
  assert.strictEqual(go([[0, 270], [1, 272], [2, 0], [3, 274], [4, 275]]), 3); assert.strictEqual(go([[0, 100], [3600, 3100]]), 3000);
});
t('sleep debt: one short night weighs a third until there are three', () => {
  const d = (n) => S.finalize(Array.from({ length: n }, (_, i) => ({ day: S.addDays(K, i), hrMin: 0, workouts: [], sleep: { bed: S.dayStart(S.addDays(K, i)), wake: S.dayStart(S.addDays(K, i)) + 4e7, asleep: 7.6 * 60 - 60, how: 'you', curve: [], ln5: [] } })), {}).pop().tonight.debt;
  near(d(1), 20, 0.1); near(d(2), 40, 0.1); near(d(3), 60, 0.1); near(d(5), 60, 0.1);
});
t('a first day reads only its night against its calm hours, and keeps that out of the sleep score', () => {
  const ds = S.dayStart(K), go = (end) => { const hr = [], sleep = []; for (let m = -60; m < end; m += 1 / 12) hr.push([ds + m * 6e4, m >= 0 && m < 420 ? 52 + Math.round(2 * Math.sin(m / 9)) : 74 + Math.round(5 * Math.sin(m / 13))]); for (let m = -60; m < end; m++) sleep.push([ds + m * 6e4, m >= 0 && m < 420 ? 2 : 0]); return S.finalize([S.analyzeDay(K, { hr, rr: [], sleep }, P)], P)[0]; };
  const short = go(450), full = go(700);
  assert.ok(!short.stress && !short.sleepStress && short.calmMin > 5 && short.calmMin < 36);
  assert.ok(short.calmMin < 12 && full.stress.early); const day = full.stress.curve.slice(84, 140).filter((x) => x != null); assert.ok(day.length > 40 && Math.max(...day) - Math.min(...day) > 0.5, 'a real line'); assert.strictEqual(S.week([full], K).now.stress, null, 'early stress is not averaged');
  assert.ok(full.sleepStress.early && full.sleepStress.pct === 0); assert.strictEqual(full.sleepPct, short.sleepPct);
  assert.strictEqual(full.sleep.near.hr.length, 420 + 60 + 60);
});
t('a short first evening and then a day still give a stress line, marked early', () => {
  const y = S.addDays(K, -1), ds = S.dayStart(K), hr = [], sleep = []; for (let m = -75; m < 1070; m += 1 / 12) { const z = m >= 0 && m < 392; hr.push([ds + m * 6e4, z ? 52 : 72 + Math.round(6 * Math.sin(m / 17))]); if (Number.isInteger(Math.round(m * 12) / 12)) sleep.push([ds + m * 6e4, z ? 2 : 0]); }
  const cut = (l, k) => { const w = S.dayWindow(k); return l.filter((x) => x[0] >= w.from && x[0] < w.to); }, d = S.finalize([y, K].map((k) => S.analyzeDay(k, { hr: cut(hr, k), rr: [], sleep: cut(sleep, k) }, P)), P)[1];
  assert.ok(d.stressWait >= 10 && d.stressWait < 36, 'too little before today: ' + d.stressWait); assert.ok(d.stress.early); assert.ok(d.stress.curve.slice(80, 213).filter((x) => x != null).length > 120); assert.ok(d.stress.curve[36] < 1, 'low at night');
});
t('runs of days: today can only end a run once its score is final', () => {
  const d = [['2026-06-01', 70], ['2026-06-02', 80], ['2026-06-04', 90], ['2026-06-05', 90], ['2026-06-06', 90], ['2026-06-07', 20]].map((x) => ({ day: x[0], v: x[1] })), hit = (x) => x.v >= 67;
  assert.deepStrictEqual(S.runs(d, '2026-06-07', hit), { now: 3, best: 3, total: 5 }); assert.strictEqual(S.runs(d, '2026-06-07', hit, (x) => x.v != null).now, 0); assert.strictEqual(S.runs(d.slice(0, 5), '2026-06-08', hit).now, 0);
});
t('fitness level by age and sex, nothing outside the table', () => {
  assert.deepStrictEqual([S.vo2Level(41, 40, 'm'), S.vo2Level(42.4, 40, 'm'), S.vo2Level(53, 49, 'm'), S.vo2Level(32, 40, 'f'), S.vo2Level(40, 45, 'f')], ['Fair', 'Good', 'Superior', 'Poor', 'Excellent']); assert.strictEqual(S.vo2Level(45, 85, 'm'), null); assert.strictEqual(S.vo2Level(45, 40, ''), null);
});
t('a found activity can be ruled out, and stays out', () => {
  const f = one.workouts[0]; assert.ok(f); const r = S.analyzeDay(K, full, P, null, [{ id: 1, hide: true, start: f.start, end: f.end }]);
  assert.strictEqual(r.workouts.length, one.workouts.length - 1);
});
t('steps are counted for each activity', () => {
  const a = one.workouts[0], st = []; for (let q = S.dayStart(K), k = 0; q < S.dayStart(K) + 23 * H; q += 6e4) { if (q > a.start && q <= a.end) k += 100; st.push([q, k]); }
  const d = S.analyzeDay(K, Object.assign({}, full, { steps: st }), P, null, [{ id: 1, type: 'Walk', start: a.start, end: a.end }]); near(d.workouts[0].steps, (a.end - a.start) / 600, 100); assert.strictEqual(d.workouts[0].steps, d.steps);
});
console.log(n + ' passed');
