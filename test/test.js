const assert = require('assert');
const C = require('../src/core.js');
const { createSimTransport } = require('../src/sim.js');

let passed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log('ok  ' + name); }
  catch (e) { console.log('FAIL ' + name + '\n  ' + (e.stack || e)); process.exitCode = 1; }
}

(async () => {
  await t('gen5 hello frame matches the hardware capture byte for byte', () => {
    const f = C.buildCommand(C.GEN5, 1, C.OP.hello, [0x01]);
    assert.strictEqual(C.hex(f), 'aa 01 08 00 00 01 e6 71 23 01 91 01 36 3e 5c 8d');
  });
  await t('crc8 table matches the published table', () => {
    // first and last entries of the table in the OpenStrap source
    assert.strictEqual(C.crc8([1]), 7);
    assert.strictEqual(C.crc8([255]), 243);
  });
  await t('reassembler joins split notifications and skips garbage', () => {
    const a = C.buildFrame(C.GEN5, [0x28, 2, 1, 2, 3, 4, 0, 0, 70, 0], [1, 0]);
    const b = C.buildFrame(C.GEN5, [0x30, 0, 9, 0], [1, 0]);
    const all = new Uint8Array([0x13, 0x37, ...a, ...b]);
    const r = new C.Reassembler(C.GEN5);
    const got = [];
    for (let i = 0; i < all.length; i += 7) got.push(...r.feed(all.slice(i, i + 7)));
    assert.strictEqual(got.length, 2);
    assert.strictEqual(got[0][8], 70);
    assert.strictEqual(got[1][0], 0x30);
  });
  await t('corrupt frame is rejected', () => {
    const a = C.buildFrame(C.GEN5, [0x28, 2, 1, 2, 3, 4, 0, 0, 70, 0], [1, 0]);
    a[12] ^= 0xff;
    assert.strictEqual(new C.Reassembler(C.GEN5).feed(a).length, 0);
  });
  await t('realtime packet decodes hr, rr and wear', () => {
    const inner = new Uint8Array([0x28, 2, 0x10, 0, 0, 0x68, 0, 0, 64, 2, 0xe8, 3, 0xf0, 3, 0, 0, 0, 0, 1, 0]);
    const m = C.parseRealtime(inner);
    assert.deepStrictEqual([m.hr, m.rr, m.wearing], [64, [1000, 1008], true]);
  });
  await t('standard heart-rate measurement decodes', () => {
    const m = C.parseHrsMeasurement(new Uint8Array([0x16, 72, 0x00, 0x04]));
    assert.deepStrictEqual([m.hr, m.rr, m.wearing], [72, [1000], true]);
  });
  await t('rmssd needs adjacent beats and drops outliers', () => {
    const beats = [];
    for (let i = 0; i < 12; i++) beats.push({ rr: 1000 + (i % 2 ? 30 : -30), adj: i > 0 });
    assert.ok(Math.abs(C.rmssd(beats).value - 60) < 0.01);
    assert.strictEqual(C.rmssd(beats.map((b) => ({ ...b, adj: false }))).value, null);
  });

  async function connectSim(opts) {
    const tr = createSimTransport(Object.assign({ liveMs: 50 }, opts));
    const ev = { live: [], hello: null, battery: [], logs: [] };
    const band = new C.Band(tr, {
      onLive: (x) => ev.live.push(x), onHello: (h) => (ev.hello = h),
      onBattery: (b) => ev.battery.push(b), log: (m) => ev.logs.push(m),
    });
    tr.onDrop = () => band.linkLost();
    const first = await band.start();
    const res = opts.noPair ? first : await band.pair(opts.holdMs, 100);
    return { tr, band, ev, res };
  }

  await t('simulated band: connect, read firmware, set clock, stream live HR', async () => {
    const { tr, ev } = await connectSim({ mtu: 20 });
    assert.strictEqual(ev.hello.firmware, '50.43.2.0');
    assert.strictEqual(ev.hello.serial, 'SIM5000123');
    assert.strictEqual(ev.hello.battery, 73.4);
    assert.ok(tr.commandsSeen.includes(C.OP.setClock), 'clock should be set when band RTC is unset');
    await C.sleep(400);
    assert.ok(ev.live.length >= 4, 'live samples: ' + ev.live.length);
    assert.ok(ev.live.every((x) => x.hr > 40 && x.hr < 90 && x.wearing === true));
    assert.ok(ev.live.some((x) => x.beats.length > 0));
    tr.sendBatteryEvent(55);
    await C.sleep(50);
    assert.ok(ev.battery.some((b) => b.battery === 55));
    tr.disconnect();
  });
  await t('works with large notifications too (mtu 185)', async () => {
    const { tr, ev } = await connectSim({ mtu: 185, rtcSet: true });
    assert.ok(!tr.commandsSeen.includes(C.OP.setClock), 'clock already right, no set');
    await C.sleep(200);
    assert.ok(ev.live.length >= 2);
    tr.disconnect();
  });
  await t('history check on a locked band reports refusal, deletes nothing', async () => {
    const { tr, band } = await connectSim({ historyLocked: true });
    const h = await band.checkHistory(1500);
    assert.strictEqual(h.records, 0);
    assert.strictEqual(h.range.used, 400);
    assert.ok(!tr.commandsSeen.includes(0x17), 'never acknowledges (no trim)');
    assert.ok(tr.commandsSeen.includes(C.OP.abortHistory));
    tr.disconnect();
  });
  await t('history check on an open band counts records', async () => {
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 30 });
    const h = await band.checkHistory(5000);
    assert.strictEqual(h.records, 30);
    assert.strictEqual(h.batchDeclared, 30);
    assert.ok(!tr.commandsSeen.includes(0x17));
    tr.disconnect();
  });
  await t('R-R from a WHOOP 5.0 heart rate packet is read as ms', () => {
    const m = C.parseHrsMeasurement(new Uint8Array([0x16, 72, 0xe8, 0x03]), true);
    assert.deepStrictEqual([m.hr, m.rr], [72, [1000]]);
  });
  await t('heart rate streams with no pairing and sends the band nothing', async () => {
    const { tr, ev, res } = await connectSim({ bond: 'refuse', noPair: true });
    await C.sleep(200);
    assert.strictEqual(res.hr, true);
    assert.ok(ev.live.length >= 2 && ev.live[0].beats.length === 1);
    assert.strictEqual(tr.commandsSeen.length, 0);
    tr.disconnect();
  });
  await t('pairing refused: link is held and heart rate keeps flowing', async () => {
    const { tr, ev, res } = await connectSim({ bond: 'refuse', holdMs: 600 });
    assert.deepStrictEqual(res, { ok: false, reason: 'refused' });
    const n = ev.live.length; await C.sleep(200);
    assert.ok(ev.live.length > n);
    tr.disconnect();
  });
  await t('pairing prompt takes a while: retries, then pairs', async () => {
    const { tr, res, ev } = await connectSim({ bond: 'prompt', bondAfterMs: 500 });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(ev.hello.firmware, '50.43.2.0');
    assert.ok(!tr.commandsSeen.includes(C.OP.toggleHr), 'no second heart rate stream');
    tr.disconnect();
  });
  await t('band drops the link on the hello: reported at once, no hang', async () => {
    const t0 = Date.now();
    const { res } = await connectSim({ bond: 'drop', dropMs: 300 });
    assert.deepStrictEqual(res, { ok: false, reason: 'dropped' });
    assert.ok(Date.now() - t0 < 2000);
  });
  await t('no standard heart rate: falls back to the private stream', async () => {
    const { tr, ev, res } = await connectSim({ hrs: false });
    assert.strictEqual(res.ok, true);
    await C.sleep(200);
    assert.ok(ev.live.length >= 2 && ev.live[0].fromWhoop);
    tr.disconnect();
  });
  console.log(passed + ' passed');
})();
