// sim.js: a simulated WHOOP 5.0 band that speaks the same wire format, for the
// in-app demo and the automated tests. It is not a real band.
(function (root) {
  'use strict';
  const C = typeof module !== 'undefined' && module.exports ? require('./core.js') : root.WhoopCore;
  const { GEN5, PT, OP, META, buildFrame, Reassembler, u16 } = C;
  const DIR_IN = [0x01, 0x00];

  // opts: { firmware: [50,43,2,0], historyLocked: bool, historyRecords: n,
  //         mtu: bytes per notification, hrBase: bpm, silent: bool }
  // hrs: streams the standard heart rate service without pairing (real bands do).
  // bond: 'ok' accepts the pairing write; 'prompt' refuses it until bondAfterMs
  //   (the iPhone is still showing its prompt); 'refuse' always refuses;
  //   'drop' never answers and drops the link after dropMs, like a band that is
  //   not in pairing mode.
  function createSimTransport(opts) {
    const o = Object.assign({ firmware: [50, 43, 2, 0], historyLocked: true, historyRecords: 40,
      mtu: 20, hrBase: 62, silent: false, rtcSet: false, hrs: true, bond: 'ok' }, opts || {});
    const subs = {};
    const asm = new Reassembler(GEN5);
    let liveTimer = null, histTimer = null, seq = 0, bootClock = o.rtcSet ? null : 1000;
    let phase = 0, bonded = false, hrsTimer = null, firstWrite = 0, down = false;
    const authError = () => Object.assign(new Error('Encryption is insufficient.'), { name: 'NetworkError' });
    const log = [];
    let dead = false;
    // The band's memory. Pass the same `flash` to a later link to model a
    // reconnect: records before `trim` were acknowledged and are gone.
    const flash = o.flash || {};
    if (flash.count == null) Object.assign(flash, { count: o.historyRecords, start: Math.floor(Date.now() / 1000) - o.historyRecords, trim: 0, pos: 0, acks: 0, badAcks: 0, lost: 0 });
    flash.open = null;

    function notify(uuid, inner) {
      const f = buildFrame(GEN5, inner, DIR_IN);
      const cb = subs[uuid];
      if (!cb) return;
      for (let i = 0; i < f.length; i += o.mtu) {
        const part = f.slice(i, i + o.mtu);
        setTimeout(() => { if (!dead) cb(part); }, 0);
      }
    }
    const le32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, v >>> 24];
    const now = () => Math.floor(Date.now() / 1000);
    function respond(cmd, status, body) {
      notify(GEN5.cmdFrom, [PT.response, (seq++) & 0xff, cmd.op, cmd.seq, status].concat(body || []));
    }
    function helloBody() {
      const b = new Array(107).fill(0);
      b[0] = 1;
      le32(734).forEach((v, i) => (b[1 + i] = v)); // 73.4 %
      le32(bootClock == null ? now() : bootClock).forEach((v, i) => (b[6 + i] = v));
      'SIM5000123'.split('').forEach((ch, i) => (b[14 + i] = ch.charCodeAt(0)));
      le32(82).forEach((v, i) => (b[87 + i] = v));
      b[91] = o.firmware[0]; b[92] = o.firmware[1]; b[93] = o.firmware[2];
      le32(o.firmware[3]).forEach((v, i) => (b[94 + i] = v));
      b[102] = 1;
      return b;
    }
    function dataRangeBody() {
      const b = new Array(65).fill(0);
      b[0] = 1;
      le32(flash.count).forEach((v, i) => (b[9 + i] = v)); le32(flash.trim).forEach((v, i) => (b[13 + i] = v));
      le32(131072).forEach((v, i) => (b[21 + i] = v));
      le32(flash.count - flash.trim).forEach((v, i) => (b[25 + i] = v));
      le32(now() - 86400).forEach((v, i) => (b[33 + i] = v));
      le32(now()).forEach((v, i) => (b[57 + i] = v));
      return b;
    }
    flash.erased = flash.erased || [];
    // A version 18 record: one second of a slow, quiet, plausible night.
    function record(i) {
      // opts.kind(i) can turn a stored item into another packet type: a type number.
      const kind = o.kind && o.kind(i);
      if (kind) return [kind, i & 0xff, 1, 0].concat(le32(flash.start + i), [0, 0, 8, 0], le32(i), [1, 2, 3, 4]);
      // opts.optical: now and then a 76-byte optical record, numbered on its own.
      const opt = o.optical ? Math.floor((i + 22) / 30) : 0;
      if (o.optical && i % 30 === 7) return [PT.history, 26, 0x80].concat(le32(900000 + opt), le32(flash.start + i), new Array(65).fill(i & 7));
      const b = new Uint8Array(112), v = new DataView(b.buffer);
      const hr = Math.round(o.hrBase - 6 + 5 * Math.sin(i / 700) + 2 * Math.sin(i / 11));
      b[0] = PT.history; b[1] = 18; b[2] = 0x80;
      v.setUint32(3, 1000 + i - opt, true); v.setUint32(7, flash.start + i, true); v.setUint16(11, 16384, true);
      b[14] = hr; b[15] = 1; v.setUint16(16, Math.round(60000 / hr + 22 * Math.sin(i * 1.9)), true);
      v.setFloat32(33, 0.01 + 0.005 * Math.abs(Math.sin(i)), true);
      v.setFloat32(37, -0.72, true); v.setFloat32(41, 0.49, true); v.setFloat32(45, 0.49, true);
      v.setUint16(49, 500 + Math.floor(i / 60), true);
      v.setInt16(65, 3320 + Math.round(20 * Math.sin(i / 900)), true);
      b[73] = i > 600 ? 0x20 : 0x10;
      v.setFloat32(105, -3.5, true);
      return Array.from(b);
    }
    function offer() {
      if (dead) return;
      const from = flash.trim, end = Math.min(flash.count, from + 50);
      if (from >= flash.count) { notify(GEN5.data, [PT.meta, 0, META.complete]); return; }
      notify(GEN5.data, [PT.meta, 0, META.start]);
      for (let i = from; i < end; i++) {
        if (o.hideAll) continue; // the band counts them, the phone never sees them
        if (o.loseRecord === i && flash.lost < (o.loseTimes || 1)) { flash.lost++; continue; }
        notify(GEN5.data, record(i));
        if (o.repeatRecord === i) notify(GEN5.data, record(i));
      }
      flash.open = { end };
      const mark = (n) => {
        if (dead || !flash.open || flash.open.end !== end) return;
        notify(GEN5.data, [PT.meta, 0, META.end].concat(le32(now()), [0, 0], le32(o.hideAll === 'zero' ? 0 : end - from + (o.extraCount || 0)), le32(end), [0, 0, 0, 0]));
        if (n < 4) histTimer = setTimeout(() => mark(n + 1), o.endWaitMs || 2000);
      };
      mark(0);
    }
    function liveTick() {
      phase += 1;
      const hr = Math.round(o.hrBase + 6 * Math.sin(phase / 9) + (Math.random() * 2 - 1));
      const period = 60000 / hr;
      const n = phase % 3 === 0 ? 0 : 2; // sparse beats, like the real band
      const inner = [PT.realtime, 2].concat(le32(now()), [0, 0], [hr, n]);
      for (let i = 0; i < 4; i++) {
        const v = i < n ? Math.round(period + 25 * Math.sin(phase + i * 1.7)) : 0;
        inner.push(v & 0xff, (v >> 8) & 0xff);
      }
      inner.push(1, 0); // wearing, location
      notify(GEN5.data, inner);
    }
    function onCommand(inner) {
      if (inner[0] !== PT.command) return;
      const cmd = { seq: inner[1], op: inner[2], body: inner.subarray(3) };
      log.push(cmd.op);
      if (o.silent) return;
      switch (cmd.op) {
        case OP.hello:
          respond(cmd, 2);
          setTimeout(() => respond(cmd, 1, helloBody()), 20);
          break;
        case OP.setClock: if (!o.clockStuck) bootClock = null; respond(cmd, 1, [1]); break;
        case OP.getClock: respond(cmd, 1, le32(bootClock == null ? now() : bootClock).concat([0, 0, 0, 0])); break;
        case OP.getBattery: respond(cmd, 1, [73]); break;
        case OP.toggleHr:
          respond(cmd, 1, [1]);
          clearInterval(liveTimer);
          liveTimer = cmd.body[0] === 1 ? setInterval(liveTick, o.liveMs || 1000) : null;
          break;
        case OP.getDataRange: respond(cmd, 1, dataRangeBody()); break;
        case OP.sendHistory:
          respond(cmd, 1, [1]);
          if (!o.historyLocked) { clearTimeout(histTimer); flash.pos = flash.trim; offer(); }
          break; // a locked band says ok, then sends nothing
        case OP.historyResult: {
          respond(cmd, 1, []);
          clearTimeout(histTimer);
          if (!flash.open) break;
          if (cmd.body[0] === 1) {
            flash.sentOks = (flash.sentOks || 0) + 1;
            if (u16(cmd.body, 1) + u16(cmd.body, 3) * 65536 !== flash.open.end) { flash.badAcks++; break; }
            for (let i = flash.trim; i < flash.open.end; i++) flash.erased.push(record(i)); // gone for good
            flash.trim = flash.open.end; flash.acks++;
          }
          flash.open = null;
          setTimeout(offer, 0);
          break;
        }
        case OP.abortHistory: clearTimeout(histTimer); flash.open = null; respond(cmd, 1, []); break;
        default: respond(cmd, 3, []);
      }
    }
    return {
      profile: GEN5,
      simulated: true,
      commandsSeen: log,
      hasHrs: o.hrs,
      onDrop: null,
      drop() { if (down) return; down = true; this.disconnect(); if (this.onDrop) this.onDrop(); },
      async subscribe(uuid, cb) {
        if (uuid === C.HRS.meas) {
          clearInterval(hrsTimer);
          hrsTimer = setInterval(() => {
            phase++;
            const hr = Math.round(o.hrBase + 6 * Math.sin(phase / 9)), ms = Math.round(60000 / hr + 20 * Math.sin(phase * 1.7));
            cb(new Uint8Array([0x16, hr, ms & 0xff, ms >> 8])); // R-R in ms, as WHOOP 5.0 sends it
          }, o.liveMs || 1000);
          return;
        }
        if (!bonded) throw authError();
        subs[uuid] = cb;
      },
      async write(frame) {
        if (!bonded) {
          firstWrite = firstWrite || Date.now();
          if (o.bond === 'drop') { setTimeout(() => this.drop(), o.dropMs || 3160); return new Promise(() => {}); }
          if (o.bond === 'refuse' || (o.bond === 'prompt' && Date.now() - firstWrite < (o.bondAfterMs || 3000))) throw authError();
          bonded = true;
        }
        for (const inner of asm.feed(frame)) onCommand(inner); },
      disconnect() { clearInterval(hrsTimer); clearInterval(liveTimer); clearTimeout(histTimer); dead = true; },
      // test hook: inject a battery event
      sendBatteryEvent(pct) {
        const body = [2].concat(le32(pct * 10), le32(3900), [0, 0]);
        notify(GEN5.events, [PT.event, 0, 3, 0].concat(le32(now()), [0, 0], [body.length, 0], body));
      },
      u16,
    };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { createSimTransport };
  else root.WhoopSim = { createSimTransport };
})(typeof window !== 'undefined' ? window : globalThis);
