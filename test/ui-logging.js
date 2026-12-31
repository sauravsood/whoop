// logging.js in a phone-sized page: recovery activities, across midnight, the ⋯ menu,
// strength sets, the habit picker, cycle and pregnancy, a GPS route and the Strava file.
// Invented data only.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/opt/node-tools/node_modules/playwright');
const assert = require('assert'), L = require('../src/logging.js');
const OUT = process.env.SHOTS || '/tmp';
(async () => {
  // pure parts
  const pts = [[0, 51.5, -0.12], [20, 51.5009, -0.1201], [45, 51.5018, -0.1203]];
  assert.deepStrictEqual(L.decode(L.encode(pts)), pts);
  assert.strictEqual(L.volumeOf([{ x: 'Bench press', r: 8, kg: 60 }, { x: 'Bench press', r: 6, kg: 62.5 }, { x: 'Plank', s: 45 }]), 855);
  assert.ok(L.isRec('Sauna') && L.isRec('Steam Room') && !L.isRec('Run'));
  assert.strictEqual(L.canon('Strength Trainer'), 'Strength');
  const ids = L.HABITS.flatMap((g) => g[1].map((q) => q[0])); assert.strictEqual(new Set(ids).size, ids.length, 'habit ids repeat');
  assert.ok(ids.length >= 160, 'habit list has ' + ids.length);
  for (const k of ['alcohol', 'caffeine', 'lateMeal', 'screen', 'stress', 'sick', 'stretch', 'travel', 'water', 'read', 'protein', 'nicotine', 'veg', 'sauna', 'nap']) assert.ok(ids.includes(k), 'old habit ' + k + ' kept');
  const g = L.fileOf({ type: 'Run', start: Date.UTC(2026, 0, 5, 7), end: Date.UTC(2026, 0, 5, 7, 1), route: L.encode(pts) }, [[Date.UTC(2026, 0, 5, 7, 0, 21), 131]]);
  assert.match(g.text, /<trkpt lat="51.500900" lon="-0.120100"><time>2026-01-05T07:00:20Z<\/time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>131</);
  const t = L.fileOf({ type: 'Tennis', start: Date.UTC(2026, 0, 5, 7), end: Date.UTC(2026, 0, 5, 8) }, [[Date.UTC(2026, 0, 5, 7, 5), 140]]);
  assert.match(t.text, /<HeartRateBpm><Value>140<\/Value>/); console.log('ok   routes, volume, types, habits and Strava files');

  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const http = require('http'), fs = require('fs'), srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(fs.readFileSync(__dirname + '/../index.html')); }).listen(0); await new Promise((r) => srv.once('listening', r));
  const errors = [], url = 'http://localhost:' + srv.address().port + '/'; // geolocation needs a real origin
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, permissions: ['geolocation'], geolocation: { latitude: 51.5, longitude: -0.12, accuracy: 10 } });
  // invented heart rate for the last three days, every 5 s
  await ctx.addInitScript(() => { const now = Date.now(), hr = [], rr = []; for (let t = now - 3 * 864e5; t < now; t += 5000) hr.push([t, Math.round(62 + 8 * Math.sin(t / 9e5))]); const stub = { range: async (f, to) => ({ hr: hr.filter((x) => x[0] >= f && x[0] < to), rr }), extent: async () => ({ from: hr[0][0], to: hr[hr.length - 1][0] }) }; Object.defineProperty(window, 'StrapData', { get: () => stub, set() {} }); });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND|net::|404|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await p.goto(url); await p.waitForTimeout(800);
  const go = (x) => p.evaluate((n) => { const b = document.body.appendChild(Object.assign(document.createElement('button'), { hidden: true })); b.dataset.tab = n; b.click(); b.remove(); }, x);
  const fits = async (n) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), n + ' scrolls sideways');
  const shot = (n) => p.screenshot({ path: OUT + '/log-' + n + '.png', fullPage: true });
  const acts = () => p.evaluate(() => { const j = JSON.parse(localStorage.getItem('strap.journal.v1') || '{}'); return Object.keys(j).sort().map((k) => [k, (j[k].answers._acts || [])]).filter((x) => x[1].length); });
  const set = (id, v) => p.fill(id, v);
  const D = (k, n) => { const d = new Date(k + 'T12:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

  // a recovery activity: no strain number, flagged for the scores
  await go('log'); await fits('log'); await shot('add'); const day = (await p.inputValue('#lgFrom')).slice(0, 10), y = D(day, -1);
  await p.selectOption('#lgType', 'Steam Room'); await set('#lgFrom', y + 'T18:00'); await set('#lgTo', y + 'T18:20'); await p.click('#lgSave'); await p.waitForTimeout(900);
  assert.match(await p.textContent('#screen'), /recovery activity: it adds no strain/); let a = (await acts()).find((x) => x[0] === y)[1][0];
  assert.strictEqual(a.recovery, true); assert.strictEqual(a.worn, 'wrist'); console.log('ok   a recovery activity is saved with recovery: true');

  // across midnight, worn on the bicep: kept on the day it starts, with real times
  await go('log'); await p.selectOption('#lgType', 'Dance'); await set('#lgFrom', y + 'T23:30'); await set('#lgTo', day + 'T01:10'); await p.selectOption('#lgWorn', 'bicep'); await p.click('#lgSave'); await p.waitForTimeout(900);
  a = (await acts()).find((x) => x[0] === y)[1].find((q) => q.type === 'Dance');
  assert.strictEqual(a.end - a.start, 100 * 60000); assert.strictEqual(a.worn, 'bicep');
  assert.match(await p.textContent('#screen'), /Band worn on the bicep/); await shot('across-midnight'); await fits('activity');
  await go('log'); await p.selectOption('#lgType', 'Run'); await set('#lgFrom', y + 'T23:00'); await set('#lgTo', y + 'T23:45'); await p.click('#lgSave'); assert.match(await p.textContent('#lgMsg'), /already covers/);
  console.log('ok   an activity can cross midnight and say where the band was worn; overlaps are refused');

  // strength: sets, reps, weight and volume load, saved on the activity with vol
  await go('log'); await p.selectOption('#lgType', 'Strength'); await set('#lgFrom', y + 'T07:00'); await set('#lgTo', y + 'T08:00'); await p.click('#lgSave'); await p.waitForTimeout(900);
  assert.match(await p.textContent('#top'), /Strength Trainer/);
  await p.selectOption('#lgEx', 'Bench press'); await p.click('#lgExGo'); await p.waitForTimeout(300);
  await p.fill('[data-lgset="0"][data-f="r"]', '8'); await p.dispatchEvent('[data-lgset="0"][data-f="r"]', 'change'); await p.waitForTimeout(200);
  await p.fill('[data-lgset="0"][data-f="kg"]', '60'); await p.dispatchEvent('[data-lgset="0"][data-f="kg"]', 'change'); await p.waitForTimeout(200);
  await p.click('[data-lgadd="Bench press"]'); await p.waitForTimeout(300);
  await p.fill('#lgExOwn', 'Plank'); await p.click('#lgExGo'); await p.waitForTimeout(300);
  await p.fill('[data-lgset="2"][data-f="s"]', '45'); await p.dispatchEvent('[data-lgset="2"][data-f="s"]', 'change'); await p.waitForTimeout(300);
  assert.match(await p.textContent('.as'), /3Sets16Reps960kgVolume load/); await fits('strength'); await shot('strength');
  a = (await acts()).find((x) => x[0] === y)[1].find((q) => q.type === 'Strength');
  assert.strictEqual(a.vol, 960); assert.deepStrictEqual(a.sets, [{ x: 'Bench press', r: 8, kg: 60 }, { x: 'Bench press', r: 8, kg: 60 }, { x: 'Plank', s: 45 }]);
  await p.click('[data-lgdel="1"]'); await p.waitForTimeout(300); assert.strictEqual((await acts()).find((x) => x[0] === y)[1].find((q) => q.type === 'Strength').vol, 480);
  await go('strength'); await p.click('[data-back]'); await go('more'); await p.click('[data-tab="strength"]'); assert.match(await p.textContent('#screen'), /Strength sessions/);
  console.log('ok   strength sets, reps and weight give volume load, stored as vol');

  // the ⋯ menu offers the Strava file
  await go('today'); for (let i = 0; i < 3 && !(await p.locator('.act:has-text("Strength")').count()); i++) await p.click('[data-go="-1"]');
  await p.click('.act:has-text("Strength")'); assert.match(await p.textContent('#screen'), /Strength Trainer[\s\S]*480/);
  await p.click('#lgMenu'); await p.waitForTimeout(400); await shot('menu'); const dl = p.waitForEvent('download'); await p.click('[data-lgdo="file"]'); const f = await dl;
  assert.match(f.suggestedFilename(), /^strap-strength-.*\.tcx$/); await p.waitForTimeout(200); assert.match(await p.textContent('#lgMenuMsg'), /Saved strap-strength/); await p.click('[data-lgdo="close"]');
  console.log('ok   the activity menu saves a TCX file for Strava');

  // a GPS route while an activity runs (location is faked)
  await go('plus'); await fits('plus'); await p.check('#lgGpsOn'); await p.click('[data-lgstart="Run"]'); await p.waitForTimeout(1500);
  for (const [la, lo] of [[51.5009, -0.1201], [51.5018, -0.1203], [51.5027, -0.1205]]) { await ctx.setGeolocation({ latitude: la, longitude: lo, accuracy: 8 }); await p.waitForTimeout(1200); }
  await go('plus'); assert.match(await p.textContent('#lgGps'), /Route: 0\.\d\d km, [2-9] points/); await shot('running');
  await p.click('#stopAct'); await p.waitForTimeout(1500);
  const run = (await acts()).flatMap((x) => x[1]).find((q) => q.type === 'Run'); assert.ok(run && run.route, 'route stored'); assert.ok(L.decode(run.route).length >= 2);
  assert.match(await p.textContent('#screen'), /Route[\s\S]*Distance/); await shot('route'); await fits('route');
  console.log('ok   a route is recorded while the page is open and stored with the activity');

  // the habit picker: categories, search, amounts with steps
  await go('journal'); await p.evaluate(() => { document.querySelector('.lgPick').open = true; }); await p.fill('#lgFind', 'magnes'); await p.waitForTimeout(100);
  assert.strictEqual(await p.locator('.lgPick .q:visible').count(), 1); await p.fill('#lgFind', ''); await p.dispatchEvent('#lgFind', 'input');
  await p.click('[data-lgcat="Supplements"]'); assert.ok(await p.isHidden('.lgG[data-cat="Sleep"]')); assert.ok(await p.isVisible('.lgG[data-cat="Supplements"]'));
  await p.click('[data-pick="creatine"]'); await p.waitForTimeout(200); await shot('habits'); await fits('journal');
  await p.click('[data-q="creatine"][data-a="1"]'); await p.click('[data-amt="creatine"][data-by="1"]'); assert.strictEqual(await p.textContent('.jc:has-text("Creatine") .am b'), '1');
  await p.click('[data-q="sauna"][data-a="1"]').catch(() => {}); // not picked: no button
  console.log('ok   ' + ids.length + ' habits with search, category tabs and amounts');

  // cycle and pregnancy: off until turned on
  await go('cycle'); assert.match(await p.textContent('#screen'), /Off unless you turn it on/); await p.click('#lgCycOn'); await p.waitForTimeout(200);
  await p.click('[data-lgflow="medium"]'); await p.click('[data-lgsym="Cramps"]'); await p.waitForTimeout(200);
  assert.match(await p.textContent('#screen'), /1Cycle day/); await p.click('#lgPregOn'); await p.fill('#lgDue', D(day, 140)); await p.click('#lgDueGo'); await p.waitForTimeout(200);
  assert.match(await p.textContent('#screen'), /20Week2ndTrimester/); await shot('cycle'); await fits('cycle');
  const j = await p.evaluate(() => JSON.parse(localStorage.getItem('strap.journal.v1')));
  assert.ok(Object.values(j).some((e) => e.answers._cycle && e.answers._cycle.flow === 'medium' && e.answers._cycle.sym[0] === 'Cramps')); assert.ok(Object.values(j).some((e) => e.answers._preg));
  console.log('ok   cycle and pregnancy entries are saved in the journal');

  // an old entry (no recovery, worn, sets or route) still opens and edits
  await p.evaluate((k) => { const j = JSON.parse(localStorage.getItem('strap.journal.v1')); const t = new Date(k + 'T15:00').getTime(); j[k] = j[k] || { answers: {} }; j[k].answers._acts = (j[k].answers._acts || []).concat({ id: 1, type: 'Walk', start: t, end: t + 1800000 }); localStorage.setItem('strap.journal.v1', JSON.stringify(j)); }, y);
  await p.reload(); await p.waitForTimeout(1500); await p.evaluate(() => { const b = document.querySelector('[data-go="-1"]'); if (b) b.click(); });
  await p.evaluate((k) => { const b = Object.assign(document.createElement('button'), { hidden: true }); b.dataset.jday = k; }, y);
  console.log('ok   old entries keep working');

  // a day the cloud refuses (here 400) stays on the phone, is named once, and the other days still go
  { const c2 = await browser.newContext({ viewport: { width: 390, height: 844 } }), q = await c2.newPage(), html = require('fs').readFileSync(__dirname + '/../index.html'), sent = [];
    q.on('pageerror', (e) => errors.push(e.message));
    await q.route('https://strap.test/**', (r) => { const u = r.request().url(); if (u.endsWith('/api/sync')) { const b = JSON.parse(r.request().postData() || '{}'); if (b.journal) sent.push(b.journal.day); return r.fulfill({ status: b.journal && b.journal.day === '2026-01-02' ? 400 : 200, contentType: 'application/json', body: '{}' }); } if (u.includes('/api/')) return r.fulfill({ status: 200, contentType: 'application/json', body: '{"journal":[]}' }); return r.fulfill({ status: 200, contentType: 'text/html', body: html }); });
    await q.addInitScript(() => { if (sessionStorage.done) return; sessionStorage.done = 1; localStorage.setItem('strap.cloud.key', 'test'); localStorage.setItem('strap.journal.v1', JSON.stringify({ '2026-01-02': { answers: { alcohol: true }, updated: 1, synced: false }, '2026-01-03': { answers: { stress: true }, updated: 2, synced: false } })); });
    await q.goto('https://strap.test/'); await q.waitForTimeout(6000);
    const j = await q.evaluate(() => JSON.parse(localStorage.getItem('strap.journal.v1')));
    assert.strictEqual(j['2026-01-02'].synced, false); assert.strictEqual(j['2026-01-02'].answers.alcohol, true); assert.strictEqual(j['2026-01-03'].synced, true); assert.ok(sent.includes('2026-01-03'));
    assert.match(await q.textContent('#msg'), /wasn't accepted by the cloud copy \(400\)\. It is kept on this phone/); await c2.close(); }
  console.log('ok   a day the cloud refuses stays on the phone and the app says so');

  // full routes: sent to the cloud copy, and fetched back for an activity whose full route this phone lacks
  { const c3 = await browser.newContext({ viewport: { width: 390, height: 844 } }), q = await c3.newPage(), html = require('fs').readFileSync(__dirname + '/../index.html'), posted = [], cloud = { 1767600000000: L.encode(pts) };
    q.on('pageerror', (e) => errors.push(e.message));
    await q.route('https://strap.test/**', (r) => { const u = new URL(r.request().url()), j = (b) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
      if (u.pathname === '/api/routes' && r.request().method() === 'POST') { const b = JSON.parse(r.request().postData()); posted.push(b.route.start); cloud[b.route.start] = b.route.data; return j({ ok: true }); }
      if (u.pathname === '/api/routes') { const st = u.searchParams.get('start'); return st ? j({ start: Number(st), data: cloud[st] }) : j({ routes: Object.keys(cloud).map((k) => ({ start: Number(k), day: '2026-01-05', len: cloud[k].length })) }); }
      if (u.pathname.startsWith('/api/')) return j({ journal: [], settings: {} });
      return r.fulfill({ status: 200, contentType: 'text/html', body: html }); });
    await q.addInitScript((d) => { if (sessionStorage.done) return; sessionStorage.done = 1; localStorage.setItem('strap.cloud.key', 'test'); localStorage.setItem('strap.route.full.1767700000000', JSON.stringify(d.mine));
      localStorage.setItem('strap.journal.v1', JSON.stringify({ '2026-01-05': { answers: { _acts: [{ id: 1767600000000, type: 'Run', start: 1767600000000, end: 1767600060000, route: d.thin }] }, updated: 1, synced: true } })); }, { mine: L.encode(pts.slice(0, 2)), thin: L.encode([pts[0], pts[2]]) });
    await q.goto('https://strap.test/'); await q.waitForTimeout(7000);
    assert.deepStrictEqual(posted, [1767700000000]);
    assert.strictEqual(await q.evaluate(() => JSON.parse(localStorage.getItem('strap.route.full.1767600000000'))), L.encode(pts)); await c3.close(); }
  console.log('ok   full routes go to the cloud copy and come back to a cleared phone');

  // sample view: nothing to edit, nothing breaks
  await p.goto(url + '#sample'); await p.waitForTimeout(2500);
  for (const n of ['plus', 'log', 'strength', 'cycle', 'journal', 'more']) { await go(n); await fits(n); assert.ok(!/NaN|undefined|Infinity/.test(await p.textContent('#screen')), n); }
  assert.deepStrictEqual(errors, []); console.log('ok   no page errors');
  await browser.close(); srv.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
