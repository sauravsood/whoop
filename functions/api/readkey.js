import { json, readKey, widgetKey } from '../_lib/auth.js';

// Only the main key gets here (see _middleware.js).
export async function onRequestGet({ env }) { return json({ key: await readKey(env), widget: await widgetKey(env) }); }
