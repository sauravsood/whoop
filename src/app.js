// app.js: every screen except the Band page.
// Reads window.StrapData.range(from, to) and never touches the band link.
(function () {
  'use strict';
  const S = window.StrapScores, $ = (id) => document.getElementById(id);
  const MIN = 60000, RECENT = 180, LONGEST = 1100; let HISTORY = RECENT; // days worked out; grows with the oldest record
  // The last 180 days open at once from localStorage, which is small. Older ones live in IndexedDB.
  const oldDays = (() => {
    const open = () => new Promise((ok, no) => { const q = indexedDB.open('strap-days', 1); q.onupgradeneeded = () => q.result.createObjectStore('k'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
    const run = (mode, f) => open().then((db) => new Promise((ok, no) => { const t = db.transaction('k', mode), q = f(t.objectStore('k')); t.oncomplete = () => { db.close(); ok(q.result); }; t.onerror = t.onabort = () => { db.close(); no(t.error); }; }));
    return { get: () => run('readonly', (s) => s.get('days')).catch(() => null), put: (v) => run('readwrite', (s) => s.put(v, 'days')).catch((e) => console.log('older days not kept: ' + e)) };
  })();
  const CALM = '#67aee6'; // low stress
  const COL = { good: '#16ec06', mid: '#ffde00', low: '#ff0026', strain: '#0093e7', sleep: '#7ba1bb', plain: '#8d969b', teal: '#00f19f', warn: '#ffa82b', track: '#343b40', line: '#64aee6' };
  const STAGE = { w: ['Awake', '#c9ced2'], l: ['Light', '#7ba1bb'], d: ['Deep', '#c06be0'], r: ['REM', '#6a7cf0'] };
  // Your details and choices, which also get a copy in your own cloud database (see syncSettings).
  const COPIED = ['profile', 'journal.items', 'journal.picked', 'dashboard', 'hidden', 'how', 'stress', 'plan', 'seen', 'cycle', 'worn', 'types.recent', 'body'].map((x) => 'strap.' + x + '.v1');
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); if (COPIED.includes(k)) changed(k); return true; } catch (e) { return false; } };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const PROFILE = 'strap.profile.v1', JOURNAL = 'strap.journal.v1', CACHE = 'strap.days.v1', ITEMS = 'strap.journal.items.v1', PICKED = 'strap.journal.picked.v1', RUN = 'strap.activity.now.v1', DASH = 'strap.dashboard.v1', PLAN = 'strap.plan.v1', SEEN = 'strap.seen.v1';
  // Recovery activities, as WHOOP logs them: kept as activities but never given a strain.
  const LOG = window.StrapLog; // logging.js: activity types, strength, habits, cycle, routes
  const RECOVERY = LOG ? LOG.RECOVERY : ['Sauna', 'Steam room', 'Cold plunge or shower', 'Stretching', 'Meditation', 'Massage', 'Other recovery'];
  const isRec = LOG ? LOG.isRec : (t) => RECOVERY.includes(t);
  const SPORTS = LOG ? LOG.SPORTS : ['Walk', 'Run', 'Cycling', 'Strength', 'Yoga', 'Swimming', 'Football', 'Cricket', 'Badminton', 'Tennis', 'Hiking', 'Dance', 'Rowing', 'HIIT', 'Other'];

  // ---------- data ----------
  const imperial = () => !sample && profile.units === 'us', tempOf = (v) => (v == null || !imperial() ? v : v * 1.8 + 32), massOf = (kg) => (imperial() ? kg * 2.20462 : kg), massU = () => (imperial() ? 'lb' : 'kg');
  let profile = read(PROFILE, {}), journal = read(JOURNAL, {}), sample = null;
  // The day changes at 4 am, not at midnight, so a late evening keeps its scores
  // on screen. WHOOP goes from sleep to sleep. Heart rate after midnight counts
  // towards the next day's strain.
  // As in WHOOP, a new day starts once a sleep has been read, or at noon without one.
  const sampleDay = () => S.dayKey(Date.now() - 240 * 60000);
  const liveDay = () => {
    const t = Date.now(), key = S.dayKey(t);
    if (sample) return sampleDay();
    return new Date(t).getHours() >= 12 || days.some((d) => d.day === key && d.sleep) ? key : S.addDays(key, -1);
  };
  let days = [];
  let tab = 'today', view = liveDay(), today = view, loading = true, span = 'W';
  // The band-sync code owns storage; without it there is simply no data.
  const store = () => window.StrapData || { range: async () => ({ hr: [], rr: [] }), extent: async () => null };
  const fixOf = (key) => { const j = (sample ? sample.journal : journal)[key]; return j && j.answers && j.answers._sleep; };
  const actsOf = (key) => { const j = (sample ? sample.journal : journal)[key]; return (j && j.answers && j.answers._acts) || []; };
  // Days are worked out once and kept; only days with new data are redone.
  const cacheTag = () => [S.VERSION, profile.age, profile.hrMax].concat(hrSeen() || [], S.BEATS.on && stageUsual() ? Object.values(stageUsual()).map(Math.round) : []).join('|');
  // What was worked out last time is shown at once, before anything is read again.
  function fromCache() {
    const c = read(CACHE, {}), keys = c.tag === cacheTag() && c.days ? Object.keys(c.days).sort() : [];
    if (!keys.length) return;
    try { days = S.finalize(keys.map((k) => c.days[k]), profileNow()); view = today = liveDay(); loading = false; } catch (e) { console.error('saved days', e); days = []; }
  }
  let running = null, again = null;
  function refresh(keys) {
    if (running) { again = (again || []).concat(keys || []); return running; }
    running = (async () => {
      const tag = cacheTag();
      let c = sample ? sample.cache : read(CACHE, {});
      if (c.tag !== tag) c = { tag, days: {} };
      const last = S.dayKey(Date.now()); // always worked out, so its sleep can start the new day
      const redo = new Set(keys || []), keep = {}, none = { hr: [], rr: [] };
      const has = sample ? null : await store().extent();
      HISTORY = has && has.from ? Math.max(RECENT, Math.min(LONGEST, Math.ceil((S.dayStart(last) - has.from) / 86400000) + 1)) : RECENT;
      const edge = S.addDays(last, -RECENT); let oldNew = false;
      if (HISTORY > RECENT) { const o = await oldDays.get(); if (o && o.tag === tag) c.days = Object.assign({}, o.days, c.days); }
      for (let i = HISTORY; i >= 0; i--) {
        const key = S.addDays(last, -i);
        const settled = c.days[key] && !redo.has(key) && i > 0 && c.days[key].at > S.dayWindow(key).to;
        if (settled) { keep[key] = c.days[key]; continue; }
        const w = S.dayWindow(key);
        try {
          // An activity that runs past midnight stays on the day it starts and reads its heart rate to its end;
          // the next day gets it as carried, so those minutes aren't found again as a new activity.
          const reach = Math.max(w.to, ...actsOf(key).map((a) => (a.hide ? 0 : a.end || 0))), carried = S.VERSION < 22 ? [] : actsOf(S.addDays(key, -1)).filter((a) => !a.hide && a.end > S.dayStart(key)).map((a) => Object.assign({}, a, { carried: true }));
          const data = sample ? (sample.days[key] ? sample.days[key]() : { hr: [], rr: [] }) : has && has.from < reach && has.to >= w.from ? await store().range(w.from, reach) : none;
          let acts = actsOf(key).concat(carried);
          if (sample && key === today) { const t = Date.now(), past = (x) => x[0] < t; data.hr = data.hr.filter(past); data.rr = data.rr.filter(past); if (data.steps) data.steps = data.steps.filter(past); if (data.temp) data.temp = data.temp.filter(past); if (data.oxygen) data.oxygen = data.oxygen.filter(past); acts = (acts || []).filter((a) => a.end < t); }
          keep[key] = Object.assign(S.analyzeDay(key, data, profileOn(key), fixOf(key), acts), { at: Date.now() }); if (key < edge) oldNew = true;
        } catch (e) { console.error('day ' + key, e); if (c.days[key]) keep[key] = c.days[key]; }
        if (i % 10 === 0) await new Promise((r) => setTimeout(r, 0));
      }
      c.days = keep;
      if (sample) sample.cache = c;
      else {
        const part = (f) => ({ tag, days: Object.fromEntries(Object.entries(keep).filter((q) => f(q[0]))) }), was = read(CACHE, {}).days || {};
        write(CACHE, part((k) => k >= edge)); if (HISTORY > RECENT && (oldNew || Object.keys(was).some((k) => k < edge))) await oldDays.put(part((k) => k < edge));
      }
      days = S.finalize(Object.keys(keep).sort().map((k) => keep[k]), profileNow());
      const was = today; today = liveDay(); if (view === was || view > today) view = today;
      days.forEach((d) => { if (d.stress) { const q = stressDay(d); if (q.last != null) { d.stress.levels = q.sum.all; d.stress.last = q.last; } } });
      if (!sample) window.dispatchEvent(new CustomEvent('strap:days', { detail: days })); // for widgets and notifications: src/outside.js
      loading = false; render();
    })().finally(() => { running = null; if (again) { const k = again; again = null; refresh(k); } });
    return running;
  }
  const at = (key, hhmm) => { const p = hhmm.split(':').map(Number), d = new Date(S.dayStart(key)); d.setHours(p[0], p[1]); return d.getTime(); };
  // The profile as it was on a day: the newest weight you entered on or before it, else Your details' weight,
  // so a new entry changes that day and later ones, never the days before it.
  const profileOn = (key) => { const p = profileNow(), e = sample ? [] : read('strap.body.v1', []).filter((x) => x.kg > 0 && x.day <= key); return e.length ? Object.assign({}, p, { weight: e[e.length - 1].kg }) : p; };
  const profileNow = () => (sample ? sample.first ? {} : { age: 40, sex: 'm', weight: 75, height: 178, wakeGoal: '06:45' } : Object.assign({}, profile, { hrSeen: hrSeen(), stageUsual: stageUsual() }));
  // The highest single reading, when it is above the maximum in use. It never moves the zones.
  const oneOff = () => {
    const w = !sample && window.StrapWhoop, used = (days.length && days[days.length - 1].hrMax) || S.hrMaxOf(profileNow()); let top = null;
    const see = (v, day) => { if (v != null && v <= 230 && (!top || v > top.v)) top = { v, day }; };
    if (w && w.days) w.days().forEach((x) => { see(x.cycle && x.cycle.maxHr, x.day); x.workouts.forEach((a) => see(a.maxHr, x.day)); });
    days.forEach((d) => see(d.peak, d.day));
    return top && used && top.v > used ? { v: Math.round(top.v), day: top.day, used } : null;
  };
  // Your usual share of deep and REM sleep: the middle of your last 90 nights in WHOOP's history, from 14 nights on.
  let usualOf = null, usualN = -1;
  const stageUsual = () => {
    const w = window.StrapWhoop, l = w && w.asDays ? w.asDays() : [];
    if (l.length !== usualN) {
      usualN = l.length; const v = l.filter((d) => d.sleep && d.sleep.min && d.sleep.asleep > 180).slice(-90), mid = (k) => S.median(v.map((d) => (100 * d.sleep.min[k]) / d.sleep.asleep));
      usualOf = v.length >= 14 ? { d: mid('d'), r: mid('r') } : null;
    }
    return usualOf;
  };
  // the maximum heart rate WHOOP had on record, once its history is imported
  const hrSeen = () => { const w = window.StrapWhoop, x = w && w.snapshot && w.snapshot(), v = x && x.allTime && x.allTime.maxHr; return v >= 120 && v <= 220 ? v : null; };
  const dayOf = (key) => days.find((d) => d.day === key) || { day: key, hrMin: 0, vitals: {}, need: { total: 456, base: 456, debt: 0, extra: 0, nap: 0 } };
  // WHOOP's own values for a day, from its data export (src/whoop.js). Always
  // labelled as WHOOP's, never used in this app's own scores.
  const WH = () => (sample ? null : window.StrapWhoop || null);
  // WHOOP's year next to this app's days, for trends, the monthly report,
  // highlights and streaks. A band day always wins; WHOOP's days are marked
  // from: 'whoop' and are never used for this app's baselines.
  const hasData = (d) => !!d && !!(d.hrMin || d.sleep);
  const allDays = () => { const w = WH() ? WH().asDays() : []; if (!w.length) return days; const have = new Set(days.filter(hasData).map((d) => d.day)); return w.filter((x) => !have.has(x.day)).concat(days).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)); };
  const dayAll = (key) => { const d = dayOf(key); return hasData(d) ? d : (WH() && WH().asDay(key)) || d; };
  const allJournal = () => { const J = sample ? sample.journal : journal, w = WH() ? WH().journal() : null; return w ? Object.assign({}, w, J) : J; };
  const whoopItems = () => (WH() ? WH().questions().map((q) => [q[0], q[1] + ' (WHOOP)']) : []);
  const whoopNote = (ds) => { const w = ds.filter((d) => d && d.from === 'whoop'); if (!w.length) return ''; const end = w[w.length - 1].day;
    return '<p class="note wnote">' + (w.length === 1 ? 'One day' : w.length + ' days') + ' here, up to ' + dateOf(end, { day: 'numeric', month: 'short', year: 'numeric' }) + ', are WHOOP\'s own numbers from your WHOOP export, measured differently from this app\'s. Days without either stay empty.</p>'; };
  let whoopMsg = '', wview = '';
  const whoopSays = (key, what) => {
    const w = WH() && WH().day(key); if (!w) return '';
    const y = w.cycle || {}, s = w.sleeps.find((x) => !x.nap) || {};
    const v = what === 'recovery' ? [['Recovery', y.rec == null ? null : y.rec + '%'], ['HRV', y.hrv == null ? null : n0(y.hrv) + ' ms'], ['Resting', y.rhr == null ? null : n0(y.rhr) + ' bpm']]
      : what === 'strain' ? [['Day strain', y.strain == null ? null : n1(y.strain)], ['Calories', y.kcal == null ? null : n0(y.kcal)], ['Activities', w.workouts.length ? w.workouts.map((x) => esc(x.name || 'Activity') + ' ' + n1(x.strain)).join(', ') : null]]
      : [['Sleep performance', s.perf == null ? null : s.perf + '%'], ['Asleep', s.asleep == null ? null : hm(s.asleep)], ['Deep / REM', s.deep == null ? null : hm(s.deep) + ' / ' + hm(s.rem)]];
    const got = v.filter((x) => x[1] != null); if (!got.length) return '';
    return '<button class="card wsays" data-tab="whoop"><h3>WHOOP said</h3>' + got.map((x) => '<div class="q"><span>' + x[0] + '</span><b class="num">' + x[1] + '</b></div>').join('') + '<p class="note">From your WHOOP export, not worked out here.</p></button>';
  };
  // WHOOP's own totals and records on one date (src/whoop.js snapshot), shown as given.
  // WHOOP's all-time activity counts from the screenshots, against the sessions its export gave with dates.
  // What is left over (recovery activities, and anything after the export ends) is kept as a total by type.
  function undated(sn) {
    const l = sn && sn.allTime && sn.allTime.activities && sn.allTime.activities.list; if (!l || !l.length) return [];
    const got = {}; (WH() ? WH().days() : []).forEach((w) => w.workouts.forEach((x) => { got[x.name] = (got[x.name] || 0) + 1; }));
    return l.map((x) => [x[0], Math.max(0, x[1] - (got[x[0]] || 0)), x[2] == null, got[x[0]] || 0]).filter((x) => x[1] > 0);
  }
  function undatedCard(sn) {
    const u = undated(sn); if (!u.length) return '';
    const rec = u.filter((x) => x[2]), oth = u.filter((x) => !x[2]), sum = (l) => l.reduce((t, x) => t + x[1], 0), row = (x) => '<div class="q"><span>' + esc(x[0]) + (x[3] ? ' <span class="dimt">' + x[3] + ' more in the export, with dates</span>' : '') + '</span><b class="num">' + x[1] + '</b></div>';
    return card('WHOOP, all time, dates not supplied', '<p class="sub"><b class="num">' + sum(u) + '</b> sessions WHOOP counts that its export gives no dates for</p><div class="wsnap">' +
      (rec.length ? '<h3>Recovery, no strain (' + sum(rec) + ')</h3>' + rec.map(row).join('') : '') + (oth.length ? '<h3>Other activities (' + sum(oth) + ')</h3>' + oth.map(row).join('') : '') + '</div>' +
      '<p class="note">WHOOP\'s totals as its app showed them on ' + dateOf(sn.key, { day: 'numeric', month: 'short', year: 'numeric' }) + ', minus the sessions in your export. Kept as totals: no dates are made up. A newer export, or a way to get them from WHOOP, would place them on their days.</p>');
  }
  // WHOOP's own weekly ages and paces, read off its Healthspan graphs (about 0.1 years either way). WHOOP's
  // numbers, kept apart from ours; they show from the first imported week to the last.
  function whoopWeeks() {
    const w = !sample && WH() && WH().healthspanWeeks ? WH().healthspanWeeks() : []; if (!w.length) return '';
    const fmt = (k) => dateOf(k, { day: 'numeric', month: 'short', year: '2-digit' }), ag = w.filter((x) => x.age != null), pc = w.filter((x) => x.pace != null), avg = (l) => l.reduce((a, x) => a + x.age, 0) / l.length;
    let b = '';
    if (ag.length > 1) { const v = ag.map((x) => x.age); b += '<h3>WHOOP age</h3>' + chart({ name: 'WHOOP age by week, from WHOOP', type: 'line', color: COL.teal, flat: true, lo: Math.floor(Math.min(...v)) - 1, hi: Math.ceil(Math.max(...v)) + 1, pts: ag.map((x) => ({ v: x.age, label: 'Week to ' + fmt(x.day), tip: n1(x.age) })), ticks: [[0, fmt(ag[0].day)], [ag.length - 1, fmt(ag[ag.length - 1].day)]], h: 150 });
      const half = ag.filter((x) => x.day > S.addDays(ag[ag.length - 1].day, -182)), before = ag.filter((x) => x.day <= S.addDays(ag[ag.length - 1].day, -182));
      b += '<div class="wsnap"><div class="q"><span>Average, last 6 months shown</span><b class="num">' + n1(avg(half)) + '</b></div>' + (before.length ? '<div class="q"><span>Average, 6 months before</span><b class="num">' + n1(avg(before)) + '</b></div>' : '') + '<div class="q"><span>Lowest</span><b class="num">' + n1(Math.min(...v)) + ' <span class="dimt">' + fmt(ag[v.indexOf(Math.min(...v))].day) + '</span></b></div></div>'; }
    if (pc.length > 1) b += '<h3>Pace of aging</h3>' + chart({ name: 'WHOOP pace of aging by week, from WHOOP', type: 'line', color: '#5aa8ff', lo: -1, hi: 3, ref: 1, pts: pc.map((x) => ({ v: x.pace, label: 'Week to ' + fmt(x.day), tip: n1(x.pace) + 'x' })), ticks: [[0, fmt(pc[0].day)], [pc.length - 1, fmt(pc[pc.length - 1].day)]], h: 130 });
    return card('WHOOP age, week by week', b + '<p class="note">WHOOP\'s own numbers, ' + ag.length + ' weeks of age and ' + pc.length + ' of pace, read off its Healthspan graphs' + (w.some((x) => x.approx) ? ', so each is about 0.1 years (or 0.1x) either way' : '') + '. Not worked out here, and not mixed with your body age above.</p>');
  }
  // Body age worked out here over WHOOP's own days: the same method as ours, but the export has no steps,
  // so that part is left out and said so. Age then is today's age less the time since.
  function whoopBodyAge() {
    const w = !sample && WH() ? WH().asDays() : []; if (!w.length) return '';
    const age = profileNow().age, end = w[w.length - 1].day, then = age ? age - (S.dayStart(today) - S.dayStart(end)) / (365.25 * 864e5) : null, h = S.bodyAge(w, end, then);
    const N = { hours: ['Hours of sleep', (v) => hm(v * 60)], consistency: ['Sleep consistency', (v) => n0(v) + '%'], easy: ['Zones 1-3 a week', hm], hard: ['Zones 4-5 a week', hm], strength: ['Strength a week', hm], rhr: ['Resting heart rate', n0] };
    const sg = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
    if (h.age == null) return card('Body age over your WHOOP year', '<p class="sub">' + (age ? 'Needs 21 nights in the 30 days up to ' + dateOf(end, { day: 'numeric', month: 'short', year: 'numeric' }) + '.' : 'Needs your age in More, Your details.') + '</p>');
    return card('Body age over your WHOOP year', '<p class="sub"><b class="num">' + n1(h.age) + '</b> <span class="dimt">' + (h.years <= 0 ? n1(-h.years) + ' years younger' : n1(h.years) + ' years older') + (h.pace != null ? ', pace ' + n1(h.pace) + 'x' : '') + '</span></p><div class="wsnap">' +
      h.rows.map((r) => '<div class="q"><span>' + (N[r.id] ? N[r.id][0] + ' <span class="dimt">' + N[r.id][1](r.value) + '</span>' : esc(r.id)) + '</span><b class="num">' + sg(r.years) + '</b></div>').join('') + '<div class="q"><span>Steps a day</span><b class="num">--</b></div></div>' +
      '<p class="note">Worked out here with this app\'s method from WHOOP\'s days, for the six months up to ' + dateOf(end, { day: 'numeric', month: 'short', year: 'numeric' }) + '. <b>Without steps</b>: WHOOP\'s export has none, so this can\'t be compared with your body age today, which counts steps. Zone time counts activities only. Not WHOOP\'s own number, which is above.</p>');
  }
  // The one-off fetch from WHOOP's developer API: connect, progress, and what came back.
  function linkCard(X) {
    const li = X.linkInfo(), r = X.linkReport(), got = Object.keys(r.kinds).length;
    let b = '<p class="sub">Fetches every record WHOOP\'s developer API gives, to look for the recovery sessions the export leaves out. You sign in on WHOOP\'s own page; this app only gets read access.</p>' +
      (li.phase === 'busy' ? '' : '<button class="ghost" data-wlink="1" style="margin-top:12px">' + (got ? 'Fetch from WHOOP again' : 'Connect WHOOP account') + '</button>') +
      (li.text ? '<p class="note wmsg">' + esc(li.text) + '</p>' : '');
    if (got) b += '<div class="wsnap"><h3>Saved from WHOOP\'s API</h3>' + Object.keys(r.kinds).sort().map((k) => '<div class="q"><span>' + esc(k) + '</span><b class="num">' + r.kinds[k] + '</b></div>').join('') +
      (r.sports.length ? '<h3>Activities by name' + (r.first ? ', ' + dateOf(r.first, { day: 'numeric', month: 'short', year: 'numeric' }) + ' to ' + dateOf(r.last, { day: 'numeric', month: 'short', year: 'numeric' }) : '') + '</h3>' + r.sports.map((x) => '<div class="q"><span>' + esc(x[0]) + '</span><b class="num">' + x[1] + '</b></div>').join('') : '') +
      '<h3>Recovery sessions with dates</h3>' + (r.recovery ? r.sessions.slice().reverse().map((x) => '<div class="q"><span>' + esc(x.name) + ' <span class="dimt">' + dateOf(x.day, { day: 'numeric', month: 'short', year: 'numeric' }) + '</span></span><b class="num">' + (x.start && x.end ? words((Date.parse(x.end) - Date.parse(x.start)) / 60000) : '--') + '</b></div>').join('') : '<p class="sub">None: WHOOP\'s API gave no sauna, stretching, cold, steam, meditation or other recovery sessions.</p>') + '</div>';
    return card('WHOOP account (one-off fetch)', b);
  }
  function snapView(sn) {
    const q = (n, v) => (v == null || v === '' ? '' : '<div class="q"><span>' + esc(n) + '</span><b class="num">' + v + '</b></div>');
    const pair = (x) => (Array.isArray(x) ? x : [x]), on = (x) => (pair(x)[1] ? ' <span class="dimt">' + esc(pair(x)[1]) + '</span>' : '');
    const was = (v, w, u) => (v == null ? null : esc(String(v)) + (u || '') + (w != null ? ' <span class="dimt">(' + esc(String(w)) + (u || '') + ' last year)</span>' : ''));
    const a = sn.allTime || {}, y = sn.year || {}, he = sn.health || {}, st = a.streaks || {}, ys = y.sleep || {}, yr = y.recovery || {}, yt = y.strain || {};
    const asOf = '<p class="note">As WHOOP\'s app showed it on ' + dateOf(sn.key, { day: 'numeric', month: 'short', year: 'numeric' }) + '. WHOOP\'s numbers, not worked out here.</p>';
    let h = '';
    if (Object.keys(a).length) h += card('WHOOP all time', '<div class="wsnap">' + q('Best sleep', a.bestSleep != null ? a.bestSleep + '%' : null) + q('Peak recovery', a.peakRecovery != null ? a.peakRecovery + '%' : null) + q('Max strain', a.maxStrain != null ? n1(a.maxStrain) : null) +
      q('Streak, 70%+ sleep', st.sleep70 != null ? st.sleep70 + ' days' : null) + q('Streak, green recovery', st.green != null ? st.green + ' days' : null) + q('Streak, 10+ strain', st.strain10 != null ? st.strain10 + ' days' : null) +
      q('Lowest resting heart rate', a.lowestRhr != null ? a.lowestRhr + ' bpm' : null) + q('Highest resting heart rate', a.highestRhr != null ? a.highestRhr + ' bpm' : null) + q('Lowest HRV', a.lowestHrv != null ? a.lowestHrv + ' ms' : null) + q('Highest HRV', a.highestHrv != null ? a.highestHrv + ' ms' : null) +
      q('Max heart rate', a.maxHr != null ? a.maxHr + ' bpm' : null) + q('Longest sleep', a.longestSleepMin != null ? hm(a.longestSleepMin) : null) + q('Lowest recovery', a.lowestRecovery != null ? a.lowestRecovery + '%' : null) + '</div>' + asOf);
    const acts = a.activities && a.activities.list;
    if (acts && acts.length) { const top = Math.max.apply(null, acts.map((x) => x[1]));
      h += card('WHOOP activities, all time', '<p class="sub"><b class="num">' + (a.activities.total != null ? a.activities.total : acts.reduce((t, x) => t + x[1], 0)) + '</b> activities</p>' + acts.map((x) => '<div class="wact"><div class="q"><span>' + esc(x[0]) + (x[2] != null ? ' <span class="dimt">' + n1(x[2]) + ' avg strain</span>' : '') + '</span><b class="num">' + x[1] + '</b></div><div class="bar"><i style="width:' + Math.max(1, Math.round(x[1] / top * 100)) + '%"></i></div></div>').join('')); h += undatedCard(sn); }
    if (Object.keys(y).length) { const zn = yt.zoneMin || [];
      h += card('WHOOP ' + esc(String(y.year || '')) + ' in review', '<div class="wsnap">' + q('Level', y.level != null ? y.level + (y.recoveries != null ? ' <span class="dimt">' + y.recoveries + ' recoveries</span>' : '') : null) + q('Day streak', y.dayStreak != null ? y.dayStreak + ' days' : null) +
        q('Best sleep', y.bestSleep ? pair(y.bestSleep)[0] + '%' + on(y.bestSleep) : null) + q('Peak recovery', y.peakRecovery ? pair(y.peakRecovery)[0] + '%' + on(y.peakRecovery) : null) + q('Max strain', y.maxStrain ? n1(pair(y.maxStrain)[0]) + on(y.maxStrain) : null) +
        q('Longest sleep', y.longestSleepMin ? hm(pair(y.longestSleepMin)[0]) + on(y.longestSleepMin) : null) + q('Lowest recovery', y.lowestRecovery ? pair(y.lowestRecovery)[0] + '%' + on(y.lowestRecovery) : null) + q('Top activity', y.topActivity ? esc(y.topActivity[0]) + ' ' + y.topActivity[1] + 'x' : null) +
        '<h3>Sleep</h3>' + q('Peak (100%)', ys.peak100 != null ? ys.peak100 + 'x' : null) + q('Perform (85-99%)', ys.perform85 != null ? ys.perform85 + 'x' : null) + q('Get by (70-84%)', ys.getBy70 != null ? ys.getBy70 + 'x' : null) + q('Under 70%', ys.under70 != null ? ys.under70 + 'x' : null) +
        q('Most sleep on', ys.mostSleepDay ? was(ys.mostSleepDay, ys.mostSleepDayLastYear) : null) + q('Total time asleep', was(ys.totalAsleepH, ys.totalAsleepHLastYear, ' h')) + q('Average time in bed', was(ys.avgInBedH, ys.avgInBedHLastYear, ' h')) +
        '<h3>Recovery</h3>' + q('Green (67-100%)', yr.green != null ? yr.green + 'x' : null) + q('Yellow (34-66%)', yr.yellow != null ? yr.yellow + 'x' : null) + q('Red (0-33%)', yr.red != null ? yr.red + 'x' : null) +
        q('Best month', was(yr.bestMonth, yr.bestMonthLastYear)) + q('Lowest month', was(yr.lowestMonth, yr.lowestMonthLastYear)) + q('Highest HRV', was(yr.highestHrv, yr.highestHrvLastYear, ' ms')) + q('Lowest resting heart rate', was(yr.lowestRhr, yr.lowestRhrLastYear, ' bpm')) +
        '<h3>Strain</h3>' + zn.map((m, i) => q('Zone ' + (i + 1), words(m))).join('') + q('Average day strain', was(yt.avgDayStrain, yt.avgDayStrainLastYear)) + q('Highest activity strain', was(yt.highestActivityStrain, yt.highestActivityStrainLastYear)) +
        q('Strength activity time', yt.strengthActivityH != null ? yt.strengthActivityH + ' h' : null) + q('Volume load', yt.volumeLoadKg != null ? (yt.volumeLoadKg / 1000).toFixed(1) + 'k kg' : null) + '</div>'); }
    if (Object.keys(he).length) { const ct = he.contributors || [], sg = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
      h += card('WHOOP Healthspan', '<div class="wsnap">' + q('WHOOP age', he.whoopAge != null ? n1(he.whoopAge) + (he.yearsYounger != null ? ' <span class="dimt">' + n1(he.yearsYounger) + ' years younger</span>' : '') : null) + q('Pace of aging', he.paceOfAging != null ? n1(he.paceOfAging) + 'x' + (he.paceTrend ? ' <span class="dimt">' + esc(he.paceTrend) + '</span>' : '') : null) + '</div>' +
        (ct.length ? '<div class="scroll"><table><tr><th>Years, by</th><th>You</th><th>Members like you</th></tr>' + ct.map((x) => '<tr><td>' + esc(x[0]) + '</td><td>' + sg(x[1]) + '</td><td>' + sg(x[2]) + '</td></tr>').join('') + (he.contributorsTotal ? '<tr><td><b>Total</b></td><td><b>' + sg(he.contributorsTotal[0]) + '</b></td><td><b>' + sg(he.contributorsTotal[1]) + '</b></td></tr>' : '') + '</table></div>' : '')); }
    return h;
  }
  function redoFrom(key) { const k = [key]; if (key < today) k.push(S.addDays(key, 1)); return refresh(k); }

  // ---------- formatting ----------
  const n0 = (v) => (v == null || isNaN(v) ? '--' : String(Math.round(v)));
  const n1 = (v) => (v == null || isNaN(v) ? '--' : v.toFixed(1));
  const pad = (n) => String(n).padStart(2, '0');
  const hm = (m) => (m == null || isNaN(m) ? '--' : Math.floor(Math.round(m) / 60) + ':' + pad(Math.round(m) % 60)); // 6:18
  const words = (m) => { const q = Math.round(m); return (q >= 60 ? Math.floor(q / 60) + ' h ' : '') + (q % 60 || q < 60 ? (q % 60) + ' min' : ''); };
  const clock = (t) => { const d = new Date(t), h = d.getHours(); return (h % 12 || 12) + ':' + pad(d.getMinutes()) + (h < 12 ? 'am' : 'pm'); };
  const big3 = (v) => (v == null ? '--' : Math.round(v).toLocaleString('en-US'));
  const dateOf = (key, o) => new Date(S.dayStart(key) + 12 * 60 * MIN).toLocaleDateString(undefined, o || { weekday: 'short', day: 'numeric', month: 'short' });
  const shortDay = (key) => dateOf(key, { day: 'numeric', month: 'short' });
  // Body age moves once a week: it is worked out for the week that ended last Sunday.
  const spanEnd = (key) => S.addDays(key, -new Date(S.dayStart(key) + 12 * 60 * MIN).getDay());
  const dayName = (key) => (key === today ? 'Today' : key === S.addDays(today, -1) ? 'Yesterday' : dateOf(key));

  // ---------- icons: our own line drawings on a 24 grid ----------
  const ICON = {
    band: 'M8.500 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM10 8h4v8h-4z',
    gear: 'M10.3 5.5L10.5 2.8L13.5 2.8L13.7 5.5L15.3 6.2L17.5 4.5L19.5 6.5L17.8 8.6L18.5 10.3L21.2 10.5L21.2 13.5L18.5 13.7L17.8 15.3L19.5 17.5L17.5 19.5L15.3 17.8L13.7 18.5L13.5 21.2L10.5 21.2L10.3 18.5L8.6 17.8L6.5 19.5L4.5 17.5L6.2 15.4L5.5 13.7L2.8 13.5L2.8 10.5L5.5 10.3L6.2 8.6L4.5 6.5L6.5 4.5L8.6 6.2zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
    alarm: 'M12 6.500a7 7 0 1 0 0 14a7 7 0 0 0 0-14M12 10v4l2.500 1.500M4 7l3-3M20 7l-3-3',
    alarm: 'M12 6.500a7 7 0 1 0 0 14a7 7 0 0 0 0-14M12 10v4l2.500 1.500M4 7l3-3M20 7l-3-3',
    bed: 'M3 19v-7M3 16h18M21 19v-4a3 3 0 0 0-3-3H3M6.5 9.500a1.700 1.700 0 1 0 .100 0M10 12V9h6a3 3 0 0 1 3 3',
    back: 'M15 4l-8 8 8 8', next: 'M9 5l7 7-7 7', info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 11v5.500M12 7.800v.100', check: 'M4.500 12.500l5 5 10-11', cross: 'M6 6l12 12M18 6L6 18', pencil: 'M4 20l1-4.500L16 4.500l3.500 3.500L8.500 19z', expand: 'M14 4h6v6M20 4l-6.500 6.500M10 20H4v-6M4 20l6.500-6.500',
    moon: 'M19.500 14.500A8 8 0 1 1 9.500 4.500a6.500 6.500 0 0 0 10 10z', nights: 'M16 14.800A6 6 0 1 1 9.200 6.600a5 5 0 0 0 6.800 8.200M14 4.200a8.500 8.500 0 1 1-6 16M18 5.600a8.500 8.500 0 0 1 .500 12.500', bars: 'M4 20h16M6 17v-4M9.300 17V8M12.600 17v-6M16 17V5M19 17v-7', sleepHeart: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M7 12.500h2.500l1.500-4 2.500 7 1.500-3H17',
    hrv: 'M3 13h3l2-6 3.500 12L15 6l2 7h4', heart: 'M12 20S4 15 4 9.200A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 8 2.200C20 15 12 20 12 20z', zlow: 'M12 20S4 15 4 9.200A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 8 2.200C20 15 12 20 12 20zM6.500 14h11M5 11h14', zhigh: 'M12 20S4 15 4 9.200A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 8 2.200C20 15 12 20 12 20zM4.500 11l4-1 3.500 3 3-4 4.500 1',
    lungs: 'M12 4v8M12 10c-2 0-2.500-4-4.500-4C5 6 3.500 11.500 3.500 16c0 3 1.500 3.500 3.500 3 2.500-.600 3.500-1 3.500-3.500V11M12 10c2 0 2.500-4 4.500-4C19 6 20.500 11.500 20.500 16c0 3-1.500 3.500-3.500 3-2.500-.600-3.500-1-3.500-3.500V11', temp: 'M10 13.500V5.500a2 2 0 0 1 4 0v8a4 4 0 1 1-4 0M12 10v6', drop: 'M12 3.500s6 6.500 6 10.500a6 6 0 0 1-12 0c0-4 6-10.500 6-10.500z',
    weight: 'M7 6v12M17 6v12M4 9v6M20 9v6M7 12h10', shoe: 'M4 6c1 2 3 2 4.500 1l3 5 6 2.500c2 .800 2.500 2 2.500 4H4zM4 15.500h9', flame: 'M12 3c1 4 5.500 5.500 5.500 11a5.500 5.500 0 0 1-11 0c0-2.500 1.500-3.500 2-5.500 1.500 1 2 2 2 3C12 9.500 12.500 6 12 3z', bolt: 'M13 3L5 14h6l-1 7 8-11h-6z', sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 3v1.500M12 19.500V21M3 12h1.500M19.500 12H21M5.600 5.600l1.100 1.100M17.300 17.300l1.100 1.100M5.600 18.400l1.100-1.100M17.300 6.700l1.100-1.100',
    wave: 'M3 12c2 0 2-5 4.500-5S10 17 12.500 17 15 7 17 7s2 5 4 5', book: 'M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2zM9 9h6M9 13h6', person: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4 21c1-5 4-7 8-7s7 2 8 7', band: 'M8 7h8v10H8zM9 7l.500-4h5l.500 4M9 17l.500 4h5l.500-4', chat: 'M12 3l2.200 6.200L20.500 12l-6.300 2.300L12 21l-2.200-6.700L3.500 12l6.300-2.800z', walk: 'M13 3.500a1.500 1.500 0 1 0 .100 0M12.500 8.500l-1 6 3 2.500 1 4.500M11.500 14.500L9 21M8 12.500l1.500-3.500 3-.500 2.500 3 2.500 1', racket: 'M8.500 4a5.500 5.500 0 1 0 0 11 5.500 5.500 0 0 0 0-11M12.500 13.500L20 21M5 7.500h7.200M3.200 11.200h10.300M6.800 4.500v10M10.600 4.700v9.800M20 5.500a1.200 1.200 0 1 0 .100 0', stretch: 'M12 3a1.500 1.500 0 1 0 .100 0M5 4l4.500 5.500L12 10l2.500-.500L19 4M12 10v5l-3.500 6M12 15l3.500 6', swim: 'M17 7a1.700 1.700 0 1 0 .100 0M4 14l5-6 4 1.500 2.500 4.500M3 18c2 0 2-1.500 4.500-1.500S10 18 12 18s2.500-1.500 4.500-1.500S19 18 21 18', bike: 'M6 13a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7M18 13a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7M6 16.500l3.500-7h5l3.500 7M9.500 9.500l3 7M14 6h2.500', gauge: 'M4.500 18a9 9 0 1 1 15 0M12 13.500l4-4', zoomIn: 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13M15.500 15.500L20 20M10.500 7.500v6M7.500 10.500h6', zoomOut: 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13M15.500 15.500L20 20M7.500 10.500h6', clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3.500 2', run: 'M14.500 4.500a1.500 1.500 0 1 0 .100 0M9 9l4-1.500 2 4 3 1M13 7.500l-2 6 3.500 2.500.500 5M11 13.500l-1.500 4-4 1.500', target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8',
  };
  const ic = (n) => '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="' + (n === 'moonFull' ? ICON.moon + '" fill="currentColor' : ICON[n]) + '"/></svg>';

  // ---------- pieces ----------
  // A piece of a ring from a to b (shares of a turn, clockwise from the top)
  // with slightly rounded corners. The box is 100 wide.
  function sector(a, b, w) {
    const k = 0.9, ro = 50 - k, ri = 50 - w + k, p = (r, t) => (50 + r * Math.sin(2 * Math.PI * t)).toFixed(3) + ' ' + (50 - r * Math.cos(2 * Math.PI * t)).toFixed(3);
    const i = k / (2 * Math.PI * ro); a += i; b = Math.max(a + 0.002, b - i);
    if (b - a > 0.995) b = a + 0.995;
    const l = b - a > 0.5 ? 1 : 0;
    return 'M' + p(ro, a) + 'A' + ro + ' ' + ro + ' 0 ' + l + ' 1 ' + p(ro, b) + 'L' + p(ri, b) + 'A' + ri + ' ' + ri + ' 0 ' + l + ' 0 ' + p(ri, a) + 'Z';
  }
  function ring(o) { // o: { frac, color, w, band: [a, b], tick, inner }
    const w = o.w, piece = (a, b, c, extra) => '<path d="' + sector(a, b, w) + '" fill="' + c + '" stroke="' + c + '" stroke-width="1.8" stroke-linejoin="round"' + (extra || '') + '/>';
    const r = 50 - w / 2, t = o.tick, q = (rr) => (50 + rr * Math.sin(2 * Math.PI * t)).toFixed(2) + ' ' + (50 - rr * Math.cos(2 * Math.PI * t)).toFixed(2);
    return '<div class="ring"><svg viewBox="0 0 100 100" aria-hidden="true">' + (o.learn ? '' : '<circle cx="50" cy="50" r="' + r + '" fill="none" stroke="' + COL.track + '" stroke-width="' + w + '"/>') +
      (o.learn ? Array.from({ length: o.learn[1] }, (_, i) => piece(i / o.learn[1] + 0.012, (i + 1) / o.learn[1] - 0.012, i < o.learn[0] ? '#c3cace' : COL.track)).join('') : '') +
      (o.band ? piece(o.band[0], Math.min(1, o.band[1]), '#596064') : '') +
      (o.frac == null ? '' : o.frac >= 0.999 ? '<circle cx="50" cy="50" r="' + r + '" fill="none" stroke="' + o.color + '" stroke-width="' + w + '"/>' : piece(0, Math.max(0.012, o.frac), o.color, ' class="fill" data-f="' + Math.max(0.012, o.frac) + '" data-w="' + w + '"')) +
      (t == null ? '' : '<path d="M' + q(50) + 'L' + q(50 - w) + '" stroke="#fff" stroke-width="1.3"/>') + '</svg><div class="in">' + o.inner + '</div></div>';
  }
  // Rings fill up when a screen opens, not on every refresh.
  function sweep() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const els = [...document.querySelectorAll('.ring .fill')], t0 = performance.now();
    const step = (now) => {
      const x = Math.min(1, (now - t0) / 800), e = 1 - Math.pow(1 - x, 3);
      els.forEach((p) => p.setAttribute('d', sector(0, Math.max(0.012, p.dataset.f * e), Number(p.dataset.w))));
      if (x < 1 && els.some((p) => p.isConnected)) requestAnimationFrame(step);
    };
    if (els.length) requestAnimationFrame(step);
  }
  // Once the big rings scroll away, small ones stay at the top.
  const mini = (d) => '<div class="mini" id="mini" aria-hidden="true">' + [['sleep', d.sleepPct == null ? null : d.sleepPct / 100, COL.sleep, 'Sleep'], ['recovery', d.recovery == null ? null : d.recovery / 100, COL[d.band], 'Recovery'], ['strain', d.strain == null ? null : d.strain / 21, COL.strain, 'Strain']].map((q) => '<button tabindex="-1" data-tab="' + q[0] + '">' + ring({ frac: q[1], color: q[2], w: 11, inner: '' }).replace('class="fill"', '') + q[3] + '</button>').join('') + '</div>';
  addEventListener('scroll', () => { const m = $('mini'); if (m) m.classList.toggle('on', scrollY > 170); }, { passive: true });
  const NAME = 'STRAP';
  const hero = (o) => '<section class="big">' + ring({ frac: o.frac, color: o.color, w: 6, learn: o.learn, band: o.band, tick: o.tick, inner: '<div class="word">' + NAME + '</div><div class="n">' + o.text + '</div><div class="l">' + o.label + '</div>' + (o.level == null ? '' : levels(o.level)) }) + (o.sub ? '<div class="s">' + o.sub + '</div>' : '') + '</section>';
  const levels = (n) => '<span class="lv">' + ['l0', 'l1', 'l2'].map((c, i) => '<i' + (i === n ? ' class="' + c + '"' : '') + '></i>').join('') + '</span>';
  const card = (title, body, cls) => '<section class="card' + (cls ? ' ' + cls : '') + '">' + (title ? '<h2>' + title + '</h2>' : '') + body + '</section>';
  const arrow = (x) => (!x || x.dir == null ? '<i class="ar no"></i>' : x.dir === 0 ? '<i class="ar dot" title="typical"></i>' : '<i class="ar ' + (x.dir > 0 ? 'up' : 'dn') + (x.good > 0 ? ' g' : x.good < 0 ? ' b' : '') + '" title="' + (x.dir > 0 ? 'above' : 'below') + ' your last 30 days"></i>');
  // o: { icon, name, sub, value, was, arrow, extra, tab, metric, act }
  const row = (o) => { const to = o.metric ? ' data-metric="' + o.metric + '"' : o.tab ? ' data-tab="' + o.tab + '"' : ''; return '<' + (to ? 'button' : 'div') + ' class="m"' + to + '>' + (o.icon ? '<span class="ic">' + ic(o.icon) + '</span>' : '') + '<span class="lab">' + esc(o.name) + (o.sub ? '<em>' + esc(o.sub) + '</em>' : '') + '</span>' + (o.extra || '') + (o.value == null ? '' : '<span class="v">' + o.value + (o.was ? '<small>' + o.was + '</small>' : '') + '</span>') + (o.arrow === undefined ? '' : '<span class="ar-w">' + arrow(o.arrow) + '</span>') + '</' + (to ? 'button' : 'div') + '>'; };
  const VS = '<div class="legend"><i class="ar up g"></i><i class="ar dn b"></i><span><b>Today</b> vs. prior 30 days</span></div>';
  const LV = '<div class="legend"><i class="k" style="background:' + COL.warn + '"></i>Poor<i class="k" style="background:#8d9498"></i>Sufficient<i class="k" style="background:' + COL.teal + '"></i>Optimal</div>';
  const gbox = (text, link, tab) => '<button class="gbox" data-tab="' + tab + '">' + text + '<span>' + link + '<svg viewBox="0 0 17 12" aria-hidden="true"><path d="M1 6h15M11 1l5 5-5 5"/></svg></span></button>';
  

  const charts = [];
  // type 'line' or 'bar'; pts: [{ v, label, tip, color }]; one series each.
  // o.values prints the number above each point, as the weekly charts do.
  function chart(o) {
    const id = charts.push(o) - 1;
    const W = 340, H = o.h || 140, L = 26, B = 18, T = o.marks ? 20 : o.values ? 18 : 6, n = o.pts.length, vals = o.pts.map((p) => p.v).filter((v) => v != null);
    if (!vals.length && !o.frame) return '<p class="sub">' + (o.empty || 'No data for this period.') + '</p>';
    const lo = o.lo != null ? o.lo : Math.floor((Math.min.apply(null, vals) - 3) / 5) * 5, hi = o.hi != null ? o.hi : Math.ceil((Math.max.apply(null, vals) + 3) / 5) * 5;
    const x = (i) => L + ((W - L) * (i + 0.5)) / n, y = (v) => (H - B - T) * (1 - (v - lo) / (hi - lo)) + T;
    let g = '';
    (o.grid || [lo, (lo + hi) / 2, hi]).forEach((v) => { g += '<line x1="' + L + '" x2="' + W + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#fff" stroke-opacity=".09"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + (o.ax ? o.ax(v) : hi - lo < 6 ? Math.round(v * 10) / 10 : Math.round(v)) + '</text>'; });
    if (o.usual) g += '<rect x="' + L + '" width="' + (W - L) + '" y="' + y(Math.min(hi, o.usual[1])) + '" height="' + (y(Math.max(lo, o.usual[0])) - y(Math.min(hi, o.usual[1]))) + '" fill="#fff" fill-opacity=".06"/>';
    (o.spans || []).forEach((q) => { g += '<rect x="' + (L + (W - L) * q[0]).toFixed(1) + '" width="' + Math.max(1.5, (W - L) * (q[1] - q[0])).toFixed(1) + '" y="' + T + '" height="' + (H - B - T) + '" fill="' + o.spanColor + '" fill-opacity=".3"/>'; });
    // a night or an activity: a solid bar along the top edge, its icon above, shading below, and a line where a night ends
    let iconAt = -99;
    (o.marks || []).forEach((q) => { const xa = Math.max(L, x(q.a) - 1), xb = Math.min(W, x(q.b) + 1), w = Math.max(2, xb - xa), ix = Math.min(W - 13, Math.max(L, iconAt + 14, (xa + xb) / 2 - 7)); iconAt = ix; const mid = 'm' + id + '_' + Math.round(xa); g += '<defs><linearGradient id="' + mid + '" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="' + q.color + '" stop-opacity=".2"/><stop offset="1" stop-color="' + q.color + '" stop-opacity=".03"/></linearGradient></defs><rect x="' + xa + '" width="' + w + '" y="' + T + '" height="' + (H - B - T) + '" fill="url(#' + mid + ')"/><rect x="' + xa + '" width="' + w + '" y="' + (T - 1) + '" height="2.2" fill="' + q.color + '"/>' + (q.line ? '<line x1="' + xb + '" x2="' + xb + '" y1="' + T + '" y2="' + (H - B) + '" stroke="#fff" stroke-opacity=".2"/>' : '') + '<g transform="translate(' + ix + ' ' + (T - 18) + ') scale(.583)"><path d="' + ICON[q.icon] + '" fill="' + (q.icon === 'moon' ? '#fff' : 'none') + '" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></g>'; });
    if (o.at != null) g += '<line x1="' + x(o.at) + '" x2="' + x(o.at) + '" y1="' + T + '" y2="' + (H - B) + '" stroke="#fff" stroke-opacity=".7" stroke-dasharray="3 3"/><circle cx="' + x(o.at) + '" cy="' + (H - B) + '" r="2" fill="#fff"/>';
    if (o.now) g += '<rect x="' + (x(n - 1) - 15) + '" width="30" y="0" height="' + (H + 8) + '" rx="5" fill="#fff" fill-opacity=".08"/>';
    const label = (p, i, top) => { if (o.values && p.v != null) g += '<text class="vl" x="' + x(i) + '" y="' + top + '" text-anchor="middle">' + o.values(p.v, p) + '</text>'; };
    const peak = (i) => { const q = [o.pts[i - 1], o.pts[i + 1]].filter((p) => p && p.v != null).map((p) => p.v); return !q.length || q.reduce((a, v) => a + v, 0) / q.length <= o.pts[i].v; };
    if (o.type === 'bar') {
      const w = Math.min(26, ((W - L) / n) * 0.72);
      o.pts.forEach((p, i) => {
        if (p.v == null) return;
        if (!p.v && !lo) return label(p, i, y(lo) - 5);
        const h = Math.max(2, y(lo) - y(p.v)), r = Math.min(4, w / 2, h), l = x(i) - w / 2, b = y(lo);
        g += '<path d="M' + l + ' ' + b + 'v' + (r - h) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'h' + (w - 2 * r) + 'q' + r + ' 0 ' + r + ' ' + r + 'v' + (h - r) + 'z" fill="' + (p.color || o.color) + '"/>';
        if (p.parts && p.v > 0) { let up = p.parts[0][0]; p.parts.slice(1).forEach((q) => { if (!(q[0] > 0)) return; const y1 = y(up + q[0]), y0 = y(up), last = up + q[0] >= p.v - 1e-6; up += q[0]; g += last && y0 - y1 > r ? '<path d="M' + l + ' ' + y0 + 'v' + (r - (y0 - y1)) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'h' + (w - 2 * r) + 'q' + r + ' 0 ' + r + ' ' + r + 'v' + (y0 - y1 - r) + 'z" fill="' + q[1] + '"/>' : '<rect x="' + l + '" width="' + w + '" y="' + y1 + '" height="' + (y0 - y1) + '" fill="' + q[1] + '"/>'; g += '<rect x="' + l + '" width="' + w + '" y="' + (y0 - 0.75) + '" height="1.5" fill="#1b1f22"/>'; }); }
        label(p, i, b - h - 5);
      });
    } else {
      let d = '', on = false, dots = '';
      o.pts.forEach((p, i) => {
        if (p.v == null) { on = false; return; }
        d += (on ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.v).toFixed(1); on = true;
        const alone = (!i || o.pts[i - 1].v == null) && (i === n - 1 || o.pts[i + 1].v == null);
        if ((alone && !o.segs) || n <= 31) dots += '<circle cx="' + x(i) + '" cy="' + y(p.v) + '" r="' + (n <= 7 ? 3.5 : n <= 31 ? 2.4 : 1) + '" fill="#121619" stroke="' + (p.color || o.color) + '" stroke-width="' + (n <= 7 ? 2 : 1.6) + '"/>';
        label(p, i, y(p.v) + (o.two && !(peak(i) && y(p.v) - y(o.two.v[i]) > 28) ? 17 : -9));
      });
      const gid = 'g' + id, flat = d.split('M').slice(1).map((q) => { const xs = q.match(/[\d.]+(?= )/g); return 'M' + q + 'L' + xs[xs.length - 1] + ' ' + y(lo) + 'L' + xs[0] + ' ' + y(lo) + 'Z'; }).join('');
      if (!o.levels && !o.flat && !o.usual && !o.segs && n > 7) g += '<defs><linearGradient id="' + gid + '" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="' + o.color + '" stop-opacity=".28"/><stop offset="1" stop-color="' + o.color + '" stop-opacity="0"/></linearGradient></defs><path d="' + flat + '" fill="url(#' + gid + ')"/>';
      if (o.levels) g += '<defs><linearGradient id="' + gid + '" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="' + y(lo) + '" y2="' + y(hi) + '">' + o.levels.map((q) => '<stop offset="' + q[0] + '" stop-color="' + q[1] + '"/>').join('') + '</linearGradient></defs>';
      g += '<path d="' + d + '" fill="none" stroke="' + (o.levels ? 'url(#' + gid + ')' : o.color) + '" stroke-width="' + (n > 100 ? 1.6 : 2) + '"' + (o.segs ? ' stroke-opacity=".3"' : '') + ' stroke-linejoin="round" stroke-linecap="round"/>' + dots;
    }
    (o.segs || []).forEach((q) => { const y1 = y(q.v), xa = x(q.a), xb = Math.max(xa + 8, x(q.b)); g += '<line x1="' + xa + '" x2="' + xb + '" y1="' + y1 + '" y2="' + y1 + '" stroke="' + q.color + '" stroke-width="2.5"/><text class="vl" x="' + (xa + xb) / 2 + '" y="' + (y1 - 6) + '" text-anchor="middle">' + q.text + '</text>' + (q.sub ? '<text class="vl" x="' + (xa + xb) / 2 + '" y="' + (y1 + 14) + '" text-anchor="middle" style="font-size:11px;fill:' + q.color + '">' + q.sub + '</text>' : ''); });
    if (o.avg != null && o.avg >= lo && o.avg <= hi) g += '<line x1="' + L + '" x2="' + W + '" y1="' + y(o.avg) + '" y2="' + y(o.avg) + '" stroke="#fff" stroke-opacity=".75" stroke-dasharray="3 3"/><rect x="-4" y="' + (y(o.avg) - 8) + '" width="32" height="16" rx="3" fill="#fff"/><text x="12" y="' + (y(o.avg) + 3.5) + '" text-anchor="middle" style="fill:#121619;font-size:9.5px;font-weight:700">AVG.</text>';
    if (o.ref != null) g += '<line x1="' + L + '" x2="' + W + '" y1="' + y(o.ref) + '" y2="' + y(o.ref) + '" stroke="#fff" stroke-opacity=".85" stroke-width="1.6"/>';
    if (o.two) { let d = '', on = false; o.two.v.forEach((v, i) => { if (v == null) { on = false; return; } d += (on ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); on = true; if (n <= 7) { g += '<circle cx="' + x(i) + '" cy="' + y(v) + '" r="3" fill="' + o.two.color + '"/>'; if (o.values) g += '<text class="vl" x="' + x(i) + '" y="' + (y(v) + (o.pts[i].v == null || v >= o.pts[i].v ? -9 : 17)) + '" text-anchor="middle" style="fill:' + o.two.color + '">' + o.values(v) + '</text>'; } }); g += '<path d="' + d + '" fill="none" stroke="' + o.two.color + '" stroke-width="2" stroke-linejoin="round"/>'; }
    if (o.edges) { const e = o.edges.map(x); g += '<rect x="' + L + '" width="' + Math.max(0, e[0] - L) + '" y="' + T + '" height="' + (H - B - T) + '" fill="#1b1f22" fill-opacity=".5" class="veil"/><rect x="' + e[1] + '" width="' + Math.max(0, W - e[1]) + '" y="' + T + '" height="' + (H - B - T) + '" fill="#1b1f22" fill-opacity=".5" class="veil"/>' + e.map((q) => '<line x1="' + q + '" x2="' + q + '" y1="' + T + '" y2="' + (H - B) + '" stroke="#fff" stroke-opacity=".8" stroke-dasharray="3 3"/><circle cx="' + q + '" cy="' + (H - B) + '" r="2" fill="#fff"/>').join(''); }
    (o.ticks || []).forEach((t) => { g += '<text x="' + x(t[0]) + '" y="' + (H + 2) + '" text-anchor="' + (n < 10 ? 'middle' : t[0] < n * 0.1 ? 'start' : t[0] > n * 0.9 ? 'end' : 'middle') + '"' + (t[2] ? ' style="fill:#fff;font-weight:700"' : '') + '>' + esc(t[1]) + '</text>'; });
    return '<div class="chart" data-c="' + id + '" role="img" aria-label="' + esc(o.name) + '"><svg viewBox="0 0 ' + W + ' ' + (H + 6) + '">' + g + '<line class="x" y1="' + T + '" y2="' + (H - B) + '" stroke="#fff" stroke-width="1" visibility="hidden"/></svg><div class="tip" hidden></div></div>';
  }
  document.addEventListener('pointermove', touch); document.addEventListener('pointerdown', touch);
  function touch(e) {
    const el = e.target.closest && e.target.closest('.chart[data-c]');
    document.querySelectorAll('.chart[data-c]').forEach((c) => { if (c !== el) { c.querySelector('.tip').hidden = true; c.querySelector('.x').setAttribute('visibility', 'hidden'); } });
    if (!el) return;
    const o = charts[el.dataset.c], b = el.getBoundingClientRect(), n = o.pts.length, L = 26, W = 340;
    const px = ((e.clientX - b.left) / b.width) * W, i = Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L)) * n - 0.5)));
    const p = o.pts[i], tp = el.querySelector('.tip'), x = L + ((W - L) * (i + 0.5)) / n, line = el.querySelector('.x');
    tp.textContent = p.label + ': ' + (p.v == null ? 'no data' : p.tip || n0(p.v)); tp.hidden = false;
    tp.style.left = Math.max(18, Math.min(82, (x / W) * 100)) + '%';
    line.setAttribute('x1', x); line.setAttribute('x2', x); line.setAttribute('visibility', 'visible');
  }
  // The hours of a day, with the time you woke up in place of the nearest one.
  const hours = (d) => { const w = d.sleep && S.dayKey(d.sleep.wake) === d.day ? Math.floor((d.sleep.wake - S.dayStart(d.day)) / (5 * MIN)) : null, l = [0, 6, 12, 18].map((h) => [h * 12, ['12am', '6am', '12pm', '6pm'][h / 6]]); return w == null || w > 280 ? l : l.filter((q) => Math.abs(q[0] - w) > 40).concat([[w, clock(d.sleep.wake)]]); };
  const dayCurve = (d, big) => chart({ name: 'Heart rate through the day', type: 'line', color: COL.strain, empty: 'No heart rate recorded on this day.', marks: dayMarks(d), h: big ? 150 : 160,
    pts: Array.from({ length: 288 }, (_, i) => ({ v: d.curve ? d.curve[i] : null, label: clock(S.dayStart(d.day) + i * 5 * MIN), tip: (d.curve && d.curve[i]) + ' bpm' })), ticks: hours(d) });
  const heartStats = (d) => { const v = (d.curve || []).filter((x) => x != null), one = (n, x) => '<div><div class="lab">' + n + '</div><div class="num">' + x + '</div></div>'; return '<div class="two hs">' + one('Lowest', v.length ? n0(Math.min(...v)) : '--') + one('Average', v.length ? n0(S.mean(v)) : '--') + one('Highest', v.length ? n0(Math.max(...v, d.max || 0)) : '--') + '</div>'; };
  const heartCard = (d) => '<section class="card"><button class="ch" data-tab="heart"><h2>Heart rate</h2><span class="dimt">' + ic('expand') + '</span></button>' + dayCurve(d) + heartStats(d) + '</section>';
  const dayPill = () => '<button data-go="-1" aria-label="Previous day"' + (view <= S.addDays(today, -HISTORY) ? ' disabled' : '') + '>' + ic('back') + '</button><span>' + dayName(view) + '</span><button data-go="1" aria-label="Next day"' + (view >= today ? ' disabled' : '') + '>' + ic('next') + '</button>';
  const dayNav = () => '<div class="day" style="margin:-6px 0 12px">' + dayPill() + '</div>';

  // Two lines for a week: strain on its own scale, recovery on its own. Every
  // point carries its number, so neither line needs an axis.
  function strainRecovery() {
    const ds = last(7), W = 340, H = 150, x = (i) => 24 + i * ((W - 48) / 6), ys = (v) => 116 - (v / 21) * 90, yr = (v) => 116 - v * 0.9;
    if (!ds.some((d) => d.strain != null || d.recovery != null)) return '<p class="sub">Your week draws itself here once strain or recovery has a score.</p>';
    let g = '', a = '', b = '', dots = '', oa = false, ob = false;
    ds.forEach((d, i) => {
      g += '<line x1="' + x(i) + '" x2="' + x(i) + '" y1="16" y2="134" stroke="#fff" stroke-opacity=".07"/><text x="' + x(i) + '" y="150" text-anchor="middle">' + dateOf(d.day, { weekday: 'short' }) + '</text>';
      const s = d.strain, r = d.recovery, up = s != null && (r == null || ys(s) <= yr(r));
      if (s != null) { a += (oa ? 'L' : 'M') + x(i) + ' ' + ys(s); oa = true; dots += '<circle cx="' + x(i) + '" cy="' + ys(s) + '" r="3.5" fill="#121619" stroke="' + COL.strain + '" stroke-width="2"/><text class="vl" x="' + x(i) + '" y="' + (ys(s) + (up ? -8 : 17)) + '" text-anchor="middle" style="fill:#5cbcf5">' + n1(s) + '</text>'; } else oa = false;
      if (r != null) { b += (ob ? 'L' : 'M') + x(i) + ' ' + yr(r); ob = true; dots += '<circle cx="' + x(i) + '" cy="' + yr(r) + '" r="4" fill="' + COL[d.band] + '"/><text class="vl" x="' + x(i) + '" y="' + (yr(r) + (up ? 17 : -8)) + '" text-anchor="middle">' + r + '%</text>'; } else ob = false;
    });
    return '<div class="chart" role="img" aria-label="Strain and recovery this week"><svg viewBox="0 0 ' + W + ' ' + (H + 4) + '">' + g + '<path d="' + a + '" fill="none" stroke="' + COL.strain + '" stroke-width="2"/><path d="' + b + '" fill="none" stroke="#8d969b" stroke-width="1.5"/>' + dots + '</svg></div>' + '<div class="legend"><i class="k" style="background:' + COL.strain + '"></i>Strain<i class="k" style="background:' + COL.good + '"></i>Recovery</div>';
  }

  // Sleep stages as steps through the night.
  function hypnogram(s, only) {
    if (!s.stages) return '<p class="sub">Needs at least 80% of the night recorded.</p>';
    const W = 340, y = { w: 12, r: 40, l: 68, d: 96 }, st = nightOf(s), n = st.length, x = (i) => (W * i) / n, runs = [];
    for (let i = 0; i < n; i++) { const c = st[i], q = runs[runs.length - 1]; if (q && q[0] === c) q[2] = i + 1; else runs.push([c, i, i + 1]); }
    return '<div class="chart" role="img" aria-label="Sleep stages through the night"><svg viewBox="0 0 ' + W + ' 128">' + runs.map((r, k) => (k ? '<line x1="' + x(r[1]) + '" x2="' + x(r[1]) + '" y1="' + (y[runs[k - 1][0]] + 7) + '" y2="' + (y[r[0]] + 7) + '" stroke="#fff" stroke-opacity=".16"/>' : '') + '<rect x="' + x(r[1]) + '" y="' + y[r[0]] + '" width="' + Math.max(1.2, x(r[2]) - x(r[1])) + '" height="14" rx="2" fill="' + STAGE[r[0]][1] + '"' + (only && only !== r[0] ? ' opacity=".22"' : '') + '/>').join('') +
      '<text x="0" y="126">In bed ' + clock(lying(s)) + '</text><text x="' + W + '" y="126" text-anchor="end">' + clock(s.wake) + '</text></svg></div>';
  }
  const barRow = (name, color, min, share, sub) => '<div class="st5"><div><u style="background:' + color + '"></u>' + name.toUpperCase() + '<em>' + sub + '</em><span class="num">' + hm(min) + '</span></div><div class="bar"><i style="width:' + Math.max(0, Math.min(100, share)) + '%;background:' + color + '"></i></div></div>';

  // ---------- one night, read the way WHOOP reads it ----------
  // Shares of the night WHOOP gives for healthy adults: light about 50%, REM 20 to 25%, deep 15 to 25%, awake about 5%.
  // They stand in until four nights give your own range.
  const ADULT = { w: [2, 8], l: [45, 55], d: [15, 25], r: [20, 25] };
  const STAGE_ABOUT = { w: 'Short wake-ups are normal, and most are forgotten by morning.', l: 'It is the bridge between the other stages, and the largest part of any night.', d: 'This is when the body repairs itself. Most of it comes early in the night.', r: 'This is when the brain sorts memories and learning. Most of it comes towards morning.' };
  let stageOn = null;
  // The whole time in bed: lying still before falling asleep counts as awake, as it does in efficiency.
  const nightOf = (s) => 'w'.repeat(Math.round(2 * (s.lay || 0))) + s.stages, inBed = (s) => s.stages.length / 2 + (s.lay || 0), minOf = (s, c) => s.min[c] + (c === 'w' ? s.lay || 0 : 0), lying = (s) => s.bed - (s.lay || 0) * MIN;
  const share = (s, c) => (100 * minOf(s, c)) / inBed(s);
  function stageRange(c) { const u = S.usual(days, view, (d) => (d.sleep && d.sleep.min ? share(d.sleep, c) : null), 1.5); return u.lo != null ? { lo: u.lo, hi: u.hi, own: true } : { lo: ADULT[c][0], hi: ADULT[c][1], own: false, n: u.n }; }
  const against = (v, q) => (Math.round(v) < Math.round(q.lo) ? 'Below' : Math.round(v) > Math.round(q.hi) ? 'Above' : 'In range');
  function stageRows(s) {
    return ['w', 'l', 'd', 'r'].map((c) => {
      const v = share(s, c), q = stageRange(c), on = stageOn === c;
      const hr = on ? S.mean(s.curve.filter((x, i) => x != null && s.stage5 && s.stage5[i] === c)) : null;
      return '<button class="st5 sr' + (on ? ' on' : '') + '" data-stage="' + c + '" aria-pressed="' + on + '"><div><u style="background:' + STAGE[c][1] + '"></u>' + STAGE[c][0].toUpperCase() + '<em>' + against(v, q) + '</em><em class="pc">' + n0(v) + '%</em><span class="num">' + hm(minOf(s, c)) + '</span></div><div class="rb"><i style="width:' + Math.min(100, v) + '%;background:' + STAGE[c][1] + '"></i><b style="left:' + q.lo + '%;width:' + Math.min(100 - q.lo, q.hi - q.lo) + '%"></b></div>' +
        (on ? '<p class="sub">' + (q.own ? 'Your usual is ' : 'Most adults get ') + n0(q.lo) + ' to ' + n0(q.hi) + '% of the time in bed.' + (hr > 0 ? ' Your heart rate averaged ' + n0(hr) + ' bpm here.' : '') + ' ' + STAGE_ABOUT[c] + '</p>' : '') + '</button>';
    }).join('');
  }
  function stageSpans(s) { // where the chosen stage was, as shares of the night
    const out = [], st = s.stages ? nightOf(s) : '', n = st.length;
    if (stageOn) for (let i = 0; i < n; i++) if (st[i] === stageOn) { const q = out[out.length - 1]; if (q && q[1] === i / n) q[1] = (i + 1) / n; else out.push([i / n, (i + 1) / n]); }
    return out;
  }
  // What helped and what held the night back. Each line is a fixed rule on a real number.
  function nightRead(d) {
    const s = d.sleep, out = [], add = (l, name, text) => { if (l != null) out.push([l, name, text]); };
    if (!s || s.asleep == null) return out;
    if (d.hoursPct != null) { const gap = d.need.total - s.asleep; add(S.levelOf('hours', d.hoursPct), 'Hours', d.hoursPct < 85 ? hm(gap) + ' short of the ' + hm(d.need.total) + ' you needed.' : gap > 5 ? hm(s.asleep) + ' of the ' + hm(d.need.total) + ' you needed.' : 'You got the ' + hm(d.need.total) + ' you needed.'); }
    if (d.efficiency != null) add(S.levelOf('efficiency', d.efficiency), 'Efficiency', 'You slept ' + n0(d.efficiency) + '% of your time in bed.');
    if (s.min && !doubt(s)) { // stages are estimates, so only a clear gap counts
      const v = share(s, 'd') + share(s, 'r'), u = S.usual(days, view, (x) => (x.sleep && x.sleep.min ? share(x.sleep, 'd') + share(x.sleep, 'r') : null), 3), lo = u.lo != null ? u.lo : 35;
      add(v >= lo ? 2 : u.lo == null || v >= lo - 7 ? 1 : 0, 'Restorative sleep', hm(s.min.d + s.min.r) + ' of deep and REM, about ' + n0(v) + '% of your time in bed.');
    }
    if (d.sleepStress && !d.sleepStress.early) add(S.levelOf('stress', d.sleepStress.pct), 'Stress asleep', d.sleepStress.pct ? 'High for ' + n0(d.sleepStress.pct) + '% of the night.' : 'Never high during the night.');
    if (s.latency >= 5) add(s.latency <= 20 ? 2 : s.latency <= 45 ? 1 : 0, 'Falling asleep', 'It took about ' + words(s.latency) + '.'); // under five minutes can also mean you were very tired
    if (s.min && s.wakes != null) { const w = s.lay ? s.min.w : Math.max(0, s.min.w - (s.latency || 0)); add(w <= 20 ? 2 : w <= 50 ? 1 : 0, 'Staying asleep', (s.wakes ? 'Awake for ' + words(Math.round(w)) + ' across ' + s.wakes + (s.wakes > 1 ? ' wake events' : ' wake event') + ' after you fell asleep.' : 'No wake events after you fell asleep.') + (s.lay ? ' That leaves out the ' + words(s.lay) + ' it took to fall asleep.' : '')); }
    if (d.consistency != null) add(S.levelOf('consistency', d.consistency), 'Consistency', 'Your sleep and wake times were ' + n0(d.consistency) + '% alike over four days.');
    if (d.need.debt >= 15) add(d.need.debt >= 45 ? 0 : 1, 'Sleep debt', 'You started the night ' + hm(d.need.debt) + ' behind.');
    return out.sort((a, b) => b[0] - a[0]);
  }
  function nightCard(d) {
    const l = nightRead(d); if (!l.length) return '';
    const tag = [['Held you back', 'b'], ['Room to improve', 'k'], ['Helped', 'g']], n = days.filter((x) => x.day < view && x.sleep && x.sleep.min).length;
    return '<section class="card nr"><h2>What shaped your night</h2>' + [2, 1, 0].map((k) => { const a = l.filter((x) => x[0] === k); return a.length ? '<h4 class="' + tag[k][1] + '">' + tag[k][0] + '</h4>' + a.map((x) => '<div><b>' + x[1] + '</b><span>' + x[2] + '</span></div>').join('') : ''; }).join('') +
      (n < 4 ? '<p class="note">After 4 earlier nights, this compares you with your own usual' + (d.consistency == null ? ', and consistency joins in' : '') + '.</p>' : '') + '</section>';
  }
  // A row of the night with your usual range beneath its name.
  function rangeRow(o, pick, v, fmt, min) { const u = S.usual(days, view, pick, min); return row(Object.assign(o, { value: v == null ? '--' : fmt(v), sub: v != null && u.lo != null ? 'Usual ' + fmt(u.lo) + ' to ' + fmt(u.hi) : o.sub })); }

  // The top of a part: its value, whether that is better than usual, and the 30-day average below.
  function headOf(k, d, title) { const x = vs(k); return '<div class="hd"><div class="ch"><button class="tt" data-metric="' + k + '"><h2>' + (title || MET[k].name) + '</h2>' + ic('next') + '</button><button data-info="' + k + '" aria-label="About ' + MET[k].name.toLowerCase() + '">' + ic('info') + '</button></div><div class="hv"><span class="num">' + val(k, d) + '</span>' + (x.dir == null ? '' : arrow(x)) + '</div>' + (x.n >= 4 ? '<div class="was">' + MET[k].fmt(x.mean) + ' on average</div>' : '') + '</div>'; }
  const strip = (s, awake) => { const st = nightOf(s), n = st.length, runs = []; for (let i = 0; i < n; i++) { const on = (st[i] === 'w') === awake, q = runs[runs.length - 1]; if (on) { if (q && q[1] === i) q[1]++; else runs.push([i, i + 1]); } } return '<div class="strip' + (awake ? ' aw' : '') + '">' + runs.map((q) => '<i style="left:' + (100 * q[0]) / n + '%;width:' + Math.max(0.35, (100 * (q[1] - q[0])) / n) + '%"></i>').join('') + '</div>'; };
  function needBars(d) {
    const s = d.sleep, n = d.need, top = Math.max(s.asleep, n.total), w = (v) => (100 * v) / top + '%', li = (c, name, v) => '<div><u style="background:' + c + '"></u>' + name + '<b class="num">' + v + '</b></div>';
    return '<div class="nb"><div><span class="lab">Hours of sleep</span><b class="num">' + hm(s.asleep) + '</b></div><div class="b1"><i style="width:' + w(s.asleep) + '"></i></div><div class="b2"><i style="width:' + w(n.total - n.extra - n.debt) + '"></i>' + (n.extra >= 1 ? '<i style="width:' + w(n.extra) + ';background:' + COL.strain + '"></i>' : '') + (n.debt >= 1 ? '<i style="width:' + w(n.debt) + ';background:#e3e6e8"></i>' : '') + '</div><div><span class="lab">Sleep needed</span><b class="num">' + hm(n.total) + '</b></div></div><div class="inset">' + li('#6b7378', 'Your usual need', hm(n.base)) + li(COL.strain, 'Recent strain', '+' + hm(n.extra)) + li('#e3e6e8', 'Debt before this night', '+' + hm(n.debt)) + (n.nap ? li('#7ba1bb', 'Naps', '−' + hm(n.nap)) : '') + '</div>';
  }
  // Five nights from bed to wake, with your usual times as dashed lines.
  function bedChart() {
    const ds = last(5, view), W = 340, H = 170, T = 20, B = 26, at0 = (d, x) => (x - S.dayStart(d.day)) / 36e5, got = ds.filter((d) => d.sleep), all = got.reduce((a, d) => a.concat([at0(d, lying(d.sleep)), at0(d, d.sleep.wake)]), []);
    const lo = Math.floor(Math.min(...all) / 2) * 2 - 1, hi = Math.ceil(Math.max(...all) / 2) * 2 + 1, y = (h) => T + ((h - lo) / (hi - lo)) * (H - T - B), x = (i) => 62 + i * 60, hh = (h) => { const q = (((h % 24) + 24) % 24); return (q % 12 || 12) + (q < 12 ? 'am' : 'pm'); };
    let g = ''; const step = hi - lo > 12 ? 4 : 2;
    for (let h = Math.ceil(lo / step) * step; h <= hi; h += step) g += '<line x1="38" x2="' + W + '" y1="' + y(h) + '" y2="' + y(h) + '" stroke="#fff" stroke-opacity=".08"/><text x="32" y="' + (y(h) + 4) + '" text-anchor="end">' + hh(h) + '</text>';
    ds.forEach((d, i) => {
      const on = i === 4; g += '<text x="' + x(i) + '" y="' + (H - 4) + '" text-anchor="middle"' + (on ? ' style="fill:#fff;font-weight:700"' : '') + '>' + dateOf(d.day, { weekday: 'short' }) + '</text>';
      if (!d.sleep) return; const a = y(at0(d, lying(d.sleep))), b = y(at0(d, d.sleep.wake));
      g += '<rect x="' + (x(i) - 6) + '" width="12" y="' + a + '" height="' + (b - a) + '" rx="3" fill="' + (on ? COL.sleep : '#5d6469') + '"/>' + (on ? '<text class="vl" x="' + x(i) + '" y="' + (a - 6) + '" text-anchor="middle">' + clock(lying(d.sleep)) + '</text><text class="vl" x="' + x(i) + '" y="' + (b + 14) + '" text-anchor="middle">' + clock(d.sleep.wake) + '</text>' : '');
    });
    const past = days.filter((d) => d.sleep && d.day < view && d.day >= S.addDays(view, -14)), use = past.length >= 4;
    if (use) [(d) => lying(d.sleep), (d) => d.sleep.wake].forEach((f) => { const v = y(S.mean(past.map((d) => at0(d, f(d))))); g += '<line x1="38" x2="' + W + '" y1="' + v + '" y2="' + v + '" stroke="#fff" stroke-opacity=".6" stroke-dasharray="3 3"/>'; });
    return '<div class="chart" role="img" aria-label="Bed and wake times over five nights"><svg viewBox="0 0 ' + W + ' ' + H + '">' + g + '</svg></div>' + (use ? '<div class="legend"><i class="dl"></i>Your usual times in and out of bed</div>' : '');
  }
  // Heart rate from an hour before bed to an hour after waking, with dashed lines at both, as WHOOP draws it.
  function nightHeart(s) {
    const q = s.near || { from: s.bed, hr: [] }, n = q.hr.length, i = (t) => Math.max(0, Math.min(n - 1, Math.round((t - q.from) / MIN))), a = i(lying(s)), b = i(s.wake);
    return chart({ name: 'Heart rate around the night', type: 'line', color: COL.sleep, flat: true, spans: stageSpans(s).map((x) => x.map((f) => (a + f * (b - a)) / n)), spanColor: stageOn && STAGE[stageOn][1], edges: n ? [a, b] : null, pts: q.hr.map((v, k) => ({ v, label: clock(q.from + k * MIN), tip: v + ' bpm' + (k < a ? ', before bed' : k > b ? ', after waking' : '') })), ticks: [[a, clock(lying(s))], [b, clock(s.wake)]], h: 150 });
  }
  // Stress through the night with the hour on both sides, and a moon over the time in bed.
  function nightStress(d) {
    const s = d.sleep, five = 5 * MIN, from = s.bed - Math.ceil((60 + (s.lay || 0)) / 5) * five, n = Math.round((s.wake + 60 * MIN - from) / five), k0 = Math.round((s.bed - from) / five);
    const c = Array.from({ length: n }, (_, i) => { const k = i - k0; if (k >= 0 && k < s.curve.length) return d.sleepStress.curve[k]; const t = from + i * five, x = dayOf(S.dayKey(t)).stress; return x ? x.curve[Math.floor((t - S.dayStart(S.dayKey(t))) / five)] : null; });
    const a = Math.round((lying(s) - from) / five), b = Math.min(n - 1, k0 + s.curve.length - 1);
    return stressChart(c, (i) => from + i * five, [[a, clock(lying(s))], [b, clock(s.wake)]], { marks: [{ a, b, color: COL.sleep, icon: 'moon' }], h: 165 });
  }
  function sleepParts(d) {
    const s = d.sleep, nights = days.filter((x) => x.sleep && x.day <= view).length; let h = '';
    if (!s.min) stageOn = null;
    const beats = s.curve.filter((v) => v != null), nr = s.near || { from: s.bed, hr: [] }, mins = nr.hr.filter((v, i) => v != null && nr.from + i * MIN >= s.bed && nr.from + i * MIN < s.wake - 5 * MIN), calmB = mins.length ? mins : beats, own = s.min && stageRange('d').own, part = (body) => '<section class="card">' + body + '</section>';
    h += part(headOf('asleep', d, 'Hours of sleep') + hypnogram(s, stageOn) + '<h2 class="mid">Heart rate' + (stageOn ? ': ' + STAGE[stageOn][0] : '') + (beats.length ? '<span class="tag">' + n0(Math.min(...calmB)) + ' to ' + n0(Math.max(...calmB)) + ' bpm overnight</span>' : '') + '</h2>' +
      nightHeart(s) +
      (s.min ? '<div class="tr1"><span><i class="rk"></i>' + (own ? 'Typical range' : 'Typical for adults') + '</span><span>In bed <b class="num">' + hm(inBed(s)) + '</b></span></div>' + stageRows(s) + '<button class="rs" data-metric="restore"><u style="background:linear-gradient(135deg,' + STAGE.d[1] + ' 50%,' + STAGE.r[1] + ' 50%)"></u><span class="lab">Restorative sleep</span><span class="num">' + val('restore', d) + '</span>' + (vs('restore').dir == null ? '' : arrow(vs('restore'))) + '</button>' : '') +
      (doubt(s) ? '<p class="note" id="doubt" style="color:' + COL.warn + '">Almost no deep sleep was found on this night. That is rare, and this estimate can miss it on restless nights, so don\'t rely on the split between light, deep and REM. Time asleep is not affected.</p>' : '') + (s.min ? '<p class="note">' + (s.by === 'beats' ? 'Stages are estimates from the time between your heartbeats. When deep and REM sleep come is read from the night itself. How much of them you get is harder to tell, so it leans on ' + (s.own ? 'your usual amount in your WHOOP history.' : 'what is typical for adults.') + ' A very unusual night will look more ordinary here than it was.' : 'Stages are uncertain for now. They are estimated from heart rate alone, and on some nights deep sleep reads far too low.' + (S.BEATS.on ? '' : ' A better way is being tested.')) + (own ? '' : ' Your own range shows after 4 earlier nights.') + '</p>' : ''));
    if (d.hoursPct != null) h += part(headOf('hoursPct', d) + needBars(d));
    h += part(headOf('consistency', d) + bedChart() + (d.consistency == null ? '<p class="note">' + (nights < 3 ? 'The score needs 3 nights within four days.' : 'The score needs 3 of the last 4 nights.') + '</p>' : ''));
    if (s.min) h += part(headOf('efficiency', d) + '<div class="sl"><span class="lab">Asleep</span><b class="num">' + hm(s.asleep) + '</b></div>' + strip(s, false) + strip(s, true) + '<div class="sl"><span class="lab">Awake</span><b class="num">' + hm(minOf(s, 'w')) + '</b></div><div class="rs"><u style="background:#dfe3e6"></u><span class="lab">Wake events</span><span class="num">' + (s.wakes == null ? '--' : s.wakes) + '</span></div>' + (s.lay ? '<p class="note">Awake includes the ' + words(s.lay) + ' it took you to fall asleep.</p>' : ''));
    if (d.sleepStress) {
      const v = d.sleepStress.curve.filter((x) => x != null), lv = [v.filter((x) => x >= 2).length, v.filter((x) => x >= 1 && x < 2).length, v.filter((x) => x < 1).length];
      h += part(headOf('sleepStress', d) + nightStress(d) + [['High', COL.warn], ['Medium', COL.teal], ['Low', COL.sleep]].map((q, i) => barRow(q[0], q[1], lv[i] * 5, (100 * lv[i]) / v.length, Math.round((100 * lv[i]) / v.length) + '%')).join('') + (d.sleepStress.early ? '<p class="note">An early reading against your calm waking hours so far. It isn\'t in the sleep score yet.</p>' : ''));
    } else if (s.asleep != null) h += part(headOf('sleepStress', d) + (d.calmMin != null ? progress(Math.min(12, d.calmMin), 12, 5 * Math.min(12, d.calmMin) + ' of 60 calm waking minutes') : '') + '<p class="note">Your night on the 0 to 3 stress scale, with the time in bed marked, appears here once a calm waking hour is recorded to compare it with.</p>');
    return h;
  }
  // The week in small charts, one a metric; each opens its trend.
  function weekly(keys) {
    const ks = keys.filter((k) => last(7, view).filter((d) => MET[k].get(d) != null).length > 1);
    if (!ks.length) return days.some((d) => d.sleep || d.hrMin) ? '<h3>Weekly Trends</h3>' + card('', '<p class="sub">These charts start with your second day of data.</p>') : '';
    return '<h3>Weekly Trends</h3>' + ks.map((k) => '<button class="card wk" data-metric="' + k + '"><span class="ch"><h2>' + MET[k].name + '</h2><span class="dimt">' + ic('next') + '</span></span>' + keyOf(k) + trend(k, 7, view, null, true) + '</button>').join('');
  }
  const keyOf = (k) => (MET[k].key ? '<span class="ky">' + MET[k].key.map((q) => '<span><u style="background:' + q[1] + '"></u>' + q[0] + '</span>').join('') + '</span>' : '');

  // ---------- why a number is missing ----------
  // Nights gathered towards the first recovery score: [nights so far, nights needed].
  const learning = (d) => (d.recovery == null && d.sleep && d.sleep.lnrmssd != null && d.sleep.rhr != null && d.nights < 4 ? [d.nights + 1, 4] : null);
  const ofN = (l, unit) => l[0] + '<small>/' + l[1] + (unit ? ' ' + unit : '') + '</small>';
  const progress = (a, b, text) => '<div class="lp"><div class="bar"><i style="width:' + Math.min(100, (100 * a) / b) + '%"></i></div><span>' + text + '</span></div>';
  function whyRecovery(d) {
    const s = d.sleep;
    if (d.recovery != null) return d.calibrating ? 'Still learning you: ' + d.nights + ' of 14 nights' : '';
    if (!s) return 'Needs a night of heart rate from the band';
    if (s.lnrmssd == null || s.rhr == null) return 'Not enough clean heartbeats that night';
    // tonight's night counts for tomorrow, so this is the first day a score can show
    const from = S.addDays(d.day, 4 - d.nights);
    return (d.nights ? d.nights + 1 + ' nights recorded.' : 'First night recorded.') + ' Recovery compares you with 4 earlier nights' + (from > today ? ', so it can start on ' + dateOf(from) : '');
  }
  function whySleep(d) { const s = d.sleep; return !s ? 'No night recorded' : s.asleep == null ? 'The recording has gaps, so time asleep is unknown' : ''; }
  // today's strain only knows what the band has handed over so far
  const behind = (d) => (!sample && d.day === today && d.upTo && Date.now() - d.upTo > 20 * MIN ? clock(d.upTo) : '');
  function whyStrain(d) { const b = behind(d); return d.strain != null ? (b ? 'Up to ' + b + ', ' + words(d.hrMin) + ' recorded' : d.partial ? 'Part of the day: ' + words(d.hrMin) + ' recorded' : '') : d.hrMin && !profileNow().age ? 'Needs your age' : 'No heart rate recorded'; }

  // ---------- numbers that can be followed over time ----------
  // WHOOP takes zone time from activities, not from the whole day.
  const ZCOL = ['#9fb4c0', '#5cbcf5', '#00c98a', '#ffa82b', '#ff5a3c'];
  const zpart = (d, i) => (d.workouts || []).reduce((x, w) => x + ((w.zones && w.zones[i]) || 0), 0);
  const zsum = (d, a, b) => { if (!d.zones || !S.scored(d)) return null; let t = 0; for (let i = a; i < b; i++) t += zpart(d, i); return t; };
  const sl = (f) => (d) => (d.sleep && d.sleep[f] != null ? d.sleep[f] : null);
  // better: 1 more is better, -1 less is, 0 neither. min: smallest spread that counts as a change.
  const ZCOL6 = ['#e8ecef'].concat(['#9fb4c0', '#5cbcf5', '#00c98a', '#ffa82b', '#ff5a3c']);
  const MET = {
    recovery: { name: 'Recovery', icon: 'heart', get: (d) => d.recovery, fmt: (v) => n0(v) + '%', short: n0, type: 'bar', lo: 0, hi: 100, better: 1, min: 8, about: 'How ready your body is, from HRV, resting heart rate, sleep and breathing rate against your last 30 days.' },
    strain: { name: 'Day strain', icon: 'bolt', get: (d) => (d.strain == null ? null : d.strain), fmt: n1, type: 'bar', lo: 0, hi: 21, grid: [0, 7, 14, 21], color: COL.strain, better: 0, min: 1.5, about: 'Heart and lung load for the day, from 0 to 21, measured between your own resting and maximum heart rate. Each point is harder to earn than the last.' },
    sleepPct: { name: 'Sleep performance', icon: 'moon', get: (d) => d.sleepPct, fmt: (v) => n0(v) + '%', short: n0, type: 'bar', lo: 0, hi: 100, color: COL.sleep, better: 1, min: 5, about: 'Hours against need, consistency, efficiency and stress while asleep, in one number.' },
    hrv: { name: 'Heart rate variability', icon: 'hrv', get: sl('hrv'), fmt: n0, unit: 'ms', type: 'line', color: COL.line, better: 1, min: 3, about: 'The variation between heartbeats while you sleep (RMSSD). Later and deeper sleep counts more.' },
    rhr: { name: 'Resting heart rate', icon: 'heart', get: sl('rhr'), fmt: n0, unit: 'bpm', type: 'line', color: COL.line, better: -1, min: 1, about: 'Your heart rate while asleep, with later and deeper sleep counting more, the way WHOOP describes its own.' },
    resp: { name: 'Respiratory rate', icon: 'lungs', get: sl('resp'), fmt: n1, unit: 'rpm', type: 'line', color: COL.line, pad: 2, better: 0, min: 0.3, about: 'Breaths a minute while asleep. It usually barely moves, so a jump can be an early sign of illness.' },
    spo2: { name: 'Blood oxygen (estimate)', icon: 'drop', get: sl('spo2'), fmt: (v) => n0(v) + '%', short: n0, type: 'line', color: COL.line, pad: 2, better: 0, min: 1, about: 'The middle of the band\'s own readings while you slept, about one every 20 minutes. The level fits WHOOP\'s, but it has not been compared night by night. Short dips between readings are missed, so a normal number here can\'t rule them out. Not a medical reading.' },
    temp: { name: 'Skin temperature', icon: 'temp', get: (d) => tempOf(sl('temp')(d)), fmt: n1, get unit() { return imperial() ? '°F' : '°C'; }, type: 'line', color: COL.line, pad: 1, better: 0, min: 0.15, about: 'The middle value of the night, measured at the wrist.' },
    asleep: { name: 'Hours of sleep', icon: 'moon', get: sl('asleep'), fmt: hm, type: 'bar', lo: 0, hi: 600, grid: [0, 180, 360, 540], color: COL.sleep, better: 1, min: 15, about: 'Time asleep, without the time spent awake in bed.' },
    hoursPct: { name: 'Hours vs. needed', icon: 'moon', get: (d) => d.hoursPct, fmt: (v) => n0(v) + '%', short: n0, type: 'bar', lo: 0, hi: 100, color: COL.sleep, better: 1, min: 4, key: [['Asleep', COL.sleep], ['Needed', COL.teal]], about: 'Time asleep as a share of what you needed that night.' },
    consistency: { name: 'Sleep consistency', icon: 'nights', get: (d) => d.consistency, fmt: (v) => n0(v) + '%', short: n0, type: 'bar', lo: 0, hi: 100, color: COL.sleep, better: 1, min: 4, about: 'How alike your sleep and wake times were over four days.' },
    efficiency: { name: 'Sleep efficiency', icon: 'bars', get: (d) => d.efficiency, fmt: (v) => n0(v) + '%', short: n0, type: 'bar', lo: 0, hi: 100, color: COL.sleep, better: 1, min: 2, about: 'Time asleep out of the whole time in bed, falling asleep included.' },
    sleepStress: { name: 'High sleep stress', icon: 'sleepHeart', get: (d) => (d.sleepStress ? d.sleepStress.pct : null), fmt: (v) => n0(v) + '%', short: n0, type: 'bar', lo: 0, hi: 20, color: COL.warn, better: -1, min: 1, about: 'Share of the night spent at a stress level of 2 or more.' },
    inBed: { name: 'Time in bed', icon: 'moon', get: (d) => d.inBed, fmt: hm, type: 'bar', lo: 0, hi: 600, grid: [0, 240, 480], color: COL.sleep, better: 1, min: 15, about: 'From lying down to sleep until waking up.' },
    restore: { name: 'Restorative sleep', icon: 'moon', get: (d) => (d.sleep && d.sleep.min && !doubt(d.sleep) ? d.sleep.min.d + d.sleep.min.r : null), fmt: hm, type: 'bar', lo: 0, hi: 300, grid: [0, 120, 240], color: STAGE.d[1], better: 1, min: 12, parts: (d) => (d.sleep && d.sleep.min ? [[d.sleep.min.d, STAGE.d[1]], [d.sleep.min.r, STAGE.r[1]]] : null), key: [['Deep', STAGE.d[1]], ['REM', STAGE.r[1]]], about: 'Deep and REM sleep together. Stages are an estimate from heart rate.' },
    debt: { name: 'Sleep debt', icon: 'clock', get: (d) => (d.sleep && d.tonight ? d.tonight.debt : d.from === 'whoop' && d.sleep && d.need ? d.need.debt : null), fmt: hm, type: 'bar', lo: 0, hi: 90, grid: [0, 30, 60, 90], color: COL.warn, better: -1, min: 6, about: 'Recent shortfall added to tonight\'s need.' },
    zlow: { name: 'Heart rate zones 1-3', icon: 'zlow', get: (d) => zsum(d, 0, 3), fmt: hm, type: 'bar', color: COL.strain, lo: 0, hi: 120, grid: [0, 60, 120], better: 1, min: 5, sum: true, parts: (d) => [0, 1, 2].map((i) => [zpart(d, i), ZCOL[i]]), key: [['Zone 1', ZCOL[0]], ['Zone 2', ZCOL[1]], ['Zone 3', ZCOL[2]]], about: 'Time in your activities between 40 and 80% of your heart rate reserve.' },
    zhigh: { name: 'Heart rate zones 4-5', icon: 'zhigh', get: (d) => zsum(d, 3, 5), fmt: hm, type: 'bar', color: COL.strain, lo: 0, hi: 60, grid: [0, 30, 60], better: 1, min: 3, sum: true, parts: (d) => [3, 4].map((i) => [zpart(d, i), ZCOL[i]]), key: [['Zone 4', ZCOL[3]], ['Zone 5', ZCOL[4]]], about: 'Time in your activities above 80% of your heart rate reserve.' },
    strength: { name: 'Strength activity time', icon: 'weight', get: (d) => (d.hrMin ? S.strengthOf([d]) : null), fmt: hm, type: 'bar', color: COL.strain, lo: 0, hi: 90, grid: [0, 45, 90], better: 1, min: 5, sum: true, about: 'Time in activities you log as Strength.' },
    steps: { name: 'Steps', icon: 'shoe', get: (d) => (d.steps == null ? null : d.steps), fmt: big3, type: 'bar', color: COL.strain, lo: 0, hi: 15000, better: 1, min: 500, about: 'Counted by the band and read from its stored history.' },
    kcal: { name: 'Calories', icon: 'flame', get: (d) => (d.kcal == null ? null : d.kcal), fmt: big3, type: 'bar', color: COL.strain, lo: 0, hi: 3000, better: 0, min: 50, about: 'Your resting burn plus what your heart rate adds, for the hours recorded. A rough estimate.' },
    stress: { name: 'High stress time', icon: 'wave', get: (d) => (d.stress ? d.stress.levels[2] : null), fmt: hm, type: 'bar', lo: 0, hi: 180, grid: [0, 60, 120, 180], color: COL.warn, better: -1, min: 5, shares: (d) => d.stress.levels.map((v, i) => [v, [CALM, COL.teal, COL.warn][i]]), key: [['High', COL.warn], ['Medium', COL.teal], ['Low', CALM]], about: 'Time in the high stress zone over the whole day, asleep, awake and in activities. Walking is left out. The bars show how each day splits into high, medium and low.' },
    stressCalm: { name: 'Non-activity stress', icon: 'person', get: (d) => (d.stress && d.stress.calm ? d.stress.calm[2] : null), level: (d) => (d.stress ? d.stress.avg : null), fmt: hm, type: 'bar', lo: 0, hi: 180, grid: [0, 60, 120, 180], color: COL.warn, better: -1, min: 5, shares: (d) => d.stress.calm.map((v, j) => [v, [CALM, COL.teal, COL.warn][j]]), key: [['High', COL.warn], ['Medium', COL.teal], ['Low', CALM]], about: 'Time in the high stress zone while awake, outside sleep and activities. The bars show how those hours split into high, medium and low.' },
    stressSleep: { name: 'Sleep stress', icon: 'sleepHeart', get: (d) => (d.sleepStress && d.sleepStress.levels ? d.sleepStress.levels[2] : null), level: (d) => (d.sleepStress ? d.sleepStress.avg : null), fmt: hm, type: 'bar', lo: 0, hi: 60, grid: [0, 30, 60], color: COL.warn, better: -1, min: 2, shares: (d) => d.sleepStress.levels.map((v, j) => [v, [CALM, COL.teal, COL.warn][j]]), key: [['High', COL.warn], ['Medium', COL.teal], ['Low', CALM]], about: 'Time in the high stress zone while asleep, on the same scale as the day. The bars show how the night splits into high, medium and low.' },
    vo2: { name: 'VO₂ max', icon: 'lungs', get: (d) => d.vo2, fmt: n0, type: 'line', color: COL.teal, better: 1, min: 1, about: 'Estimated every Sunday from your sleeping heart rate, activity, age, sex, height and weight. Needs 14 nights in 21 days, and your height and weight in Your details.' },
    avgHr: { name: 'Average heart rate', icon: 'heart', get: (d) => (d.avgHr != null ? d.avgHr : histAvg(d.hist)), fmt: n0, unit: 'bpm', type: 'line', color: COL.line, pad: 4, better: 0, min: 1, about: 'Your average heart rate over the whole day, asleep and awake. Fitness, heat, illness, alcohol and stress all move it.' },
    zall: { name: 'Heart rate zones all', icon: 'zlow', get: (d) => (d.zones && S.scored(d) ? zone6(d).reduce((x, y) => x + y, 0) : null), fmt: hm, type: 'bar', color: COL.strain, lo: 0, hi: 120, grid: [0, 60, 120], better: 1, min: 5, sum: true, parts: (d) => zone6(d).map((v, i) => [v, ZCOL6[i]]), key: ZCOL6.map((c, i) => ['Zone ' + i, c]), about: 'All the time in your activities, zone 0 included: under 50% of your heart rate reserve counts as zone 0.' },
    restorePct: { name: 'Restorative sleep (%)', icon: 'moon', get: (d) => (d.sleep && d.sleep.min && d.inBed && !doubt(d.sleep) ? (100 * (d.sleep.min.d + d.sleep.min.r)) / d.inBed : null), fmt: (v) => n0(v) + '%', short: n0, type: 'line', lo: 0, hi: 100, grid: [0, 25, 50, 75, 100], color: STAGE.d[1], better: 1, min: 2, about: 'Deep and REM sleep as a share of your time in bed. Stages are an estimate from heart rate.' },
    hoursHm: { name: 'Hours vs. needed (hours)', icon: 'moon', get: (d) => (d.hoursPct != null && d.sleep ? d.sleep.asleep : null), need: (d) => (d.hoursPct != null && d.need ? d.need.total : null), fmt: hm, type: 'line', color: COL.sleep, better: 1, min: 10, key: [['Asleep', COL.sleep], ['Needed', COL.teal]], about: 'Time asleep next to the sleep you needed that night: your baseline, plus recent strain, sleep debt and naps.' },
    volume: { name: 'Total volume load', icon: 'weight', get: (d) => { const l = (d.workouts || []).filter((w) => w.vol > 0); return l.length ? l.reduce((x, w) => x + w.vol, 0) : null; }, fmt: (v) => big3(massOf(v)), get unit() { return massU(); }, type: 'line', color: COL.strain, lo: 0, better: 1, min: 100, spans: ['M', '6M'], about: 'Reps times weight, added up over every set you log in a strength activity. Days without logged sets are left out of the average.' },
    weight: { name: 'Weight', icon: 'person', get: (d) => bodyOn(d.day, 'kg'), fmt: (v) => n1(massOf(v)), get unit() { return massU(); }, type: 'line', color: COL.line, pad: 2, better: 0, min: 0.3, body: true, about: 'Your weight as you enter it. The band can\'t weigh you, so add a measurement whenever you step on a scale. Each day\'s calories use the newest weight entered on or before that day; days before your first entry keep the weight in Your details.' },
    leanPct: { name: 'Lean body mass', icon: 'person', get: (d) => bodyOn(d.day, 'lean'), fmt: (v) => n1(v) + '%', type: 'line', color: '#a89cff', lo: 0, hi: 100, grid: [0, 25, 50, 75, 100], better: 1, min: 0.3, body: true, about: 'Everything that isn\'t fat, as a share of your weight: muscle, bone, organs and water. Body fat is the rest. Enter it from a smart scale or a scan.' },
  };
  // Minutes in zones 0 to 5 over the day's activities. Zone 0 is the rest of each activity's time.
  const zone6 = (d) => { const z = [0, 0, 0, 0, 0, 0]; (d.workouts || []).forEach((w) => { if (w.recovery) return; const t = (w.zones || []).slice(0, 5).reduce((x, y) => x + (y || 0), 0), dur = w.dur != null ? w.dur : w.end && w.start ? (w.end - w.start) / 6e4 : t; z[0] += Math.max(0, dur - t); for (let i = 0; i < 5; i++) z[i + 1] += (w.zones && w.zones[i]) || 0; }); return z; };
  const histAvg = (h) => { if (!h) return null; let a = 0, t = 0; for (const k in h) { a += k * h[k]; t += h[k]; } return t ? a / t : null; };
  // Weight and lean mass you enter: [{ day, kg, lean }], newest entry of a day wins. Synced like the profile.
  const BODY = 'strap.body.v1', bodyLog = () => (sample ? [] : read(BODY, [])), bodyOn = (day, f) => { const e = bodyLog().filter((x) => x.day === day && x[f] != null); return e.length ? e[e.length - 1][f] : null; };
  const TOTALS = ['steps', 'kcal', 'strain', 'strength'];
  // Averages count every day that has a score, however long the band was worn, as WHOOP does. Only the day in progress waits.
  const whole = (k, ds) => (['steps', 'kcal', 'strain'].includes(k) ? ds.filter((d) => d.day < today && S.scored(d)) : ds);
  const vs = (k, key) => S.versus(TOTALS.includes(k) ? days.filter((d) => d.day === (key || view) || S.scored(d)) : days, key || view, MET[k].get, MET[k].better, MET[k].min);
  const val = (k, d) => { const v = MET[k].get(d); return v == null ? '--' : MET[k].fmt(v); };
  const mrow = (k, d, o) => { if (!shown(k)) return ''; const x = vs(k); return row(Object.assign({ icon: MET[k].icon, name: MET[k].name, value: val(k, d), arrow: x, metric: k, was: x.n < 4 || x.v == null ? '' : MET[k].fmt(x.mean) }, o)); };
  // Numbers you'd rather not see: gone from Home, Health, Trends, day pages and reports, still worked out.
  const HIDE = 'strap.hidden.v1', KEEP = ['recovery', 'strain', 'sleepPct'], hidden = () => (sample ? [] : read(HIDE, [])), shown = (k) => !hidden().includes(k);
  const dash = () => { const l = read(DASH, null); return (l && !sample ? l : ['hrv', 'rhr', 'sleepPct', 'asleep', 'steps', 'kcal', 'resp', 'vo2']).filter((k) => MET[k] && shown(k)); };

  // ---------- sentences: fixed rules on the real numbers, no AI ----------
  const listOf = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + (a.length > 2 ? ',' : '') + ' and ' + a[a.length - 1]);
  function recoveryText(d) {
    if (d.recovery == null) return whyRecovery(d) + '.';
    const up = [], down = [], same = [];
    [['hrv', 'HRV'], ['rhr', 'resting heart rate'], ['resp', 'respiratory rate'], ['sleepPct', 'sleep performance']].forEach(([k, n]) => { const x = vs(k); if (x.dir == null) return; (x.dir === 0 ? same : x.good > 0 ? up : x.good < 0 || k === 'resp' ? down : same).push(n); });
    const end = { good: 'Your body is ready for a hard day.', mid: 'Your body is holding steady.', low: 'Your body is asking for an easier day.' }[d.band];
    return (up.length ? 'Your ' + listOf(up) + (up.length > 1 ? ' are' : ' is') + ' better than usual' + (down.length ? ', while ' : '. ') : '') + (down.length ? (up.length ? 'your ' : 'Your ') + listOf(down) + (down.length > 1 ? ' are' : ' is') + ' off your normal. ' : '') + (!up.length && !down.length ? 'Everything is close to your usual. ' : '') + end;
  }
  // Almost no deep sleep in a full night: rare in lab nights, and the heart rate model is known to miss it on restless ones.
  const doubt = (s) => !!(s && s.by === 'hr' && s.min && s.asleep >= 240 && s.min.d < 0.06 * s.asleep);
  const SLP = [['hoursPct', 'hours', 'hours against need'], ['consistency', 'consistency', 'sleep consistency'], ['efficiency', 'efficiency', 'sleep efficiency'], ['sleepStress', 'stress', 'stress while asleep']];
  function sleepText(d) {
    if (d.sleepPct == null) return whySleep(d) + '.';
    const l = S.levelOf('perf', d.sleepPct), worst = SLP.filter((x) => x[0] !== 'sleepStress' || !(d.sleepStress && d.sleepStress.early)).map(([k, id, n]) => [S.levelOf(id, MET[k].get(d)), n]).filter((x) => x[0] != null).sort((a, b) => a[0] - b[0])[0];
    return ['Your sleep fell short of what you needed. ', 'You slept enough to get by, with room to do better. ', 'You slept very well. '][l] + (worst && worst[0] < 2 ? (l === 2 ? 'The part with most room left is your ' + worst[1] + '.' : 'Work on your ' + worst[1] + ' first.') : MET.consistency.get(d) == null || MET.sleepStress.get(d) == null || d.sleepStress.early ? 'Consistency and sleep stress join in once there are a few days to compare.' : 'Every part was in the best range.');
  }
  function strainText(d) {
    if (d.strain == null) return whyStrain(d) + '.';
    const t = d.target, left = t && t.lo - d.strain;
    return 'A strain of ' + n1(d.strain) + ' is ' + S.strainWord(d.strain) + '. ' + (!t ? '' : left > 0 ? 'About ' + n1(left) + ' more reaches the range that suits today\'s recovery.' : d.strain <= t.hi ? 'You are in the range that suits today\'s recovery.' : 'That is above the range that suits today\'s recovery, so plan for extra sleep.');
  }
  // [title, text, kind]. A ticked card stays away for its day: the day and the kind are kept on the phone.
  function insights(d) {
    const out = [];
    if (d.strain != null && d.target) out.push([d.strain < d.target.lo ? 'Room to build' : d.strain <= d.target.hi ? 'Building fitness' : 'Past your target', strainText(d), 'strain']);
    if (d.recovery != null) out.push([{ good: 'Ready for more', mid: 'Steady today', low: 'Take it easier' }[d.band], recoveryText(d), 'recovery']);
    if (d.sleepPct != null) out.push(['Last night\'s sleep', sleepText(d), 'sleep']);
    return out;
  }
  let seenHere = []; // sample days are ticked for this visit only
  const seen = () => (sample ? seenHere : read(SEEN, []));
  function tick(key) { const l = seen().filter((k) => k !== key && k.slice(0, 10) > S.addDays(today, -30)).concat(key); seenHere = sample ? l : seenHere.concat(key); if (!sample) write(SEEN, l); }
  const unseen = (d) => { const l = seen().concat(sample ? [] : seenHere); return insights(d).filter((x) => !l.includes(d.day + ' ' + x[2])); };

  // ---------- screens ----------
  const screens = {
    today() {
      const d = dayOf(view), now = view === today, s = d.sleep || {}, any = days.some((x) => x.hrMin > 0), live = !sample && !$('liveBox').classList.contains('hidden');
      const dial = (to, o, label) => '<button class="dial" data-tab="' + to + '">' + ring(Object.assign({ w: 7 }, o, { inner: '<div class="n">' + o.text + '</div>' })) + '<div class="l">' + label + ic('next') + '</div></button>';
      const ln = learning(d), pct = (v) => (v == null ? '--' : v + '<small>%</small>');
      let h = '<div class="word">' + NAME + '</div><div class="rings">' + dial('sleep', { frac: d.sleepPct == null ? null : d.sleepPct / 100, color: COL.sleep, text: pct(d.sleepPct) }, 'SLEEP') + dial('recovery', { frac: d.recovery == null ? null : d.recovery / 100, color: COL[d.band], learn: ln, text: ln ? ofN(ln) + '<span class="u">nights</span>' : pct(d.recovery) }, 'RECOVERY') +
        dial('strain', { frac: d.strain == null ? null : d.strain / 21, color: COL.strain, text: n1(d.strain) + (d.strain != null && behind(d) ? '<span class="u">to ' + behind(d) + '</span>' : ''), band: d.target && [d.target.lo / 21, d.target.hi / 21], tick: d.target && d.target.mid / 21 }, 'STRAIN') + '</div>' + mini(d);
      // a known band finds its own way back, so only a new or a stuck one gets a button
      const band = document.body.dataset.band || 'new', todo = (id, icon, name, sub) => '<button class="card todo" ' + id + '><span class="co">' + ic(icon) + '</span><span><b>' + name + '</b>' + sub + '</span><span class="go">' + ic('next') + '</span></button>';
      if (now && !sample) h += running1() || (live || band === 'live' ? '<section class="card todo"><span class="co hb">' + ic('heart') + '</span><span><b>Live heart rate</b>From your band</span><span class="num"><span class="liveHr">' + esc($('hr').textContent) + '</span></span></section>'
        : band === 'finding' ? '' : band === 'tap' ? todo('id="goConnect"', 'band', 'Connect your band', 'One tap to catch up')
        : any ? todo('id="goConnect"', 'band', 'Connect your band', 'Brings in what it recorded since last time') : card('', '<button class="primary" id="goConnect">Connect band</button><div class="row"><button class="ghost" id="goSample">See it with sample data</button></div>'));
      if (!sample && !profile.age) h += todo('data-tab="you"', 'person', 'Add your age', 'Unlocks strain, zones, calories and finding activities');
      const ins = unseen(d);
      if (ins.length) h += '<section class="card ins' + (ins.length > 1 ? ' more' : '') + '"><div style="flex:1"><b>' + ins[0][0] + '</b><p>' + ins[0][1] + '</p></div><button data-seen="' + d.day + ' ' + ins[0][2] + '" aria-label="Got it, next">' + ic('check') + ins.length + '</button></section>';
      else if (!loading && any && d.recovery == null && !insights(d).length) h += card('', '<p class="sub">' + whyRecovery(d) + '.</p>');
      const v = vitalsOf(d), ok = v.filter((x) => x.ok).length, ready = v.filter((x) => x.ok != null).length, st = d.stress;
      h += '<div class="half"><button class="card" data-tab="monitor"><span class="lab">Health monitor ' + ic('next') + '</span><span class="st"><span class="bdg ' + (!ready ? 'n' : ok === ready ? '' : 'w') + '">' + (!ready ? '–' : ok === ready ? ic('check') : '!') + '</span><span><b style="color:' + (!ready ? '#c5cbcf' : ok === ready ? COL.teal : COL.warn) + '">' + (!ready ? 'LEARNING' : ok === ready ? 'WITHIN RANGE' : 'OUT OF RANGE') + '</b>' + (ready ? ok + '/' + ready + ' Metrics' : ln ? ln[0] + ' of 4 nights' : 'After 4 nights') + '</span></span></button>' +
        '<button class="card" data-tab="stress"><span class="lab">Stress monitor ' + ic('next') + '</span><span class="st"><span class="bdg sc ' + (!st ? 'n' : st.last >= 2 ? 'w' : st.last >= 1 ? '' : 'n') + '">' + (st ? n1(st.last) : '–') + '</span><span><b' + (st && st.last >= 1 ? ' style="color:' + stressCol(st.last) + '"' : '') + '>' + (st ? stressWord(st.last).toUpperCase() : d.stressWait != null ? 'LEARNING' : 'NO READING') + '</b>' + (st ? clock(stressAt(d)) : d.stressWait != null ? 5 * d.calmMin + ' of 60 min' : 'Needs a calm hour') + '</span></span></button></div>';
      h += '<h3>My Day</h3><div class="look"><button class="ol" data-tab="outlook">' + ic(evening() || !now ? 'moon' : 'sun') + (now && !evening() ? 'Your Daily Outlook' : 'Your Day In Review') + ic('next') + '</button></div>';
      const list = [];
      if (d.sleep) list.push({ t: lying(s), to: 'data-tab="sleep"', c: COL.sleep, i: 'moonFull', v: hm(s.asleep), n: 'Sleep', a: lying(s), b: d.sleep.wake });
      (d.naps || []).forEach((x) => list.push({ t: x.start, to: 'data-tab="sleep"', c: COL.sleep, i: 'moon', v: hm((x.end - x.start) / MIN), n: 'Nap', a: x.start, b: x.end }));
      (d.workouts || []).forEach((a) => list.push({ t: a.start, to: 'data-act="' + a.start + '"', c: COL.strain, i: sportIcon(a.type), v: n1(a.strain), n: a.type || 'Activity found', a: a.start, b: a.end }));
      // after midnight and before 4 am, activities already belong to the next date
      if (now && !sample) for (let k = S.addDays(today, 1); k <= S.dayKey(Date.now()); k = S.addDays(k, 1)) actsOf(k).forEach((a) => list.push({ t: a.start, to: 'data-tab="strainMore"', c: COL.strain, i: sportIcon(a.type), v: hm((a.end - a.start) / MIN), n: a.type, a: a.start, b: a.end }));
      h += '<section class="card"><div class="ch"><h2>' + (now ? 'Today\'s activities' : 'Activities') + '</h2><button data-tab="strainMore" aria-label="All activity details">' + ic('expand') + '</button></div>' + (list.sort((a, b) => a.t - b.t).map((x) => '<button class="act" ' + x.to + '><span class="bl" style="background:' + x.c + '">' + ic(x.i) + x.v + '</span><span class="nm">' + esc(x.n) + '</span><span class="tm" style="border-color:' + x.c + '">' + (S.dayKey(x.a) < d.day ? '[' + dateOf(S.dayKey(x.a), { weekday: 'short' }) + '] ' : '') + clock(x.a) + '<br>' + clock(x.b) + '</span></button>').join('') || '<p class="sub">Sleep and activities show up here.</p>') +
        (sample ? '' : '<div class="row"><button class="ghost" id="logAct">+ Add activity</button>' + (now ? '<button class="ghost" data-tab="plus">Start activity</button>' : '') + '</div>') + '</section>';
      if (now) {
        const bt = bedtime(d);
        h += '<section class="card tnc"><button data-tab="planner"><div class="ch"><h2>Tonight\'s sleep</h2><span class="dimt" style="width:14px">' + ic('next') + '</span></div><div class="tn"><div><div class="num">' + (bt || '--') + '</div><div class="lab">Recommended<br>bedtime</div></div><i></i><div><div class="num">' + (bt && wakeGoal() ? clock(at(S.addDays(today, 1), wakeGoal())) : '--') + '</div><div class="lab">Wake up<br>' + (d.tonight ? hm(d.tonight.total) + ' needed' : '') + '</div></div></div></button><div class="alm">' + ic('alarm') + '<span>Alarm off<small>The band can\'t buzz from here yet</small></span><button class="ghost" data-tab="planner">Edit wake time</button></div></section>';
        const w = last(7), wd = (new Date(S.dayStart(today) + 12 * 60 * MIN).getDay() + 6) % 7, goal = (n, v2, g, u, pc) => '<div class="pg"><div><span>' + n + '</span><span><span class="num">' + v2 + '</span> <span class="dimt">/ ' + g + (u || '') + '</span></span></div><div class="bar"><i style="width:' + Math.min(100, pc) + '%"></i></div></div>', J = sample ? sample.journal : journal;
        const wk7 = w.map((x) => ({ x, on: J[x.day] && Object.keys(J[x.day].answers).some((k) => k[0] !== '_') }));
        h += '<section class="card"><button class="ch" data-tab="journal"><h2>My Journal</h2><span class="dimt">' + ic('next') + '</span></button><div class="jw">' + wk7.map((q) => '<button data-jday="' + q.x.day + '" aria-label="' + dateOf(q.x.day) + (q.on ? ', answered' : ', not answered') + '"><span>' + dateOf(q.x.day, { weekday: 'short' }) + '</span><i' + (q.on ? ' class="on">' + ic('check') : '>') + '</i></button>').join('') + '</div><button class="ghost" data-tab="insights">Behavior insights</button></section>';
        const w1 = w.slice(6 - wd), left = 6 - wd, gl = plan().map((k) => [GOALS[k][0], Math.round(GOALS[k][2](w1, wk7.slice(6 - wd))), GOALS[k][1]]), done = gl.length ? Math.round((100 * gl.reduce((x, q) => x + Math.min(1, q[1] / q[2]), 0)) / gl.length) : 0;
        h += '<div class="ch" style="margin:28px 0 12px"><h3 style="margin:0">My Plan</h3><button class="cz" data-tab="editPlan">Goals ' + ic('pencil') + '</button></div><details class="card plan"><summary><span class="lab">' + planName(plan()) + ' <em>' + (left ? left + (left > 1 ? ' days' : ' day') + ' left' : 'Last day') + '</em></span><span class="pp"><b class="num">' + done + '%</b> accomplished</span><span class="bar"><i style="width:' + done + '%"></i></span></summary>' + gl.map((q) => goal(q[0], big3(q[1]), big3(q[2]), '', (100 * q[1]) / q[2])).join('') + '</details>';
      }
      const cards = dash().map((k) => '<div class="card dm">' + mrow(k, d) + '</div>');
      const sc = '<button class="card wk" data-tab="stress"><span class="ch"><h2>Stress monitor</h2><span class="dimt">' + ic('next') + '</span></span>' + (st ? '<span class="su"><span>' + (st.early ? 'Early reading, ' : 'Last updated ') + clock(stressAt(d)) + '</span><b style="color:' + stressCol(st.last) + '">' + stressWord(st.last).toUpperCase() + '</b><span class="num">' + n1(st.last) + '</span></span>' : '<span class="su"><span>' + (d.stressWait != null ? 'Learning: ' + 5 * d.calmMin + ' of 60 calm waking minutes' : stressWhy(d)) + '</span></span>') + stressBody(d) + '</button>';
      cards.splice(4, 0, sc);
      h += '<div class="ch" style="margin:28px 0 12px"><h3 style="margin:0">My Dashboard</h3><button class="cz" data-tab="editDash">Customize ' + ic('pencil') + '</button></div>' + cards.join('') + heartCard(d) + card('Strain & recovery', strainRecovery());
      return h + '<p class="note" style="text-align:center">Scores are estimates from published methods, not WHOOP\'s own, and not medical advice.</p>';
    },
    outlook() {
      const d = dayOf(view), bt = view === today && bedtime(d), p = (t, x, to) => '<section class="card"><h2>' + t + '</h2><p class="sub" style="color:#dfe3e6;font-size:15px;line-height:22px">' + x + '</p></section>';
      const back = evening() || view !== today, act = d.workouts || [], tot = { strain: d.strain == null ? strainText(d) : 'You finished on ' + n1(d.strain) + (d.target ? ', against a target of ' + n1(d.target.lo) + ' to ' + n1(d.target.hi) : '') + '. ' + (act.length ? act.length + (act.length > 1 ? ' activities' : ' activity') + ', ' + words(act.reduce((x, w) => x + (w.end - w.start) / MIN, 0)) + ' in all.' : 'No activities.') + (d.steps != null ? ' ' + big3(d.steps) + ' steps.' : '') };
      return (back ? p('Strain', evening() ? tot.strain.replace('finished on', 'are at') : tot.strain) : '') + p('Recovery', recoveryText(d)) + p('Sleep', sleepText(d)) + (back ? '' : p('Strain', d.target ? 'Aim for a day strain between ' + n1(d.target.lo) + ' and ' + n1(d.target.hi) + '. ' + (d.strain != null ? 'You are at ' + n1(d.strain) + '.' : '') : strainText(d))) + (d.stress ? p('Stress', (view === today ? 'Your average so far is ' : 'Your average was ') + n1(d.stress.day) + ' out of 3, with ' + words(d.stress.levels[2]) + ' in the high range.') : '') + (bt ? p('Tonight', 'Be in bed by ' + bt + ' to get the ' + hm(d.tonight.total) + ' you need.') : '') + '<button class="ghost" data-share="day">Share this day</button><p class="note">Written by fixed rules from your own numbers.</p>';
    },
    editPlan() {
      const on = plan();
      return '<p class="sub" style="margin:0 0 12px">Pick a plan, or your own goals. Weeks run from Monday to Sunday.</p><div class="half pl4">' + PLANS.map((p, i) => '<button class="card" data-plan="' + i + '" aria-pressed="' + (planName(on) === p[0]) + '"' + (sample ? ' disabled' : '') + '><b>' + p[0] + '</b><span class="st">' + p[1].length + ' goals</span></button>').join('') + '<div class="card" aria-pressed="' + (planName(on) === 'Custom plan') + '"><b>Custom plan</b><span class="st">Choose below</span></div></div>' + card('Weekly goals', Object.keys(GOALS).map((k) => '<div class="q"><span>' + GOALS[k][0] + '<em class="gt">' + big3(GOALS[k][1]) + ' a week</em></span><div class="yn"><button data-goal="' + k + '" aria-pressed="' + on.includes(k) + '" aria-label="' + GOALS[k][0] + '"' + (sample ? ' disabled' : '') + '>' + ic('check') + '</button></div></div>').join(''));
    },
    heart() {
      const d = dayOf(view), one = (n, v, c) => '<span><i style="background:' + c + '"></i>' + n + ' <b class="num">' + v + '</b></span>';
      return dayNav() + '<div class="wide"><div class="ws">' + one('Sleep', val('sleepPct', d), COL.sleep) + one('Recovery', val('recovery', d), d.band ? COL[d.band] : COL.track) + one('Strain', val('strain', d), COL.strain) + '</div>' + dayCurve(d, true) + '</div>' + heartStats(d) + '<p class="note turn">Turn your phone sideways to see the day full screen. Slide a finger along the line to read it. The highest is a single reading, the rest are five-minute averages.</p>' +
        ((d.workouts || []).length ? card('Activities', d.workouts.map(actRow).join('')) : '');
    },
    profile() { return window.StrapProfile.profile(profCtx()); },
    review() { return window.StrapProfile.review(profCtx()); },
    badges() { return window.StrapBadges ? window.StrapBadges.screen(days, badgeCtx()) : ''; },
    streaks() {
      const AD = allDays(), first = (AD.find((d) => d.hrMin >= 60) || {}).day, R = (hit, k) => S.runs(AD, today, hit, k), group = (t, l) => '<section class="card"><h2>' + t + '</h2><div class="sk h"><span></span><span>Now</span><span>Longest</span><span>All days</span></div>' + l.map(([n, c, hit]) => { const q = R(hit, t === 'Sleep' ? (d) => d.sleepPct != null : t === 'Recovery' ? (d) => d.recovery != null : null); return '<div class="sk"><span><u style="background:' + c + '"></u>' + n + '</span><b class="num">' + q.now + '</b><b class="num">' + q.best + '</b><b class="num">' + q.total + '</b></div>'; }).join('') + '</section>';
      return hero({ frac: null, color: COL.warn, text: S.streak(days, today), label: S.streak(days, today) === 1 ? 'day recorded' : 'days in a row', sub: first ? 'Days with at least an hour recorded, since ' + dateOf(first, { day: 'numeric', month: 'long' }) : 'Starts with your first recorded day' }) + '<div style="height:18px"></div>' +
        group('Recording', [['Worn', COL.warn, (d) => d.hrMin >= 60]]) + group('Sleep', [['70%+ performance', COL.sleep, (d) => d.sleepPct >= 70], ['85%+ performance', COL.teal, (d) => d.sleepPct >= 85]]) + group('Recovery', [['Green, 67%+', COL.good, (d) => d.recovery >= 67], ['Yellow, 34-66%', COL.mid, (d) => d.recovery >= 34 && d.recovery < 67], ['Red, under 34%', COL.low, (d) => d.recovery != null && d.recovery < 34]]) + group('Strain', [['10+ strain', COL.strain, (d) => d.strain >= 10], ['14+ strain', COL.strain, (d) => d.strain >= 14]]) +
        '<p class="note">Today\'s strain counts once it reaches the mark, and doesn\'t end a streak before that. Counts go back ' + HISTORY + ' days' + (AD !== days ? ', and through your WHOOP export' : '') + '.</p>' + whoopNote(AD);
    },
    highlights() {
      const ds = (hiAll ? allDays() : last(30)).filter((d) => d.hrMin || d.sleep), acts = ds.reduce((x, d) => x.concat((d.workouts || []).map((w) => Object.assign({ day: d.day }, w))), []), by = {}, peak = (k, lowest) => { const f = MET[k] ? MET[k].get : k, q = ds.filter((d) => f(d) != null).sort((x, y) => (lowest ? 1 : -1) * (f(x) - f(y)))[0]; return q ? [f(q), q.day] : null; };
      acts.forEach((w) => { const n = w.type || 'Detected'; by[n] = (by[n] || 0) + 1; });
      const one = (icon, name, p, f) => row({ icon, name, sub: p ? dateOf(p[1]) : '', value: p ? f(p[0]) : '--' }), span2 = (k) => { const l = peak(k, true), h = peak(k); return row({ icon: MET[k].icon, name: MET[k].name, sub: 'Lowest to highest night', value: l ? (l[0] === h[0] ? MET[k].fmt(l[0]) : MET[k].fmt(l[0]) + ' - ' + MET[k].fmt(h[0])) : '--', metric: k }); }, top = Object.keys(by).sort((x, y) => by[y] - by[x]).slice(0, 5), box = (t, x) => '<section class="card rows" style="margin-top:0;padding-bottom:4px"><h2 style="padding-top:12px">' + t + '</h2>' + x + '</section>';
      return '<div class="seg" style="margin-bottom:14px"><button data-hi="1" aria-pressed="' + hiAll + '">' + (WH() && WH().asDays().length ? 'All time' : 'Last ' + HISTORY + ' days') + '</button><button data-hi="0" aria-pressed="' + !hiAll + '">Last 30 days</button></div>' +
        box('Peaks', one('heart', 'Highest heart rate', peak((d) => d.max), n0) + one('bolt', 'Highest day strain', peak('strain'), n1) + one('heart', 'Best recovery', peak('recovery'), (v) => n0(v) + '%') + one('moon', 'Longest sleep', peak('asleep'), hm) + one('shoe', 'Most steps', peak('steps'), big3)) + box('Ranges', span2('hrv') + span2('rhr')) +
        box('Activities', row({ icon: 'run', name: 'Total activities', value: big3(acts.length) }) + top.map((n) => row({ icon: n === 'Strength' ? 'weight' : 'run', name: n, value: big3(by[n]) })).join('')) + (hiAll && !sample && WH() ? undatedCard(WH().snapshot()) : '') + '<p class="note">' + ds.length + (ds.length === 1 ? ' day' : ' days') + ' with data.</p>' + whoopNote(ds);
    },
    month() {
      const p2 = today.split('-').map(Number), dt = new Date(p2[0], p2[1] - 1 - monthBack, 1, 12), key = (q) => S.dayKey(q.getTime()).slice(0, 7), mo = key(dt), mb = key(new Date(p2[0], p2[1] - 2 - monthBack, 1, 12)), of = (m) => allDays().filter((d) => d.day.slice(0, 7) === m && (d.hrMin || d.sleep)), a = of(mo), b = of(mb), avg = (l, k) => { const v = whole(k, l).map(MET[k].get).filter((x) => x != null); return v.length ? S.mean(v) : null; };
      const line = (k) => { const x = avg(a, k), y = avg(b, k), flat = x == null || y == null || Math.abs(x - y) < (MET[k].min || 0), dir = flat ? 0 : x > y ? 1 : -1; return row({ icon: MET[k].icon, name: perDay(k), value: x == null ? '--' : MET[k].fmt(x), was: y == null ? '' : MET[k].fmt(y), arrow: y == null || x == null ? null : { dir, good: dir * (MET[k].better || 0) } }); }, box = (t, ks) => '<section class="card rows" style="margin-top:0;padding-bottom:4px"><h2 style="padding-top:12px">' + t + '</h2>' + ks.filter(shown).map(line).join('') + '</section>';
      const rc = [['Green', COL.good, (v) => v >= 67], ['Yellow', COL.mid, (v) => v >= 34 && v < 67], ['Red', COL.low, (v) => v < 34]].map((q) => [q[0], q[1], a.filter((d) => d.recovery != null && q[2](d.recovery)).length]), some = rc.some((q) => q[2]), J = allJournal();
      const imp = CATALOG.reduce((x, g) => x.concat(g[1]), []).concat(sample ? [] : read(ITEMS, []), whoopItems()).map((q) => [q[1], S.impact(a.filter((d) => (d.from === 'whoop') === /^whoop:/.test(q[0])), J, q[0])]) /* WHOOP's answers only against WHOOP's recovery, ours only against ours */.filter((r) => r[1].diff != null && r[1].clear).sort((x, y) => Math.abs(y[1].diff) - Math.abs(x[1].diff)).slice(0, 5), first = (allDays().find((d) => d.hrMin || d.sleep) || { day: today }).day.slice(0, 7), G = a.length ? window.StrapReport.charts(repCtx(mo)) : null, zn = [0, 1, 2, 3, 4].map((i) => a.reduce((x, d) => x + zpart(d, i), 0));
      return '<div class="day" style="margin:-6px 0 14px"><button data-mon="1" aria-label="Earlier month"' + (mo <= first ? ' disabled' : '') + '>' + ic('back') + '</button><span>' + dt.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) + '</span><button data-mon="-1" aria-label="Later month"' + (monthBack ? '' : ' disabled') + '>' + ic('next') + '</button></div>' +
        (!a.length ? card('', '<p class="sub">Nothing recorded in this month.</p>' + (() => { const wl = allDays().filter((d) => d.from === 'whoop' && d.day.slice(0, 7) < mo).pop(); if (!wl) return '';
          const back = (p2[0] - +wl.day.slice(0, 4)) * 12 + (p2[1] - +wl.day.slice(5, 7)) - monthBack; return '<button class="ghost" data-mon="' + back + '" style="margin-top:12px">WHOOP\'s months, up to ' + new Date(wl.day.slice(0, 7) + '-15T12:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) + '</button>'; })()) : card('Recovery days', some ? '<div class="bb">' + rc.map((q) => (q[2] ? '<i style="flex:' + q[2] + ';background:' + q[1] + '"></i>' : '')).join('') + '</div>' + rc.map((q) => '<div class="bl1"><u style="background:' + q[1] + '"></u><b class="num">' + q[2] + 'x</b> ' + q[0] + '</div>').join('') : '<p class="sub">Recovery starts after 4 nights.</p>') +
          G.recovery + box('Recovery', ['recovery', 'hrv', 'rhr', 'resp', 'spo2']) + G.sleep + box('Sleep', ['sleepPct', 'asleep', 'consistency', 'efficiency']) + G.strain + box('Strain', ['strain', 'steps', 'kcal']) + G.acts + (zn.some((v) => v) ? zoneCard(zn) : '') + G.half + G.year +
          card('What moved your recovery', imp.length ? imp.map((r) => '<div class="q"><span>' + esc(r[0]) + '</span><b class="num" style="color:' + (r[1].diff > 0 ? COL.teal : COL.warn) + '">' + (r[1].diff > 0 ? '+' : '−') + Math.abs(r[1].diff) + '%</b></div>').join('') : '<p class="sub">Needs journal answers: 5 "yes" and 5 "no" days in the month, with a clear difference.</p>') + '<p class="note">' + a.length + (a.length === 1 ? ' day' : ' days') + ' with data. The small number is the month before. Averages count every finished day, also when the band was worn for only part of it.</p>' + whoopNote(a) + '<button class="primary" data-pdf="month" style="margin-top:14px">Save as PDF</button>');
    },
    report() {
      const r = reportRows();
      return '<p class="sub" style="margin:0 0 14px">Average, with the lowest and highest day below it. Strain and steps count every finished day, also when the band was worn for only part of it.</p><section class="card"><table class="rp"><tr><th></th><th>30 days</th><th>180 days</th></tr>' + r.map((x) => '<tr><td>' + x[0] + '</td><td><b class="num">' + x[1][0] + '</b>' + x[1][1] + '</td><td><b class="num">' + x[2][0] + '</b>' + x[2][1] + '</td></tr>').join('') + '</table></section><button class="primary" data-pdf="health" style="margin-bottom:10px">Save as PDF</button><button class="ghost" id="shareReport"' + (sample ? ' disabled' : '') + '>Share as text</button><p class="note" id="repMsg">Nothing leaves this phone until you choose where to send it. Consumer estimates, not a medical test.</p>';
    },
    habits() {
      const J = sample ? sample.journal : journal, its = CATALOG.reduce((x, g) => x.concat(g[1]), []).concat(sample ? [] : read(ITEMS, [])).filter((q) => Object.keys(J).some((k) => J[k].answers[q[0]] != null) || items().some((y) => y[0] === q[0])); if (!its.some((q) => q[0] === habit)) habit = (its[0] || [''])[0];
      const p2 = today.split('-').map(Number), dt = new Date(p2[0], p2[1] - 1 - monthBack, 1, 12), n = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate(), off = (dt.getDay() + 6) % 7, mo = S.dayKey(dt.getTime()).slice(0, 8), c = [0, 0], amt = [], im = S.impact(days, J, habit);
      const cells = Array.from({ length: n }, (_, i) => { const k = mo + pad(i + 1), A = J[k] && J[k].answers, v = A ? A[habit] : null, m = A && A._amt && A._amt[habit]; if (v != null) { c[v ? 0 : 1]++; if (v && m) amt.push(m); } return '<button data-jday="' + k + '"' + (k > today ? ' disabled' : '') + ' class="' + (v == null ? '' : v ? 'y' : 'n') + '" aria-label="' + dateOf(k) + ': ' + (v == null ? 'no answer' : v ? 'yes' : 'no') + '">' + (i + 1) + (v && m ? '<i>' + m + '</i>' : '') + '</button>'; }).join('');
      return '<label class="pick"><span class="ic">' + ic('book') + '</span><select id="hPick" aria-label="Habit">' + its.map((q) => '<option value="' + esc(q[0]) + '"' + (q[0] === habit ? ' selected' : '') + '>' + esc(q[1]) + '</option>').join('') + '</select>' + ic('next') + '</label><div class="day" style="margin:16px 0 14px"><button data-mon="1" aria-label="Earlier month">' + ic('back') + '</button><span>' + dt.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) + '</span><button data-mon="-1" aria-label="Later month"' + (monthBack ? '' : ' disabled') + '>' + ic('next') + '</button></div><div class="cal">' + ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x) => '<span>' + x + '</span>').join('') + '<span></span>'.repeat(off) + cells + '</div>' +
        '<div class="s3" style="margin:18px 0"><div><b class="num">' + c[0] + '</b><span class="lab">Yes</span></div><div><b class="num">' + c[1] + '</b><span class="lab">No</span></div><div><b class="num">' + (amt.length ? n1(S.mean(amt)) : '--') + '</b><span class="lab">' + (AMT[habit] ? AMT[habit][0] + ' a time' : 'Amount') + '</span></div></div>' + card('Next-morning recovery', '<p class="sub">' + (im.diff == null ? 'Shows after 5 "yes" and 5 "no" days with a recovery score. So far ' + im.yes + ' and ' + im.no + '.' : (im.diff > 0 ? '+' : im.diff < 0 ? '−' : '') + Math.abs(im.diff) + '% after a "yes"' + (im.clear ? '.' : ', which is within normal day-to-day noise.')) + '</p>') + '<p class="note">Tap a day to open its journal.</p>';
    },
    editDash() {
      const on = dash();
      return card('Show on my dashboard', Object.keys(MET).filter(shown).map((k) => '<div class="q"><span>' + MET[k].name + '</span><div class="yn"><button data-dash="' + k + '" aria-pressed="' + on.includes(k) + '" aria-label="' + MET[k].name + '"' + (sample ? ' disabled' : '') + '>' + ic('check') + '</button></div></div>').join(''));
    },
    hideSet() {
      return '<p class="sub" style="margin:0 0 14px">Hidden numbers leave Home, Health, Trends, the day pages and reports. They are still worked out, so nothing is lost when you show them again.</p>' + card('Show these numbers', Object.keys(MET).filter((k) => !KEEP.includes(k)).map((k) => '<div class="q"><span>' + MET[k].name + '</span><div class="yn"><button data-hide="' + k + '" aria-pressed="' + shown(k) + '" aria-label="Show ' + MET[k].name + '"' + (sample ? ' disabled' : '') + '>' + ic('check') + '</button></div></div>').join(''));
    },
    // the three score pages
    sleep() {
      const d = dayOf(view);
      return hero({ frac: d.sleepPct == null ? null : d.sleepPct / 100, color: COL.sleep, text: d.sleepPct == null ? '--' : d.sleepPct + '<small>%</small>', label: 'Sleep performance', level: d.sleepPct == null ? null : S.levelOf('perf', d.sleepPct), sub: '' }) +
        '<section class="card rows notch">' + SLP.map(([k, id]) => row({ icon: MET[k].icon, name: MET[k].name, extra: levels(S.levelOf(id, MET[k].get(d))), value: val(k, d), metric: k })).join('') + LV + '</section>' + gbox(sleepText(d), 'Explore my sleep insights', 'sleepMore') + (d.sleep ? '<div class="ch" style="margin:28px 0 12px"><div><h3 style="margin:0">' + (view === today ? 'Last night\'s sleep' : 'The night') + '</h3><p class="note" style="margin:2px 0 0"><b>' + dayName(view) + '</b> vs. prior 30 days</p></div><button class="cz" data-tab="sleepMore" data-to="editSleep">Edit ' + ic('pencil') + '</button></div>' + sleepParts(d) : '') + whoopSays(view, 'sleep') + weekly(['sleepPct', 'hoursPct', 'restore', 'consistency', 'inBed', 'efficiency', 'debt']);
    },
    recovery() {
      const d = dayOf(view), ln = learning(d);
      return hero({ frac: d.recovery == null ? null : d.recovery / 100, color: COL[d.band], learn: ln, text: ln ? ofN(ln) : d.recovery == null ? '--' : d.recovery + '<small>%</small>', label: ln ? 'Nights recorded' : 'Recovery', sub: d.recovery != null ? whyRecovery(d) : '' }) +
        '<section class="card rows notch">' + ['hrv', 'rhr', 'resp', 'sleepPct'].map((k) => mrow(k, d)).join('') + VS + '</section>' + gbox(recoveryText(d), 'Break down my recovery', 'recoveryMore') + whoopSays(view, 'recovery') + weekly(['recovery', 'hrv', 'rhr', 'resp', 'sleepPct']);
    },
    strain() {
      const d = dayOf(view), t = d.target;
      return hero({ frac: d.strain == null ? null : d.strain / 21, color: COL.strain, text: n1(d.strain), label: 'Day strain', band: t && [t.lo / 21, t.hi / 21], tick: t && t.mid / 21, sub: d.strain != null ? whyStrain(d) : '' }) +
        '<section class="card rows notch">' + ['zlow', 'zhigh', 'strength', 'steps'].map((k) => mrow(k, d)).join('') + VS + '</section>' + (d.strain == null && d.hrMin && !profileNow().age ? gbox('Strain is measured against your maximum heart rate, which starts from your age.', 'Add my age', 'you') : gbox(strainText(d), 'Explore my strain', 'strainMore')) + whoopSays(view, 'strain') + weekly(['strain', 'zlow', 'zhigh', 'steps', 'kcal', 'strength']);
    },
    sleepMore() {
      const d = dayOf(view), s = d.sleep, t = (x) => { const e = new Date(x); return pad(e.getHours()) + ':' + pad(e.getMinutes()); };
      let h = '';
      if (s) {
        const wph = (x) => (x.sleep && x.sleep.wakes != null && x.sleep.asleep ? x.sleep.wakes / (x.sleep.asleep / 60) : null), w1 = wph(d);
        h += nightCard(d) + '<section class="card rows" style="margin-top:0"><h2 style="padding-top:12px">The night</h2>' + row({ icon: 'moon', name: 'Time in bed', sub: clock(s.bed - (s.lay || 0) * MIN) + ' to ' + clock(s.wake), value: hm(d.inBed) }) +
          rangeRow({ icon: 'sun', name: 'Wake events per hour', sub: s.wakes == null ? '' : s.wakes + ' in the night' }, wph, w1, n1, 0.2) +
          rangeRow({ icon: 'clock', name: 'Time to fall asleep' }, sl('latency'), s.latency, words, 3) +
          rangeRow({ icon: 'lungs', name: 'Respiratory rate', metric: 'resp' }, MET.resp.get, MET.resp.get(d), n1, 0.2) +
          rangeRow({ icon: 'heart', name: 'Resting heart rate', metric: 'rhr' }, MET.rhr.get, MET.rhr.get(d), n0, 1) + mrow('debt', d, { name: 'Debt left for tonight', arrow: undefined }) + '</section>';
      } else h += card('', '<p class="sub">' + whySleep(d) + '.</p>');
      if (!sample) {
        const how = s ? { hr: 'Found from heart rate alone, so check the times.', band: 'Taken from the band\'s own sleep tracking.', you: 'Using the times you set.' }[s.how] : fixOf(view) ? 'You said you didn\'t sleep in this period.' : 'If you slept, you can add the times.';
        const cut = (s && s.early ? ' You already seemed asleep when the recording began, so set the real time if it was earlier.' : '') + (s && s.late ? ' You still seemed asleep when it ended, so the wake time may move after the next sync.' : '');
        h += card('<span id="editSleep">Edit sleep</span>', '<p class="sub" style="margin:0 0 12px">' + how + cut + '</p><div class="fields"><label>Fell asleep<input type="time" id="bedAt" value="' + (s ? t(s.bed) : '') + '"></label><label>Woke up<input type="time" id="wakeAt" value="' + (s ? t(s.wake) : '') + '"></label></div><div class="row"><button class="ghost" id="saveSleep">Save times</button>' + (fixOf(view) ? '<button class="ghost" id="autoSleep">Use automatic</button>' : s ? '<button class="ghost" id="noSleep">Not a sleep</button>' : '') + '</div>');
      }
      return h + trustNote(d);
    },
    recoveryMore() {
      const d = dayOf(view), one = (k) => { const x = vs(k), b = d.vitals && d.vitals[k]; return '<section class="card"><div class="ch"><h2>' + MET[k].name + '</h2><span class="num" style="font-size:22px">' + val(k, d) + ' ' + arrow(x) + '</span></div>' + trend(k, since(30), view, b && b.lo != null ? [b.lo, b.hi] : null) + '<p class="note">' + (x.mean == null || x.dir == null ? 'Your usual range shows after 4 nights.' : 'Your last 30 days average ' + MET[k].fmt(x.mean) + (MET[k].unit ? ' ' + MET[k].unit : '') + '.') + '</p></section>'; };
      let h = '';
      if (d.z) {
        const g = (n, z) => (z == null ? '' : '<div class="card imp"><div><span>' + n + '</span><span style="color:' + (z > 0.3 ? COL.teal : z < -0.3 ? COL.warn : '#c5cbcf') + '">' + (z > 0.3 ? 'HELPED' : z < -0.3 ? 'HELD BACK' : 'TYPICAL') + '</span></div>' + impBar(z / 2.5, z > 0.3 ? COL.teal : z < -0.3 ? COL.warn : '#8d969b') + '</div>'), off = (z) => (z == null ? null : Math.min(0, 1.5 - Math.abs(z)));
        h += '<h2>What shaped your recovery</h2>' + g('Heart rate variability', d.z.hrv) + g('Resting heart rate', d.z.rhr) + g('Sleep performance', d.z.sleep) + g('Respiratory rate', off(d.z.resp)) + g('Skin temperature', off(d.z.temp));
      }
      const have = (k) => days.filter((x) => MET[k].get(x) != null).length, ks = ['recovery', 'hrv', 'rhr', 'resp', 'temp', 'sleepPct'].filter(have), ln = learning(d);
      // one night can't draw a trend: list the readings instead of five charts with a single dot
      if (ks.length && ks.every((k) => have(k) < 2)) return h + '<section class="card rows" style="margin-top:0"><h2 style="padding-top:12px">First readings</h2>' + ks.map((k) => mrow(k, d)).join('') + '</section><section class="card"><h2>Your usual range</h2>' + (ln ? progress(ln[0], ln[1], ln[0] + ' of ' + ln[1] + ' nights') : '') + '<p class="sub" style="margin-top:10px">Trends draw themselves here from your second night.</p></section>' + trustNote(d);
      return h + (h ? '<div style="height:10px"></div>' : '') + ks.map(one).join('') + trustNote(d);
    },
    strainMore() {
      const d = dayOf(view), a = (d.workouts || []).filter((x) => x.strain != null);
      return heartCard(d) +
        (d.zones ? zoneCard([0, 1, 2, 3, 4].map((i) => zpart(d, i)), 'Time in your activities. ') : '') + card('What added strain', a.length ? a.map((x) => '<button class="act" data-act="' + x.start + '"><span class="bl" style="background:' + COL.strain + '">' + ic(sportIcon(x.type)) + n1(x.strain) + '</span><span class="nm">' + esc(x.type || 'Activity found') + '</span><span class="tm" style="border-color:' + COL.strain + '">' + clock(x.start) + '<br>' + clock(x.end) + '</span></button>').join('') + '<p class="note">Strains don\'t add up: each point is harder to earn than the last.</p>' : '<p class="sub">' + (d.strain == null ? whyStrain(d) + '.' : 'No activities, so this came from the rest of your day.') + '</p>') +
        (days.some((x) => x.strain != null) ? card('Day strain, last ' + since(30) + ' days', trend('strain', since(30), view)) : '') + card('Strain & recovery', strainRecovery());
    },
    metric() {
      return trendView();
    },
    health() {
      const d = dayOf(view), v = vitalsOf(d), h = S.bodyAge(days, spanEnd(view), profileNow()), got = S.bodyAge(days, view, 0).nights, st = d.stress, sn = !sample && window.StrapWhoop && window.StrapWhoop.snapshot && window.StrapWhoop.snapshot(), he = sn && sn.health, wa = h.age == null && he && he.whoopAge != null ? { age: he.whoopAge, years: -(he.yearsYounger || 0), pace: he.paceOfAging, on: shortDay(sn.key) } : null, A = wa || h;
      return '<button class="hb1" data-tab="healthspan" aria-label="Healthspan"><canvas class="orbC" width="400" height="400"></canvas><span class="in"><span class="num">' + (A.age == null ? ofN([got, 21]) : n1(A.age)) + '</span><span class="lab">' + (wa ? 'WHOOP age' : A.age == null ? 'Nights recorded' : 'Body age') + '</span>' + (A.age == null ? '' : '<span class="yy" style="color:' + (A.years <= 0 ? COL.teal : COL.warn) + '">' + n1(Math.abs(A.years)) + ' years ' + (A.years <= 0 ? 'younger' : 'older') + '</span>') + '</span></button>' +
        card('Pace of aging' + paceTag(h, spanEnd(view)), (h.pace == null && wa && wa.pace != null ? paceBar(wa) + '<p class="note">From WHOOP, ' + wa.on + '. Ours starts after 21 nights' + (got ? ': ' + got + ' so far' : '') + '.</p>' : h.pace == null ? progress(Math.min(21, got), 21, h.age == null ? 'Body age starts after 21 nights within 30 days' + (profileNow().age ? '.' : ', and needs your age.') : 'Shows once there are earlier months to compare with.') : paceBar(h)) + '<div class="row" style="margin-top:14px"><button class="ghost" data-tab="healthspan">Go to Healthspan</button></div>') + liveCard() + dayNav() +
        '<section class="card rows" style="margin-top:0"><h2 style="padding-top:12px">Health monitor' + (v.some((x) => x.ok != null) ? '' : '<span class="tag">Learning</span>') + '</h2>' + v.map((x) => row({ icon: MET[x.k].icon, name: vName(x), value: vVal(x), tab: 'monitor', extra: x.ok == null ? '' : '<span class="bdg ' + (x.ok ? '' : 'w') + '" style="width:20px;height:20px;padding:4px;font-size:12px;line-height:12px">' + (x.ok ? ic('check') : '!') + '</span>' })).join('') + '</section>' +
        '<button class="card" data-tab="stress" style="display:block;color:#fff;text-align:left;font-weight:500"><div class="ch"><h2>Stress monitor' + (st && st.early ? ' <span class="dimt">early reading</span>' : '') + '</h2>' + (st ? '<span class="num" style="font-size:24px">' + n1(st.last) + '</span>' : '<span class="tag">Learning</span>') + '</div>' + stressBody(d) + '</button><section class="card rows" style="margin-top:0">' + mrow('vo2', d) + mrow('steps', d) + '</section><section class="card rows" style="margin-top:0;padding-bottom:4px">' + row({ icon: 'book', name: 'Health report', sub: '30 and 180 days, to share', tab: 'report', extra: '<span class="dimt" style="width:13px">' + ic('next') + '</span>' }) + '</section>';
    },
    monitor() {
      const d = dayOf(view), v = vitalsOf(d);
      return liveCard() + dayNav() + '<div class="half vt">' + v.map((x) => {
        const m = MET[x.k], mid = x.lo == null ? 0 : (x.lo + x.hi) / 2, e = x.lo == null ? 0 : (x.hi - x.lo) / 2, lim = x.lo == null ? '' : x.k === 'temp' ? '−' + e.toFixed(1) + ' to +' + e.toFixed(1) : m.fmt(x.lo) + ' to ' + m.fmt(x.hi);
        return '<button class="card" data-metric="' + x.k + '"><span class="ic">' + ic(m.icon) + '</span><b>' + vName(x) + '</b><span class="num">' + vVal(x) + '<small>' + (m.unit || '') + '</small></span><span class="pill' + (x.ok == null ? ' n' : x.ok ? '' : ' w') + '">' + (x.value == null ? 'No reading' : x.ok == null ? 'Learning your range' : x.ok ? ic('check') + 'within ' + lim : (x.value > x.hi ? '▲ ' : '▼ ') + 'usual ' + lim) + '</span></button>';
      }).join('') + '</div><section class="card rows" style="margin-top:0;padding-bottom:4px">' + row({ icon: 'book', name: 'Share your health report', sub: '30 and 180 days', tab: 'report', extra: '<span class="dimt" style="width:13px">' + ic('next') + '</span>' }) + '</section>' + '<p class="note">Blood oxygen is the band\'s own reading, about every 20 minutes asleep: an estimate that misses short dips, not a medical test.</p>';
    },
    healthspan() {
      // WHOOP's own Healthspan from an imported snapshot sits under ours, named as WHOOP's.
      const sn = !sample && WH() && WH().snapshot(), wh = sn && sn.health && Object.keys(sn.health).length ? snapView({ key: sn.key, health: sn.health }) : '';
      return screens.healthspanOwn() + wh + whoopWeeks() + whoopBodyAge();
    },
    healthspanOwn() {
      const end = spanEnd(view), h = S.bodyAge(days, end, profileNow()), N = { hours: ['Hours of sleep', 'moon', (v) => hm(v * 60)], consistency: ['Sleep consistency', 'nights', (v) => n0(v) + '%'], steps: ['Steps a day', 'shoe', big3], easy: ['Zones 1-3 a week', 'zlow', hm], hard: ['Zones 4-5 a week', 'zhigh', hm], strength: ['Strength a week', 'weight', hm], rhr: ['Resting heart rate', 'heart', n0], vo2: ['VO₂ max', 'lungs', n0], lean: ['Lean body mass', 'person', (v) => n1(v) + '%'] };
      if (h.age == null) return '<div class="orb"><canvas class="orbC" width="680" height="680"></canvas><div class="in"><div class="num">' + ofN([S.bodyAge(days, view, 0).nights, 21]) + '</div><div class="lab">Nights recorded</div></div></div>' + card('', '<p class="sub">' + (profileNow().age ? 'Body age shows after 21 nights of sleep within 30 days.' : 'Needs your age, and 21 nights of sleep.') + '</p>' + (profileNow().age ? '' : '<div class="row"><button class="primary" data-tab="you">Add my details</button></div>'));
      return '<p class="note" style="text-align:center;margin:-6px 0 6px">Next update ' + shortDay(S.addDays(spanEnd(today), 8)) + '</p><div class="day wk"><button data-go="-7" aria-label="Previous week"' + (view <= S.addDays(today, -HISTORY + 7) ? ' disabled' : '') + '>' + ic('back') + '</button><span>' + shortDay(S.addDays(end, -6)) + ' - ' + shortDay(end) + '</span><button data-go="7" aria-label="Next week"' + (end >= spanEnd(today) ? ' disabled' : '') + '>' + ic('next') + '</button></div><div class="orb"><canvas class="orbC" width="680" height="680"></canvas><div class="in"><div class="num">' + n1(h.age) + '</div><div class="lab" style="margin-top:4px">Body age</div><div style="font-size:13px;font-weight:600;color:' + (h.years <= 0 ? COL.teal : COL.warn) + ';margin-top:8px">' + n1(Math.abs(h.years)) + ' years ' + (h.years <= 0 ? 'younger' : 'older') + '</div></div></div>' +
        '<div class="hsTop" aria-hidden="true"><span><b class="num" style="color:' + (h.years <= 0 ? COL.teal : COL.warn) + '">' + n1(Math.abs(h.years)) + '</b>years ' + (h.years <= 0 ? 'younger' : 'older') + '</span><span class="mid"><b class="num">' + n1(h.age) + '</b>body age</span><span><b class="num">' + (h.pace == null ? '--' : n1(h.pace) + 'x') + '</b>pace of aging</span></div>' + '<h2 style="margin:6px 0 0">Pace of aging' + paceTag(h, end) + '</h2>' + (h.pace == null ? '<p class="sub" style="margin:6px 0 16px">Shows after 21 more nights from the months before, to compare with.</p>' : paceBar(h) + '<p class="note" style="margin:-8px 0 14px">Checked against a year of a member\'s WHOOP pace, ours rose and fell with it but read about 0.5x higher, mostly because that check had no VO₂ max. Treat small differences from 1.0x with care.</p>') +
        '<section class="card notchy">' + paceText(h) + '</section><h3>What moves it</h3>' + [['Sleep', ['hours', 'consistency']], ['Strain', ['easy', 'hard', 'strength', 'steps']], ['Fitness', ['vo2', 'rhr', 'lean']]].map((g) => { const l = g[1].map((k) => h.rows.find((r) => r.id === k)).filter(Boolean); return l.length ? '<h2 class="gh hsg">' + g[0] + '<span class="dimt">▼ 6 months <i></i> ▲ 30 days</span></h2>' + l.map((r) => hsRow(r, N)).join('') : ''; }).join('') + '<div class="half hsL"><button class="card" data-tab="badges"><span class="lab">Achievements</span><span class="st">Badges, body age ones included</span></button><button class="card" data-tab="editPlan"><span class="lab">Make a plan</span><span class="st">Pick the habits to work on</span></button></div>' + ageTrend(end) + paceTrend(end) + '<p class="note" id="paceNote">Years, from the six months up to the end of that week. Built from published studies of large groups, so it is a rough guide and not a diagnosis. Each habit is zero at its target and can move the total by up to 3 years. Lean body mass counts only with a body fat share in Your details.</p>';
    },
    stressSet,
    settings,
    stress() {
      const d = dayOf(view), x = d.stress;
      const plain = '<div class="day pl">' + dayPill().replace(/<span>.*?<\/span>/, '<span>' + (view === today ? 'Today' : dateOf(view, { weekday: 'short', day: 'numeric', month: 'short' })) + '</span>') + '</div>', wait = d.stressWait != null;
      return plain + (x && stressDay(d).last != null ? gauge(stressDay(d).last, clock(stressAt(d))) : gauge(null, wait ? 5 * d.calmMin + ' of 60 calm min' : '', wait ? 'Learning' : null)) + (d.hrMin ? stressZoom(d) + '<section style="margin:0 0 26px">' + stressBody(d, zoom) + '</section>' : '') + (x ? (view === today ? '<p class="say">' + stressSay(stressDay(d).last) + '</p>' : '') + (x.early ? '<section class="card"><h2>Early reading</h2>' + progress(Math.min(36, d.stressWait), 36, +(d.stressWait / 12).toFixed(1) + ' of 3 calm waking hours from earlier days') + '<p class="note" style="margin-top:10px">Until then today is measured against the calm hours there are, today\'s included. The ups and downs are real; the level can still shift.</p></section>' : '') + stressSplit(d) :
        '<section class="card">' + (wait ? '<h2>Learning your normal</h2>' + progress(d.calmMin, 12, 5 * d.calmMin + ' of 60 calm waking minutes') + '<p class="note" style="margin-top:10px">Then the line fills in, with your low, medium and high time for the whole day, outside activities and asleep.</p>' : '<p class="sub">' + stressWhy(d) + '</p>') + '</section>') +
        '<h3>Sessions</h3><div class="half"><button class="card" data-breathe="calm"><span class="lab">Relaxation</span><span class="st">3 min of slow breathing</span></button><button class="card" data-breathe="alert"><span class="lab">Alertness</span><span class="st">2 min with a longer inhale</span></button></div>' + howCards();
    },
    breathe() {
      return card('', '<div class="breath"><i' + (breathe.kind === 'alert' ? ' class="up"' : '') + '></i></div><div class="big"><div class="l" id="bPhase">Breathe in</div><div class="s" id="bLeft"></div></div><div class="two" style="align-items:center;margin:18px 0"><span class="lab">Heart rate</span><span class="num"><span class="liveHr">' + (sample ? '--' : esc($('hr').textContent)) + '</span></span></div><button class="ghost" data-back="1">Finish</button>') + '<p class="note">Stop if you feel light-headed. Not while driving or in water.</p>';
    },
    planner() {
      const d = dayOf(today), t = d.tonight, bt = bedtime(d);
      const aim = aimNow(), goal = wakeGoal(), wk = last(30).filter((q) => q.sleep), mid = (f) => S.median(wk.map((q) => (f(q.sleep) - S.dayStart(q.day)) / MIN)), u = wk.length >= 4 ? [mid(lying), mid((q) => q.wake)].map((m) => clock(S.dayStart(today) + Math.round(m / 5) * 5 * MIN)) : null;
      // a bedtime far from the usual one is hard to keep, so say so and name the next goal
      const beds = wk.map((q) => (q.sleep.bed - (q.sleep.lay || 0) * MIN - S.dayStart(q.day)) / MIN), before = bt && beds.length ? S.median(beds) - (bedAt(d, aim) - S.dayStart(S.addDays(today, 1))) / MIN : 0, next = aim > 85 ? 85 : aim > 70 ? 70 : null;
      const early = before >= 60 ? ' That is ' + Math.floor(before / 60) + ' h ' + Math.round(before % 60) + ' min earlier than ' + (beds.length > 1 ? 'usual' : 'last night') + '.' + (next ? ' For ' + next + '%, be in bed by ' + clock(bedAt(d, next)) + '.' : '') : '';
      return '<p class="say" style="text-align:center;margin:4px 12px 26px">' + (bt ? 'Be in bed by ' + bt + ' to get ' + aim + '% of the sleep you need by ' + clock(at(S.addDays(today, 1), goal)) + '.' : 'Pick a wake time to get a bedtime.') + early + '</p>' +
        '<div class="pl"><div class="two"><div><div class="num bed">' + (bt || '--') + '</div><div class="lab">Suggested<br>bedtime</div></div><div><div class="num">' + (goal ? clock(at(S.addDays(today, 1), goal)) : '--') + '</div><div class="lab">Your<br>wake time</div></div></div><div class="lab ti">Time in bed</div><div class="tl"><b class="num">' + (t ? hm((t.total * aim) / 100 + spare(t.total)) : '--') + '</b></div>' + (u ? '<div class="op"><span>Usual</span></div><p class="note">' + u[0] + ' to ' + u[1] + '</p>' : '') + '</div>' +
        card('Plan', '<div class="fields"><label>Wake up at<input type="time" id="wakeGoal" value="' + esc(wakeGoal() || '') + '"' + (sample ? ' disabled' : '') + '></label><label>Goal<select id="aim"' + (sample ? ' disabled' : '') + '>' + [[100, 'Peak (100%)'], [85, 'Perform (85%)'], [70, 'Get by (70%)']].map((o) => '<option value="' + o[0] + '"' + ((profile.aim || 100) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label></div>') +
        (t ? needCard('Sleep needed tonight', t) : '') + '<p class="note">' + (t ? 'Adds ' + spare(t.total) + ' minutes for falling asleep and waking up at night' + (slept().length >= 3 ? ', as on your usual nights' : '') + '. ' + (slept().length < 3 ? 'An early estimate until 3 nights are recorded. ' : '') : '') + 'The band can\'t buzz you awake from here.</p>';
    },
    plus() {
      const a = read(RUN, null);
      return (a && !sample ? running1() : LOG && !sample ? LOG.startCard() : card('Start an activity', '<div class="sports">' + SPORTS.map((x) => '<button class="ghost" data-start="' + x + '">' + x + '</button>').join('') + '</div><p class="note">Keep this page open and the band connected to record heart rate.</p>')) +
        '<section class="card rows" style="margin-top:0;padding-bottom:4px">' + row({ icon: 'clock', name: 'Add a past activity', tab: 'log' }) + (LOG ? row({ icon: 'weight', name: 'Strength Trainer', tab: 'strength' }) : '') + row({ icon: 'book', name: 'Journal', tab: 'journal' }) + row({ icon: 'wave', name: 'Breathing session', tab: 'breathe' }) + '</section>';
    },
    log() {
      if (LOG) return LOG.screens.log();
      return dayNav() + card('Add a past activity', '<div class="fields"><label>Activity<select id="aType">' + SPORTS.map((x) => '<option>' + x + '</option>').join('') + '<optgroup label="Recovery (no strain)">' + RECOVERY.map((x) => '<option>' + x + '</option>').join('') + '</optgroup></select></label><span></span><label>Started<input type="time" id="aFrom"></label><label>Ended<input type="time" id="aTo"></label></div><div class="row"><button class="primary" id="saveAct">Save activity</button></div><p class="note" id="actMsg">Strain is worked out if heart rate was recorded then. Recovery activities get none, as in WHOOP.</p>');
    },
    activity() {
      const d = dayOf(view), a = actNow(d);
      if (!a) return card('', '<p class="sub">This activity isn\'t here any more.</p>');
      const hhmm = (t) => { const q = new Date(t); return pad(q.getHours()) + ':' + pad(q.getMinutes()); }, how = !a.id ? 'Detected from heart rate' : a.from === 'found' ? 'Detected, then edited by you' : a.id === a.start || a.from === 'live' ? 'Recorded live' : 'Added by you';
      const i0 = Math.max(0, Math.floor((a.start - S.dayStart(view)) / (5 * MIN)) - 1), i1 = Math.min(288, Math.ceil((a.end - S.dayStart(view)) / (5 * MIN)) + 1);
      const like = days.reduce((q, x) => q.concat(x.day < view && x.day >= S.addDays(view, -30) ? (x.workouts || []).filter((y) => (y.type || '') === (a.type || '') && y.zones) : []), []), sum = a.zones ? a.zones.reduce((x, y) => x + y, 0) || 1 : 1;
      const range = (i) => { const v = like.map((y) => (100 * y.zones[i]) / (y.zones.reduce((p, q) => p + q, 0) || 1)); if (v.length < 4) return null; const m = S.mean(v), e = Math.max(S.sd(v), 1.5); return [Math.max(0, m - e), Math.min(100, m + e)]; };
      const pc = byMax() ? [0.5, 0.6, 0.7, 0.8, 0.9, 1] : [0.4, 0.6, 0.7, 0.8, 0.9, 1], bpm = (f) => Math.round(byMax() ? f * d.hrMax : d.rest + f * (d.hrMax - d.rest)), was = like.map((y) => y.strain).filter((v) => v != null), df = was.length >= 4 && a.strain != null ? a.strain - S.mean(was) : null, some = like.length >= 4;
      return (LOG ? '<div class="lgMenuRow">' + LOG.menuButton(a, !!sample) + '</div>' : '') + '<p class="aw">' + dateOf(view, { weekday: 'long', day: 'numeric', month: 'long' }) + '<br><span>' + clock(a.start) + ' to ' + (S.dayKey(a.end) !== S.dayKey(a.start) ? dateOf(S.dayKey(a.end), { weekday: 'short' }) + ' ' : '') + clock(a.end) + ' · ' + how + '</span></p><div class="as"><div><div class="num" style="color:' + COL.strain + '">' + n1(a.strain) + (df == null ? '' : '<span class="dl1">' + (df >= 0 ? '▲ ' : '▼ ') + n1(Math.abs(df)) + '</span>') + '</div><div class="lab">Activity strain</div></div><div><div class="num">' + n0(a.kcal) + '</div><div class="lab">Calories</div></div><div><div class="num">' + n0(a.avg) + '<small>/ ' + n0(a.max) + '</small></div><div class="lab">Avg / max HR</div></div></div>' + (a.strain == null ? '<p class="sub">' + (a.secs ? 'Strain needs your age.' : 'No heart rate was recorded.') + '</p>' : '') +
        chart({ name: 'Heart rate during the activity', type: 'line', color: COL.strain, empty: 'No heart rate recorded.', h: 190, pts: (d.curve || []).slice(i0, i1).map((v, i) => ({ v, label: clock(S.dayStart(view) + (i0 + i) * 5 * MIN), tip: v + ' bpm' })), ticks: [[0, clock(a.start)], [i1 - i0 - 1, clock(a.end)]] }) +
        splitLoad(a) + keyStats(a, like) + '<div class="tr1" style="margin-bottom:10px"><span>' + (some ? '<i class="rk"></i>Typical range' : 'Heart rate zones') + '</span><span>Duration <b class="num">' + hm((a.end - a.start) / MIN) + '</b></span></div>' +
        (a.zones ? [4, 3, 2, 1, 0].map((i) => { const v = (100 * a.zones[i]) / sum, q = range(i), t = Math.round(a.zones[i] * 60); return '<div class="card zc' + (a.zones[i] > 0 ? '' : ' off') + '"><div><b>Zone ' + (i + 1) + '</b><span>' + (i === 4 ? bpm(0.9) + '+' : bpm(pc[i]) + '-' + (bpm(pc[i + 1]) - 1)) + ' bpm</span><span style="color:' + ZCOL[i] + '">' + n0(v) + '%</span><span class="num">' + Math.floor(t / 3600) + ':' + pad(Math.floor(t / 60) % 60) + '<small>:' + pad(t % 60) + '</small></span></div>' + (a.zones[i] > 0 ? '<div class="rb"><i style="width:' + v + '%;background:' + ZCOL[i] + '"></i>' + (q ? '<b style="left:' + q[0] + '%;width:' + (q[1] - q[0]) + '%"></b>' : '') + '</div>' : '') + '</div>'; }).join('') + '<p class="note">' + (byMax() ? 'Zones are shares of your maximum heart rate (' + n0(d.hrMax) + ' bpm).' : 'Zones are shares of the range between your resting and maximum heart rate (' + n0(d.rest) + ' and ' + n0(d.hrMax) + ' bpm), and move when those do.') + ' <button class="in1" data-tab="settings">View heart rate settings</button></p><div style="height:12px"></div>' : '') +
        '<button class="ghost" data-share="activity" style="margin-bottom:12px">Share this activity</button>' + (LOG ? LOG.actPanel(a, !!sample) : sample ? '' : '<details class="card" style="margin-top:12px"' + (a.id ? '' : ' open') + '><summary>' + (a.id ? 'Edit activity' : 'What was it?') + '</summary><div class="fields" style="margin-top:14px"><label>Activity<select id="eType">' + (a.type ? '' : '<option value="">Choose</option>') + SPORTS.map((x) => '<option' + (x === a.type ? ' selected' : '') + '>' + x + '</option>').join('') + '<optgroup label="Recovery (no strain)">' + RECOVERY.map((x) => '<option' + (x === a.type ? ' selected' : '') + '>' + x + '</option>').join('') + '</optgroup></select></label><span></span><label>Started<input type="time" id="eFrom" value="' + hhmm(a.start) + '"></label><label>Ended<input type="time" id="eTo" value="' + hhmm(a.end) + '"></label></div><div class="row"><button class="primary" id="editAct">Save</button><button class="ghost" id="delAct">' + (a.id ? 'Delete' : 'Not an activity') + '</button></div><p class="note" id="actMsg">Slide a finger along the heart rate above to find the times. Strain is worked out again.</p></details>');
    },
    trends() {
      const w = S.week(days, today, today), cmp = (name, icon, k, f, better) => {
        const a = w.now[k], b = w.before[k]; if (!a) return '';
        const df = b ? a.v - b.v : null, flat = df == null || f(a.v) === f(b.v);
        return row({ icon, name, value: f(a.v), was: b ? f(b.v) : '', arrow: df == null ? null : { dir: flat ? 0 : df > 0 ? 1 : -1, good: flat ? 0 : (df > 0 ? 1 : -1) * (better || 0) } });
      };
      const rows = cmp('Recovery', 'heart', 'recovery', (v) => n0(v) + '%', 1) + cmp('Strain, full days', 'bolt', 'strain', n1) + cmp('Hours of sleep', 'moon', 'asleep', hm, 1) + cmp('Heart rate variability', 'hrv', 'hrv', n0, 1) + cmp('Resting heart rate', 'heart', 'rhr', n0, -1) + cmp('Stress awake', 'wave', 'stress', n1, -1);
      return card('Strain & recovery', strainRecovery()) + (rows ? '<section class="card rows" style="margin-top:0"><h2 style="padding-top:12px">Weekly report</h2>' + rows + '<button class="m" data-tab="month"><span class="lab">Monthly report</span><span class="dimt" style="width:13px">' + ic('next') + '</span></button><div class="legend"><i class="ar up g"></i><i class="ar dn b"></i><span><b>Last 7 days</b> vs. the 7 before</span></div><p class="note">' + w.now.acts + (w.now.acts === 1 ? ' activity' : ' activities') + ' and ' + words(w.now.zones.reduce((a, b) => a + b, 0)) + ' in heart rate zones.</p><button class="ghost" data-pdf="week" style="margin:4px 0 14px">Save the week as PDF</button></section>' : '') +
        [['Recovery', ['recovery', 'hrv', 'rhr', 'resp', 'spo2', 'temp']], ['Sleep', ['sleepPct', 'asleep', 'hoursPct', 'consistency', 'efficiency', 'sleepStress', 'restore', 'debt']], ['Strain', ['strain', 'zlow', 'zhigh', 'strength', 'steps', 'kcal', 'vo2']], ['Stress', ['stress', 'stressCalm', 'stressSleep']]].map((g) => '<section class="card rows" style="margin-top:0;padding-bottom:4px"><h2 style="padding-top:12px">' + g[0] + '</h2>' + g[1].map((k) => mrow(k, dayOf(today), { arrow: vs(k, today) })).join('') + '</section>').join('');
    },
    journal() {
      const all = sample ? sample.journal : journal, a = (all[view] && all[view].answers) || {};
      const on = (k) => all[k] && Object.keys(all[k].answers).some((q) => q[0] !== '_'), w = last(7, S.addDays(view, 3) > today ? today : S.addDays(view, 3)), known = CATALOG.reduce((x, g) => x.concat(g[1].map((q) => q[0])), []), its = items();
      const groups = CATALOG.map((g) => [g[0], its.filter((q) => g[1].some((y) => y[0] === q[0]))]).concat([['Your own', its.filter((q) => !known.includes(q[0]))]]).filter((g) => g[1].length);
      return dayNav() + '<div class="js">' + w.map((x) => '<button data-jday="' + x.day + '"' + (x.day === view ? ' aria-current="date"' : '') + '><span>' + dateOf(x.day, { weekday: 'short' }) + '</span><b>' + Number(x.day.slice(8)) + '</b><i' + (on(x.day) ? ' class="on">' + ic('check') : '>') + '</i></button>').join('') + '</div><h3 class="jq">What ' + (view === today ? 'is happening today' : 'happened') + ',<br>' + dateOf(view, { month: 'long', day: 'numeric' }) + '?</h3>' +
        groups.map((g) => '<div class="jg"><span>' + g[0] + '</span></div>' + g[1].map((q) => '<div class="card jc"><span>' + esc(q[1]) + '</span><div class="yn">' + [[0, 'No', 'cross'], [1, 'Yes', 'check']].map((o) => '<button data-q="' + esc(q[0]) + '" data-a="' + o[0] + '" aria-label="' + o[1] + '" aria-pressed="' + (a[q[0]] != null && !!a[q[0]] === !!o[0]) + '"' + (sample ? ' disabled' : '') + '>' + ic(o[2]) + '</button>').join('') + '</div>' + (a[q[0]] && AMT[q[0]] ? '<div class="am"><span>' + AMT[q[0]][0] + '</span><button data-amt="' + q[0] + '" data-by="-1" aria-label="Fewer"' + (sample ? ' disabled' : '') + '>−</button><b class="num">' + ((a._amt && a._amt[q[0]]) || '--') + '</b><button data-amt="' + q[0] + '" data-by="1" aria-label="More"' + (sample ? ' disabled' : '') + '>+</button></div>' : '') + '</div>').join('')).join('') +
        gbox('See which habits come before better and worse recoveries.', 'Journal insights', 'insights') + '<button class="ghost" data-tab="habits" style="margin-bottom:12px">Habit calendar</button>' +
        (sample ? '' : LOG ? LOG.picker(picked(), !its.length) : '<details class="card"><summary>Choose what to track</summary>' + CATALOG.map((g) => '<h2 style="margin:16px 0 4px">' + g[0] + '</h2>' + g[1].map((q) => '<div class="q"><span>' + q[1] + '</span><div class="yn"><button data-pick="' + q[0] + '" aria-label="' + q[1] + '" aria-pressed="' + picked().includes(q[0]) + '">' + ic('check') + '</button></div></div>').join('')).join('') + '<div class="row"><input id="addQ" maxlength="40" placeholder="Add your own" aria-label="Add your own question"><button class="ghost" id="addQGo" style="flex:0 0 80px">Add</button></div></details>');
    },
    insights() {
      const all = sample ? sample.journal : journal, ds = days.filter((d) => d.day > S.addDays(today, -90)), wq = whoopItems(), wd = wq.length ? allDays().filter((d) => d.from === 'whoop') : [], wj = wq.length ? WH().journal() : {};
      const wrows = wq.map((q) => [q[1].replace(/ \(WHOOP\)$/, ''), S.impact(wd, wj, q[0])]).filter((r) => r[1].yes + r[1].no), wready = wrows.filter((r) => r[1].diff != null).sort((x, y) => y[1].diff - x[1].diff);
      const whoopYear = !wrows.length ? '' : '<h2 class="gh">From your WHOOP journal</h2><p class="note" style="margin:0 0 10px">' + wd.length + ' days of WHOOP\'s own recovery against your WHOOP journal answers, up to ' + dateOf(wd[wd.length - 1].day, { day: 'numeric', month: 'short', year: 'numeric' }) + '. WHOOP\'s questions, in its words.</p>' +
        wready.map(([n, r]) => { const c = !r.clear ? '#8d969b' : r.diff > 0 ? COL.teal : COL.warn; return '<div class="card imp"><div><span>' + esc(n) + '</span><span class="num" style="color:' + c + '">' + (r.diff > 0 ? '+' : r.diff < 0 ? '−' : '') + Math.abs(r.diff) + '%</span></div>' + impBar(r.diff / Math.max(10, ...wready.map((q) => Math.abs(q[1].diff))), c) + '<p class="note" style="margin:6px 0 0">' + r.yes + ' yes, ' + r.no + ' no</p></div>'; }).join('') +
        wrows.filter((r) => r[1].diff == null).map((r) => '<div class="card lk1"><b>' + esc(r[0]) + '</b><span class="dimt">' + r[1].yes + ' yes, ' + r[1].no + ' no: too few of one answer to compare</span></div>').join('');
      const auto = [['81%+ sleep performance', (d) => (d.sleepPct == null ? null : d.sleepPct >= 81)], ['80%+ sleep consistency', (d) => (d.consistency == null ? null : d.consistency >= 80)], ['12+ strain the day before', (d, p) => (!p || p.strain == null ? null : p.strain >= 12)], ['Activity the day before', (d, p) => (!p || !p.hrMin ? null : (p.workouts || []).length > 0)], ['3%+ of the day before in high stress', (d, p) => { if (!p || !p.stress) return null; const l = p.stress.levels, t = l[0] + l[1] + l[2]; return t ? l[2] / t >= 0.03 : null; }]];
      const rows = CATALOG.reduce((x, g) => x.concat(g[1]), []).concat(sample ? [] : read(ITEMS, [])).map((q) => [q[1], S.impact(ds, all, q[0]), items().some((y) => y[0] === q[0])]).concat(auto.map((q) => [q[0], S.impactBy(ds, q[1]), true])).filter((r) => r[2] || r[1].yes + r[1].no), locked = rows.filter((r) => r[1].diff == null).sort((x, y) => Math.min(5, y[1].yes) + Math.min(5, y[1].no) - Math.min(5, x[1].yes) - Math.min(5, x[1].no)), ready = rows.filter((r) => r[1].diff != null).sort((x, y) => y[1].diff - x[1].diff), top = Math.max(10, ...ready.map((r) => Math.abs(r[1].diff)));
      return '<div class="lab dimt" style="font-size:10.5px">Refreshed daily</div><h3 style="margin:8px 0 4px">Recovery Impact Analysis</h3><p class="sub">Your next-morning recovery on days with a habit against days without, over the past 90 days.</p><div style="height:12px"></div>' +
        (ready.length ? '<div class="imp-h"><span style="color:' + COL.warn + '"><i class="ar dn b"></i> HURTS</span><span>% IMPACT</span><span style="color:' + COL.teal + '">HELPS <i class="ar up g"></i></span></div>' + ready.map(([n, r]) => { const c = !r.clear ? '#8d969b' : r.diff > 0 ? COL.teal : COL.warn; return '<div class="card imp"><div><span>' + esc(n) + '</span><span class="num" style="color:' + c + '">' + (r.diff > 0 ? '+' : r.diff < 0 ? '−' : '') + Math.abs(r.diff) + '%</span></div>' + impBar(r.diff / top, c) + '</div>'; }).join('') + '<p class="note">Grey means the difference is within normal day-to-day noise. These are links, not proof of cause.</p>'
          : card('', '<p class="sub">A habit shows up once it has 5 "yes" and 5 "no" days, each followed by a recovery score.</p>')) +
        (locked.length ? '<h2 class="gh">Keep logging to unlock</h2><p class="note" style="margin:0 0 10px">' + (days.some((d) => d.recovery != null) ? 'A day counts once the next morning has a recovery score.' : 'A day counts once the next morning has a recovery score. Yours start after 4 nights, so everything reads 0 until then.') + '</p>' + locked.map((r) => '<div class="card lk1"><b>' + esc(r[0]) + '</b>' + [['Yes', r[1].yes], ['No', r[1].no]].map((q) => '<span>' + q[0] + ' <i>' + [0, 1, 2, 3, 4].map((i) => '<u' + (i < q[1] ? ' class="on"' : '') + '></u>').join('') + '</i><b class="num">' + Math.min(5, q[1]) + '/5</b></span>').join('') + '</div>').join('') : '') + whoopYear;
    },
    whoopDay() {
      const w = WH() && WH().day(wview); if (!w) return card('', '<p class="sub">No WHOOP data for this day.</p>');
      // WHOOP's own local time for each row, whatever zone the phone is in now.
      const t = (ms, tz) => (ms == null ? null : new Date(ms + (tz == null ? 0 : tz * MIN)).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: tz == null ? undefined : 'UTC' }));
      const q = (n, v, u) => (v == null || v === '' ? '' : '<div class="q"><span>' + esc(n) + '</span><b class="num">' + v + (u ? ' <span class="dimt">' + u + '</span>' : '') + '</b></div>');
      const m = (v) => (v == null ? null : hm(v)), y = w.cycle || {};
      const sleepRows = (s) => q('Fell asleep', t(s.onset, s.tz)) + q('Woke', t(s.wake, s.tz)) + q('Sleep performance', s.perf, '%') + q('Asleep', m(s.asleep)) + q('In bed', m(s.inBed)) + q('Light', m(s.light)) + q('Deep (SWS)', m(s.deep)) + q('REM', m(s.rem)) + q('Awake', m(s.awake)) +
        q('Respiratory rate', s.resp, 'rpm') + q('Sleep need', m(s.need)) + q('Sleep debt', m(s.debt)) + q('Sleep efficiency', s.eff, '%') + q('Sleep consistency', s.cons, '%');
      let h = '<div class="day" style="margin:-6px 0 14px"><span>' + dateOf(w.day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + '</span></div>';
      h += card('Day', '<div class="wsnap">' + q('Recovery', y.rec, '%') + q('Day strain', y.strain == null ? null : n1(y.strain)) + q('Heart rate variability', y.hrv, 'ms') + q('Resting heart rate', y.rhr, 'bpm') + q('Skin temperature', y.temp, '°C') + q('Blood oxygen', y.spo2, '%') +
        q('Energy burned', y.kcal == null ? null : big3(y.kcal), 'cal') + q('Average heart rate', y.avgHr, 'bpm') + q('Max heart rate', y.maxHr, 'bpm') + q('Cycle started', t(y.start, y.tz)) + q('Cycle ended', y.end == null ? (y.start ? 'still open' : null) : t(y.end, y.tz)) + q('Time zone', y.tz == null ? null : 'UTC' + (y.tz < 0 ? '−' : '+') + pad(Math.floor(Math.abs(y.tz) / 60)) + ':' + pad(Math.abs(y.tz) % 60)) + '</div>');
      w.sleeps.forEach((s) => { h += card(s.nap ? 'Nap' : 'Sleep', '<div class="wsnap">' + sleepRows(s) + '</div>'); });
      w.workouts.forEach((x) => { h += card(esc(x.name || 'Activity'), '<div class="wsnap">' + q('Started', t(x.wStart, x.tz)) + q('Ended', t(x.wEnd, x.tz)) + q('Duration', m(x.dur)) + q('Activity strain', x.strain == null ? null : n1(x.strain)) + q('Energy burned', x.kcal == null ? null : big3(x.kcal), 'cal') +
        q('Average heart rate', x.avgHr, 'bpm') + q('Max heart rate', x.maxHr, 'bpm') + [1, 2, 3, 4, 5].map((z) => q('Zone ' + z, x['z' + z] == null ? null : x['z' + z] + '%' + (x.dur ? ' · ' + words((x.dur * x['z' + z]) / 100) : ''))).join('') + q('GPS', x.gps == null ? null : x.gps ? 'On' : 'Off') +
        q('Distance', x.dist == null ? null : big3(x.dist), 'm') + q('Altitude gain', x.altGain, 'm') + q('Altitude change', x.altChange, 'm') + '</div>'); });
      if (w.journal.length) h += card('Journal', '<div class="wsnap">' + w.journal.map((j) => q(j.q, j.yes == null ? '--' : j.yes ? 'Yes' : 'No') + (j.notes ? '<p class="note">' + esc(j.notes) + '</p>' : '')).join('') + '</div><p class="note">WHOOP asks these on waking, about the day before.</p>');
      return h + '<p class="note">Every value WHOOP\'s export holds for this day, as WHOOP gave it.</p>';
    },
    whoop() {
      const X = WH(), st = X ? X.stats() : null, all = X ? X.days() : [], c = st ? st.counts : {};
      const pick = '<label class="ghost wpick" for="whoopFile">' + (all.length ? 'Import a newer export' : 'Import WHOOP export') + '</label><input type="file" id="whoopFile" accept=".zip,.csv,application/zip,text/csv" multiple hidden>';
      let h = card('From WHOOP\'s own app', '<p class="sub">In the WHOOP app: More, App Settings, Data Export. WHOOP emails a link. Open it, save the zip to Files, then pick it here. Importing again is safe: nothing is counted twice.</p>' + pick +
        (whoopMsg ? '<p class="note wmsg">' + whoopMsg + '</p>' : '') +
        (all.length ? '<p class="note">' + dateOf(st.from, { day: 'numeric', month: 'short', year: 'numeric' }) + ' to ' + dateOf(st.to, { day: 'numeric', month: 'short', year: 'numeric' }) + ': ' + c.cycle + ' days, ' + c.sleep + ' sleeps, ' + c.workout + (c.workout === 1 ? ' activity, ' : ' activities, ') + c.journal + ' journal answers. These are WHOOP\'s numbers, shown apart from what this app works out.</p>' : ''));
      const sn = X && X.snapshot(); if (sn) h += snapView(sn);
      if (X && X.linkReport && !sample) h += linkCard(X);
      if (!all.length) return h;
      // Overlap: the same day scored by WHOOP and by this app.
      const both = all.filter((w) => w.cycle && days.some((d) => d.day === w.day && d.hrMin > 60)).slice(-14).reverse();
      if (both.length) h += card('WHOOP vs this app', '<div class="scroll"><table><tr><th>Day</th><th>Recovery</th><th>Strain</th><th>HRV</th><th>Resting</th><th>Asleep</th></tr>' + both.map((w) => {
        const d = dayOf(w.day), y = w.cycle, pair = (a, b, f) => '<td><b>' + f(b) + '</b> <span class="dimt">' + f(a) + '</span></td>';
        return '<tr><td>' + dateOf(w.day, { day: 'numeric', month: 'short' }) + '</td>' + pair(d.recovery, y.rec, n0) + pair(d.strain, y.strain, n1) + pair(MET.hrv.get(d), y.hrv, n0) + pair(MET.rhr.get(d), y.rhr, n0) + pair(MET.asleep.get(d), y.asleep, hm) + '</tr>';
      }).join('') + '</table></div><p class="note"><b>Bold</b> is WHOOP, grey is this app.</p>');
      // Every month of WHOOP history, newest first.
      const months = {}; all.forEach((w) => { if (!w.cycle) return; const m = w.day.slice(0, 7); (months[m] = months[m] || []).push(w.cycle); });
      const avg = (a, k) => { const v = a.map((x) => x[k]).filter((x) => x != null); return v.length ? S.mean(v) : null; };
      h += card('Month by month', '<div class="scroll"><table><tr><th>Month</th><th>Recovery</th><th>Strain</th><th>HRV</th><th>Resting</th><th>Asleep</th></tr>' + Object.keys(months).sort().reverse().map((m) => { const a = months[m];
        return '<tr><td>' + new Date(m + '-15T12:00:00').toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) + '</td><td>' + n0(avg(a, 'rec')) + '%</td><td>' + n1(avg(a, 'strain')) + '</td><td>' + n0(avg(a, 'hrv')) + '</td><td>' + n0(avg(a, 'rhr')) + '</td><td>' + hm(avg(a, 'asleep')) + '</td></tr>'; }).join('') + '</table></div><p class="note">Averages of WHOOP\'s daily values.</p>');
      h += card('Latest days from WHOOP', '<div class="scroll"><table><tr><th>Day</th><th>Recovery</th><th>Strain</th><th>Asleep</th><th>Activities</th></tr>' + all.slice(-30).reverse().map((w) => { const y = w.cycle || {};
        return '<tr data-wday="' + w.day + '"><td><u>' + dateOf(w.day, { weekday: 'short', day: 'numeric', month: 'short' }) + '</u></td><td>' + n0(y.rec) + '</td><td>' + n1(y.strain) + '</td><td>' + hm(y.asleep) + '</td><td style="white-space:normal">' + esc(w.workouts.map((x) => x.name || 'Activity').join(', ') || '') + '</td></tr>'; }).join('') + '</table></div><p class="note">Tap a day for everything WHOOP recorded on it.</p>');
      const byM = {}; all.forEach((w) => { (byM[w.day.slice(0, 7)] = byM[w.day.slice(0, 7)] || []).push(w); });
      h += card('Every day', Object.keys(byM).sort().reverse().map((k) => '<details class="wmon"><summary>' + new Date(k + '-15T12:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) + ' <span class="dimt">' + byM[k].length + ' days</span></summary>' +
        byM[k].slice().reverse().map((w) => { const y = w.cycle || {}; return '<button class="m" data-wday="' + w.day + '"><span class="lab">' + dateOf(w.day) + '<em>' + [y.rec != null ? 'Recovery ' + y.rec + '%' : '', y.strain != null ? 'Strain ' + n1(y.strain) : '', y.spo2 != null ? 'SpO2 ' + n1(y.spo2) + '%' : '', w.workouts.length ? w.workouts.length + (w.workouts.length === 1 ? ' activity' : ' activities') : '', w.sleeps.some((s) => s.nap) ? 'nap' : ''].filter(Boolean).join(' · ') + '</em></span></button>'; }).join('') + '</details>').join(''));
      // Body signs per month: blood oxygen, skin temperature, breathing.
      h += card('Body, month by month', '<div class="scroll"><table><tr><th>Month</th><th>Blood O2</th><th>Skin temp</th><th>Breathing</th><th>Calories</th></tr>' + Object.keys(months).sort().reverse().map((mo) => { const a = months[mo];
        return '<tr><td>' + new Date(mo + '-15T12:00:00').toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) + '</td><td>' + n1(avg(a, 'spo2')) + '%</td><td>' + n1(avg(a, 'temp')) + '°</td><td>' + n1(avg(a, 'resp')) + '</td><td>' + big3(avg(a, 'kcal')) + '</td></tr>'; }).join('') + '</table></div><p class="note">WHOOP\'s nightly values, averaged. Skin temperature in °C, breathing in breaths a minute.</p>');
      return h;
    },
    more() {
      const l = (icon, name, sub, tab2) => row({ icon, name, sub, tab: tab2, extra: '<span class="dimt" style="width:13px">' + ic('next') + '</span>' });
      return '<section class="card rows" style="margin-top:0;padding-bottom:4px">' + l('person', 'Profile', 'Level, achievements, highlights, activities', 'profile') + l('bars', 'Year in Review', '', 'review') + l('gear', 'Settings', 'Your details, units, zones, dashboard', 'settings') + l('band', 'Band and backup', 'Connect, sync, export, cloud', 'band') + l('book', 'Journal', 'Habits', 'journal') + l('target', 'Journal insights', 'What helps and hurts recovery', 'insights') + l('nights', 'Habit calendar', 'Each habit, day by day', 'habits') + l('moon', 'Sleep planner', '', 'planner') + l('target', 'Highlights', 'Your peaks over 180 and 30 days', 'highlights') + l('flame', 'Streaks', '', 'streaks') + l('bars', 'Monthly report', '', 'month') + l('heart', 'Health report', 'To share', 'report') + l('heart', 'Healthspan', 'Body age and pace of aging', 'healthspan') + l('wave', 'Breathing session', '', 'breathe') + (LOG ? l('weight', 'Strength Trainer', 'Sets, reps and volume load', 'strength') + l('nights', 'Cycle and pregnancy', 'Off unless you turn it on', 'cycle') : '') + l('bars', 'WHOOP history', 'Import your export from WHOOP\'s app', 'whoop') + '</section>' + (sample ? '' : '<button class="ghost" id="goSample">See the app with sample data</button>') + '<p class="note">Not affiliated with WHOOP. Scores are estimates and not medical advice.</p>';
    },
    you() {
      const p = profile, f = (id, l, v, x) => '<label>' + l + '<input id="' + id + '" type="number" inputmode="decimal" ' + x + ' value="' + (v || '') + '"></label>';
      return card('Your details', '<div class="fields"><label style="grid-column:1/-1">Name (optional)<input id="pName" type="text" maxlength="40" autocomplete="off" value="' + esc(p.name || '') + '"></label>' + f('pAge', 'Age', p.age, 'min="13" max="100"') + '<label>Sex (for the formulas)<select id="pSex"><option value="x">Prefer not to say</option><option value="m"' + (p.sex === 'm' ? ' selected' : '') + '>Male</option><option value="f"' + (p.sex === 'f' ? ' selected' : '') + '>Female</option></select></label>' +
        f('pWeight', 'Weight (' + massU() + ')', p.weight && +massOf(p.weight).toFixed(1), 'step="0.1"') + f('pHeight', imperial() ? 'Height (inches)' : 'Height (cm)', p.height && (imperial() ? +(p.height / 2.54).toFixed(1) : p.height), 'step="0.1"') + f('pMax', 'Max heart rate, if known', p.hrMax, 'min="120" max="220"') + f('pFat', 'Body fat %, if known', p.fat, 'min="3" max="60"') + f('pNeed', 'Usual sleep need (hours)', p.sleepNeed || 7.6, 'min="5" max="11" step="0.1"') + '</div><div class="row"><button class="primary" id="saveYou">Save</button></div><p class="note" id="youMsg">' + (cloudKey() ? 'Saved on this phone, with a copy in your own private cloud database.' : 'Saved only on this phone.') + ' Height and weight are used for calories and VO₂ max.</p>' + ((o) => (o ? '<p class="note" id="oneOff">Your zones use a maximum heart rate of ' + o.used + '. The highest single reading is ' + o.v + ' on ' + dateOf(o.day, { day: 'numeric', month: 'short', year: 'numeric' }) + ', kept as a one-off peak.</p>' : ''))(oneOff()));
    },
  };
  if (LOG) Object.assign(screens, LOG.screens);
  const TITLE = { sleep: '@', recovery: '@', strain: '@', activity: '#', metric: '#', sleepMore: 'Sleep insights', recoveryMore: 'Recovery', strainMore: 'Strain', outlook: 'Daily outlook', editDash: 'My dashboard', health: 'Health', monitor: 'Health monitor', healthspan: 'Healthspan', stress: 'Stress monitor', stressSet: 'Stress settings', settings: 'Settings', hideSet: 'Hide numbers', breathe: 'Breathing', planner: 'Tonight\'s sleep', plus: 'Add', log: 'Add activity', trends: 'Trends', journal: 'Journal', insights: 'Journal insights', more: 'More', you: 'Your details', band: 'Band', heart: 'Heart rate', streaks: 'Streaks', badges: 'Achievements', profile: 'Profile', review: 'Year in Review', highlights: 'Highlights', month: 'Monthly report', report: 'Health report', habits: 'Habit calendar', editPlan: 'My plan', whoop: 'WHOOP history', whoopDay: 'WHOOP day' };
  if (LOG) Object.assign(TITLE, LOG.TITLE);
  const INFO = {
    sleep: ['Sleep performance', 'Four parts: hours against need (50%), consistency over four days (20%), efficiency (15%) and high stress while asleep (15%). 85 and up is optimal, 70 to 84 sufficient.', 'The parts and their thresholds are the ones WHOOP publishes. The weights are our own estimate, because WHOOP\'s are private.'],
    recovery: ['Recovery', 'HRV (55%) and resting heart rate (25%) are compared with your own last 30 days, and sleep performance (20%) with a good night. Breathing rate and skin temperature only lower the score, when they are far off your normal.', 'Green is 67 and up, yellow 34 to 66, red below 34. These bands match WHOOP\'s. The weights are our own estimate.'],
    strain: ['Day strain', 'It is personal: every beat is placed between your own resting heart rate, from your last 14 days, and your own maximum. The same 110 bpm costs more if your maximum is lower. Hard minutes count far more than easy ones. The first minutes on the move bring you to about 4, as in WHOOP members\' own numbers, and it starts again at midnight.', 'The curve is our estimate, set against days that WHOOP members shared openly. Muscle load isn\'t measured. Light is under 10, moderate 10 to 13, strenuous 14 to 17, all out 18 and up. The light grey arc is today\'s target from your recovery, and the white mark is its middle.'],
    stress: ['Stress monitor', 'From 0 to 3. Your heart rate and HRV are compared with your own calm waking hours of the last 14 days. About 1.4 is a usual waking moment for you.', 'Walking is left out. Activities count in the total day but not in non-activity stress. Coffee, heat or illness can raise it too.'],
    healthspan: ['Body age', 'Seven habits and measures from the last six months are turned into years, using published studies that link each one to how long people live.', 'This is our own version of the idea. WHOOP\'s formula is private, so the numbers won\'t be the same.'],
    insights: ['Journal insights', 'Average recovery after "yes" days minus average recovery after "no" days. It needs five of each.', 'Coloured bars are larger than the usual day-to-day noise (two standard errors).'],
  };

  // ---------- shared by several screens ----------
  const evening = () => view === today && new Date().getHours() >= 20; // the outlook looks back once the day is nearly over
  const sportIcon = (t) => (LOG && LOG.icon(t)) || ({ Strength: 'weight', HIIT: 'bolt', Yoga: 'stretch', Dance: 'stretch', Walk: 'walk', Hiking: 'walk', Tennis: 'racket', Badminton: 'racket', Swimming: 'swim', Rowing: 'swim', Cycling: 'bike', Other: 'bolt' }[t] || (t ? 'run' : 'bolt'));
  const actRow = (x) => '<button class="act" data-act="' + x.start + '"><span class="bl" style="background:' + (x.recovery ? COL.teal : COL.strain) + '">' + ic(sportIcon(x.type)) + (x.recovery ? '' : n1(x.strain)) + '</span><span class="nm">' + esc(x.type || 'Activity found') + '</span><span class="tm" style="border-color:' + COL.strain + '">' + clock(x.start) + '<br>' + clock(x.end) + '</span></button>';
  // An activity against the same kind over the 30 days before it.
  function keyStats(a, like) {
    const avg = (f) => { const v = like.map(f).filter((x) => x != null); return v.length ? S.mean(v) : null; }, dur = (x) => (x.end - x.start) / MIN;
    const one = (n, f, fmt) => { const v = f(a), m = avg(f), up = v == null || m == null || fmt(v) === fmt(m) ? '' : v > m ? '▲' : '▼'; return v == null ? '' : '<div class="card"><span class="lab">' + n + '</span><span class="num">' + fmt(v) + (up ? '<i>' + up + '</i>' : '') + '</span><small>' + (m == null ? 'No earlier ones' : fmt(m) + ' on average') + '</small></div>'; };
    return '<h2 class="gh">Key statistics' + (like.length ? ' <span class="dimt">vs. 30 days, ' + like.length + ' ' + (like.length > 1 ? 'activities' : 'activity') + '</span>' : '') + '</h2><div class="half ks">' + one('Max HR', (x) => x.max || null, n0) + one('Duration', dur, hm) + one('Calories', (x) => x.kcal, big3) + one('Average HR', (x) => x.avg, n0) + (['Walk', 'Run', 'Hiking'].includes(a.type) || !a.type ? one('Steps', (x) => x.steps, big3) : '') + '</div>';
  }
  // heart and muscle parts of an activity's load
  function splitLoad(a) {
    if (!a.muscle || !a.load) return '';
    const m = Math.round((100 * a.muscle) / a.load), sets = (a.sets || []).some((s) => s.r || s.s);
    return '<div style="height:16px"></div>' + card('What made the strain', '<div class="split"><i style="width:' + (100 - m) + '%;background:' + COL.strain + '"></i><i style="width:' + m + '%;background:#9fb4ff"></i></div><div class="spl"><span><b class="num">' + (100 - m) + '%</b> Cardiovascular</span><span><b class="num">' + m + '%</b> Muscular</span></div><p class="note" style="margin-top:12px">' + (sets ? 'Muscle load comes from your sets: each one against your best on that exercise in 90 days. Our own estimate.' : 'Muscle load is an average for this long a session. Add your sets and weights to count them instead.') + '</p>');
  }
  let hiAll = true, monthBack = 0, habit = '';
  const GOALS = {
    sleep: ['Nights at 85% sleep performance', 4, (w) => w.filter((x) => x.sleepPct >= 85).length], steady: ['Nights at 80% sleep consistency', 5, (w) => w.filter((x) => x.consistency >= 80).length],
    easy: ['Minutes in heart rate zones 1-3', 150, (w) => w.reduce((a, x) => a + (zsum(x, 0, 3) || 0), 0)], hard: ['Minutes in heart rate zones 4-5', 20, (w) => w.reduce((a, x) => a + (zsum(x, 3, 5) || 0), 0)],
    strength: ['Strength activities', 2, (w) => w.reduce((a, x) => a + (x.workouts || []).filter((q) => q.type === 'Strength').length, 0)], lift: ['Minutes of strength activity', 60, (w) => S.strengthOf(w)],
    steps: ['Steps', 50000, (w) => w.reduce((a, x) => a + (x.steps || 0), 0)], journal: ['Journal days', 5, (w, j) => j.filter((q) => q.on).length],
  };
  // Ready-made plans, as in WHOOP's list; the goals inside each are ours.
  const PLANS = [['Boost fitness', ['easy', 'hard', 'strength', 'steps']], ['Feel better', ['sleep', 'easy', 'steps', 'journal']], ['Sleep deeper', ['sleep', 'steady', 'journal']]];
  const planName = (l) => (PLANS.find((p) => p[1].length === l.length && p[1].every((k) => l.includes(k))) || ['Custom plan'])[0];
  const plan = () => (sample ? ['sleep', 'easy', 'strength', 'journal'] : read(PLAN, ['sleep', 'easy', 'strength', 'journal'])).filter((k) => GOALS[k]);
  // How much, after a "yes": [unit, most].
  const AMT = LOG ? LOG.AMT : { alcohol: ['Drinks', 20], caffeine: ['Cups', 12], water: ['Glasses', 20], protein: ['Portions', 10], veg: ['Portions', 12], nicotine: ['Times', 40] };
  const perDay = (k) => MET[k].name + (k === 'steps' || k === 'kcal' ? ' a day' : '');
  // What src/report.js needs from here.
  const repCtx = (mo) => ({ S, all: allDays(), mo, today, chart, card, esc, COL, ZCOL, n0, n1, hm, shortDay, date: dateOf(today, { day: 'numeric', month: 'long', year: 'numeric' }), tag: sample ? ' · SAMPLE DATA, INVENTED NUMBERS' : '', foreign: !!(WH() && !sample && WH().asDays().length), foot: NAME + ', consumer estimates, not a medical test.' + (sample ? ' Sample data, invented numbers.' : '') });
  const monthAt = (back) => { const p = today.split('-').map(Number); return S.dayKey(new Date(p[0], p[1] - 1 - back, 1, 12).getTime()).slice(0, 7); };
  // Makes the file here on the phone and hands it to the share sheet; where that can't take files, a link opens it.
  async function sharePdf(which) {
    const mo = monthAt(monthBack), c = repCtx(mo), R = window.StrapReport, of = (m) => c.all.filter((d) => d.day.slice(0, 7) === m && (d.hrMin || d.sleep)), avg = (m, k) => { const v = whole(k, of(m)).map(MET[k].get).filter((x) => x != null); return v.length ? MET[k].fmt(S.mean(v)) : '--'; };
    const wk = S.week(days, today, today), wr = [['Recovery', 'recovery', (v) => n0(v) + '%'], ['Strain, full days', 'strain', n1], ['Hours of sleep', 'asleep', hm], ['Heart rate variability, ms', 'hrv', n0], ['Resting heart rate, bpm', 'rhr', n0], ['Stress awake', 'stress', n1]].filter((q) => shown(q[1]) && wk.now[q[1]]).map((q) => [q[0], q[2](wk.now[q[1]].v), wk.before[q[1]] ? q[2](wk.before[q[1]].v) : '--']);
    const doc = which === 'week' ? R.weekDoc(c, wr) : which === 'month' ? R.monthDoc(c, ['recovery', 'hrv', 'rhr', 'resp', 'spo2', 'temp', 'sleepPct', 'asleep', 'consistency', 'efficiency', 'strain', 'steps', 'kcal'].filter(shown).map((k) => [perDay(k) + (MET[k].unit ? ', ' + MET[k].unit : ''), avg(mo, k), avg(monthAt(monthBack + 1), k)])) : R.healthDoc(c, reportRows(), last(30, today, true).map((d, i) => Object.assign({ day: S.addDays(today, i - 29) }, d)));
    const name = (which === 'week' ? 'weekly-report-' + today : which === 'month' ? 'monthly-report-' + mo : 'health-report-' + today) + '.pdf', blob = new Blob([R.pdf(doc)], { type: 'application/pdf' }), file = typeof File === 'function' ? new File([blob], name, { type: 'application/pdf' }) : null;
    try { if (file && navigator.canShare && navigator.canShare({ files: [file] })) return await navigator.share({ files: [file] }); } catch (e) { if (e && e.name === 'AbortError') return; }
    const link = URL.createObjectURL(blob), el = document.createElement('div'); el.className = 'sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Your report'); el.innerHTML = '<div><h3 style="margin:0">Your report is ready</h3><p>It was made on this phone. Nothing was sent anywhere.</p><a class="primary" style="display:block;text-align:center;text-decoration:none" href="' + link + '" download="' + name + '">Save the PDF</a><button class="ghost" style="margin-top:10px">Close</button></div>'; el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('button')) { el.remove(); URL.revokeObjectURL(link); } }); document.body.appendChild(el);
  }
  function reportRows() {
    return ['rhr', 'hrv', 'resp', 'spo2', 'temp', 'asleep', 'sleepPct', 'recovery', 'strain', 'steps', 'vo2'].filter(shown).map((k) => { const f = MET[k].fmt, q = (n) => { const v = whole(k, last(n)).map(MET[k].get).filter((x) => x != null); return v.length ? [f(S.mean(v)), v.length > 1 ? f(Math.min(...v)) + ' - ' + f(Math.max(...v)) : '1 day'] : ['--', '']; }; return [perDay(k) + (MET[k].unit ? ', ' + MET[k].unit : k === 'vo2' ? ', ml/kg/min' : ''), q(30), q(180)]; });
  }
  // A picture of the day's rings or of one activity, drawn here and handed to the phone's share sheet.
  async function shareCard(kind) {
    await document.fonts.ready;
    const c = document.createElement('canvas'), g = c.getContext('2d'), W = c.width = 1080, H = c.height = 1350, d = dayOf(view), a = kind === 'activity' && actNow(d), num = getComputedStyle(document.documentElement).getPropertyValue('--num') || 'sans-serif';
    const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#2a353b'); bg.addColorStop(0.55, '#14191c'); bg.addColorStop(1, '#101315'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
    const text = (t, x, y, f, col) => { g.font = f; g.fillStyle = col || '#fff'; g.textAlign = 'center'; g.fillText(t, x, y); }, ringAt = (x, y, r, f, col, v, n) => { g.lineWidth = r * 0.13; g.strokeStyle = '#343b40'; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); if (f > 0) { g.strokeStyle = col; g.beginPath(); g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * Math.min(1, f)); g.stroke(); } text(v, x, y + r * 0.2, '700 ' + r * 0.62 + 'px ' + num); text(n.toUpperCase(), x, y + r + 74, '700 30px "Strap Text",sans-serif', '#c5cbcf'); };
    text(NAME, W / 2, 130, '600 44px "Strap Text",sans-serif', '#8f999f');
    text(a ? (a.type || 'Activity') : dateOf(view, { weekday: 'long', day: 'numeric', month: 'long' }), W / 2, 230, '700 58px "Strap Text",sans-serif');
    if (a) {
      text(dateOf(view, { weekday: 'long', day: 'numeric', month: 'long' }) + ', ' + clock(a.start), W / 2, 300, '500 36px "Strap Text",sans-serif', '#c5cbcf'); ringAt(W / 2, 640, 230, (a.strain || 0) / 21, COL.strain, n1(a.strain), 'Activity strain');
      [[hm((a.end - a.start) / MIN), 'Duration'], [n0(a.avg), 'Average HR'], [n0(a.max), 'Max HR'], [n0(a.kcal), 'Calories']].forEach((q, i) => { text(q[0], 160 + i * 253, 1140, '700 70px ' + num); text(q[1].toUpperCase(), 160 + i * 253, 1190, '700 24px "Strap Text",sans-serif', '#9aa3a8'); });
    } else { ringAt(W / 2, 520, 200, (d.recovery || 0) / 100, d.band ? COL[d.band] : COL.track, d.recovery == null ? '--' : d.recovery + '%', 'Recovery'); ringAt(290, 980, 160, (d.sleepPct || 0) / 100, COL.sleep, d.sleepPct == null ? '--' : d.sleepPct + '%', 'Sleep'); ringAt(790, 980, 160, (d.strain || 0) / 21, COL.strain, n1(d.strain), 'Strain'); }
    if (sample) text('Sample data, invented numbers', W / 2, 1300, '500 30px "Strap Text",sans-serif', COL.warn);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/png')), file = typeof File === 'function' ? new File([blob], 'strap.png', { type: 'image/png' }) : null;
    try { if (file && navigator.canShare && navigator.canShare({ files: [file] })) return await navigator.share({ files: [file] }); } catch (e) { if (e && e.name === 'AbortError') return; }
    const el = document.createElement('div'); el.className = 'sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Share'); el.innerHTML = '<div><img alt="Your card" src="' + c.toDataURL('image/png') + '" style="width:100%;border-radius:12px"><p>Hold the picture to save or share it.</p><button class="ghost">Close</button></div>'; el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('button')) el.remove(); }); document.body.appendChild(el);
  }
  const actNow = (d) => (d.workouts || []).find((x) => String(x.start) === String(actOpen));
  // This week's pace beside last week's, as WHOOP's badge does.
  const paceTag = (h, end) => { const was = h.pace == null ? null : S.bodyAge(days, S.addDays(end, -7), profileNow()).pace; if (was == null) return ''; const d = Math.round(10 * h.pace) - Math.round(10 * was); return '<span class="dl1 pt ' + (d < 0 ? 'g' : d > 0 ? 'w' : '') + '">' + (d < 0 ? '▼ slower' : d > 0 ? '▲ faster' : 'same') + ' vs. last week</span>'; };
  const paceBar = (h) => '<div class="hist note" style="margin:2px 0 0;align-items:flex-end"><span>Slow</span><span class="num" style="font-size:25px;line-height:26px;color:#fff;position:relative;left:' + (((h.pace + 1) / 4) * 100 - 50) * 0.9 + '%">' + n1(h.pace) + 'x</span><span>Fast</span></div><div class="pace"><u style="left:' + ((h.pace + 1) / 4) * 100 + '%"></u></div><div class="hist note" style="margin:0 0 16px"><span>-1.0x</span><span>1.0x</span><span>3.0x</span></div>';
  const impBar = (f, c) => { const w = Math.max(1.5, Math.min(1, Math.abs(f)) * 49); return '<div class="tr"><i style="background:' + c + ';' + (f >= 0 ? 'left' : 'right') + ':51%;width:' + (w - 1) + '%"></i><u></u></div>'; };
  function paceText(h) {
    const s = h.rows.slice().sort((a, b) => a.years - b.years), nm = { hours: 'hours of sleep', consistency: 'sleep consistency', steps: 'steps', easy: 'easy and moderate activity', hard: 'hard activity', strength: 'strength work', rhr: 'resting heart rate', vo2: 'VO₂ max', lean: 'lean body mass' }, b = s[0], w = s[s.length - 1];
    return '<b style="font-weight:600;font-size:15px">' + (h.pace == null ? 'Your starting point' : h.pace < 0.95 ? 'Slowing down' : h.pace > 1.05 ? 'Speeding up' : 'Steady') + '</b><p class="sub" style="color:#dfe3e6;margin-top:4px">' + (b.years < -0.05 ? 'Your ' + nm[b.id] + ' helps the most. ' : '') + (w.years > 0.05 ? 'Your ' + nm[w.id] + ' costs the most, so start there.' : 'Nothing is holding you back.') + '</p>';
  }
  const needCard = (t, n) => '<section class="card rows" style="margin-top:0;padding-bottom:4px"><h2 style="padding-top:12px">' + t + '</h2>' + row({ icon: 'moon', name: 'Your usual need', value: hm(n.base) }) + row({ icon: 'clock', name: 'Debt after last night', value: '+' + hm(n.debt) }) + row({ icon: 'bolt', name: 'Strain', value: '+' + hm(n.extra) }) + row({ icon: 'sun', name: 'Naps', value: n.nap ? '−' + hm(n.nap) : hm(0) }) + row({ name: 'Total', value: hm(n.total) }) + '</section>';
  // The four overnight numbers with a usual range, and whether today is inside it.
  // The ten-step scales on Healthspan, with the same ends as WHOOP's. Each step is coloured by what it does to
  // body age: orange adds years, grey is about even, green takes years off.
  const SCALE = { hours: [5, 8], consistency: [40, 100], easy: [0, 240], hard: [0, 60], strength: [0, 240], steps: [0, 16000], rhr: [40, 80], vo2: [15, 70], lean: [60, 90] };
  const HS_SAY = { hours: 'hours of sleep', consistency: 'sleep consistency', steps: 'step count', easy: 'time in zones 1-3', hard: 'time in zones 4-5', strength: 'strength time', rhr: 'resting heart rate', vo2: 'VO₂ max', lean: 'lean body mass' };
  const HS_TREND = { hours: 'asleep', consistency: 'consistency', steps: 'steps', easy: 'zlow', hard: 'zhigh', strength: 'strength', rhr: 'rhr', vo2: 'vo2' };
  // Our own words for where a habit stands: six months against the target, and the last 30 days against the six months.
  function hsSay(r, name) {
    const y = r.years, y30 = r.now == null ? null : S.habitYears(r.id, r.now, profileNow()), d = y30 == null ? 0 : y30 - y, better = d < -0.05, worse = d > 0.05, n = HS_SAY[r.id] || name.toLowerCase();
    if (r.off) return ['Not counted yet', 'This is an estimate from height and weight. Add a body fat share in Your details for it to count.'];
    if (y < -0.05) return worse ? ['Ahead, but slipping', 'Your ' + n + ' still takes years off, but the last 30 days are below your six months.'] : ['Ahead of the target', 'Your ' + n + ' is taking years off. Keeping it here keeps them off.'];
    if (y <= 0.05) return better ? ['On target and rising', 'Your last 30 days of ' + n + ' are better than your six months. Keep it up and it starts taking years off.'] : worse ? ['On target, but slipping', 'Your last 30 days of ' + n + ' are below your six months. Below the target it adds years.'] : ['On target', 'Your ' + n + ' meets the target, so it neither adds nor removes years.'];
    return better ? ['Heading the right way', 'Your ' + n + ' still adds years, but the last 30 days are better than your six months.'] : ['Room to improve', 'Your ' + n + ' adds years over six months' + (r.now == null ? '' : ' and the last 30 days') + '. Moving it toward the target lowers your body age.'];
  }
  function hsRow(r, N) {
    const q = SCALE[r.id], f = N[r.id][2], p = (v) => Math.max(1, Math.min(99, (100 * (v - q[0])) / (q[1] - q[0]))), pro = profileNow();
    const seg = Array.from({ length: 10 }, (_, i) => { const y = S.habitYears(r.id, q[0] + ((i + 0.5) * (q[1] - q[0])) / 10, pro); return '<b class="' + (y == null ? '' : y > 0.05 ? 'o' : y < -0.05 ? 'g' : 'e') + '"></b>'; }).join(''), say = hsSay(r, N[r.id][0]), to = HS_TREND[r.id];
    return '<details class="card hs1"><summary><span class="ic">' + ic(N[r.id][1]) + '</span><span class="lab">' + N[r.id][0] + '<em>' + f(r.value) + (r.off ? ' · not counted' : '') + '</em></span><b class="num" style="color:' + (r.years < -0.05 ? COL.teal : r.years > 0.05 ? COL.warn : '#c5cbcf') + '">' + (r.years > 0.05 ? '+' : r.years < -0.05 ? '−' : '') + n1(Math.abs(r.years)) + '<small>years</small></b></summary>' +
      '<div class="mk1" style="left:' + p(r.value) + '%"><span>6 months</span><b class="num">' + f(r.value) + '</b></div><div class="sc1 sg"><i>' + seg + '</i><u class="six" style="left:' + p(r.value) + '%"></u>' + (r.now == null ? '' : '<u class="mon" style="left:' + p(r.now) + '%"></u>') + '</div><div class="lo"><span>' + f(q[0]) + '</span><span>' + f(q[1]) + '</span></div>' +
      (r.now == null ? '' : '<div class="mk1 dn" style="left:' + p(r.now) + '%"><b class="num">' + f(r.now) + '</b><span>30 days</span></div>') +
      '<h4 class="hs2">' + say[0] + '</h4><p class="sub">' + say[1] + '</p>' + (to ? '<button class="lk" data-metric="' + to + '">View trend <svg viewBox="0 0 17 12" aria-hidden="true"><path d="M1 6h15M11 1l5 5-5 5"/></svg></button>' : '') + '</details>';
  }
  // Pace of aging week by week for half a year, against steady (1.0x).
  function paceTrend(end) {
    const l = Array.from({ length: 26 }, (_, i) => { const k = S.addDays(end, (i - 25) * 7); return [k, S.bodyAge(days, k, profileNow()).pace]; }), a = l.findIndex((q) => q[1] != null), q = a < 0 ? [] : l.slice(a);
    if (q.filter((x) => x[1] != null).length < 2) return card('Pace of aging trend', '<p class="sub">Draws itself once there are two weeks of pace to compare.</p>');
    return card('Pace of aging trend', chart({ name: 'Pace of aging by week', type: 'line', color: '#5aa8ff', lo: -1, hi: 3, ref: 1, pts: q.map((x) => ({ v: x[1], label: 'Week to ' + shortDay(x[0]), tip: x[1] == null ? '' : n1(x[1]) + 'x' })), ticks: [[0, shortDay(q[0][0])], [q.length - 1, shortDay(q[q.length - 1][0])]], h: 150 }) + '<p class="note">Above 1.0x your body age is rising faster than the calendar; below 0 it is falling.</p>');
  }
  // Body age week by week for half a year, against your age.
  let hsSpan = 26; // weeks shown in the body age trend: 5 (M) or 26 (6M)
  function ageTrend(end) {
    const age = profileNow().age, n = hsSpan, all = Array.from({ length: 2 * n }, (_, i) => { const k = S.addDays(end, (i - 2 * n + 1) * 7); return [k, S.bodyAge(days, k, profileNow()).age]; }), l = all.slice(n), a = l.findIndex((q) => q[1] != null), q = a < 0 ? [] : l.slice(Math.min(a, n - 5)), v = q.map((x) => x[1]).filter((x) => x != null), was = all.slice(0, n).map((x) => x[1]).filter((x) => x != null);
    const sw = '<div class="seg2">' + [[5, 'M'], [26, '6M']].map((o) => '<button data-hsspan="' + o[0] + '"' + (o[0] === n ? ' class="on"' : '') + '>' + o[1] + '</button>').join('') + '</div>';
    if (v.length < 2) return card('Body age trend', sw + '<p class="sub">Draws itself once there are two weeks to compare.</p>');
    const avg = v.reduce((x, y) => x + y, 0) / v.length, pw = was.length ? was.reduce((x, y) => x + y, 0) / was.length : null, ch = pw ? (100 * (avg - pw)) / pw : null;
    return card('Body age trend', sw + '<div class="avg1"><span class="lab">Average</span><b class="num">' + n1(avg) + '</b>' + (ch == null ? '' : '<span class="pill' + (ch > 0.5 ? ' w' : '') + '">' + (ch < 0 ? '▼ ' : ch > 0 ? '▲ ' : '') + Math.abs(ch).toFixed(0) + '% vs. the ' + (n === 5 ? 'month' : '6 months') + ' before</span>') + '</div><div class="ky"><span><u style="background:' + COL.teal + '"></u>Body age</span><span><u style="background:#fff"></u>Your age</span></div>' + chart({ name: 'Body age by week', type: 'line', color: COL.teal, flat: true, lo: Math.floor(Math.min(age, ...v)) - 1, hi: Math.ceil(Math.max(age, ...v)) + 1, ref: age, pts: q.map((x) => ({ v: x[1], label: 'Week to ' + shortDay(x[0]), tip: x[1] == null ? '' : n1(x[1]) })), ticks: [[0, shortDay(q[0][0])], [q.length - 1, shortDay(q[q.length - 1][0])]], h: 150 }));
  }

  const liveCard = () => (sample ? '' : '<section class="card lv1"><span class="co hb">' + ic('heart') + '</span><span class="lab">Live heart rate<em class="liveZ"></em></span>' + ($('liveBox').classList.contains('hidden') ? '<button class="ghost" id="goConnect">Connect</button>' : '<span class="num"><span class="liveHr">' + esc($('hr').textContent) + '</span><small>bpm</small></span><svg class="liveL" viewBox="0 0 300 56" preserveAspectRatio="none" aria-hidden="true"></svg>') + '</section>');
  // Skin temperature is read against your own normal, once there is one.
  const vName = (x) => (x.k === 'temp' && x.lo != null ? 'Skin temp (from baseline)' : MET[x.k].name), vVal = (x) => { if (x.value == null) return '--'; if (x.k !== 'temp' || x.lo == null) return MET[x.k].fmt(x.value); const v = Math.round((x.value - (x.lo + x.hi) / 2) * 10) / 10; return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1); };
  const vitalsOf = (d) => ['resp', 'rhr', 'hrv', 'spo2', 'temp'].filter(shown).map((k) => { const x = Object.assign({ k }, (d.vitals && d.vitals[k]) || {}); if (k === 'temp') ['value', 'lo', 'hi', 'mid'].forEach((q) => { x[q] = tempOf(x[q]); }); return x; });
  function zoneCard(z, say) {
    const names = [byMax() ? '50-60%' : '40-60%', '60-70%', '70-80%', '80-90%', '90-100%'], cols = ZCOL, sum = z.reduce((a, b) => a + b, 0) || 1;
    return card('Heart rate zones', [4, 3, 2, 1, 0].map((i) => barRow('Zone ' + (i + 1), cols[i], z[i], (100 * z[i]) / sum, names[i])).join('') + '<p class="note">' + (say || '') + (byMax() ? 'Percent of your maximum heart rate.' : 'Percent of the range between your resting and maximum heart rate.') + '</p>');
  }
  function trustNote(d) {
    if (!d.trust) return '';
    const q = d.sleep;
    return '<p class="note">' + { high: 'Strong data', medium: 'Fair data', low: 'Weak data' }[d.trust] + ': ' + Math.round(q.coverage * 100) + '% of the night recorded, ' + q.windows + ' clean HRV readings, times from ' + { band: 'the band', you: 'you', hr: 'heart rate only' }[q.how] + '.</p>';
  }
  const stressWord = (v) => (v >= 2 ? 'High' : v >= 1 ? 'Medium' : 'Low');
  const stressCol = (v) => (v >= 2 ? COL.warn : v >= 1 ? COL.teal : CALM);
  const stressAt = (d) => stressDay(d).lastAt;
  const stressWhy = (d) => (!d.hrMin ? 'No heart rate recorded on this day.' : d.stressWait != null ? 'Learning your normal: ' + 5 * d.calmMin + ' of 60 calm waking minutes recorded.' : 'No calm waking time recorded yet.');
  // Up to half an hour without a value (a short walk, mostly) is drawn as a straight line; longer gaps stay open.
  const bridge = (c) => { const o = c.slice(); let p = -1; c.forEach((v, i) => { if (v == null) return; if (p >= 0 && i - p > 1 && i - p <= 7) for (let j = p + 1; j < i; j++) o[j] = c[p] + ((v - c[p]) * (j - p)) / (i - p); p = i; }); return o; };
  const stressChart = (c, t, ticks, more) => chart(Object.assign({ name: 'Stress', type: 'line', color: COL.sleep, lo: 0, hi: 3, grid: [0, 1, 2, 3], levels: [[0, CALM], [0.17, '#5fc0d8'], [0.4, '#3ddfa6'], [0.6, '#8fdc72'], [0.8, '#e5c04a'], [1, COL.warn]], pts: bridge(c).map((v, i) => ({ v, label: clock(t(i)), tip: c[i] == null ? 'not read' : n1(v) + ' ' + stressWord(v).toLowerCase() })), ticks }, more));
  // The night and the activities of a day, as bands over its chart.
  const dayMarks = (d) => {
    const s0 = S.dayStart(d.day), at5 = (t) => Math.max(0, Math.min(287, Math.floor((t - s0) / (5 * MIN)))), l = [], nx = dayOf(S.addDays(d.day, 1));
    [d, nx].forEach((q) => { if (q && q.sleep && lying(q.sleep) < s0 + 864e5 && q.sleep.wake > s0 && d.day <= today) l.push({ a: at5(lying(q.sleep)), b: at5(q.sleep.wake), color: COL.sleep, icon: 'moon', line: S.dayKey(q.sleep.wake) === d.day }); });
    (d.workouts || []).forEach((w) => l.push({ a: at5(w.start), b: at5(w.end), color: COL.strain, icon: sportIcon(w.type) }));
    return l;
  };
  // Low to high on an arc of two thirds of a turn, with a needle at the reading.
  function gauge(v, sub, word) {
    const at = (r, f) => { const t = (-120 + 240 * f) * Math.PI / 180; return (50 + r * Math.sin(t)).toFixed(2) + ' ' + (50 - r * Math.cos(t)).toFixed(2); }, arc = (r) => 'M' + at(r, 0) + 'A' + r + ' ' + r + ' 0 1 1 ' + at(r, 1), f = Math.max(0, Math.min(1, (v || 0) / 3));
    return '<section class="big ga"><button class="gi" data-info="stress" aria-label="How it works">' + ic('info') + '</button><div class="ring"><svg viewBox="0 0 100 80" role="img" aria-label="Stress ' + (v == null ? 'unknown' : n1(v)) + ' of 3"><defs><linearGradient id="gg" x1="0" x2="1" y1="0" y2="0"><stop offset=".05" stop-color="' + CALM + '"/><stop offset=".35" stop-color="' + COL.teal + '"/><stop offset=".65" stop-color="' + COL.teal + '"/><stop offset=".95" stop-color="' + COL.warn + '"/></linearGradient></defs>' +
      '<path d="' + arc(44.5) + '" fill="none" stroke="url(#gg)" stroke-width="5" stroke-opacity=".28"/><path d="' + arc(48) + '" fill="none" stroke="url(#gg)" stroke-width="2"/>' + (v == null ? '' : '<defs><linearGradient id="gn" gradientUnits="userSpaceOnUse" x1="' + at(27, f).split(' ')[0] + '" y1="' + at(27, f).split(' ')[1] + '" x2="' + at(43, f).split(' ')[0] + '" y2="' + at(43, f).split(' ')[1] + '"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity=".75"/></linearGradient></defs><path d="M' + at(27, f) + 'L' + at(45, f) + '" stroke="url(#gn)" stroke-width="3.4"/><path d="M' + at(45, f) + 'L' + at(49.6, f) + '" stroke="#fff" stroke-width="3.8"/>') + '<text x="12" y="79">0.0</text><text x="88" y="79" text-anchor="end">3.0</text></svg>' +
      '<div class="in"><div class="n' + (v == null ? ' na' : '') + '">' + (v == null ? '--' : n1(v)) + '</div><div class="l"' + (v == null ? '' : ' style="color:' + stressCol(v) + '"') + '>' + (v == null ? word || 'No reading' : stressWord(v)) + '</div><div class="s">' + sub + '</div></div></div></section>';
  }
  // A day as the stress page counts it: from falling asleep to the last reading, or to the next time you fell asleep.
  // kind: 's' asleep, 'a' in an activity, '' the rest. Values stay empty until there is a baseline to read them against.
  const cuts = new WeakMap();
  function stressDay(d) {
    if (cuts.has(d)) return cuts.get(d);
    const five = 5 * MIN, ds = S.dayStart(d.day), nx = dayOf(S.addDays(d.day, 1)), s = d.sleep, at5 = (t) => ds + Math.floor((t - ds) / five) * five, from = s ? at5(lying(s)) : ds;
    const seen = nx.upTo || d.upTo || ds, to = Math.max(from + five, d.day === today ? at5(seen) + five : nx.sleep ? at5(lying(nx.sleep)) : Math.min(S.dayStart(nx.day), Math.max(d.upTo ? at5(d.upTo) + five : 0, from + five)));
    const acts = (d.workouts || []).concat(nx.workouts || []), rows = [], sum = { all: [0, 0, 0], '': [0, 0, 0], s: [0, 0, 0], a: [0, 0, 0] }; let last = null, lastAt = null;
    for (let t = from; t < to; t += five) {
      const night = s && t + five > lying(s) && t < s.wake, kind = night ? 's' : acts.some((a) => t + five > a.start && t < a.end) ? 'a' : '', k = S.dayKey(t), q = dayOf(k);
      let v = null;
      if (d.stress) { if (night && d.sleepStress && (!d.sleepStress.early || d.stress.early)) v = d.sleepStress.curve[Math.floor((t - s.bed) / five)]; if (v == null && q.stress) v = q.stress.curve[Math.floor((t - S.dayStart(k)) / five)]; if (v == null) v = null; }
      rows.push({ t, v, kind }); if (v == null) continue;
      const l = v >= 2 ? 2 : v >= 1 ? 1 : 0; sum.all[l] += 5; sum[kind][l] += 5; last = v; lastAt = t;
    }
    const out = { from, to, rows, sum, last, lastAt, acts: acts.filter((a) => a.start < to && a.end > from) }; cuts.set(d, out); return out;
  }
  // Time at each level against the same weekday of the last 30 days, or against all of them until there are three.
  function stressSplit(d) {
    const share = (l) => { const t = l.reduce((a, b) => a + b, 0) || 1; return l.map((v) => (100 * v) / t); }, wd = dateOf(d.day, { weekday: 'long' }), me = stressDay(d), c = [CALM, COL.teal, COL.warn];
    const past = last(31, d.day).slice(0, 30).filter((q) => q.stress && !q.stress.early), same = past.filter((q) => dateOf(q.day, { weekday: 'long' }) === wd), l = same.length >= 3 && !stressOpt().all ? same : past.length >= 4 ? past : [];
    // today is compared with the same hours of earlier days, not with whole ones
    const upTo = d.day === today ? me.lastAt - S.dayStart(d.day) : Infinity, part = (q, k) => { const o = [0, 0, 0]; stressDay(q).rows.forEach((x) => { if (x.v != null && (k === 'all' || x.kind === k) && x.t - S.dayStart(q.day) <= upTo) o[x.v >= 2 ? 2 : x.v >= 1 ? 1 : 0]++; }); return o; };
    const bar = (v, dim) => '<div class="bb' + (dim ? ' ty' : '') + '">' + v.map((q, i) => (q > 0 ? '<i style="flex:' + q + ';background:' + c[i] + '"></i>' : '')).join('') + '</div>';
    return [['all', 'gauge', 'Total day', 'Everything together, sleep and activities included. Walking you haven\'t logged is left out.', 'stress'], ['', 'person', 'Non activity', 'Your waking hours outside activities.', 'stressCalm'], ['s', 'moon', 'Sleep', 'The time from falling asleep to waking up.', 'stressSleep']].map(([k, icon, name, about, to]) => {
      const x = me.sum[k], some = x[0] + x[1] + x[2], ls = l.map((q) => part(q, k)).filter((q) => q[0] + q[1] + q[2]), now = share(x), was = some && ls.length >= 3 ? [0, 1, 2].map((i) => S.mean(ls.map((q) => share(q)[i]))) : null;
      return '<section class="card sp"><h2>' + ic(icon) + name + '</h2><p class="lab">' + dateOf(d.day, { weekday: 'short', day: 'numeric', month: 'short' }) + ' stress' + (was ? ' <span class="dimt">vs. ' + (l === same ? 'typical ' + wd : 'your last ' + ls.length + ' days') + '</span>' : '') + '</p>' + (some ? bar(now) + (was ? bar(was, 1) : '') : '<div class="bb"><i class="no"></i></div>') +
        '<div class="s3">' + ['Low', 'Medium', 'High'].map((n, i) => { const df = was && was[i] >= 0.5 ? Math.round((100 * (now[i] - was[i])) / was[i]) : null; return '<div><b class="num">' + (some ? hm(x[i]) : '--') + '</b>' + (df == null ? (was ? '<span class="dl1" style="visibility:hidden" aria-hidden="true">0%</span>' : '') : '<span class="dl1">' + (df > 0 ? '▲ ' : df < 0 ? '▼ ' : '') + Math.abs(df) + '%</span>') + '<span class="lab"><u style="background:' + c[i] + '"></u>' + n + '</span></div>'; }).join('') + '</div>' +
        '<p class="note">' + about + (was || !some ? '' : ' There is no typical day to compare with yet: that takes a few more days.') + '</p><button class="lk" data-metric="' + to + '">See trends <svg viewBox="0 0 17 12" aria-hidden="true"><path d="M1 6h15M11 1l5 5-5 5"/></svg></button></section>';
    }).join('');
  }
  // Short cards to swipe through; hiding them is remembered, and the info button still explains it all.
  const byMax = () => !sample && profile.zoneBy === 'max';
  function settings() {
    const two = (k, name, l, on, note) => '<section class="card"><h2>' + name + '</h2><div class="half" style="margin-top:12px">' + l.map((x, i) => '<button class="ghost" data-set="' + k + ':' + x[0] + '" aria-pressed="' + (i === on) + '"' + (sample ? ' disabled' : '') + '>' + x[1] + '</button>').join('') + '</div>' + (note ? '<p class="note" style="margin-top:12px">' + note + '</p>' : '') + '</section>';
    const l = (icon, name, sub, to) => row({ icon, name, sub, tab: to, extra: '<span class="dimt" style="width:13px">' + ic('next') + '</span>' });
    return '<section class="card rows" style="margin-top:0;padding-bottom:4px">' + l('person', 'Your details', 'Name, age, height, weight, max heart rate', 'you') + l('bars', 'Home dashboard', 'Choose which numbers show', 'editDash') + l('gear', 'Hide numbers', hidden().length ? hidden().length + ' hidden' : 'Leave out what you don\'t want to see', 'hideSet') + l('target', 'My plan', 'The goals on Home', 'editPlan') + l('wave', 'Stress monitor', 'Chart, comparison, How it works', 'stressSet') + '</section>' +
      two('units', 'Units', [['si', 'kg, cm, °C'], ['us', 'lb, in, °F']], imperial() ? 1 : 0) + two('zoneBy', 'Heart rate zones', [['reserve', 'Share of your range'], ['max', 'Share of maximum']], byMax() ? 1 : 0, 'Your range runs from resting to maximum heart rate, as WHOOP counts zones. Strain and body age stay the same either way.');
  }
  const HOW = 'strap.how.v1', SOPT = 'strap.stress.v1'; let howOff = false, sOpt = null; // sample choices are not saved
  const stressOpt = () => sOpt || (sOpt = sample ? {} : read(SOPT, {}));
  function stressSet() {
    const o = stressOpt(), hidden = howOff || (!sample && read(HOW, 0)), pair = (k, name, l, on) => '<section class="card"><h2>' + name + '</h2><div class="half" style="margin-top:12px">' + l.map((x, i) => '<button class="ghost" data-sset="' + k + (i || '') + '" aria-pressed="' + (i === on) + '">' + x + '</button>').join('') + '</div></section>';
    return pair('zoom', 'Chart opens on', ['The whole day', 'Six hours'], o.zoom ? 1 : 0) + pair('all', 'Compare your day with', ['The same weekday', 'Your last 30 days'], o.all ? 1 : 0) + pair('how', 'How it works', ['Show', 'Hide'], hidden ? 1 : 0) + '<p class="note">The same weekday needs three of them in the last 30 days. Until then your last 30 days are used.</p>';
  }
  const howCards = () => (howOff || (!sample && read(HOW, 0)) ? '' : '<section class="how"><div class="ch"><h2>How it works</h2><button data-how="1">Hide ' + ic('cross') + '</button></div><div class="hw">' + [['wave', 'What is stress?', 'How switched on your body is. Some of it is good: training, a deadline, a lively evening. What counts is that you come back down.'], ['gauge', 'From 0 to 3', 'Your heart rate, and how evenly it beats, is read against your own calm waking hours of the last 14 days. Under 1 is low, 2 and up is high.'], ['sun', 'What else raises it', 'Coffee, alcohol, heat, a late meal or an illness on its way can lift it on an easy day.'], ['lungs', 'Bringing it down', 'A few minutes of slow breathing, a walk outside or an early night all help. Try the breathing sessions above.']].map((q) => '<div class="card">' + ic(q[0]) + '<h2>' + q[1] + '</h2><p>' + q[2] + '</p></div>').join('') + '</div></section>');
  const stressSay = (v) => (v >= 2 ? 'Your body is working hard for a moment of rest. Slow breathing can help it settle.' : v >= 1 ? 'You are at a usual waking level.' : 'You are in a low stress state, a good moment to rest or wind down.');
  // From falling asleep to the last reading, with the night and every activity marked; or six hours of it when zoomed in.
  let zoom = null; // null, or how many six-hour steps back
  function stressLine(d, z) {
    const q = stressDay(d), all = q.rows.length, to = z == null ? all : Math.max(Math.min(72, all), all - 72 * z), from = z == null ? 0 : Math.max(0, to - 72), n = to - from, t = (i) => q.rows[from + i].t, i5 = (x) => Math.floor((x - q.from) / (5 * MIN)) - from, s = d.sleep, marks = [], ticks = [];
    const mark = (a, b, m) => { if (b >= 0 && a < n) marks.push(Object.assign({ a: Math.max(0, a), b: Math.min(n - 1, b) }, m)); };
    if (s) mark(i5(lying(s)), i5(s.wake), { color: COL.sleep, icon: 'moon', line: i5(s.wake) < n - 1 });
    q.acts.slice().sort((a, b) => a.start - b.start).forEach((a) => mark(i5(a.start), i5(a.end), { color: COL.strain, icon: sportIcon(a.type) }));
    const add = (i, bold, at) => { if (i >= 0 && i < n && !ticks.some((x) => Math.abs(x[0] - i) < n * (x[2] ? 0.24 : 0.17))) ticks.push([i, clock(at || t(i)), bold]); };
    add(n - 1, 1); add(0, 0, s && !from ? lying(s) : 0); if (s) add(i5(s.wake), 0, s.wake); // then the hour nearest the middle of the widest gap
    const at = ticks.map((x) => x[0]).sort((a, b) => a - b); let gap = [0, 0]; at.forEach((x, k) => { if (k && x - at[k - 1] > gap[1] - gap[0]) gap = [at[k - 1], x]; });
    const mid = Math.round((gap[0] + gap[1]) / 2); for (let k = 0; k < 12; k++) { const i = [mid + k, mid - k].find((x) => x >= 0 && x < n && new Date(t(x)).getMinutes() < 5); if (i != null) { add(i); break; } }
    return stressChart(q.rows.slice(from, to).map((x) => x.v), t, ticks, { marks, frame: true, at: z || q.last == null ? null : n - 1, ax: (v) => v.toFixed(1), h: 188 });
  }
  const stressZoom = (d) => { const steps = Math.ceil(stressDay(d).rows.length / 72) - 1; return zoom == null ? '' : '<div class="zb"><button data-zoom="1" aria-label="Earlier"' + (zoom >= steps ? ' disabled' : '') + '>' + ic('back') + '</button><span>6 hours</span><button data-zoom="-1" aria-label="Later"' + (zoom ? '' : ' disabled') + '>' + ic('next') + '</button></div>'; };
  const stressBody = (d, z) => '<div class="zw">' + stressLine(d, z) + '<button class="zm" data-zoom="0" aria-pressed="' + (z != null) + '"' + (d.stress ? '' : ' hidden') + ' aria-label="' + (z == null ? 'Zoom in' : 'Whole day') + '">' + ic(z == null ? 'zoomIn' : 'zoomOut') + '</button></div>';
  // the wake time you set, else your usual one from the last week
  function wakeGoal() {
    if (profileNow().wakeGoal) return profileNow().wakeGoal;
    const w = last(7).filter((d) => d.sleep).map((d) => (d.sleep.wake - S.dayStart(d.day)) / MIN);
    if (!w.length) return null;
    const m = Math.round(S.median(w) / 5) * 5; return pad(Math.floor(m / 60)) + ':' + pad(m % 60);
  }
  // Minutes in bed that aren't sleep: the average of your last 30 days. Until there are three nights,
  // the missing ones count as 15 minutes to fall asleep plus the 5% awake WHOOP gives for adults.
  const slept = () => last(30).filter((q) => q.sleep && q.sleep.asleep != null && q.inBed);
  const spare = (need) => { const v = slept().map((q) => q.inBed - q.sleep.asleep); while (v.length < 3) v.push(15 + need * 0.05); return Math.max(15, Math.min(90, Math.round(S.mean(v)))); };
  // badges.js gets the days plus what it can't read itself
  // What src/profile.js needs from here. Body age is ours once there are enough nights, else WHOOP's from an import, named as such.
  const profCtx = () => {
    const w = sample ? null : window.StrapWhoop, sn = w && w.snapshot && w.snapshot(), he = (sn && sn.health) || null, age = profileNow().age, h = S.bodyAge(days, spanEnd(today), profileNow());
    return { oneOff: oneOff(), S, days, today, whoop: w, name: sample ? 'Sample' : profile.name, ic, ring, n0, n1, hm, big3, shortDay, dateOf, mass: massOf, massU, sportIcon: (t) => (/shower|plunge|steam|ice/i.test(t) ? 'drop' : /sauna/i.test(t) ? 'flame' : /recovery/i.test(t) ? 'stretch' : t === 'Activity' ? 'bolt' : sportIcon({ Walking: 'Walk', Weightlifting: 'Strength', 'Strength Trainer': 'Strength', 'Functional Fitness': 'Strength', Running: 'Run', 'Dog Walking': 'Walk', 'Paddle Tennis': 'Tennis', Stretching: 'Yoga', Meditation: 'Yoga' }[t] || t)),
      badges: window.StrapBadges ? window.StrapBadges.strip(days, badgeCtx()) : '',
      age: () => (h.age != null ? { age: h.age, years: h.years } : he && he.whoopAge != null ? { age: he.whoopAge, years: he.yearsYounger == null ? 0 : -he.yearsYounger, whoop: shortDay(sn.key) } : { age: null, years: null, wait: age ? S.bodyAge(days, today, 0).nights + ' of 21 nights' : 'Needs your age and 21 nights' }),
      compare: () => { const N = { hours: 'Hours of sleep', consistency: 'Sleep consistency', steps: 'Steps', easy: 'Time in zones 1-3', hard: 'Time in zones 4-5', strength: 'Strength activity time', rhr: 'Resting heart rate', vo2: 'VO₂ max', lean: 'Lean body mass' }; return h.age != null ? { rows: h.rows.slice().sort((a, b) => a.years - b.years).map((q) => [N[q.id] || q.id, q.years, null]), total: [h.years, null], from: 'Worked out here from your own days and published studies.' } : he && he.contributors && he.contributors.length ? { rows: he.contributors, total: he.contributorsTotal, from: 'WHOOP\'s own numbers from ' + shortDay(sn.key) + ', shown as given.' } : null; } };
  };
  const badgeCtx = () => ({ sports: SPORTS, height: profileNow().height, age: profileNow().age, icon: (n) => ICON[n] || ICON.target, bodyAge: () => S.bodyAge(days, today, profileNow()), imported: sample ? null : undefined });
  function sheetOf(x) { const el = document.createElement('div'); el.className = 'sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', x[0]); el.innerHTML = '<div><h3 style="margin:0">' + esc(x[0]) + '</h3><p>' + x[1] + '</p><p>' + x[2] + '</p><button class="ghost">Close</button></div>'; el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('button')) el.remove(); }); document.body.appendChild(el); }
  const aimNow = () => (sample ? 100 : profile.aim || 100);
  function bedAt(d, aim) { const g = wakeGoal(); return !g || !d.tonight ? null : at(S.addDays(today, 1), g) - ((d.tonight.total * aim) / 100 + spare(d.tonight.total)) * MIN; }
  function bedtime(d) { const t = bedAt(d, aimNow()); return t == null ? null : clock(t); }
  function elapsed(a) { const s = Math.max(0, Math.floor((Date.now() - a.start) / 1000)); return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60); }
  function running1() {
    const a = sample ? null : read(RUN, null); if (!a) return '';
    const live = !$('liveBox').classList.contains('hidden');
    return card(esc(a.type), '<div class="two"><div><div class="lab">Time</div><div class="num" id="actClock">' + elapsed(a) + '</div></div><div style="text-align:right"><div class="lab">Heart rate</div><div class="num liveHr">' + esc($('hr').textContent) + '</div></div></div>' + (live ? '' : '<p class="note">The band isn\'t connected, so heart rate isn\'t being recorded.</p>') + (LOG ? LOG.runExtra() : '') + '<div class="row" style="margin-top:14px"><button class="primary" id="stopAct">Finish</button><button class="ghost" id="dropAct">Discard</button></div>');
  }
  function saveActs(key, list) { answer(key, '_acts', list.length ? list : undefined); return redoFrom(key); }
  let actOpen = null, metric = 'hrv';
  const last = (n, end, all) => Array.from({ length: n }, (_, i) => (all ? dayAll : dayOf)(S.addDays(end || today, i - n + 1)));
  // A month view starts no earlier than your first recorded day, but shows a week at least.
  const since = (n) => { const f = days.find((d) => d.hrMin > 0 || d.sleep); return f ? Math.max(7, Math.min(n, Math.round((S.dayStart(view) - S.dayStart(f.day)) / 864e5) + 1)) : n; };
  // Days that aren't in the averages: shown, but dimmer.
  const isShort = (k, d) => ['steps', 'kcal', 'strain'].includes(k) && MET[k].get(d) != null && (d.day >= today || !S.scored(d)), DIM = '#5d6a72';
  // ---------- WHOOP's trend view, checked against Saurav's WHOOP screens and export (31 Dec 2026) ----------
  // Daily numbers: 180 days in six blocks of 30. Weekly totals (zones, strength): whole Sunday to Saturday weeks,
  // six blocks of weeks, the first taking any left over (25 weeks: 5, 4, 4, 4, 4, 4). A block is white when it is
  // the first, reads the same as the one before, or its number is neither good nor bad; otherwise green or orange.
  const NEUTRAL = ['strain', 'recovery', 'kcal', 'avgHr', 'weight', 'inBed', 'temp', 'spo2', 'hoursHm'];
  const toneOf = (k) => (NEUTRAL.includes(k) ? 0 : k === 'resp' ? -1 : MET[k].better);
  const roundAs = (m, v) => (m.fmt === hm || m.dec === 'raw' ? v : /\.\d$/.test(m.fmt(1.25)) ? Math.round(v * 10) / 10 : Math.round(v));
  function markOf(k, was, v) {
    const m = MET[k], none = { sub: '', color: '#fff', g: 0 };
    if (was == null || v == null || m.fmt(was) === m.fmt(v)) return none;
    const a = roundAs(m, was), b = roundAs(m, v);
    if (k === 'strain') { const x = b - a; return { sub: (x > 0 ? '+' : '') + x.toFixed(1), color: '#fff', g: 0, x }; } // strain moves by points, not percent
    if (!a) return b > 0 && toneOf(k) ? { sub: '>1,000%', color: toneOf(k) > 0 ? COL.teal : COL.warn, g: toneOf(k), p: Infinity } : none; // from nothing to something
    const p = Math.round((100 * (b - a)) / a), g = p ? (p > 0 ? 1 : -1) * toneOf(k) : 0;
    return { sub: (p > 1000 ? '>1,000' : p < -1000 ? '<-1,000' : (p > 0 ? '+' : '') + p) + '%', color: !g ? '#fff' : g > 0 ? COL.teal : COL.warn, g, p };
  }
  // WHOOP's average strain is not the plain mean: on Saurav's year it reads about 2 points higher, while its count of days
  // at each level matches the plain day values exactly. Averaging on the load scale, e^(0.21 x strain), and turning the
  // result back gives its six blocks within 0.3. Our fit, not WHOOP's published method.
  const STRAIN_K = 0.21, avgOf = (k, l) => (!l.length ? null : k === 'strain' ? Math.log(S.mean(l.map((v) => Math.exp(STRAIN_K * v)))) / STRAIN_K : S.mean(l));
  const dowOf = (key) => new Date(Date.UTC(+key.slice(0, 4), key.slice(5, 7) - 1, +key.slice(8, 10))).getUTCDay();
  const weeksOf = (n, end) => { const k = Math.max(1, Math.floor(n / 7)), sat = S.addDays(end, 6 - dowOf(end)); return Array.from({ length: k }, (_, i) => S.addDays(sat, -7 * (k - i) + 1)); };
  const blockSizes = (k, b) => { const z = Math.floor(k / b); return z ? [k - z * (b - 1)].concat(Array(b - 1).fill(z)) : [k]; };
  const monthTicks = (keys) => { const t = keys.map((d, i) => [i, d]).filter((q, i) => i && q[1].slice(0, 7) !== keys[i - 1].slice(0, 7)).map((q) => [q[0], dateOf(q[1].slice(0, 7) + '-15', { month: 'short' })]); return t.length ? t : [[0, dateOf(keys[0], { day: 'numeric', month: 'short' })]]; };
  // One week's total: null when no day of it has data. A week not yet over is drawn, but left out of averages.
  function weekOf(k, w0) {
    const m = MET[k], ds = Array.from({ length: 7 }, (_, j) => dayAll(S.addDays(w0, j))).filter((d) => d.day < today && (hasData(d) || d.from === 'whoop'));
    const o = { w0, open: S.addDays(w0, 6) >= today, v: null, parts: null, types: {} };
    if (!ds.length) return o;
    o.v = ds.reduce((x, d) => x + (m.get(d) || 0), 0);
    if (m.parts) o.parts = m.parts(ds[0]).map((q, j) => [ds.reduce((x, d) => x + (m.get(d) != null ? m.parts(d)[j][0] : 0), 0), q[1]]);
    if (k === 'strength') ds.forEach((d) => (d.workouts || []).filter((w) => !w.recovery && S.isStrengthTime(w.type)).forEach((w) => { const t = w.dur != null ? w.dur : (w.end - w.start) / 6e4; o.types[w.type] = (o.types[w.type] || 0) + t; }));
    return o;
  }
  // The average of a span, as the header shows it: days for daily numbers, whole weeks for weekly totals.
  function periodOf(k, n, end) {
    const m = MET[k];
    if (m.sum) { const ws = weeksOf(n, end).map((w0) => weekOf(k, w0)), done = ws.filter((w) => w.v != null && (!w.open || ws.length === 1)); return { ws, done, from: ws[0].w0, to: S.addDays(ws[ws.length - 1].w0, 6), l: done.map((w) => w.v), a: done.length ? S.mean(done.map((w) => w.v)) : null }; }
    const ds = last(n, end, 1), l = whole(k, ds).map(m.get).filter((v) => v != null);
    return { ds, from: ds[0].day, to: end, l, a: avgOf(k, l) };
  }
  function trend(k, n, end, usual, now) {
    const m = MET[k], ds = last(n, end, tab === 'metric'), short = (d) => dateOf(d, { day: 'numeric', month: 'short' }), color = (d) => (k === 'recovery' ? COL[d.band] : isShort(k, d) ? DIM : null);
    let pts = ds.map((d) => ({ v: m.get(d), label: short(d.day), tip: val(k, d), color: color(d), parts: m.parts && m.get(d) != null ? m.parts(d) : null })), ticks, type = m.type, segs = null, avg = null;
    const split = m.shares && n <= 60;
    if (split) pts.forEach((p, i) => { if (p.v == null) return; const l = m.shares(ds[i]), t = l.reduce((x, q) => x + q[0], 0) || 1; p.text = m.fmt(p.v); p.tip = l.map((q, j) => ['low', 'medium', 'high'][j] + ' ' + hm(q[0])).reverse().join(', '); p.v = 100; p.parts = l.map((q) => [(100 * q[0]) / t, q[1]]); });
    pts.forEach((p) => { if (p.parts) p.color = p.parts[0][1]; });
    if (m.sum && n > 7) { // whole weeks, Sunday to Saturday, stacked by part; six blocks of weeks at 6M
      const P = periodOf(k, n, end || today); type = 'bar';
      pts = P.ws.map((w) => ({ v: w.v, parts: w.parts && w.v ? w.parts : null, label: 'Week of ' + short(w.w0), tip: w.v == null ? '' : m.fmt(w.v) + (w.open ? ', week not over' : ''), color: w.open ? DIM : null, day: w.w0 }));
      pts.forEach((p) => { if (p.parts && !p.color) p.color = p.parts[0][1]; });
      ticks = n > 60 ? monthTicks(P.ws.map((w) => w.w0)) : pts.map((p, i) => [i, short(p.day)]);
      if (n > 60) { segs = []; let i = 0; blockSizes(P.ws.length, 6).forEach((z) => { const l = P.ws.slice(i, i + z).filter((w) => w.v != null && !w.open).map((w) => w.v); if (l.length) segs.push({ a: i, b: i + z - 1, v: S.mean(l) }); i += z; }); }
    } else if (n > 60 && m.shares) { // stress: each 30-day block split into high, medium and low; each line sits in the middle of its band
      type = 'line'; segs = []; ticks = monthTicks(ds.map((d) => d.day));
      pts = ds.map((d) => { if (m.get(d) == null) return { v: null }; const l = m.shares(d), t = l.reduce((x, q) => x + q[0], 0); return { v: t ? (100 * (l[0][0] + l[1][0])) / t : null, label: short(d.day), tip: val(k, d) }; });
      for (let i = 0; i * 30 < n; i++) { const b = ds.slice(30 * i, 30 * i + 30).filter((d) => m.get(d) != null); if (b.length < 3) continue; const t = [0, 1, 2].map((j) => b.reduce((x, d) => x + m.shares(d)[j][0], 0)), all = t[0] + t[1] + t[2]; if (!all) continue;
        let low = 0; t.forEach((v, j) => { const sh = (100 * v) / all; segs.push({ a: 30 * i, b: 30 * i + b.length - 1, v: low + sh / 2, text: Math.round(sh) + '%', sub: '', color: [CALM, COL.teal, COL.warn][j], share: true }); low += sh; }); }
    } else if (n > 60) { // every day faintly, with six 30-day blocks on top
      type = 'line'; pts.forEach((p) => { p.color = null; p.parts = null; }); segs = [];
      for (let i = 0; i * 30 < n; i++) { const b = ds.slice(30 * i, 30 * i + 30), l = whole(k, b).map(m.get).filter((v) => v != null); if (l.length >= 3) segs.push({ a: 30 * i, b: 30 * i + b.length - 1, v: avgOf(k, l) }); }
      ticks = monthTicks(ds.map((d) => d.day));
      if (k === 'hoursHm') { const two = []; for (let i = 0; i * 30 < n; i++) { const l = ds.slice(30 * i, 30 * i + 30).map(m.need).filter((v) => v != null); if (l.length) two.push({ a: 30 * i, b: 30 * i + 29, v: S.mean(l), text: hm(S.mean(l)), sub: '', color: COL.teal }); } segs.forEach((q) => { q.text = hm(q.v); q.sub = ''; q.color = COL.sleep; }); segs = segs.concat(two); }
    }
    if (!ticks) ticks = n === 7 ? ds.map((d, i) => [i, dateOf(d.day, { weekday: 'short' })]) : [0, Math.floor((n - 1) / 2), n - 1].map((i) => [i, short(ds[i].day)]);
    if (segs && k !== 'hoursHm' && !(segs[0] && segs[0].share)) { let was = null; segs.forEach((q) => { const r = markOf(k, was, q.v); q.text = m.fmt(q.v); q.sub = r.sub; q.color = r.color; was = q.v; }); }
    const vals = pts.map((p) => p.v).filter((v) => v != null), top = Math.max(0, ...vals), o = { name: m.name + ' over ' + n + ' days', empty: 'Nothing here yet.', type, color: m.color || COL.line, lo: m.lo, hi: m.hi, grid: m.grid, pts, ticks, usual: segs ? null : usual, h: now === true ? 140 : 170, segs, now };
    if (k === 'hoursHm' && !segs) { // two lines in hours, as WHOOP draws it
      const need = ds.map((d) => (d.need && m.get(d) != null ? d.need.total : null)), all = need.filter((v) => v != null), got = ds.map((d) => (d.sleep && m.get(d) != null ? d.sleep.asleep : null)); all.push(...got.filter((v) => v != null)); if (!all.length) return chart(o);
      const lo = Math.floor(Math.min(...all) / 60 - 0.5) * 60, hi = Math.ceil(Math.max(...all) / 60 + 0.4) * 60;
      return chart(Object.assign(o, { type: 'line', flat: true, color: COL.sleep, lo, hi, grid: [lo, (lo + hi) / 2, hi], ax: hm, two: { v: need, color: COL.teal }, pts: ds.map((d, i) => ({ v: got[i], label: short(d.day), tip: got[i] == null ? '' : hm(got[i]) + ' of ' + hm(need[i]) })), values: n === 7 ? hm : null }));
    }
    if (segs && segs[0] && segs[0].share) { o.lo = 0; o.hi = 100; o.grid = [0, 25, 50, 75, 100]; o.ax = (v) => v + '%'; return chart(o); }
    if (split) { o.lo = 0; o.hi = 100; o.grid = [0, 25, 50, 75, 100]; o.ax = (v) => v + '%'; if (n === 7) o.values = (v, p) => p.text; return chart(o); }
    if (type === 'bar' && !now && !segs && vals.length > 1) { const q = m.sum ? vals : whole(k, ds).map(m.get).filter((v) => v != null); if (q.length > 1) o.avg = S.mean(q); }
    if (m.hi != null && (top > m.hi || (m.sum && n > 7))) { const e = m.fmt === hm ? 120 : m.hi > 1000 ? 2000 : 1; o.hi = Math.ceil(Math.max(top * 1.08, m.grid ? m.grid[1] : 1) / e) * e; o.grid = [0, o.hi / 2, o.hi]; }
    if (m.fmt === hm) o.ax = hm; else if (m.hi >= 3000) o.ax = (v) => (v ? +(v / 1000).toFixed(1) + 'k' : '0');
    if (m.pad && vals.length) { o.lo = Math.floor(Math.min(...vals) - m.pad); o.hi = Math.ceil(Math.max(...vals) + m.pad); }
    if (n === 7 || pts.length < 7) o.values = m.short || m.fmt;
    return chart(o);
  }
  // One metric over time, read as WHOOP's trend view does: average, change, a sentence, the chart, the days by level.
  let spanBack = 0;
  const LEVEL_OF = { sleepPct: ['perf', ['Optimal (85%+)', 'Sufficient (70-84%)', 'Poor (under 70%)']], hoursPct: ['hours', ['Optimal (85%+)', 'Sufficient (70-84%)', 'Poor (under 70%)']], consistency: ['consistency', ['Optimal (80%+)', 'Sufficient (70-79%)', 'Poor (under 70%)']], efficiency: ['efficiency', ['Optimal (90%+)', 'Sufficient (80-89%)', 'Poor (under 80%)']], sleepStress: ['stress', ['Optimal (under 1%)', 'Sufficient (1-5%)', 'Poor (over 5%)']] };
  const twoAvg = (n, end) => '<div class="two hs" style="margin:14px 0">' + [['Average asleep', (d) => (d.hoursPct == null ? null : d.sleep.asleep)], ['Average needed', (d) => (d.hoursPct == null ? null : d.need.total)]].map((q) => { const f = (e) => { const v = last(n, e).map(q[1]).filter((x) => x != null); return v.length ? S.mean(v) : null; }, a = f(end), b = f(S.addDays(end, -n)), p = a != null && b ? Math.round((100 * (a - b)) / b) : null; return '<div><div class="lab">' + q[0] + '</div><div class="num">' + hm(a) + (p == null ? '' : '<span class="dl1">' + (p > 0 ? '▲ ' : p < 0 ? '▼ ' : '') + Math.abs(p) + '%</span>') + '</div></div>'; }).join('') + '</div>';
  // Days at each level, with WHOOP's own cut-offs (checked against its day counts on Saurav's year).
  const LVL3 = (a, b, c) => [[a[0], COL.teal, a[1]], [b[0], '#8d9498', b[1]], [c[0], COL.warn, c[1]]];
  const CUTS = {
    recovery: [['Green (67-99%)', COL.good, (v) => v >= 67], ['Yellow (34-66%)', COL.mid, (v) => v >= 34 && v < 67], ['Red (1-33%)', COL.low, (v) => v < 34]],
    strain: [['All out (over 18)', '#0aa2ff', (v) => v > 18], ['Strenuous (14.1-18)', '#0786d4', (v) => v > 14 && v <= 18], ['Moderate (10.1-14)', '#0a6aa8', (v) => v > 10 && v <= 14], ['Light (10 or less)', '#0d527f', (v) => v <= 10]],
    sleepPct: LVL3(['Optimal (over 85%)', (v) => v > 85], ['Sufficient (70-85%)', (v) => v >= 70 && v <= 85], ['Poor (under 70%)', (v) => v < 70]),
    hoursPct: LVL3(['Optimal (over 85%)', (v) => v > 85], ['Sufficient (70-85%)', (v) => v >= 70 && v <= 85], ['Poor (under 70%)', (v) => v < 70]),
    consistency: LVL3(['Optimal (80%+)', (v) => v >= 80], ['Sufficient (70-79%)', (v) => v >= 70 && v < 80], ['Poor (under 70%)', (v) => v < 70]),
    efficiency: LVL3(['Optimal (90%+)', (v) => v >= 90], ['Sufficient (80-89%)', (v) => v >= 80 && v < 90], ['Poor (under 80%)', (v) => v < 80]),
    restorePct: [['High (over 45%)', '#8fb4c9', (v) => v > 45], ['Sufficient (30-45%)', '#5f86a0', (v) => v >= 30 && v <= 45], ['Low (under 30%)', '#3f6178', (v) => v < 30]],
    debt: [['High (over 0:45)', '#5f86a0', (v) => v > 45], ['Moderate (0:30-0:45)', '#4a6d85', (v) => v >= 30 && v <= 45], ['Low (under 0:30)', '#3a5669', (v) => v < 30]],
    sleepStress: LVL3(['Optimal (under 1%)', (v) => v < 1], ['Sufficient (1-5%)', (v) => v >= 1 && v <= 5], ['Poor (over 5%)', (v) => v > 5]),
  };
  const barList = (ls) => '<div class="bb">' + ls.map((l) => (l[1] > 0 ? '<i style="flex:' + l[1] + ';background:' + l[2] + '"></i>' : '')).join('') + '</div>' + ls.map((l) => '<div class="bl1"><u style="background:' + l[2] + '"></u><b class="num">' + l[3] + '</b> ' + l[0] + '</div>').join('');
  const hms = (m) => (m == null ? '--' : Math.floor(m / 60) + ':' + pad(Math.floor(m % 60)) + ':' + pad(Math.round((m * 60) % 60) % 60));
  const clockMin = (m) => { const t = ((Math.round(m) % 1440) + 1440) % 1440, h = Math.floor(t / 60); return ((h + 11) % 12) + 1 + ':' + pad(t % 60) + (h < 12 ? ' am' : ' pm'); };
  // Minutes past midnight in the sleep's own time zone; bedtimes after noon count as the evening before.
  const clockOf = (ms, tz, bed) => { if (ms == null) return null; const d = new Date(ms + (tz != null ? tz * 6e4 : -new Date(ms).getTimezoneOffset() * 6e4)), t = d.getUTCHours() * 60 + d.getUTCMinutes(); return bed && t > 720 ? t - 1440 : t; };
  // Numbers read off WHOOP's own Trend View screens and imported (More > WHOOP history): shown beside ours, never mixed in.
  const SAW = { rhr: 'rhr', strain: 'strain', steps: 'steps', kcal: 'kcal', vo2: 'vo2', avgHr: 'avgHr', recovery: 'recovery', hrv: 'hrv', resp: 'resp', sleepPct: 'sleepPct', inBed: 'inBed', hoursHm: 'asleep', hoursPct: 'hoursPct', consistency: 'consistency', restorePct: 'restorePct', restore: 'restore', efficiency: 'efficiency', debt: 'debt', leanPct: 'leanPct', weight: 'weight', stress: 'stressDay', stressSleep: 'stressSleep', stressCalm: 'stressCalm', zlow: 'zlow', zhigh: 'zhigh', zall: 'zall', strength: 'strength', volume: 'volumeLoad' };
  function sawCard(k) {
    const t = WH() && WH().trends && WH().trends(); if (!t || !t.metrics || !SAW[k]) return '';
    const q = t.metrics[SAW[k]]; if (!q) return '';
    const sh = (d) => dateOf(d, { day: 'numeric', month: 'short', year: 'numeric' }), r = q.range || t.range || [], f = (v) => (Array.isArray(v) ? v.join(' / ') + '%' : typeof v === 'number' ? (Number.isInteger(v) ? big3(v) : String(v)) : esc(String(v)));
    const rows = [['Average', q.avg], ['Before that', q.prior], ['Need (average)', k === 'hoursHm' && t.metrics.need ? t.metrics.need.avg : null], ['Bedtime by block', q.bed ? q.bed.join(', ') : null], ['Wake time by block', q.wake ? q.wake.join(', ') : null]].filter((x) => x[1] != null);
    return '<section class="card"><h2>What WHOOP showed</h2><p class="sub">Read by eye off WHOOP\'s own Trend View, ' + (r.length ? sh(r[0]) + ' to ' + sh(r[1]) : '') + '. Not measured by this app and not in its averages. It stays the same whatever dates are picked above.</p>' +
      '<div class="rows">' + rows.map((x) => '<div class="bl1"><b class="num">' + f(x[1]) + '</b> ' + x[0] + '</div>').join('') + (q.blocks ? '<div class="bl1"><b class="num">' + q.blocks.map(f).join(', ') + '</b> six blocks</div>' : '') + '</div></section>';
  }
  function recordsCard() {
    const t = WH() && WH().trends && WH().trends(), mine = {};
    allDays().forEach((d) => (d.workouts || []).forEach((w) => (w.sets || []).forEach((x) => { const n = x.name || x.ex; if (n && x.kg > 0 && (!mine[n] || x.kg > mine[n])) mine[n] = x.kg; })));
    const theirs = t && Array.isArray(t.records) ? t.records : [], names = Object.keys(mine);
    if (!theirs.length && !names.length) return '';
    const key = (n) => String(n).toLowerCase().replace(/[^a-z]/g, ''), seen = new Set();
    const rows = theirs.map((r) => { const own = names.find((n) => key(n) === key(r[0])); if (own) seen.add(own); const best = own && r[2] === 'kg' && mine[own] > r[1] ? [mine[own], 'yours'] : [r[1], 'WHOOP']; return [r[0], best[0], r[2], best[1]]; })
      .concat(names.filter((n) => !seen.has(n)).map((n) => [n, mine[n], 'kg', 'yours']));
    const val1 = (v, u) => (u === 'kg' ? n1(massOf(v)).replace(/\.0$/, '') + ' ' + massU() : u === 's' ? hm(v / 60) + ' min' : big3(v) + ' ' + u);
    return '<section class="card rows"><h2 style="padding-top:12px">Personal records</h2><p class="sub">Your heaviest set of each exercise. WHOOP\'s records come from its screens; a heavier set you log here takes over.</p>' + rows.map((r) => '<div class="bl1"><b class="num">' + val1(r[1], r[2]) + '</b> ' + esc(r[0]) + (r[3] === 'WHOOP' ? ' <span class="dimt">WHOOP</span>' : '') + '</div>').join('') + '</section>';
  }
  function bodyForm(k) {
    const l = bodyLog().filter((x) => x[k === 'weight' ? 'kg' : 'lean'] != null).slice(-8).reverse();
    return '<section class="card"><h2>Add a measurement</h2><div class="two"><label class="lab">Date<input type="date" id="bodyDay" value="' + view + '" max="' + today + '"></label><label class="lab">' + (k === 'weight' ? 'Weight (' + massU() + ')' : 'Lean mass (%)') + '<input type="number" inputmode="decimal" step="0.1" id="bodyVal"></label></div><button class="btn" data-body="' + k + '">Save</button>' +
      (l.length ? '<h2 style="margin-top:16px">Recent</h2>' + l.map((x) => '<div class="bl1"><b class="num">' + (k === 'weight' ? n1(massOf(x.kg)) + ' ' + massU() : n1(x.lean) + '%') + '</b> ' + dateOf(x.day) + '</div>').join('') : '') + '</section>';
  }
  function trendView() {
    if (MET[metric].spans && !MET[metric].spans.includes(span)) span = MET[metric].spans[MET[metric].spans.length - 1];
    const k = metric, m = MET[k], n = { W: 7, M: 30, '6M': 180 }[span], end = S.addDays(view, -n * spanBack), per = { W: 'week', M: 'month', '6M': '6 months' }[span];
    const P = periodOf(k, n, end), Q = periodOf(k, n, S.addDays(end, -n)), now = P.l, a = P.a, b = Q.l.length >= Math.min(4, now.length) && Q.l.length ? Q.a : null;
    const mk = a != null && b != null ? markOf(k, b, a) : null, same = mk && !mk.sub;
    const first = (allDays().find((d) => m.get(d) != null) || { day: view }).day, sh = (d) => dateOf(d, { day: 'numeric', month: 'short' });
    const range = ['hrv', 'rhr', 'resp', 'spo2', 'temp'].includes(k), u = range ? S.usual(days, P.from, m.get, m.min) : null, band = u && u.lo != null ? [u.lo, u.hi] : null, name = /^(HRV|VO)/.test(m.name) ? m.name : m.name.charAt(0).toLowerCase() + m.name.slice(1), F = (v) => m.fmt(v) + (m.unit ? ' ' + m.unit : '');
    const text = a == null ? (P.ds && P.ds.some((d) => m.get(d) != null) ? 'No finished day here yet. Today joins the average once it is over.' : 'Nothing recorded in these days.') : band && span === 'W' ? 'Your average ' + name + ' this week (' + F(a) + ') was ' + (a < band[0] ? 'below' : a > band[1] ? 'above' : 'within') + ' your typical range of ' + m.fmt(band[0]) + ' to ' + F(band[1]) + '.' : b == null ? 'There isn\'t an earlier ' + (span === '6M' ? 'half year' : per) + ' to compare with yet.' : 'Your ' + (m.sum ? 'weekly average ' : 'average ') + name + ' over this period (' + F(a) + ') was ' + (same ? 'the same as' : a > b ? 'above' : 'below') + ' the ' + per + ' before' + (same ? '.' : ' (' + F(b) + ').');
    const pill = !mk ? '' : '<span class="dl1 ' + (mk.g > 0 ? 'g' : mk.g < 0 ? 'b' : '') + '">' + (same ? '• ' + (k === 'strain' ? '0.0' : '0%') : (a > b ? '▲ ' : '▼ ') + (mk.x != null ? Math.abs(mk.x).toFixed(1) : mk.sub.replace(/^[+-]|^[<>]-?/, (q) => (q.includes('>') || q.includes('<') ? '>' : '')))) + ' vs. prior ' + per + '</span>';
    let br = ''; const lv = k === 'vo2' ? S.vo2Level(a, profileNow().age, profileNow().sex) : null;
    if (lv) br = '<p class="say">That is <b>' + lv.toLowerCase() + '</b> for your age and sex.</p><p class="note">Cooper Institute ratings: fair from the 40th percentile, good 60th, excellent 80th, superior 95th.</p>';
    if (a != null && CUTS[k]) br += '<h2 style="margin-top:22px">' + m.name + ' breakdown <span class="dimt">(days)</span></h2>' + barList(CUTS[k].map((l) => { const c = now.filter(l[2]).length; return [l[0], c, l[1], c + 'x']; }));
    if (a != null && m.sum && m.key && P.done.length) br += '<h2 style="margin-top:22px">Zones breakdown <span class="dimt">(avg. weekly total)</span></h2>' + barList(m.key.map((q, j) => { const v = S.mean(P.done.map((w) => (w.parts ? w.parts[j][0] : 0))); return [q[0], v, q[1], hm(v)]; }));
    if (a != null && k === 'strength' && P.done.length) { const t = {}; P.done.forEach((w) => Object.keys(w.types).forEach((x) => (t[x] = (t[x] || 0) + w.types[x]))); const l = Object.keys(t).sort((x, y) => t[y] - t[x]); if (l.length) br += '<h2 style="margin-top:22px">Strength activity breakdown <span class="dimt">(avg. weekly total)</span></h2>' + barList(l.map((x, i) => [esc(x), t[x] / P.done.length, ['#0aa2ff', '#0786d4', '#0a6aa8', '#0d527f', '#0b3f62'][Math.min(4, i)], hms(t[x] / P.done.length)])); }
    if (k === 'inBed' && span === '6M' && P.ds) { const bl = (f) => Array.from({ length: 6 }, (_, i) => { const l = P.ds.slice(30 * i, 30 * i + 30).map((d) => (d.sleep && d.inBed != null ? f(d.sleep) : null)).filter((v) => v != null); return l.length ? clockMin(S.mean(l)) : '--'; }); br += '<section class="card"><h2>Bedtime and wake time</h2><p class="sub">Averages of each 30-day block, oldest first.</p><div class="bl1"><b class="num">' + bl((x) => clockOf(x.bed, x.tz, true)).join(', ') + '</b> Bedtime</div><div class="bl1"><b class="num">' + bl((x) => clockOf(x.wake, x.tz, false)).join(', ') + '</b> Wake time</div></section>'; }
    const spans = m.spans || ['W', 'M', '6M'], go = (t, label, icon) => '<button class="card wk" data-tab="' + t + '"><span class="ch"><h2>' + ic(icon) + ' ' + label + '</h2><span class="dimt">' + ic('next') + '</span></span></button>';
    const links = (['zlow', 'zhigh', 'zall', 'strength'].includes(k) ? go('plus', 'Add activity', 'bolt') : '') + (['steps', 'zlow', 'zhigh', 'zall', 'strength', 'asleep', 'hoursHm'].includes(k) ? go('planner', 'Set a goal in your weekly plan', 'target') : '') + (k === 'volume' ? go('strength', 'View workouts', 'weight') : '');
    return '<label class="pick"><span class="ic">' + ic(m.icon) + '</span><select id="mPick" aria-label="Metric">' + Object.keys(MET).filter((x) => shown(x) || x === k).map((x) => '<option value="' + x + '"' + (x === k ? ' selected' : '') + '>' + MET[x].name + '</option>').join('') + '</select>' + ic('next') + '</label>' +
      '<div class="tv"><div><div class="lab">' + (m.sum ? (span === 'W' ? 'Weekly total' : 'Avg. weekly total') : m.shares ? 'Avg. high stress' : 'Average') + '</div><div class="num">' + (a == null ? '--' : m.fmt(a)) + (m.unit && a != null ? '<small>' + m.unit + '</small>' : '') + '</div>' + pill + '</div>' +
      '<div class="tr"><div class="seg">' + spans.map((x) => '<button data-span="' + x + '" aria-pressed="' + (x === span) + '" aria-label="' + { W: 'Week', M: 'Month', '6M': '6 months' }[x] + '">' + x + '</button>').join('') + '</div><div class="rg"><button data-shift="1" aria-label="Earlier"' + (P.from <= first ? ' disabled' : '') + '>' + ic('back') + '</button><span>' + sh(P.from) + ' - ' + sh(P.to) + '</span><button data-shift="-1" aria-label="Later"' + (spanBack ? '' : ' disabled') + '>' + ic('next') + '</button></div></div></div>' +
      '<p class="say">' + text + '</p>' + (band && span !== '6M' ? '<div class="ky"><span><u style="background:rgba(255,255,255,.2)"></u>Typical range</span></div>' : k === 'hoursHm' ? twoAvg(n, end) + keyOf(k) : keyOf(k)) + trend(k, n, end, band) + (n <= 60 && last(n, end, 1).some((d) => isShort(k, d)) ? '<div class="legend"><i class="k" style="background:' + DIM + '"></i>Not in the average: today so far, or under an hour recorded</div>' : '') +
      (m.sum && span !== 'W' ? '<p class="note">Weeks run Sunday to Saturday. A week not yet over is drawn but left out of the average.' + (['zlow', 'zhigh', 'zall'].includes(k) ? ' Zone time comes from your activities only.' : k === 'strength' ? ' Counted from activities logged as strength, weightlifting, functional fitness or climbing.' : '') + '</p>' : '') +
      (k === 'strain' && span === '6M' ? '<p class="note">Averages of strain are taken on its load scale, so a few hard days lift them more than a plain mean would. Each block shows the change in points.</p>' : '') +
      whoopNote(P.ds || last(n, end, 1)) + br + links + (m.body ? bodyForm(k) : '') + (k === 'volume' ? recordsCard() : '') + sawCard(k) + '<section class="card" style="margin-top:22px"><h2>What it is</h2><p class="sub">' + m.about + '</p></section>' +
      '<details class="card"><summary>Show as a table</summary><table><tr><th>Day</th><th>' + m.name + '</th></tr>' + last(Math.min(n, 60), end, 1).reverse().map((d) => '<tr><td>' + dateOf(d.day) + (d.from === 'whoop' ? ' <span class="dimt">WHOOP</span>' : '') + '</td><td>' + val(k, d) + '</td></tr>').join('') + '</table></details>';
  }
  const CATALOG = LOG ? LOG.CATALOG : [
    ['Lifestyle', [['alcohol', 'Alcohol'], ['screen', 'Screen in bed'], ['stress', 'Stressful day'], ['travel', 'Travel'], ['workLate', 'Worked late'], ['daylight', 'Morning daylight'], ['social', 'Time with friends or family'], ['nicotine', 'Nicotine']]],
    ['Food and drink', [['caffeine', 'Caffeine after 2 pm'], ['lateMeal', 'Late meal'], ['water', 'Drank enough water'], ['protein', 'Enough protein'], ['veg', 'Fruit and vegetables'], ['sugar', 'Added sugar'], ['fasting', 'Fasting']]],
    ['Recovery', [['stretch', 'Stretching or breathing exercises'], ['meditate', 'Meditation'], ['massage', 'Massage'], ['cold', 'Cold shower or bath'], ['sauna', 'Sauna'], ['nap', 'Nap']]],
    ['Sleep', [['read', 'Read in bed'], ['ownBed', 'Slept in own bed'], ['shared', 'Shared bed'], ['mask', 'Eye mask'], ['earplugs', 'Ear plugs'], ['magnesium', 'Magnesium'], ['melatonin', 'Melatonin']]],
    ['Health', [['sick', 'Feeling ill'], ['pain', 'Pain or injury'], ['medicine', 'Medicine'], ['sore', 'Sore muscles']]],
  ];
  // Only the habits you pick are on. Until you pick, the ones you have already answered stay on, so none of them
  // disappears; a new phone with no answers starts with none and the list open (Saurav, 30 Dec: "only ones I pick").
  const picked = () => { const p = read(PICKED, null); if (Array.isArray(p)) return p; const ids = CATALOG.reduce((a, g) => a.concat(g[1].map((q) => q[0])), []); return ids.filter((k) => Object.keys(journal).some((d) => journal[d].answers && journal[d].answers[k] != null)); };
  const items = () => { const all = CATALOG.reduce((a, g) => a.concat(g[1]), []), want = sample ? ['alcohol', 'caffeine', 'lateMeal', 'stress', 'water', 'read'] : picked(); return all.filter((q) => want.includes(q[0])).concat(sample ? [] : read(ITEMS, [])); };

  // The green cloud on Healthspan: dots drifting between two wobbling circles.
  function orbs() {
    const top = document.querySelector('.hsTop'), big = document.querySelector('#screen .orb');
    if (top && big && 'IntersectionObserver' in window) { const io = new IntersectionObserver((e) => { top.classList.toggle('on', !e[0].isIntersecting); }, { threshold: 0.15 }); io.observe(big); }
    document.querySelectorAll('.orbC').forEach((c) => {
      const g = c.getContext('2d'), R = c.width / 2, dots = []; let q = 7; const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647; for (let i = 0; i < c.width * 1.1; i++) { const k = rnd(); dots.push([rnd() * 2 * Math.PI, 1 - 0.5 * k * k, 0.3 + 1.9 * Math.pow(rnd(), 3), rnd()]); }
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      // a slowly changing outline: three waves of different speed, so it never repeats the same shape
      const edge = (a, t) => 0.86 + 0.045 * Math.sin(2 * a + t) + 0.035 * Math.sin(3 * a - t * 0.7) + 0.02 * Math.sin(5 * a + t * 1.3);
      const draw = (now) => {
        if (!c.isConnected) return;
        const t = now / 2600; g.clearRect(0, 0, 2 * R, 2 * R);
        const fill = g.createRadialGradient(R, R, R * 0.45, R, R, R * 0.92); fill.addColorStop(0, 'rgba(0,241,159,0)'); fill.addColorStop(1, 'rgba(0,200,130,.42)');
        g.beginPath(); for (let i = 0; i <= 90; i++) { const a = (i / 90) * 2 * Math.PI, r = R * edge(a, t); g[i ? 'lineTo' : 'moveTo'](R + r * Math.cos(a), R + r * Math.sin(a)); }
        g.fillStyle = fill; g.fill(); g.strokeStyle = 'rgba(0,241,159,.75)'; g.lineWidth = R / 110; g.stroke();
        dots.forEach((d) => { const a = d[0] + t * 0.05, r = R * edge(a, t) * d[1]; g.globalAlpha = 0.35 + 0.6 * Math.abs(Math.sin(t * 0.8 + d[3] * 6)); g.fillStyle = '#3dfab6'; g.beginPath(); g.arc(R + r * Math.cos(a), R + r * Math.sin(a), (d[2] * R) / 140, 0, 7); g.fill(); if (d[2] > 1.1) { g.globalAlpha *= 0.25; g.beginPath(); g.arc(R + r * Math.cos(a), R + r * Math.sin(a), (d[2] * R) / 60, 0, 7); g.fill(); } }); g.globalAlpha = 1;
        if (!still) requestAnimationFrame(draw);
      };
      draw(performance.now());
    });
  }

  // ---------- journal saving ----------
  function answer(key, id, value) {
    const j = journal[key] || { answers: {} };
    if (value === undefined) delete j.answers[id]; else j.answers[id] = value;
    j.updated = Date.now(); j.synced = false; journal[key] = j;
    if (!write(JOURNAL, journal)) alertBar('Phone storage is full, so this wasn\'t saved.');
    clearTimeout(answer.t); answer.t = setTimeout(syncJournal, 3000);
  }
  function alertBar(t) { const m = $('msg'); m.className = 'msg show warn now'; m.textContent = t; }
  async function syncJournal() {
    let key = ''; try { key = localStorage.getItem('strap.cloud.key') || ''; } catch (e) {}
    if (!key || sample || location.protocol !== 'https:') return;
    for (const day of Object.keys(journal)) {
      const j = journal[day]; if (j.synced) continue;
      const sent = j.updated;
      try {
        const r = await fetch('/api/sync', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: JSON.stringify({ journal: { day, answers: j.answers, updated: sent } }) });
        if (r.status === 400 || r.status === 413) { // refused, e.g. too big: keep it here, say so once, go on with the other days
          if (!syncJournal.told) { syncJournal.told = true; alertBar('The journal for ' + dateOf(day, { day: 'numeric', month: 'short' }) + ' wasn\'t accepted by the cloud copy (' + r.status + '). It is kept on this phone and will be tried again.'); }
          continue;
        }
        if (!r.ok) return; // tried again later
        if (j.updated === sent) { j.synced = true; write(JOURNAL, journal); }
      } catch (e) { return; }
    }
  }

  // ---------- settings copy ----------
  // Each setting carries the time it was changed, and the newest wins. A phone that has never been in touch
  // with the cloud copy fills its gaps from there first, so a cleared phone can't overwrite it with blanks.
  const COPY = 'strap.settings.sent.v1';
  const cloudKey = () => { try { return localStorage.getItem('strap.cloud.key') || ''; } catch (e) { return ''; } };
  const raw = (k) => { try { const s = localStorage.getItem(k); return s == null ? null : JSON.parse(s); } catch (e) { return null; } };
  function changed(k) {
    const m = raw(COPY) || { at: {} }; m.at[k] = Date.now();
    try { localStorage.setItem(COPY, JSON.stringify(m)); } catch (e) {}
    clearTimeout(changed.t); changed.t = setTimeout(syncSettings, 3000);
  }
  const plainObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const typing = () => /^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement || {}).tagName || '');
  async function syncSettings() {
    const key = cloudKey(); if (!key || sample || location.protocol !== 'https:' || syncSettings.on) return;
    syncSettings.on = true;
    const head = { 'content-type': 'application/json', authorization: 'Bearer ' + key };
    try {
      const r = await fetch('/api/settings', { headers: head }); if (!r.ok) return;
      const cloud = (await r.json()).settings || {};
      if (typing()) { clearTimeout(changed.t); changed.t = setTimeout(syncSettings, 15000); return; } // don't change a form while it is filled in
      const m = raw(COPY) || { at: {} }, first = !m.met, send = {}; let got = false, redo = false;
      COPIED.forEach((k) => {
        const c = cloud[k], mine = raw(k); let v = mine, at = mine == null ? 0 : m.at[k] || 1;
        if (c && c.v != null) {
          if (mine == null) { v = c.v; at = c.at; }
          else if (first && plainObj(mine) && plainObj(c.v)) { v = Object.assign({}, c.v); Object.keys(mine).forEach((f) => { if (mine[f] != null && mine[f] !== '') v[f] = mine[f]; }); at = Date.now(); }
          else if (first && k === ITEMS && Array.isArray(mine) && Array.isArray(c.v)) { v = c.v.concat(mine.filter((x) => !c.v.some((y) => y[0] === x[0]))); at = Date.now(); }
          else if (c.at > at) { v = c.v; at = c.at; }
          if (JSON.stringify(v) === JSON.stringify(c.v)) at = c.at;
        }
        if (v == null) return;
        if (JSON.stringify(v) !== JSON.stringify(mine)) { localStorage.setItem(k, JSON.stringify(v)); got = true; if (k === PROFILE) { profile = v; redo = true; } }
        m.at[k] = at;
        if (!c || c.at !== at) send[k] = { v, at };
      });
      m.met = true; localStorage.setItem(COPY, JSON.stringify(m));
      if (got) render(); if (redo) refresh();
      if (Object.keys(send).length) await fetch('/api/settings', { method: 'POST', headers: head, body: JSON.stringify({ settings: send }) }); // if this fails, the next round finds the same difference
    } catch (e) { /* offline or full: tried again later */ } finally { syncSettings.on = false; }
  }

  // A new or wiped phone gets the journal back from the cloud copy.
  async function loadJournal() {
    let key = ''; try { key = localStorage.getItem('strap.cloud.key') || ''; } catch (e) {}
    if (!key || location.protocol !== 'https:') return;
    try {
      const r = await fetch('/api/journal', { headers: { authorization: 'Bearer ' + key } });
      if (!r.ok) return;
      const redo = [];
      ((await r.json()).journal || []).forEach((x) => {
        if (!/^\d{4}-\d\d-\d\d$/.test(x.day) || !x.answers || (journal[x.day] && journal[x.day].updated >= x.updated)) return;
        journal[x.day] = { answers: x.answers, updated: x.updated, synced: true }; redo.push(x.day);
      });
      if (redo.length) { write(JOURNAL, journal); refresh(redo); }
    } catch (e) { /* offline: the phone's copy is used */ }
  }

  // ---------- navigation ----------
  const HOME = { health: 'health', monitor: 'health', healthspan: 'health', stress: 'health', stressSet: 'health', settings: 'more', hideSet: 'more', breathe: 'health', trends: 'trends', plus: 'plus', log: 'plus', more: 'more', journal: 'more', insights: 'more', you: 'more', band: 'more', habits: 'more', badges: 'more', profile: 'more', review: 'more', highlights: 'more', month: 'more', report: 'more', whoop: 'more', whoopDay: 'more' };
  if (LOG) Object.assign(HOME, LOG.HOME);
  const ROOTS = ['today', 'health', 'trends', 'more', 'plus'], stack = [];
  const breathe = { start: 0, kind: 'calm' };
  function show(name, back) {
    if (!back) { if (ROOTS.includes(name)) stack.length = 0; else if (tab !== name) stack.push([tab, metric]); }
    if (name === 'breathe') breathe.start = Date.now(); if (!back) monthBack = 0; if (name === 'stress') zoom = stressOpt().zoom ? 0 : null;
    document.body.classList.toggle('turnable', name === 'heart');
    tab = name; document.body.classList.toggle('dark', name === 'healthspan'); document.body.classList.toggle('dusk', name === 'journal'); document.body.classList.toggle('green', name === 'health'); document.body.classList.toggle('deep', !ROOTS.includes(name) && name !== 'band'); document.body.classList.toggle('quiet', !!sample || (name !== 'today' && name !== 'band')); // band messages belong on Home and Band
    $('tab-band').classList.toggle('hidden', name !== 'band'); $('screen').classList.toggle('hidden', name === 'band'); $('home').classList.toggle('hidden', name !== 'today');
    document.querySelectorAll('#nav button').forEach((b) => (b.dataset.tab === (HOME[name] || 'today') ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
    document.querySelectorAll('.sheet').forEach((x) => x.remove());
    render(); window.scrollTo(0, 0); sweep();
    const el = $('screen'); el.className = el.className.replace(/ ?\b(in|swap|pop)\b/g, ''); void el.offsetWidth; el.classList.add(back ? 'pop' : ROOTS.includes(name) ? 'swap' : 'in');
  }
  function goBack() { const p = stack.pop() || ['today']; if (p[1]) metric = p[1]; show(p[0], true); }
  function header() {
    if (tab === 'today') { $('day').innerHTML = dayPill(); const n = S.streak(days, today); $('streak').innerHTML = n > 1 ? '<button class="streak" data-tab="streaks" aria-label="' + n + ' days in a row recorded">' + ic('flame') + n + '</button>' : ''; $('top').innerHTML = ''; return; }
    $('day').innerHTML = '';
    const t = tab === 'outlook' && (evening() || view !== today) ? 'Your day in review' : TITLE[tab], a = tab === 'activity' && actNow(dayOf(view)), name = t === '@' ? dayName(view) : t === '#' ? (tab === 'metric' ? 'Trend view' : (a && a.type) || 'Activity') : t;
    $('top').innerHTML = '<div class="top">' + (ROOTS.includes(tab) ? '<span style="width:22px"></span>' : '<button class="back" data-back="1" aria-label="Back">' + ic('back') + '</button>') + '<span class="lab">' + esc(name) + '</span>' + (INFO[tab] && tab !== 'stress' ? '<button class="info" data-info="' + tab + '" aria-label="How it works">' + ic('info') + '</button>' : tab === 'stress' || tab === 'profile' ? '<button class="info" data-tab="' + (tab === 'stress' ? 'stressSet" aria-label="Stress settings' : 'settings" aria-label="Settings') + '">' + ic('gear') + '</button>' : '<span style="width:22px"></span>') + '</div>';
  }
  function sheet(k) {
    const m = MET[k], x = m && LEVEL_OF[k] ? [m.name, m.about, LEVEL_OF[k][1].join(', ') + '.'] : m && !INFO[k] ? [m.name, m.about, 'Counted against your own last 30 days.'] : INFO[k], el = document.createElement('div'); el.className = 'sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', x[0]);
    el.innerHTML = '<div><h3 style="margin:0">' + x[0] + '</h3><p>' + x[1] + '</p><p>' + x[2] + '</p><button class="ghost">Close</button></div>';
    el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('button')) el.remove(); }); document.body.appendChild(el);
  }
  function render() {
    header();
    if (tab === 'band' || (tab === 'breathe' && $('bPhase'))) return;
    const f = document.activeElement;
    if (f && $('screen').contains(f) && /^(INPUT|SELECT)$/.test(f.tagName)) return; // don't wipe what is being typed
    charts.length = 0;
    const open = !!document.querySelector('#screen details[open]');
    $('screen').innerHTML = (sample ? '<div class="banner"><span><b>Sample data</b>, invented numbers</span><button id="endSample">Back to my data</button></div>' : '') + screens[tab]();
    if (open) { const d = document.querySelector('#screen details'); if (d) d.open = true; }
    // blanks stay quiet, and shimmer while the days are being worked out
    document.body.classList.toggle('loading', loading);
    $('screen').querySelectorAll('.num, .v, .dial .n, .big .n').forEach((e) => { if (e.firstChild && e.firstChild.nodeType === 3 && e.textContent.startsWith('--')) e.classList.add('na'); });
    orbs(); if (beat.length && document.querySelector('.liveL')) liveLine(); dispatchEvent(new Event('scroll'));
  }
  function setSample(on, first) { // first: what a new wearer sees after one night (#first)
    sample = on ? Object.assign(window.StrapSample.month(sampleDay(), first ? 0 : 60), { cache: {}, first }) : null; sOpt = null; howOff = false; loading = true; days = []; view = liveDay(); show('today'); setTimeout(() => refresh(), 30); }
  document.addEventListener('click', (e) => {
    const wd = e.target.closest('[data-wday]'); if (wd && $('screen').contains(wd)) { wview = wd.dataset.wday; return show('whoopDay'); } // a WHOOP day, from a table row or a button
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'status') return show('band');
    if (b.dataset.back) return goBack();
    if (b.dataset.wlink) return WH() && WH().linkStart();
    if (b.dataset.info) return sheet(b.dataset.info);
    if (b.dataset.tab) { if (b.dataset.tab === 'breathe') breathe.kind = 'calm'; show(b.dataset.tab); const to = b.dataset.to && $(b.dataset.to); if (to) to.scrollIntoView({ block: 'center' }); return; }
    if (b.dataset.hsspan) { hsSpan = Number(b.dataset.hsspan); return render(); }
    if (b.dataset.go) { view = S.addDays(view, Number(b.dataset.go)); if (view > today) view = today; render(); return sweep(); }
    if (!$('screen').contains(b)) return;
    if (b.dataset.jday) { view = b.dataset.jday; return tab === 'journal' ? render() : show('journal'); }
    if (b.dataset.shift) { spanBack = Math.max(0, spanBack + Number(b.dataset.shift)); return render(); }
    if (b.dataset.body) { // a weight or lean mass measurement you enter; kept in kilograms
      const k = b.dataset.body, day = $('bodyDay').value, v = Number($('bodyVal').value), ok = /^\d{4}-\d\d-\d\d$/.test(day) && day <= today && v > 0 && (k === 'weight' ? v < 700 : v <= 100);
      if (!ok) { $('bodyVal').focus(); return; }
      const l = bodyLog().filter((x) => !(x.day === day && x[k === 'weight' ? 'kg' : 'lean'] != null)); l.push(k === 'weight' ? { day, kg: imperial() ? v / 2.20462 : v } : { day, lean: v }); l.sort((x, y) => (x.day < y.day ? -1 : 1)); write(BODY, l); if (k === 'weight') refresh(days.filter((d) => d.day >= day).map((d) => d.day)); return render();
    }
    if (b.dataset.stage) { stageOn = stageOn === b.dataset.stage ? null : b.dataset.stage; return render(); }
    if (b.dataset.metric) { spanBack = 0; if (tab === 'metric') metric = b.dataset.metric; else { const m = metric; metric = b.dataset.metric; show('metric'); stack[stack.length - 1][1] = m; } }
    else if (b.dataset.act) { actOpen = b.dataset.act; show('activity'); }
    else if (b.dataset.seen) { tick(b.dataset.seen); render(); }
    else if (b.dataset.hide) { const l = hidden(), k = b.dataset.hide; write(HIDE, l.includes(k) ? l.filter((x) => x !== k) : l.concat(k)); const at = scrollY; render(); scrollTo(0, at); }
    else if (b.dataset.dash) { const l = dash(), k = b.dataset.dash; write(DASH, l.includes(k) ? l.filter((x) => x !== k) : l.concat(k)); render(); }
    else if (b.dataset.pick) { const l = picked(), k = b.dataset.pick; write(PICKED, l.includes(k) ? l.filter((x) => x !== k) : l.concat(k)); render(); }
    else if (b.dataset.breathe) { breathe.kind = b.dataset.breathe; show('breathe'); }
    else if (b.dataset.start) { write(RUN, { type: b.dataset.start, start: Date.now() }); show('today'); }
    else if (b.id === 'logAct') show('log');
    else if (b.id === 'dropAct') { localStorage.removeItem(RUN); show('today'); }
    else if (b.id === 'stopAct') {
      const a = read(RUN, null), key = S.dayKey(a.start); localStorage.removeItem(RUN);
      view = key > today ? today : key; saveActs(key, actsOf(key).concat({ id: a.start, type: a.type, start: a.start, end: Date.now() })); show('today');
    } else if (b.id === 'saveAct') {
      const f = $('aFrom').value, t = $('aTo').value, start = f && at(view, f), end = t && at(view, t);
      if (!start || !end || end <= start || end > Date.now()) { $('actMsg').textContent = 'Please enter a start and a later end, both in the past and on the same day.'; return; }
      saveActs(view, actsOf(view).concat(Object.assign({ id: Date.now(), type: $('aType').value, start, end }, isRec($('aType').value) ? { recovery: true } : {}))); show('today');
    } else if (b.id === 'delAct' || b.id === 'editAct') {
      const a = actNow(dayOf(view)); if (!a) return show('today');
      const rest = actsOf(view).filter((x) => x.start !== a.start && !(x.hide && a.found && x.start === a.found[0])), gone = a.id && a.from !== 'found' ? [] : [{ id: Date.now() + 1, hide: true, start: a.found ? a.found[0] : a.start, end: a.found ? a.found[1] : a.end }]; // a detected one would come back
      if (b.id === 'delAct') { saveActs(view, rest.concat(gone)); return show('today'); }
      const f = $('eFrom').value, t = $('eTo').value, start = f && at(view, f), end = t && at(view, t), say = (x) => { $('actMsg').textContent = x; };
      if (!start || !end || end <= start || end > Date.now()) return say('Please enter a start and a later end, both in the past and on the same day.');
      if (!$('eType').value) return say('Please choose an activity.');
      if (dayOf(view).workouts.some((x) => x.id && x.start !== a.start && x.start < end && x.end > start)) return say('Another activity already covers part of that time.');
      const from = !a.id || a.from === 'found' ? 'found' : a.id === a.start ? 'live' : a.from;
      saveActs(view, rest.concat(gone, [Object.assign({ id: a.id || Date.now(), type: $('eType').value, start, end }, isRec($('eType').value) ? { recovery: true } : {}, from ? { from } : {}, from === 'found' ? { found: a.found || [a.start, a.end] } : {})])); show('today');
    } else if (b.dataset.span) { span = b.dataset.span; spanBack = 0; render(); }
    else if (b.dataset.q) {
      const j = journal[view], v = b.dataset.a === '1', old = j && j.answers[b.dataset.q];
      answer(view, b.dataset.q, old === v ? undefined : v);
      const am = journal[view].answers._amt; if (am && am[b.dataset.q] && journal[view].answers[b.dataset.q] !== true) { const c = Object.assign({}, am); delete c[b.dataset.q]; answer(view, '_amt', Object.keys(c).length ? c : undefined); } render();
    } else if (b.dataset.amt) {
      const k = b.dataset.amt, m = Object.assign({}, (journal[view] || { answers: {} }).answers._amt), v = Math.max(0, Math.min(AMT[k][1], (m[k] || 0) + Number(b.dataset.by) * (AMT[k][2] || 1))); if (v) m[k] = v; else delete m[k];
      answer(view, '_amt', Object.keys(m).length ? m : undefined); render();
    } else if (b.dataset.plan) { write(PLAN, PLANS[b.dataset.plan][1]); render(); }
    else if (b.dataset.goal) { const l = plan(), k = b.dataset.goal; write(PLAN, l.includes(k) ? l.filter((x) => x !== k) : l.concat(k)); render(); }
    else if (b.dataset.zoom) { const q = Number(b.dataset.zoom); zoom = q ? Math.max(0, zoom + q) : zoom == null ? 0 : null; render(); }
    else if (b.dataset.sset) { const k = b.dataset.sset, on = /1$/.test(k), id = k.replace('1', ''); if (id === 'how') { howOff = on; if (!sample) write(HOW, on ? 1 : 0); } else { stressOpt()[id] = on; if (!sample) write(SOPT, sOpt); } render(); }
    else if (b.dataset.how) { howOff = true; if (!sample) write(HOW, 1); render(); }
    else if (b.dataset.set) { const [k, v] = b.dataset.set.split(':'); profile[k] = v; write(PROFILE, profile); render(); refresh(); }
    else if (b.dataset.prof) { const x = document.querySelector('.pfV'), at = x && x.scrollLeft; window.StrapProfile.tap(b.dataset.prof); render(); const y = document.querySelector('.pfV'); if (y && at) y.scrollLeft = at; }
    else if (b.dataset.bf && window.StrapBadges) { window.StrapBadges.setFilter(b.dataset.bf); render(); }
    else if (b.dataset.badge && window.StrapBadges) { const x = window.StrapBadges.detail(days, badgeCtx(), b.dataset.badge); if (x) sheetOf(x); }
    else if (b.dataset.hi) { hiAll = b.dataset.hi === '1'; render(); }
    else if (b.dataset.mon) { monthBack = Math.max(0, monthBack + Number(b.dataset.mon)); render(); }
    else if (b.dataset.share) shareCard(b.dataset.share);
    else if (b.dataset.pdf) sharePdf(b.dataset.pdf);
    else if (b.dataset.year) { window.StrapReport.pick(b.dataset.year); const at = scrollY; render(); scrollTo(0, at); }
    else if (b.id === 'shareReport') {
      const rt = (q) => q[0] + (q[1] ? ' (' + q[1] + ')' : ''), t = 'Health report, ' + dateOf(today, { day: 'numeric', month: 'long', year: 'numeric' }) + '\nAverage (lowest - highest)\n\n' + reportRows().map((x) => x[0] + '\n  30 days: ' + rt(x[1]) + '\n  180 days: ' + rt(x[2])).join('\n') + '\n\nConsumer estimates, not a medical test.';
      const copy = () => (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => { $('repMsg').textContent = 'Copied. Paste it where you like.'; }, () => { $('repMsg').textContent = 'Sharing isn\'t available in this browser.'; });
      if (navigator.share) navigator.share({ title: 'Health report', text: t }).catch((e) => { if (e.name !== 'AbortError') copy(); }); else copy();
    } else if (b.id === 'goConnect') $('connect').click(); // same tap, so the band picker may open
    else if (b.id === 'goSample') setSample(true);
    else if (b.id === 'endSample') setSample(false);
    else if (b.id === 'saveSleep') {
      if (!$('bedAt').value || !$('wakeAt').value) return;
      const wake = at(view, $('wakeAt').value); let bed = at(view, $('bedAt').value);
      if (bed >= wake) bed = at(S.addDays(view, -1), $('bedAt').value);
      if (bed < S.dayWindow(view).from) return alertBar('Sleep has to start after 6 pm the evening before.');
      answer(view, '_sleep', { bed, wake }); redoFrom(view);
    } else if (b.id === 'noSleep') { answer(view, '_sleep', { none: true }); redoFrom(view); }
    else if (b.id === 'autoSleep') { answer(view, '_sleep', undefined); redoFrom(view); }
    else if (b.id === 'addQGo') {
      const text = $('addQ').value.trim(); if (!text) return;
      const list = read(ITEMS, []); list.push(['own' + Date.now(), text]); write(ITEMS, list); render();
    } else if (b.id === 'saveYou') {
      const num = (id, lo, hi, per) => { const v = parseFloat($(id).value) * (per || 1); return v >= lo && v <= hi ? v : undefined; };
      profile = Object.assign({}, profile, { name: $('pName').value.trim().slice(0, 40), age: num('pAge', 13, 100), sex: $('pSex').value, weight: num('pWeight', 30, 250, imperial() ? 1 / 2.20462 : 1), height: num('pHeight', 120, 230, imperial() ? 2.54 : 1), hrMax: num('pMax', 120, 220), fat: num('pFat', 3, 60), sleepNeed: num('pNeed', 5, 11) });
      if (!profile.age) { $('youMsg').textContent = 'Please enter an age between 13 and 100.'; return; }
      write(PROFILE, profile); show('today'); refresh();
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target.id === 'whoopFile') {
      const fl = e.target.files; if (!fl || !fl.length || !WH()) return;
      whoopMsg = 'Reading ' + fl.length + (fl.length === 1 ? ' file' : ' files') + '...'; render();
      WH().importFiles(fl).then((r) => {
        whoopMsg = 'Imported: ' + r.added + ' new, ' + r.changed + ' updated, ' + r.same + ' already here. ' + r.tables.map((t) => esc(t.name) + ' ' + t.rows).join(', ') + '.' + (r.notes.length ? ' ' + r.notes.map(esc).join(' ') : '');
      }).catch((err) => { whoopMsg = 'Not imported: ' + esc(err && err.message || 'unknown error'); }).finally(() => { render(); });
      return;
    }
    if (e.target.id === 'mPick') { metric = e.target.value; spanBack = 0; e.target.blur(); return render(); }
    if (e.target.id === 'hPick') { habit = e.target.value; e.target.blur(); return render(); }
    if (e.target.id !== 'wakeGoal' && e.target.id !== 'aim') return;
    profile.wakeGoal = $('wakeGoal').value || undefined; profile.aim = Number($('aim').value); write(PROFILE, profile);
    e.target.blur(); render();
  });
  setInterval(() => {
    const c = $('actClock'), a = c && read(RUN, null); if (a) c.textContent = elapsed(a);
    const p = $('bPhase'); if (!p) return;
    const al = breathe.kind === 'alert', len = al ? 120 : 180, cyc = al ? 6 : 10.9, up = al ? 4 : 5.45, t = (Date.now() - breathe.start) / 1000, left = Math.max(0, len - Math.floor(t));
    p.textContent = left ? (t % cyc < up ? 'Breathe in' : 'Breathe out') : 'Done. Nice work'; $('bLeft').textContent = Math.floor(left / 60) + ':' + pad(left % 60) + ' left';
    if (!left) document.querySelector('.breath i').style.animation = 'none';
  }, 250);

  // ---------- staying up to date ----------
  let hadSeen = null; window.addEventListener('strap:whoop', () => { if (sample) return; const v = [hrSeen(), JSON.stringify(stageUsual())].join(); if (v !== hadSeen) { hadSeen = v; refresh(); } render(); });
  window.addEventListener('strap:data', (e) => {
    if (sample) return;
    const d = e.detail || {}, now = S.dayKey(Date.now()), keys = [];
    let k = S.dayKey(d.from || Date.now() - 86400000);
    const end = S.addDays(S.dayKey(d.to || Date.now()), 1); // an evening belongs to the next day's sleep
    if (k < S.addDays(now, -HISTORY)) k = S.addDays(now, -HISTORY);
    for (; k <= end && k <= now; k = S.addDays(k, 1)) keys.push(k);
    refresh(keys);
  });
  let lastHr = ''; const beat = []; // the last five minutes: [time, bpm]
  const ZONE = [['Below zone 1', '#8d969b'], ['Zone 1', '#b9c5cd'], ['Zone 2', '#3d9bd0'], ['Zone 3', '#46b98a'], ['Zone 4', '#ff9f4a'], ['Zone 5', '#f0592b']];
  function liveLine() {
    const v = parseInt(lastHr, 10), d = dayOf(today), top = d && d.hrMax, x = v && top && d.rest != null ? (v - d.rest) / (top - d.rest) : null, y = byMax() && v ? v / top : x, z = x == null ? null : ZONE[y < (byMax() ? 0.5 : 0.4) ? 0 : y < 0.6 ? 1 : Math.min(5, Math.floor(y * 10 + 1e-9) - 4)];
    document.querySelectorAll('.liveZ').forEach((el) => { el.textContent = z ? z[0] : ''; el.style.color = z ? z[1] : ''; });
    const now = Date.now(), l = beat.filter((q) => now - q[0] < 3e5); if (l.length < 2) return;
    const lo = Math.min(...l.map((q) => q[1])) - 4, hi = Math.max(...l.map((q) => q[1])) + 4, X = (t) => (300 * (t - l[0][0])) / Math.max(3e4, now - l[0][0]), p = l.map((q, i) => (i ? 'L' : 'M') + X(q[0]).toFixed(1) + ' ' + (54 - (52 * (q[1] - lo)) / (hi - lo)).toFixed(1)).join('');
    document.querySelectorAll('.liveL').forEach((el) => { el.innerHTML = '<path d="' + p + '" fill="none" stroke="' + (z ? z[1] : COL.line) + '" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>'; });
  }
  new MutationObserver(() => { const v = $('hr').textContent; if (!sample && v !== lastHr) { lastHr = v; document.querySelectorAll('.liveHr').forEach((el) => { el.textContent = v; }); }
    if (!sample && /^\d+$/.test(v)) { beat.push([Date.now(), Number(v)]); if (beat.length > 600) beat.shift(); liveLine(); } }).observe($('hr'), { childList: true, characterData: true, subtree: true });
  new MutationObserver(() => { if (tab === 'today' || tab === 'health' || tab === 'monitor') render(); }).observe($('liveBox'), { attributes: true, attributeFilter: ['class'] });
  const bat = () => { const m = /^(\d+)%/.exec($('bat').textContent); $('batTop').textContent = m ? m[1] + '%' : ''; };
  new MutationObserver(bat).observe($('bat'), { childList: true, characterData: true, subtree: true });
  setInterval(() => {
    const now = liveDay();
    if (now !== today) { if (view === today) view = now; refresh(); }
  }, 60000);
  // The band button shows only an icon and a dot, so its words go on their own line.
  const line = Object.assign(document.createElement('button'), { id: 'bandLine' }); line.dataset.tab = 'band'; $('top').before(line);
  const say = () => { const t = $('status').textContent, plain = t === 'Not connected' || t === 'Live' || (document.body.dataset.band === 'finding' && !/sync/i.test(t) && !$('status').classList.contains('err')); line.textContent = plain ? '' : t; };
  window.addEventListener('strap:link', () => { say(); if (tab === 'today') render(); });
  document.addEventListener('touchstart', () => {}, { passive: true }); // without this, iPhones never show the pressed state
  new MutationObserver(say).observe($('status'), { childList: true, characterData: true, subtree: true }); say();
  setInterval(() => { syncJournal(); syncSettings(); }, 300000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !sample) refresh(); });

  if (LOG) LOG.init({ S, read, write, card, ic, dayNav, dateOf, RUN, actsOf, saveActs, answer, dayOf, actNow, show, render, store, journalAll: () => (sample ? sample.journal : journal), sample: () => !!sample, view: () => view, today: () => today, days: () => days, openAct: (key, start, name) => { view = key; actOpen = String(start); show(name); } });
  document.body.classList.add('app');
  const demo = /^#(sample|first)$/.test(location.hash);
  if (!demo) fromCache();
  show(location.hash === '#band' ? 'band' : /^#whoop(link)?$/.test(location.hash) ? 'whoop' : 'today');
  if (demo) setSample(true, location.hash === '#first'); else setTimeout(() => refresh(), 0);
  loadJournal().then(syncJournal).then(syncSettings);
})();
