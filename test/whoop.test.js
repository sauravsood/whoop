// Tests for src/whoop.js with an invented export. Every value here is made up.
const assert = require('assert');
const W = require('../src/whoop.js');
let n = 0;
const t = async (name, fn) => { try { await fn(); n++; console.log('ok  ' + name); } catch (e) { process.exitCode = 1; console.log('FAIL ' + name + '\n  ' + e.stack); } };

const { zip, EXPORT, CYC, SNAPSHOT } = require('./whoop-fixture.js');

(async () => {
  await t('time zones as WHOOP writes them', () => {
    assert.strictEqual(W.zone('UTC+05:30'), 330); assert.strictEqual(W.zone('UTC-05:00'), -300); assert.strictEqual(W.zone('UTC'), 0); assert.strictEqual(W.zone('UTCZ'), 0); assert.strictEqual(W.zone('Z'), 0); assert.strictEqual(W.zone('Mars'), null);
    assert.strictEqual(W.when('2026-11-02 23:10:00', 330).t, Date.UTC(2026, 10, 2, 17, 40));
  });
  await t('CSV with quotes, commas, CRLF and a byte-order mark', () => {
    const r = W.csv('\ufeffa,b\r\n1,"x, ""y"""\r\n\r\n');
    assert.deepStrictEqual(r, [['a', 'b'], ['1', 'x, "y"']]);
  });
  let got;
  await t('reads a deflated export zip', async () => {
    got = await W.readExport([{ name: 'export.zip', bytes: zip(EXPORT) }]);
    assert.deepStrictEqual(got.tables.map((x) => x.kind + ' ' + x.rows).sort(), ['cycle 3', 'journal 2', 'sleep 2', 'workout 1']);
    assert.deepStrictEqual(got.notes, []);
  });
  await t('also reads stored (unpacked) zips and loose CSV files', async () => {
    const a = await W.readExport([{ name: 'e.zip', bytes: zip(EXPORT, false) }]);
    const b = await W.readExport(Object.entries(EXPORT).filter((e) => !/MACOSX/.test(e[0])).map(([name, x]) => ({ name, bytes: Buffer.from(x) })));
    assert.strictEqual(a.records.length, 8); assert.strictEqual(b.records.length, 8);
  });
  const by = (k) => got.records.filter((r) => r.kind === k);
  await t('a cycle lands on the morning it ends its sleep, with its numbers', () => {
    const c = by('cycle').find((r) => r.rec === 71);
    assert.strictEqual(c.day, '2026-11-03'); assert.strictEqual(c.hrv, 64); assert.strictEqual(c.strain, 11.8); assert.strictEqual(c.deep, 95);
    assert.strictEqual(c.start, Date.UTC(2026, 10, 2, 17, 40)); assert.strictEqual(c.tz, 330);
    assert.strictEqual(by('cycle').find((r) => r.rec === 40).day, '2026-11-10');
  });
  await t('the current cycle has no end and no recovery, and is still kept', () => {
    const c = by('cycle').find((r) => r.strain === 4.2); assert.strictEqual(c.end, undefined); assert.strictEqual(c.rec, undefined); assert.strictEqual(c.day, '2026-11-04');
  });
  await t('naps, workouts and journal answers go to the same day', () => {
    const nap = by('sleep').find((r) => r.nap); assert.strictEqual(nap.day, '2026-11-03'); assert.strictEqual(nap.asleep, 30);
    const w = by('workout')[0]; assert.strictEqual(w.day, '2026-11-03'); assert.strictEqual(w.name, 'Running'); assert.deepStrictEqual([w.z1, w.z5, w.gps], [5, 10, true]);
    const j = by('journal'); assert.ok(j.every((r) => r.day === '2026-11-03')); assert.strictEqual(j.find((r) => r.yes).notes, 'a book, with "quotes"');
  });
  await t('importing twice changes nothing; a re-scored row updates', async () => {
    const store = {}; const a = W.merge(store, got.records); assert.strictEqual(a.added, 8);
    const again = await W.readExport([{ name: 'export.zip', bytes: zip(EXPORT) }]);
    const b = W.merge(store, again.records); assert.deepStrictEqual([b.added, b.changed, b.same], [0, 0, 8]);
    const newer = await W.readExport([{ name: 'export.zip', bytes: zip(Object.assign({}, EXPORT, { 'my_whoop_data/physiological_cycles.csv': CYC.replace(',71,52,', ',73,52,') })) }]);
    const c = W.merge(store, newer.records); assert.deepStrictEqual([c.added, c.changed], [0, 1]); assert.deepStrictEqual(c.days, ['2026-11-03']);
    const idx = W.index(store)['2026-11-03'];
    assert.strictEqual(idx.cycle.rec, 73); assert.strictEqual(idx.sleeps.length, 2); assert.strictEqual(idx.workouts.length, 1); assert.strictEqual(idx.journal.length, 2);
    assert.deepStrictEqual(W.summary(store), { counts: { cycle: 3, sleep: 2, workout: 1, journal: 2, snapshot: 0, badges: 0, healthspan: 0, trends: 0 }, from: '2026-11-03', to: '2026-11-10' });
  });
  await t('bad rows are counted without quoting their values; other files are skipped', async () => {
    const r = await W.readExport([{ name: 'physiological_cycles.csv', bytes: Buffer.from(CYC + 'not a date,,UTC+05:30,1\n2026-11-12 23:00:00,,Mars time,2\n') }, { name: 'notes.csv', bytes: Buffer.from('a,b\n1,2\n') }]);
    assert.strictEqual(r.records.length, 3);
    assert.ok(r.notes.some((x) => /2 row\(s\) skipped/.test(x) && !/Mars|not a date/.test(x))); assert.ok(r.notes.some((x) => /notes\.csv is not a WHOOP table/.test(x)));
  });
  await t('headers that differ only in case or spacing still match', async () => {
    const r = await W.readExport([{ name: 'x.csv', bytes: Buffer.from(CYC.replace('Recovery score %', 'recovery  score%').replace('Day Strain', 'DAY STRAIN')) }]);
    assert.strictEqual(r.records.find((x) => x.rec === 71).strain, 11.8);
  });
  await t('nothing usable is an error, not an empty import', async () => {
    await assert.rejects(W.readExport([{ name: 'a.csv', bytes: Buffer.from('a,b\n') }]), /No WHOOP tables/);
  });
  await t('a snapshot of WHOOP totals is kept as one row, apart from days', async () => {
    const r = await W.readExport([{ name: 'whoop-snapshot.json', bytes: Buffer.from(JSON.stringify(SNAPSHOT)) }, { name: 'e.zip', bytes: zip(EXPORT) }]);
    const store = {}; W.merge(store, r.records); assert.strictEqual(store['snapshot:2026-11-20'].allTime.maxHr, 188);
    assert.strictEqual(W.summary(store).counts.snapshot, 1); assert.strictEqual(W.summary(store).from, '2026-11-03'); assert.ok(!W.index(store)['2026-11-20']);
    const bad = await W.readExport([{ name: 'x.json', bytes: Buffer.from('{"kind":"other"}') }, { name: 'e.zip', bytes: zip(EXPORT) }]); assert.ok(bad.notes.some((x) => /not a WHOOP snapshot/.test(x)));
  });
  await t('a column WHOOP adds later is named, not silently dropped', async () => {
    const lines = CYC.split('\n'), wide = lines.map((l, i) => (l.trim() ? l.replace(/\r$/, '') + (i ? ',1' : ',Stress score') : l)).join('\n');
    const r = await W.readExport([{ name: 'physiological_cycles.csv', bytes: Buffer.from(wide) }]);
    assert.ok(r.notes.some((x) => /new columns this app doesn't read yet: Stress score/.test(x)), r.notes.join(' | '));
    const plain = await W.readExport([{ name: 'e.zip', bytes: zip(EXPORT) }]); assert.ok(!plain.notes.some((x) => /new columns/.test(x)), plain.notes.join(' | '));
  });
  await t('WHOOP weekly ages read off its graphs import as one healthspan row, never as days', async () => {
    const o = { kind: 'healthspan', key: '2026-01-04', approx: true, weeks: [{ day: '2025-12-21', age: 40.1, pace: 0.8 }, { day: '2025-12-28', age: 40.2 }, { day: 'bad', age: 1 }] };
    const r = await W.readExport([{ name: 'weeks.json', bytes: Buffer.from(JSON.stringify(o)) }]);
    assert.strictEqual(r.records.length, 1); assert.strictEqual(r.records[0].kind, 'healthspan'); assert.strictEqual(r.records[0].weeks.length, 2, 'a week without a date is dropped');
    const store = {}; W.merge(store, r.records); assert.deepStrictEqual(Object.keys(W.index(store)), []); assert.strictEqual(W.summary(store).counts.healthspan, 1); assert.strictEqual(W.summary(store).from, null);
  });
  console.log(n + ' passed');
})();
