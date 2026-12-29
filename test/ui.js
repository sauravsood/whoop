const { chromium } = require('/opt/node-tools/node_modules/playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Fake Web Bluetooth backed by the simulator, to exercise the real transport code.
  await page.addInitScript(() => {
    const UUIDS = { 'heart_rate': 1 };
    function fakeDevice() {
      const listeners = {};
      let sim = null;
      const dev = {
        name: 'WHOOP 4C1234', id: 'x',
        addEventListener: (k, f) => (listeners[k] = f),
        gatt: {
          connect: async () => {
            sim = window.WhoopSim.createSimTransport({ mtu: 20 });
            const subs = {};
            const service = {
              getCharacteristic: async (uuid) => ({
                uuid,
                _l: null,
                addEventListener(k, f) { this._l = f; },
                async startNotifications() {
                  const self = this;
                  await sim.subscribe(uuid, (bytes) => {
                    const buf = new Uint8Array(bytes.length + 3); buf.set(bytes, 3);
                    self._l({ target: { value: new DataView(buf.buffer, 3, bytes.length) } });
                  });
                },
                async writeValueWithResponse(b) { await sim.write(b); },
              }),
            };
            return { getPrimaryService: async (u) => { if (u === window.WhoopCore.GEN5.svc) return service; throw new Error('nope'); } };
          },
          disconnect: () => sim && sim.disconnect(),
        },
      };
      return dev;
    }
    navigator.bluetooth = { requestDevice: async () => fakeDevice(), getDevices: async () => [] };
  });
  await page.goto('file://' + __dirname + '/../index.html');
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
