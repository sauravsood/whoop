// Drives the built page in headless Chrome on a fake https origin, with a fake
// band (simulator) and a fake /api, and checks that sessions upload in chunks.
const { chromium } = require('/opt/node-tools/node_modules/playwright');
const fs = require('fs');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(require('./fake-bluetooth.js'));
  await page.addInitScript(() => { window.strapHistoryMode = 'sync'; window.simOpts = { historyLocked: false, historyRecords: 9000, mtu: 512 }; });
  const uploads = [];
  // The cloud refuses one batch on the way: the band must keep it.
  let refused = false;
  const failOnce = () => { if (refused || uploads.filter((x) => x.records).length !== 40) return false; return (refused = true); }; let configured = true, bytes = 430e6, breakAt = 0;
  await page.route('https://whoop.test/**', async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: fs.readFileSync(__dirname + '/../index.html') });
    const auth = req.headers()['authorization'] === 'Bearer secret-key';
    if (url.pathname === '/api/status') return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ configured, authorized: configured && auth, bytes }) });
    if (url.pathname === '/api/records') {
      const after = +url.searchParams.get('after');
      if (breakAt && after >= breakAt) return route.fulfill({ status: 500, body: '{}' });
      const rows = uploads.filter((u) => u.records).map((u, i) => ({ seq: i + 1, ...u.records }));
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ records: rows.filter((r) => r.seq > after).slice(0, 5) }) });
    }
    if (url.pathname === '/version.json') return route.fulfill({ contentType: 'application/json', body: fs.readFileSync(__dirname + '/../version.json') });
    if (url.pathname === '/api/sync') {
      if (!auth) return route.fulfill({ status: 401, body: '{}' });
      uploads.push(JSON.parse(req.postData()));
      const last = uploads[uploads.length - 1].records;
      if (last && failOnce()) { uploads.pop(); return route.fulfill({ status: 500, body: '{}' }); }
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, stored: last ? { n: last.n, sha256: require('crypto').createHash('sha256').update(Buffer.from(last.data, 'base64')).digest('hex') } : undefined }) });
    }
    route.fulfill({ status: 404, body: '' });
  });
  await page.goto('https://whoop.test/#key=secret-key');
  await page.waitForTimeout(500);
  console.log('hash cleared:', (await page.evaluate(() => location.hash)) === '', '| cloud:', await page.textContent('#cloud'));
  await page.click('#status'); // the Band page
  await page.click('#demo');
  await page.waitForTimeout(3000);
  await page.click('#disconnect');
  await page.waitForTimeout(500);
  const demoUp = uploads.filter((u) => !u.diagnostic).length; console.log('demo uploads (must be 0):', demoUp); if (demoUp) process.exitCode = 1;
  await page.click('#connect');
  await page.waitForTimeout(5000);
  await page.click('#syncNow');
  await page.waitForTimeout(800);
  const first = uploads.filter((u) => u.session).map((u) => [u.from.hr, u.hr.length]);
  await page.waitForTimeout(3000);
  await page.click('#pair'); await page.click('#pair'); await page.waitForTimeout(3000); // unlock first
  await page.click('#history');
  await page.waitForTimeout(8000);
  await page.click('#disconnect');
  await page.waitForTimeout(800);
  const all = uploads.filter((u) => u.session);
  // chunks must be contiguous and cover every stored sample exactly once
  let next = 0, ok = true;
  for (const u of all) { if (u.from.hr !== next) ok = u.hr.length === 0 && u.from.hr === next ? ok : false; next = u.from.hr + u.hr.length; }
  const stored = await page.evaluate(() => StrapStore.sessions().then((l) => l.filter((x) => x.source === 'band')[0]));
  console.log('first sync chunks:', JSON.stringify(first));
  console.log('uploads:', all.length, 'contiguous:', ok, 'uploaded hr:', next, 'stored hr:', stored.hr.length, 'synced:', JSON.stringify(stored.synced));
  console.log('history check uploaded:', uploads.some((u) => u.historyCheck), '| cloud:', await page.textContent('#cloud'));
  const kept = await page.textContent('#cloud'); if (!/^Backed up .*86% full/.test(kept)) { console.log('FAIL the size warning went away:', kept); process.exitCode = 1; }
  const recs = [...new Map(uploads.filter((u) => u.records).map((u) => [u.records.id, u])).values()]; // the server keeps one row per id
  const total = recs.reduce((a, u) => a + u.records.n, 0), kb = recs.reduce((a, u) => a + u.records.data.length, 0) / 1024;
  console.log('band records uploaded:', total, 'of 9000 in', recs.length, 'uploads,', Math.round(kb), 'KB');
  // a wiped phone gets them back from the cloud
  await page.evaluate(() => new Promise((ok) => { const q = indexedDB.open('strap'); q.onsuccess = () => { const t = q.result.transaction(['blocks'], 'readwrite'); t.objectStore('blocks').clear(); t.oncomplete = ok; }; }));
  // The connection breaks half way: the next visit goes on from there.
  breakAt = 20; await page.reload(); await page.waitForTimeout(2000);
  const half = await page.evaluate(() => [localStorage.getItem('strap.restore')]); breakAt = 0;
  console.log('restore interrupted at:', half[0]); if (half[0] !== '20') process.exitCode = 1;
  await page.reload(); await page.waitForTimeout(2500);
  const back = await page.evaluate(async () => { const x = await StrapData.extent(); return (await StrapData.range(x.from, x.to)).temp.length; });
  console.log('restored on a wiped phone:', back);
  if (total !== 9000 || back !== 9000) process.exitCode = 1;
  // The size warning stays in view, also after a backup.
  bytes = 450e6; await page.click('#status'); await page.click('#syncNow'); await page.waitForTimeout(500);
  const full = await page.textContent('#cloud'); console.log('nearly full msg:', full); if (!/90% full/.test(full)) process.exitCode = 1;
  // wrong key path
  await page.evaluate(() => localStorage.setItem('strap.cloud.key', 'bad'));
  await page.click('#syncNow'); await page.waitForTimeout(500);
  console.log('bad key msg:', await page.textContent('#cloud'));
  configured = false; await page.reload(); await page.waitForTimeout(500);
  console.log('not configured msg:', await page.textContent('#cloud'));
  const mem = await page.evaluate(() => JSON.parse(localStorage.getItem('strap.band.memory.v1')));
  const memOk = !!(mem && mem.up && mem.reads.length === 1 && mem.reads[0][2]); console.log('memory plan kept:', memOk); if (!memOk) process.exitCode = 1;
  console.log('errors:', errors);
  await browser.close();
})();
