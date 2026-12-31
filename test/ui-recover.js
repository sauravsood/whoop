// The network dies in the middle of a sync, as it does when an iPhone app comes back
// from the background. Nothing may be released by the band, and it recovers by itself.
const assert = require('assert'), fs = require('fs'), crypto = require('crypto');
let pw; try { pw = require('playwright'); } catch (e) { pw = require(process.env.PLAYWRIGHT_PATH || '/opt/node-tools/node_modules/playwright'); }
const RECORDS = 1500;
async function scene(browser, name, outage, check, hang, extra) {
  const page = await (await browser.newContext()).newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(require('./fake-bluetooth.js'));
  await page.addInitScript((n) => { window.strapHistoryMode = 'sync'; window.simOpts = { historyLocked: false, historyRecords: n, mtu: 512 }; }, RECORDS);
  if (extra) await page.addInitScript(extra);
  let offline = false; const saved = new Map(), trims = []; let tries = 0, down = 0;
  await page.route('https://whoop.test/**', async (route) => {
    const req = route.request(), path = new URL(req.url()).pathname, json = (x) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(x) });
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: fs.readFileSync(__dirname + '/../index.html') });
    if (offline && path !== '/api/sync') return route.abort('internetdisconnected');
    if (path === '/version.json') return route.fulfill({ contentType: 'application/json', body: fs.readFileSync(__dirname + '/../version.json') });
    if (path === '/api/status') return json({ configured: true, authorized: true });
    if (path === '/api/records') return json({ records: [] });
    if (path !== '/api/sync') return json({});
    const body = JSON.parse(req.postData()), r = body.records;
    if (!r) return json({ ok: true, stored: body.session ? { hr: body.hr.length, rr: body.rr.length } : undefined });
    if (++tries > 5 && tries <= 5 + outage) { down++; trims.push(await page.evaluate(() => window.simFlash.trim)); return hang ? undefined : route.abort('connectionfailed'); }
    saved.set(r.id, r.n);
    json({ ok: true, stored: { n: r.n, sha256: crypto.createHash('sha256').update(Buffer.from(r.data, 'base64')).digest('hex') } });
  });
  await page.goto('https://whoop.test/#key=k'); await page.click('#status'); await page.click('#connect'); await page.waitForTimeout(1500);
  await page.evaluate(() => { window.warned = []; new MutationObserver(() => window.warned.push(document.getElementById('msg').textContent)).observe(document.getElementById('msg'), { childList: true }); });
  await page.click('#pair'); await page.click('#pair');
  await check(page, { offline: (v) => (offline = v), trims, sum: () => [...saved.values()].reduce((a, b) => a + b, 0), down: () => down });
  // While the database is gone, the screens' own reads fail too: expected, the page is about to be loaded again.
  assert.deepStrictEqual(errors.filter((e) => !(extra && /Database server lost/.test(e))), []); console.log('ok  ' + name); await page.context().close();
}
(async () => {
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const done = (page) => page.waitForFunction(() => document.getElementById('status').textContent === 'Live, caught up', null, { timeout: 40000 });
  const warned = (page) => page.evaluate(() => window.warned.filter((x) => /could not be stored/.test(x)).length);
  const logged = (page, re) => page.evaluate((s) => (localStorage.getItem('strap.log.v1').match(new RegExp(s, 'g')) || []).length, re);
  try {
    await Promise.all([
      scene(browser, 'two failed uploads: the same sync goes on', 2, async (page, x) => {
        await done(page);
        assert.strictEqual(x.down(), 2); assert.strictEqual(new Set(x.trims).size, 1); // nothing released meanwhile
        assert.strictEqual(await logged(page, 'Upload failed'), 2); assert.strictEqual(await logged(page, '\\"result\\W+storage'), 0);
        assert.ok(x.sum() >= RECORDS, String(x.sum())); assert.strictEqual(await warned(page), 0);
      }),
      scene(browser, 'a longer outage: the sync stops, nothing is released, and it starts again by itself', 4, async (page, x) => {
        await done(page);
        assert.strictEqual(new Set(x.trims).size, 1);
        assert.strictEqual(await logged(page, '\\"result\\W+storage'), 1);
        assert.ok(x.sum() >= RECORDS, String(x.sum())); assert.strictEqual(await warned(page), 0);
      }),
      scene(browser, 'an outage that lasts: it says so, and the band keeps everything', 1e6, async (page, x) => {
        await page.waitForFunction(() => window.warned.some((t) => /could not be stored/.test(t)), null, { timeout: 60000 });
        assert.strictEqual(new Set(x.trims).size, 1); assert.ok(await logged(page, '\\"result\\W+storage') === 4);
      }),
      // The upload never answers, as after a freeze: coming back on screen cuts it off and sends it again.
      scene(browser, 'an upload frozen with the page is sent again on the way back', 1, async (page, x) => {
        while (!x.down()) await page.waitForTimeout(100);
        await page.waitForTimeout(8500); const t0 = Date.now();
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await page.waitForFunction(() => /Upload failed/.test(localStorage.getItem('strap.log.v1')), null, { timeout: 3000 });
        await done(page); assert.ok(Date.now() - t0 < 25000); assert.ok(x.sum() >= RECORDS); assert.strictEqual(await warned(page), 0);
      }, true),
    ]);
    // iOS cuts the page off from its database: every use and every reopening fails until the page is loaded again.
    const cut = () => { window.dead = false;
      const err = () => new DOMException('Connection to Indexed Database server lost. Refresh the page to try again', 'UnknownError'), open = IDBFactory.prototype.open, tx = IDBDatabase.prototype.transaction;
      IDBFactory.prototype.open = function (...a) { if (!window.dead) return open.apply(this, a); const q = { error: err() }; setTimeout(() => q.onerror && q.onerror({ target: q })); return q; };
      IDBDatabase.prototype.transaction = function (...a) { if (window.dead) throw err(); return tx.apply(this, a); };
      window.addEventListener('pagehide', () => { const l = JSON.parse(sessionStorage.getItem('ends') || '[]'); l.push({ dead: window.dead, atCut: window.trimAtCut, trim: window.simFlash.trim }); sessionStorage.setItem('ends', JSON.stringify(l)); });
    };
    await scene(browser, 'the database is lost in the middle of a sync: nothing released, page loaded again, all there', 0, async (page, x) => {
      while (x.sum() < 300) await page.waitForTimeout(20);
      const before = await page.evaluate(async () => { window.dead = true; await new Promise((r) => setTimeout(r, 60)); window.trimAtCut = window.simFlash.trim; const i = document.createElement('input'); i.id = 'typing'; document.body.appendChild(i); i.focus(); return document.getElementById('hr').textContent; });
      const reached = x.sum();
      await page.waitForTimeout(9000);
      assert.ok(await page.isVisible('#typing'), 'must not leave while someone types');
      const mid = await page.evaluate(() => [window.simFlash.trim, window.trimAtCut]); assert.strictEqual(mid[0], mid[1]); assert.ok(mid[0] <= reached);
      assert.match(await page.textContent('#msg'), /when you are done here/);
      x.offline(true); await page.evaluate(() => document.activeElement.blur()); await page.waitForTimeout(5000);
      assert.strictEqual(await page.evaluate(() => sessionStorage.getItem('ends')), null); // no internet: stays
      x.offline(false); await page.waitForNavigation({ timeout: 10000 });
      const [end] = await page.evaluate(() => JSON.parse(sessionStorage.getItem('ends'))); assert.ok(end.dead && end.trim === end.atCut, JSON.stringify(end));
      await page.waitForTimeout(1200);
      const kept = await page.evaluate(async () => [(await StrapStore.sessions()).map((s) => s.hr.length), localStorage.getItem('strap.sessions.v1')]);
      assert.ok(kept[0][0] >= 8, JSON.stringify(kept[0])); assert.strictEqual(kept[1], null); // the live heart rate from before
      // It can't loop: two loads in ten minutes, then a message.
      await page.evaluate(() => { localStorage.setItem('strap.storage.reloads', JSON.stringify([Date.now(), Date.now()])); window.dead = true; StrapStore.count().catch(() => {}); });
      await page.waitForFunction(() => /Close Bluefy completely/.test(document.getElementById('msg').textContent), null, { timeout: 8000 });
      await page.evaluate(async () => { window.dead = false; document.dispatchEvent(new Event('visibilitychange')); }); await page.waitForTimeout(800);
      assert.ok(!/Close Bluefy/.test(await page.textContent('#msg'))); // gone once it answers
    }, false, cut);
    const page = await browser.newPage();
    await page.addInitScript(require('./fake-bluetooth.js'));
    await page.addInitScript(() => { window.simOpts = { hrs: true }; });
    await page.goto('file://' + require('path').join(__dirname, '../index.html') + '#band'); await page.click('#connect'); await page.waitForTimeout(4000);
    const hide = (h) => page.evaluate((v) => { Object.defineProperty(document, 'hidden', { get: () => v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, h);
    await page.evaluate(() => { window.real = StrapStore.saveSession; StrapStore.saveSession = async () => { throw new Error('storage failed'); }; });
    await hide(true); await page.waitForTimeout(300); assert.strictEqual(await page.textContent('#msg'), '');
    await page.evaluate(() => { StrapStore.saveSession = window.real; });
    await hide(false); await page.waitForTimeout(500);
    const kept = await page.evaluate(async () => (await StrapStore.sessions())[0].hr.length); assert.ok(kept >= 2, String(kept));
    console.log('ok  storage closed in the background: no alarm, and saved on the way back');
  } catch (e) { console.log('FAIL', e.message.slice(0, 600)); process.exitCode = 1; }
  await browser.close();
})();
