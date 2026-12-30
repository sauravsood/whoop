// What to say and when. Run by the timer in worker/ every 15 minutes.
import { tables, days } from './tables.js';
import { sendAll } from './push.js';

const hm = (min) => Math.floor(min / 60) + ' h ' + Math.round(min % 60) + ' min';
// Pure, so it can be tested: list is newest first, now in ms.
export function due(list, now) {
  const d0 = list[0]; if (!d0 || d0.tz == null) return [];
  const local = new Date(now + d0.tz * 60000), today = local.toISOString().slice(0, 10), at = local.getUTCHours() * 60 + local.getUTCMinutes();
  const out = [], d = list.find((x) => x.day === today), s = d && d.sleep;
  if (s && s.wake && now - s.wake < 14 * 3600000 && now > s.wake) {
    const bits = [d.recovery != null ? 'Recovery ' + d.recovery + '%' : null, d.sleepPct != null ? 'Sleep ' + d.sleepPct + '%' : null, s.asleep != null ? hm(s.asleep) + ' asleep' : null].filter(Boolean);
    if (bits.length) out.push({ kind: 'morning', day: today, title: 'Your night is in', body: bits.join(', ') + '.' });
  }
  if (!s && at >= 9 * 60 && at < 12 * 60) out.push({ kind: 'open', day: today, title: 'Bring in last night', body: 'Open Strap in Bluefy so the band can hand over your sleep.' });
  const plan = d && d.bedtime; // ms
  if (plan && now >= plan - 45 * 60000 && now < plan) out.push({ kind: 'bed', day: today, title: 'Time to wind down', body: 'In bed by ' + new Date(plan + d.tz * 60000).toISOString().slice(11, 16) + ' gives you the ' + hm(d.need) + ' of sleep you need tonight.' });
  const b = d0.band;
  if (b && b.battery != null && b.battery <= 20 && now - b.t < 24 * 3600000) out.push({ kind: 'battery', day: today, title: 'Charge your band', body: 'It was at ' + b.battery + '% when it last connected.' });
  if (b && b.fullAt && now >= b.warnAt && now < b.fullAt + 7 * 86400000) { // a band left in a drawer doesn't nag forever
    const when = new Date(b.fullAt + d0.tz * 60000).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
    out.push({ kind: 'memory', day: today, title: 'Your band needs a sync', body: now < b.fullAt ? 'Its memory may be full around ' + when + '. Open Strap in Bluefy before then, or the oldest days are lost.' : 'Its memory may be full, and the oldest days may be getting overwritten. Open Strap in Bluefy now.' });
  }
  return out;
}
export async function run(env, now = Date.now(), http) {
  await tables(env);
  const { results } = await env.DB.prepare('SELECT endpoint FROM push_subs LIMIT 1').all();
  if (!results.length) return [];
  const sent = [];
  for (const n of due(await days(env, 7), now)) {
    const k = 'sent.' + n.kind;
    const { results: was } = await env.DB.prepare('SELECT v FROM outside WHERE k = ?1').bind(k).all();
    if (was[0] && was[0].v === n.day) continue;
    const r = await sendAll(env, { title: n.title, body: n.body, tag: n.kind }, http);
    if (!r.sent) continue; // tried again at the next turn
    await env.DB.prepare('INSERT INTO outside (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(k, n.day).run();
    sent.push(n.kind);
  }
  return sent;
}
