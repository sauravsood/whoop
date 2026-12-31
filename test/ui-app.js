// The score screens in a phone-sized page: empty, sample, and real saved data.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/opt/node-tools/node_modules/playwright');
const assert = require('assert'), M = require('../src/sample.js'), S = require('../src/scores.js');
const OUT = process.env.SHOTS || '/tmp';
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errors = [], url = 'file://' + __dirname + '/../index.html';
  const open = async (hash, init, arg) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true }), page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    if (init) await page.addInitScript(init, arg);
    await page.goto(url + hash); await page.waitForTimeout(800); return page;
  };
  const tabs = ['today', 'health', 'plus', 'trends', 'more', 'recovery', 'recoveryMore', 'sleep', 'sleepMore', 'strain', 'strainMore', 'stress', 'monitor', 'healthspan', 'metric', 'outlook', 'editDash', 'insights', 'planner', 'journal', 'you', 'breathe', 'log', 'heart', 'streaks', 'badges', 'highlights', 'month', 'report', 'habits', 'editPlan'], NONE = ['--', '--', '--'];
  const go = (p, t) => p.evaluate((x) => { const b = document.body.appendChild(Object.assign(document.createElement('button'), { hidden: true })); b.dataset.tab = x; b.click(); b.remove(); }, t);
  const fits = async (p, t) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), t + ' scrolls sideways');

  // Three parts that don't need each other. PART=A, B or C runs one, so they can run side by side.
  const PART = process.env.PART || 'ABC'; let p;
  const today = S.dayKey(Date.now() - 4 * 3600000), all = { hr: [], rr: [] };
  for (let i = 8; i >= 1; i--) { const d = M.day(S.addDays(today, -i), { bed: -1, wake: 6.5, sleepHr: 52 + i % 3, rmssd: 55 + i, resp: 14.4, workout: i % 2 ? [18, 45, 148] : null }, i); const from = i === 8 ? 0 : S.dayStart(S.addDays(today, -i)) - 6 * 3600000; all.hr = all.hr.filter((x) => x[0] < from).concat(d.hr); all.rr = all.rr.concat(d.rr); }
  if (PART.includes('A')) {
  p = await open('');
  for (const t of tabs) { await go(p, t); await fits(p, t); assert.ok(!/NaN|undefined|null|Infinity/.test(await p.textContent('#screen')), t); }
  await go(p, 'today'); assert.deepStrictEqual(await p.$$eval('.dial .n', (a) => a.map((x) => x.textContent)), NONE);
  await p.screenshot({ path: OUT + '/empty.png', fullPage: true });
  console.log('ok   empty: no numbers, no sideways scroll');

  await p.click('#goSample'); await p.waitForFunction(() => /\d/.test(document.querySelector('.dial .n').textContent), null, { timeout: 30000 });
  for (const t of tabs) {
    await go(p, t); await fits(p, t); const x = await p.textContent('#screen');
    assert.match(x, /Sample data/); assert.ok(!/NaN|undefined|null|Infinity/.test(x), t); await p.screenshot({ path: OUT + '/' + t + '.png', fullPage: true });
  }
  await go(p, 'trends'); await p.click('[data-metric="recovery"]'); const c = p.locator('.chart').first(); await c.hover({ position: { x: 200, y: 50 } }); assert.match(await c.locator('.tip').textContent(), /: \d+%/);
  for (const k of await p.evaluate(() => { document.querySelector('[data-back]').click(); return [...document.querySelectorAll('[data-metric]')].map((b) => b.dataset.metric); })) for (const s of ['W', 'M', '6M']) { await go(p, 'trends'); await p.click('[data-metric="' + k + '"]'); await p.click('[data-span="' + s + '"]'); assert.ok(!/NaN|undefined|null|Infinity/.test(await p.innerHTML('#screen')), k + s); await fits(p, k + s); }
  await go(p, 'today'); await go(p, 'sleep'); await p.click('[data-info]'); assert.match(await p.textContent('.sheet'), /our own estimate/); await p.click('.sheet button'); await p.click('.gbox'); await p.click('[data-back]'); assert.match(await p.textContent('#screen'), /Sleep performance/); await p.click('[data-back]'); assert.ok(await p.locator('.rings').count()); console.log('ok   every trend opens, info sheet and back work');
  for (const [t, k, n] of [['month', 'month', /^monthly-report-\d{4}-\d\d\.pdf$/], ['report', 'health', /^health-report-.*\.pdf$/], ['trends', 'week', /^weekly-report-.*\.pdf$/]]) { await go(p, t); await p.click('[data-pdf="' + k + '"]'); const [f] = await Promise.all([p.waitForEvent('download'), p.click('.sheet a')]); assert.match(f.suggestedFilename(), n); await p.click('.sheet button'); }
  await go(p, 'month'); await p.click('[data-year="strain"]'); assert.strictEqual(await p.getAttribute('[data-year="strain"]', 'aria-pressed'), 'true'); console.log('ok   reports are saved as PDF, the year map switches');
  await go(p, 'today'); await p.click('#endSample'); await p.waitForTimeout(500);
  assert.deepStrictEqual(await p.$$eval('.dial .n', (a) => a.map((x) => x.textContent)), NONE);
  assert.ok(!/recovery|hist/.test(await p.evaluate(() => JSON.stringify(localStorage))), 'sample data was saved');
  console.log('ok   sample: labelled on every screen, never saved');

  }
  if (PART.includes('B')) {
  // eight days in the store, as the sync code will provide them
  p = await open('', (a) => { window.calls = 0; window.StrapData = { range: async (f, t) => { window.calls++; const k = (l) => l.filter((x) => x[0] >= f && x[0] < t); return { hr: k(a.hr), rr: k(a.rr) }; }, extent: async () => ({ from: a.hr[0][0], to: a.hr[a.hr.length - 1][0] }) }; const stub = window.StrapData; Object.defineProperty(window, 'StrapData', { get: () => stub, set() {} }); localStorage.setItem('strap.profile.v1', JSON.stringify(window.prof || { age: 40, sex: 'm', weight: 75 })); }, all);
  await p.waitForTimeout(1500); await p.click('[data-go="-1"]');
  const n = await p.$$eval('.dial .n', (a) => a.map((x) => x.textContent)); n.forEach((x) => assert.match(x, /^\d+(\.\d)?%?$/)); console.log('ok   stored data: yesterday reads ' + n.join(', '));
  // settings: other units and back leave what is saved alone; zones follow the choice and strain doesn't
  { const q = await open('', (a) => { const stub = { range: async (f, t) => { const k = (l) => l.filter((x) => x[0] >= f && x[0] < t); return { hr: k(a.hr), rr: k(a.rr) }; }, extent: async () => ({ from: a.hr[0][0], to: a.hr[a.hr.length - 1][0] }) }; Object.defineProperty(window, 'StrapData', { get: () => stub, set() {} }); if (!localStorage.getItem('strap.profile.v1')) localStorage.setItem('strap.profile.v1', JSON.stringify({ age: 40, sex: 'm', weight: 75, height: 178 })); }, all);
    const see = async () => { await go(q, 'today'); await q.waitForTimeout(1500); if (await q.textContent('.dial .n') === '--') await q.click('[data-go="-1"]'); const s = await q.$$eval('.dial .n', (a) => a.map((x) => x.textContent)); await go(q, 'strainMore'); return [s.join(), await q.textContent('#screen')]; }, saved = () => q.evaluate(() => JSON.parse(localStorage.getItem('strap.profile.v1')));
    await q.waitForTimeout(1500); const a = await see();
    await go(q, 'settings'); await q.click('[data-set="units:us"]'); await q.click('[data-set="zoneBy:max"]'); await fits(q, 'settings'); await go(q, 'you'); assert.strictEqual(await q.inputValue('#pWeight'), '165.3'); assert.strictEqual(await q.inputValue('#pHeight'), '70.1');
    await q.click('#saveYou'); const s = await saved(); assert.ok(Math.abs(s.weight - 75) < 0.1 && Math.abs(s.height - 178) < 0.2 && s.units === 'us' && s.zoneBy === 'max', JSON.stringify(s));
    const b = await see(); assert.strictEqual(b[0], a[0], 'scores stay'); assert.match(a[1], /40-60%/); assert.match(b[1], /50-60%/); assert.notStrictEqual(a[1], b[1]); await q.context().close(); console.log('ok   settings: units and zones ' + a[0]); }
  // a record 200 days old widens the history; older days are kept outside localStorage and not worked out twice
  { const q = await open('', () => { window.asked = 0; const D = 86400000, from = Date.now() - 200 * D, hr = []; for (let t = from; t < from + 3 * 36e5; t += 5000) hr.push([t, 60]); const stub = { range: async (f, t) => { window.asked++; return { hr: hr.filter((x) => x[0] >= f && x[0] < t), rr: [] }; }, extent: async () => ({ from, to: Date.now() }) }; Object.defineProperty(window, 'StrapData', { get: () => stub, set() {} }); });
    const n = () => q.evaluate(() => [window.asked, Object.keys(JSON.parse(localStorage.getItem('strap.days.v1')).days).length]);
    await q.waitForFunction(() => localStorage.getItem('strap.days.v1'), null, { timeout: 20000 }); await q.waitForTimeout(400); const a = await n(); assert.ok(a[0] > 195 && a[1] === 181, 'first ' + a);
    await q.reload(); await q.waitForTimeout(2500); const b = await n(); assert.ok(b[0] < 5 && b[1] === 181, 'again ' + b); await go(q, 'streaks'); assert.match(await q.textContent('#screen'), /go back 20\d days/);
    // a hidden number leaves the screens and comes back
    await go(q, 'monitor'); assert.match(await q.textContent('#screen'), /Skin temp/); await go(q, 'hideSet'); await q.click('[data-hide="temp"]'); await fits(q, 'hideSet');
    for (const t of ['monitor', 'trends', 'report']) { await go(q, t); assert.ok(!/Skin temp/.test(await q.textContent('#screen')), 'hidden on ' + t); }
    await go(q, 'hideSet'); await q.click('[data-hide="temp"]'); await go(q, 'trends'); assert.match(await q.textContent('#screen'), /Skin temp/); await q.context().close(); console.log('ok   history past 180 days, hidden numbers'); }
  // cards ticked off on Home
  const kinds = async () => { const l = []; while (await p.locator('[data-seen]').count()) { l.push((await p.getAttribute('[data-seen]', 'data-seen')).slice(11)); await p.click('[data-seen]'); } return l; };
  assert.deepStrictEqual(await kinds(), ['strain', 'recovery', 'sleep']); assert.strictEqual(await p.locator('.ins').count(), 0); await p.reload(); await p.waitForTimeout(1500); await p.click('[data-go="-1"]'); assert.strictEqual(await p.locator('.ins').count(), 0);
  await p.evaluate(() => { const k = 'strap.seen.v1', l = JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(l.filter((x) => !/strain/.test(x)).concat('2020-01-01 sleep'))); }); await p.reload(); await p.waitForTimeout(1500); await p.click('[data-go="-1"]');
  assert.deepStrictEqual(await kinds(), ['strain']); assert.ok(!/2020/.test(await p.evaluate(() => localStorage.getItem('strap.seen.v1')))); console.log('ok   a ticked card stays away after a reload, and when another joins');
  const calls = await p.evaluate(() => window.calls);
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('strap:data', { detail: { from: Date.now() - 1000, to: Date.now() } }))); await p.waitForTimeout(500);
  assert.ok(await p.evaluate(() => window.calls) - calls <= 2, 'recomputed too much'); console.log('ok   new data redoes only its own days');
  await go(p, 'sleepMore'); await p.fill('#bedAt', '23:30'); await p.fill('#wakeAt', '06:00'); await p.click('#saveSleep'); await p.waitForTimeout(800);
  assert.match(await p.textContent('#screen'), /6:2\d|6:30/); assert.match(await p.textContent('#screen'), /times you set/); console.log('ok   corrected sleep times are used');
  await go(p, 'journal'); assert.strictEqual(await p.locator('.jc').count(), 0, 'nothing picked: no habits on'); assert.ok(await p.evaluate(() => document.querySelector('.lgPick').open), 'the list opens to pick');
  await p.click('[data-pick="alcohol"]'); await p.click('[data-q="alcohol"][data-a="1"]'); await p.evaluate(() => { document.querySelector('.lgPick').open = true; }); await p.fill('#addQ', '<img src=x onerror=alert(1)>'); await p.click('#addQGo'); await p.reload(); await p.waitForTimeout(800); await go(p, 'journal'); await p.click('[data-go="-1"]');
  assert.strictEqual(await p.getAttribute('[data-q="alcohol"][data-a="1"]', 'aria-pressed'), 'true'); assert.strictEqual(await p.locator('#screen img').count(), 0); console.log('ok   journal survives a reload, own questions are escaped');

  // logging.js: times carry their date, so an activity may cross midnight.
  const dayOfForm = async () => (await p.inputValue('#lgFrom')).slice(0, 10), set = async (id, d, hm) => p.fill(id, d + 'T' + hm);
  await go(p, 'log'); let dd = await dayOfForm(); await set('#lgFrom', dd, '10:00'); await set('#lgTo', dd, '10:40'); await p.selectOption('#lgType', 'Yoga'); await p.click('#lgSave'); await p.waitForTimeout(900);
  assert.match(await p.textContent('#top'), /Yoga/); await p.screenshot({ path: OUT + '/activity.png', fullPage: true }); assert.match(await p.textContent('#screen'), /0:40/);
  assert.match(await p.textContent('#screen'), /Added by you/); await p.click('#lgMenu'); assert.match(await p.textContent('.sheet'), /Export for Strava/); await p.click('[data-lgdo="edit"]'); await p.selectOption('#lgType', 'Rowing'); await set('#lgFrom', dd, '10:10'); await set('#lgTo', dd, '11:00'); await p.click('#lgEdit'); await p.waitForTimeout(900);
  assert.match(await p.textContent('#top'), /Rowing/); assert.match(await p.textContent('#screen'), /0:50/);
  await p.click('#lgMenu'); await p.click('[data-lgdo="edit"]'); await set('#lgTo', dd, '10:05'); await p.click('#lgEdit'); assert.match(await p.textContent('#lgMsg'), /end must be after/); console.log('ok   an activity can be edited, bad times are refused');
  await p.click('#lgMenu'); await p.click('[data-lgdo="ask"]'); await p.click('[data-lgdo="del"]'); await p.waitForTimeout(900); assert.ok(!/Rowing/.test(await p.textContent('#screen'))); console.log('ok   an activity can be logged, opened and deleted');
  await go(p, 'journal'); assert.strictEqual(await p.getAttribute('[data-q="alcohol"][data-a="1"]', 'aria-pressed'), 'true'); await p.click('[data-amt="alcohol"][data-by="1"]'); await p.click('[data-amt="alcohol"][data-by="1"]'); assert.strictEqual(await p.textContent('.am b'), '2');
  await go(p, 'habits'); await p.selectOption('#hPick', 'alcohol'); assert.match(await p.textContent('#screen'), /2\.0|Drinks a time/); await go(p, 'journal'); await p.click('[data-q="alcohol"][data-a="1"]'); assert.strictEqual(await p.locator('.am').count(), 0); console.log('ok   journal amounts are kept and go with the answer');
  await go(p, 'editPlan'); await p.click('[data-plan="2"]'); await go(p, 'today'); await p.click('[data-go="1"]'); assert.match(await p.textContent('.plan'), /Sleep deeper/); await p.click('[data-go="-1"]'); await go(p, 'sleep'); await p.click('[data-info="hoursPct"]'); assert.match(await p.textContent('.sheet'), /Optimal/); assert.ok(await p.isVisible('.sheet')); await p.click('.sheet button');
  await go(p, 'editPlan'); await p.click('[data-goal="steps"]'); assert.strictEqual(await p.getAttribute('[data-goal="steps"]', 'aria-pressed'), 'true'); console.log('ok   plan goals can be picked');
  await go(p, 'planner'); await p.fill('#wakeGoal', '07:00'); await p.dispatchEvent('#wakeGoal', 'change'); assert.match(await p.textContent('.bed'), /\d+:\d\d/); console.log('ok   sleep planner gives a bedtime');

  p = await open('', require('./fake-bluetooth.js')); await p.click('#goConnect'); await p.waitForTimeout(5000);
  assert.match(await p.textContent('.liveHr'), /^\d+$/);
  await go(p, 'plus'); await p.click('[data-lgstart="Run"]'); await p.waitForTimeout(2200); assert.match(await p.textContent('#actClock'), /^00:0[1-4]$/); await p.click('#stopAct'); await p.waitForTimeout(800);
  assert.match(await p.textContent('#top'), /Run/); assert.match(await p.textContent('#screen'), /Recorded live/); console.log('ok   an activity can be started and finished live'); console.log('ok   connecting from Today shows live heart rate');

  }
  if (PART.includes('C')) {
  // The day turns with the sleep: the same app at different hours.
  const at = async (hour, hash, data) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
    const k = '2026-03-10'; await page.clock.install({ time: S.dayStart(k) + hour * 36e5 });
    if (data) await page.addInitScript((a) => { const stub = { range: async (f, t) => { const c = (l) => l.filter((x) => x[0] >= f && x[0] < t); return { hr: c(a.hr), rr: c(a.rr) }; }, extent: async () => ({ from: a.hr[0][0], to: a.hr[a.hr.length - 1][0] }) }; Object.defineProperty(window, 'StrapData', { get: () => stub, set() {} }); }, data);
    await page.goto(url + hash); if (hash) await page.waitForFunction(() => window.StrapScores && document.querySelector('.dial .n'));
    for (let i = 0; i < 40; i++) { await page.clock.runFor(500); await page.waitForTimeout(100); if (/^\d/.test(await page.textContent('.dial .n'))) break; if (i > 15 && !hash) break; }
    const dial = await page.textContent('.dial .n'); await ctx.close(); return [/^\d/.test(dial)];
  };
  for (const h of [1, 5, 9, 15]) assert.ok((await at(h, '#sample'))[0], 'sample at ' + h);
  const k = '2026-03-10', m = M.day(k, { bed: -1.5, wake: 6.8, sleepHr: 54, rmssd: 58, resp: 14.6, workout: null }, 5), only = (a, b) => { const c = (l) => l.filter((x) => x[0] >= S.dayStart(k) + a * 36e5 && x[0] < S.dayStart(k) + b * 36e5); return { hr: c(m.hr), rr: c(m.rr) }; };
  assert.ok((await at(8, '', only(-4, 8)))[0], 'the night just read opens the new day');
  assert.ok(!(await at(8, '', only(-4, -2)))[0], 'before that it is still the day before');
  console.log('ok   a new day starts with its sleep, and the sample has a today at any hour');
  // Home follows the band's own state, and saved days show before anything is read again.
  p = await open('', (a) => { const stub = { range: (f, t) => new Promise((r) => setTimeout(() => { const c = (l) => l.filter((x) => x[0] >= f && x[0] < t); r({ hr: c(a.hr), rr: c(a.rr) }); }, window.slow || 0)), extent: async () => ({ from: a.hr[0][0], to: a.hr[a.hr.length - 1][0] }) }; Object.defineProperty(window, 'StrapData', { get: () => stub, set() {} }); if (localStorage.getItem('strap.days.v1')) window.slow = 1e6; }, M.day(S.addDays(S.dayKey(Date.now()), -1), { bed: -1.5, wake: 6.8, sleepHr: 54, rmssd: 58, resp: 14.6, workout: null }, 5));
  await p.waitForFunction(() => !document.body.classList.contains('loading'), null, { timeout: 30000 });
  for (const [st, card] of [['new', true], ['tap', true], ['finding', false], ['live', false]]) { await p.evaluate((x) => { document.body.dataset.band = x; dispatchEvent(new Event('strap:link')); }, st); assert.strictEqual(!!(await p.$('#goConnect')), card, st); }
  const cached = await p.evaluate(() => Object.keys(localStorage)); await p.reload(); await p.waitForTimeout(500);
  assert.ok(!(await p.evaluate(() => document.body.classList.contains('loading'))), 'saved days show at once ' + cached); console.log('ok   connect card follows the band, saved days show at once');
  // One night still reads as an analysis; more nights bring your own range.
  const ready = (q) => q.waitForFunction(() => /\d/.test(document.querySelector('.dial .n').textContent), null, { timeout: 30000 });
  p = await open('#first'); await ready(p);
  await go(p, 'profile'); await fits(p, 'profile, first night'); await go(p, 'review'); await fits(p, 'review, first night');
  await go(p, 'stress'); const xs = await p.textContent('#screen'); assert.match(xs, /Early reading/); assert.ok(await p.evaluate(() => [...document.querySelectorAll('.chart path')].some((q) => (q.getAttribute('d') || '').length > 500)), 'a first day has a real stress line'); assert.ok(!/vs\. typical/.test(xs), 'no typical day is made up');
  await go(p, 'sleepMore'); assert.match(await p.textContent('.nr'), /Helped|Room to improve|Held you back/); assert.match(await p.textContent('.nr'), /After 4 earlier nights/);
  await go(p, 'sleep'); let x1 = await p.textContent('#screen'); assert.match(x1, /Typical for adults/); assert.match(x1, /start with your second day/);
  await p.click('[data-stage="d"]'); assert.match(await p.textContent('[data-stage="d"]'), /Most adults get 15 to 25%/); assert.ok(await p.$('.chart[data-c] rect[fill-opacity=".3"]'), 'deep sleep is marked on the heart rate'); await fits(p, 'stage');
  await p.click('[data-stage="d"]'); assert.ok(!(await p.$('.sr.on')), 'a second tap closes it');
  p = await open('#sample'); await ready(p);
  await go(p, 'stress'); x1 = await p.textContent('#screen'); assert.match(x1, /Total day.*Non activity.*Sleep/s); assert.match(x1, /vs\. typical/); await p.click('[data-how]'); assert.ok(!(await p.$('.how')), 'How it works can be hidden'); await p.click('[aria-label="Stress settings"]'); await p.click('[data-sset="how"]'); await p.click('[data-sset="all1"]'); await fits(p, 'stress settings'); await p.click('[data-back]'); assert.ok(await p.$('.how'), 'and shown again'); assert.match(await p.textContent('#screen'), /vs\. your last \d+ days/);
  await go(p, 'profile'); x1 = await p.textContent('#screen'); assert.match(x1, /Highlights.*Streaks.*Notable stats.*Activity Summary/s); const t0 = await p.textContent('.pfT'); await p.click('[data-prof="act:1"]'); assert.ok(parseInt(await p.textContent('.pfT'), 10) < parseInt(t0, 10), 'a month has fewer activities'); await p.click('[data-prof="act:all"]'); await fits(p, 'profile');
  await go(p, 'review'); assert.strictEqual((await p.$$('.pfP')).length, 5); assert.match(await p.textContent('.pfV'), /Sleep\s*Highlights.*Recovery\s*Highlights.*Strain\s*Highlights.*Healthspan/s); await fits(p, 'year in review');
  await go(p, 'sleep'); x1 = await p.textContent('#screen'); assert.match(x1, /Typical range/); assert.strictEqual((await p.$$('.veil')).length, 2, 'bed and wake lines on the heart rate'); assert.match(x1, /High sleep stress/); assert.match(x1, /on average/); assert.ok((await p.$$('.wk')).length >= 4, 'weekly trends');
  // the trend view: another period, another metric, days by level
  await p.click('.wk[data-metric="sleepPct"]'); await p.click('[data-span="M"]'); const r0 = await p.textContent('.rg span'); await p.click('[data-shift="1"]'); assert.notStrictEqual(await p.textContent('.rg span'), r0);
  assert.strictEqual((await p.$$eval('.bl1 b', (a) => a.map((q) => parseInt(q.textContent, 10)))).reduce((a, b) => a + b, 0), 30, 'every day is in one level');
  await p.selectOption('#mPick', 'hrv'); assert.match(await p.textContent('.say'), /heart rate variability/); assert.strictEqual(await p.isDisabled('[data-shift="-1"]'), true);
  // small rings appear on Home once the big ones are out of sight; a day in the journal week opens that day
  await go(p, 'today'); await p.evaluate(() => scrollTo(0, 600)); await p.waitForFunction(() => document.querySelector('#mini').classList.contains('on')); await p.evaluate(() => scrollTo(0, 0)); await p.waitForFunction(() => !document.querySelector('#mini').classList.contains('on'));
  await p.click('.jw button'); assert.match(await p.textContent('#screen'), /What happened/); assert.strictEqual(await p.$$eval('.js [aria-current]', (a) => a.length), 1);
  console.log('ok   sleep analysis: one night, stage tap, own range later');
  }
  assert.deepStrictEqual(errors, []); await browser.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
