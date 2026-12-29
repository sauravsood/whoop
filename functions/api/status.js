import { json, authorized } from '../_lib/auth.js';

// Tells the app whether the database is connected and whether its key works.
export async function onRequestGet({ request, env }) {
  const configured = !!(env.DB && env.SYNC_TOKEN);
  const ok = configured ? await authorized(request, env) : false;
  if (!ok) return json({ configured, authorized: false });
  // The free plan stops one database at 500 MB, so the app shows how full it is.
  let bytes = null;
  try { const r = await env.DB.prepare('SELECT 1').all(); bytes = (r.meta && r.meta.size_after) || null; } catch (e) {}
  return json({ configured, authorized: true, bytes });
}
