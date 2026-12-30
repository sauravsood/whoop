// Every /api route needs the sync key except /api/status, which only says
// whether the backend is set up. The key lives in the SYNC_TOKEN secret.
// The read key opens only the short daily summary, the Apple Health feed (and
// its "done" mark) and the notification settings: no raw band data, and it
// can't change any health data. Whoever has it can read the daily scores.
// The widget key opens only /api/widget.
import { json, authorized, readable, widgetable } from '../_lib/auth.js';

const READ = { '/api/summary': ['GET'], '/api/health': ['GET', 'POST'], '/api/push': ['GET', 'POST'] };

export async function onRequest(ctx) {
  const url = new URL(ctx.request.url);
  if (url.pathname === '/api/status') return ctx.next();
  if (!ctx.env.DB || !ctx.env.SYNC_TOKEN) return json({ error: 'cloud not set up yet' }, 503);
  const small = url.pathname === '/api/widget' && ctx.request.method === 'GET';
  const open = Object.hasOwn(READ, url.pathname) && READ[url.pathname].includes(ctx.request.method);
  if (!(await authorized(ctx.request, ctx.env)) && !(open && await readable(ctx.request, ctx.env)) && !(small && await widgetable(ctx.request, ctx.env))) return json({ error: 'wrong key' }, 401);
  try {
    return await ctx.next();
  } catch (e) {
    return json({ error: 'server error' }, 500);
  }
}
