// core.js: WHOOP band wire format (frames, CRCs, commands, decoders) and the
// connection logic, with no DOM. Written from scratch; the protocol facts were
// learned from the OpenStrap project (github.com/OpenStrap/protocol).
// Exposes `WhoopCore` globally (browser) or via module.exports (Node tests).
(function (root) {
  'use strict';

  const GEN5 = {
    gen: 5, name: 'WHOOP 5.0 / MG', headerLen: 8, sizeOff: 2,
    svc: 'fd4b0001-cce1-4033-93ce-002d5875f58a',
    cmdTo: 'fd4b0002-cce1-4033-93ce-002d5875f58a',
    cmdFrom: 'fd4b0003-cce1-4033-93ce-002d5875f58a',
    events: 'fd4b0004-cce1-4033-93ce-002d5875f58a',
    data: 'fd4b0005-cce1-4033-93ce-002d5875f58a',
  };
  const GEN4 = {
    gen: 4, name: 'WHOOP 4.0', headerLen: 4, sizeOff: 1,
    svc: '61080001-8d6d-82b8-614a-1c8cb0f8dcc6',
    cmdTo: '61080002-8d6d-82b8-614a-1c8cb0f8dcc6',
    cmdFrom: '61080003-8d6d-82b8-614a-1c8cb0f8dcc6',
    events: '61080004-8d6d-82b8-614a-1c8cb0f8dcc6',
    data: '61080005-8d6d-82b8-614a-1c8cb0f8dcc6',
  };
  const HRS = { svc: 0x180d, meas: 0x2a37 };

  const PT = { command: 0x23, response: 0x24, realtime: 0x28, realtimeRaw: 0x2b,
    history: 0x2f, event: 0x30, meta: 0x31, console: 0x32 };
  const OP = { toggleHr: 0x03, setClock: 0x0a, getClock: 0x0b, abortHistory: 0x14,
    sendHistory: 0x16, getBattery: 0x1a, getDataRange: 0x22, helloGen4: 0x23, hello: 0x91 };
  const META = { start: 1, end: 2, complete: 3 };
  const EV = { battery: 3, chargingOn: 7, chargingOff: 8, wristOn: 9, wristOff: 10, doubleTap: 14 };
  const STATUS = ['failed', 'ok', 'pending', 'unsupported'];

  // ---- CRCs ----------------------------------------------------------------
  const CRC8_T = new Uint8Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
    CRC8_T[n] = c;
  }
  function crc8(d) { let c = 0; for (const b of d) c = CRC8_T[(c ^ b) & 0xff]; return c; }

  const CRC32_T = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    CRC32_T[n] = c >>> 0;
  }
  function crc32(d) {
    let c = 0xffffffff;
    for (const b of d) c = CRC32_T[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function crc16modbus(d) {
    let c = 0xffff;
    for (const b of d) {
      c ^= b & 0xff;
      for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1;
    }
    return c & 0xffff;
  }

  // ---- byte helpers --------------------------------------------------------
  const u16 = (b, o) => b[o] | (b[o + 1] << 8);
  const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');
  function cstr(b, s, e) {
    let out = '';
    for (let i = s; i < e && b[i]; i++) out += String.fromCharCode(b[i]);
    return out;
  }
  const plausibleUnix = (t) => t > 1577836800 && t < 4102444800; // 2020..2100

  // ---- framing -------------------------------------------------------------
  function header(p, declared) {
    if (p.gen === 4) {
      const h = [0xaa, declared & 0xff, (declared >> 8) & 0xff, 0];
      h[3] = crc8([h[1], h[2]]);
      return h;
    }
    const h = [0xaa, 0x01, declared & 0xff, (declared >> 8) & 0xff, 0x00, 0x01];
    const c = crc16modbus(h);
    return h.concat([c & 0xff, (c >> 8) & 0xff]);
  }
  // `dir` lets the simulator stamp strap->host frames ([0x01,0x00]).
  function buildFrame(p, inner, dir) {
    const padded = inner.slice();
    while (padded.length % 4) padded.push(0);
    const declared = padded.length + 4;
    const h = header(p, declared);
    if (p.gen === 5 && dir) {
      h[4] = dir[0]; h[5] = dir[1];
      const c = crc16modbus(h.slice(0, 6));
      h[6] = c & 0xff; h[7] = (c >> 8) & 0xff;
    }
    const c = crc32(padded);
    return new Uint8Array(h.concat(padded, [c & 0xff, (c >>> 8) & 0xff, (c >>> 16) & 0xff, c >>> 24]));
  }
  function buildCommand(p, seq, op, body) {
    return buildFrame(p, [PT.command, seq & 0xff, op & 0xff].concat(body || []));
  }
  function headerOk(p, b, s) {
    if (p.gen === 4) return b[s + 3] === crc8([b[s + 1], b[s + 2]]);
    return u16(b, s + 6) === crc16modbus(b.subarray(s, s + 6));
  }

  // Joins notification chunks into whole frames; resyncs on garbage.
  class Reassembler {
    constructor(p) { this.p = p; this.buf = new Uint8Array(0); this.bad = 0; }
    feed(chunk) {
      const p = this.p;
      const nb = new Uint8Array(this.buf.length + chunk.length);
      nb.set(this.buf); nb.set(chunk, this.buf.length);
      let b = nb, s = 0;
      const out = [];
      while (b.length - s >= p.headerLen + 4) {
        if (b[s] !== 0xaa) { s++; continue; }
        const declared = u16(b, s + p.sizeOff);
        if (declared < 4 || declared > 4096 || !headerOk(p, b, s)) { s++; this.bad++; continue; }
        const total = p.headerLen + declared;
        if (b.length - s < total) break;
        const inner = b.slice(s + p.headerLen, s + total - 4);
        if (u32(b, s + total - 4) !== crc32(inner)) { s++; this.bad++; continue; }
        out.push(inner);
        s += total;
      }
      this.buf = b.slice(s);
      if (this.buf.length > 16384) this.buf = new Uint8Array(0);
      return out;
    }
  }

  // ---- decoders (input: a frame's inner bytes) ------------------------------
  function parseResponse(inner) {
    if (inner[0] !== PT.response || inner.length < 5) return null;
    return { seq: inner[1], op: inner[2], reqSeq: inner[3], status: inner[4], body: inner.subarray(5) };
  }
  function parseHello5(body) {
    if (body.length < 104) return null;
    const bat = u32(body, 1);
    const ts = u32(body, 6);
    return {
      revision: body[0],
      battery: bat <= 1000 ? Math.round(bat) / 10 : null,
      charging: (body[5] & 1) === 1,
      clock: plausibleUnix(ts) ? ts : null,
      serial: cstr(body, 14, 25),
      optical: u32(body, 87),
      firmware: body[91] + '.' + body[92] + '.' + body[93] + '.' + u32(body, 94),
      hrBroadcast: body[101] !== 0,
      onWrist: body[102] === 1,
    };
  }
  function parseRealtime(inner) {
    if (inner[0] !== PT.realtime || inner.length < 9) return null;
    const hr = inner[8];
    if (hr > 250) return null;
    const rr = [];
    const n = inner.length > 9 ? inner[9] : 0;
    if (n > 0 && n <= 4) {
      for (let i = 0; i < n; i++) {
        const o = 10 + 2 * i;
        if (o + 2 > inner.length) break;
        const v = u16(inner, o);
        if (v >= 250 && v <= 2500) rr.push(v);
      }
    }
    let wearing = null;
    if (inner.length > 18) wearing = inner[1] === 2 ? inner[18] !== 0 : inner[18] === 1;
    if (hr === 0 && wearing === null) wearing = false;
    return { ts: u32(inner, 2), hr, rr, wearing };
  }
  function parseEvent(inner) {
    if (inner[0] !== PT.event || inner.length < 4) return null;
    const id = u16(inner, 2);
    const ev = { id, ts: inner.length >= 8 ? u32(inner, 4) : null };
    if (inner.length >= 12) {
      const end = Math.min(inner.length, 12 + u16(inner, 10));
      const body = inner.subarray(12, end);
      if (id === EV.battery && body.length >= 10) {
        const soc = u32(body, 1) / 10;
        if (soc >= 0 && soc <= 100) { ev.battery = soc; ev.charging = body[9] !== 0; }
      }
    }
    return ev;
  }
  function parseMeta(inner) {
    if (inner[0] !== PT.meta || inner.length < 3) return null;
    const m = { sub: inner[2] };
    if (m.sub === META.end && inner.length >= 13) m.count = u32(inner, 9);
    if (m.sub === META.end && inner.length >= 21) m.token = Array.from(inner.subarray(13, 21));
    return m;
  }
  // GET_DATA_RANGE reply body (after the status byte).
  function parseDataRange(body) {
    if (body.length < 61 || body[0] !== 1) return null;
    const oldest = u32(body, 33), newest = u32(body, 57);
    return { used: u32(body, 25), totalPages: u32(body, 21),
      oldest: plausibleUnix(oldest) ? oldest : null, newest: plausibleUnix(newest) ? newest : null };
  }
  // Standard Bluetooth Heart Rate Measurement (0x2A37), for bands that broadcast.
  // WHOOP 5.0 sends R-R in plain ms here instead of the spec's 1/1024 s: pass rrInMs.
  function parseHrsMeasurement(b, rrInMs) {
    const f = b[0];
    let o = 1;
    const hr = f & 1 ? u16(b, o) : b[o];
    o += f & 1 ? 2 : 1;
    const contact = (f & 0x06) === 0x06 ? true : (f & 0x06) === 0x04 ? false : null;
    if (f & 0x08) o += 2;
    const rr = [];
    if (f & 0x10) for (; o + 1 < b.length; o += 2) {
      const v = rrInMs ? u16(b, o) : Math.round(u16(b, o) * 1000 / 1024);
      if (v >= 250 && v <= 2500) rr.push(v);
    }
    return { hr, rr, wearing: contact };
  }

  // ---- HRV -------------------------------------------------------------------
  // beats: [{t: ms arrival, rr: ms, adj: bool (follows the previous beat)}]
  function rmssd(beats) {
    let sum = 0, n = 0;
    for (let i = 1; i < beats.length; i++) {
      if (!beats[i].adj) continue;
      const a = beats[i - 1].rr, b = beats[i].rr;
      if (Math.abs(b - a) > 0.2 * a) continue; // skip ectopic / missed beats
      sum += (b - a) * (b - a); n++;
    }
    return n >= 8 ? { value: Math.sqrt(sum / n), pairs: n } : { value: null, pairs: n };
  }

  // ---- connection controller -----------------------------------------------
  // transport: { profile, write(bytes) -> Promise, subscribe(uuid, cb) -> Promise,
  //              hrsOnly?: bool, disconnect() }
  class Band {
    constructor(transport, hooks) {
      this.t = transport; this.p = transport.profile; this.h = hooks || {};
      this.seq = 0; this.waiters = []; this.state = {}; this.lastBeat = 0;
      this.historyRun = null;
      this.asm = {}; this.hrsCount = 0; this.lastHrs = 0; this.gone = false;
    }
    log(m) { if (this.h.log) this.h.log(m); }
    emit(k, v) { if (this.h[k]) this.h[k](v); }
    nextSeq() { this.seq = (this.seq + 1) & 0xff; return this.seq; }

    // Stage 1: live data over the standard heart rate service. The band gives
    // this to anyone, with no pairing. Nothing here touches a protected
    // characteristic, because doing so can make the band drop the link.
    async start() {
      const t = this.t;
      if (t.hasHrs === false) return { hr: false };
      try {
        await t.subscribe(HRS.meas, (b) => {
          const m = parseHrsMeasurement(b, !t.hrsOnly && this.p.gen === 5);
          this.hrsCount++; this.lastHrs = Date.now();
          if (this.hrsCount === 1) this.log('First heart rate packet: ' + hex(b));
          this.onLive(m.hr, m.rr, m.wearing, false);
        });
        this.log('Subscribed to standard heart rate (2A37).');
        return { hr: true };
      } catch (e) {
        this.log('Standard heart rate failed: ' + errText(e));
        return { hr: false };
      }
    }
    get hrsAlive() { return this.lastHrs > 0 && Date.now() - this.lastHrs < 5000; }
    linkLost() { this.gone = true; this.waiters.slice().forEach((w) => { clearTimeout(w.timer); w.resolve(null); }); this.waiters = []; }

    // Stage 2: the private WHOOP channel, which needs an encrypted link.
    // One confirmed write makes iOS pair. While that is refused we hold the link
    // and retry: disconnecting here would cancel the iPhone's pairing prompt.
    // The private notifications are only subscribed once that write succeeds.
    async pair(holdMs, retryMs) {
      this.pairing = true;
      try { return await this.runPair(holdMs, retryMs); } finally { this.pairing = false; }
    }
    async runPair(holdMs, retryMs) {
      const p = this.p, t = this.t;
      const deadline = Date.now() + (holdMs || 30000);
      const op = p.gen === 5 ? OP.hello : OP.helloGen4, body = p.gen === 5 ? [0x01] : [0x00];
      let accepted = false, lastErr = null, n = 0;
      while (!accepted && !this.gone && Date.now() < deadline) {
        n++;
        const t0 = Date.now();
        this.log('Pairing write ' + n + ' sent.');
        // Never start a second write while one is pending: wait it out.
        const res = await Promise.race([
          t.write(buildCommand(p, this.nextSeq(), op, body)).then(() => 'ok', (e) => { lastErr = e; return 'error'; }),
          this.until(() => this.gone || Date.now() >= deadline),
        ]);
        this.log('Pairing write ' + n + ': ' + (res === 'ok' ? 'accepted' : res === 'error' ? errText(lastErr) : this.gone ? 'link dropped' : 'no answer') + ' after ' + (Date.now() - t0) + ' ms');
        if (res === 'ok') accepted = true;
        else if (res === 'error') await Promise.race([sleep(retryMs || 5000), this.until(() => this.gone)]);
      }
      if (this.gone) return { ok: false, reason: 'dropped' };
      if (!accepted) return { ok: false, reason: lastErr ? 'refused' : 'no-answer' };

      await sleep(p.gen === 5 ? 600 : 0);
      for (const uuid of [p.cmdFrom, p.data, p.events]) {
        this.asm[uuid] = new Reassembler(p);
        for (let k = 0; ; k++) {
          if (this.gone) return { ok: false, reason: 'dropped' };
          try {
            await t.subscribe(uuid, (chunk) => { for (const inner of this.asm[uuid].feed(chunk)) this.onFrame(inner); });
            break;
          } catch (e) {
            this.log('Subscribe ' + uuid.slice(0, 8) + ' failed: ' + errText(e));
            if (k >= 3) return { ok: false, reason: 'subscribe-refused' };
            await sleep(1000);
          }
        }
      }
      await sleep(p.gen === 5 ? 500 : 100);
      const r = await this.command(op, body, 5000);
      if (this.gone) return { ok: false, reason: 'dropped' };
      if (!r || r.status !== 1) {
        this.log('Hello reply: ' + (r ? STATUS[r.status] || r.status : 'none'));
        if (p.gen === 5) return { ok: false, reason: 'no-hello' };
      }
      const hello = p.gen === 5 ? parseHello5(r.body) : null;
      if (hello) {
        this.state.hello = hello;
        this.emit('onHello', hello);
        this.log('Paired. Firmware ' + hello.firmware + ', battery ' + hello.battery + '%');
        const now = Math.floor(Date.now() / 1000);
        if (!hello.clock || Math.abs(hello.clock - now) > 120) await this.setClock();
      }
      const bat = await this.command(OP.getBattery, [], 3000);
      if (bat && bat.status === 1 && p.gen === 5 && bat.body.length >= 1 && bat.body[0] <= 100) {
        this.emit('onBattery', { battery: bat.body[0] });
      }
      if (!this.hrsAlive) await this.liveOn();
      return this.gone ? { ok: false, reason: 'dropped' } : { ok: true, hello };
    }
    async until(test) { while (this.pairing && !test()) await sleep(100); return 'stop'; }
    async setClock() {
      const ms = Date.now();
      const sec = Math.floor(ms / 1000), sub = Math.floor((ms % 1000) * 32768 / 1000);
      const body = [sec & 0xff, (sec >>> 8) & 0xff, (sec >>> 16) & 0xff, sec >>> 24, sub & 0xff, (sub >> 8) & 0xff, 0, 0];
      const r = await this.command(OP.setClock, body, 3000);
      this.log('Set band clock: ' + (r ? STATUS[r.status] || r.status : 'no reply'));
    }
    async liveOn() {
      const r = await this.command(OP.toggleHr, [0x01], 3000);
      this.log('Live heart rate on: ' + (r ? STATUS[r.status] || r.status : 'no reply'));
      return r;
    }
    async liveOff() { return this.command(OP.toggleHr, [0x00], 2000); }

    // Write a command and wait for its terminal reply (null on timeout).
    command(op, body, timeout) {
      const seq = this.nextSeq();
      const frame = buildCommand(this.p, seq, op, body);
      return new Promise((resolve) => {
        const w = { op, seq, resolve };
        w.timer = setTimeout(() => { this.drop(w); resolve(null); }, timeout || 3000);
        this.waiters.push(w);
        this.t.write(frame).catch((e) => {
          this.log('Write failed: ' + (e && e.message)); this.drop(w); clearTimeout(w.timer); resolve(null);
        });
      });
    }
    drop(w) { this.waiters = this.waiters.filter((x) => x !== w); }

    onFrame(inner) {
      switch (inner[0]) {
        case PT.response: {
          const r = parseResponse(inner);
          if (!r) return;
          if (r.status === 2) return; // pending: a real reply follows
          const w = this.waiters.find((x) => x.op === r.op && x.seq === r.reqSeq) ||
            this.waiters.find((x) => x.op === r.op);
          if (w) { this.drop(w); clearTimeout(w.timer); w.resolve(r); }
          return;
        }
        case PT.realtime: {
          const m = parseRealtime(inner);
          if (m && !this.hrsAlive) this.onLive(m.hr, m.rr, m.wearing, true); // never count a beat twice
          return;
        }
        case PT.event: {
          const e = parseEvent(inner);
          if (!e) return;
          if (e.battery != null) this.emit('onBattery', { battery: e.battery, charging: e.charging });
          if (e.id === EV.wristOn || e.id === EV.wristOff) this.emit('onWrist', e.id === EV.wristOn);
          if (e.id === EV.chargingOn || e.id === EV.chargingOff) this.emit('onBattery', { charging: e.id === EV.chargingOn });
          return;
        }
        case PT.history:
          if (this.historyRun) { this.historyRun.records++; this.historyRun.last = Date.now(); }
          return;
        case PT.meta: {
          const m = parseMeta(inner);
          if (m && this.historyRun) {
            this.historyRun.last = Date.now();
            if (m.sub === META.end) this.historyRun.ended = m;
            if (m.sub === META.complete) this.historyRun.complete = true;
          }
          return;
        }
        default:
      }
    }
    onLive(hr, rr, wearing, fromWhoop) {
      const now = Date.now();
      // Beats from adjacent seconds can be chained; a gap breaks the chain.
      const chained = now - this.lastBeat < 1600;
      const beats = rr.map((v, i) => ({ t: now, rr: v, adj: i > 0 || chained }));
      if (rr.length) this.lastBeat = now;
      this.emit('onLive', { t: now, hr, beats, wearing, fromWhoop });
    }

    // Non-destructive history check: ask what the band holds, ask it to send,
    // count what arrives, then abort WITHOUT acknowledging, so nothing is
    // deleted from the band.
    async checkHistory(waitMs) {
      const out = { range: null, records: 0, refused: false, status: null };
      const rr = await this.command(OP.getDataRange, this.p.gen === 5 ? [] : [0x00], 4000);
      if (rr && rr.status === 1) out.range = parseDataRange(rr.body);
      this.historyRun = { records: 0, last: Date.now(), ended: null, complete: false };
      const r = await this.command(OP.sendHistory, this.p.gen === 5 ? [] : [0x00], 4000);
      out.status = r ? STATUS[r.status] || String(r.status) : 'no reply';
      if (!r || r.status !== 1) out.refused = true;
      const deadline = Date.now() + (waitMs || 15000);
      while (!out.refused && Date.now() < deadline) {
        const run = this.historyRun;
        if (run.ended || run.complete) break;
        if (run.records === 0 && Date.now() - run.last > 6000) break;
        await sleep(250);
      }
      out.records = this.historyRun.records;
      out.batchDeclared = this.historyRun.ended ? this.historyRun.ended.count : null;
      out.complete = this.historyRun.complete;
      this.historyRun = null;
      await this.command(OP.abortHistory, [0x00], 2000);
      if (!this.hrsAlive) await this.liveOn(); // some firmware pauses live data during offload
      return out;
    }
  }
  const errText = (e) => ((e && e.name ? e.name + ': ' : '') + (e && (e.message || String(e)) || 'unknown error')).slice(0, 200);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const api = { GEN5, GEN4, HRS, PT, OP, META, EV, crc8, crc16modbus, crc32, u16, u32, hex,
    buildFrame, buildCommand, Reassembler, parseResponse, parseHello5, parseRealtime,
    parseEvent, parseMeta, parseDataRange, parseHrsMeasurement, rmssd, Band, errText, sleep };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WhoopCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
