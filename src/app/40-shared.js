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
