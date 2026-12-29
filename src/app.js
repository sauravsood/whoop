// app.js: every screen except the Band page.
// Reads window.StrapData.range(from, to) and never touches the band link.
(function () {
  'use strict';
  const S = window.StrapScores, $ = (id) => document.getElementById(id);
  const MIN = 60000, HISTORY = 60;
  const COL = { good: '#0aac23', mid: '#fbb315', low: '#dc3c3d', strain: '#338ced', sleep: '#e24d8b', plain: '#8b96a6' };
  const WORD = { good: 'Good', mid: 'Fair', low: 'Low' };
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const PROFILE = 'strap.profile.v1', JOURNAL = 'strap.journal.v1', CACHE = 'strap.days.v1', ITEMS = 'strap.journal.items.v1', RUN = 'strap.activity.now.v1';
  const SPORTS = ['Walk', 'Run', 'Cycling', 'Strength', 'Yoga', 'Swimming', 'Football', 'Cricket', 'Badminton', 'Tennis', 'Hiking', 'Dance', 'Other'];

  // ---------- data ----------
  let profile = read(PROFILE, {}), journal = read(JOURNAL, {}), sample = null;
  let tab = 'today', view = S.dayKey(Date.now()), today = view, days = [], loading = true, span = 14;
  // The band-sync code owns storage; without it there is simply no data.
  const store = () => window.StrapData || { range: async () => ({ hr: [], rr: [] }), extent: async () => null };
  const fixOf = (key) => { const j = (sample ? sample.journal : journal)[key]; return j && j.answers && j.answers._sleep; };
  const actsOf = (key) => { const j = (sample ? sample.journal : journal)[key]; return (j && j.answers && j.answers._acts) || []; };
  // Days are worked out once and kept; only days with new data are redone.
  let running = null, again = null;
  function refresh(keys) {
    if (running) { again = (again || []).concat(keys || []); return running; }
    running = (async () => {
      const tag = [S.VERSION, profile.age, profile.hrMax].join('|');
      let c = sample ? sample.cache : read(CACHE, {});
      if (c.tag !== tag) c = { tag, days: {} };
      today = S.dayKey(Date.now());
      const redo = new Set(keys || []), keep = {}, none = { hr: [], rr: [] };
      const has = sample ? null : await store().extent();
      for (let i = HISTORY; i >= 0; i--) {
        const key = S.addDays(today, -i);
        const settled = c.days[key] && !redo.has(key) && i > 0 && c.days[key].at > S.dayWindow(key).to;
        if (settled) { keep[key] = c.days[key]; continue; }
        const w = S.dayWindow(key);
        try {
          const data = sample ? (sample.days[key] ? sample.days[key]() : { hr: [], rr: [] }) : has && has.from < w.to && has.to >= w.from ? await store().range(w.from, w.to) : none;
          if (sample && key === today) data.hr = data.hr.filter((x) => x[0] < Date.now());
          keep[key] = Object.assign(S.analyzeDay(key, data, profileNow(), fixOf(key), actsOf(key)), { at: Date.now() });
        } catch (e) { console.error('day ' + key, e); if (c.days[key]) keep[key] = c.days[key]; }
        if (i % 10 === 0) await new Promise((r) => setTimeout(r, 0));
      }
      c.days = keep;
      if (sample) sample.cache = c; else write(CACHE, c);
      days = S.finalize(Object.keys(keep).sort().map((k) => keep[k]), profileNow());
      loading = false; render();
    })().finally(() => { running = null; if (again) { const k = again; again = null; refresh(k); } });
    return running;
  }
  const at = (key, hhmm) => { const p = hhmm.split(':').map(Number), d = new Date(S.dayStart(key)); d.setHours(p[0], p[1]); return d.getTime(); };
  const profileNow = () => (sample ? { age: 40, sex: 'm', weight: 75 } : profile);
  const dayOf = (key) => days.find((d) => d.day === key) || { day: key, hrMin: 0, vitals: {}, need: { total: 456, base: 456, debt: 0, extra: 0 } };
  function redoFrom(key) { const k = [key]; if (key < today) k.push(S.addDays(key, 1)); return refresh(k); }

  // ---------- formatting ----------
  const n0 = (v) => (v == null || isNaN(v) ? '--' : String(Math.round(v)));
  const n1 = (v) => (v == null || isNaN(v) ? '--' : v.toFixed(1));
  const hm = (m) => (m == null ? '--' : Math.floor(Math.round(m) / 60) + 'h ' + pad(Math.round(m) % 60) + 'm');
  const pad = (n) => String(n).padStart(2, '0');
  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dateOf = (key, o) => new Date(S.dayStart(key) + 12 * 60 * MIN).toLocaleDateString(undefined, o || { weekday: 'short', day: 'numeric', month: 'short' });
  const dayName = (key) => (key === today ? 'Today' : key === S.addDays(today, -1) ? 'Yesterday' : dateOf(key));

  // ---------- pieces ----------
  function arc(frac, color) { // half dial
    const len = Math.PI * 42, f = frac == null ? 0 : Math.max(0.015, Math.min(1, frac));
    const p = 'M8 52 A42 42 0 0 1 92 52';
    return '<svg viewBox="0 0 100 58" aria-hidden="true"><path d="' + p + '" fill="none" stroke="#262d38" stroke-width="8" stroke-linecap="round"/>' +
      (frac == null ? '' : '<path d="' + p + '" fill="none" stroke="' + color + '" stroke-width="8" stroke-linecap="round" stroke-dasharray="' + (len * f) + ' 400"/>') + '</svg>';
  }
  const big = (frac, color, text, label) => '<section class="card big"><div>' + arc(frac, color) + '</div><div class="n">' + text + '</div><div class="l">' + label + '</div></section>';
  const tile = (label, value, unit, sub) => '<div class="tile"><span>' + label + '</span><b>' + value + (unit && value !== '--' ? '<small>' + unit + '</small>' : '') + '</b>' + (sub ? '<span>' + sub + '</span>' : '') + '</div>';
  const card = (title, body) => '<section class="card">' + (title ? '<h2>' + title + '</h2>' : '') + body + '</section>';
  const charts = [];
  // type 'line' or 'bar'; pts: [{ v, label, tip, color }]; one series each
  function chart(o) {
    const id = charts.push(o) - 1;
    const W = 340, H = 130, L = 30, B = 18, n = o.pts.length, vals = o.pts.map((p) => p.v).filter((v) => v != null);
    if (!vals.length) return '<div class="sub">' + (o.empty || 'No data for this period.') + '</div>';
    const lo = o.lo != null ? o.lo : Math.floor((Math.min.apply(null, vals) - 3) / 5) * 5, hi = o.hi != null ? o.hi : Math.ceil((Math.max.apply(null, vals) + 3) / 5) * 5;
    const x = (i) => L + ((W - L) * (i + 0.5)) / n, y = (v) => (H - B) * (1 - (v - lo) / (hi - lo)) + 4;
    let g = '';
    [lo, (lo + hi) / 2, hi].forEach((v) => { g += '<line x1="' + L + '" x2="' + W + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#232a35"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + (hi - lo < 6 ? Math.round(v * 10) / 10 : Math.round(v)) + '</text>'; });
    if (o.type === 'bar') {
      const w = Math.min(24, ((W - L) / n) - 2);
      o.pts.forEach((p, i) => {
        if (p.v == null) return;
        const h = Math.max(2, y(lo) - y(p.v)), r = Math.min(4, w / 2, h), l = x(i) - w / 2, b = y(lo);
        g += '<path d="M' + l + ' ' + b + 'v' + (r - h) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'h' + (w - 2 * r) + 'q' + r + ' 0 ' + r + ' ' + r + 'v' + (h - r) + 'z" fill="' + (p.color || o.color) + '"/>';
      });
    } else {
      let d = '', on = false;
      o.pts.forEach((p, i) => {
        if (p.v == null) { on = false; return; }
        d += (on ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.v).toFixed(1); on = true;
        const alone = (!i || o.pts[i - 1].v == null) && (i === n - 1 || o.pts[i + 1].v == null);
        if (alone || n <= 31) g += '<circle cx="' + x(i) + '" cy="' + y(p.v) + '" r="' + (n <= 31 ? 3.5 : 2) + '" fill="' + o.color + '"/>';
      });
      g += '<path d="' + d + '" fill="none" stroke="' + o.color + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
    }
    (o.ticks || []).forEach((t) => { g += '<text x="' + x(t[0]) + '" y="' + (H + 2) + '" text-anchor="' + (t[0] < n * 0.1 ? 'start' : t[0] > n * 0.9 ? 'end' : 'middle') + '">' + esc(t[1]) + '</text>'; });
    return '<div class="chart" data-c="' + id + '" role="img" aria-label="' + esc(o.name) + '"><svg viewBox="0 0 ' + W + ' ' + (H + 6) + '">' + g + '<line class="x" y1="4" y2="' + (H - B + 4) + '" stroke="#e9eef5" stroke-width="1" visibility="hidden"/></svg><div class="tip" hidden></div></div>';
  }
  document.addEventListener('pointermove', touch); document.addEventListener('pointerdown', touch);
  function touch(e) {
    const el = e.target.closest && e.target.closest('.chart');
    document.querySelectorAll('.chart').forEach((c) => { if (c !== el) { c.querySelector('.tip').hidden = true; c.querySelector('.x').setAttribute('visibility', 'hidden'); } });
    if (!el) return;
    const o = charts[el.dataset.c], b = el.getBoundingClientRect(), n = o.pts.length, L = 30, W = 340;
    const px = ((e.clientX - b.left) / b.width) * W, i = Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L)) * n - 0.5)));
    const p = o.pts[i], tip = el.querySelector('.tip'), x = L + ((W - L) * (i + 0.5)) / n, line = el.querySelector('.x');
    tip.textContent = p.label + ': ' + (p.v == null ? 'no data' : p.tip || n0(p.v)); tip.hidden = false;
    tip.style.left = Math.max(18, Math.min(82, (x / W) * 100)) + '%';
    line.setAttribute('x1', x); line.setAttribute('x2', x); line.setAttribute('visibility', 'visible');
  }
  const dayCurve = (d) => chart({ name: 'Heart rate through the day', type: 'line', color: COL.strain, empty: 'No heart rate recorded on this day.',
    pts: Array.from({ length: 288 }, (_, i) => ({ v: d.curve ? d.curve[i] : null, label: clock(S.dayStart(d.day) + i * 5 * MIN), tip: (d.curve && d.curve[i]) + ' bpm' })),
    ticks: [0, 6, 12, 18].map((h) => [h * 12, clock(S.dayStart(d.day) + h * 60 * MIN)]) });
  const dayNav = () => '<div class="daynav"><button data-go="-1" aria-label="Previous day"' + (view <= S.addDays(today, -HISTORY) ? ' disabled' : '') + '>‹</button><b>' + dayName(view) + '</b><button data-go="1" aria-label="Next day"' + (view >= today ? ' disabled' : '') + '>›</button></div>';
  const needProfile = () => (!sample && !profile.age ? card('Set up your scores', '<div class="sub" style="margin:0 0 10px">Strain and calories need your age. This stays on this phone.</div><button class="primary" data-tab="you">Add my details</button>') : '');

  // ---------- why a number is missing ----------
  function whyRecovery(d) {
    const s = d.sleep;
    if (d.recovery != null) return d.calibrating ? 'Still learning you: ' + d.nights + ' of 14 nights' : 'Compared with your last ' + d.nights + ' nights';
    if (!s) return 'Needs a night of heart rate from the band';
    if (s.lnrmssd == null || s.rhr == null) return 'Not enough clean heartbeats that night';
    return 'Learning your normal: ' + d.nights + ' of 4 earlier nights recorded';
  }
  function whySleep(d) {
    const s = d.sleep;
    if (!s) return 'No night recorded';
    if (s.asleep == null) return 'The recording has gaps, so time asleep is unknown';
    return hm(s.asleep) + ' of ' + hm(d.need.total) + ' needed';
  }
  function whyStrain(d) {
    if (d.strain != null) return d.partial ? 'Part of the day: ' + hm(d.hrMin) + ' recorded' : hm(d.hrMin) + ' of heart rate recorded';
    return d.hrMin && !profileNow().age ? 'Needs your age' : 'No heart rate recorded';
  }

  // ---------- screens ----------
  const screens = {
    today() {
      const d = dayOf(view), v = d.vitals || {}, s = d.sleep || {}, now = view === today;
      const dial = (to, frac, color, text, label) => '<button class="dial" data-tab="' + to + '">' + arc(frac, color) + '<div class="n">' + text + '</div><div class="l">' + label + '</div></button>';
      const live = !sample && !$('liveBox').classList.contains('hidden'), any = days.some((x) => x.hrMin > 0), n = S.streak(days, today);
      let h = dayNav() + (now && n > 1 ? '<p class="streak">' + n + ' days in a row recorded</p>' : '');
      h += card('', '<div class="dials">' +
        dial('sleep', d.sleepPct == null ? null : d.sleepPct / 100, COL.sleep, d.sleepPct == null ? '--' : d.sleepPct + '%', 'Sleep') +
        dial('recovery', d.recovery == null ? null : d.recovery / 100, COL[d.band], d.recovery == null ? '--' : d.recovery + '%', 'Recovery' + (d.band ? ' · ' + WORD[d.band] : '')) +
        dial('strain', d.strain == null ? null : d.strain / 21, COL.strain, n1(d.strain), 'Strain' + (d.partial ? ' (part)' : '')) + '</div>' +
        '<p class="note">' + (loading ? 'Working out your days…' : whyRecovery(d) + '.') + '</p>');
      if (now && !sample) h += running1() || (live
        ? card('', '<div class="split"><span>Live heart rate</span><b><span class="liveHr">' + esc($('hr').textContent) + '</span> bpm</b></div>')
        : card('', '<button class="primary" id="goConnect">Connect band</button>' + (any ? '' : '<div class="row"><button class="ghost" id="goSample">See it with sample data</button></div>')));
      h += needProfile();
      // the day in order: sleep, naps, activities
      const list = [];
      if (d.sleep) list.push({ t: d.sleep.bed, name: 'Sleep', sub: clock(d.sleep.bed) + ' to ' + clock(d.sleep.wake), val: hm(s.asleep), tab: 'sleep' });
      (d.naps || []).forEach((x) => list.push({ t: x.start, name: 'Nap', sub: clock(x.start) + ' to ' + clock(x.end), val: hm((x.end - x.start) / MIN), tab: 'sleep' }));
      (d.workouts || []).forEach((a) => list.push(actRow(a)));
      h += card('Your day', (list.length ? list.sort((a, b) => a.t - b.t).map(item).join('') : '<div class="sub" style="margin:0">Sleep and activities show up here.</div>') + (sample ? '' : '<div class="row"><button class="ghost" id="' + (now ? 'plus2' : 'logAct') + '">' + (now ? 'Start or log an activity' : 'Log an activity') + '</button></div>'));
      if (now) h += card('Your plan', item({ name: 'Strain target', sub: d.target ? 'Fits a recovery of ' + d.recovery + '%' : 'Needs a recovery score', val: d.target ? n1(d.target.lo) + ' to ' + n1(d.target.hi) : '--', tab: 'strain' }) +
        item({ name: 'Tonight\'s sleep', sub: bedtime(d) ? 'In bed by ' + bedtime(d) : 'Set your wake time to get a bedtime', val: d.tonight ? hm(d.tonight.total) : '--', tab: 'planner' }));
      h += '<h2 class="out">Your numbers</h2><div class="tiles">' + tile('HRV (asleep)', n0(s.hrv), 'ms', range(v.hrv, n0)) + tile('Resting heart rate', n0(s.rhr), 'bpm', range(v.rhr, n0)) +
        tile('Breathing rate', n1(s.resp), '/min', range(v.resp, n1)) + tile('Time asleep', hm(s.asleep), '', '') +
        tile('Active calories', n0(d.kcal), 'kcal', d.kcal == null ? 'Needs age and weight' : 'Rough estimate') + tile('Steps', d.steps != null ? d.steps.toLocaleString() : '--', '', d.steps != null ? 'From the band' : 'Needs the band\'s history') + '</div>';
      h += card('Stress today', stressBody(d) + '<div class="row"><button class="ghost" data-tab="stress">Open stress monitor</button></div>') + card('Heart rate', dayCurve(d));
      return h + '<p class="note">All scores are estimates from published methods, not WHOOP\'s own scores, and not medical advice.</p>';
    },
    health() {
      const d = dayOf(view), v = d.vitals || {};
      const row = (name, k, f, unit) => {
        const x = v[k];
        if (!x) return '<div class="line"><div><span>' + name + '</span><span>--</span></div><em>No reading for this night</em></div>';
        const lo = x.lo, hi = x.hi, pos = lo == null ? null : Math.max(2, Math.min(98, 50 + ((x.value - (lo + hi) / 2) / (hi - lo)) * 50));
        return '<div class="line"><div><span>' + name + '</span><span><b>' + f(x.value) + '</b> ' + unit + '</span></div>' + (pos == null ? '<em>Usual range shows after 4 nights</em>'
          : '<div class="rng"><i></i><u style="left:' + pos + '%"></u></div><div><em>' + (x.ok ? '✓ In your usual range' : x.value > hi ? '▲ Above usual' : '▼ Below usual') + '</em><em>' + f(lo) + ' to ' + f(hi) + '</em></div>') + '</div>';
      };
      let h = dayNav() + card('Health monitor', row('HRV', 'hrv', n0, 'ms') + row('Resting heart rate', 'rhr', n0, 'bpm') + row('Breathing rate', 'resp', n1, '/min') + row('Skin temperature', 'temp', n1, '°C') +
        '<div class="line"><div><span>Blood oxygen</span><span>--</span></div><em>The band\'s raw reading can\'t be turned into a trustworthy percentage</em></div>');
      h += card('Stress monitor', stressBody(d) + '<div class="row"><button class="ghost" data-tab="stress">Open stress monitor</button></div>');
      const w = S.week(days, view), z = w.now.zones, easy = z[0] + z[1] + z[2], hard = z[3] + z[4], l = (n, val, sub) => '<div class="line"><div><span>' + n + '</span><b>' + val + '</b></div><em>' + sub + '</em></div>';
      h += card('Long-term health', l('Sleep per night', w.now.asleep ? hm(w.now.asleep.v) : '--', 'Adults are advised to get 7 hours or more') + l('Bedtime variation', d.regular == null ? '--' : '±' + d.regular + ' min', 'Smaller is steadier') +
        l('Moderate activity this week', hm(easy), 'Heart rate zones 1 to 3. Health bodies advise 150 to 300 minutes') + l('Hard activity this week', hm(hard), 'Zones 4 and 5. 75 to 150 minutes can replace the moderate time') +
        l('Steps per day', w.now.steps ? Math.round(w.now.steps.v).toLocaleString() : '--', w.now.steps ? 'From the band' : 'Needs the band\'s history') + l('Resting heart rate', n0(d.restKnown ? d.rest : null), 'Your 14-day middle value') +
        l('Fitness (VO₂ max)', n0(d.vo2), 'Rough: this method was made for trained men and often reads high') + '<p class="note">There is no "body age" here. No published formula turns these numbers into an honest one.</p>');
      return h;
    },
    stress() {
      const d = dayOf(view), x = d.stress;
      return dayNav() + big(x ? x.avg / 3 : null, COL.strain, x ? n1(x.avg) + '<small> / 3</small>' : '--', x ? stressWord(x.avg) + ' on average. Latest: ' + n1(x.last) : stressWhy(d)) +
        (x ? '<div class="tiles">' + tile('Time in high stress', hm(x.high), '', '2.0 and above') + tile('Readings with HRV', Math.round(x.hrvShare * 100) + '%', '', 'The rest use heart rate only') + '</div>' : '') +
        card('Through the day', stressBody(d)) + card('Calm down', '<div class="sub" style="margin:0 0 10px">Three minutes of slow breathing, about 5.5 breaths a minute.</div><button class="ghost" data-tab="breathe">Start breathing</button>') +
        card('How it works', '<div class="sub" style="margin:0">Your heart rate and HRV are compared with your own ordinary waking hours from the last 14 days. 1.5 is a usual moment for you. Sleep, walking and exercise are left out. Coffee, heat or illness can raise it too.</div>');
    },
    breathe() {
      return card('Slow breathing', '<div class="breath"><i></i></div><div class="big"><div class="l" id="bPhase">Breathe in</div><div class="l" id="bLeft">3:00 left</div></div><div class="split" style="margin:14px 0"><span>Heart rate</span><b><span class="liveHr">' + (sample ? '--' : esc($('hr').textContent)) + '</span> bpm</b></div><button class="ghost" data-tab="stress">Finish</button>');
    },
    planner() {
      const d = dayOf(today), t = d.tonight, bt = bedtime(d), l = (n, m) => '<div class="line"><div><span>' + n + '</span><span>' + m + '</span></div></div>';
      return '<section class="card big"><div class="n" style="margin:6px 0 0;max-width:none">' + (bt || '--') + '</div><div class="l">' + (bt ? 'Be in bed by this time tonight' : 'Pick a wake time below') + '</div></section>' +
        card('Wake up at', '<div class="fields"><label>Time<input type="time" id="wakeGoal" value="' + esc(wakeGoal() || '') + '"' + (sample ? ' disabled' : '') + '></label><label>Aim for<select id="aim"' + (sample ? ' disabled' : '') + '>' + [[100, 'All I need'], [85, 'Enough (85%)'], [70, 'Get by (70%)']].map((o) => '<option value="' + o[0] + '"' + ((profile.aim || 100) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label></div>') +
        card('Sleep needed tonight', l('Your usual need', hm(t.base)) + l('Sleep debt', '+' + hm(t.debt)) + l('Today\'s strain', '+' + hm(t.extra)) + l('Naps today', t.nap ? '−' + hm(t.nap) : hm(0)) + l('<b>Total</b>', '<b>' + hm(t.total) + '</b>')) +
        '<p class="note">Adds 15 minutes for falling asleep. The band\'s buzzing alarm isn\'t available here.</p>';
    },
    plus() {
      const a = read(RUN, null);
      return a ? running1() : card('Start an activity', '<div class="sports">' + SPORTS.map((x) => '<button class="ghost" data-start="' + x + '">' + x + '</button>').join('') + '</div><p class="note">Keep this page open and the band connected to record heart rate.</p>') +
        card('Or', '<button class="ghost" id="logAct">Log a past activity</button><div class="row"><button class="ghost" data-tab="journal">Fill in the journal</button></div><div class="row"><button class="ghost" data-tab="breathe">Slow breathing</button></div>');
    },
    log() {
      return dayNav() + card('Log a past activity', '<div class="fields"><label>Activity<select id="aType">' + SPORTS.map((x) => '<option>' + x + '</option>').join('') + '</select></label><span></span><label>Started<input type="time" id="aFrom"></label><label>Ended<input type="time" id="aTo"></label></div><div class="row"><button class="primary" id="saveAct">Save activity</button></div><p class="note" id="actMsg">Strain is worked out if heart rate was recorded then.</p>');
    },
    activity() {
      const d = dayOf(view), a = (d.workouts || []).find((x) => String(x.start) === String(actOpen));
      if (!a) return card('', '<div class="sub" style="margin:0">This activity isn\'t here any more.</div>');
      const i0 = Math.max(0, Math.floor((a.start - S.dayStart(view)) / (5 * MIN)) - 1), i1 = Math.min(288, Math.ceil((a.end - S.dayStart(view)) / (5 * MIN)) + 1);
      return '<div class="daynav"><button data-tab="today" aria-label="Back">‹</button><b>' + esc(a.type || 'Activity found') + '</b><span style="width:44px"></span></div>' +
        big(a.strain == null ? null : a.strain / 21, COL.strain, n1(a.strain), a.strain == null ? (a.secs ? 'Strain needs your age' : 'No heart rate was recorded') : 'Activity strain') +
        '<div class="tiles">' + tile('Time', hm((a.end - a.start) / MIN), '', clock(a.start) + ' to ' + clock(a.end)) + tile('Calories', n0(a.kcal), 'kcal') + tile('Average heart rate', n0(a.avg), 'bpm') + tile('Highest heart rate', n0(a.max), 'bpm') + '</div>' +
        card('Heart rate', chart({ name: 'Heart rate during the activity', type: 'line', color: COL.strain, empty: 'No heart rate recorded.', pts: (d.curve || []).slice(i0, i1).map((v, i) => ({ v, label: clock(S.dayStart(view) + (i0 + i) * 5 * MIN), tip: v + ' bpm' })), ticks: [[0, clock(a.start)], [i1 - i0 - 1, clock(a.end)]] })) + (a.zones ? zoneCard(a.zones) : '') +
        (sample ? '' : a.id ? '<button class="ghost" id="delAct">Delete this activity</button>' : card('What was it?', '<div class="sports">' + SPORTS.map((x) => '<button class="ghost" data-name="' + x + '">' + x + '</button>').join('') + '</div>'));
    },
    recovery() {
      const d = dayOf(view), s = d.sleep || {};
      let h = dayNav() + big(d.recovery == null ? null : d.recovery / 100, COL[d.band], d.recovery == null ? '--' : d.recovery + '<small>%</small>', (d.band ? '<b>' + WORD[d.band] + '</b>. ' : '') + whyRecovery(d)) + trustNote(d);
      if (d.z) {
        const row = (name, z, val, usual) => '<div class="line"><div><span>' + name + ' <em>' + val + '</em></span><span>' + (z > 0.3 ? '▲ helping' : z < -0.3 ? '▼ holding back' : 'about usual') + '</span></div>' + '<em>' + usual + '</em>' + '</div>';
        h += card('What drove it', row('HRV', d.z.hrv, n0(s.hrv) + ' ms', 'Your usual: ' + n0(Math.exp(d.base.hrv.mean)) + ' ms') + row('Resting heart rate', d.z.rhr, n0(s.rhr) + ' bpm', 'Your usual: ' + n0(d.base.rhr.mean) + ' bpm') +
          (d.z.sleep != null ? row('Sleep', d.z.sleep, hm(s.asleep), hm(d.need.total) + ' needed') : ''));
      }
      h += card('Last 14 days', trend('recovery', 14));
      return h + card('How it works', '<div class="sub" style="margin:0">HRV counts for 55%, resting heart rate for 25% and sleep for 20%. HRV and resting heart rate are compared with your own last 30 days, so 50% is a normal day for you. Good is 67 and up, low is under 34.</div>');
    },
    sleep() {
      const d = dayOf(view), s = d.sleep;
      let h = dayNav() + big(d.sleepPct == null ? null : d.sleepPct / 100, COL.sleep, d.sleepPct == null ? '--' : d.sleepPct + '<small>%</small>', whySleep(d)) + trustNote(d);
      const t = (x) => { const e = new Date(x); return pad(e.getHours()) + ':' + pad(e.getMinutes()); };
      if (s) {
        h += '<div class="tiles">' + tile('In bed', hm((s.wake - s.bed) / MIN), '', clock(s.bed) + ' to ' + clock(s.wake)) + tile('Asleep', hm(s.asleep), '', Math.round(s.coverage * 100) + '% of the night recorded') +
          tile('Sleep efficiency', n0(d.efficiency), '%', 'Asleep out of time in bed') + tile('Bedtime variation', d.regular == null ? '--' : '±' + d.regular, 'min', d.regular == null ? 'After 4 nights' : 'Last week') + '</div>';
        h += card('Heart rate while asleep', chart({ name: 'Heart rate while asleep', type: 'line', color: COL.sleep, pts: s.curve.map((v, i) => ({ v, label: clock(s.bed + i * 5 * MIN), tip: v + ' bpm' })), ticks: [[0, clock(s.bed)], [s.curve.length - 1, clock(s.wake)]] }));
      }
      if (!sample) {
        const how = s ? { hr: 'Worked out from heart rate alone, so please check the times.', band: 'Taken from the band\'s own sleep tracking.', you: 'Using the times you set.' }[s.how] : fixOf(view) ? 'You said you didn\'t sleep in this period.' : 'If you slept, you can add the times.';
        h += card('Bed and wake times', '<div class="sub" style="margin:0 0 10px">' + how + '</div><div class="fields"><label>Fell asleep<input type="time" id="bedAt" value="' + (s ? t(s.bed) : '') + '"></label><label>Woke up<input type="time" id="wakeAt" value="' + (s ? t(s.wake) : '') + '"></label></div><div class="row"><button class="ghost" id="saveSleep">Save times</button>' + (fixOf(view) ? '<button class="ghost" id="autoSleep">Use automatic</button>' : s ? '<button class="ghost" id="noSleep">Not a sleep</button>' : '') + '</div>');
      }
      const need = (l, m) => '<div class="line"><div><span>' + l + '</span><span>' + hm(m) + '</span></div></div>';
      h += card('Sleep you needed', need('Your usual need', d.need.base) + need('Sleep debt from the last week', d.need.debt) + need('Yesterday\'s strain', d.need.extra) + (d.need.nap ? need('Nap yesterday, taken off', d.need.nap) : '') + need('<b>Total</b>', d.need.total));
      h += card('Last 14 days', trend('asleep', 14));
      if ((d.naps || []).length) h += card('Naps', d.naps.map((x) => item({ name: clock(x.start) + ' to ' + clock(x.end), sub: '', val: hm((x.end - x.start) / MIN) })).join(''));
      h += '<button class="ghost" data-tab="planner">Plan tonight\'s sleep</button>';
      return h + '<p class="note">Light, deep and REM sleep aren\'t shown. This data can\'t separate them reliably.</p>';
    },
    strain() {
      const d = dayOf(view), z = d.zones;
      let h = dayNav() + big(d.strain == null ? null : d.strain / 21, COL.strain, n1(d.strain) + (d.strain == null ? '' : '<small> / 21</small>'), whyStrain(d) + (d.target ? '<br>Target today: ' + n1(d.target.lo) + ' to ' + n1(d.target.hi) : '')) + needProfile();
      h += '<div class="tiles">' + tile('Active calories', n0(d.kcal), 'kcal', 'Rough, often high') + tile('Active time', d.active == null ? '--' : hm(d.active)) + tile('Highest heart rate', n0(d.max), 'bpm') + tile('Your max', n0(d.hrMax), 'bpm', profileNow().hrMax ? 'You set this' : d.hrMax ? 'From your age or your peak' : '') + '</div>';
      h += card('Heart rate', dayCurve(d));
      if (d.workouts && d.workouts.length) h += card('Activities', d.workouts.map((a) => item(actRow(a))).join(''));
      if (z) h += zoneCard(z);
      h += card('Last 14 days', trend('strain', 14));
      return h + card('How it works', '<div class="sub" style="margin:0">Strain adds up time with a raised heart rate, and harder minutes count for much more. It runs from 0 to 21 and gets harder to raise as it climbs. A 30 minute easy walk is about 2, and 45 hard minutes about 12. The target is our own guide: higher recovery, higher target. Days run from midnight to midnight.</div>');
    },
    trends() {
      let h = '<div class="seg" style="margin-bottom:12px">' + [7, 14, 30, 60].map((n) => '<button data-span="' + n + '" aria-pressed="' + (n === span) + '">' + n + ' days</button>').join('') + '</div>';
      const w = S.week(days, today), cmp = (name, k, f, better) => {
        const a = w.now[k], b = w.before[k]; if (!a) return '';
        const df = b ? a.v - b.v : null, flat = df == null || f(Math.abs(df)) === f(0);
        return '<div class="line"><div><span>' + name + '</span><b>' + f(a.v) + '</b></div><em>' + (df == null ? 'No week before to compare' : flat ? 'Same as the week before' : (df > 0 ? '▲ ' : '▼ ') + f(Math.abs(df)) + (better ? (df > 0) === (better > 0) ? ', better' : ', worse' : '') + ' than the week before') + '</em></div>';
      };
      const rows = cmp('Recovery', 'recovery', (v) => n0(v) + '%', 1) + cmp('Strain, full days', 'strain', n1) + cmp('Time asleep', 'asleep', hm, 1) + cmp('HRV', 'hrv', (v) => n0(v) + ' ms', 1) + cmp('Resting heart rate', 'rhr', (v) => n0(v) + ' bpm', -1) + cmp('Stress', 'stress', n1, -1);
      if (rows) h = card('Your last 7 days', rows + '<p class="note">' + w.now.acts + (w.now.acts === 1 ? ' activity' : ' activities') + ' and ' + hm(w.now.zones.reduce((a, b) => a + b, 0)) + ' in heart rate zones.</p>') + h;
      const hasTemp = days.some((d) => d.sleep && d.sleep.temp != null);
      [['recovery', 'Recovery (%)'], ['strain', 'Strain'], ['stress', 'Stress (0 to 3)'], ['asleep', 'Time asleep (hours)'], ['hrv', 'HRV (ms)'], ['rhr', 'Resting heart rate (bpm)'], ['resp', 'Breathing rate (per minute)']].concat(hasTemp ? [['temp', 'Skin temperature (°C)']] : []).forEach(([k, name]) => {
        const v = last(span).map((d) => pick(d, k)).filter((x) => x != null);
        h += card(name, trend(k, span) + (v.length ? '<p class="note">Average ' + METRIC[k].fmt(S.mean(v)) + ' over ' + v.length + (v.length === 1 ? ' day' : ' days') + '</p>' : ''));
      });
      return h + '<section class="card"><details><summary>Show as a table</summary><div class="scroll"><table><tr><th>Day</th><th>Rec</th><th>Strain</th><th>Sleep</th><th>HRV</th><th>RHR</th><th>Breath</th></tr>' +
        last(span).reverse().map((d) => '<tr><td>' + dateOf(d.day, { day: 'numeric', month: 'short' }) + '</td><td>' + n0(d.recovery) + '</td><td>' + n1(d.strain) + '</td><td>' + n1(pick(d, 'asleep')) + '</td><td>' + n0(pick(d, 'hrv')) + '</td><td>' + n0(pick(d, 'rhr')) + '</td><td>' + n1(pick(d, 'resp')) + '</td></tr>').join('') + '</table></div></details></section>';
    },
    journal() {
      const all = sample ? sample.journal : journal, a = (all[view] && all[view].answers) || {};
      let h = dayNav() + card('What happened this day?', items().map((q) => '<div class="q"><span>' + esc(q[1]) + '</span><div class="seg">' + [[1, 'Yes'], [0, 'No']].map((o) => '<button data-q="' + esc(q[0]) + '" data-a="' + o[0] + '" aria-pressed="' + (a[q[0]] != null && !!a[q[0]] === !!o[0]) + '"' + (sample ? ' disabled' : '') + '>' + o[1] + '</button>').join('') + '</div></div>').join('') +
        (sample ? '' : '<div class="row"><input id="addQ" maxlength="40" placeholder="Add your own" aria-label="Add your own question"><button class="ghost" id="addQGo" style="flex:0 0 80px">Add</button></div>'));
      const rows = items().map((q) => [q[1], S.impact(days, all, q[0])]), ready = rows.filter((r) => r[1].diff != null).sort((x, y) => Math.abs(y[1].diff) - Math.abs(x[1].diff));
      h += card('Next-morning recovery', ready.length ? ready.map((r) => '<div class="line"><div><span>' + esc(r[0]) + '</span>' + (r[1].clear ? '<b>' + (r[1].diff > 0 ? '▲ +' : '▼ ') + r[1].diff + ' points</b>' : '<span>No clear difference</span>') + '</div><em>' + r[1].yes + ' days with, ' + r[1].no + ' without</em></div>').join('') + '<p class="note">Differences between days, which may have other causes.</p>'
        : '<div class="sub" style="margin:0">Shows up once an item has 5 "yes" and 5 "no" days, each followed by a recovery score.</div>');
      return h;
    },
    more() {
      const go = (t, n, sub) => item({ name: n, sub, val: '›', tab: t });
      return card('More', go('you', 'Your details', 'Age, weight, max heart rate, sleep need') + go('band', 'Band and backup', 'Connect, sync, export, cloud') + go('journal', 'Journal', 'Habits and what follows them') + go('planner', 'Sleep planner', '') + go('breathe', 'Slow breathing', '')) + (sample ? '' : card('', '<button class="ghost" id="goSample">See the app with sample data</button>')) + '<p class="note">Not affiliated with WHOOP. Scores are estimates and not medical advice.</p>';
    },
    you() {
      const p = profile, f = (id, l, v, x) => '<label>' + l + '<input id="' + id + '" type="number" inputmode="decimal" ' + x + ' value="' + (v || '') + '"></label>';
      return card('Your details', '<div class="fields">' + f('pAge', 'Age', p.age, 'min="13" max="100"') + '<label>Sex (for the formulas)<select id="pSex"><option value="x">Prefer not to say</option><option value="m"' + (p.sex === 'm' ? ' selected' : '') + '>Male</option><option value="f"' + (p.sex === 'f' ? ' selected' : '') + '>Female</option></select></label>' +
        f('pWeight', 'Weight (kg)', p.weight, 'min="30" max="250"') + f('pMax', 'Max heart rate, if known', p.hrMax, 'min="120" max="220"') + f('pNeed', 'Usual sleep need (hours)', p.sleepNeed || 7.6, 'min="5" max="11" step="0.1"') + '</div><div class="row"><button class="primary" id="saveYou">Save</button></div><p class="note" id="youMsg">Saved only on this phone. Weight is used for calories.</p>');
    },
  };
  // ---------- shared by several screens ----------
  const item = (o) => '<button class="item"' + (o.tab ? ' data-tab="' + o.tab + '"' : o.act ? ' data-act="' + o.act + '"' : ' disabled') + '><span><b>' + esc(o.name) + '</b>' + (o.sub ? '<em>' + esc(o.sub) + '</em>' : '') + '</span><b>' + esc(o.val) + '</b></button>';
  const actRow = (a) => ({ t: a.start, name: a.type || 'Activity found', sub: clock(a.start) + ', ' + hm((a.end - a.start) / MIN) + (a.avg ? ', average ' + a.avg + ' bpm' : ''), val: n1(a.strain), act: a.start });
  function zoneCard(z) {
    const names = ['50 to 60%', '60 to 70%', '70 to 80%', '80 to 90%', '90 to 100%'], top = Math.max.apply(null, z.concat(1));
    return card('Time in heart rate zones', z.map((m, i) => '<div class="line"><div><span>Zone ' + (i + 1) + ' <em>' + names[i] + '</em></span><span>' + n0(m) + ' min</span></div><div class="bar"><i style="width:' + (100 * m / top) + '%;background:' + COL.strain + '"></i></div></div>').join('') + '<p class="note">Percent of the range between your resting and maximum heart rate.</p>');
  }
  function trustNote(d) {
    if (!d.trust) return '';
    const q = d.sleep, w = { high: '✓ Strong data', medium: '◐ Fair data', low: '! Weak data' }[d.trust];
    return '<p class="trust">' + w + '<em>' + Math.round(q.coverage * 100) + '% of the night recorded, ' + q.windows + ' clean HRV readings, times from ' + { band: 'the band', you: 'you', hr: 'heart rate only' }[q.how] + '</em></p>';
  }
  const stressWord = (v) => (v >= 2 ? 'High' : v >= 1 ? 'Medium' : 'Low');
  const stressWhy = (d) => (!d.hrMin ? 'No heart rate recorded on this day.' : d.stressWait != null ? 'Learning your normal: about ' + n1(d.stressWait / 12) + ' of 3 waking hours recorded on earlier days.' : 'No calm waking time recorded yet.');
  const stressBody = (d) => (d.stress ? chart({ name: 'Stress through the day', type: 'line', color: COL.strain, lo: 0, hi: 3, pts: d.stress.curve.map((v, i) => ({ v, label: clock(S.dayStart(d.day) + i * 5 * MIN), tip: n1(v) + ' ' + stressWord(v).toLowerCase() })), ticks: [0, 6, 12, 18].map((h) => [h * 12, clock(S.dayStart(d.day) + h * 60 * MIN)]) }) : '<div class="sub" style="margin:0">' + stressWhy(d) + '</div>');
  // the wake time you set, else your usual one from the last week
  function wakeGoal() {
    if (!sample && profile.wakeGoal) return profile.wakeGoal;
    const w = last(7).filter((d) => d.sleep).map((d) => (d.sleep.wake - S.dayStart(d.day)) / MIN);
    if (w.length < 4) return null;
    const m = Math.round(S.median(w) / 5) * 5; return pad(Math.floor(m / 60)) + ':' + pad(m % 60);
  }
  function bedtime(d) {
    const g = wakeGoal(); if (!g || !d.tonight) return null;
    return clock(at(S.addDays(today, 1), g) - (d.tonight.total * (sample ? 1 : (profile.aim || 100) / 100) + 15) * MIN);
  }
  function elapsed(a) { const s = Math.max(0, Math.floor((Date.now() - a.start) / 1000)); return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60); }
  function running1() {
    const a = sample ? null : read(RUN, null); if (!a) return '';
    const live = !$('liveBox').classList.contains('hidden');
    return card(esc(a.type), '<div class="big"><div class="n" style="margin:0" id="actClock">' + elapsed(a) + '</div><div class="l"><span class="liveHr">' + esc($('hr').textContent) + '</span> bpm</div></div>' + (live ? '' : '<p class="note">The band isn\'t connected, so heart rate isn\'t being recorded.</p>') + '<div class="row"><button class="primary" id="stopAct">Finish</button><button class="ghost" id="dropAct">Discard</button></div>');
  }
  function saveActs(key, list) { answer(key, '_acts', list.length ? list : undefined); return redoFrom(key); }
  let actOpen = null;
  const range = (v, f) => (v && v.lo != null ? 'Usual ' + f(v.lo) + ' to ' + f(v.hi) : '');
  const METRIC = { recovery: { type: 'bar', lo: 0, hi: 100, fmt: (v) => n0(v) + '%' }, strain: { type: 'bar', lo: 0, hi: 21, color: COL.strain, fmt: n1 }, stress: { type: 'bar', lo: 0, hi: 3, color: COL.strain, fmt: n1 }, asleep: { type: 'bar', lo: 0, hi: 10, color: COL.sleep, fmt: (v) => hm(v * 60) },
    hrv: { type: 'line', color: COL.strain, fmt: (v) => n0(v) + ' ms' }, rhr: { type: 'line', color: COL.strain, fmt: (v) => n0(v) + ' bpm' }, resp: { type: 'line', color: COL.strain, lo: 8, hi: 24, fmt: n1 }, temp: { type: 'line', color: COL.strain, lo: 30, hi: 38, fmt: (v) => n1(v) + ' °C' } };
  const pick = (d, k) => (k === 'recovery' || k === 'strain' ? d[k] : k === 'stress' ? d.stress && d.stress.avg : !d.sleep || d.sleep[k] == null ? null : k === 'asleep' ? d.sleep.asleep / 60 : d.sleep[k]);
  const last = (n) => Array.from({ length: n }, (_, i) => dayOf(S.addDays(today, i - n + 1)));
  function trend(k, n) {
    const m = METRIC[k], ds = last(n);
    return chart(Object.assign({ name: k + ' over ' + n + ' days', empty: 'Nothing here yet.' }, m, {
      pts: ds.map((d) => ({ v: pick(d, k), label: dateOf(d.day, { day: 'numeric', month: 'short' }), tip: pick(d, k) == null ? '' : m.fmt(pick(d, k)) + (k === 'recovery' ? ' · ' + WORD[d.band] : ''), color: k === 'recovery' ? COL[d.band] : null })),
      ticks: [0, Math.floor((n - 1) / 2), n - 1].map((i) => [i, dateOf(ds[i].day, { day: 'numeric', month: 'short' })]) }));
  }
  const DEFAULTS = [['alcohol', 'Alcohol'], ['caffeine', 'Caffeine after 2 pm'], ['lateMeal', 'Late meal'], ['screen', 'Screen in bed'], ['stress', 'Stressful day'], ['sick', 'Feeling ill'], ['stretch', 'Stretching or breathing exercises'], ['travel', 'Travel']];
  const items = () => DEFAULTS.concat(sample ? [] : read(ITEMS, []));

  // ---------- journal saving ----------
  function answer(key, id, value) {
    const j = journal[key] || { answers: {} };
    if (value === undefined) delete j.answers[id]; else j.answers[id] = value;
    j.updated = Date.now(); j.synced = false; journal[key] = j;
    if (!write(JOURNAL, journal)) alertBar('Phone storage is full, so this wasn\'t saved.');
    clearTimeout(answer.t); answer.t = setTimeout(syncJournal, 3000);
  }
  function alertBar(t) { const m = $('msg'); m.className = 'msg show warn'; m.textContent = t; }
  async function syncJournal() {
    let key = ''; try { key = localStorage.getItem('strap.cloud.key') || ''; } catch (e) {}
    if (!key || sample || location.protocol !== 'https:') return;
    for (const day of Object.keys(journal)) {
      const j = journal[day]; if (j.synced) continue;
      const sent = j.updated;
      try {
        const r = await fetch('/api/sync', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: JSON.stringify({ journal: { day, answers: j.answers, updated: sent } }) });
        if (!r.ok) return; // tried again later
        if (j.updated === sent) { j.synced = true; write(JOURNAL, journal); }
      } catch (e) { return; }
    }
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
  const HOME = { recovery: 'today', sleep: 'today', strain: 'today', planner: 'today', activity: 'today', stress: 'health', breathe: 'health', log: 'plus', journal: 'more', you: 'more', band: 'more' };
  let bStart = 0;
  function show(name) {
    if (name === 'breathe') bStart = Date.now();
    tab = name;
    $('tab-band').classList.toggle('hidden', name !== 'band');
    $('screen').classList.toggle('hidden', name === 'band');
    document.querySelectorAll('#nav button').forEach((b) => (b.dataset.tab === (HOME[name] || name) ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
    render(); window.scrollTo(0, 0);
  }
  function render() {
    if (tab === 'band' || (tab === 'breathe' && $('bPhase'))) return;
    const f = document.activeElement;
    if (f && $('screen').contains(f) && /^(INPUT|SELECT)$/.test(f.tagName)) return; // don't wipe what is being typed
    charts.length = 0;
    const open = !!document.querySelector('#screen details[open]');
    $('screen').innerHTML = (sample ? '<div class="banner"><b>Sample data.</b> These numbers are invented to show the app.<button class="ghost" id="endSample">Back to my data</button></div>' : '') + screens[tab]();
    if (open) { const d = document.querySelector('#screen details'); if (d) d.open = true; }
  }
  function setSample(on) { sample = on ? Object.assign(window.StrapSample.month(S.dayKey(Date.now()), 30), { cache: {} }) : null; loading = true; days = []; view = S.dayKey(Date.now()); show('today'); setTimeout(() => refresh(), 30); }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'status') return show('band');
    if (b.dataset.tab) return show(b.dataset.tab);
    if (!$('screen').contains(b)) return;
    if (b.dataset.act) { actOpen = b.dataset.act; show('activity'); }
    else if (b.dataset.start) { write(RUN, { type: b.dataset.start, start: Date.now() }); show('today'); }
    else if (b.id === 'plus2') show('plus');
    else if (b.id === 'logAct') show('log');
    else if (b.id === 'dropAct') { localStorage.removeItem(RUN); show('today'); }
    else if (b.id === 'stopAct') {
      const a = read(RUN, null), key = S.dayKey(a.start); localStorage.removeItem(RUN);
      view = key; saveActs(key, actsOf(key).concat({ id: a.start, type: a.type, start: a.start, end: Date.now() })); show('today');
    } else if (b.id === 'saveAct') {
      const f = $('aFrom').value, t = $('aTo').value, start = f && at(view, f), end = t && at(view, t);
      if (!start || !end || end <= start || end > Date.now()) { $('actMsg').textContent = 'Please enter a start and a later end, both in the past and on the same day.'; return; }
      saveActs(view, actsOf(view).concat({ id: Date.now(), type: $('aType').value, start, end })); show('today');
    } else if (b.id === 'delAct') { saveActs(view, actsOf(view).filter((x) => String(x.start) !== String(actOpen))); show('today'); }
    else if (b.dataset.name) {
      const a = dayOf(view).workouts.find((x) => String(x.start) === String(actOpen));
      if (a) saveActs(view, actsOf(view).concat({ id: Date.now(), type: b.dataset.name, start: a.start, end: a.end }));
      show('today');
    } else if (b.dataset.go) { view = S.addDays(view, Number(b.dataset.go)); render(); }
    else if (b.dataset.span) { span = Number(b.dataset.span); render(); }
    else if (b.dataset.q) {
      const j = journal[view], v = b.dataset.a === '1', old = j && j.answers[b.dataset.q];
      answer(view, b.dataset.q, old === v ? undefined : v); render();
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
      const num = (id, lo, hi) => { const v = parseFloat($(id).value); return v >= lo && v <= hi ? v : undefined; };
      profile = { wakeGoal: profile.wakeGoal, aim: profile.aim, age: num('pAge', 13, 100), sex: $('pSex').value, weight: num('pWeight', 30, 250), hrMax: num('pMax', 120, 220), sleepNeed: num('pNeed', 5, 11) };
      if (!profile.age) { $('youMsg').textContent = 'Please enter an age between 13 and 100.'; return; }
      write(PROFILE, profile); show('today'); refresh();
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target.id !== 'wakeGoal' && e.target.id !== 'aim') return;
    profile.wakeGoal = $('wakeGoal').value || undefined; profile.aim = Number($('aim').value); write(PROFILE, profile);
    e.target.blur(); render();
  });
  setInterval(() => {
    const c = $('actClock'), a = c && read(RUN, null); if (a) c.textContent = elapsed(a);
    const p = $('bPhase'); if (!p) return;
    const t = (Date.now() - bStart) / 1000, left = Math.max(0, 180 - Math.floor(t)); // one breath is 10.9 s
    p.textContent = left ? (t % 10.9 < 5.45 ? 'Breathe in' : 'Breathe out') : 'Done. Nice work.'; $('bLeft').textContent = Math.floor(left / 60) + ':' + pad(left % 60) + ' left';
    if (!left) document.querySelector('.breath i').style.animation = 'none';
  }, 250);

  // ---------- staying up to date ----------
  window.addEventListener('strap:data', (e) => {
    if (sample) return;
    const d = e.detail || {}, now = S.dayKey(Date.now()), keys = [];
    let k = S.dayKey(d.from || Date.now() - 86400000);
    const end = S.addDays(S.dayKey(d.to || Date.now()), 1); // an evening belongs to the next day's sleep
    if (k < S.addDays(now, -HISTORY)) k = S.addDays(now, -HISTORY);
    for (; k <= end && k <= now; k = S.addDays(k, 1)) keys.push(k);
    refresh(keys);
  });
  let lastHr = '';
  new MutationObserver(() => { const v = $('hr').textContent; if (!sample && v !== lastHr) { lastHr = v; document.querySelectorAll('.liveHr').forEach((el) => { el.textContent = v; }); } }).observe($('hr'), { childList: true, characterData: true, subtree: true });
  new MutationObserver(() => { if (tab === 'today') render(); }).observe($('liveBox'), { attributes: true, attributeFilter: ['class'] });
  setInterval(() => {
    const now = S.dayKey(Date.now());
    if (now !== today) { if (view === today) view = now; refresh(); }
  }, 60000);
  setInterval(syncJournal, 300000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !sample) refresh(); });

  document.body.classList.add('app');
  show(location.hash === '#band' ? 'band' : 'today');
  if (location.hash === '#sample') setSample(true); else setTimeout(() => refresh(), 0);
  loadJournal().then(syncJournal);
})();
