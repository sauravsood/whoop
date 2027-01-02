// Do steps and the morning's strain read high? Read-only, prints summary numbers only.
//   npx wrangler d1 execute whoop --remote --json --command "SELECT seq, n, rec_len, enc, received_ms, hex(data) AS hex FROM band_records WHERE received_ms >= <ms of the first day's midnight, minus a day> ORDER BY seq" > rows.json
//   node tools/check-steps-strain.js rows.json 2026-12-30 2026-12-31 2027-01-01 2027-01-02 --hrmax 193
// Days are cut at the wearer's midnight (STRAP_TZ, default Asia/Kolkata). --hrmax (or --age) stands in for the
// saved details, which this does not read. Only band records are used: activities logged or started in the app
// are not in them, so only the ones the app finds by itself show here.
process.env.TZ = process.env.STRAP_TZ || 'Asia/Kolkata';
const fs = require('fs'), C = require('../src/core.js'), St = require('../src/store.js'), S = require('../src/scores.js');
const args = process.argv.slice(2), opt = (k) => { const i = args.indexOf('--' + k); return i < 0 ? null : Number(args.splice(i, 2)[1]); };
const hrMax = opt('hrmax'), age = opt('age'), [file, ...keys] = args;
if (!file || !keys.length || !keys.every((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)) || !(hrMax || age)) { console.error('Usage: node tools/check-steps-strain.js rows.json YYYY-MM-DD [...] --hrmax N (or --age N)'); process.exit(1); }
const profile = hrMax ? { hrMax, age: age || undefined } : { age };
const MIN = 60000, r1 = (x) => (x == null ? '--' : (Math.round(x * 10) / 10).toFixed(1)), hm = (t) => new Date(t).toTimeString().slice(0, 5);
const NAMES = ['hr', 'rr', 'motion', 'accel', 'temp', 'steps', 'sleep', 'activity', 'quality', 'spo2', 'oxygen'];

(async () => {
  const j = JSON.parse(fs.readFileSync(file, 'utf8')), rows = Array.isArray(j) ? (j[0] && j[0].results) || j : j.results, recs = [];
  for (const r of rows) for (const p of await St.unpack({ enc: r.enc, n: r.n, len: r.rec_len, data: Buffer.from(r.hex, 'hex').toString('base64') })) if (p[0] === C.PT.history) recs.push(p);
  keys.sort();
  const from = S.dayWindow(keys[0]).from, to = S.dayWindow(keys[keys.length - 1]).to, all = St.merge(recs, [], from, to);
  console.log('records ' + all.hr.length + ' heart rate seconds, ' + all.steps.length + ' step readings, ' + hm(from) + ' ' + keys[0] + ' to ' + keys[keys.length - 1]);
  const cut = (w, until) => { const o = {}; for (const k of NAMES) o[k] = (all[k] || []).filter((x) => x[0] >= w.from && x[0] < Math.min(w.to, until)); return o; };
  const sleepAt = new Map(all.sleep.map((x) => [Math.floor(x[0] / 1000), x[1]]));
  const base = keys.map((k) => S.analyzeDay(k, cut(S.dayWindow(k), Infinity), profile));
  const done = S.finalize(base, profile);

  keys.forEach((key, di) => {
    const ds = S.dayStart(key), de = S.dayWindow(key).to, st = all.steps.filter((x) => x[0] >= ds && x[0] < de), o = done[di];
    console.log('\n===== ' + key + (o.upTo ? ' (band data to ' + hm(o.upTo) + ')' : ' (no heart rate)'));
    // ---- steps: the app's count, and where its rises came from ----
    const rise = []; let rejected = 0, wrap = 0;
    for (let i = 1; i < st.length; i++) {
      const dt = (st[i][0] - st[i - 1][0]) / 1000, x = (st[i][1] - st[i - 1][1] + 65536) % 65536;
      if (!x) continue;
      if (!(x < 30000 && x <= 15 + 5 * dt)) { if (st[i][1] < st[i - 1][1]) wrap++; else rejected++; continue; }
      rise.push({ t: st[i][0], n: x, dt, rate: dt > 0 ? x / dt : x, sl: sleepAt.get(Math.floor(st[i][0] / 1000)) });
    }
    const sum = (l) => l.reduce((a, r) => a + r.n, 0), app = sum(rise);
    // runs: rises no more than 5 s apart. A pedometer usually waits for about 10 steps in a row.
    const runs = []; let cur = null;
    for (const r of rise) { if (cur && r.t - cur.end <= 5000) { cur.n += r.n; cur.end = r.t; cur.l.push(r); } else runs.push(cur = { start: r.t, end: r.t, n: r.n, l: [r] }); }
    const inShort = runs.filter((r) => r.n < 10).reduce((a, r) => a + r.n, 0), inLong = runs.filter((r) => r.n >= 60).reduce((a, r) => a + r.n, 0);
    const asleep = sum(rise.filter((r) => r.sl === 2)), still = sum(rise.filter((r) => r.sl === 1)), fast = sum(rise.filter((r) => r.dt <= 2 && r.rate > 3.5));
    const kept = runs.filter((r) => r.n >= 10).reduce((a, r) => a + r.l.filter((x) => x.sl !== 2 && !(x.dt <= 2 && x.rate > 3.5)).reduce((b, x) => b + x.n, 0), 0);
    console.log('steps: app ' + (o.steps == null ? '--' : o.steps) + ' (rises added here ' + app + '), counter restarts ' + wrap + ', jumps left out ' + rejected);
    console.log('  of those: while the band marked asleep ' + asleep + ', marked still ' + still + ', in bursts under 10 steps ' + inShort + ', faster than 3.5 a second ' + fast + ', in walks of 60+ steps ' + inLong);
    console.log('  left after dropping bursts under 10, asleep and too fast: ' + kept);
    const per3 = Array(8).fill(0); for (const r of rise) per3[Math.min(7, Math.floor((r.t - ds) / (3 * 60 * MIN)))] += r.n;
    console.log('  by 3 hours from midnight: ' + per3.join(' / '));
    // ---- strain through the morning, as the app would have shown it then ----
    const line = [];
    for (const h of [6, 7, 8, 9, 10, 12, 24]) {
      const until = ds + h * 60 * MIN; if (h < 24 && (!o.upTo || until > o.upTo + 5 * MIN)) continue;
      const day = S.analyzeDay(key, cut(S.dayWindow(key), until), profile), f = S.finalize(base.slice(0, di).concat(day), profile)[di];
      line.push((h === 24 ? 'end' : h + ':00') + ' ' + r1(f.strain) + (f.workouts && f.workouts.length ? ' [' + f.workouts.length + ' act]' : ''));
    }
    console.log('strain: ' + line.join(' | ') + '  (resting rate used ' + r1(o.rest) + ', maximum ' + o.hrMax + ')');
    if (o.sleep) console.log('  sleep ' + hm(o.sleep.bed) + ' to ' + hm(o.sleep.wake));
    (o.workouts || []).forEach((a) => console.log('  activity ' + hm(a.start) + ' for ' + Math.round((a.end - a.start) / MIN) + ' min, ' + (a.auto ? 'found by the app' : 'logged') + (a.type ? ', ' + a.type : '') + ', strain ' + r1(a.strain) + ', avg ' + a.avg + ' max ' + a.max + (a.steps != null ? ', steps ' + a.steps : '')));
  });
})().catch((e) => { console.error(e.message); process.exit(1); });
