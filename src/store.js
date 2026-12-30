// store.js: everything the app keeps on the phone (IndexedDB), the packing used
// for uploads, and window.StrapData, which the screens read.
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const C = node ? require('./core.js') : root.WhoopCore;

  // ---- packing: equal-length records, stored column by column so that slowly
  // changing fields compress well. ----
  function transpose(src, n, len) {
    const out = new Uint8Array(src.length);
    for (let i = 0; i < n; i++) for (let j = 0; j < len; j++) out[j * n + i] = src[i * len + j];
    return out;
  }
  async function pipe(bytes, stream) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  }
  function toB64(b) {
    let s = '';
    for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
    return btoa(s);
  }
  const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  // Packets of mixed length are stored one after another, each behind its length.
  function join(recs) {
    const out = new Uint8Array(recs.reduce((a, r) => a + 2 + r.length, 0));
    let o = 0; for (const r of recs) { out[o] = r.length & 255; out[o + 1] = r.length >> 8; out.set(r, o + 2); o += 2 + r.length; }
    return out;
  }
  function unjoin(b) {
    const out = [];
    for (let o = 0; o < b.length;) { const n = b[o] | (b[o + 1] << 8); out.push(b.slice(o + 2, o + 2 + n)); o += 2 + n; }
    return out;
  }
  async function pack(recs) {
    if (recs.some((r) => r.length !== recs[0].length)) {
      const j = join(recs), gz = typeof CompressionStream !== 'undefined';
      return { enc: gz ? 'seq+gz' : 'seq', len: 0, n: recs.length, data: toB64(gz ? await pipe(j, new CompressionStream('gzip')) : j) };
    }
    const len = recs[0].length, all = new Uint8Array(len * recs.length);
    recs.forEach((r, i) => all.set(r, i * len));
    const t = transpose(all, recs.length, len);
    if (typeof CompressionStream === 'undefined') return { enc: 'col', len, n: recs.length, data: toB64(t) };
    return { enc: 'col+gz', len, n: recs.length, data: toB64(await pipe(t, new CompressionStream('gzip'))) };
  }
  async function unpack(p) {
    let b = fromB64(p.data);
    if (/\+gz$/.test(p.enc)) b = await pipe(b, new DecompressionStream('gzip'));
    if (/^seq/.test(p.enc)) { const r = unjoin(b); if (r.length !== p.n) throw new Error('damaged records'); return r; }
    if (b.length !== p.len * p.n) throw new Error('damaged records');
    const rows = transpose(b, p.len, p.n);
    return Array.from({ length: p.n }, (_, i) => rows.slice(i * p.len, (i + 1) * p.len));
  }

  // ---- merging: decoded records + live sessions -> plain series for the screens ----
  function merge(records, sessions, from, to) {
    const out = { hr: [], rr: [], motion: [], accel: [], temp: [], steps: [], sleep: [], activity: [], quality: [], spo2: [], oxygen: [] };
    const seen = new Set(), secs = new Set(), rows = [];
    for (const raw of records) {
      const r = C.parseRecord(raw);
      if (!r || !r.ok || r.version !== 18 || r.t < from || r.t > to) continue;
      const k = C.recordKey(raw);
      if (seen.has(k)) continue;
      seen.add(k); rows.push(r);
    }
    rows.sort((a, b) => a.t - b.t || a.index - b.index);
    let lastBeat = -Infinity;
    for (const r of rows) {
      const t = r.t;
      secs.add(Math.floor(t / 1000));
      if (r.hr) out.hr.push([t, r.hr]);
      // A record covers one second, so two beats that follow each other sit in records
      // that lie less than their interval plus one second apart. Further means a missed beat.
      r.rr.forEach((v, i) => out.rr.push([t, v, r.chain[i] && (i > 0 || t - lastBeat < v + 1050) ? 1 : 0]));
      if (r.cut) lastBeat = -Infinity; else if (r.rr.length) lastBeat = t;
      if (r.motion != null) out.motion.push([t, r.motion]);
      if (r.accel) out.accel.push([t].concat(r.accel));
      if (r.skinTemp != null) out.temp.push([t, r.skinTemp]);
      if (r.quality != null) out.quality.push([t, r.quality]);
      if (r.spo2Raw) out.spo2.push([t, r.spo2Raw]); // raw byte, status codes included; 0 means none
      out.steps.push([t, r.steps]); out.sleep.push([t, r.sleep]);
      if (r.activity != null) out.activity.push([t, r.activity]);
    }
    out.oxygen = C.oxygenOf(out.spo2); // one % per window
    // The same seconds may also have been recorded live: the band's copy wins.
    const covered = (t) => { const s = Math.floor(t / 1000); for (let d = -2; d <= 2; d++) if (secs.has(s + d)) return true; return false; };
    for (const s of sessions) {
      if (s.source === 'demo' || s.end < from || s.start > to) continue;
      let cut = false;
      for (const x of s.hr) if (x[0] >= from && x[0] <= to && x[1] > 0 && !covered(x[0])) out.hr.push([x[0], x[1]]);
      for (const x of s.rr) {
        if (x[0] < from || x[0] > to) continue;
        if (covered(x[0])) { cut = true; continue; }
        out.rr.push([x[0], x[1], cut ? 0 : x[2] ? 1 : 0]); cut = false;
      }
    }
    out.hr.sort((a, b) => a[0] - b[0]); out.rr.sort((a, b) => a[0] - b[0]);
    return out;
  }
  if (node) { module.exports = { pack, unpack, merge }; return; }

  // ---- IndexedDB ----
  let dbp = null;
  function open() {
    if (!dbp) dbp = new Promise((ok, no) => {
      const q = indexedDB.open('strap', 1);
      q.onupgradeneeded = () => {
        const b = q.result.createObjectStore('blocks', { keyPath: 'id' });
        b.createIndex('t1', 't1'); b.createIndex('up', 'up');
        q.result.createObjectStore('sessions', { keyPath: 'id' });
      };
      q.onsuccess = () => { q.result.onclose = () => (dbp = null); ok(q.result); };
      q.onerror = () => { dbp = null; no(q.error); };
    });
    return dbp;
  }
  // Resolves only once the transaction is committed. iOS can kill the database
  // connection while the app is in the background, so a failure reopens it, twice at most.
  // It can also freeze a transaction that then never ends: give up on it after a while.
  // (Saving the same block or session twice is harmless.)
  const limit = (ms, p) => { let k; return Promise.race([p, new Promise((_, no) => { k = setTimeout(() => no(new Error('storage did not answer')), ms); })]).finally(() => clearTimeout(k)); };
  async function tx(store, mode, fn, tries = 0) {
    try {
      const db = await limit(10000, open());
      return await limit(fn.long ? 600000 : mode === 'readwrite' ? 10000 : 30000, new Promise((ok, no) => {
        const t = mode === 'readwrite' ? db.transaction(store, mode, { durability: 'strict' }) : db.transaction(store, mode);
        let res;
        fn(t.objectStore(store), (v) => (res = v));
        t.oncomplete = () => ok(res);
        t.onabort = t.onerror = (ev) => no(t.error || (ev.target && ev.target.error) || new Error('storage failed'));
      }));
    } catch (e) {
      if (e.name === 'QuotaExceededError') throw e;
      const was = dbp; dbp = null;
      if (was) was.then((db) => db.close()).catch(() => {}); // a dead connection must not hold up the next one
      // Up to iOS 18 at least, WebKit can't open the database again on this page once it has lost
      // it (WebKit bug 277615): only loading the page again helps. The page decides (index.html).
      if (tries > 1) { root.dispatchEvent(new CustomEvent('strap:storage-failed', { detail: e })); throw e; }
      if (tries) await C.sleep(500);
      return tx(store, mode, fn, tries + 1);
    }
  }
  const all = (store, index, range, limit) => tx(store, 'readonly', (s, ret) => {
    const q = (index ? s.index(index) : s).getAll(range, limit); q.onsuccess = () => ret(q.result);
  });
  // The same packets always get the same id, and different ones never do.
  async function contentId(recs) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', join(recs)));
    return 'b' + Array.from(h.slice(0, 16), (x) => x.toString(16).padStart(2, '0')).join('');
  }
  const split = (b) => { let o = 0; return Array.from(b.lens, (n) => b.data.slice(o, (o += n))); };
  // Tell the screens what was added: at most once a minute, or now with flush().
  let pend = null, timer = null;
  function changed(from, to) {
    if (!(from > 0)) return;
    pend = pend ? { from: Math.min(pend.from, from), to: Math.max(pend.to, to) } : { from, to };
    if (!timer) timer = setTimeout(flush, 60000);
  }
  function flush() {
    clearTimeout(timer); timer = null;
    if (!pend) return;
    const detail = pend; pend = null;
    root.dispatchEvent(new CustomEvent('strap:data', { detail }));
  }

  const Store = {
    async saveRecords(recs, up) {
      const times = recs.filter((r) => r[0] === 0x2f && r.length >= 13).map((r) => C.u32(r, 7)).filter((t) => t > 1577836800 && t < 4102444800);
      const data = new Uint8Array(recs.reduce((a, r) => a + r.length, 0));
      let o = 0; recs.forEach((r) => { data.set(r, o); o += r.length; });
      const t0 = times.length ? times.reduce((a, b) => Math.min(a, b)) : 0, t1 = times.length ? times.reduce((a, b) => Math.max(a, b)) : 0;
      const b = { id: await contentId(recs),
        t0, t1, n: recs.length, lens: Uint16Array.from(recs, (r) => r.length), data, up: up ? 1 : 0 };
      await tx('blocks', 'readwrite', (s) => s.put(b));
      // Read it back: only what is really there counts as stored.
      const back = await tx('blocks', 'readonly', (s, ret) => { const q = s.get(b.id); q.onsuccess = () => ret(q.result); });
      if (!back || back.n !== recs.length || back.data.length !== data.length || C.crc32(back.data) !== C.crc32(data)) throw new Error('the phone did not keep the data');
      changed(t0 * 1000, t1 * 1000);
      return b;
    },
    async records(from, to) { // ms
      const a = Math.floor(from / 1000), b = Math.ceil(to / 1000);
      const blocks = await all('blocks', 't1', IDBKeyRange.bound(a, b + 86400));
      return [].concat(...blocks.filter((x) => x.t0 <= b).map(split));
    },
    async unsent(limit) { return all('blocks', 'up', IDBKeyRange.only(0), limit); },
    async markSent(blocks) { await tx('blocks', 'readwrite', (s) => blocks.forEach((b) => s.put(Object.assign(b, { up: 1 })))); },
    async count() { return tx('blocks', 'readonly', (s, ret) => { const q = s.count(); q.onsuccess = () => ret(q.result); }); },
    async each(fn) { // every stored packet, one block in memory at a time
      const walk = (s, ret) => {
        const q = s.openCursor();
        q.onsuccess = () => { if (!q.result) return ret(true); split(q.result.value).forEach(fn); q.result.continue(); };
      };
      walk.long = true;
      return tx('blocks', 'readonly', walk);
    },
    async newest() { // unix seconds of the latest stored record
      return tx('blocks', 'readonly', (s, ret) => { const q = s.index('t1').openCursor(null, 'prev'); q.onsuccess = () => ret(q.result ? q.result.value.t1 : 0); });
    },
    split,
    async sessions() { return (await all('sessions')).sort((a, b) => b.id - a.id); },
    async saveSession(s) { await tx('sessions', 'readwrite', (st) => st.put(s)); },
    pack, unpack, fromB64,
    async sha256(b) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), (x) => x.toString(16).padStart(2, '0')).join(''); },
  };
  root.StrapStore = Store;

  // The screens' only way in. Times in ms. For long spans, ask day by day.
  root.StrapData = {
    async range(from, to) {
      const [r, s] = await Promise.all([Store.records(from, to), Store.sessions()]);
      return merge(r, s, from, to);
    },
    async extent() {
      const first = await tx('blocks', 'readonly', (s, ret) => { const q = s.index('t1').openCursor(IDBKeyRange.lowerBound(1)); q.onsuccess = () => ret(q.result ? q.result.value.t0 * 1000 : null); });
      const last = await Store.newest(), ss = (await Store.sessions()).filter((x) => x.source !== 'demo');
      const lo = ss.map((x) => x.start).concat(first ? [first] : []), hi = ss.map((x) => x.end).concat(last ? [last * 1000] : []);
      return lo.length ? { from: Math.min(...lo), to: Math.max(...hi) } : null;
    },
  };
  Store.changed = changed; Store.flush = flush;
})(typeof window !== 'undefined' ? window : globalThis);
