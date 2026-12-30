// WHOOP's sign-in returns here (the redirect address registered in WHOOP's
// developer dashboard: https://whoop.sauravsood.com/whoop-link). Outside /api,
// so it has no sync key: the signed state is what proves the sign-in was ours.
import { WHOOP, TABLE, checkState, redirectOf } from './_lib/whoop-link.js';

const page = (title, text) => new Response('<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + title +
  '</title><body style="font:17px -apple-system,system-ui,sans-serif;background:#121619;color:#fff;padding:28px;line-height:1.45"><h2>' + title + '</h2><p>' + text +
  '</p><p><a style="color:#00f19f" href="/#whoop">Back to the app</a></p>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  if (!env.DB || !env.SYNC_TOKEN) return page('Not set up', 'The app\'s cloud isn\'t set up.');
  if (q.get('error')) return page('WHOOP said no', 'WHOOP didn\'t give access (' + String(q.get('error')).replace(/[^a-z_ ]/gi, '').slice(0, 40) + '). Nothing was fetched. You can try again from More, WHOOP history.');
  if (!(await checkState(env, q.get('state')))) return page('Link expired', 'This sign-in wasn\'t started from the app in the last 30 minutes. Start again from More, WHOOP history.');
  if (!env.WHOOP_CLIENT_ID || !env.WHOOP_CLIENT_SECRET) return page('Keys missing', 'WHOOP_CLIENT_ID and WHOOP_CLIENT_SECRET aren\'t in Cloudflare yet.');
  const code = q.get('code'); if (!code) return page('No code', 'WHOOP sent no sign-in code. Start again from More, WHOOP history.');
  const r = await fetch(WHOOP + '/oauth/oauth2/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectOf(request), client_id: env.WHOOP_CLIENT_ID, client_secret: env.WHOOP_CLIENT_SECRET }) });
  if (!r.ok) return page('WHOOP refused the code', 'WHOOP answered ' + r.status + '. Check that the Client ID and Secret in Cloudflare are this app\'s, then start again.');
  const t = await r.json().catch(() => null);
  if (!t || !t.access_token) return page('No token', 'WHOOP\'s answer had no access token.');
  await env.DB.prepare(TABLE).run();
  await env.DB.prepare(`INSERT INTO whoop_rows (kind, key, day, data, updated_ms) VALUES ('link', 'token', '', ?1, ?2)
    ON CONFLICT(kind, key) DO UPDATE SET data = excluded.data, updated_ms = excluded.updated_ms`)
    .bind(JSON.stringify({ access: t.access_token, until: Date.now() + Math.max(60, Number(t.expires_in) || 3600) * 1000, scope: t.scope || '' }), Date.now()).run();
  return Response.redirect(new URL('/#whooplink', request.url).toString(), 302);
}
