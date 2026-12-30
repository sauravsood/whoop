const assert = require('assert');
const C = require('../src/core.js');
const Store = require('../src/store.js');
const { createSimTransport } = require('../src/sim.js');

let passed = 0;
const jobs = [], run = (f) => jobs.push(f());
async function t(name, fn) {
  try { await fn(); passed++; console.log('ok  ' + name); }
  catch (e) { console.log('FAIL ' + name + '\n  ' + (e.stack || e)); process.exitCode = 1; }
}

(async () => {
  run(() => t('gen5 hello frame matches the hardware capture byte for byte', () => {
    const f = C.buildCommand(C.GEN5, 1, C.OP.hello, [0x01]);
    assert.strictEqual(C.hex(f), 'aa 01 08 00 00 01 e6 71 23 01 91 01 36 3e 5c 8d');
  }));
  run(() => t('crc8 table matches the published table', () => {
    // first and last entries of the table in the OpenStrap source
    assert.strictEqual(C.crc8([1]), 7);
    assert.strictEqual(C.crc8([255]), 243);
  }));
  run(() => t('reassembler joins split notifications and skips garbage', () => {
    const a = C.buildFrame(C.GEN5, [0x28, 2, 1, 2, 3, 4, 0, 0, 70, 0], [1, 0]);
    const b = C.buildFrame(C.GEN5, [0x30, 0, 9, 0], [1, 0]);
    const all = new Uint8Array([0x13, 0x37, ...a, ...b]);
    const r = new C.Reassembler(C.GEN5);
    const got = [];
    for (let i = 0; i < all.length; i += 7) got.push(...r.feed(all.slice(i, i + 7)));
    assert.strictEqual(got.length, 2);
    assert.strictEqual(got[0][8], 70);
    assert.strictEqual(got[1][0], 0x30);
  }));
  run(() => t('corrupt frame is rejected', () => {
    const a = C.buildFrame(C.GEN5, [0x28, 2, 1, 2, 3, 4, 0, 0, 70, 0], [1, 0]);
    a[12] ^= 0xff;
    assert.strictEqual(new C.Reassembler(C.GEN5).feed(a).length, 0);
  }));
  run(() => t('realtime packet decodes hr, rr and wear', () => {
    const inner = new Uint8Array([0x28, 2, 0x10, 0, 0, 0x68, 0, 0, 64, 2, 0xe8, 3, 0xf0, 3, 0, 0, 0, 0, 1, 0]);
    const m = C.parseRealtime(inner);
    assert.deepStrictEqual([m.hr, m.rr, m.wearing], [64, [1000, 1008], true]);
  }));
  run(() => t('standard heart-rate measurement decodes', () => {
    const m = C.parseHrsMeasurement(new Uint8Array([0x16, 72, 0x00, 0x04]));
    assert.deepStrictEqual([m.hr, m.rr, m.wearing], [72, [1000], true]);
  }));
  run(() => t('rmssd needs adjacent beats and drops outliers', () => {
    const beats = [];
    for (let i = 0; i < 12; i++) beats.push({ rr: 1000 + (i % 2 ? 30 : -30), adj: i > 0 });
    assert.ok(Math.abs(C.rmssd(beats).value - 60) < 0.01);
    assert.strictEqual(C.rmssd(beats.map((b) => ({ ...b, adj: false }))).value, null);
  }));

  async function connectSim(opts) {
    const tr = createSimTransport(Object.assign({ liveMs: 50 }, opts));
    const ev = { live: [], hello: null, battery: [], logs: [] };
    const band = new C.Band(tr, {
      onLive: (x) => ev.live.push(x), onHello: (h) => (ev.hello = h),
      onBattery: (b) => ev.battery.push(b), log: (m) => ev.logs.push(m), onClock: (c) => (ev.clock = c),
    });
    tr.onDrop = () => band.linkLost();
    const first = await band.start();
    const res = opts.noPair ? first : await band.pair(opts.holdMs, 100);
    return { tr, band, ev, res };
  }

  run(() => t('simulated band: connect, read firmware, set clock, stream live HR', async () => {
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
  }));
  run(() => t('works with large notifications too (mtu 185)', async () => {
    const { tr, ev } = await connectSim({ mtu: 185, rtcSet: true });
    assert.ok(!tr.commandsSeen.includes(C.OP.setClock), 'clock already right, no set');
    await C.sleep(200);
    assert.ok(ev.live.length >= 2);
    tr.disconnect();
  }));
  run(() => t('beats: a missed or unusable beat breaks the chain, a skipped second at a slow pulse does not', () => {
    const Store = require('../src/store.js'), t0 = 1798560000;
    const rec = (s, ...rr) => { const b = new Uint8Array(112), v = new DataView(b.buffer); b[0] = 0x2f; b[1] = 18; v.setUint32(3, s, true); v.setUint32(7, t0 + s, true); b[14] = 60; b[15] = rr.length; rr.forEach((x, i) => v.setUint16(16 + 2 * i, x, true)); return b; };
    const adj = (...recs) => Store.merge(recs, [], t0 * 1000, (t0 + 99) * 1000).rr.map((x) => x[1] + ':' + x[2]).join(' ');
    assert.strictEqual(adj(rec(1, 800, 100, 810), rec(2, 820)), '800:0 810:0 820:1');
    assert.strictEqual(adj(rec(1, 800, 100), rec(2, 820)), '800:0 820:0');
    assert.strictEqual(adj(rec(1, 800), rec(2), rec(3, 800)), '800:0 800:0');
    assert.strictEqual(adj(rec(1, 1300), rec(2), rec(3, 1300), rec(4, 700, 710)), '1300:0 1300:1 700:1 710:1');
    const live = C.parseHrsMeasurement(Uint8Array.from([0x10, 60, 0x00, 0x04, 0x10, 0x00, 0x10, 0x04]));
    assert.deepStrictEqual([live.rr.length, live.chain, live.cut], [2, [true, false], false]);
  }));
  run(() => t('clock: a wrong clock is set and read back; one that will not take is reported', async () => {
    const a = await connectSim({ mtu: 185 });
    assert.ok(a.ev.clock.ok && a.ev.clock.was < -1e6 && a.ev.logs.some((x) => /was off by .* now right/.test(x)), JSON.stringify(a.ev.clock));
    a.tr.disconnect();
    const b = await connectSim({ mtu: 185, clockStuck: true });
    assert.deepStrictEqual([b.ev.clock.ok, b.ev.clock.known], [false, true]); assert.ok(b.res.ok);
    b.tr.disconnect();
    const c = await connectSim({ mtu: 185, rtcSet: true });
    assert.deepStrictEqual(c.ev.clock, { ok: true, known: true, was: 0 });
    c.tr.disconnect();
  }));
  // ---- stored history ----
  const quick = { firstMs: 1200, idleMs: 1500, graceMs: 30 };
  const saver = () => { const got = new Map(); let dup = 0; return { got, dups: () => dup,
    save: async (recs) => { for (const r of recs) { const k = C.hex(r); if (got.has(k)) dup++; got.set(k, r); } return recs.length; } }; };
  // The rule that v3 broke: whatever the band erased must have been stored first.
  const nothingLost = (flash, s) => { for (const e of flash.erased) assert.ok(s.got.has(C.hex(pad4(e))), 'erased but never stored: ' + C.hex(e)); };
  const pad4 = (a) => { const b = Array.from(a); while (b.length % 4) b.push(0); return b; };
  run(() => t('history: an empty batch when nothing is waiting is the end, not a failure', async () => {
    const flash = {};
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 3, flash, mtu: 185, hideAll: 'zero' });
    const h = await band.syncHistory({ ...quick, save: async (r) => r.length });
    assert.strictEqual(h.result, 'empty'); assert.strictEqual(flash.trim, 0); tr.disconnect();
  }));
  run(() => t('another app on the same link is noticed, our own replies are not', async () => {
    const { tr, band, ev } = await connectSim({ historyLocked: false, historyRecords: 60, flash: {}, mtu: 185 });
    const seen = []; band.h.onOtherApp = (w) => seen.push(w);
    const h = await band.syncHistory({ ...quick, save: async (r) => r.length });
    assert.strictEqual(h.result, 'complete'); assert.ok(h.acked >= 0); assert.deepStrictEqual(seen, []);
    const late = new Uint8Array(112); late[0] = 0x2f; late[1] = 18; band.onFrame(late); assert.deepStrictEqual(seen, []); // just after our own sync
    band.syncEnd = 1; band.onFrame(late); band.onFrame(late); assert.strictEqual(seen.length, 1);
    band.onFrame(Uint8Array.from([C.PT.response, 0, 0x9b, 7, 1, 0, 0, 0])); assert.strictEqual(seen.length, 2); assert.match(seen[1], /0x9b/);
    tr.disconnect();
  }));
  run(() => t('history: a locked band is reported as withheld, nothing acknowledged', async () => {
    const { tr, band } = await connectSim({ historyLocked: true });
    const h = await band.syncHistory({ ...quick, save: async () => assert.fail('nothing to save') });
    assert.strictEqual(h.result, 'withheld'); assert.strictEqual(h.records, 0); assert.strictEqual(h.range.used, 40);
    assert.ok(!tr.commandsSeen.includes(C.OP.historyResult), 'never acknowledges');
    assert.ok(tr.commandsSeen.includes(C.OP.abortHistory));
    tr.disconnect();
  }));
  run(() => t('history: every record is stored once, in batches, and decodes', async () => {
    const flash = {}, s = saver();
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 230, flash, mtu: 185 });
    const h = await band.syncHistory({ ...quick, save: s.save });
    assert.deepStrictEqual([h.result, h.records, h.batches, s.got.size, flash.trim, flash.badAcks], ['complete', 230, 5, 230, 230, 0]);
    const r = C.parseRecord([...s.got.values()][0]);
    assert.ok(r.hr > 40 && r.hr < 80 && r.rr.length === 1 && r.skinTemp > 30 && r.sleep === 1 && r.ok);
    assert.strictEqual(h.newest, flash.start + 229);
    tr.disconnect();
  }));
  run(() => t('history: the band is told "ok" only after the save has finished', async () => {
    const flash = {}; let saving = 0;
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 120, flash, mtu: 185 });
    const h = await band.syncHistory({ ...quick, save: async (r) => { const before = flash.trim; await C.sleep(150); assert.strictEqual(flash.trim, before); saving++; return r.length; } });
    assert.strictEqual(saving, 3); assert.strictEqual(h.result, 'complete');
    tr.disconnect();
  }));
  run(() => t('history: back from the background, a dead stream ends at once and a slow save does not', async () => {
    const flash = {};
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 200, flash, mtu: 185 });
    const slow = band.syncHistory({ ...quick, idleMs: 300, save: async (r) => { await C.sleep(700); return r.length; } });
    assert.strictEqual((await slow).result, 'complete'); // longer than idleMs, but it was saving
    // Now the band waits for an answer that got lost: nothing comes any more.
    const b = await connectSim({ historyLocked: false, historyRecords: 2000, flash: {}, mtu: 185, endWaitMs: 50 });
    const p = b.band.syncHistory({ ...quick, idleMs: 60000, save: async (r) => r.length, onProgress: () => { b.band.sync.onEnd = async () => {}; } });
    await C.sleep(2500); const t0 = Date.now(); b.band.nudge(200);
    assert.strictEqual((await p).result, 'stalled'); assert.ok(Date.now() - t0 < 3500);
    tr.disconnect(); b.tr.disconnect();
  }));
  run(() => t('history: storage failure stops the sync and the band keeps the data', async () => {
    const flash = {}; let n = 0;
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 200, flash, mtu: 185 });
    const h = await band.syncHistory({ ...quick, save: async (r) => { if (++n === 3) throw new Error('disk full'); return r.length; } });
    assert.deepStrictEqual([h.result, flash.trim], ['storage', 100]);
    tr.disconnect();
  }));
  run(() => t('history: link drops mid-sync, the next sync carries on with no loss', async () => {
    const flash = {}, s = saver();
    const one = await connectSim({ historyLocked: false, historyRecords: 400, flash, mtu: 185 });
    let n = 0;
    const h1 = await one.band.syncHistory({ ...quick, save: async (r) => { await s.save(r); if (++n === 3) one.tr.drop(); return r.length; } });
    assert.strictEqual(h1.result, 'dropped'); assert.strictEqual(flash.trim, 100); // batch 3 was saved, not acknowledged
    const two = await connectSim({ historyLocked: false, flash, mtu: 185 });
    const h2 = await two.band.syncHistory({ ...quick, save: s.save });
    assert.deepStrictEqual([h2.result, s.got.size, flash.trim, s.dups()], ['complete', 400, 400, 50]);
    two.tr.disconnect();
  }));
  run(() => t('history: a lost record is asked for again before the batch is accepted', async () => {
    const flash = {}, s = saver();
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 100, flash, mtu: 185, loseRecord: 70 });
    const h = await band.syncHistory({ ...quick, save: s.save });
    assert.deepStrictEqual([h.result, s.got.size, h.refusals], ['complete', 100, 1]);
    tr.disconnect();
  }));
  run(() => t('history: a record that never arrives is not acknowledged away', async () => {
    const flash = {}, s = saver();
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 100, flash, mtu: 185, loseRecord: 70, loseTimes: 999 });
    const h = await band.syncHistory({ ...quick, save: s.save });
    assert.deepStrictEqual([h.result, h.refusals, flash.trim], ['incomplete', 15, 50]);
    tr.disconnect();
  }));
  run(() => t('history: an extra packet cannot hide a lost record', async () => {
    const flash = {}, s = saver(); // the count says one fewer, as if an event had filled the gap
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 100, flash, mtu: 185, loseRecord: 70, extraCount: -1 });
    const h = await band.syncHistory({ ...quick, save: s.save });
    assert.deepStrictEqual([h.result, s.got.size], ['complete', 100]);
    tr.disconnect();
  }));
  run(() => t('history: a count that never adds up is never acknowledged', async () => {
    const flash = {}, s = saver();
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 60, flash, mtu: 185, extraCount: 1 });
    const h = await band.syncHistory({ ...quick, save: s.save });
    assert.deepStrictEqual([h.result, flash.erased.length], ['incomplete', 0]);
    tr.disconnect();
  }));
  run(() => t('history: a live event cannot stand in for a lost log packet', async () => {
    const flash = {}, s = saver();
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 100, flash, mtu: 185, kind: () => 0x32, loseRecord: 70 });
    const timer = setInterval(() => tr.sendBatteryEvent(50 + Math.random() * 9), 3);
    const h = await band.syncHistory({ ...quick, save: s.save });
    clearInterval(timer);
    assert.strictEqual(h.result, 'complete'); nothingLost(flash, s); assert.ok(h.refusals >= 1);
    tr.disconnect();
  }));
  run(() => t('history: a packet sent twice cannot stand in for a lost one', async () => {
    const flash = {}, s = saver();
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 100, flash, mtu: 185, loseRecord: 70, repeatRecord: 60 });
    const h = await band.syncHistory({ ...quick, save: s.save });
    assert.strictEqual(h.result, 'complete'); nothingLost(flash, s); assert.strictEqual(h.refusals, 1);
    tr.disconnect();
  }));
  run(() => t('history: no OK while anything received is still unsaved', async () => {
    const flash = {}, s = saver();
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 60, flash, mtu: 185 });
    const h = await band.syncHistory({ ...quick, save: async (r) => { tr.sendBatteryEvent(10 + Math.random() * 80); await C.sleep(40); return s.save(r); } });
    assert.strictEqual(h.result, 'unsaved'); assert.strictEqual(flash.erased.length, 0);
    tr.disconnect();
  }));
  run(() => t('history: an answer that never goes out ends the sync', async () => {
    const flash = {}, s = saver();
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 60, flash, mtu: 185 });
    const w = tr.write.bind(tr); let hang = false;
    tr.write = (f) => (hang ? new Promise(() => {}) : w(f));
    const h = await band.syncHistory({ ...quick, writeMs: 100, save: async (r) => { hang = true; setTimeout(() => (hang = false), 900); return s.save(r); } });
    assert.strictEqual(h.result, 'stalled'); assert.strictEqual(flash.erased.length, 0);
    tr.disconnect();
  }));
  run(() => t('history: optical records with their own numbers are not mistaken for gaps', async () => {
    const flash = {}, s = saver();
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 120, flash, mtu: 185, optical: true });
    const h = await band.syncHistory({ ...quick, save: s.save });
    assert.deepStrictEqual([h.result, h.refusals], ['complete', 0]); nothingLost(flash, s);
    tr.disconnect();
  }));
  run(() => t('history: a packet that arrives during a save is stored too', async () => {
    const flash = {}, s = saver();
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 60, flash, mtu: 185 });
    let once = 0;
    const h = await band.syncHistory({ ...quick, save: async (r) => { if (!once++) { tr.sendBatteryEvent(42); await C.sleep(40); } return s.save(r); } });
    assert.strictEqual(h.result, 'complete'); assert.ok([...s.got.values()].some((r) => r[0] === 0x30)); nothingLost(flash, s);
    tr.disconnect();
  }));
  run(() => t('survey: says what the stored packets hold and masks serial-like words', () => {
    const u = C.surveyor(), un = (h) => Uint8Array.from(h.split(' ').map((x) => parseInt(x, 16)));
    u.add(un('32 0b 02 00 67 af b2 6a 70 3d 34 00 01 73 74 61 74 65 20 6f 6e 0a 20 32 33 2c 20 31 35 37 36 35 36 30 31 37 30 3a 20 42 4c 45 3a 20 52 65 73 74 61 72 74 20 61 64 76 65 72 74 69 73 69 6e 67 00'));
    u.add(Uint8Array.from([0x32, 1, 2, 0, 0x67, 0xaf, 0xb2, 0x6a, 0, 0, 9, 0, 1, ...Buffer.from('flash id 5AB1234567 ok')]));
    u.add(un('30 13 03 00 67 af b2 6a 70 3d 14 00 02 33 03 00'));
    const text = u.report();
    for (const x of ['Stored packets: 3', '1 x event 3 battery, 2026-09-22T', 'BLE: Restart advertising', 'flash id # ok']) assert.ok(text.includes(x), x + '\n' + text);
    assert.ok(!text.includes('5AB1234567'));
  }));
  run(() => t('history: live heart rate keeps flowing during the sync', async () => {
    const { tr, band, ev } = await connectSim({ historyLocked: false, historyRecords: 300, mtu: 185 });
    const n = ev.live.length;
    await band.syncHistory({ ...quick, save: async (r) => { await C.sleep(60); return r.length; } });
    assert.ok(ev.live.length >= n + 4);
    tr.disconnect();
  }));
  for (const [name, opts] of Object.entries({
    'only unknown packet types': { kind: () => 0x39 }, 'only console packets': { kind: () => 0x32 },
    'only event packets': { kind: () => 0x30 }, 'a mix of known types': { kind: (i) => [0, 0x30, 0x32, 0x37, 0x36][i % 5] },
    'a mix with an unknown type': { kind: (i) => [0, 0x30, 0x32, 0x39, 0x36][i % 5] },
  })) run(() => t('SAFETY: ' + name + ': nothing is erased that was not stored', async () => {
    const flash = {}, s = saver();
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 180, flash, mtu: 185, ...opts });
    const h = await band.syncHistory({ ...quick, save: s.save });
    nothingLost(flash, s);
    if (/unknown/.test(name)) assert.strictEqual(flash.erased.length, 0);
    else assert.ok(h.result === 'complete' && flash.erased.length === 180, h.result + ' ' + flash.erased.length);
    tr.disconnect();
  }));
  for (const [name, opts] of Object.entries({ 'counted but never received': { hideAll: true }, 'an empty batch': { hideAll: 'zero' } }))
    run(() => t('SAFETY: ' + name + ': no OK is ever sent', async () => {
      const flash = {}, s = saver();
      const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 100, flash, mtu: 185, ...opts });
      const h = await band.syncHistory({ ...quick, save: s.save });
      assert.deepStrictEqual([flash.sentOks || 0, flash.erased.length, h.batches], [0, 0, 0]);
      assert.ok(['unsaved', 'incomplete'].includes(h.result), h.result);
      tr.disconnect();
    }));
  run(() => t('SAFETY: a save that confirms fewer packets than it got stops the sync', async () => {
    const flash = {};
    for (const bad of [(r) => r.length - 1, () => undefined, () => true, () => 0]) {
      const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 60, flash, mtu: 185 });
      const h = await band.syncHistory({ ...quick, save: async (r) => bad(r) });
      assert.deepStrictEqual([h.result, flash.sentOks || 0], ['storage', 0]);
      tr.disconnect();
    }
  }));
  run(() => t('SAFETY: the read-only check stores a batch and answers nothing', async () => {
    const flash = {}, s = saver();
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 120, flash, mtu: 185, kind: (i) => (i % 2 ? 0x32 : 0) });
    const h = await band.syncHistory({ ...quick, probe: true, save: s.save });
    assert.deepStrictEqual([h.result, h.packets, h.records, flash.trim], ['probed', 50, 25, 0]);
    assert.ok(!tr.commandsSeen.includes(C.OP.historyResult));
    tr.disconnect();
  }));
  run(() => t('packets of mixed length pack without loss', async () => {
    const recs = [3, 500, 16, 2140, 1].map((n, i) => Uint8Array.from({ length: n }, (_, j) => (i * 7 + j) & 255));
    assert.deepStrictEqual(await Store.unpack(await Store.pack(recs)), recs);
  }));
  run(() => t('packing for upload is lossless and much smaller', async () => {
    const s = saver();
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 1000, mtu: 512 });
    await band.syncHistory({ ...quick, save: s.save });
    const recs = [...s.got.values()], p = await Store.pack(recs);
    assert.deepStrictEqual(await Store.unpack(p), recs);
    console.log('    1000 records: ' + recs.length * recs[0].length + ' -> ' + Math.round(p.data.length * 0.75) + ' bytes');
    tr.disconnect();
  }));
  run(() => t('merged data: band records beat live samples for the same seconds', async () => {
    const s = saver();
    const { tr, band } = await connectSim({ historyLocked: false, historyRecords: 60, mtu: 512 });
    await band.syncHistory({ ...quick, save: s.save });
    const recs = [...s.got.values()], t0 = C.u32(recs[0], 7) * 1000;
    const live = { source: 'band', start: t0, end: t0 + 200000, hr: [[t0 + 5000, 99], [t0 + 150000, 77]], rr: [[t0 + 5000, 800, 1], [t0 + 150000, 810, 1]] };
    const m = Store.merge(recs.concat(recs.slice(0, 10)), [live, { ...live, source: 'demo' }], t0, t0 + 1e6);
    assert.strictEqual(m.hr.length, 61); assert.strictEqual(m.hr[60][1], 77);
    assert.strictEqual(m.rr.length, 61); assert.strictEqual(m.rr[60][2], 0);
    assert.ok(m.rr.slice(1, 60).every((x) => x[2] === 1));
    assert.strictEqual(m.temp.length, 60);
    assert.strictEqual(m.accel.length, 60); assert.strictEqual(m.accel[0].length, 4); assert.strictEqual(m.spo2.length, 0);
    const o2 = recs.map((r, i) => { const b = r.slice(); b[74] = i < 30 ? 96 : 0; return b; });
    assert.deepStrictEqual(Store.merge(o2, [], t0, t0 + 1e6).oxygen.map((x) => x[1]), [96]);
    const H = 3600000, plan = (reads, up = 1000) => C.memoryPlan({ up, reads });
    assert.strictEqual(C.memoryPlan(null), null); assert.strictEqual(plan([], 0), null);
    assert.strictEqual(plan([]).fullAt, 1000 + 14 * 24 * H); assert.strictEqual(plan([]).measured, false);
    const p1 = plan([[0, 900, 1000], [10 * H, 0, 1000], [10.5 * H, 90, 1000], [20 * H, 100, 1000]]); // 100 pages in 10 h, over the end of the ring
    assert.strictEqual(p1.fullAt, 1000 + 100 * H); assert.ok(p1.measured && p1.warnAt < p1.fullAt);
    assert.strictEqual(plan([[0, 0, 1000], [8 * 24 * H, 100, 1000]]).measured, false); // may have gone round
    const at = (from, list) => list.map((v, i) => [from + i * 1000, v]);
    assert.deepStrictEqual(C.oxygenOf([].concat(at(0, [32, 32, 160, ...Array(26).fill(97), 128]), at(60000, [87]), at(1200000, [...Array(12).fill(98), 160, ...Array(12).fill(98)]), at(2400000, Array(30).fill(88)))).map((x) => x[1]), [97, 98]);
    assert.deepStrictEqual([...new Set(Store.merge(o2, [], t0, t0 + 1e6).spo2.map((x) => x[1]))], [96]);
    tr.disconnect();
  }));
  run(() => t('R-R from a WHOOP 5.0 heart rate packet is read as ms', () => {
    const m = C.parseHrsMeasurement(new Uint8Array([0x16, 72, 0xe8, 0x03]), true);
    assert.deepStrictEqual([m.hr, m.rr], [72, [1000]]);
  }));
  run(() => t('heart rate streams with no pairing and sends the band nothing', async () => {
    const { tr, ev, res } = await connectSim({ bond: 'refuse', noPair: true });
    await C.sleep(200);
    assert.strictEqual(res.hr, true);
    assert.ok(ev.live.length >= 2 && ev.live[0].beats.length === 1);
    assert.strictEqual(tr.commandsSeen.length, 0);
    tr.disconnect();
  }));
  run(() => t('pairing refused: link is held and heart rate keeps flowing', async () => {
    const { tr, ev, res } = await connectSim({ bond: 'refuse', holdMs: 600 });
    assert.deepStrictEqual(res, { ok: false, reason: 'refused' });
    const n = ev.live.length; await C.sleep(200);
    assert.ok(ev.live.length > n);
    tr.disconnect();
  }));
  run(() => t('pairing prompt takes a while: retries, then pairs', async () => {
    const { tr, res, ev } = await connectSim({ bond: 'prompt', bondAfterMs: 500 });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(ev.hello.firmware, '50.43.2.0');
    assert.ok(!tr.commandsSeen.includes(C.OP.toggleHr), 'no second heart rate stream');
    tr.disconnect();
  }));
  run(() => t('band drops the link on the hello: reported at once, no hang', async () => {
    const t0 = Date.now();
    const { res } = await connectSim({ bond: 'drop', dropMs: 300 });
    assert.deepStrictEqual(res, { ok: false, reason: 'dropped' });
    assert.ok(Date.now() - t0 < 2000);
  }));
  run(() => t('no standard heart rate: falls back to the private stream', async () => {
    const { tr, ev, res } = await connectSim({ hrs: false });
    assert.strictEqual(res.ok, true);
    await C.sleep(200);
    assert.ok(ev.live.length >= 2 && ev.live[0].fromWhoop);
    tr.disconnect();
  }));
  await Promise.all(jobs);
  console.log(passed + ' passed');
  process.exit(); // a failed test can leave a simulated band running
})();
