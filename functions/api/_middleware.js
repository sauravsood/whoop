// Every /api route needs the sync key except /api/status, which only says
// whether the backend is set up. The key lives in the SYNC_TOKEN secret.
import { json, authorized } from '../_lib/auth.js';

export async function onRequest(ctx) {
  const url = new URL(ctx.request.url);
  if (url.pathname === '/api/status') return ctx.next();
  if (!ctx.env.DB || !ctx.env.SYNC_TOKEN) return json({ error: 'cloud not set up yet' }, 503);
  if (!(await authorized(ctx.request, ctx.env))) return json({ error: 'wrong key' }, 401);
  try {
    return await ctx.next();
  } catch (e) {
    return json({ error: 'server error' }, 500);
  }
}
