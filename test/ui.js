const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/opt/node-tools/node_modules/playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Fake Web Bluetooth backed by the simulator, to exercise the real transport code.
  await page.addInitScript(require('./fake-bluetooth.js'));
  await page.goto('file://' + __dirname + '/../index.html#band');
  await page.click('#connect');
  await page.waitForTimeout(5000);
  const r = await page.evaluate(() => ({
    status: document.getElementById('status').textContent,
    hr: document.getElementById('hr').textContent,
    fw: document.getElementById('fw').textContent,
    bat: document.getElementById('bat').textContent,
    msg: document.getElementById('msg').textContent,
    log: document.getElementById('log').textContent,
  }));
  console.log(JSON.stringify(r, null, 1));
  await page.click('#pair'); await page.click('#pair'); await page.waitForTimeout(3000); // unlock first
  await page.click('#history');
  await page.waitForTimeout(9000);
  console.log('history:', await page.textContent('#hist'), '|', await page.textContent('#msg'));
  await page.screenshot({ path: '/tmp/screenshot-live.png', fullPage: false });
  await page.click('#disconnect');
  await page.waitForTimeout(300);
  console.log('sessions:', await page.textContent('#sessions'));
  await page.reload();
  await page.waitForTimeout(500);
  console.log('after reload sessions:', await page.textContent('#sessions'));
  console.log('errors:', errors);
  await browser.close();
})();
