// The Band page's setup card, the daily summaries sent to the cloud, the Home Screen copy
// and the widget script, in headless Chrome against a fake /api. No real data.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/opt/node-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), assert = require('assert'), root = path.join(__dirname, '..');
const O = require('../src/outside.js'), READ = 'r_' + 'ab'.repeat(24), WID = 'w_' + 'cd'.repeat(24), H = 3600000;
(async () => {
  // summary(): bedtime from the usual wake time, no sleep without a night
  const mk = (i, more) => Object.assign({ day: '2026-12-' + (20 + i), hrMin: 900, strain: 8.04, curve: [], sleep: { bed: 1, wake: new Date(2026, 11, 20 + i, 7).getTime(), asleep: 400.4 } }, more);
  const days = [0, 1, 2, 3].map((i) => mk(i)); days[3].tonight = { total: 480 };
  const s = O.summary(days[3], days, new Date(2026, 11, 23, 12).getTime(), { battery: 50, t: 1 });
  assert.strictEqual(s.bedtime, new Date(2026, 11, 23, 22, 45).getTime()); assert.strictEqual(s.over, false); assert.strictEqual(s.strain, 8); assert.strictEqual(s.sleep.asleep, 400);
  assert.strictEqual(O.summary(mk(0, { sleep: null }), days, Date.now()).sleep, undefined);
  assert.strictEqual(O.summary(days[0], days, days[0].sleep.wake + 40 * H).over, true);

  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }), errors = [], posts = [];
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://whoop.test' });
  const now = Date.now(), feed = [{ day: '2026-12-30', updated: now, strain: 7.3, steps: 4200, kcal: 1500, recovery: null, sleepPct: null }, { day: '2026-12-29', updated: now, strain: 11, recovery: 71, sleepPct: 88, hrv: 61.2, rhr: 51, resp: 15.1, sleep: { asleep: 431 } }];
  await ctx.route('https://whoop.test/**', async (route) => {
    const q = route.request(), u = new URL(q.url()), a = q.headers().authorization || '';
    const json = (o, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(o) });
    if (u.pathname === '/api/status') return json({ configured: true, authorized: true, bytes: 1 });
    if (u.pathname === '/api/readkey') return a === 'Bearer secret-key' ? json({ key: READ, widget: WID }) : json({}, 401);
    if (u.pathname === '/api/summary') { if (q.method() === 'POST') { posts.push(q.postDataJSON()); return json({ ok: true }); } return a === 'Bearer ' + READ ? json({ days: feed }) : json({}, 401); }
    if (u.pathname.startsWith('/api/')) return json({}, 404);
    const f = path.join(root, u.pathname.endsWith('/') ? u.pathname + 'index.html' : u.pathname);
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ contentType: { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json' }[path.extname(f)] || 'application/manifest+json', body: fs.readFileSync(f) });
  });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('https://whoop.test/#key=secret-key'); await page.waitForTimeout(800);
  await page.click('#status'); await page.click('#outside summary'); await page.waitForSelector('[data-copy=home]:enabled');
  const copy = async (k) => { await page.click('[data-copy=' + k + ']'); await page.waitForTimeout(150); return page.evaluate(() => navigator.clipboard.readText()); };
  const link = await copy('home'), script = await copy('widget');
  assert.strictEqual(link, 'https://whoop.test/home/#key=' + READ); assert.ok(script.includes(WID) && !script.includes(READ) && !script.includes('PASTE-KEY') && !script.includes('secret-key'));
  assert.strictEqual(await copy('header'), 'Bearer ' + READ); assert.strictEqual(await copy('url'), 'https://whoop.test/api/health');
  await page.locator('#outside').screenshot({ path: '/tmp/outside.png' });
  const fire = (strain) => page.evaluate((st) => window.dispatchEvent(new CustomEvent('strap:days', { detail: [{ day: '2026-12-28', hrMin: 5, strain: 3, curve: [] }, { day: '2026-12-29', hrMin: 5, strain: st, curve: [] }, { day: '2026-12-27', hrMin: 0 }] })), strain);
  posts.length = 0; await fire(5); await page.waitForTimeout(5600); await fire(6); await page.waitForTimeout(5600); await fire(6); await page.waitForTimeout(5600);
  await fire(7); await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }); await page.waitForTimeout(500);
  assert.strictEqual(posts.pop().days[0].data.strain, 7); // leaving the app doesn't lose it
  assert.deepStrictEqual(posts.map((p) => p.days.map((d) => d.day)), [['2026-12-28', '2026-12-29'], ['2026-12-29']]); // only what changed

  const home = await ctx.newPage(); home.on('pageerror', (e) => errors.push(e.message));
  await home.goto(link); await home.waitForTimeout(1500);
  const text = await home.innerText('body'); for (const x of ['88%', '71%', '7.3', '7 h 11 min', '61 ms']) assert.ok(text.includes(x), x);
  await home.screenshot({ path: '/tmp/home.png' });
  const lost = await ctx.newPage(); await lost.goto('https://whoop.test/home/#key=r_' + '0'.repeat(48)); await lost.waitForTimeout(800);
  assert.ok(await lost.isVisible('#ask')); // a refused key asks for the link again

  // The widget script with stand-ins for Scriptable's own objects.
  const shown = []; let sent = null; const stack = () => ({ addText: (t) => { shown.push(t); return {}; }, addSpacer() {}, centerAlignContent() {}, addStack: stack, setPadding() {}, presentSmall: async () => {} });
  const g = { FileManager: { local: () => ({ joinPath: (a, b) => a + b, documentsDirectory: () => '', writeString() {}, fileExists: () => false }) }, Request: class { constructor(u) { this.url = u; } async loadJSON() { sent = this; return { days: feed }; } }, ListWidget: function () { return stack(); }, Color: class {}, Font: { boldSystemFont() {}, mediumSystemFont() {} }, config: {}, Script: { setWidget() {}, complete() {} } };
  await new (Object.getPrototypeOf(async () => {}).constructor)(...Object.keys(g), script)(...Object.values(g));
  assert.ok(shown.includes('71%') && shown.includes('88%') && shown.includes('7.3')); assert.strictEqual(sent.headers.Authorization, 'Bearer ' + WID); assert.strictEqual(sent.url, 'https://whoop.sauravsood.com/api/widget');
  assert.deepStrictEqual(errors, []); await browser.close(); console.log('outside: all ok');
})().catch((e) => { console.error(e); process.exit(1); });
