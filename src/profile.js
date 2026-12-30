// profile.js: the Profile page and the Year in Review.
// Both read one list of days: the ones this app worked out, and WHOOP's own from an
// imported export where the app has none. WHOOP's scores are shown, never recomputed.
(function () {
  'use strict';
  const LIFT = /strength|weight ?lift|weight|functional fitness|power ?lift/i;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length, sum = (l) => l.reduce((a, b) => a + b, 0);
  const COL = { sleep: '#7ba1bb', good: '#16ec06', mid: '#ffde00', low: '#ff0026', strain: '#0093e7', teal: '#00f19f', warn: '#ffa82b' };
  const NAMES = { Walk: 'Walking', Run: 'Running', Strength: 'Weightlifting' }; // ours, as WHOOP calls them
  let period = 'all', actPeriod = 'all', showAll = false, year = null;

  // c: { S, days, today, whoop (StrapWhoop or null), ... formatting from app.js }
  function records(c) {
    const by = {};
    if (c.whoop && c.whoop.days) c.whoop.days().forEach((w) => {
      const q = w.cycle || {}, s = w.sleeps.filter((x) => !x.nap).sort((a, b) => (b.asleep || 0) - (a.asleep || 0))[0] || {}, v = (k) => (q[k] != null ? q[k] : s[k] != null ? s[k] : null);
      by[w.day] = { day: w.day, whoop: true, sleepPct: v('perf'), recovery: v('rec'), strain: v('strain'), rhr: v('rhr'), hrv: v('hrv'), maxHr: v('maxHr'), asleep: v('asleep'), inBed: v('inBed'),
        acts: w.workouts.map((a) => { const m = a.dur || 0; return { name: a.name || 'Activity', strain: a.strain, min: m, zones: [a.z1, a.z2, a.z3, a.z4, a.z5].map((z) => ((z || 0) * m) / 100) }; }) };
    });
    c.days.forEach((d) => {
      if (!d.hrMin && !d.sleep) return;
      const s = d.sleep; if (by[d.day] && !s && d.hrMin < 60) return;
      by[d.day] = { day: d.day, whoop: false, open: d.day === c.today, sleepPct: d.sleepPct == null ? null : d.sleepPct, recovery: d.recovery == null ? null : d.recovery, strain: d.strain == null ? null : d.strain, rhr: s ? s.rhr : null, hrv: s && s.lnrmssd != null ? Math.exp(s.lnrmssd) : null,
        maxHr: d.peak || d.max || null, asleep: s ? s.asleep : null, inBed: s ? (s.wake - s.bed) / 6e4 : null, acts: (d.workouts || []).map((a) => ({ name: NAMES[a.type] || a.type || 'Activity', icon: a.type, recovery: a.recovery, strain: a.recovery ? null : a.strain, min: (a.end - a.start) / 6e4, zones: a.zones || [0, 0, 0, 0, 0], volume: a.vol })) };
    });
    return Object.keys(by).sort().map((k) => by[k]);
  }
  const since = (c, l, p) => (p === 'all' ? l : l.filter((d) => d.day > c.S.addDays(c.today, p === '1' ? -30 : -91)));
  const best = (l, k, low) => l.filter((d) => d[k] != null).sort((a, b) => (low ? a[k] - b[k] : b[k] - a[k]))[0] || null;
  // The longest run of days in a row that hit the mark. A day that isn't over can't end one.
  function longest(c, l, hit) { let n = 0, top = 0, was = null; l.forEach((d) => { if (hit(d)) { n = was && c.S.addDays(was, 1) === d.day ? n + 1 : 1; was = d.day; top = Math.max(top, n); } else if (!d.open) was = null; }); return top; }
  function streakNow(c, l) { const on = new Set(l.map((d) => d.day)); let k = on.has(c.today) ? c.today : c.S.addDays(c.today, -1), n = 0; while (on.has(k)) { n++; k = c.S.addDays(k, -1); } return n; }
  const dayN = (n) => n + (n === 1 ? ' day' : ' days');
  const levelOf = (n) => 1 + Math.floor(n / 25); // our reading: a level for every 25 recoveries

  const seg = (id, on, l) => '<div class="seg">' + l.map(([k, n]) => '<button data-prof="' + id + ':' + k + '" aria-pressed="' + (k === on) + '">' + n + '</button>').join('') + '</div>', PER = [['1', '1M'], ['3', '3M'], ['all', 'ALL TIME']];
  // A small drawing inside a scalloped ring.
  const medal = (c, icon, color) => { let p = ''; for (let i = 0; i <= 72; i++) { const a = (i / 72) * 2 * Math.PI, r = 21.5 + 1.1 * Math.cos(12 * a); p += (i ? 'L' : 'M') + (24 + r * Math.sin(a)).toFixed(1) + ' ' + (24 - r * Math.cos(a)).toFixed(1); } return '<span class="pfM" style="color:' + color + '"><svg viewBox="0 0 48 48" aria-hidden="true"><path d="' + p + 'z"/></svg>' + c.ic(icon) + '</span>'; };
  const GOLD = '#d9b36a';
  const stat = (c, icon, name, sub, v, unit) => '<div class="pfS">' + medal(c, icon, GOLD) + '<span class="pfN">' + name + (sub ? '<em>' + sub + '</em>' : '') + '</span><span class="num">' + v + (unit && v !== '--' ? '<small>' + unit + '</small>' : '') + '</span></div>';
  const rings = (c, l, dates) => '<div class="pf3">' + [['sleepPct', 'Best Sleep', COL.sleep, 100, '%'], ['recovery', 'Peak Recovery', COL.good, 100, '%'], ['strain', 'Max Strain', COL.strain, 21, '']].map(([k, n, col, top, u]) => { const d = best(l, k); return '<div>' + c.ring({ frac: d ? Math.min(1, d[k] / top) : null, color: col, w: 5, inner: '<div class="v num">' + (d ? (u ? c.n0(d[k]) + '<small>%</small>' : c.n1(d[k])) : '--') + '</div>' }) + '<b>' + n + '</b>' + (dates ? '<em>' + (d ? c.shortDay(d.day) : '') + '</em>' : '') + '</div>'; }).join('') + '</div>';
  const line = (t) => '<h4 class="pfL"><span>' + t + '</span></h4>';
  const snap = (c) => (c.whoop && c.whoop.snapshot && c.whoop.snapshot()) || null;

  function activities(c, all) {
    const l = since(c, all, actPeriod), by = {}, sn = snap(c), old = actPeriod === 'all' && sn && sn.allTime && sn.allTime.activities;
    const add = (n, k, s, icon) => { const q = by[n] || (by[n] = { n, k: 0, s: 0, m: 0, icon: icon || n }); q.k += k; if (s != null) { q.s += s * k; q.m += k; } };
    // WHOOP's own totals hold recovery sessions the export leaves out, so for all time they stand in for its days
    if (old && old.list) old.list.forEach((x) => add(x[0], x[1], x[2]));
    l.forEach((d) => { if (old && d.whoop) return; d.acts.forEach((a) => add(a.name, 1, a.strain, a.icon)); });
    const list = Object.values(by).sort((a, b) => b.k - a.k), top = list.length ? list[0].k : 1, total = sum(list.map((x) => x.k));
    return '<h3>Activity Summary</h3><section class="card pfC">' + seg('act', actPeriod, PER) + '<div class="pfT num">' + c.big3(total) + 'x</div><div class="lab dimt">Total activities</div>' + (list.length ? '<div class="pfH lab"><span>Activity | Avg. strain</span><span>Total</span></div>' + list.slice(0, showAll ? 99 : 3).map((x) => '<div class="pfA"><div>' + c.ic(c.sportIcon(x.icon)) + '<b class="lab">' + esc(x.n) + '</b>' + (x.m ? '<span class="num">' + c.n1(x.s / x.m) + '</span>' : '') + '<strong class="num">' + c.big3(x.k) + 'x</strong></div><i><u style="width:' + Math.max(1, (100 * x.k) / top) + '%"></u></i></div>').join('') + (list.length > 3 ? '<button class="ghost pfB" data-prof="more">' + (showAll ? 'Show less' : 'Show all') + '</button>' : '') : '<p class="note">No activities in this time yet.</p>') + (old ? '<p class="note">Up to ' + c.dateOf(sn.key, { day: 'numeric', month: 'short', year: 'numeric' }) + ' these are WHOOP\'s own totals. It didn\'t give dates for recovery sessions.</p>' : '') + '</section>';
  }

  function profile(c) {
    const all = records(c), l = since(c, all, period), rec = all.filter((d) => d.recovery != null).length, sn = snap(c), a = (period === 'all' && sn && sn.allTime) || {}, streak = streakNow(c, all), yrs = years(all), h = c.age();
    // extremes: ours and the export's days, and WHOOP's own record where it goes further
    const ext = (k, was, low) => { const d = best(l, k, low), v = d ? d[k] : null; return was == null ? v : v == null || Math.abs(v - was) < 1.5 ? was : low ? Math.min(v, was) : Math.max(v, was); };
    const own = l.filter((d) => !d.whoop), max = a.maxHr != null ? Math.max(a.maxHr, (best(own, 'maxHr') || {}).maxHr || 0) : ext('maxHr');
    const run = (hit, was) => Math.max(longest(c, l, hit), was || 0), st = a.streaks || {}, dayW = (n) => n + (n === 1 ? ' Day' : ' Days');
    const init = (c.name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('');
    return '<section class="pfTop"><span class="pfI">' + (init ? esc(init) : c.ic('person')) + '</span><h2>' + (c.name ? esc(c.name) : 'Your profile') + '</h2><div class="pfK"><div>' + medal(c, 'target', GOLD) + '<span><b class="lab">Level ' + levelOf(rec) + '</b>' + c.big3(rec) + (rec === 1 ? ' recovery' : ' recoveries') + '</span></div><div>' + medal(c, 'flame', '#e0569b') + '<span><b class="lab">Day streak</b>' + dayW(streak) + '</span></div></div></section>' +
      '<button class="card pfAge" data-tab="healthspan"><canvas class="orbC" width="180" height="180"></canvas><span><span class="lab">' + (h.whoop ? 'WHOOP age' : 'Body age') + '</span><b class="num">' + (h.age == null ? '--' : c.n1(h.age)) + '</b>' + (h.years == null ? '<em>' + esc(h.wait) + '</em>' : '<em style="color:' + (h.years <= 0 ? COL.teal : COL.warn) + '">' + c.n1(Math.abs(h.years)) + ' years ' + (h.years <= 0 ? 'younger' : 'older') + '</em>') + (h.whoop ? '<em>From WHOOP, ' + h.whoop + '</em>' : '') + '</span>' + c.ic('next') + '</button>' +
      (c.badges ? '<h3>Achievements</h3><section class="card pfC">' + c.badges + '<button class="ghost pfB" data-tab="badges">See all</button></section>' : '') +
      (yrs.length ? '<button class="card pfY" data-tab="review"><span class="lab">' + newest(all) + '</span><b>Year in Review</b><em>Your sleep, recovery and strain, year by year</em>' + c.ic('next') + '</button>' : '') +
      '<h3>Highlights</h3><section class="card pfC">' + seg('hi', period, PER) + rings(c, l) + line('Streaks') + '<div class="pf3 pfR">' + [['moon', COL.sleep, run((d) => d.sleepPct >= 70, st.sleep70), '70%+ Sleep'], ['person', COL.good, run((d) => d.recovery >= 67, st.green), 'Green Recovery'], ['bolt', COL.strain, run((d) => d.strain > 10, st.strain10), '10+ Strain']].map(([i, col, n, t]) => '<div>' + medal(c, i, col) + '<b>' + dayW(n) + '</b><em>' + t + '</em></div>').join('') + '</div>' + line('Notable stats') +
      stat(c, 'heart', 'Lowest RHR', '', c.n0(ext('rhr', a.lowestRhr, 1)), 'bpm') + stat(c, 'heart', 'Highest RHR', '', c.n0(ext('rhr', a.highestRhr)), 'bpm') + stat(c, 'hrv', 'Lowest HRV', '', c.n0(ext('hrv', a.lowestHrv, 1)), 'ms') + stat(c, 'hrv', 'Highest HRV', '', c.n0(ext('hrv', a.highestHrv)), 'ms') + stat(c, 'heart', 'Max Heart Rate', c.oneOff && period === 'all' && c.oneOff.v > max ? 'One-off peak ' + c.oneOff.v + ', ' + new Date(c.oneOff.day + 'T12:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '', c.n0(max), 'bpm') + stat(c, 'moon', 'Longest Sleep', '', c.hm(ext('asleep')), 'hr') + stat(c, 'person', 'Lowest Recovery', '', c.n0(ext('recovery', a.lowestRecovery, 1)), '%') + '</section>' + activities(c, all) +
      '<p class="note">' + (all.some((d) => d.whoop) ? 'Days before this app come from your WHOOP history and keep WHOOP\'s scores. ' : '') + 'A level for every 25 recoveries is our reading; WHOOP doesn\'t publish its rule.</p>';
  }

  // WHOOP's year in review runs from 1 December to 30 November: a member's totals match only that way.
  const yearOf = (day) => String(Number(day.slice(0, 4)) + (day.slice(5, 7) === '12' ? 1 : 0));
  const years = (all) => Array.from(new Set(all.map((d) => yearOf(d.day)))).sort();
  const newest = (all) => { const ys = years(all); return ys.filter((y) => all.filter((d) => yearOf(d.day) === y).length >= 30).pop() || ys[ys.length - 1]; }; // a year that has only just begun waits its turn
  // Half a ring, open to the right, from the first share at the top to the last at the bottom.
  function half(l) {
    const t = sum(l.map((x) => x[0])) || 1, R = 98, r = 60, pt = (rr, f) => (100 - rr * Math.sin(Math.PI * f)).toFixed(1) + ' ' + (100 - rr * Math.cos(Math.PI * f)).toFixed(1); let at = 0;
    return '<svg class="pfD" viewBox="0 0 102 200" aria-hidden="true">' + l.map(([v, col]) => { if (!v) return ''; const a = at, b = (at += v / t), g = Math.min(0.006, (b - a) / 4), x = a + g, y = b - g; return '<path d="M' + pt(R, x) + 'A' + R + ' ' + R + ' 0 0 0 ' + pt(R, y) + 'L' + pt(r, y) + 'A' + r + ' ' + r + ' 0 0 1 ' + pt(r, x) + 'z" fill="' + col + '"/>'; }).join('') + '</svg>';
  }
  const split = (l) => { const top = Math.max.apply(null, l.map((x) => x[0])); return '<div class="pfH2"><div>' + l.map(([v, col, txt, sub]) => '<p style="color:' + col + '"' + (v === top && v ? ' class="on"' : '') + '><b class="num">' + txt + '</b><span>' + sub + '</span></p>').join('') + '</div>' + half(l) + '</div>'; };

  function review(c) {
    const all = records(c), ys = years(all); if (!ys.length) return '<section class="card"><p class="sub">Your year shows here once a day is recorded.</p></section>';
    if (!ys.includes(year)) year = newest(all);
    const at = ys.indexOf(year), l = all.filter((d) => yearOf(d.day) === year), was = all.filter((d) => yearOf(d.day) === String(year - 1)), py = String(year - 1), sn = snap(c), sy = sn && sn.year && String(sn.year.year) === year ? sn.year : null;
    const get = (q, k) => q.map((d) => d[k]).filter((v) => v != null), avg = (q, k) => { const v = get(q, k); return v.length ? mean(v) : null; }, val = (d, k, f) => (d ? f(d[k]) : '--'), dt = (d) => (d ? c.shortDay(d.day) : '');
    const vs = (x, y, f, better) => (y == null || x == null ? '' : '<i' + (better && f(x) !== f(y) && (x - y) * better > 0 ? ' class="up"' : '') + '>' + (f(x) === f(y) ? '' : x > y ? '▲ ' : '▼ ') + f(y) + ' in ' + py + '</i>');
    const group = (q, key, k, least) => { const m = {}; q.forEach((d) => { if (d[k] != null) (m[key(d)] = m[key(d)] || []).push(d[k]); }); return Object.keys(m).filter((x) => m[x].length >= least).map((x) => [x, mean(m[x])]).sort((a, b) => b[1] - a[1]); };
    const wd = (d) => c.dateOf(d.day, { weekday: 'long' }), mo = (d) => c.dateOf(d.day.slice(0, 7) + '-15', { month: 'short' });
    const acts = l.reduce((a, d) => a.concat(d.acts), []), pacts = was.reduce((a, d) => a.concat(d.acts), []), cnt = {}; acts.forEach((a) => { cnt[a.name] = (cnt[a.name] || 0) + 1; }); const topA = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
    const page = (cls, title, body) => '<section class="pfP ' + cls + '"><div class="pfQ"><h2>' + title + '</h2><span class="num">' + year + '</span></div>' + body + '</section>';
    const upTo = all.filter((d) => yearOf(d.day) <= year), rec = upTo.filter((d) => d.recovery != null).length, h = c.age(), hrs = (m) => (m == null ? '--' : c.big3(m / 60)), n1h = (m) => (m == null ? '--' : (m / 60).toFixed(1)), ls = best(l, 'asleep'), lr = best(l, 'recovery', 1);
    const one = page('a', (c.name ? esc(c.name.trim().split(/\s+/)[0]) + '\'s<br>' : 'Your<br>') + 'Year in Review', (h.age == null ? '' : '<div class="pfO"><canvas class="orbC" width="260" height="260"></canvas><span><b class="num">' + c.n1(h.age) + '</b><span class="lab">' + (h.whoop ? 'WHOOP age' : 'Body age') + '</span><em>' + c.n1(Math.abs(h.years)) + ' years ' + (h.years <= 0 ? 'younger' : 'older') + '</em></span></div>') +
      '<div class="pfK"><div>' + medal(c, 'target', GOLD) + '<span><b class="lab">Level ' + levelOf(rec) + '</b>' + rec + (rec === 1 ? ' recovery' : ' recoveries') + '</span></div><div>' + medal(c, 'flame', '#e0569b') + '<span><b class="lab">Day streak</b>' + dayN(longest(c, upTo, () => true)) + '</span></div></div><div class="pfBox">' + rings(c, l, 1) + '</div>' +
      stat(c, 'moon', 'Longest Sleep', dt(ls), val(ls, 'asleep', c.hm), 'hr') + stat(c, 'person', 'Lowest Recovery', dt(lr), val(lr, 'recovery', c.n0), '%') + stat(c, topA ? c.sportIcon(topA) : 'bolt', 'Top Activity', topA ? esc(topA) : '', topA ? cnt[topA] : '--', 'x'));
    const sp = get(l, 'sleepPct').map(Math.round), k = (f) => sp.filter(f).length, S4 = [[k((v) => v >= 100), '#19c98b', '100% (Peak)'], [k((v) => v >= 85 && v < 100), '#8fb4cf', '85-99% (Perform)'], [k((v) => v >= 70 && v < 85), '#5f7d93', '70-84% (Get by)'], [k((v) => v < 70), '#47586480'.slice(0, 7), 'Under 70%']];
    const md = group(l, wd, 'asleep', 1)[0], pd = group(was, wd, 'asleep', 1)[0], ta = sum(get(l, 'asleep')), tp = was.length ? sum(get(was, 'asleep')) : null, ib = avg(l, 'inBed'), ip = avg(was, 'inBed');
    const two = page('s', 'Sleep<br>Highlights', split(S4.map((x) => [x[0], x[1], x[0] + 'x', x[2]])) + stat(c, 'nights', 'Most Sleep Day', pd ? pd[0] + ' in ' + py : '', md ? '<span class="pfW">' + md[0] + '</span>' : '--') + stat(c, 'moon', 'Longest Sleep', dt(ls), n1h(ls && ls.asleep), 'h') + stat(c, 'clock', 'Total Time Asleep', vs(ta, tp, (v) => hrs(v) + ' h', 1), hrs(ta), 'h') + stat(c, 'bed', 'Avg Time in Bed', vs(ib, ip, (v) => n1h(v) + ' h', 1), n1h(ib), 'h'));
    const rv = get(l, 'recovery'), G = [[rv.filter((v) => v >= 67).length, COL.good, '67-100%'], [rv.filter((v) => v >= 34 && v < 67).length, COL.mid, '34-66%'], [rv.filter((v) => v < 34).length, COL.low, '0-33%']];
    const ms = group(l, mo, 'recovery', 5), mp = group(was, mo, 'recovery', 5), hv = best(l, 'hrv'), hp = best(was, 'hrv'), rl = best(l, 'rhr', 1), rp = best(was, 'rhr', 1), m1 = ms[0], m2 = ms.length > 1 ? ms[ms.length - 1] : null;
    const three = page('r', 'Recovery<br>Highlights', split(G.map((x) => [x[0], x[1], x[0] + 'x', x[2]])) + stat(c, 'person', 'Best Recovery Month', mp[0] ? 'vs. ' + mp[0][0] + ' in ' + py : '', m1 ? '<span class="pfW">' + m1[0] + '</span>' : '--') + stat(c, 'bars', 'Lowest Recovery Month', mp.length > 1 ? 'vs. ' + mp[mp.length - 1][0] + ' in ' + py : '', m2 ? '<span class="pfW">' + m2[0] + '</span>' : '--') +
      stat(c, 'hrv', 'Highest HRV', vs(hv && hv.hrv, hp && hp.hrv, (v) => c.n0(v) + ' ms', 1) || dt(hv), val(hv, 'hrv', c.n0), 'ms') + stat(c, 'heart', 'Lowest RHR', vs(rl && rl.rhr, rp && rp.rhr, (v) => c.n0(v) + ' bpm', -1) || dt(rl), val(rl, 'rhr', c.n0), 'bpm'));
    const z = [0, 1, 2, 3, 4].map((i) => sum(acts.map((a) => a.zones[i] || 0))), Z = [['#f0592b', 'Zone 5 (Max)'], ['#ff9f4a', 'Zone 4 (Hard)'], ['#46b98a', 'Zone 3 (Moderate)'], ['#3d9bd0', 'Zone 2 (Light)'], ['#b9c5cd', 'Zone 1 (Very light)']];
    const done = (q) => q.filter((d) => !d.open), as = avg(done(l), 'strain'), ap = avg(done(was), 'strain'), hs = (q) => { const v = q.map((a) => a.strain).filter((x) => x != null); return v.length ? Math.max.apply(null, v) : null; }, x1 = hs(acts), x0 = hs(pacts), lift = sum(acts.filter((a) => LIFT.test(a.name)).map((a) => a.min)), vol = sum(acts.map((a) => a.volume || 0)) + ((sy && sy.strain && sy.strain.volumeLoadKg) || 0), t = (m) => Math.floor(Math.round(m) / 60) + 'h ' + (Math.round(m) % 60) + 'm';
    const four = page('t', 'Strain<br>Highlights', split(Z.map((q, i) => [z[4 - i], q[0], t(z[4 - i]), q[1]])) + stat(c, 'bolt', 'Avg Day Strain', vs(as, ap, c.n1), c.n1(as)) + stat(c, 'bars', 'Highest Activity Strain', vs(x1, x0, c.n1), c.n1(x1)) + stat(c, 'weight', 'Total Strength Activity Time', '', c.big3(lift / 60), 'h') + stat(c, 'weight', 'Total Volume Load', '', vol ? (c.mass(vol) / 1000).toFixed(1) + 'k' : '--', c.massU()));
    const cmp = c.compare(), five = cmp ? page('h', 'Healthspan<br>Comparison', compare(c, cmp)) : '';
    return '<div class="day wk" style="margin-bottom:10px"><button data-prof="y:' + (ys[at - 1] || '') + '"' + (at ? '' : ' disabled') + ' aria-label="Previous year">' + c.ic('back') + '</button><span>' + year + '</span><button data-prof="y:' + (ys[at + 1] || '') + '"' + (at < ys.length - 1 ? '' : ' disabled') + ' aria-label="Next year">' + c.ic('next') + '</button></div>' +
      '<div class="pfV">' + one + two + three + four + five + '</div><p class="note" style="text-align:center">Swipe for more</p><p class="note">' + l.length + (l.length === 1 ? ' day' : ' days') + ' in ' + year + ', which runs from 1 December to 30 November as in WHOOP' + (l.some((d) => d.whoop) ? ', with WHOOP\'s own scores for the days before this app. Averages are worked out from those days, so they can differ from WHOOP\'s review.' : '.') + '</p>' + (sy ? '<div class="row"><button class="ghost" data-tab="whoop">See WHOOP\'s own review</button></div>' : '');
  }
  // Years each part takes off (left, green) or adds. The right half is WHOOP's figure for members like you, only ever from an import.
  function compare(c, m) {
    const most = Math.max(0.5, ...m.rows.map((r) => Math.abs(r[1])), ...m.rows.map((r) => Math.abs(r[2] || 0))), f = (v) => (v >= 0.05 ? '+' : v <= -0.05 ? '−' : '') + c.n1(Math.abs(v)), col = (v) => (v < -0.04 ? COL.teal : v > 0.04 ? COL.warn : '#c5cbcf'), two = m.rows.some((r) => r[2] != null), bar = (v, side) => '<u style="' + side + ':50%;width:' + (34 * Math.abs(v)) / most + '%;background:' + col(v) + '"></u>';
    const tot = (i) => sum(m.rows.map((r) => r[i] || 0)), T = m.total || [tot(1), tot(2)];
    return '<div class="pfX"><div class="h"><b>You</b><b>' + (two ? 'Members like you' : '') + '</b></div>' + m.rows.map((r) => '<div>' + bar(r[1], 'right') + (r[2] == null ? '' : bar(r[2], 'left')) + '<b style="color:' + col(r[1]) + '">' + f(r[1]) + '</b><span>' + esc(r[0]) + '</span><b style="color:' + col(r[2] || 0) + '">' + (r[2] == null ? '' : f(r[2])) + '</b></div>').join('') + '<div class="h"><b style="color:' + col(T[0]) + '">' + f(T[0]) + ' years</b><b style="color:' + col(T[1] || 0) + '">' + (two ? f(T[1]) + ' years' : '') + '</b></div></div><p class="note">' + esc(m.from) + '</p>';
  }
  function tap(v) { const p = v.split(':'); if (p[0] === 'hi') period = p[1]; else if (p[0] === 'act') actPeriod = p[1]; else if (p[0] === 'more') showAll = !showAll; else if (p[0] === 'y' && p[1]) year = p[1]; }
  window.StrapProfile = { profile, review, tap, records, longest, levelOf };
})();
