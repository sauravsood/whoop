import { json } from '../_lib/auth.js';
import { tables, get, put, days } from '../_lib/tables.js';

// For an iPhone Shortcut that writes to Apple Health. Only days that are over (6 hours after
// the midnight that ends them), one at a time: GET gives the next day and a "done" address, and
// the Shortcut POSTs to it after writing everything. If it stops half way, that day comes again.
// HRV stays out: Apple Health keeps SDNN, this app works out RMSSD, and they don't compare.
const iso = (ms) => new Date(ms).toISOString().slice(0, 19) + 'Z';
export async function onRequestPost({ request, env }) {
  await tables(env);
  const done = new URL(request.url).searchParams.get('done') || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(done)) return json({ error: 'bad day' }, 400);
  if (done > ((await get(env, 'health.done')) || '')) await put(env, 'health.done', done);
  return json({ ok: true, done });
}
export async function onRequestGet({ request, env }) {
  await tables(env);
  const last = (await get(env, 'health.done')) || '';
  const all = (await days(env, 400)).filter((d) => d.day > last && d.over).reverse().slice(0, 1);
  const out = { heart: [], resting: [], breathing: [], steps: [], sleep: [], energy: [] };
  for (const d of all) {
    (d.hr5 || []).forEach((v, i) => { if (v) out.heart.push({ value: v, date: iso(d.start + i * 300000) }); });
    const s = d.sleep;
    if (s) {
      if (s.asleep) out.sleep.push({ start: iso(s.bed), end: iso(s.wake), minutes: s.asleep });
      if (d.rhr != null) out.resting.push({ value: d.rhr, date: iso(s.wake) });
      if (d.resp != null) out.breathing.push({ value: d.resp, date: iso(s.wake) });
    }
    if (d.steps != null) out.steps.push({ value: d.steps, start: iso(d.start), end: iso(d.end - 1000) });
    if (d.kcal != null) out.energy.push({ value: d.kcal, start: iso(d.start), end: iso(d.end - 1000) });
  }
  const to = all.length ? all[all.length - 1].day : '';
  return json(Object.assign(out, { days: all.map((d) => d.day), done: to ? new URL('/api/health?done=' + to, request.url).href : '' }));
}
