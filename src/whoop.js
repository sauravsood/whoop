// whoop.js: reads the data export from WHOOP's own app (More > App Settings >
// Data Export: a zip of CSV files) and keeps it on the phone as WHOOP's values,
// apart from anything the band recorded for us. window.StrapWhoop is what the
// screens read. The real export never goes into this repository.
//
// Format, from public descriptions of the export (docs/whoop-export.md):
// physiological_cycles.csv, sleeps.csv, workouts.csv, journal_entries.csv.
// Times are local wall-clock "YYYY-MM-DD HH:MM:SS" and each row names its zone
// in "Cycle timezone" ("UTC+05:30"). Durations are minutes. Booleans true/false.
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const MIN = 60000;

  // ---------- zip ----------
  // Only what an export zip needs: stored or deflated entries, read from the
  // central directory so sizes are always known.
  async function inflate(bytes) {
    const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  async function unzip(buf) {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let e = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('This is not a zip file.');
    let n = v.getUint16(e + 10, true), p = v.getUint32(e + 16, true);
    const out = {}, dec = new TextDecoder();
    while (n-- > 0) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('The zip file is damaged.');
      const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true),
        xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
      const name = dec.decode(b.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + xl + cl;
      if (name.endsWith('/') || /(^|\/)(__MACOSX|\._)/.test(name)) continue;
      const start = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true), raw = b.subarray(start, start + csize);
      if (method === 0) out[name] = raw;
      else if (method === 8) out[name] = await inflate(raw);
      else throw new Error('The zip uses a packing this app can\'t open (' + method + ').');
    }
    return out;
  }

  // ---------- CSV ----------
  function csv(text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows.filter((r) => r.some((x) => x.trim() !== ''));
  }

  // ---------- values ----------
  // Header names are compared without case, accents or spacing, so a re-saved
  // file or a slightly renamed column still matches.
  const norm = (h) => h.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9%]+/g, '');
  const zone = (s) => {
    const m = /^(?:UTC|GMT)?\s*(?:([+-])(\d{1,2}):?(\d{2})?|Z)?$/i.exec(String(s || '').trim()); // 'UTCZ' is in real exports
    if (!m) return null;
    return m[1] ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0)) : 0;
  };
  // A wall-clock time plus its zone, kept both ways: t (ms since 1970) for
  // ordering and lengths, and the local text for the day it belongs to.
  function when(s, tz) {
    const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?(?:\.\d+)?\s*(Z|[+-]\d\d:?\d\d)?$/.exec(String(s || '').trim());
    if (!m) return null;
    const own = m[7] ? zone(m[7]) : tz;
    const wall = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    // No zone given anywhere: the phone's own zone is the best guess.
    return { t: own == null ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime() : wall - own * MIN, wall };
  }
  const num = (s) => { const x = String(s == null ? '' : s).trim().replace(/%$/, ''); if (x === '') return null; const v = Number(x); return Number.isFinite(v) ? v : null; };
  const bool = (s) => { const x = String(s || '').trim().toLowerCase(); return x === 'true' || x === 'yes' || x === '1' ? true : x === 'false' || x === 'no' || x === '0' ? false : null; };
  const dayOfWall = (wall) => new Date(wall).toISOString().slice(0, 10);

  // Our name, then the export's column. Field types: n number, t time, b yes/no, s text.
  // A 1 after the type: only some exports have it (GPS activities), so not missing.
  const SLEEP = [['onset', 'Sleep onset', 't'], ['wake', 'Wake onset', 't'], ['perf', 'Sleep performance %', 'n'], ['resp', 'Respiratory rate (rpm)', 'n'],
    ['asleep', 'Asleep duration (min)', 'n'], ['inBed', 'In bed duration (min)', 'n'], ['light', 'Light sleep duration (min)', 'n'], ['deep', 'Deep (SWS) duration (min)', 'n'],
    ['rem', 'REM duration (min)', 'n'], ['awake', 'Awake duration (min)', 'n'], ['need', 'Sleep need (min)', 'n'], ['debt', 'Sleep debt (min)', 'n'],
    ['eff', 'Sleep efficiency %', 'n'], ['cons', 'Sleep consistency %', 'n']];
  const CYCLE = [['start', 'Cycle start time', 't'], ['end', 'Cycle end time', 't']];
  const KINDS = {
    cycle: { file: 'physiological_cycles', marker: 'Recovery score %', cols: CYCLE.concat([['rec', 'Recovery score %', 'n'], ['rhr', 'Resting heart rate (bpm)', 'n'],
      ['hrv', 'Heart rate variability (ms)', 'n'], ['temp', 'Skin temp (celsius)', 'n'], ['spo2', 'Blood oxygen %', 'n'], ['strain', 'Day Strain', 'n'],
      ['kcal', 'Energy burned (cal)', 'n'], ['maxHr', 'Max HR (bpm)', 'n'], ['avgHr', 'Average HR (bpm)', 'n']], SLEEP) },
    sleep: { file: 'sleeps', marker: 'Nap', cols: CYCLE.concat(SLEEP, [['nap', 'Nap', 'b']]) },
    workout: { file: 'workouts', marker: 'Workout start time', cols: CYCLE.concat([['wStart', 'Workout start time', 't'], ['wEnd', 'Workout end time', 't'],
      ['dur', 'Duration (min)', 'n'], ['name', 'Activity name', 's'], ['strain', 'Activity Strain', 'n'], ['kcal', 'Energy burned (cal)', 'n'],
      ['maxHr', 'Max HR (bpm)', 'n'], ['avgHr', 'Average HR (bpm)', 'n'], ['z1', 'HR Zone 1 %', 'n'], ['z2', 'HR Zone 2 %', 'n'], ['z3', 'HR Zone 3 %', 'n'],
      ['z4', 'HR Zone 4 %', 'n'], ['z5', 'HR Zone 5 %', 'n'], ['gps', 'GPS enabled', 'b'], ['dist', 'Distance (meters)', 'n', 1], ['altGain', 'Altitude gain (meters)', 'n', 1],
      ['altChange', 'Altitude change (meters)', 'n', 1]]) },
    journal: { file: 'journal_entries', marker: 'Question text', cols: CYCLE.concat([['q', 'Question text', 's'], ['yes', 'Answered yes', 'b'], ['notes', 'Notes', 's']]) },
  };

  // Which kind a table is: by the column only that file has, else by file name.
  function kindOf(name, header) {
    const h = header.map(norm);
    for (const k of Object.keys(KINDS)) if (h.includes(norm(KINDS[k].marker))) return k;
    const base = String(name || '').toLowerCase().replace(/^.*\//, '').replace(/\.csv$/, '');
    for (const k of Object.keys(KINDS)) if (base === KINDS[k].file) return k;
    return null;
  }

  // The app's day for a row: the morning it belongs to. WHOOP's cycle runs
  // from falling asleep to falling asleep, so the day is the wake-up date.
  function dayFor(r) {
    const w = r.wake || r.wEnd || null;
    if (w) return dayOfWall(w.wall);
    if (r.start) return dayOfWall(r.start.wall + 12 * 60 * MIN);
    return null;
  }

  // One table of text rows into plain records. Problems are counted, never thrown
  // for a single row, and no cell value ever goes into a message.
  function readTable(kind, rows) {
    const spec = KINDS[kind], head = rows[0].map(norm), tzCol = head.indexOf(norm('Cycle timezone'));
    const idx = spec.cols.map((c) => head.indexOf(norm(c[1])));
    const missing = spec.cols.filter((c, i) => idx[i] < 0 && !c[3]).map((c) => c[1]);
    // Columns WHOOP may add later: named so they get a place, never dropped without saying.
    const known = new Set(spec.cols.map((c) => norm(c[1])).concat([norm('Cycle timezone')], kind === 'journal' ? [] : SLEEP.concat(KINDS.cycle.cols).map((c) => norm(c[1])))), extra = rows[0].filter((h, i) => String(h).trim() && !known.has(head[i]));
    const out = [], bad = { rows: 0, why: {} };
    const fail = (why) => { bad.rows++; bad.why[why] = (bad.why[why] || 0) + 1; };
    for (const row of rows.slice(1)) {
      const tz = tzCol >= 0 ? zone(row[tzCol]) : null;
      if (tzCol >= 0 && String(row[tzCol] || '').trim() && tz == null) { fail('time zone not understood'); continue; }
      const r = { kind, tz };
      spec.cols.forEach((c, i) => {
        const raw = idx[i] < 0 ? '' : row[idx[i]];
        r[c[0]] = c[2] === 'n' ? num(raw) : c[2] === 'b' ? bool(raw) : c[2] === 't' ? when(raw, tz) : (String(raw || '').trim() || null);
      });
      const first = kind === 'workout' ? r.wStart : kind === 'sleep' ? r.onset : r.start;
      if (!first || first.t == null) { fail(kind === 'workout' ? 'no start time' : kind === 'sleep' ? 'no sleep onset' : 'no cycle start'); continue; }
      if (kind === 'journal' && !r.q) { fail('no question'); continue; }
      r.day = dayFor(r);
      r.key = kind === 'journal' ? r.start.t + '|' + r.q : String(first.t);
      out.push(flat(r));
    }
    return { rows: out, missing, extra, bad };
  }
  // Times become ms numbers (UTC); the local text is not needed once day is known.
  function flat(r) {
    const o = {};
    for (const k of Object.keys(r)) { const v = r[k]; if (v == null) continue; o[k] = v && typeof v === 'object' && 'wall' in v ? v.t : v; }
    if (o.notes) o.notes = o.notes.slice(0, 500);
    return o;
  }

  // Files in, records out: a zip, several CSVs, or a mix. Each file is
  // { name, bytes } (Uint8Array).
  async function readExport(files) {
    const tables = [], seen = [], notes = [];
    const add = (name, bytes) => {
      const text = new TextDecoder('utf-8').decode(bytes), rows = csv(text);
      if (!rows.length) { notes.push(base(name) + ' is empty.'); return; }
      const kind = kindOf(name, rows[0]);
      if (!kind) { notes.push(base(name) + ' is not a WHOOP table this app knows; skipped.'); return; }
      const t = readTable(kind, rows); t.kind = kind; t.name = base(name); tables.push(t); seen.push(kind);
      if (t.missing.length) notes.push(t.name + ': columns not found: ' + t.missing.join(', ') + '.');
      if (t.extra.length) notes.push(t.name + ': new columns this app doesn\'t read yet: ' + t.extra.map((h) => String(h).slice(0, 60)).join(', ') + '.');
      if (t.bad.rows) notes.push(t.name + ': ' + t.bad.rows + ' row(s) skipped (' + Object.entries(t.bad.why).map((e) => e[0] + ' ' + e[1]).join(', ') + ').');
    };
    for (const f of files) {
      const b = f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes);
      if (/\.json$/i.test(f.name || '') || b[0] === 0x7b) { snapshotFrom(f.name, b, tables, notes); continue; }
      if (b[0] === 0x50 && b[1] === 0x4b) { const inner = await unzip(b); for (const n of Object.keys(inner)) if (/\.csv$/i.test(n)) add(n, inner[n]); }
      else add(f.name, b);
    }
    if (!tables.length) throw new Error('No WHOOP tables found. Pick the zip from WHOOP\'s export email, or its CSV files.');
    // The same row twice (two copies of a file): the last one wins.
    const records = {}, cycleDay = {};
    for (const t of tables) for (const r of t.rows) { records[r.kind + ':' + r.key] = r; if (r.kind === 'cycle' && r.day) cycleDay[r.start] = r.day; }
    // Journal answers belong to the day of the cycle they were given in.
    for (const r of Object.values(records)) if (r.kind === 'journal' && cycleDay[r.start]) r.day = cycleDay[r.start];
    return { records: Object.values(records), tables: tables.map((t) => ({ name: t.name, kind: t.kind, rows: t.rows.length, skipped: t.bad.rows })), notes };
  }
  const base = (n) => String(n || 'file').replace(/^.*\//, '');
  // WHOOP's own totals and records as shown in its app on one date (profile,
  // year in review, Healthspan): { kind: 'snapshot', key: 'YYYY-MM-DD', ... }.
  // Not days, so they never mix with daily values.
  function snapshotFrom(name, bytes, tables, notes) {
    let o; try { o = JSON.parse(new TextDecoder().decode(bytes)); } catch (e) { notes.push(base(name) + ' is not readable JSON; skipped.'); return; }
    // or WHOOP's weekly ages and paces read off its Healthspan graphs: { kind: 'healthspan', key, weeks: [{ day, age, pace }] }
    if (o && o.kind === 'healthspan' && /^\d{4}-\d\d-\d\d$/.test(o.key || '') && Array.isArray(o.weeks)) { o.day = o.key; o.weeks = o.weeks.filter((w) => w && /^\d{4}-\d\d-\d\d$/.test(w.day || '') && (typeof w.age === 'number' || typeof w.pace === 'number')); tables.push({ name: base(name), kind: 'healthspan', rows: [o], bad: { rows: 0, why: {} }, missing: [] }); return; }
    // or numbers read off WHOOP's Trend View screens, for metrics its export leaves out (steps, volume load, weight,
    // stress, personal records): { kind: 'trends', key, range: [from, to], metrics: { name: { avg, prior, blocks, ... } }, records: [[name, value, unit]] }
    if (o && o.kind === 'trends' && /^\d{4}-\d\d-\d\d$/.test(o.key || '') && o.metrics && typeof o.metrics === 'object') { o.day = o.key; tables.push({ name: base(name), kind: 'trends', rows: [o], bad: { rows: 0, why: {} }, missing: [] }); return; }
    if (!o || o.kind !== 'snapshot' || !/^\d{4}-\d\d-\d\d$/.test(o.key || '')) { notes.push(base(name) + ' is not a WHOOP snapshot; skipped.'); return; }
    o.day = o.key; tables.push({ name: base(name), kind: 'snapshot', rows: [o], bad: { rows: 0, why: {} }, missing: [] });
  }

  // ---------- merging ----------
  // Stored as { 'kind:key': record }. A repeat import of the same export
  // changes nothing; a newer export updates rows WHOOP has re-scored.
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function merge(store, records) {
    const c = { added: 0, changed: 0, same: 0 }, days = new Set();
    for (const r of records) {
      const id = r.kind + ':' + r.key, old = store[id];
      if (!old) c.added++; else if (same(old, r)) { c.same++; continue; } else c.changed++;
      store[id] = r; if (r.day) days.add(r.day);
    }
    c.days = Array.from(days).sort();
    return c;
  }

  // ---------- views for the screens ----------
  function index(store) {
    const by = {};
    for (const r of Object.values(store)) {
      if (!r.day || r.kind === 'snapshot' || r.kind === 'healthspan' || r.kind === 'trends' || /^api_/.test(r.kind)) continue; // API rows are shown on their own (linkReport)
      const d = by[r.day] || (by[r.day] = { day: r.day, cycle: null, sleeps: [], workouts: [], journal: [] });
      if (r.kind === 'cycle') { if (!d.cycle || r.start > d.cycle.start) d.cycle = r; }
      else if (r.kind === 'sleep') d.sleeps.push(r);
      else if (r.kind === 'workout') d.workouts.push(r);
      else if (r.kind === 'journal') d.journal.push(r);
    }
    for (const d of Object.values(by)) { d.sleeps.sort((a, b) => a.onset - b.onset); d.workouts.sort((a, b) => a.wStart - b.wStart); }
    return by;
  }
  function summary(store) {
    const all = Object.values(store), c = { cycle: 0, sleep: 0, workout: 0, journal: 0, snapshot: 0, badges: 0, healthspan: 0, trends: 0 };
    let from = null, to = null;
    for (const r of all) { if (/^api_/.test(r.kind)) continue; c[r.kind] = (c[r.kind] || 0) + 1; if (r.day && r.kind !== 'snapshot' && r.kind !== 'badges' && r.kind !== 'healthspan' && r.kind !== 'trends') { if (!from || r.day < from) from = r.day; if (!to || r.day > to) to = r.day; } }
    return { counts: c, from, to };
  }

  // ---------- WHOOP's days in this app's own shape ----------
  // For trends, the monthly report, highlights and streaks: one day object like
  // analyzeDay's, marked from: 'whoop'. Never given to finalize, so it can't set
  // this app's baselines. Fields WHOOP doesn't export stay empty.
  const band = (v) => (v == null ? null : v >= 67 ? 'good' : v >= 34 ? 'mid' : 'low');
  const addDays = (key, n) => new Date(Date.UTC(+key.slice(0, 4), key.slice(5, 7) - 1, +key.slice(8, 10)) + n * 864e5).toISOString().slice(0, 10);
  function toAppDay(w) {
    const y = w.cycle || {}, s = w.sleeps.find((x) => !x.nap) || {};
    const d = { day: w.day, from: 'whoop', hrMin: 1440, vitals: {}, recovery: y.rec == null ? null : y.rec, band: band(y.rec), strain: y.strain == null ? null : y.strain,
      sleepPct: s.perf != null ? s.perf : y.perf != null ? y.perf : null, consistency: s.cons != null ? s.cons : null, efficiency: s.asleep != null && s.inBed ? (100 * s.asleep) / s.inBed : s.eff != null ? s.eff : null,
      inBed: s.inBed != null ? s.inBed : null, hoursPct: s.asleep != null && s.need ? Math.min(100, Math.round((100 * s.asleep) / s.need)) : null,
      kcal: y.kcal != null ? y.kcal : null, max: y.maxHr != null ? y.maxHr : null, avgHr: y.avgHr != null ? y.avgHr : null, steps: null, need: { total: s.need || 456, base: s.need || 456, debt: s.debt || 0, extra: 0, nap: 0 } };
    if (s.onset != null || y.hrv != null) d.sleep = { bed: s.onset, wake: s.wake, hrv: y.hrv, rhr: y.rhr, resp: s.resp != null ? s.resp : y.resp, temp: y.temp, spo2: y.spo2, asleep: s.asleep != null ? s.asleep : y.asleep,
      min: s.asleep != null ? { w: s.awake || 0, l: s.light || 0, d: s.deep || 0, r: s.rem || 0 } : null, how: 'whoop', tz: s.tz != null ? s.tz : w.cycle && w.cycle.tz };
    d.naps = w.sleeps.filter((x) => x.nap).map((x) => ({ start: x.onset, end: x.wake }));
    d.workouts = w.workouts.map((x) => ({ type: x.name || 'Activity', start: x.wStart, end: x.wEnd, strain: x.strain, kcal: x.kcal, from: 'whoop',
      zones: [1, 2, 3, 4, 5].map((z) => (x.dur && x['z' + z] != null ? (x.dur * x['z' + z]) / 100 : 0)), dur: x.dur }));
    // Zone minutes of the day, from its activities only, as this app counts them too.
    d.zones = d.workouts.reduce((t, x) => t.map((v, i) => v + x.zones[i]), [0, 0, 0, 0, 0]);
    return d;
  }
  // WHOOP asks about yesterday on waking and files the answer with that morning's
  // cycle. This app files a habit on the day it happened and compares it with the
  // next morning, so an answer moves to the day before. Keys are 'whoop:' + question.
  function journalOf(index) {
    const out = {};
    for (const w of Object.values(index)) for (const j of w.journal) {
      if (j.yes == null) continue;
      const k = addDays(w.day, -1), e = out[k] || (out[k] = { answers: {}, from: 'whoop' }); e.answers['whoop:' + j.q] = j.yes;
    }
    return out;
  }
  const questionsOf = (index) => Array.from(new Set([].concat(...Object.values(index).map((w) => w.journal.map((j) => j.q))))).sort().map((q) => ['whoop:' + q, q]);

  const api = { toAppDay, journalOf, questionsOf, unzip, csv, zone, when, readExport, merge, index, summary, KINDS, norm, dayFor };
  if (node) { module.exports = api; return; }

  // ---------- on the phone ----------
  // Kept in IndexedDB ('strap-whoop'), apart from the band's own database.
  const DBNAME = 'strap-whoop', KEYSTORE = 'strap.cloud.key';
  let store = {}, byDay = {}, loaded = null, appDays = null, jmap = null, qs = null;
  function idb() {
    return new Promise((ok, no) => {
      const q = indexedDB.open(DBNAME, 1);
      q.onupgradeneeded = () => q.result.createObjectStore('kv');
      q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error);
    });
  }
  async function kv(mode, fn) {
    const db = await idb();
    try {
      return await new Promise((ok, no) => {
        const tx = db.transaction('kv', mode), s = tx.objectStore('kv'), r = fn(s);
        tx.oncomplete = () => ok(r && r.result); tx.onerror = () => no(tx.error); tx.onabort = () => no(tx.error || new Error('aborted'));
      });
    } finally { db.close(); }
  }
  const reindex = () => { byDay = index(store); appDays = null; jmap = null; qs = null; };
  const load = () => loaded || (loaded = kv('readonly', (s) => s.get('rows')).then((v) => { store = v || {}; reindex(); }).catch((e) => { loaded = null; console.error('whoop load', e); })); // asked again next time
  // What could not be read must not be written over with less.
  async function save() { if (!loaded) throw new Error('storage could not be read'); await kv('readwrite', (s) => s.put(store, 'rows')); reindex(); }
  const tell = (days) => { try { root.dispatchEvent(new CustomEvent('strap:whoop', { detail: { days } })); } catch (e) {} };

  // Import picked files: read everything first, store only if all of it was read.
  async function importFiles(fileList) {
    await load();
    const files = [];
    for (const f of Array.from(fileList)) files.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    const got = await readExport(files);
    const before = JSON.stringify(store).length;
    const c = merge(store, got.records);
    try { await save(); } catch (e) { loaded = null; await load(); throw new Error('The phone refused to store it (' + (e && e.name || 'error') + '). Nothing was changed.'); }
    tell(c.days);
    upload().catch(() => {});
    return Object.assign(c, { tables: got.tables, notes: got.notes, bytes: JSON.stringify(store).length - before });
  }

  // ---------- cloud copy ----------
  // Rows go to /api/whoop in batches; the phone remembers which ids are in the
  // cloud, so a repeat sends nothing. A new phone gets them back from there.
  const SENT = 'strap.whoop.sent.v1';
  const key = () => { try { return localStorage.getItem(KEYSTORE) || ''; } catch (e) { return ''; } };
  let uploading = null;
  function upload() {
    if (uploading) return uploading;
    uploading = (async () => {
      const k = key(); if (!k || location.protocol !== 'https:') return { sent: 0, waiting: true };
      await load();
      let sent = {}; try { sent = JSON.parse(localStorage.getItem(SENT)) || {}; } catch (e) {}
      const todo = Object.keys(store).filter((id) => !/^api_/.test(store[id].kind) && sent[id] !== hash(store[id])); // API rows live in the cloud first
      let n = 0;
      for (let i = 0; i < todo.length; i += 200) {
        const part = todo.slice(i, i + 200), rows = part.map((id) => ({ kind: store[id].kind, key: store[id].key, day: store[id].day || '', data: store[id] }));
        const r = await fetch('/api/whoop', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + k }, body: JSON.stringify({ rows }) });
        if (!r.ok) throw new Error('upload ' + r.status);
        part.forEach((id) => { sent[id] = hash(store[id]); }); n += part.length;
        try { localStorage.setItem(SENT, JSON.stringify(sent)); } catch (e) {}
      }
      return { sent: n };
    })().finally(() => { uploading = null; });
    return uploading;
  }
  // Short fingerprint of a row, to know whether the cloud has this version.
  function hash(o) { const s = JSON.stringify(o); let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  async function restore() {
    const k = key(); if (!k || location.protocol !== 'https:') return;
    await load();
    const got = []; let after = '';
    for (let guard = 0; guard < 200; guard++) {
      const r = await fetch('/api/whoop?after=' + encodeURIComponent(after), { headers: { authorization: 'Bearer ' + k } });
      if (!r.ok) { try { root.dispatchEvent(new CustomEvent('strap:log', { detail: 'WHOOP history from the cloud: refused (' + r.status + ') after ' + got.length + ' rows.' })); } catch (e) {} return; }
      const j = await r.json(); (j.rows || []).forEach((x) => got.push(x.data)); if (!j.next) break; after = j.next;
    }
    const fresh = got.filter((x) => x && x.kind && x.key && !store[x.kind + ':' + x.key]);
    const per = (a) => { const c = {}; a.forEach((x) => { if (x && x.kind) c[x.kind] = (c[x.kind] || 0) + 1; }); return Object.keys(c).sort().map((q) => q + ' ' + c[q]).join(', ') || 'none'; };
    const say = (m) => { try { root.dispatchEvent(new CustomEvent('strap:log', { detail: m })); } catch (e) {} };
    say('WHOOP history from the cloud: ' + got.length + ' rows (' + per(got) + '), ' + fresh.length + ' new on this phone.');
    if (!fresh.length) { say('WHOOP history on this phone: ' + per(Object.values(store)) + ', ' + Object.keys(byDay).length + ' days.'); return; }
    const c = merge(store, fresh); await save();
    let sent = {}; try { sent = JSON.parse(localStorage.getItem(SENT)) || {}; } catch (e) {}
    fresh.forEach((x) => { sent[x.kind + ':' + x.key] = hash(store[x.kind + ':' + x.key]); }); try { localStorage.setItem(SENT, JSON.stringify(sent)); } catch (e) {}
    tell(c.days);
    say('WHOOP history on this phone: ' + per(Object.values(store)) + ', ' + Object.keys(byDay).length + ' days.');
  }

  // ---------- one-off fetch from WHOOP's developer API ----------
  // The sign-in goes through WHOOP's own page and comes back to /#whooplink; then each
  // record type is fetched in the cloud, page by page, and copied here by restore().
  const LINK_TYPES = ['workout', 'sleep', 'recovery', 'cycle', 'profile', 'body'];
  let link = { phase: '', text: '' };
  const linkSay = (phase, text) => { link = { phase, text }; tell([]); };
  const post = async (body) => {
    const r = await fetch('/api/whoop-link', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key() }, body: JSON.stringify(body) });
    let j = {}; try { j = await r.json(); } catch (e) {} j.status = r.status; return j;
  };
  async function linkStart() {
    if (!key()) return linkSay('error', 'This phone isn\'t linked to the app\'s cloud yet.');
    const j = await post({ action: 'start' });
    if (j.url) { location.href = j.url; return; }
    linkSay('error', j.error === 'keys missing' ? 'The WHOOP Client ID and Secret aren\'t in Cloudflare yet (step 4 of the guide).' : 'Couldn\'t start (' + (j.error || j.status) + ').');
  }
  async function linkPull() {
    const say = (m) => { try { root.dispatchEvent(new CustomEvent('strap:log', { detail: m })); } catch (e) {} };
    const got = {};
    for (const type of LINK_TYPES) {
      let next = null, tries = 0;
      do {
        linkSay('busy', 'Fetching ' + type + ' from WHOOP… ' + (got[type] || 0));
        const j = await post({ action: 'pull', type, next });
        if (j.status === 409) return linkSay('error', 'The WHOOP sign-in has expired or wasn\'t finished. Press Connect again.');
        if (j.error) { say('WHOOP API: ' + type + ' failed (' + j.error + ').'); if (++tries > 3) break; await new Promise((f) => setTimeout(f, 3000)); continue; }
        got[type] = (got[type] || 0) + (j.saved || 0);
        if (j.wait) { await new Promise((f) => setTimeout(f, 15000)); continue; }
        next = j.next;
      } while (next);
    }
    await post({ action: 'done' });
    await restore().catch(() => {});
    const rep = linkReport();
    say('WHOOP API fetch: ' + LINK_TYPES.map((t) => t + ' ' + (got[t] || 0)).join(', ') + '. Activity types: ' + rep.sports.map((x) => x[0] + ' ' + x[1]).join(', ') + '. Recovery-type sessions with dates: ' + rep.recovery + '.');
    linkSay('done', 'Fetched from WHOOP: ' + LINK_TYPES.map((t) => (got[t] || 0) + ' ' + t).join(', ') + '.');
  }
  const RECOVERY_RE = /sauna|steam|cold|ice ?bath|plunge|stretch|meditat|massage|recovery|breath|compression|percussive|yoga ?nidra/i;
  // What the API gave, by kind and by activity name: the answer to "are the recovery sessions there?"
  function linkReport() {
    const kinds = {}, sp = {}, rec = []; let first = null, last = null;
    for (const r of Object.values(store)) {
      if (!/^api_/.test(r.kind)) continue; kinds[r.kind.slice(4)] = (kinds[r.kind.slice(4)] || 0) + 1;
      if (r.kind !== 'api_workout' || !r.raw) continue;
      const n = String(r.raw.sport_name || r.raw.sport_id || 'unknown'); sp[n] = (sp[n] || 0) + 1;
      if (r.day && (!first || r.day < first)) first = r.day; if (r.day && (!last || r.day > last)) last = r.day;
      if (RECOVERY_RE.test(n)) rec.push({ day: r.day, name: n, start: r.raw.start, end: r.raw.end, scored: r.raw.score_state });
    }
    rec.sort((a, b) => (a.start < b.start ? -1 : 1));
    return { kinds, sports: Object.entries(sp).sort((a, b) => b[1] - a[1]), recovery: rec.length, sessions: rec, first, last };
  }
  if (root.location && root.location.hash === '#whooplink') load().then(() => { try { history.replaceState(null, '', location.pathname); } catch (e) {} return linkPull(); }).catch((e) => linkSay('error', 'Fetch stopped: ' + (e && e.message)));

  root.StrapWhoop = Object.assign({}, api, {
    linkStart, linkPull, linkReport, linkInfo: () => link,
    ready: () => load(),
    day: (d) => byDay[d] || null,
    // WHOOP's days as this app's day objects (from: 'whoop'), oldest first, and one by key.
    asDays: () => appDays || (appDays = Object.keys(byDay).sort().map((k) => toAppDay(byDay[k]))),
    // Badges count these like our own days: { day, recovery, sleepPct, consistency, strain, steps, hrMin, workouts: [{ type }] }.
    badgeDays: () => root.StrapWhoop.asDays(),
    asDay: (k) => (byDay[k] ? (root.StrapWhoop.asDays().find((d) => d.day === k) || null) : null),
    // WHOOP's journal answers in this app's journal shape, and its questions.
    journal: () => jmap || (jmap = journalOf(byDay)),
    questions: () => qs || (qs = questionsOf(byDay)),
    // The newest snapshot of WHOOP's own totals and records, or null.
    snapshot: () => Object.values(store).filter((r) => r.kind === 'snapshot').sort((a, b) => (a.key < b.key ? 1 : -1))[0] || null,
    // WHOOP's own weekly ages and paces read off its graphs, oldest first, newest reading of a week winning:
    // [{ day, age, pace, approx, from }]. WHOOP's numbers, not worked out here.
    // The newest numbers read off WHOOP's Trend View screens, or null.
    trends: () => Object.values(store).filter((r) => r.kind === 'trends').sort((a, b) => (a.key < b.key ? 1 : -1))[0] || null,
    healthspanWeeks: () => { const w = {}; Object.values(store).filter((r) => r.kind === 'healthspan').sort((a, b) => (a.key < b.key ? -1 : 1)).forEach((r) => (r.weeks || []).forEach((x) => { w[x.day] = Object.assign({}, w[x.day], x, { approx: r.approx !== false, from: r.key }); })); return Object.keys(w).sort().map((k) => w[k]); },
    // The newest row of WHOOP's badge counts, { kind: 'badges', key: 'YYYY-MM-DD', at, badges }, or null.
    badges: () => Object.values(store).filter((r) => r.kind === 'badges').sort((a, b) => (a.key < b.key ? 1 : -1))[0] || null,
    days: () => Object.keys(byDay).sort().map((d) => byDay[d]),
    stats: () => summary(store),
    importFiles, upload, restore,
  });
  load().then(() => { if (Object.keys(store).length) tell(Object.keys(byDay)); restore().catch(() => {}).then(() => upload().catch(() => {})); });
  // A page left open also picks up rows added in the cloud: on coming back on screen, at most every 30 minutes.
  let lastPull = Date.now();
  if (root.document) root.document.addEventListener('visibilitychange', () => {
    if (root.document.visibilityState !== 'visible' || Date.now() - lastPull < 30 * 60000) return;
    lastPull = Date.now(); restore().catch(() => {});
  });
})(typeof window !== 'undefined' ? window : globalThis);
