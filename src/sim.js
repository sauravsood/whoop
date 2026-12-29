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

    function notify(uuid, inner) {
      const f = buildFrame(GEN5, inner, DIR_IN);
      const cb = subs[uuid];
      if (!cb) return;
      for (let i = 0; i < f.length; i += o.mtu) {
        const part = f.slice(i, i + o.mtu);
        setTimeout(() => cb(part), 0);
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
      le32(5000).forEach((v, i) => (b[21 + i] = v));
      le32(o.historyRecords * 10).forEach((v, i) => (b[25 + i] = v));
      le32(now() - 86400).forEach((v, i) => (b[33 + i] = v));
      le32(now()).forEach((v, i) => (b[57 + i] = v));
      return b;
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
        case OP.setClock: bootClock = null; respond(cmd, 1, [1]); break;
        case OP.getBattery: respond(cmd, 1, [73]); break;
        case OP.toggleHr:
          respond(cmd, 1, [1]);
          clearInterval(liveTimer);
          liveTimer = cmd.body[0] === 1 ? setInterval(liveTick, o.liveMs || 1000) : null;
          break;
        case OP.getDataRange: respond(cmd, 1, dataRangeBody()); break;
        case OP.sendHistory:
          respond(cmd, 1, [1]);
          if (o.historyLocked) break; // the locked band says ok, then sends nothing
          {
            let sent = 0;
            notify(GEN5.data, [PT.meta, 0, META.start]);
            histTimer = setInterval(() => {
              if (sent < o.historyRecords) {
                const rec = [PT.history, 18].concat(le32(now() - 3600 + sent), new Array(90).fill(7));
                notify(GEN5.data, rec);
                sent++;
              } else {
                clearInterval(histTimer);
                notify(GEN5.data, [PT.meta, 0, META.end].concat(le32(now()), [0, 0], le32(sent), [1, 2, 3, 4, 5, 6, 7, 8]));
              }
            }, 5);
          }
          break;
        case OP.abortHistory: clearInterval(histTimer); respond(cmd, 1, []); break;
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
      disconnect() { clearInterval(hrsTimer); clearInterval(liveTimer); clearInterval(histTimer); },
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
