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
    sendHistory: 0x16, historyResult: 0x17, getBattery: 0x1a, getDataRange: 0x22, helloGen4: 0x23, hello: 0x91 };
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
    constructor(p) { this.p = p; this.buf = new Uint8Array(0); this.bad = 0; this.damaged = 0; }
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
        if (u32(b, s + total - 4) !== crc32(inner)) { s++; this.bad++; this.damaged++; continue; }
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
    const cursor = { a: u32(body, 1), read: u32(body, 5), write: u32(body, 9), trim: u32(body, 13), wrap: u32(body, 17) };
    return { used: u32(body, 25), totalPages: u32(body, 21), cursor,
      oldest: plausibleUnix(oldest) ? oldest : null, newest: plausibleUnix(newest) ? newest : null,
      nextUp: plausibleUnix(u32(body, 41)) ? u32(body, 41) : null }; // time at the acknowledged boundary
  }
  // When will the band start to overwrite what it hasn't handed over? m: { up: when all was
  // last caught up (ms), reads: [[ms, page it writes to, pages in all]] from earlier connections }.
  // The filling speed is the middle one seen between connections at most a week apart: after
  // a longer gap the page number may have gone all the way round. Never later than 14 days,
  // which is what WHOOP's staff mention, and which also serves until a speed is known.
  function memoryPlan(m) {
    if (!m || !m.up) return null;
    const speeds = [], reads = m.reads || [];
    for (let i = 1; i < reads.length; i++) {
      const [t0, a, cap] = reads[i - 1], [t1, b, cap1] = reads[i], pages = (b - a + cap) % cap;
      if (cap && cap === cap1 && t1 - t0 >= 2 * 3600000 && t1 - t0 <= 7 * 86400000 && pages && pages < cap / 2) speeds.push(cap / pages * (t1 - t0)); // ms to fill it all
    }
    speeds.sort((x, y) => x - y);
    const full = Math.min(14 * 86400000, speeds.length ? speeds[(speeds.length - 1) >> 1] : Infinity);
    return { up: m.up, warnAt: Math.round(m.up + full * 0.65), fullAt: Math.round(m.up + full), measured: speeds.length > 0 };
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
    const rr = [], chain = [];
    let whole = true; // an unusable value breaks the chain of beats
    if (f & 0x10) for (; o + 1 < b.length; o += 2) {
      const v = rrInMs ? u16(b, o) : Math.round(u16(b, o) * 1000 / 1024), good = v >= 250 && v <= 2500;
      if (good) { rr.push(v); chain.push(whole); }
      whole = good;
    }
    return { hr, rr, chain, cut: !whole, wearing: contact };
  }

  // ---- stored records ------------------------------------------------------
  // Packets the band counts towards a history batch (everything but metadata).
  // Says what a pile of stored packets really holds: how many of each kind, which
  // events and from when to when, and which log lines the band's firmware wrote.
  // Used to find out why health records are missing. Serial-like words are masked.
  const EVENTS = { 3: 'battery', 7: 'charging', 8: 'off charger', 9: 'on wrist', 10: 'off wrist', 13: 'clock lost', 15: 'start-up',
    16: 'clock set', 28: 'memory ready', 29: 'condition report', 31: 'paired', 63: 'battery detail', 111: 'temperature' };
  function surveyor() {
    const kinds = {}, lines = new Map(); let n = 0;
    const day = (t) => (t ? new Date(t * 1000).toISOString().slice(0, 16) : '?');
    const note = (name, t) => {
      const k = kinds[name] = kinds[name] || { n: 0, a: 0, b: 0 }; k.n++;
      if (t > 1577836800 && t < 4102444800) { k.a = k.a ? Math.min(k.a, t) : t; k.b = Math.max(k.b, t); }
    };
    return {
      add(r) {
        n++;
        if (r[0] === PT.history && r.length >= 13) return note('health record v' + r[1], u32(r, 7));
        if (r.length < 12) return note('0x' + r[0].toString(16) + ' short', 0);
        const id = r[2] | (r[3] << 8), t = u32(r, 4);
        if (r[0] === 0x30) return note('event ' + id + (EVENTS[id] ? ' ' + EVENTS[id] : ''), t);
        note('0x' + r[0].toString(16), t);
        if (r[0] !== 0x32) return;
        const text = Array.from(r.subarray(13), (c) => (c > 31 && c < 127 ? String.fromCharCode(c) : ' ')).join('');
        text.split(/ \d+, \d+: /).forEach((x) => {
          const key = x.replace(/\b(?=\w*\d)[A-Za-z0-9]{8,}\b/g, '#').replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
          if (key.length > 5 && (lines.has(key) || lines.size < 3000)) lines.set(key, (lines.get(key) || 0) + 1);
        });
      },
      report() {
        const out = ['Stored packets: ' + n];
        Object.keys(kinds).sort((a, b) => kinds[b].n - kinds[a].n).forEach((k) => out.push(kinds[k].n + ' x ' + k + ', ' + day(kinds[k].a) + ' to ' + day(kinds[k].b)));
        const all = Array.from(lines), telling = /rec|flash|store|sens|ppg|optic|wrist|worn|sleep|clock|rtc|cert|member|token|disab|enab|fail|err|lock/i;
        const top = (a, m) => a.sort((x, y) => y[1] - x[1]).slice(0, m).forEach(([k, c]) => out.push('  ' + c + ' x ' + k.slice(0, 110)));
        out.push('Log lines that may matter:'); top(all.filter((x) => telling.test(x[0])), 60);
        out.push('Most common other lines:'); top(all.filter((x) => !telling.test(x[0])), 25);
        return out.join('\n');
      },
    };
  }
  const COUNTED = new Set([0x2f, 0x30, 0x32, 0x35, 0x36, 0x37]);
  // Not part of a batch: command replies and the live stream. All else is stored.
  const NOT_STORED = new Set([0x24, 0x26, 0x28]);
  // Same key for a record that the band sends twice.
  const recordKey = (r) => u32(r, 7) + '.' + u16(r, 11) + '.' + r[1] + '.' + u32(r, 3);
  const i16 = (b, o) => (u16(b, o) << 16) >> 16;
  const f32 = (b, o) => new DataView(b.buffer, b.byteOffset + o, 4).getFloat32(0, true);
  // One stored record (a history frame's inner bytes). Version 18 is the
  // once-a-second summary; other versions are raw sensor buffers that we keep
  // but do not decode. A field that is out of range comes back as null.
  function parseRecord(b) {
    if (b[0] !== PT.history || b.length < 13) return null;
    const unix = u32(b, 7);
    const r = { version: b[1], index: u32(b, 3), t: Math.round(unix * 1000 + u16(b, 11) / 32.768), ok: plausibleUnix(unix) };
    if (b[1] !== 18 || b.length < 109) return r;
    r.hr = b[14] >= 25 && b[14] <= 230 ? b[14] : null;
    r.rr = [];
    r.chain = []; // does this beat directly follow the one before it? An unusable value breaks the chain.
    r.cut = b[15] > 4; // the chain is broken after the last usable beat
    let whole = !r.cut;
    if (b[15] <= 4) for (let i = 0; i < b[15]; i++) {
      const v = u16(b, 16 + 2 * i), good = v >= 250 && v <= 2500;
      if (good) { r.rr.push(v); r.chain.push(whole); }
      whole = good; r.cut = !good;
    }
    const g = (o) => { const v = f32(b, o); return Number.isFinite(v) && Math.abs(v) <= 16 ? v : null; };
    const m = g(33), a = [g(37), g(41), g(45)];
    r.motion = m != null && m >= 0 ? m : null;
    r.accel = a.includes(null) ? null : a;
    r.steps = u16(b, 49);
    r.activity = b[55] <= 2 ? b[55] : null;
    const st = i16(b, 65);
    r.skinTemp = st === -5000 ? null : st / 100;
    r.sleep = (b[73] >> 4) & 3; // 0 wake, 1 still, 2 asleep, 3 up
    r.spo2Raw = b[74]; // blood oxygen in % for about 30 s every 20 minutes asleep, else 0 or a status code (see oxygenOf)
    const q = f32(b, 105);
    r.quality = Number.isFinite(q) ? q : null;
    return r;
  }

  // One blood oxygen reading per window: [[ms, %]]. raw: [[ms, byte 74]] in order. The byte
  // also carries codes (2, 8, 16, 32, 128, 160...), so only a steady run of possible values
  // counts, and not one that is a single code added up from others (72, 80, 88). Checked on a real night: 27 to 30 s each, 20 minutes apart, only asleep.
  function oxygenOf(raw) {
    const out = []; let run = [];
    const close = () => { if (run.length >= 15 && !(run.every((x) => x[1] === run[0][1]) && [72, 80, 88].includes(run[0][1]))) { const v = run.map((x) => x[1]).sort((a, b) => a - b); out.push([run[run.length >> 1][0], v[v.length >> 1]]); } run = []; };
    for (const x of raw) {
      if (x[1] < 70 || x[1] > 100) continue; // a code in between does not end the window
      if (run.length && x[0] - run[run.length - 1][0] > 5000) close();
      run.push(x);
    }
    close();
    return out;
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
      this.sync = null;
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
          this.onLive(m.hr, m.rr, m.wearing, false, m.chain, m.cut);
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
            await t.subscribe(uuid, (chunk) => { for (const inner of this.asm[uuid].feed(chunk)) this.onFrame(inner, uuid); });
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
        await this.checkClock();
      }
      const bat = await this.command(OP.getBattery, [], 3000);
      if (bat && bat.status === 1 && p.gen === 5 && bat.body.length >= 1 && bat.body[0] <= 100) {
        this.emit('onBattery', { battery: bat.body[0] });
      }
      if (!this.hrsAlive) await this.liveOn();
      return this.gone ? { ok: false, reason: 'dropped' } : { ok: true, hello };
    }
    async until(test) { while (this.pairing && !test()) await sleep(100); return 'stop'; }
    // A band with a wrong clock keeps no health data at all (its own log says "RTC
    // timestamp is invalid; not saving data to flash"), so this is read on every
    // connection, set when wrong, and read back: a set can be accepted and not take.
    async checkClock() {
      if (this.clockBusy) return; // one at a time
      this.clockBusy = true;
      try { await this.fixClock(); } finally { this.clockBusy = false; }
    }
    async fixClock() {
      const read = async () => {
        const r = await this.command(OP.getClock, [], 3000);
        return r && r.status === 1 && r.body.length >= 4 ? u32(r.body, 0) : null;
      };
      const off = (t) => t - Math.floor(Date.now() / 1000), right = (t) => t != null && Math.abs(off(t)) <= 5;
      let t = await read();
      if (t == null) this.log('The band did not answer the clock question.'); // then set it anyway
      let was = t;
      for (let k = 0; k < 2 && !right(t) && !this.gone; k++) { await this.setClock(); await sleep(200); t = await read(); }
      if (this.gone) return;
      this.log('Band clock: ' + (right(was) ? 'right' : was ? 'was off by ' + off(was) + ' s' : 'was unknown') + (right(was) ? '' : right(t) ? ', now right' : t == null ? ', could not check it' : ', still off by ' + off(t) + ' s'));
      this.emit('onClock', { ok: right(t), known: t != null, was: right(was) ? 0 : was ? off(was) : null });
    }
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

    // iOS lets two apps share one link, and both then get what the band sends. A reply to a
    // command this app does not have, or history it did not ask for, means that another app
    // is talking to the band. It may also release records that we have not saved yet.
    foreign(what) {
      this.others = this.others || new Set();
      if (this.others.has(what)) return;
      this.others.add(what);
      this.log('Another app seems to be using the band: ' + what + '.'); this.emit('onOtherApp', what);
    }

    onFrame(inner, channel) {
      const run = this.sync;
      if (!run && inner[0] === PT.history && Date.now() - (this.syncEnd || 0) > 30000) this.foreign('stored history arrived that this app did not ask for');
      if (run && !NOT_STORED.has(inner[0])) {
        run.seen++; run.last = Date.now();
        if (inner[0] !== PT.meta) {
          const key = inner.length + '.' + crc32(inner) + '.' + inner[1];
          if (COUNTED.has(inner[0])) { run.offer.add(key); if (channel === this.p.data) run.main.add(key); }
          run.recs.set(key, inner); // keep it first, decode later
        }
      }
      switch (inner[0]) {
        case PT.response: {
          const r = parseResponse(inner);
          if (!r) return;
          if (r.status === 2) return; // pending: a real reply follows
          const w = this.waiters.find((x) => x.op === r.op && x.seq === r.reqSeq) ||
            this.waiters.find((x) => x.op === r.op);
          if (w) { this.drop(w); clearTimeout(w.timer); w.resolve(r); }
          else if (!Object.values(OP).includes(r.op)) this.foreign('a reply to command 0x' + r.op.toString(16));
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
          if (e.id === 13 && !this.sync && this.state.hello) this.checkClock(); // clock lost
          if (e.id === EV.wristOn || e.id === EV.wristOff) this.emit('onWrist', e.id === EV.wristOn);
          if (e.id === EV.chargingOn || e.id === EV.chargingOff) this.emit('onBattery', { charging: e.id === EV.chargingOn });
          return;
        }
        case PT.meta: {
          const m = parseMeta(inner), run = this.sync;
          if (!m || !run) return;
          m.raw = hex(inner);
          if (m.sub === META.end && !run.markers) this.log('First batch marker: ' + m.raw);
          if (m.sub === META.end) run.markers = (run.markers || 0) + 1;
          if (m.sub === META.start) { run.offer = new Set(); run.main = new Set(); }
          if (m.sub === META.end) run.chain = run.chain.then(() => run.onEnd(m));
          if (m.sub === META.complete) run.chain = run.chain.then(() => run.onComplete());
          return;
        }
        default:
      }
    }
    onLive(hr, rr, wearing, fromWhoop, chain, cut) {
      const now = Date.now();
      // Beats from adjacent seconds can be chained; a gap breaks the chain.
      const gap = now - this.lastBeat;
      const beats = rr.map((v, i) => ({ t: now, rr: v, adj: (!chain || chain[i]) && (i > 0 || gap < v + 1050) }));
      if (cut) this.lastBeat = 0; else if (rr.length) this.lastBeat = now;
      this.emit('onLive', { t: now, hr, beats, wearing, fromWhoop });
    }

    // ---- stored history ----
    // The band sends its oldest unacknowledged records in short batches and waits
    // for an answer after each. Our "ok" lets the band reuse that memory, so it is
    // only sent once `save` has stored the whole batch. Anything we do not
    // acknowledge is offered again next time.
    //
    // THE RULE: every packet of a batch is stored raw, whatever its type, before
    // anything is decoded. No packet stored, no acknowledgement. (v3 broke this: it
    // kept only the record type it knew and acknowledged batches of other types.)
    //
    // opt.save(packets) resolves with the number of packets it has confirmed stored.
    // result: 'complete' | 'empty' | 'withheld' | 'refused' | 'stalled' |
    // opt.probe: read-only. Stores the first batch and stops without any answer, so
    //         the band gives nothing up. result 'probed'.
    //         'dropped' | 'storage' | 'incomplete' | 'unsaved' | 'stopped'
    async syncHistory(opt) {
      const o = Object.assign({ firstMs: 20000, idleMs: 30000, graceMs: 300, writeMs: 8000, batchMs: 180000, maxRefusals: 15 }, opt);
      const out = { result: null, range: null, status: null, packets: 0, records: 0, kinds: {}, batches: 0, refusals: 0, newest: null };
      if (this.sync) return Object.assign(out, { result: 'stopped' });
      const run = this.sync = { idleMs: o.idleMs, recs: new Map(), offer: new Set(), main: new Set(), before: null, repeats: 0, progress: Date.now(), seen: 0, last: Date.now(), chain: Promise.resolve(),
        lastToken: null, lastAckAt: 0, damaged: this.damaged(), lastIndex: null, streak: 0, gapTries: 0, realGaps: 0, done: null };
      const finish = (r) => { if (!run.done) run.done = r; };
      const store = async () => {
        const all = Array.from(run.recs.values()), keys = Array.from(run.recs.keys());
        if (!all.length) return 0;
        let n = 0;
        run.saving = true; // a slow upload is not a silent band; batchMs still limits it
        try { n = await o.save(all); } catch (e) { this.log('Could not store a batch: ' + errText(e)); }
        run.saving = false; run.last = Date.now();
        if (n !== all.length) { this.log('Stored ' + n + ' of ' + all.length + ' packets.'); finish('storage'); return 0; }
        out.packets += n;
        keys.forEach((k) => run.recs.delete(k)); // a packet that arrived meanwhile stays for the next batch
        for (const r of all) {
          if (r[0] === PT.history && r[1] === 18 && r.length >= 13) run.lastIndex = Math.max(run.lastIndex == null ? 0 : run.lastIndex, u32(r, 3));
          const k = '0x' + r[0].toString(16) + (r[0] === PT.history ? ' v' + r[1] : '') + ' ' + r.length + 'B';
          if (!out.kinds[k]) this.log('First packet of kind ' + k + ': ' + hex(r.subarray(0, 140)));
          out.kinds[k] = (out.kinds[k] || 0) + 1;
          if (r[0] !== PT.history || r.length < 13) continue;
          out.records++;
          const t = u32(r, 7); if (plausibleUnix(t) && t > (out.newest || 0)) out.newest = t;
        }
        return n;
      };
      const answer = async (body) => {
        if (o.probe) return false; // read-only: never answers the band
        for (let k = 0; k < 3 && !this.gone; k++) {
          try { await Promise.race([this.t.write(buildCommand(this.p, this.nextSeq(), OP.historyResult, body)),
              sleep(o.writeMs).then(() => { throw new Error('the write did not finish'); })]); return true; }
          catch (e) { this.log('History answer failed: ' + errText(e)); await sleep(200); }
        }
        return false;
      };
      run.onEnd = async (m) => {
        if (run.done || this.gone) return;
        if (!m.token) return finish('incomplete');
        if (o.probe) {
          await sleep(o.graceMs);
          this.log('Batch marker says ' + m.count + ', got ' + run.recs.size + ' packets (' + run.offer.size + ' counted). ' + run.main.size + ' on the data channel. Read-only, no answer sent.');
          await store();
          return finish('probed');
        }
        const word = u32(m.token, 0), key = m.token.join();
        if (word === 0xfefefefe || word === 0xfdfdfdfd) return finish('incomplete'); // special modes: never answer
        if (m.count == null) return finish('incomplete');
        if (key === run.lastToken) { // stored and answered already, the answer was missed
          if (++run.repeats > o.maxRefusals) return finish('stalled');
          if (Date.now() - run.lastAckAt > 1500) {
            run.lastAckAt = Date.now();
            if (!(await answer([1].concat(m.token))) && !this.gone) finish('stalled');
          }
          return;
        }
        run.repeats = 0;
        const again = async (why) => {
          run.streak++; out.refusals++;
          this.log(why + ', asking again (' + run.streak + ').');
          run.before = run.offer; run.offer = new Set(); run.main = new Set();
          if (run.streak >= o.maxRefusals) return finish('incomplete');
          if (!(await answer([0, 0])) && !this.gone) finish('stalled');
        };
        // Only different packets from this very offering count. If they came over more than one
        // channel, a live event could hide a lost packet, so only what two offerings share counts.
        const have = () => {
          if (run.main.size >= m.count || !run.before) return run.main.size;
          let n = 0; run.offer.forEach((k) => { if (run.before.has(k)) n++; });
          return Math.max(n, run.main.size);
        };
        if (have() < m.count) await sleep(o.graceMs);
        const damaged = this.damaged();
        if (damaged > run.damaged) {
          const n = damaged - run.damaged; run.damaged = damaged;
          return again(n + ' damaged packet(s) in this batch');
        }
        if (have() < m.count) return again('Batch short: sure of ' + have() + ' of ' + m.count + ' (' + run.offer.size + ' on all channels)');
        // The count is complete, so a jump in the record numbers is most likely a hole on the band itself.
        if (run.realGaps < 2 && !this.unbroken(run)) {
          if (run.gapTries < 1) { run.gapTries++; return again('Record numbers jump in this batch'); }
          run.realGaps++;
        }
        run.gapTries = 0;
        let saved = 0;
        for (let k = 0; k < 4 && run.recs.size && !run.done; k++) saved += await store(); // also what arrived meanwhile
        if (this.gone || run.done) return;
        // An empty batch when nothing is waiting is just the end. It is still never acknowledged.
        if (!saved && !m.count && out.range && out.range.used <= 6) return finish('empty');
        if (!saved) {
          this.log('A batch of ' + m.count + ' arrived with nothing to store. Not acknowledged. Marker: ' + (m.raw || ''));
          return finish('unsaved');
        }
        if (run.recs.size) { this.log('Packets kept arriving while saving. Not acknowledged.'); return finish('unsaved'); }
        run.offer = new Set(); run.main = new Set(); run.before = null; run.streak = 0; run.progress = Date.now();
        run.lastToken = key; run.lastAckAt = Date.now();
        if (await answer([1].concat(m.token))) { out.batches++; out.acked = word; }
        else if (!this.gone) finish('stalled');
        run.last = Date.now();
        // The token starts with the page the band has read up to.
        const c = out.range && out.range.cursor, cap = out.range && out.range.totalPages;
        if (c && cap) {
          const total = (c.write - c.trim + cap) % cap, done = (word - c.trim + cap) % cap;
          if (total && done <= total) out.part = done / total;
        }
        if (o.onProgress) o.onProgress(out);
      };
      // The end of the stream is never acknowledged; leftovers are still stored.
      run.onComplete = async () => {
        if (run.done) return;
        if (run.recs.size) await store();
        finish('complete');
      };

      try {
        const rr = await this.command(OP.getDataRange, this.p.gen === 5 ? [] : [0x00], 4000);
        if (rr && rr.status === 1) out.range = parseDataRange(rr.body);
        if (o.onRange && out.range) o.onRange(out.range);
        run.last = Date.now(); run.recs = new Map(); run.offer = new Set(); run.main = new Set(); run.seen = 0; run.progress = Date.now();
        const r = await this.command(OP.sendHistory, this.p.gen === 5 ? [] : [0x00], 5000);
        out.status = r ? STATUS[r.status] || String(r.status) : 'no reply';
        if (r && r.status !== 1 && !run.seen) finish('refused');
        while (!run.done) {
          if (this.gone) finish('dropped');
          else if (o.stopped && o.stopped()) finish('stopped');
          else if (!run.seen && Date.now() - run.last > o.firstMs) finish(out.range && out.range.used <= 6 ? 'empty' : 'withheld');
          else if (run.seen && ((!run.saving && Date.now() - run.last > o.idleMs) || Date.now() - run.progress > o.batchMs)) finish('stalled');
          else await sleep(50);
        }
        await run.chain;
        if (out.result === null) out.result = run.done;
        // Stopping is not deleting: whatever was not acknowledged stays on the band.
        if (run.done !== 'complete' && !this.gone) await this.command(OP.abortHistory, [0x00], 2000);
      } finally { this.sync = null; this.syncEnd = Date.now(); }
      if (!this.gone && !this.hrsAlive && !this.t.quiet) await this.liveOn(); // some firmware pauses live data meanwhile
      return out;
    }
    // Back on screen after a pause: a stream that is still alive shows it within seconds.
    // If not, the sync ends now and a new one starts, instead of sitting out the full wait.
    nudge(ms = 5000) {
      const run = this.sync;
      if (run && run.seen) run.last = Math.min(run.last, Date.now() - run.idleMs + ms);
    }
    damaged() { return Object.values(this.asm).reduce((a, x) => a + x.damaged, 0); }
    // Record numbers run without a gap, also from the last stored batch.
    // Only the per-second records: the optical ones (v26) come with numbers of their own.
    unbroken(run) {
      const idx = Array.from(run.recs.values()).filter((r) => r[0] === PT.history && r[1] === 18 && r.length >= 13).map((r) => u32(r, 3)).sort((a, b) => a - b);
      if (!idx.length) return true;
      if ((run.lastIndex != null && idx[0] > run.lastIndex + 1)) return false;
      return idx.every((v, i) => i === 0 || v - idx[i - 1] <= 1);
    }
  }
  const errText = (e) => ((e && e.name ? e.name + ': ' : '') + (e && (e.message || String(e)) || 'unknown error')).slice(0, 200);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const api = { GEN5, GEN4, HRS, PT, OP, META, EV, crc8, crc16modbus, crc32, u16, u32, hex,
    buildFrame, buildCommand, Reassembler, parseResponse, parseHello5, parseRealtime,
    parseEvent, parseMeta, parseDataRange, parseHrsMeasurement, parseRecord, recordKey, oxygenOf, memoryPlan, surveyor, rmssd, Band, errText, sleep };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WhoopCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
