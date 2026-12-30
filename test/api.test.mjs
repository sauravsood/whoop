// Runs the Pages Functions against a real SQLite database standing in for D1.
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import * as mw from '../functions/api/_middleware.js';
import * as sync from '../functions/api/sync.js';
import * as sessions from '../functions/api/sessions.js';
import * as status from '../functions/api/status.js';
import * as records from '../functions/api/records.js';
import * as journal from '../functions/api/journal.js';
import { createRequire } from 'node:module';
import * as exp from '../functions/api/export.js';
import * as whoop from '../functions/api/whoop.js';

function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    run: async () => { db.prepare(sql).run(...args); return { success: true }; },
    all: async () => ({ results: db.prepare(sql).all(...args), meta: { size_after: 4096 } }),
    _exec: () => (/^\s*SELECT/i.test(sql) ? { results: db.prepare(sql).all(...args) } : (db.prepare(sql).run(...args), { results: [] })),
  });
  return { prepare: (sql) => stmt(sql), batch: async (list) => {
    db.exec('BEGIN'); try { const out = list.map((s) => s._exec()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
  }, raw: db };
}
const KEY = 'k_test_123';
async function call(mod, method, path, { env, body, key } = {}) {
  const request = new Request('https://whoop.sauravsood.com' + path, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: key ? { authorization: 'Bearer ' + key } : {},
  });
  const handler = method === 'GET' ? mod.onRequestGet : mod.onRequestPost;
  const ctx = { request, env, next: () => handler({ request, env }) };
  const res = await mw.onRequest(ctx);
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}
let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };

const env = { DB: fakeD1(), SYNC_TOKEN: KEY };
const session = { id: 1735480000000, start: 1735480000000, end: 1735480060000, source: 'band', serial: 'SIM1', firmware: '50.43.2.0' };
const hr = Array.from({ length: 60 }, (_, i) => [session.start + i * 1000, 60 + (i % 5)]);
const rr = [[session.start + 1000, 980, 0], [session.start + 1000, 1010, 1]];

