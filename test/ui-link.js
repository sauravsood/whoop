// Real page + fake Web Bluetooth: how the app copes with bands that refuse or drop.
// All cases run side by side, each in its own page.
const { chromium } = require('/opt/node-tools/node_modules/playwright');
const assert = require('assert');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  async function scene(name, simOpts, fn) {
    const ctx = await browser.newContext(); const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript((o) => { window.simOpts = o; }, simOpts);
    await page.addInitScript(require('./fake-bluetooth.js'));
    await page.goto('file://' + __dirname + '/../index.html');
    await page.click('#connect');
    const txt = (id) => page.textContent('#' + id);
    try { await fn(page, txt); assert.deepStrictEqual(errors, []); console.log('ok   ' + name); }
    catch (e) { process.exitCode = 1; console.log('FAIL ' + name + ': ' + e.message + '\n' + await txt('log')); }
    await ctx.close();
  }
  const live = async (txt) => { assert.strictEqual(await txt('status'), 'Live'); assert.match(await txt('hr'), /^\d+$/); };
  await Promise.all([
    scene('band that refuses pairing: heart rate stays up on one link', { bond: 'drop' }, async (page, txt) => {
      await page.waitForTimeout(8000); await live(txt);
      assert.strictEqual(await page.evaluate(() => window.simLinks), 1);
      assert.strictEqual(await page.evaluate(() => window.sim.commandsSeen.length), 0);
      assert.strictEqual(await txt('fw'), 'needs unlocking');
    }),
    scene('unlock tried, band drops: heart rate comes back by itself', { bond: 'drop', dropMs: 1500 }, async (page, txt) => {
      await page.waitForTimeout(3000); await page.click('#pair'); await page.click('#pair');
      await page.waitForTimeout(8000); await live(txt);
      assert.strictEqual(await page.evaluate(() => window.simLinks), 2);
      assert.match(await txt('msg'), /keeps working/);
    }),
    scene('unlock works after the iPhone prompt', { bond: 'prompt', bondAfterMs: 2000 }, async (page, txt) => {
      await page.waitForTimeout(3000); await page.click('#pair'); await page.click('#pair');
      await page.waitForTimeout(10000); await live(txt);
      assert.strictEqual(await txt('fw'), '50.43.2.0');
      const rate = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('strap.sessions.v1') || '[]')[0]; return s ? s.hr.length : 0; });
      assert.ok(rate <= 15, 'samples counted twice: ' + rate);
    }),
    scene('link drops at random: reconnects', [{ dropAfterMs: 3000 }, {}], async (page, txt) => {
      await page.waitForTimeout(9000); await live(txt);
      assert.strictEqual(await page.evaluate(() => window.simLinks), 2);
    }),
    scene('drops before any heart rate: retries', [{ dropAfterMs: 300 }, {}], async (page, txt) => {
      await page.waitForTimeout(7000); await live(txt);
    }),
    scene('no heart rate service: uses the private channel', { hrs: false }, async (page, txt) => {
      await page.waitForTimeout(6000); await live(txt); assert.strictEqual(await txt('fw'), '50.43.2.0');
    }),
    scene('nothing works: gives up and asks for the log', { hrs: false, bond: 'drop', dropMs: 300 }, async (page, txt) => {
      await page.waitForTimeout(14000);
      assert.strictEqual(await txt('status'), 'Not connected'); assert.match(await txt('msg'), /Share log/);
    }),
    scene('disconnect button stops it for good', {}, async (page, txt) => {
      await page.waitForTimeout(3000); await page.click('#disconnect'); await page.waitForTimeout(5000);
      assert.strictEqual(await txt('status'), 'Not connected');
      assert.strictEqual(await page.evaluate(() => window.simLinks), 1);
    }),
  ]);
  await browser.close();
})();
