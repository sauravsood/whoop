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

