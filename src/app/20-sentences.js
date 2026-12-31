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

