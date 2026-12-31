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

