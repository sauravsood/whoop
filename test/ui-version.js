// An old copy of the page must move to the new version before it can connect.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/opt/node-tools/node_modules/playwright');
const fs = require('fs'), assert = require('assert');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const html = fs.readFileSync(__dirname + '/../index.html', 'utf8'), cur = JSON.parse(fs.readFileSync(__dirname + '/../version.json')).version;
  let mode = 'old';
  await page.addInitScript(require('./fake-bluetooth.js'));
  await page.route('https://whoop.test/**', (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === '/version.json') return mode === 'down' ? route.fulfill({ status: 503, body: '' }) : route.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: cur }) });
    if (u.pathname === '/') return route.fulfill({ contentType: 'text/html', body: mode === 'old' && !u.search ? html.replace("VERSION = '" + cur + "'", "VERSION = '0'") : html });
    if (u.pathname === '/api/status') return route.fulfill({ contentType: 'application/json', body: '{"configured":true,"authorized":true}' });
    route.fulfill({ contentType: 'application/json', body: '{"ok":true,"records":[]}' });
  });
  await page.goto('https://whoop.test/#band'); await page.waitForTimeout(1200);
  assert.strictEqual(await page.textContent('#version'), 'Version ' + cur); console.log('ok  old copy moved to version ' + cur);
  mode = 'down'; await page.goto('https://whoop.test/?x#band'); await page.waitForTimeout(800);
  await page.click('#connect'); await page.waitForTimeout(1500); await page.click('#pair'); await page.click('#pair'); await page.waitForTimeout(3000);
  assert.match(await page.textContent('#hist'), /version check/);
  assert.strictEqual(await page.evaluate(() => window.sim.commandsSeen.includes(0x16)), false); console.log('ok  version unknown: live heart rate only, history untouched');
  mode = 'new'; await page.waitForFunction(() => window.sim.commandsSeen.includes(0x16), null, { timeout: 15000 }); console.log('ok  the network comes back: history starts by itself');
  // The browser keeps showing an old copy even after the reload: no history, no hang, and it asks again.
  const page2 = await browser.newPage(); let asks = 0, fresh = false;
  await page2.addInitScript(require('./fake-bluetooth.js'));
  await page2.route('https://whoop.test/**', (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === '/version.json') { asks++; return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: fresh ? '0' : cur }) }); }
    if (u.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html.replace("VERSION = '" + cur + "'", "VERSION = '0'") });
    if (u.pathname === '/api/status') return route.fulfill({ contentType: 'application/json', body: '{"configured":true,"authorized":true}' });
    route.fulfill({ contentType: 'application/json', body: '{"ok":true,"records":[]}' });
  });
  await page2.goto('https://whoop.test/#band'); await page2.waitForTimeout(1500);
  await page2.click('#connect'); await page2.waitForTimeout(1500); await page2.click('#pair'); await page2.click('#pair'); await page2.waitForTimeout(9000);
  assert.strictEqual(await page2.evaluate(() => window.sim.commandsSeen.includes(0x16)), false);
  assert.ok(asks <= 4, 'asked ' + asks + ' times'); fresh = true;
  await page2.waitForFunction(() => window.sim.commandsSeen.includes(0x16), null, { timeout: 45000 }); console.log('ok  an old copy that will not go away: no hang, few questions, then it syncs');
  // A new version comes out while the band is in use: the link is kept, unless this copy is too old.
  const page3 = await browser.newPage(); let out = cur, min = cur, loads = 0;
  await page3.addInitScript(require('./fake-bluetooth.js'));
  await page3.route('https://whoop.test/**', (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === '/version.json') return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: out, min }) });
    if (u.pathname === '/') { loads++; return route.fulfill({ contentType: 'text/html', body: html }); }
    if (u.pathname === '/api/status') return route.fulfill({ contentType: 'application/json', body: '{"configured":true,"authorized":true}' });
    route.fulfill({ contentType: 'application/json', body: '{"ok":true,"records":[]}' });
  });
  const page4 = await browser.newPage(); let loads4 = 0;
  await page4.addInitScript(require('./fake-bluetooth.js'));
  await page4.route('https://whoop.test/**', (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === '/version.json') return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: String(cur - 1), min }) });
    if (u.pathname === '/') { loads4++; return route.fulfill({ contentType: 'text/html', body: html }); }
    route.fulfill({ contentType: 'application/json', body: '{}' });
  });
  await page4.goto('https://whoop.test/#band'); await page4.waitForTimeout(2500); assert.strictEqual(loads4, 1); assert.ok(await page4.isEnabled('#connect')); console.log('ok  an older version number never reloads the page');
  const back = () => page3.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page3.goto('https://whoop.test/#band'); await page3.waitForTimeout(800); await page3.click('#connect'); await page3.waitForTimeout(2000);
  out = '999'; await back(); await page3.waitForTimeout(3500);
  assert.strictEqual(loads, 1); assert.match(await page3.textContent('#status'), /^(Live|Sync)/); assert.ok(await page3.isVisible('#update')); console.log('ok  a new version waits while the band is in use');
  min = '999'; await back(); await page3.waitForTimeout(2000); assert.strictEqual(loads, 2); console.log('ok  a copy that is too old reloads anyway');
  await browser.close();
})().catch((e) => { console.log('FAIL ' + e.message); process.exit(1); });
