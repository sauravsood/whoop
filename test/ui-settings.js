// Your details and choices on a fake https origin: they are copied to the cloud,
// a cleared phone gets them back, and a half-filled one can't blank the copy.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/opt/node-tools/node_modules/playwright');
const fs = require('fs'), assert = require('assert');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const cloud = {}, errors = []; let down = false;
  const phone = async (seed) => {
    const ctx = await browser.newContext(), page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
    await page.route('https://whoop.test/**', async (route) => {
      const req = route.request(), url = new URL(req.url()), ok = (o) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(o) });
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: fs.readFileSync(__dirname + '/../index.html') });
      if (url.pathname === '/seed') return route.fulfill({ contentType: 'text/html', body: '' });
      if (url.pathname === '/api/settings') {
        if (down || req.headers().authorization !== 'Bearer secret-key') return route.fulfill({ status: 500, body: '{}' });
        if (req.method() === 'GET') return ok({ settings: cloud });
        const s = JSON.parse(req.postData()).settings; Object.keys(s).forEach((k) => { if (!cloud[k] || s[k].at >= cloud[k].at) cloud[k] = s[k]; }); return ok({ ok: true });
      }
      route.fulfill({ status: 404, body: '' });
    });
    await page.goto('https://whoop.test/seed');
    await page.evaluate((s) => Object.keys(s).forEach((k) => localStorage.setItem(k, k === 'strap.cloud.key' ? s[k] : JSON.stringify(s[k]))), Object.assign({ 'strap.cloud.key': 'secret-key' }, seed));
    await page.goto('https://whoop.test/'); await page.waitForTimeout(1500);
    page.has = (k) => page.evaluate((x) => JSON.parse(localStorage.getItem(x)), k); return page;
  };
  const P = 'strap.profile.v1', PLAN = 'strap.plan.v1', ITEMS = 'strap.journal.items.v1';
  // 1. A phone that already had details, from before there was a copy, sends them.
  const a = await phone({ [P]: { name: 'Test', age: 40, weight: 80 }, [PLAN]: ['x'], [ITEMS]: [['own1', 'Tea']] });
  assert.deepStrictEqual(cloud[P].v, { name: 'Test', age: 40, weight: 80 }); assert.deepStrictEqual(cloud[PLAN].v, ['x']);
  // 2. A cleared phone gets everything back, and sends nothing that wasn't there.
  const before = JSON.stringify(cloud), b = await phone({});
  assert.deepStrictEqual(await b.has(P), { name: 'Test', age: 40, weight: 80 }); assert.deepStrictEqual(await b.has(PLAN), ['x']); assert.strictEqual(JSON.stringify(cloud), before);
  // 3. A cleared phone where one detail was entered first keeps that and fills in the rest.
  const c = await phone({ [P]: { age: 41, weight: null }, [ITEMS]: [['own2', 'Milk']] });
  assert.deepStrictEqual(cloud[P].v, { name: 'Test', age: 41, weight: 80 }); assert.deepStrictEqual((await c.has(ITEMS)).map((x) => x[1]), ['Tea', 'Milk']);
  // 4. A change made while the cloud is away stays on the phone and goes up later; the other phone then follows.
  down = true; await a.evaluate(() => document.querySelector('[data-tab="more"]').click());
  await a.evaluate(() => { const b = document.createElement('button'); b.dataset.set = 'units:us'; document.getElementById('screen').append(b); b.click(); });
  await a.waitForTimeout(3500); assert.strictEqual((await a.has(P)).units, 'us'); assert.strictEqual(cloud[P].v.units, undefined);
  down = false; await a.reload(); await a.waitForTimeout(1500); assert.strictEqual(cloud[P].v.units, 'us');
  await b.reload(); await b.waitForTimeout(1500); assert.strictEqual((await b.has(P)).units, 'us');
  // 5. The sync key itself is never part of the copy.
  assert.ok(!JSON.stringify(cloud).includes('secret-key')); assert.deepStrictEqual(errors, []);
  console.log('settings copy ok'); await browser.close();
})().catch((e) => { console.error('Error', e); process.exit(1); });
