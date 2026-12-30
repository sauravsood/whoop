// badges.js: achievement badges, counted from the app's own days.
// Our own names, shapes and drawings. Rules marked "ours" are our reading,
// because WHOOP does not publish how its badges are earned.
// Reads only the finished days that app.js hands over; writes nothing but
// what it is given. Counts carried over from WHOOP live on the phone only,
// in a 'badges' row of WHOOP's own numbers (StrapWhoop.badges(), from the cloud)
// or in localStorage 'strap.badges.import.v1', both shaped
// { at: 'YYYY-MM-DD', badges: { id: { count, top, years } } }. Nothing of it is in this repo.
(function () {
  'use strict';
  const IMPORT = 'strap.badges.import.v1';
  const TIERS = [1, 5, 10, 25, 50, 100, 150, 250, 500, 1000];
  const SPORT_TIERS = [5, 10, 25, 50, 100, 150, 250, 500, 1000];
  const KM = [50, 100, 250, 500, 1000, 2000, 3000, 5000, 10000];
  const GROUPS = [
    ['sleep', 'Sleep', '#8f9cff'],
    ['recovery', 'Recovery', '#2fd67b'],
    ['strain', 'Strain', '#2aa8ff'],
    ['healthspan', 'Healthspan', '#19d3c5'],
    ['activities', 'Activities', '#c48bff'],
    ['challenges', 'Challenges', '#ff6b8b'],
    ['other', 'Other', '#ffb340'],
  ];
  // Kinds of activity beyond the ones this app can log, as WHOOP's export names them.
  const MORE_SPORTS = ['Weightlifting', 'Stretching', 'Cold Shower', 'Sauna', 'Steam Room', 'Functional Fitness', 'Rock Climbing', 'Dog Walking', 'Golf', 'Paddle Tennis', 'Meditation'];
  const ALIAS = { Walking: 'Walk', Running: 'Run', 'Strength Trainer': 'Strength', 'Infrared Sauna': 'Sauna', Stretching: 'Stretching', Pickleball: 'Paddle Tennis', Padel: 'Paddle Tennis' };
  const kindOf = (t) => { const c = window.StrapLog && window.StrapLog.canon ? window.StrapLog.canon(t) : t; return ALIAS[c] || ALIAS[t] || c; };
  const SPORT_ICON = { Walk: 'shoe', Run: 'run', Hiking: 'shoe', Strength: 'weight', Yoga: 'wave', Swimming: 'drop', Rowing: 'drop', Cycling: 'bolt', HIIT: 'flame', Dance: 'wave', Weightlifting: 'weight', 'Functional Fitness': 'weight', Stretching: 'wave', 'Cold Shower': 'drop', Sauna: 'temp', 'Steam Room': 'temp', Meditation: 'wave', 'Dog Walking': 'shoe', 'Rock Climbing': 'zhigh', Golf: 'target', 'Paddle Tennis': 'target', Tennis: 'target', Badminton: 'target' };
  const isGreen = (d) => d.recovery != null && d.recovery >= 67;
  const count = (f) => (ds) => ds.filter(f).length;
  // A run of seven green mornings counts once; the eighth starts a new run.
  const sevens = (ds) => { let n = 0, run = 0, prev = null; ds.forEach((d) => { const next = prev && addDay(prev) === d.day; run = isGreen(d) ? (next ? run + 1 : 1) : 0; if (run === 7) { n++; run = 0; } prev = d.day; }); return n; };
  function addDay(k) { const p = k.split('-').map(Number), t = new Date(p[0], p[1] - 1, p[2] + 1, 12); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); }

  // kind: 'count' (times earned), 'km' (distance walked), 'years' (healthspan, lower is better)
  const BADGES = [
    { id: 'restful', group: 'sleep', name: 'Restful', icon: 'moon', rule: 'A night with sleep performance of 85% or more.', ours: true, whoop: 'Sleep Specialist', of: count((d) => d.sleepPct >= 85) },
    { id: 'fullNight', group: 'sleep', name: 'Full Night', icon: 'nights', rule: 'A night with 100% sleep performance.', ours: true, whoop: 'Sandman', of: count((d) => d.sleepPct >= 100) },
    { id: 'onTime', group: 'sleep', name: 'On the Dot', icon: 'clock', rule: 'A night with sleep consistency of 90% or more.', ours: true, whoop: 'Human Metronome', of: count((d) => d.consistency >= 90) },
    { id: 'charged', group: 'recovery', name: 'Charged Up', icon: 'bolt', rule: 'A green recovery, 67% or more.', whoop: 'Green Monster', of: count(isGreen) },
    { id: 'empty', group: 'recovery', name: 'Running on Fumes', icon: 'drop', rule: 'A recovery of 5% or less.', ours: true, whoop: '1% Club', of: count((d) => d.recovery != null && d.recovery <= 5) },
    { id: 'greenRun', group: 'recovery', name: 'Seven Greens', icon: 'bars', rule: 'Seven green recoveries in a row. Each run of seven counts once.', ours: true, whoop: 'Green Week', of: sevens },
    { id: 'topped', group: 'recovery', name: 'Topped Off', icon: 'sun', rule: 'A recovery of 99% or more.', ours: true, whoop: 'Peak Day', of: count((d) => d.recovery >= 99) },
    { id: 'distance', group: 'strain', name: 'Long Road', icon: 'shoe', kind: 'km', rule: 'Distance walked, from your steps and height. Each step up is a new milestone.', ours: true, whoop: 'Walked Across India', of: (ds, ctx) => ds.reduce((a, d) => a + (d.steps || 0), 0) * stride(ctx) / 1000 },
    { id: 'tenK', group: 'strain', name: 'Five Figures', icon: 'shoe', rule: 'A day with 10,000 steps or more.', ours: true, whoop: 'Steady Stepper', of: count((d) => d.steps >= 10000) },
    { id: 'effort', group: 'strain', name: 'Put In the Work', icon: 'flame', rule: 'A day strain of 14 or more.', ours: true, whoop: 'Strain Seeker', of: count((d) => d.strain >= 14) },
    { id: 'allIn', group: 'strain', name: 'Redline', icon: 'zhigh', rule: 'A day strain of 20 or more.', ours: true, whoop: 'All Out Day', of: count((d) => d.strain >= 20) },
    { id: 'birthday', group: 'strain', name: 'Birthday Effort', icon: 'sun', rule: 'An activity on your birthday. The app doesn\'t know your birthday, so this one is counted in WHOOP only.', ours: true, whoop: 'Birthday Burn' },
    { id: 'younger', group: 'healthspan', name: 'Turning Back Time', icon: 'clock', kind: 'years', row: null, rule: 'Your body age is below your age. Needs your age and 21 nights within 30 days.', whoop: 'Time Traveler' },
    { id: 'hYears', group: 'healthspan', name: 'Rested Years', icon: 'moon', kind: 'years', row: 'hours', rule: 'Hours of sleep take years off your body age.', whoop: 'Circadian Slumber' },
    { id: 'hRegular', group: 'healthspan', name: 'Steady Nights', icon: 'nights', kind: 'years', row: 'consistency', rule: 'Sleep consistency takes years off your body age.', whoop: 'Dream Chaser' },
    { id: 'hSteps', group: 'healthspan', name: 'Every Step Counts', icon: 'shoe', kind: 'years', row: 'steps', rule: 'Daily steps take years off your body age.', whoop: 'Stepping It Up' },
    { id: 'hEasy', group: 'healthspan', name: 'Easy Miles', icon: 'zlow', kind: 'years', row: 'easy', rule: 'Time in heart rate zones 1 to 3 takes years off your body age.', whoop: 'Cardio Crusher' },
    { id: 'hHard', group: 'healthspan', name: 'Hard Yards', icon: 'zhigh', kind: 'years', row: 'hard', rule: 'Time in heart rate zones 4 and 5 takes years off your body age.', whoop: 'Intensity Junkie' },
    { id: 'hStrong', group: 'healthspan', name: 'Built Strong', icon: 'weight', kind: 'years', row: 'strength', rule: 'Strength training takes years off your body age.', whoop: 'Force of Nature' },
    { id: 'hFit', group: 'healthspan', name: 'Bigger Engine', icon: 'lungs', kind: 'years', row: 'vo2', rule: 'Your VO2 max takes years off your body age. Shown from WHOOP until the app works it into body age.', whoop: 'VO2 Riser' },
    { id: 'hLean', group: 'healthspan', name: 'Lean Build', icon: 'person', kind: 'years', row: 'lean', rule: 'Your body composition takes years off your body age. Shown from WHOOP only; the band can\'t measure it.', whoop: 'Lean and Mean' },
    { id: 'hHeart', group: 'healthspan', name: 'Calm Heart', icon: 'heart', kind: 'years', row: 'rhr', rule: 'Your resting heart rate takes years off your body age.', whoop: 'Zen Seeker' },
    { id: 'challenge', group: 'challenges', name: 'Team Challenge', icon: 'target', rule: 'Points from a WHOOP community challenge. Counted in WHOOP only.', whoop: 'Stars & Strides' },
    { id: 'allRound', group: 'other', name: 'All-Rounder', icon: 'target', rule: 'Each kind of activity you have logged at least once.', ours: true, whoop: 'Jack of All Trades', of: (ds) => new Set(acts(ds)).size },
    { id: 'worn', group: 'other', name: 'Always On', icon: 'band', rule: 'A day with 20 hours or more recorded.', ours: true, of: count((d) => d.from !== 'whoop' && d.hrMin >= 1200) }, // WHOOP's export has no wear time
  ];
  const acts = (ds) => ds.reduce((a, d) => a.concat((d.workouts || []).filter((w) => w.type && !/^(Other|Detected|Activity)\b/.test(w.type)).map((w) => kindOf(w.type))), []);
  const stride = (ctx) => (ctx.height ? ctx.height * 0.00414 : 0.76); // metres a step, a common rule of thumb
  function sports(ctx) {
    const l = (ctx.sports || []).filter((s) => s !== 'Other'); MORE_SPORTS.forEach((s) => { if (!l.includes(s)) l.push(s); });
    return l.map((s) => ({ id: 'sport' + s.replace(/\W/g, ''), group: 'activities', name: s, sport: s, icon: SPORT_ICON[s] || 'run', tiers: SPORT_TIERS, rule: 'Each ' + s.toLowerCase() + ' activity logged or found.', of: (ds) => acts(ds).filter((t) => t === s).length }));
  }

  function imported() {
    const w = window.StrapWhoop && window.StrapWhoop.badges && window.StrapWhoop.badges();
    if (w && w.badges) return { at: w.at || w.key, badges: w.badges, summary: w.summary || null };
    try { return JSON.parse(localStorage.getItem(IMPORT)) || null; } catch (e) { return null; }
  }
  const tierOf = (v, tiers) => { let i = -1; tiers.forEach((t, j) => { if (v >= t) i = j; }); return i; };
  // Stars mark the higher steps: one from the fifth, two from the sixth, three from the eighth.
  const starsOf = (i) => (i >= 7 ? 3 : i >= 5 ? 2 : i >= 4 ? 1 : 0);

  // Works every badge out. ctx: { sports, height, age, bodyAge(days) }
  function list(days, ctx) {
    ctx = ctx || {};
    const imp = ctx.imported !== undefined ? ctx.imported : imported(), own = days.filter((d) => d.hrMin || d.sleep), h = ctx.bodyAge ? ctx.bodyAge() : null;
    // Days from WHOOP's own export, if any, come first; the band's days follow on from the last of them.
    const wd = ctx.whoopDays !== undefined ? ctx.whoopDays : (window.StrapWhoop && window.StrapWhoop.badgeDays && window.StrapWhoop.badgeDays()) || [];
    const lastW = wd.length ? wd[wd.length - 1].day : null, ds = lastW ? wd.concat(own.filter((d) => d.day > lastW)) : own;
    const all = BADGES.concat(sports(ctx)).map((b) => {
      const o = { id: b.id, group: b.group, name: b.name, icon: b.icon, rule: b.rule, ours: !!b.ours, kind: b.kind || 'count' };
      if (o.kind === 'years') {
        const r = !h || h.age == null ? null : b.row ? (h.rows || []).find((x) => x.id === b.row) : { years: h.years };
        const x = imp && imp.badges && imp.badges[b.id];
        const wy = x && x.years != null ? (x.years === '<0' ? -0.01 : Number(x.years)) : null;
        o.value = r ? r.years : wy; o.earned = o.value != null && o.value < 0;
        if (!r && x) o.from = { count: null, years: wy, top: x.top || null, at: imp.at };
        o.need = h && h.age == null ? (ctx.age ? 'Needs 21 nights within 30 days (' + (h.nights || 0) + ' so far)' : 'Needs your age and 21 nights') : r ? '' : 'Not enough data yet';
        o.tier = o.earned ? Math.min(9, Math.floor(-o.value)) : -1; o.stars = o.earned ? (-o.value >= 3 ? 2 : -o.value >= 1 ? 1 : 0) : 0;
        return o;
      }
      const x = imp && imp.badges && imp.badges[b.id], tiers = b.tiers || (o.kind === 'km' ? KM : TIERS);
      // With WHOOP's own days up to the carried-over date, counts come from the days
      // themselves; otherwise WHOOP's carried-over count, plus the days after it.
      const carry = x && (!b.of || !lastW || lastW < imp.at) && x.count != null ? x.count : 0, since = carry && imp.at ? ds.filter((d) => d.day > imp.at) : ds;
      o.value = carry + (b.of ? b.of(since, ctx) : 0); o.whoopOnly = !b.of;
      if (!SHAPE[b.group]) throw new Error('no outline for ' + b.group);
      if (x) o.from = { count: carry || null, top: x.top || null, at: imp.at, floor: !!x.floor && !!carry };
      o.tier = tierOf(o.value, tiers); o.earned = o.tier >= 0; o.stars = starsOf(o.tier);
      if (!o.earned && x && x.earned) { o.earned = true; o.tier = 0; o.noCount = true; } // earned in WHOOP, no number shown
      o.next = tiers[o.tier + 1] || null; o.first = tiers[0];
      return o;
    });
    // As in WHOOP, an activity shows once it has been done at least once.
    return all.filter((o) => o.group !== 'activities' || o.value > 0 || o.from || ctx.allSports);
  }

  // ---------- drawing ----------
  // Each group has its own outline; all of them are our own.
  const SHAPE = {
    sleep: 'M48 6 L78 18 L90 48 L78 78 L48 90 L18 78 L6 48 L18 18 Z', // octagon, turned
    recovery: 'M48 6 C70 6 88 14 88 34 C88 62 66 82 48 90 C30 82 8 62 8 34 C8 14 26 6 48 6 Z', // rounded crest
    strain: 'M48 4 L86 26 L86 70 L48 92 L10 70 L10 26 Z', // hexagon on its point
    healthspan: 'M30 8 H66 A22 22 0 0 1 88 30 V66 A22 22 0 0 1 66 88 H30 A22 22 0 0 1 8 66 V30 A22 22 0 0 1 30 8 Z', // rounded square
    activities: gear(),
    challenges: 'M48 4 L60 34 L92 36 L67 57 L76 90 L48 72 L20 90 L29 57 L4 36 L36 34 Z', // five-point star
    other: 'M48 4 L92 48 L48 92 L4 48 Z',
  };
  function gear() { let d = ''; for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 40 : 44; d += (i ? 'L' : 'M') + (48 + r * Math.cos(a)).toFixed(1) + ' ' + (48 + r * Math.sin(a)).toFixed(1) + ' '; } return d + 'Z'; }
  const LOCK = 'M8 11V8a4 4 0 0 1 8 0v3h1a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zm2 0h4V8a2 2 0 0 0-4 0z';
  const colorOf = (g) => (GROUPS.find((x) => x[0] === g) || GROUPS[5])[2];
  let uid = 0;
  function art(b, icon, size) {
    const c = colorOf(b.group), id = 'bg' + (++uid), on = b.earned, p = SHAPE[b.group];
    let rings = ''; if (on) for (let i = 0; i < 6; i++) rings += '<path d="' + p + '" fill="none" stroke="' + c + '" stroke-opacity="' + (0.5 - i * 0.07).toFixed(2) + '" stroke-width="0.8" transform="translate(48 48) scale(' + (0.88 - i * 0.1).toFixed(2) + ') translate(-48 -48)"/>';
    let stars = ''; for (let i = 0; i < b.stars; i++) { const x = 48 + (i - (b.stars - 1) / 2) * 9; stars += '<path transform="translate(' + x + ' -1) scale(.32)" d="M0 -12 L3.5 -4 L12 -3.7 L5.5 2 L7.5 10.5 L0 6 L-7.5 10.5 L-5.5 2 L-12 -3.7 L-3.5 -4 Z" fill="' + c + '"/>'; }
    return '<svg class="bArt" width="' + size + '" height="' + size + '" viewBox="-4 -8 104 108" aria-hidden="true"><defs><radialGradient id="' + id + '" cx="50%" cy="38%" r="70%"><stop offset="0" stop-color="' + (on ? c : '#2a3034') + '" stop-opacity="' + (on ? 0.55 : 1) + '"/><stop offset="1" stop-color="#0d1113"/></radialGradient></defs>' +
      '<path d="' + p + '" fill="url(#' + id + ')" stroke="' + (on ? c : '#4a5257') + '" stroke-width="' + (on ? 2 : 1.4) + '"/>' + rings + stars +
      '<g transform="translate(30 22) scale(1.5)">' + (on ? '<path d="' + icon(b.icon) + '" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>' : '<path d="' + LOCK + '" fill="#5b6469"/>') + '</g></svg>';
  }
  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => '&#' + ch.charCodeAt(0) + ';');
  const big = (n) => (n >= 1000 ? Math.round(n).toLocaleString('en-US') : String(Math.floor(n)));
  function label(b) {
    if (b.kind === 'years') return b.value == null || !b.earned ? '' : b.value > -1 ? '&lt;0<small>yrs</small>' : '−' + Math.floor(-b.value) + '<small>' + (Math.floor(-b.value) === 1 ? 'yr' : 'yrs') + '</small>';
    if (b.noCount) return '';
    if (b.kind === 'km') return big(b.value) + '<small>km</small>';
    return big(b.value);
  }
  function sub(b) {
    if (b.from && b.from.top) return '<span class="bt">WHOOP: top ' + esc(b.from.top) + '</span>';
    if (b.kind === 'years') return b.earned ? (b.from ? '<span class="bt">From WHOOP</span>' : '') : '<span class="bt">' + esc(b.from ? 'Locked in WHOOP' : b.need || 'Not yet') + '</span>';
    if (b.noCount) return '<span class="bt">Earned in WHOOP</span>';
    if (!b.earned && b.whoopOnly) return '<span class="bt">Counted in WHOOP only</span>';
    if (!b.earned && b.first > 1) return '<span class="bt"><b>' + big(b.value) + '</b> of ' + b.first + (b.kind === 'km' ? ' km' : '') + '</span>';
    return '';
  }
  function tile(b, icon) {
    return '<button class="bdgT' + (b.earned ? '' : ' off') + '" data-badge="' + b.id + '">' + art(b, icon, 92) + '<span class="bn num">' + label(b) + '</span><span class="bl">' + esc(b.name) + '</span>' + sub(b) + '</button>';
  }

  const CSS = '.bdgH{display:flex;justify-content:space-around;text-align:center;margin:6px 0 18px}.bdgH b{display:block;font-size:34px;line-height:40px}.bdgH span{color:#a9b1b6;font-size:13px}' +
    '.bdgF{display:flex;gap:8px;overflow-x:auto;padding-bottom:6px;margin:0 -2px 6px;scrollbar-width:none}.bdgF button{flex:0 0 auto;width:auto;min-height:0;padding:9px 16px;border-radius:20px;background:rgba(255,255,255,.08);color:#e6eaec;font-size:15px;font-weight:600}.bdgF button[aria-pressed="true"]{background:#fff;color:#111}' +
    '.bdgS{display:flex;align-items:center;gap:12px;margin:22px 0 8px;color:#9aa3a8;font-size:12px;letter-spacing:1.6px;text-transform:uppercase}.bdgS:after{content:"";flex:1;height:1px;background:rgba(255,255,255,.12)}' +
    '.bdgG{display:grid;grid-template-columns:repeat(3,1fr);gap:16px 6px}.bdgR{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none}.bdgR .bdgT{flex:0 0 31%}' +
    '.bdgT{width:100%;border-radius:0;display:flex;flex-direction:column;align-items:center;background:none;padding:0;color:#fff;min-height:0}.bdgT .bArt{display:block;width:92px;height:92px;padding:0;background:none;border-radius:0}.bdgT .bn{margin-top:-30px;font-size:34px;line-height:38px;text-shadow:0 2px 6px #000;letter-spacing:-.5px}.bdgT .bn small{font-size:20px;margin-left:1px}' +
    '.bdgT.off .bn{color:#6f787d}.bdgT .bl{margin-top:4px;font-size:14px;font-weight:600;line-height:18px;text-align:center}.bdgT .bt{margin-top:2px;font-size:13px;color:#a9b1b6}.bdgT .bt b{color:#fff}';
  function style() { if (document.getElementById('bdgCss')) return; const el = document.createElement('style'); el.id = 'bdgCss'; el.textContent = CSS; document.head.appendChild(el); }

  // ---------- screen ----------
  let filter = 'all';
  function screen(days, ctx) {
    style(); const l = list(days, ctx), icon = ctx.icon, earned = l.filter((b) => b.earned), total = l.filter((b) => b.kind === 'count' || b.kind === 'km').reduce((a, b) => a + (b.kind === 'km' ? Math.max(0, b.tier + 1) : b.value), 0), imp = imported();
    const chips = '<div class="bdgF" role="group" aria-label="Filter">' + [['all', 'All']].concat(GROUPS.slice(0, 6).map((g) => [g[0], g[1]])).map(([k, n]) => '<button data-bf="' + k + '" aria-pressed="' + (filter === k) + '">' + n + '</button>').join('') + '</div>';
    const w = imp && imp.summary, wl = w ? '<p class="note" style="text-align:center;margin:-8px 0 16px">In WHOOP on ' + esc(imp.at) + ': ' + [w.level != null ? 'level ' + w.level + (w.recoveries != null ? ' (' + big(w.recoveries) + ' recoveries)' : '') : '', w.total != null ? big(w.total) + ' badges' : '', w.unique != null ? w.unique + ' unique' : '', w.rare != null ? w.rare + ' rare' : ''].filter(Boolean).join(', ') + '</p>' : '';
    const head = '<div class="bdgH"><div><b class="num">' + big(total) + '</b><span>Total</span></div><div><b class="num">' + earned.length + '</b><span>Earned</span></div><div><b class="num">' + (l.length - earned.length) + '</b><span>To unlock</span></div></div>' + wl;
    const body = GROUPS.filter((g) => filter === 'all' || filter === g[0]).map((g) => { const bs = l.filter((b) => b.group === g[0]); if (!bs.length) return ''; bs.sort((a, b) => (b.earned - a.earned)); return '<h4 class="bdgS"><span>' + g[1] + '</span></h4><div class="bdgG">' + bs.map((b) => tile(b, icon)).join('') + '</div>'; }).join('');
    return head + chips + body + '<p class="note">Counts come from the days this app has worked out' + (imp && imp.at ? ', added to the totals carried over from WHOOP on ' + esc(imp.at) : '') + '. Tap a badge for its rule. Our own names and drawings; rules marked as ours are our reading, since WHOOP does not publish its own.</p>';
  }
  // A row of the most recent earned badges, for the Profile screen.
  function strip(days, ctx, n) {
    style(); const l = list(days, ctx).filter((b) => b.earned).sort((a, b) => (b.value || 0) - (a.value || 0)).slice(0, n || 4);
    return '<div class="bdgR">' + (l.length ? l.map((b) => tile(b, ctx.icon)).join('') : '<p class="note">No badges yet. They unlock as your days come in.</p>') + '</div>';
  }
  function detail(days, ctx, id) {
    const b = list(days, ctx).find((x) => x.id === id); if (!b) return null;
    const nextLine = b.kind === 'years' ? (b.earned ? 'Now ' + Math.abs(b.value).toFixed(1) + ' years off your body age.' : b.need || '') : b.next ? 'Next step at ' + big(b.next) + (b.kind === 'km' ? ' km' : '') + ': ' + big(Math.max(0, b.next - b.value)) + ' to go.' : b.earned ? 'Highest step reached.' : '';
    const whoopLine = b.from && b.kind === 'years' ? ' WHOOP showed ' + (b.from.years > -1 && b.from.years < 0 ? 'less than a year younger' : Math.abs(b.from.years) + ' years') + ' on ' + esc(b.from.at) + '; ours shows once it has enough nights.' : '';
    return [b.name, esc(b.rule) + (b.ours ? ' <i>(Our reading of the rule.)</i>' : ''), nextLine + (b.from && b.from.count != null ? ' Includes ' + (b.from.floor ? 'at least ' : '') + big(b.from.count) + ' carried over from WHOOP on ' + esc(b.from.at) + '.' : '') + (b.noCount ? ' Earned in WHOOP before ' + esc(b.from.at) + '.' : '') + (b.from && b.from.top ? ' WHOOP placed you in the top ' + esc(b.from.top) + ' of members.' : '') + whoopLine];
  }
  function setFilter(k) { filter = k; }

  window.StrapBadges = { list, screen, strip, detail, setFilter, BADGES, GROUPS, IMPORT, TIERS };
})();
