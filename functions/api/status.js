import { json, authorized } from '../_lib/auth.js';

// Tells the app whether the database is connected and whether its key works.
export async function onRequestGet({ request, env }) {
  const configured = !!(env.DB && env.SYNC_TOKEN);
  return json({ configured, authorized: configured ? await authorized(request, env) : false });
}
