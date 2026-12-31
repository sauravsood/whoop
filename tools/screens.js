// Runs the built app on decoded records and prints what every screen says.
//   node tools/screens.js data.json [--tz Asia/Kolkata] [--now 2026-12-30T02:00:00Z] [--age 40] [--profile row.json] [--shots folder]
// data.json: { hr:[[t,bpm]], rr:[[t,ms,adjacent]], motion, temp, steps, sleep, activity, quality, accel, spo2 },
// times in ms, the same lists StrapData.range() gives. Nothing is sent anywhere.
// --profile: the details saved in the app, as the value of row set:strap.profile.v1 in table outside, so that strain,
// calories and activities match the phone. Its values are never printed, and the name is dropped.
// Keep real data and its pictures outside this repository.
const fs = require('fs'), path = require('path');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
let pw; try { pw = require('playwright'); } catch (e) { pw = require('/opt/node-tools/node_modules/playwright'); }
const d = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), all = {};
for (const k of ['hr', 'rr', 'motion', 'accel', 'temp', 'steps', 'sleep', 'activity', 'quality', 'spo2']) all[k] = (d[k] || []).sort((a, b) => a[0] - b[0]);
all.oxygen = require('../src/core.js').oxygenOf(all.spo2); // as src/store.js does it
if (arg('now')) for (const k in all) all[k] = all[k].filter((x) => x[0] <= Date.parse(arg('now'))); // nothing from later than the moment shown
const last = all.hr[all.hr.length - 1][0], now = arg('now') ? Date.parse(arg('now')) : last + 60000, shots = arg('shots'), age = Number(arg('age', 0)), profile = arg('profile') ? require('./profile.js')(arg('profile')) : age ? { age } : null;
const SCREENS = ['today', 'outlook', 'sleep', 'sleepMore', 'recovery', 'recoveryMore', 'strain', 'strainMore', 'health', 'monitor', 'stress', 'healthspan', 'planner', 'trends', 'journal', 'insights', 'heart', 'streaks', 'highlights', 'month', 'report', 'habits', 'editPlan', 'profile', 'review', 'settings', 'activity'];
(async () => {
  const exe = ['/opt/pw-browsers/chromium', '/usr/bin/google-chrome'].find((x) => fs.existsSync(x) && fs.statSync(x).isFile());
  const b = await pw.chromium.launch(exe ? { executablePath: exe, args: ['--no-sandbox'] } : {});
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, timezoneId: arg('tz', 'Asia/Kolkata'), offline: true })).newPage();
  p.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
  await p.clock.install({ time: now });
  await p.addInitScript(([o, a]) => {
    const cut = (l, f, t) => l.filter((x) => x[0] >= f && x[0] < t);
    const stub = { range: async (f, t) => Object.fromEntries(Object.keys(o).map((k) => [k, cut(o[k], f, t)])), extent: async () => ({ from: o.hr[0][0], to: o.hr[o.hr.length - 1][0] }) };
    Object.defineProperty(window, 'StrapData', { get: () => stub, set() {} });
    if (a) localStorage.setItem('strap.profile.v1', JSON.stringify(a));
  }, [all, profile]);
  if (profile) console.log('details passed: ' + Object.keys(profile).join(', '));
  await p.goto('file://' + path.resolve(__dirname, '../index.html')); await p.clock.runFor(3000); await p.waitForTimeout(4000);
  for (const s of SCREENS) {
    if (s === 'activity') { // opened by tapping one on Home, so there must be one
      await p.evaluate(() => { const q = document.body.appendChild(Object.assign(document.createElement('button'), { hidden: true })); q.dataset.tab = 'today'; q.click(); q.remove(); }); await p.clock.runFor(1500);
      const one = await p.$('#screen [data-act]'); if (!one) { console.log('\n## activity\nno activity recorded'); continue; }
      await one.evaluate((q) => q.click());
    } else await p.evaluate((x) => { const q = document.body.appendChild(Object.assign(document.createElement('button'), { hidden: true })); q.dataset.tab = x; q.click(); q.remove(); }, s);
    await p.clock.runFor(1500); await p.waitForTimeout(150);
    console.log('\n## ' + s + '\n' + (await p.innerText('#screen')).replace(/\s*\n\s*/g, ' | '));
    if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, s + '.png'), fullPage: true }); }
  }
  const S = require('../src/scores.js'); console.log('\nscores version ' + S.VERSION);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
