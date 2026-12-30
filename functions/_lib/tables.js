// Small tables for what leaves the app: made when first needed, like in schema.sql.
const SQL = [
  'CREATE TABLE IF NOT EXISTS daily (day TEXT PRIMARY KEY, data TEXT NOT NULL, updated_ms INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS outside (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_ms INTEGER NOT NULL)',
];
export async function tables(env) { await env.DB.batch(SQL.map((s) => env.DB.prepare(s))); }
export async function get(env, k) {
  const { results } = await env.DB.prepare('SELECT v FROM outside WHERE k = ?1').bind(k).all();
  return results[0] ? results[0].v : null;
}
export const put = (env, k, v) => env.DB.prepare('INSERT INTO outside (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(k, v).run();
export async function days(env, limit, from = '') {
  const { results } = await env.DB.prepare('SELECT day, data, updated_ms FROM daily WHERE day >= ?1 ORDER BY day DESC LIMIT ?2').bind(from, limit).all();
  return results.map((r) => Object.assign(JSON.parse(r.data), { day: r.day, updated: r.updated_ms }));
}
