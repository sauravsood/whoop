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
