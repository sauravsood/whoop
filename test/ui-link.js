// Real page + fake Web Bluetooth: how the app copes with bands that refuse or drop.
// All cases run side by side, each in its own page.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/opt/node-tools/node_modules/playwright');
const assert = require('assert');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  async function scene(name, simOpts, fn) {
    const ctx = await browser.newContext(); const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(([o, mode]) => { window.simOpts = o; window.strapHistoryMode = mode; }, [simOpts, /read-only/.test(name) ? 'probe' : undefined]);
    await page.addInitScript(require('./fake-bluetooth.js'));
    await page.goto('file://' + __dirname + '/../index.html#band');
    await page.click('#connect');
    const txt = (id) => page.textContent('#' + id);
    try { await fn(page, txt); assert.deepStrictEqual(errors, []); console.log('ok   ' + name); }
    catch (e) { process.exitCode = 1; console.log('FAIL ' + name + ': ' + e.message + '\n' + await txt('log')); }
    await ctx.close();
  }
  const live = async (txt) => { assert.match(await txt('status'), /^(Live|Sync)/); assert.match(await txt('hr'), /^\d+$/); };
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
      const rate = await page.evaluate(async () => { const s = (await StrapStore.sessions())[0]; return s ? s.hr.length : 0; });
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
    scene('history syncs after unlocking, survives a drop, nothing lost', { historyLocked: false, historyRecords: 700, mtu: 185 }, async (page, txt) => {
      await page.waitForTimeout(2000);
      // Drop the link in the middle of the sync, right after a batch was saved.
      await page.evaluate(() => { const f = StrapStore.saveRecords; let n = 0; StrapStore.saveRecords = async (r, u) => { const b = await f(r, u); if (++n === 4) window.sim.drop(); return b; }; });
      await page.click('#pair'); await page.click('#pair');
      await page.waitForTimeout(12000); await live(txt);
      const got = await page.evaluate(async () => {
        const f = window.simFlash, d = await StrapData.range(f.start * 1000, (f.start + 700) * 1000);
        return { links: window.simLinks, trim: f.trim, bad: f.badAcks, secs: new Set(d.temp.map((x) => x[0])).size, rows: d.temp.length };
      });
      assert.deepStrictEqual(got, { links: 2, trim: 700, bad: 0, secs: 700, rows: 700 });
      assert.match(await txt('hist'), /synced to/);
    }),
    scene('band withholds history: says so, heart rate goes on', {}, async (page, txt) => {
      await page.waitForTimeout(2000); await page.click('#pair'); await page.click('#pair');
      await page.waitForTimeout(24000); await live(txt);
      assert.match(await txt('msg'), /none of its stored history/); assert.strictEqual(await txt('hist'), 'held back by the band');
      assert.strictEqual(await page.evaluate(() => window.sim.commandsSeen.includes(0x17)), false);
    }),
    scene('reopening the page reconnects and catches up without a tap', { historyLocked: false, historyRecords: 100, mtu: 185 }, async (page, txt) => {
      await page.waitForTimeout(1500); await page.click('#pair'); await page.click('#pair'); await page.waitForTimeout(3000);
      await page.addInitScript(() => { window.known = true; });
      await page.reload(); await page.waitForFunction(() => window.simFlash.trim === 100, null, { timeout: 30000 }); await live(txt);
    }),
    scene('opening the page while Bluetooth refuses at first: keeps trying, then syncs, no tap', { historyLocked: false, historyRecords: 100, mtu: 185 }, async (page, txt) => {
      await page.waitForTimeout(1500); await page.click('#pair'); await page.click('#pair'); await page.waitForTimeout(3000);
      await page.addInitScript(() => { window.known = true; window.refuse = 4; });
      await page.reload(); await page.waitForFunction(() => window.simFlash.trim === 100, null, { timeout: 30000 }); await live(txt);
      assert.strictEqual(await page.evaluate(() => window.refused), 4);
    }),
    scene('Bluefy refuses a remembered band until it hears it: connects without a tap', { historyLocked: false, historyRecords: 100, mtu: 185 }, async (page, txt) => {
      await page.waitForTimeout(1500); await page.click('#pair'); await page.click('#pair'); await page.waitForTimeout(3000);
      await page.addInitScript(() => { window.known = true; window.late = 2; window.bluefy = 'hears'; window.hearAfter = 9000; });
      await page.reload(); assert.strictEqual(await page.evaluate(() => document.body.dataset.band), 'finding');
      await page.waitForTimeout(3000); assert.strictEqual(await txt('connect'), 'Finding your band…'); assert.ok(await page.isDisabled('#connect')); assert.ok(await page.isEnabled('#other'));
      await page.waitForFunction(() => document.body.dataset.band === 'live', null, { timeout: 25000 }); await page.waitForTimeout(1000); await live(txt);
      assert.deepStrictEqual(await page.evaluate(() => [window.picks || 0, window.refused || 0]), [0, 0]);
    }),
    scene('Bluefy refuses a remembered band whatever we do: asks for a tap, and the tap works', { historyLocked: false, historyRecords: 100, mtu: 185 }, async (page, txt) => {
      await page.waitForTimeout(1500); await page.click('#pair'); await page.click('#pair'); await page.waitForTimeout(3000);
      await page.addInitScript(() => { window.known = true; window.bluefy = 'never'; });
      await page.reload(); await page.waitForFunction(() => document.body.dataset.band === 'tap', null, { timeout: 20000 });
      assert.strictEqual(await txt('msg'), ''); // no alarm
      await page.waitForFunction(() => localStorage.getItem('strap.auto') === 'no', null, { timeout: 10000 });
      await page.reload(); assert.strictEqual(await page.evaluate(() => document.body.dataset.band), 'tap'); // known from last time
      await page.waitForTimeout(1500); await page.click('#connect'); // while it is still trying
      await page.waitForFunction(() => document.body.dataset.band === 'live', null, { timeout: 15000 }); await page.waitForTimeout(1000); await live(txt);
      assert.strictEqual(await page.evaluate(() => window.picks), 1);
      await page.evaluate(() => window.sim.drop()); await page.waitForTimeout(6000); await live(txt); // from here on no picker
      assert.strictEqual(await page.evaluate(() => window.picks), 1);
    }),
    scene('a remembered band that is out of range: not refused, only offered, then found later', { historyLocked: false, historyRecords: 100, mtu: 185 }, async (page, txt) => {
      await page.waitForTimeout(1500); await page.click('#pair'); await page.click('#pair'); await page.waitForTimeout(3000);
      await page.addInitScript(() => { window.known = true; window.bluefy = 'hears'; window.hearAfter = 14500; });
      await page.reload(); await page.waitForTimeout(2000); assert.ok(await page.isDisabled('#connect'));
      await page.waitForFunction(() => document.body.dataset.band === 'tap', null, { timeout: 15000 }); assert.ok(await page.isEnabled('#connect'));
      await page.waitForFunction(() => document.body.dataset.band === 'live', null, { timeout: 30000 }); await page.waitForTimeout(1000); await live(txt);
      assert.deepStrictEqual(await page.evaluate(() => [window.picks || 0, window.refused || 0]), [0, 0]);
    }),
    scene('the top button shows the sync: running, then caught up', { historyLocked: false, historyRecords: 1500, mtu: 185 }, async (page, txt) => {
      await page.evaluate(() => { window.seen = []; new MutationObserver(() => window.seen.push(document.getElementById('status').textContent)).observe(document.getElementById('status'), { childList: true, characterData: true, subtree: true }); });
      await page.waitForTimeout(1500); await page.click('#pair'); await page.click('#pair');
      await page.waitForFunction(() => document.getElementById('status').textContent === 'Live, caught up', null, { timeout: 60000 });
      const seen = await page.evaluate(() => window.seen);
      // A drop right after catching up reconnects, but does not start another round.
      const asks = () => page.evaluate(() => window.sim.commandsSeen.filter((x) => x === 0x16).length);
      await page.waitForTimeout(3000); // the check for leftovers
      await page.evaluate(() => window.sim.drop()); await page.waitForTimeout(500);
      await page.waitForFunction(() => document.getElementById('status').textContent === 'Live, caught up', null, { timeout: 30000 });
      assert.strictEqual(await asks(), 0); await page.click('#history'); await page.waitForTimeout(1500); assert.strictEqual(await asks(), 1);
      assert.ok(seen.some((x) => /^Syncing \d+%$/.test(x)), seen.join('|'));
    }),
    scene('a changed band software is shown until it is closed', { historyLocked: false, historyRecords: 40, mtu: 185, firmware: [50, 42, 1, 0] }, async (page, txt) => {
      await page.waitForTimeout(1500); await page.click('#pair'); await page.click('#pair');
      await page.waitForFunction(() => /50\.42\.1\.0/.test(localStorage.getItem('strap.firmware')), null, { timeout: 15000 });
      await page.waitForTimeout(1500); assert.doesNotMatch(await txt('msg'), /software/);
      await page.addInitScript(() => { window.known = true; window.simOpts.firmware = [50, 43, 2, 0]; });
      for (let k = 0; k < 2; k++) { // again at the next opening
        await page.reload(); await page.waitForFunction(() => /from 50\.42\.1\.0 to 50\.43\.2\.0.*stop handing over/.test(document.getElementById('msg').textContent), null, { timeout: 30000 });
      }
      await page.click('#msg .x'); await page.reload(); await page.waitForTimeout(6000); assert.doesNotMatch(await txt('msg'), /software/);
    }),
    scene('banner: none for a short catch-up', { historyLocked: false, historyRecords: 40, mtu: 185 }, async (page, txt) => {
      await page.waitForTimeout(1500); await page.click('#pair'); await page.click('#pair');
      await page.waitForFunction(() => /^Unlocked/.test(document.getElementById('msg').textContent), null, { timeout: 15000 });
      await page.evaluate(() => { window.said = []; new MutationObserver(() => window.said.push(document.getElementById('msg').textContent)).observe(document.getElementById('msg'), { childList: true }); });
      await page.waitForFunction(() => document.getElementById('status').textContent === 'Live, caught up', null, { timeout: 30000 });
      await page.waitForTimeout(8000); // the good news fades by itself
      assert.strictEqual(await txt('msg'), ''); assert.ok(!await page.isVisible('#msg'));
      await page.click('#history'); await page.waitForTimeout(4000);
      assert.deepStrictEqual((await page.evaluate(() => window.said)).filter(Boolean), []);
    }),
    scene('banner: a covered warning comes back, and good news does not cover it', {}, async (page, txt) => {
      const src = require('fs').readFileSync(require('path').join(__dirname, '../src/index.html'), 'utf8');
      const code = src.slice(src.indexOf("  let shownTag = ''"), src.indexOf("  $('msg').addEventListener"));
      assert.ok(code.length > 500);
      const seen = await page.evaluate((code) => {
        document.getElementById('msg').id = 'old'; const d = document.createElement('div'); d.id = 'msg'; document.body.appendChild(d);
        const { msg, unmsg, closedTags, hideMsg } = new Function('$', code + '; return { msg, unmsg, closedTags, hideMsg };')((id) => document.getElementById(id));
        const out = [], now = () => out.push(d.textContent);
        msg('warn', 'storage', 'save'); msg('warn', 'clock', 'clock'); now();
        msg('good', 'done'); now();
        unmsg('clock'); now();
        closedTags.add('save'); hideMsg(); now();
        msg('warn', 'storage', 'save'); now();
        unmsg('save'); msg('warn', 'storage', 'save'); now();
        return out;
      }, code);
      assert.deepStrictEqual(seen, ['clock', 'clock', 'storage', '', '', 'storage']);
    }),
    scene('banner: a long sync shows one with the time left, it can be closed, and it ends with the sync', { historyLocked: false, historyRecords: 9000, mtu: 512 }, async (page, txt) => {
      await page.evaluate(() => {
        const save = StrapStore.saveRecords; window.slow = 1000;
        StrapStore.saveRecords = async (...a) => { await new Promise((k) => setTimeout(k, window.slow)); return save.apply(StrapStore, a); };
        window.both = 0; setInterval(() => { if (/Catching up/.test(document.getElementById('msg').textContent) && /caught up/.test(document.getElementById('status').textContent)) window.both++; }, 5);
      });
      await page.waitForTimeout(1500); await page.click('#pair'); await page.click('#pair');
      await page.waitForFunction(() => /about \d+ minutes left/.test(document.getElementById('msg').textContent), null, { timeout: 25000 });
      await page.click('#msg .x'); await page.waitForTimeout(2500); assert.strictEqual(await txt('msg'), ''); // closed stays closed
      await page.evaluate(() => { window.slow = 0; });
      await page.waitForFunction(() => /^All caught up: 9,000 records/.test(document.getElementById('msg').textContent), null, { timeout: 40000 });
      await page.waitForFunction(() => document.getElementById('msg').textContent === '', null, { timeout: 9000 });
      assert.strictEqual(await page.evaluate(() => window.both), 0);
    }),
    scene('read-only mode: the band gives nothing up', { historyLocked: false, historyRecords: 200, mtu: 185 }, async (page, txt) => {
      await page.waitForTimeout(1500); await page.click('#pair'); await page.click('#pair'); await page.waitForTimeout(4000); await live(txt);
      assert.deepStrictEqual(await page.evaluate(() => [window.simFlash.trim, window.sim.commandsSeen.includes(0x17)]), [0, false]);
      assert.match(await txt('hist'), /nothing erased/);
      assert.strictEqual(await page.evaluate(() => StrapStore.count()), 1);
    }),
    scene('a band that only kept logs: they are saved, and the page says so', { historyLocked: false, historyRecords: 300, mtu: 185 }, async (page, txt) => {
      await page.evaluate(() => { window.simOpts.kind = (i) => (i % 3 ? 0x32 : 0x30); });
      await page.waitForTimeout(1500); await page.click('#disconnect'); await page.waitForTimeout(300); await page.click('#connect'); await page.waitForTimeout(1500);
      await page.click('#pair'); await page.click('#pair'); await page.waitForTimeout(5000); await live(txt);
      assert.match(await txt('hist'), /no health records yet/); assert.match(await txt('msg'), /300 log entries/);
      assert.strictEqual(await page.evaluate(async () => (await StrapStore.unsent(999)).reduce((a, b) => a + b.n, 0)), 300);
    }),
    scene('storage fails: sync stops, the band keeps its records', { historyLocked: false, historyRecords: 200, mtu: 185 }, async (page, txt) => {
      await page.waitForTimeout(1500);
      await page.evaluate(() => { StrapStore.saveRecords = async () => { throw new Error('full'); }; });
      await page.click('#pair'); await page.click('#pair'); await page.waitForTimeout(3000); await live(txt);
      assert.strictEqual(await page.evaluate(() => window.simFlash.trim), 0);
      assert.match(await txt('msg'), /not told to erase/);
      await page.waitForTimeout(7000); assert.match(await txt('msg'), /not told to erase/); // a warning does not fade
      await page.click('#msg'); assert.strictEqual(await txt('msg'), '');
      await page.click('#history'); await page.waitForTimeout(3000); assert.strictEqual(await txt('msg'), ''); // same trouble, already closed
    }),
    scene('old sessions move to the new storage', { hrs: true }, async (page) => {
      // Put there as the page starts: written just before a reload, Chrome may not show it to the new page.
      await page.addInitScript(() => localStorage.setItem('strap.sessions.v1', JSON.stringify([{ id: 5, start: 5, end: 65005, source: 'band', hr: [[5, 60], [1005, 61]], rr: [] }])));
      await page.reload(); await page.waitForFunction(() => localStorage.getItem('strap.sessions.v1') === null);
      const r = await page.evaluate(async () => [(await StrapStore.sessions()).some((s) => s.id === 5 && s.hr.length === 2), localStorage.getItem('strap.sessions.v1')]);
      assert.deepStrictEqual(r, [true, null]);
    }),
    scene('background: packets that arrive are counted, and a report is logged', {}, async (page, txt) => {
      await page.waitForTimeout(2500);
      const hide = (h) => page.evaluate((v) => { Object.defineProperty(document, 'hidden', { configurable: true, value: v }); document.dispatchEvent(new Event('visibilitychange')); }, h);
      await hide(true); await page.waitForTimeout(3000); await hide(false); await page.waitForTimeout(300);
      const m = /background for (\d+) s: (\d+) heart rate packets/.exec(await txt('log'));
      assert.ok(m && +m[1] === 3 && +m[2] >= 2, String(m)); await live(txt);
    }),
    scene('a clock that will not take the time: the page warns', { clockStuck: true }, async (page, txt) => {
      await page.waitForTimeout(2000); await page.click('#pair'); await page.click('#pair'); await page.waitForFunction(() => /clock is wrong/.test(document.getElementById('msg').textContent), null, { timeout: 25000 }); await live(txt);
    }),
    scene('disconnect button stops it for good', {}, async (page, txt) => {
      await page.waitForTimeout(3000); await page.click('#disconnect'); await page.waitForTimeout(5000);
      assert.strictEqual(await txt('status'), 'Not connected');
      assert.strictEqual(await page.evaluate(() => window.simLinks), 1);
    }),
  ]);
  await browser.close();
})();
