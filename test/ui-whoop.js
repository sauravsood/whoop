// Importing an invented WHOOP export through More > WHOOP history, in a phone-sized page.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/opt/node-tools/node_modules/playwright');
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { zip, shifted, SNAPSHOT } = require('./whoop-fixture.js');
const OUT = process.env.SHOTS || '/tmp';
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }), p = await ctx.newPage(), errors = [];
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await p.goto('file://' + __dirname + '/../index.html'); await p.waitForTimeout(800);
  const go = (t) => p.evaluate((x) => { const b = document.body.appendChild(Object.assign(document.createElement('button'), { hidden: true })); b.dataset.tab = x; b.click(); b.remove(); }, t);
  // The invented export ends this morning, so today's screens have WHOOP values.
  const today = await p.evaluate(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); });
  const yesterday = new Date(Date.UTC(+today.slice(0, 4), today.slice(5, 7) - 1, +today.slice(8, 10)) - 86400000).toISOString().slice(0, 10);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-')), file = path.join(dir, 'my_whoop_data.zip');
  fs.writeFileSync(file, zip(shifted(yesterday)));

  await go('more'); assert.match(await p.textContent('#screen'), /WHOOP history/);
  await p.click('[data-tab="whoop"]'); assert.match(await p.textContent('#screen'), /Import WHOOP export/);
  await p.setInputFiles('#whoopFile', file);
  await p.waitForFunction(() => /Imported:/.test(document.querySelector('#screen').textContent), null, { timeout: 15000 });
  let x = await p.textContent('#screen');
  assert.match(x, /Imported: 8 new, 0 updated, 0 already here/); assert.match(x, /3 days, 2 sleeps, 1 activity, 2 journal answers/); assert.match(x, /Month by month/); assert.match(x, /Running/); assert.ok(!/columns not found/.test(x));
  assert.ok(!/NaN|undefined|null|Infinity/.test(x)); await p.screenshot({ path: OUT + '/whoop-history.png', fullPage: true });
  console.log('ok   import from the file picker');

  await p.setInputFiles('#whoopFile', file);
  await p.waitForFunction(() => /0 new, 0 updated, 8 already here/.test(document.querySelector('#screen').textContent), null, { timeout: 15000 });
  console.log('ok   the same export again adds nothing');

  await p.reload(); await p.waitForTimeout(1200);
  // The invented export's first morning is yesterday: recovery 71, strain 11.8, Running, sleep 88%.
  await p.evaluate((d) => { const b = document.getElementById('screen').appendChild(Object.assign(document.createElement('button'), { hidden: true })); b.dataset.jday = d; b.click(); b.remove(); }, yesterday);
  for (const [tab, re] of [['recovery', /WHOOP said.*Recovery71%.*HRV64 ms/], ['strain', /WHOOP said.*Day strain11\.8.*Running 12\.4/], ['sleep', /WHOOP said.*Sleep performance88%.*Asleep6:50/]]) {
    await go(tab); const t = await p.textContent('#screen'); assert.match(t, re, tab); assert.ok(!/NaN|undefined|Infinity/.test(t), tab);
    await p.locator('.wsays').screenshot({ path: OUT + '/whoop-says-' + tab + '.png' });
  }
  console.log('ok   recovery, strain and sleep pages show WHOOP\'s values for that day');
  await go('more'); await p.click('[data-tab="whoop"]'); x = await p.textContent('#screen');
  assert.match(x, /3 days/); console.log('ok   kept after a reload');
  await p.click('#screen tr[data-wday="' + yesterday + '"]'); x = await p.textContent('#screen');
  for (const re of [/Recovery71/, /Day strain11\.8/, /Running/, /Zone 1/, /Fell asleep/, /Cycle started/]) assert.match(x, re);
  assert.ok(!/NaN|undefined|Infinity/.test(x)); console.log('ok   a WHOOP day page shows every column of that day');
  for (const [tab, re] of [['highlights', /are WHOOP's own numbers/], ['streaks', /are WHOOP's own numbers/]]) { await go(tab); const t = await p.textContent('#screen'); assert.match(t, re, tab); assert.ok(!/NaN|undefined|Infinity/.test(t), tab); }
  console.log('ok   highlights and streaks count WHOOP days, labelled');
  await go('more'); await p.click('[data-tab="whoop"]');
  // Rows from WHOOP's developer API (invented) sit apart from the export's days and answer the recovery question.
  await p.evaluate(() => new Promise((ok, no) => { const q = indexedDB.open('strap-whoop'); q.onerror = no; q.onsuccess = () => { const db = q.result, tx = db.transaction('kv', 'readwrite'), st = tx.objectStore('kv'), g = st.get('rows');
    g.onsuccess = () => { const v = g.result; v['api_workout:a1'] = { kind: 'api_workout', key: 'a1', day: '2026-02-03', raw: { sport_name: 'sauna', start: '2026-02-03T13:00:00Z', end: '2026-02-03T13:20:00Z', score_state: 'UNSCORABLE' } };
      v['api_workout:a2'] = { kind: 'api_workout', key: 'a2', day: '2026-02-04', raw: { sport_name: 'tennis', start: '2026-02-04T13:00:00Z', end: '2026-02-04T14:00:00Z' } }; v['api_profile:7'] = { kind: 'api_profile', key: '7', day: '', raw: { user_id: 7 } }; st.put(v, 'rows'); };
    tx.oncomplete = () => ok(); }; }));
  await p.reload(); await p.waitForTimeout(1200); await go('more'); await p.click('[data-tab="whoop"]'); x = await p.textContent('#screen');
  assert.match(x, /WHOOP account \(one-off fetch\)/); assert.match(x, /Saved from WHOOP's APIprofile1workout2/); assert.match(x, /Recovery sessions with datessauna/); assert.match(x, /3 days/);
  await p.click('[data-wlink]'); await p.waitForTimeout(300); assert.match(await p.textContent('#screen'), /isn't linked to the app's cloud/);
  console.log('ok   WHOOP API rows show apart, recovery sessions with their dates');
  const snap = path.join(dir, 'snapshot.json'); fs.writeFileSync(snap, JSON.stringify(SNAPSHOT));
  await p.setInputFiles('#whoopFile', snap);
  await p.waitForFunction(() => /WHOOP all time/.test(document.querySelector('#screen').textContent), null, { timeout: 15000 });
  x = await p.textContent('#screen');
  for (const re of [/Max heart rate188 bpm/, /Streak, 70%\+ sleep12 days/, /Running 11\.1 avg strain9/, /Total time asleep800 h \(300 h last year\)/, /Zone 150 h/, /WHOOP age33\.3 1\.5 years younger/, /Hours of Sleep\+0\.2\+0\.3/]) assert.match(x, re);
  assert.ok(!/NaN|undefined|null|Infinity/.test(x)); assert.match(x, /3 days/);
  await p.screenshot({ path: OUT + '/whoop-snapshot.png', fullPage: true });
  assert.match(x, /WHOOP, all time, dates not supplied\d+ sessions WHOOP counts that its export gives no dates forRecovery, no strain \(6\)Cold Shower6Other activities/);
  console.log('ok   a snapshot of WHOOP totals shows as given, sessions without dates kept as totals');
  fs.writeFileSync(file, 'not a zip at all'); fs.renameSync(file, file.replace('.zip', '.csv'));
  await p.setInputFiles('#whoopFile', file.replace('.zip', '.csv'));
  await p.waitForFunction(() => /Not imported/.test(document.querySelector('#screen').textContent), null, { timeout: 15000 });
  assert.match(await p.textContent('#screen'), /3 days/); console.log('ok   a wrong file changes nothing');
  assert.deepStrictEqual(errors, []);
  fs.rmSync(dir, { recursive: true });
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