await t('not set up: 503, status says so', async () => {
  assert.strictEqual((await call(sync, 'POST', '/api/sync', { env: {}, body: {}, key: KEY })).status, 503);
  assert.deepStrictEqual((await call(status, 'GET', '/api/status', { env: {} })).data, { configured: false, authorized: false });
});
await t('wrong or missing key: 401', async () => {
  assert.strictEqual((await call(sync, 'POST', '/api/sync', { env, body: {}, key: 'nope' })).status, 401);
  assert.strictEqual((await call(sessions, 'GET', '/api/sessions', { env })).status, 401);
  assert.deepStrictEqual((await call(status, 'GET', '/api/status', { env, key: 'nope' })).data, { configured: true, authorized: false });
  assert.deepStrictEqual((await call(status, 'GET', '/api/status', { env, key: KEY })).data, { configured: true, authorized: true, bytes: 4096 });
});
await t('upload stores session and samples; a retry is a no-op', async () => {
  const body = { session, from: { hr: 0, rr: 0 }, hr, rr };
  const r = await call(sync, 'POST', '/api/sync', { env, body, key: KEY });
  assert.strictEqual(r.status, 200);
  await call(sync, 'POST', '/api/sync', { env, body, key: KEY });
  const l = await call(sessions, 'GET', '/api/sessions', { env, key: KEY });
  assert.strictEqual(l.data.sessions.length, 1);
  assert.strictEqual(l.data.sessions[0].hr_samples, 60);
  assert.strictEqual(l.data.sessions[0].rr_samples, 2);
});
await t('next chunk extends the session', async () => {
  const more = [[session.end + 1000, 70]];
  await call(sync, 'POST', '/api/sync', { env, key: KEY,
    body: { session: { ...session, end: session.end + 1000 }, from: { hr: 60, rr: 2 }, hr: more, rr: [] } });
  const s = (await call(sessions, 'GET', '/api/sessions', { env, key: KEY })).data.sessions[0];
  assert.strictEqual(s.hr_samples, 61);
  assert.strictEqual(s.end_ms, session.end + 1000);
});
await t('bad input is refused', async () => {
  const r = await call(sync, 'POST', '/api/sync', { env, key: KEY, body: { session: { id: 'x' }, from: {}, hr: [] } });
  assert.strictEqual(r.status, 400);
});
await t('history check is stored', async () => {
  const r = await call(sync, 'POST', '/api/sync', { env, key: KEY, body: { historyCheck: { t: 1, serial: 'SIM1', firmware: '50.43.2.0', records: 0, used: 400, status: 'ok' } } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(env.DB.raw.prepare('select count(*) c from history_checks').get().c, 1);
});
await t('connection log is stored, also when the table is missing', async () => {
  env.DB.raw.exec('DROP TABLE diagnostics');
  const r = await call(sync, 'POST', '/api/sync', { env, key: KEY, body: { diagnostic: { t: 5, version: '2', text: 'log' } } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(env.DB.raw.prepare('select text from diagnostics').get().text, 'log');
});
await t('two logs of one millisecond are both kept, a long one keeps its newest lines', async () => {
  const send = (t, text) => call(sync, 'POST', '/api/sync', { env, key: KEY, body: { diagnostic: { t, version: '2', text } } });
  await send(7, 'first'); await send(7, 'second'); await send(9, 'old' + 'x'.repeat(60000) + 'newest');
  const rows = env.DB.raw.prepare('select text from diagnostics order by t_ms').all().map((r) => r.text);
  assert.deepStrictEqual(rows.slice(-3, -1), ['first', 'second']);
  assert.ok(rows.at(-1).endsWith('newest') && rows.at(-1).length === 60000);
});
await t('stored band records round-trip byte for byte; a retry is a no-op', async () => {
  const Store = createRequire(import.meta.url)('../src/store.js');
  const recs = Array.from({ length: 300 }, (_, i) => Uint8Array.from({ length: 112 }, (_, j) => (i * j + 7) & 255));
  const body = { records: { id: 'a_b_300', serial: 'SIM1', t0: 100, t1: 399, ...(await Store.pack(recs)) } };
  const { createHash } = await import('node:crypto');
  const sha256 = createHash('sha256').update(Buffer.from(body.records.data, 'base64')).digest('hex');
  for (let i = 0; i < 2; i++) assert.strictEqual((await call(sync, 'POST', '/api/sync', { env, key: KEY, body })).data.stored.sha256, sha256);
  // Same id with other bytes (another browser compresses differently): both are kept, neither overwritten.
  const other = { records: { ...body.records, data: btoa('something else') } };
  const sha2 = createHash('sha256').update('something else').digest('hex');
  for (let i = 0; i < 2; i++) assert.strictEqual((await call(sync, 'POST', '/api/sync', { env, key: KEY, body: other })).data.stored.sha256, sha2);
  const r = await call(records, 'GET', '/api/records?after=0', { env, key: KEY });
  assert.strictEqual(r.data.records.length, 2);
  assert.deepStrictEqual(await Store.unpack(r.data.records[0]), recs);
  assert.strictEqual((await call(records, 'GET', '/api/records?after=' + r.data.records[1].seq, { env, key: KEY })).data.records.length, 0);
  assert.strictEqual((await call(records, 'GET', '/api/records', { env })).status, 401);
  assert.strictEqual((await call(sync, 'POST', '/api/sync', { env, key: KEY, body: { records: { ...body.records, data: '%%' } } })).status, 400);
});
await t('journal keeps the newest answers for a day', async () => {
  const put = (updated, v) => call(sync, 'POST', '/api/sync', { env, key: KEY, body: { journal: { day: '2026-12-29', answers: { v }, updated } } });
  await put(20, 'new'); await put(10, 'old');
  assert.deepStrictEqual((await call(journal, 'GET', '/api/journal', { env, key: KEY })).data.journal, [{ day: '2026-12-29', answers: { v: 'new' }, updated: 20 }]);
  assert.strictEqual((await call(sync, 'POST', '/api/sync', { env, key: KEY, body: { journal: { day: 'x', answers: {}, updated: 1 } } })).status, 400);
});
await t('export returns every sample as CSV', async () => {
  const r = await call(exp, 'GET', '/api/export', { env, key: KEY });
  assert.strictEqual(r.data.trim().split('\n').length, 1 + 61 + 2);
});
await t('WHOOP export rows: key needed, repeat is a no-op, pages come back in order', async () => {
  const row = (i) => ({ kind: 'cycle', key: String(1762100000000 + i * 86400000), day: '2026-11-' + String(3 + (i % 20)).padStart(2, '0'), data: { kind: 'cycle', rec: 50 + (i % 40) } });
  assert.strictEqual((await call(whoop, 'POST', '/api/whoop', { env, body: { rows: [row(0)] } })).status, 401);
  assert.strictEqual((await call(whoop, 'GET', '/api/whoop', { env })).status, 401);
  assert.strictEqual((await call(whoop, 'POST', '/api/whoop', { env, body: { rows: [{ kind: 'band', key: '1', day: '', data: {} }] }, key: KEY })).status, 400);
  assert.strictEqual((await call(whoop, 'POST', '/api/whoop', { env, body: { rows: Array.from({ length: 501 }, (_, i) => row(i)) }, key: KEY })).status, 400);
  const all = Array.from({ length: 620 }, (_, i) => row(i));
  for (let i = 0; i < all.length; i += 500) assert.strictEqual((await call(whoop, 'POST', '/api/whoop', { env, body: { rows: all.slice(i, i + 500) }, key: KEY })).status, 200);
  assert.strictEqual((await call(whoop, 'POST', '/api/whoop', { env, body: { rows: all.slice(0, 10) }, key: KEY })).status, 200);
  const j = { kind: 'journal', key: '1762100000000|Have any alcoholic drinks?', day: '2026-11-03', data: { kind: 'journal', yes: false } };
  await call(whoop, 'POST', '/api/whoop', { env, body: { rows: [j, Object.assign({}, row(1), { data: { kind: 'cycle', rec: 99 } })] }, key: KEY });
  const got = []; let after = '';
  for (;;) { const r = await call(whoop, 'GET', '/api/whoop?after=' + encodeURIComponent(after), { env, key: KEY }); got.push(...r.data.rows); if (!r.data.next) break; after = r.data.next; }
  assert.strictEqual(got.length, 621); assert.strictEqual(new Set(got.map((r) => r.kind + r.key)).size, 621);
  assert.strictEqual(got.find((r) => r.key === row(1).key).data.rec, 99); assert.strictEqual(got.find((r) => r.kind === 'journal').data.yes, false);
});
console.log(n + ' passed');
