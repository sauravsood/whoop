// The timer for notifications: Cloudflare Pages has none, so this small Worker shares
// the same database. It has no address of its own and holds no secret.
import { run } from '../functions/_lib/notify.js';

export default { async scheduled(event, env, ctx) { ctx.waitUntil(run(env)); } };
