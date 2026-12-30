// outside.js: what leaves the app for a Home Screen widget, a Home Screen copy with
// notifications, and Apple Health. The screens announce finished days (strap:days); a short
// summary of each goes to the owner's own database.
(function (root) {
  'use strict';
  const MIN = 60000, r1 = (x) => (x == null ? null : Math.round(x * 10) / 10), r0 = (x) => (x == null ? null : Math.round(x));
  const start = (key) => { const p = key.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]).getTime(); };
  const next = (key) => { const p = key.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2] + 1).getTime(); };
  // One day in short. days: all finished days, oldest first.
  function summary(d, days, now, band) {
    const a = start(d.day), b = next(d.day), s = d.sleep;
    const o = { v: 1, tz: -new Date(Math.min(now, b)).getTimezoneOffset(), start: a, end: b, over: now > b + 6 * 3600000,
      recovery: r0(d.recovery), sleepPct: r0(d.sleepPct), strain: r1(d.strain), rhr: r1(s && s.rhr), hrv: r1(s && s.hrv), resp: r1(s && s.resp), temp: r1(s && s.temp),
      steps: r0(d.steps), kcal: r0(d.kcal), hrMin: d.hrMin || 0, nights: d.nights || 0, hr5: d.curve || [] };
    if (s) { o.sleep = { bed: s.bed, wake: s.wake, asleep: r0(s.asleep) }; if (s.stages) o.sleep.stages = s.stages; }
    const wakes = days.filter((x) => x.sleep && x.day <= d.day).slice(-7).map((x) => (x.sleep.wake - start(x.day)) / MIN).sort((x, y) => x - y);
    if (d.tonight && wakes.length >= 3) { o.need = r0(d.tonight.total); o.bedtime = b + (wakes[wakes.length >> 1] - d.tonight.total - 15) * MIN; }
    if (band) o.band = band;
    return o;
  }
  const mark = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
  if (typeof module !== 'undefined' && module.exports) { module.exports = { summary, mark }; return; }

  const $ = (id) => document.getElementById(id), SENT = 'strap.days.sent.v1';
  const key = () => { try { return localStorage.getItem('strap.cloud.key') || ''; } catch (e) { return ''; } };
  const api = (path, body) => fetch('/api/' + path, { method: body ? 'POST' : 'GET', keepalive: document.hidden && !!body, headers: Object.assign({ authorization: 'Bearer ' + key() }, body ? { 'content-type': 'application/json' } : {}), body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const live = () => location.protocol === 'https:' && !!key();
  let latest = null, timer = null, busy = false, batt = null;
  const band = () => {
    let p = null; try { p = StrapCore.memoryPlan(JSON.parse(localStorage.getItem('strap.band.memory.v1'))); } catch (e) {}
    return batt || p ? Object.assign({}, batt, p) : null;
  };
  async function send() {
    if (busy || !latest || !live()) return;
    busy = true;
    try {
      let sent = {}; try { sent = JSON.parse(localStorage.getItem(SENT)) || {}; } catch (e) {}
      const now = Date.now(), last = latest[latest.length - 1];
      const todo = latest.filter((d) => d.hrMin || d.sleep).map((d) => { const data = summary(d, latest, now, d === last ? band() : null); return { day: d.day, data, m: mark(JSON.stringify(data)) }; }).filter((x) => sent[x.day] !== x.m);
      for (let i = 0; i < todo.length; i += 20) {
        const part = todo.slice(i, i + 20), r = await api('summary', { days: part.map((x) => ({ day: x.day, data: x.data })) });
        if (!r.ok) break;
        part.forEach((x) => { sent[x.day] = x.m; });
        try { localStorage.setItem(SENT, JSON.stringify(sent)); } catch (e) {}
      }
    } catch (e) {} finally { busy = false; }
  }
  // New days come in bursts during a sync: wait for a quiet moment.
  const soon = () => { clearTimeout(timer); timer = setTimeout(() => { timer = null; send(); }, 3000); };
  root.addEventListener('strap:days', (e) => { latest = e.detail; soon(); });
  root.addEventListener('strap:memory', soon);
  // Leaving the app freezes the page: send at once what was still waiting.
  document.addEventListener('visibilitychange', () => { if (document.hidden && timer) { clearTimeout(timer); send(); } });
  new MutationObserver(() => { const m = /^(\d+)%/.exec($('bat').textContent); if (m) batt = { battery: +m[1], t: Date.now() }; }).observe($('bat'), { childList: true, characterData: true, subtree: true });

  // ---- setup, on the Band page ----
  const box = $('outside'), say = (t) => { $('outMsg').textContent = t; };
  let ready = null; // both texts are fetched when the card opens: copying must happen right at the tap
  box.addEventListener('toggle', async () => {
    if (!box.open || ready) return;
    if (!live()) return say('This needs your cloud key. Open your private link once.');
    say('Getting ready…');
    try {
      const r = await api('readkey'), s = await fetch('/widget.js', { cache: 'no-store' });
      if (!r.ok || !s.ok) throw new Error();
      const { key: k, widget: w } = await r.json(); if (!k || !w) throw new Error();
      ready = { widget: (await s.text()).replace('PASTE-KEY', w), home: location.origin + '/home/#key=' + k, header: 'Bearer ' + k, url: location.origin + '/api/health' };
      say(''); box.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    } catch (e) { say('Could not reach your cloud. Close this and open it again.'); }
  });
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-copy]'); if (!b || !ready) return;
    const text = ready[b.dataset.copy], field = $('outText');
    try { await navigator.clipboard.writeText(text); say('Copied.'); field.classList.add('hidden'); }
    catch (x) { field.value = text; field.classList.remove('hidden'); field.select(); say('Copy the text below.'); }
  });
})(typeof window !== 'undefined' ? window : globalThis);
