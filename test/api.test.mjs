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
import * as wlink from '../functions/api/whoop-link.js';
import * as wback from '../functions/whoop-link.js';
import * as summary from '../functions/api/summary.js';
import * as health from '../functions/api/health.js';
import * as pushApi from '../functions/api/push.js';
import * as settings from '../functions/api/settings.js';
import * as routes from '../functions/api/routes.js';
import * as widget from '../functions/api/widget.js';
import * as readkey from '../functions/api/readkey.js';
import { encrypt, unb64, b64, pushHost, token, vapid } from '../functions/_lib/push.js';
import { due, run } from '../functions/_lib/notify.js';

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
await t('a retry from the same place with more points keeps the longer copy and says what is held', async () => {
  const e = { DB: fakeD1(), SYNC_TOKEN: KEY }, s2 = { ...session, id: session.id + 1, start: session.start + 1 }, pts = (n) => Array.from({ length: n }, (_, i) => [s2.start + i * 1000, 60]);
  const first = await call(sync, 'POST', '/api/sync', { env: e, key: KEY, body: { session: s2, from: { hr: 0, rr: 0 }, hr: pts(1000), rr: [] } });
  assert.deepStrictEqual(first.data.stored, { hr: 1000, rr: 0 });
  const retry = await call(sync, 'POST', '/api/sync', { env: e, key: KEY, body: { session: s2, from: { hr: 0, rr: 0 }, hr: pts(1060), rr: [] } }); // the answer to the first was lost
  assert.deepStrictEqual(retry.data.stored, { hr: 1060, rr: 0 });
  const shorter = await call(sync, 'POST', '/api/sync', { env: e, key: KEY, body: { session: s2, from: { hr: 0, rr: 0 }, hr: pts(900), rr: [] } }); // an older copy never wins
  assert.deepStrictEqual(shorter.data.stored, { hr: 1060, rr: 0 });
  const row = (await call(sessions, 'GET', '/api/sessions', { env: e, key: KEY })).data.sessions.find((x) => x.id === s2.id);
  assert.strictEqual(row.hr_samples, 1060);
  // A new phone reads the session back, chunk by chunk.
  const back = (await call(sessions, 'GET', '/api/sessions?id=' + s2.id, { env: e, key: KEY })).data.chunks;
  assert.strictEqual(back.length, 1); assert.strictEqual(back[0].hr.length, 1060); assert.deepStrictEqual(back[0].hr[5], pts(6)[5]);
  assert.strictEqual((await call(sessions, 'GET', '/api/sessions?id=' + s2.id + '&after=1', { env: e, key: KEY })).data.chunks.length, 0);
  assert.strictEqual((await call(sessions, 'GET', '/api/sessions?before=' + s2.start, { env: e, key: KEY })).data.sessions.length, 0);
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
await t('WHOOP API link: signed state, token kept in the cloud only, every record saved, recovery types included', async () => {
  const e = Object.assign({}, env, { WHOOP_CLIENT_ID: 'cid', WHOOP_CLIENT_SECRET: 'csecret' });
  assert.strictEqual((await call(wlink, 'POST', '/api/whoop-link', { env: e, body: { action: 'start' } })).status, 401);
  assert.strictEqual((await call(wlink, 'POST', '/api/whoop-link', { env, body: { action: 'start' }, key: KEY })).data.error, 'keys missing');
  const url = new URL((await call(wlink, 'POST', '/api/whoop-link', { env: e, body: { action: 'start' }, key: KEY })).data.url);
  assert.strictEqual(url.origin + url.pathname, 'https://api.prod.whoop.com/oauth/oauth2/auth');
  assert.strictEqual(url.searchParams.get('redirect_uri'), 'https://whoop.sauravsood.com/whoop-link'); assert.ok(!/offline/.test(url.searchParams.get('scope')));
  const state = url.searchParams.get('state'); assert.ok(state.length >= 8);
  const back = async (q) => wback.onRequestGet({ request: new Request('https://whoop.sauravsood.com/whoop-link?' + q), env: e });
  const realFetch = globalThis.fetch, seen = [];
  const recs = Array.from({ length: 30 }, (_, i) => ({ id: 'w' + i, start: '2026-0' + (1 + (i % 9)) + '-10T03:00:00.000Z', end: '2026-01-10T03:30:00.000Z', timezone_offset: '+05:30', sport_name: i % 3 ? 'tennis' : 'sauna', score_state: i % 3 ? 'SCORED' : 'UNSCORABLE' }));
  globalThis.fetch = async (u, o = {}) => { u = String(u); seen.push(u);
    if (u.endsWith('/oauth/oauth2/token')) { const b = new URLSearchParams(o.body); assert.strictEqual(b.get('client_secret'), 'csecret'); return b.get('code') === 'good' ? Response.json({ access_token: 'AT', expires_in: 3600 }) : new Response('', { status: 400 }); }
    assert.strictEqual(o.headers.authorization, 'Bearer AT');
    if (/activity\/workout/.test(u)) { const n = new URL(u).searchParams.get('nextToken'); return Response.json(n ? { records: recs.slice(25), next_token: null } : { records: recs.slice(0, 25), next_token: 'p2' }); }
    if (/profile\/basic/.test(u)) return Response.json({ user_id: 7, first_name: 'X' });
    return Response.json({ records: [], next_token: null }); };
  try {
    assert.match(await (await back('code=good&state=bad')).text(), /Link expired/);
    assert.match(await (await back('error=access_denied&state=' + state)).text(), /WHOOP said no/);
    assert.match(await (await back('code=nope&state=' + state)).text(), /refused the code/);
    const ok = await back('code=good&state=' + encodeURIComponent(state)); assert.strictEqual(ok.status, 302); assert.match(ok.headers.get('location'), /#whooplink$/);
    let r = await call(wlink, 'POST', '/api/whoop-link', { env: e, body: { action: 'pull', type: 'workout' }, key: KEY });
    assert.strictEqual(r.data.saved, 30, JSON.stringify(r)); assert.strictEqual(r.data.next, null);
    r = await call(wlink, 'POST', '/api/whoop-link', { env: e, body: { action: 'pull', type: 'profile' }, key: KEY }); assert.strictEqual(r.data.saved, 1);
    const got = []; let after = '';
    for (;;) { const q = await call(whoop, 'GET', '/api/whoop?after=' + encodeURIComponent(after), { env, key: KEY }); got.push(...q.data.rows); if (!q.data.next) break; after = q.data.next; }
    assert.ok(!got.some((x) => x.kind === 'link' || /"AT"/.test(JSON.stringify(x))), 'the token never leaves the cloud');
    const w = got.filter((x) => x.kind === 'api_workout'); assert.strictEqual(w.length, 30); assert.strictEqual(w.filter((x) => x.data.raw.sport_name === 'sauna').length, 10);
    assert.strictEqual(w.find((x) => x.key === 'w0').day, '2026-01-10'); assert.strictEqual(got.filter((x) => x.kind === 'api_profile').length, 1);
    assert.strictEqual((await call(wlink, 'POST', '/api/whoop-link', { env: e, body: { action: 'done' }, key: KEY })).status, 200);
    assert.strictEqual((await call(wlink, 'POST', '/api/whoop-link', { env: e, body: { action: 'pull', type: 'sleep' }, key: KEY })).status, 409);
  } finally { globalThis.fetch = realFetch; }
});
let READ;
await t('settings: the newest change wins, and only the main key opens them', async () => {
  const post = (s, key = KEY) => call(settings, 'POST', '/api/settings', { env, key, body: { settings: s } }), k = 'strap.profile.v1';
  assert.strictEqual((await post({ [k]: { v: { age: 40 }, at: 20 } })).status, 200);
  assert.strictEqual((await post({ [k]: { v: { age: 30 }, at: 10 } })).status, 200); // older: ignored
  assert.deepStrictEqual((await call(settings, 'GET', '/api/settings', { env, key: KEY })).data.settings, { [k]: { v: { age: 40 }, at: 20 } });
  for (const bad of [{}, { 'strap.cloud.key': { v: 'x', at: 1 } }, { [k]: { v: null, at: 1 } }, { [k]: { v: 'x'.repeat(21000), at: 1 } }]) assert.strictEqual((await post(bad)).status, 400);
  const READ = (await call(readkey, 'GET', '/api/readkey', { env, key: KEY })).data.key;
  for (const key of [READ, undefined]) for (const how of ['GET', 'POST']) assert.strictEqual((await call(settings, how, '/api/settings', { env, key, body: how === 'POST' ? { settings: {} } : undefined })).status, 401);
});
await t('routes: the full GPS route is kept and comes back, main key only', async () => {
  const post = (r, key = KEY) => call(routes, 'POST', '/api/routes', { env, key, body: { route: r } }), data = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';
  assert.strictEqual((await post({ start: 1767600000000, day: '2026-01-05', data })).status, 200);
  assert.strictEqual((await post({ start: 1767600000000, day: '2026-01-05', data: data + '??' })).status, 200); // replaces
  assert.deepStrictEqual((await call(routes, 'GET', '/api/routes', { env, key: KEY })).data.routes, [{ start: 1767600000000, day: '2026-01-05', len: data.length + 2 }]);
  assert.strictEqual((await call(routes, 'GET', '/api/routes?start=1767600000000', { env, key: KEY })).data.data, data + '??');
  assert.strictEqual((await call(routes, 'GET', '/api/routes?start=5', { env, key: KEY })).status, 404);
  for (const bad of [{}, { start: 1, day: 'x', data }, { start: 1, day: '2026-01-05', data: 'has space' }, { start: 1.5, day: '2026-01-05', data }, { start: 1, day: '2026-01-05', data: '?'.repeat(1000001) }]) assert.strictEqual((await post(bad)).status, 400);
  const READ = (await call(readkey, 'GET', '/api/readkey', { env, key: KEY })).data.key;
  for (const key of [READ, undefined]) for (const how of ['GET', 'POST']) assert.strictEqual((await call(routes, how, '/api/routes', { env, key, body: how === 'POST' ? { route: { start: 1, day: '2026-01-05', data } } : undefined })).status, 401);
});
await t('the read key opens the summary and nothing with raw data', async () => {
  assert.strictEqual((await call(readkey, 'GET', '/api/readkey', { env })).status, 401);
  READ = (await call(readkey, 'GET', '/api/readkey', { env, key: KEY })).data.key; assert.match(READ, /^r_[0-9a-f]{48}$/);
  for (const [m, how, p] of [[readkey, 'GET', '/api/readkey'], [records, 'GET', '/api/records'], [sync, 'POST', '/api/sync'], [sessions, 'GET', '/api/sessions'], [journal, 'GET', '/api/journal'], [exp, 'GET', '/api/export'], [whoop, 'GET', '/api/whoop'], [summary, 'POST', '/api/summary'], [summary, 'GET', '/api/summary/'], [summary, 'GET', '/constructor']])
    assert.strictEqual((await call(m, how, p, { env, key: READ, body: how === 'POST' ? {} : undefined })).status, 401, how + ' ' + p);
  assert.strictEqual((await call(summary, 'GET', '/api/summary', { env })).status, 401);
});
const D0 = Date.UTC(2026, 11, 28, 18, 30), dayData = (i, more) => Object.assign({ tz: 330, start: D0 + i * 864e5, end: D0 + (i + 1) * 864e5, over: true, sleepPct: 87, recovery: 60, strain: 9.1, rhr: 50, resp: 15, steps: 8000, kcal: 2100, hr5: [60, null, 62], sleep: { bed: D0 + i * 864e5 - 36e5, wake: D0 + i * 864e5 + 23e6, asleep: 400 } }, more);
await t('daily summaries: stored, replaced, newest first; Apple Health gets each finished day once', async () => {
  const post = (days, key = KEY) => call(summary, 'POST', '/api/summary', { env, key, body: { days } });
  assert.strictEqual((await post([{ day: '2026-12-29', data: dayData(0) }, { day: '2026-12-30', data: dayData(1) }, { day: '2026-12-31', data: dayData(2, { over: false }) }])).status, 200);
  await post([{ day: '2026-12-31', data: dayData(2, { over: false, strain: 12 }) }]);
  assert.strictEqual((await post([{ day: 'x', data: {} }])).status, 400);
  const g = (await call(summary, 'GET', '/api/summary?days=2', { env, key: READ })).data.days;
  assert.deepStrictEqual(g.map((d) => [d.day, d.strain]), [['2026-12-31', 12], ['2026-12-30', 9.1]]);
  const h = (await call(health, 'GET', '/api/health', { env, key: READ })).data;
  assert.deepStrictEqual(h.days, ['2026-12-29']); assert.strictEqual(h.heart.length, 2); assert.strictEqual(h.resting[0].value, 50); assert.match(h.sleep[0].start, /^2026-12-28T17:30:00Z$/);
  assert.deepStrictEqual((await call(health, 'GET', '/api/health', { env, key: READ })).data.days, ['2026-12-29']); // not confirmed: again
  assert.match(h.done, /done=2026-12-29$/);
  const mark = (d) => call(health, 'POST', '/api/health?done=' + d, { env, key: READ, body: {} });
  await call(health, 'GET', '/api/health?done=2026-12-30', { env, key: READ }); // reading alone marks nothing
  assert.strictEqual((await mark('2026-12-30')).status, 409); // the read key can't skip a day
  assert.strictEqual((await mark('9999-12-31')).status, 409);
  await mark('2026-12-29'); assert.deepStrictEqual((await call(health, 'GET', '/api/health', { env, key: READ })).data.days, ['2026-12-30']);
  await mark('2026-12-30');
  assert.deepStrictEqual((await call(health, 'GET', '/api/health', { env, key: READ })).data.days, []);
});
await t('the widget key opens three scores and nothing else', async () => {
  const w = (await call(readkey, 'GET', '/api/readkey', { env, key: KEY })).data.widget; assert.match(w, /^w_[0-9a-f]{48}$/); assert.notStrictEqual(w.slice(2), READ.slice(2));
  const d = (await call(widget, 'GET', '/api/widget', { env, key: w })).data.days;
  assert.strictEqual(d.length, 2); assert.deepStrictEqual(Object.keys(d[0]).sort(), ['day', 'recovery', 'sleepPct', 'strain', 'updated']);
  for (const [m, how, p] of [[summary, 'GET', '/api/summary'], [health, 'GET', '/api/health'], [health, 'POST', '/api/health'], [pushApi, 'GET', '/api/push'], [pushApi, 'POST', '/api/push'], [readkey, 'GET', '/api/readkey'], [records, 'GET', '/api/records']])
    assert.strictEqual((await call(m, how, p, { env, key: w, body: how === 'POST' ? {} : undefined })).status, 401, how + ' ' + p);
  assert.strictEqual((await call(widget, 'GET', '/api/widget', { env })).status, 401);
  const later = Object.assign(Object.create(env), { WIDGET_KEY_VERSION: 'v2' }); // ends the old widget key alone
  assert.strictEqual((await call(widget, 'GET', '/api/widget', { env: later, key: w })).status, 401); assert.strictEqual((await call(summary, 'GET', '/api/summary', { env: later, key: READ })).status, 200);
  assert.strictEqual((await call(summary, 'GET', '/api/summary', { env, key: READ })).status, 200); // widgets set up earlier go on
});
await t('the read key can be replaced on its own', async () => {
  const later = Object.assign(Object.create(env), { READ_KEY_VERSION: 'v2' });
  const r2 = (await call(readkey, 'GET', '/api/readkey', { env: later, key: KEY })).data.key; assert.notStrictEqual(r2, READ);
  assert.strictEqual((await call(summary, 'GET', '/api/summary', { env: later, key: READ })).status, 401);
  assert.strictEqual((await call(summary, 'GET', '/api/summary', { env: later, key: r2 })).status, 200);
  assert.strictEqual((await call(summary, 'GET', '/api/summary', { env: later, key: KEY })).status, 200);
});
await t('push: only real push services, and a phone can read the message', async () => {
  for (const bad of ['http://web.push.apple.com/x', 'https://example.com/x', 'https://web.push.apple.com.evil.com/x', 'https://web.push.apple.com:8443/x', 'https://a@web.push.apple.com/x', 'x']) assert.ok(!pushHost(bad), bad);
  const EC = { name: 'ECDH', namedCurve: 'P-256' }, me = await crypto.subtle.generateKey(EC, true, ['deriveBits']), pub = new Uint8Array(await crypto.subtle.exportKey('raw', me.publicKey)), auth = crypto.getRandomValues(new Uint8Array(16));
  const open = async (b) => { // the receiving side, written from RFC 8291
    const salt = b.slice(0, 16), n = b[20], theirs = b.slice(21, 21 + n), body = b.slice(21 + n), e = new TextEncoder();
    const kd = async (s, ikm, info, len) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: s, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), len * 8));
    const sh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, EC, false, []) }, me.privateKey, 256));
    const ikm = await kd(auth, sh, new Uint8Array([...e.encode('WebPush: info\0'), ...pub, ...theirs]), 32);
    const key = await crypto.subtle.importKey('raw', await kd(salt, ikm, e.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['decrypt']);
    const out = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: await kd(salt, ikm, e.encode('Content-Encoding: nonce\0'), 12) }, key, body));
    assert.strictEqual(out[out.length - 1], 2); return JSON.parse(new TextDecoder().decode(out.slice(0, -1)));
  };
  assert.deepStrictEqual(await open(await encrypt('{"a":"é"}', b64(pub), b64(auth))), { a: 'é' });
  const k = (await call(pushApi, 'GET', '/api/push', { env, key: READ })).data.key; assert.strictEqual(unb64(k).length, 65);
  const v = await vapid(env); assert.strictEqual(v.pub, k);
  const jwt = await token(v, 'https://web.push.apple.com/abc'), [a, b, c] = jwt.split('.');
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await crypto.subtle.importKey('raw', unb64(k), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']), unb64(c), new TextEncoder().encode(a + '.' + b)));
  assert.strictEqual(JSON.parse(atob(b)).aud, 'https://web.push.apple.com');
  const sub = { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: b64(pub), auth: b64(auth) } };
  assert.strictEqual((await call(pushApi, 'POST', '/api/push', { env, key: READ, body: { subscription: { ...sub, endpoint: 'https://example.com/' } } })).status, 400);
  assert.strictEqual((await call(pushApi, 'POST', '/api/push', { env, key: READ, body: { subscription: sub } })).status, 200);
  { // the read key: tests at most once a minute, and no more than 10 phones; a known phone may renew
    const e2 = { DB: fakeD1(), SYNC_TOKEN: KEY }, R2 = (await call(readkey, 'GET', '/api/readkey', { env: e2, key: KEY })).data.key;
    assert.strictEqual((await call(pushApi, 'POST', '/api/push', { env: e2, key: R2, body: { test: true } })).status, 200);
    assert.strictEqual((await call(pushApi, 'POST', '/api/push', { env: e2, key: R2, body: { test: true } })).status, 429);
    assert.strictEqual((await call(pushApi, 'POST', '/api/push', { env: e2, key: KEY, body: { test: true } })).status, 200);
    for (let i = 0; i < 10; i++) assert.strictEqual((await call(pushApi, 'POST', '/api/push', { env: e2, key: R2, body: { subscription: { ...sub, endpoint: sub.endpoint + i } } })).status, 200);
    assert.strictEqual((await call(pushApi, 'POST', '/api/push', { env: e2, key: R2, body: { subscription: { ...sub, endpoint: sub.endpoint + 'x' } } })).status, 409);
    assert.strictEqual((await call(pushApi, 'POST', '/api/push', { env: e2, key: R2, body: { subscription: { ...sub, endpoint: sub.endpoint + 3 } } })).status, 200);
  }
  const got = [], http = async (u, o) => { got.push(await open(o.body)); return { ok: true, status: 201 }; };
  const now = Date.UTC(2026, 11, 31, 4, 0); // 09:30 in India
  assert.deepStrictEqual(await run(env, now, http), ['morning']); assert.match(got[0].body, /Recovery 60%, Sleep 87%, 6 h 40 min asleep/);
  assert.deepStrictEqual(await run(env, now + 9e5, http), []); // once a day
  assert.deepStrictEqual(due([Object.assign({ day: '2026-12-30' }, dayData(1))], now).map((x) => x.kind), ['open']);
  assert.deepStrictEqual(due([Object.assign({ day: '2026-12-31' }, dayData(2, { bedtime: now + 18e5, need: 470, sleep: null, band: { battery: 12, t: now - 1e6 } }))], now + 3 * 36e5 - 36e5 * 3 + 9e5).map((x) => x.kind).sort(), ['battery', 'bed', 'open']);
  const mem = (warnAt, fullAt) => due([Object.assign({ day: '2026-12-31' }, dayData(2, { band: { warnAt, fullAt } }))], now).filter((x) => x.kind === 'memory');
  assert.strictEqual(mem(now + 1, now + 2).length, 0); assert.strictEqual(mem(now - 9 * 864e5, now - 8 * 864e5).length, 0); assert.match(mem(now - 1, now + 2 * 864e5)[0].body, /around Saturday.? 2 January/); assert.match(mem(now - 2, now - 1)[0].body, /now\.$/);
  await run(env, now + 864e5, async () => ({ ok: false, status: 410 })); // the phone switched it off
  assert.strictEqual(env.DB.raw.prepare('SELECT count(*) c FROM push_subs').get().c, 0);
});
console.log(n + ' passed');
