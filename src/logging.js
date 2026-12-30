// logging.js: what a person logs by hand. Activity types (sports and recovery),
// activities across midnight and where the band was worn, strength sets,
// the habit list, cycle and pregnancy entries, GPS routes and Strava files.
// Everything saved goes into the day's journal entry, which syncs to the cloud:
//   _acts[i]: { id, type, start, end, recovery?, worn?, sets?, vol? (kg), route?, from?, found?, hide? }
//   sets[i]: { x: exercise, r: reps, kg, bw?: body-weight move (kg = added weight), s?: seconds for holds }
  //   _cycle: { flow, sym }   _preg: { due }   _amt: { habitId: amount }
// Old entries (no rec, worn, sets or route) work as before.
// app.js calls StrapLog.init(ctx) and asks this file for its screens.
(function () {
  'use strict';
  const MIN = 60000, DAY = 86400000;
  let C = null; // what app.js shares: see init()

  // ---------- activity types ----------
  // Sports: the names WHOOP's own list uses (developer.whoop.com, sport names),
  // except that our older short names stay (Walk, Run, Strength, Hiking, Football)
  // so saved activities keep their type.
  const SPORTS = ['Walk', 'Run', 'Cycling', 'Strength', 'Weightlifting', 'Powerlifting', 'Functional Fitness', 'HIIT', 'Yoga', 'Hot Yoga', 'Pilates', 'Barre', 'Swimming', 'Tennis', 'Badminton', 'Squash', 'Padel', 'Pickleball', 'Table Tennis', 'Paddle Tennis', 'Cricket', 'Football', 'Soccer', 'Basketball', 'Volleyball', 'Hiking', 'Dance', 'Rowing', 'Spin', 'Elliptical', 'Stairmaster', 'Stadium Steps', 'Assault Bike', 'Mountain Biking', 'Jumping Rope', 'Boxing', 'Kickboxing', 'Martial Arts', 'Jiu Jitsu', 'Wrestling', 'Fencing', 'Rock Climbing', 'Climber', 'Golf', 'Disc Golf', 'Baseball', 'Softball', 'Rugby', 'Australian Football', 'Gaelic Football', 'Hurling/Camogie', 'Field Hockey', 'Ice Hockey', 'Lacrosse', 'Handball', 'Netball', 'Ultimate', 'Spikeball', 'Polo', 'Water Polo', 'Track & Field', 'Triathlon', 'Duathlon', 'Obstacle Course Racing', 'Cross Country Skiing', 'Skiing', 'Snowboarding', 'Ice Skating', 'Inline Skating', 'Skateboarding', 'Surfing', 'Paddleboarding', 'Kayaking', 'Sailing', 'Kite Boarding', 'Water Skiing', 'Wakeboarding', 'Diving', 'Horseback Riding', 'Gymnastics', 'Parkour', 'Circus Arts', 'Box Fitness', 'F45 Training', 'Motocross', 'Motor Racing', 'Paintball', 'Wheelchair Pushing', 'Dog Walking', 'Stroller Walking', 'Stroller Jogging', 'Babywearing', 'Toddlerwearing', 'Dedicated Parenting', 'Commuting', 'Manual Labor', 'Yard Work', 'Cleaning', 'Cooking', 'Caddying', 'Coaching', 'Watching Sports', 'Gaming', 'Stage Performance', 'Musical Performance', 'Public Speaking', 'High Stress Work', 'Operations - Tactical', 'Operations - Medical', 'Operations - Flying', 'Operations - Water', 'Other'];
  // Recovery activities: no strain, as in WHOOP. The first seven are in WHOOP's
  // public list; Cold Shower, Infrared Sauna, Steam Room and Other Recovery appear in
  // WHOOP members' own logs; Breathwork and Yoga Nidra are in WHOOP's articles.
  // Hot Tub, Cryotherapy and Red Light Therapy are our own additions.
  const RECOVERY = ['Sauna', 'Infrared Sauna', 'Steam Room', 'Ice Bath', 'Cold Shower', 'Cryotherapy', 'Hot Tub', 'Massage Therapy', 'Percussive Massage', 'Air Compression', 'Stretching', 'Meditation', 'Breathwork', 'Yoga Nidra', 'Red Light Therapy', 'Other Recovery'];
  const STRENGTH = ['Strength', 'Weightlifting', 'Powerlifting', 'Functional Fitness', 'F45 Training', 'Box Fitness', 'HIIT'];
  // Names in WHOOP's export, mapped to ours.
  // and names an earlier version of this app saved for recovery activities.
  const ALIAS = { Walking: 'Walk', Running: 'Run', 'Strength Trainer': 'Strength', 'Hiking/Rucking': 'Hiking', Activity: 'Other', 'Steam room': 'Steam Room', 'Cold plunge or shower': 'Cold Shower', Massage: 'Massage Therapy', 'Other recovery': 'Other Recovery' };
  const canon = (t) => ALIAS[t] || t;
  const isRec = (t) => RECOVERY.includes(canon(t));
  const isStrength = (t) => STRENGTH.includes(t);
  const ICONS = { weight: STRENGTH.concat(['Climber', 'Rock Climbing']), walk: ['Walk', 'Hiking', 'Dog Walking', 'Stroller Walking', 'Babywearing', 'Toddlerwearing', 'Commuting', 'Caddying'], swim: ['Swimming', 'Rowing', 'Kayaking', 'Paddleboarding', 'Surfing', 'Water Polo', 'Diving', 'Sailing'], bike: ['Cycling', 'Spin', 'Mountain Biking', 'Assault Bike', 'Motocross'], racket: ['Tennis', 'Badminton', 'Squash', 'Padel', 'Pickleball', 'Table Tennis', 'Paddle Tennis'], stretch: ['Yoga', 'Hot Yoga', 'Pilates', 'Barre', 'Dance', 'Gymnastics', 'Stretching', 'Yoga Nidra'], wave: ['Meditation', 'Breathwork', 'Massage Therapy', 'Percussive Massage', 'Air Compression', 'Red Light Therapy', 'Other Recovery'], flame: ['Sauna', 'Infrared Sauna', 'Steam Room', 'Hot Tub'], drop: ['Ice Bath', 'Cold Shower', 'Cryotherapy'] };
  const icon = (t) => { for (const k in ICONS) if (ICONS[k].includes(t)) return k === 'drop' ? 'wave' : k; return null; };
  const WORN = [['wrist', 'Wrist'], ['bicep', 'Bicep or upper arm'], ['body', 'Body (clothing)'], ['ankle', 'Ankle'], ['other', 'Somewhere else']];

  // ---------- strength exercises ----------
  // Our own list, by the main muscle group. "t" = timed (seconds), "b" = body weight.
  const EXERCISES = [
    ['Chest', [['Bench press'], ['Incline bench press'], ['Dumbbell bench press'], ['Incline dumbbell press'], ['Chest fly'], ['Cable crossover'], ['Push-up', 'b'], ['Dip', 'b'], ['Chest press machine']]],
    ['Back', [['Deadlift'], ['Romanian deadlift'], ['Barbell row'], ['Dumbbell row'], ['Seated cable row'], ['Lat pulldown'], ['Pull-up', 'b'], ['Chin-up', 'b'], ['T-bar row'], ['Back extension', 'b'], ['Face pull']]],
    ['Shoulders', [['Overhead press'], ['Dumbbell shoulder press'], ['Lateral raise'], ['Front raise'], ['Rear delt fly'], ['Upright row'], ['Shrug'], ['Arnold press']]],
    ['Arms', [['Barbell curl'], ['Dumbbell curl'], ['Hammer curl'], ['Preacher curl'], ['Triceps pushdown'], ['Skull crusher'], ['Overhead triceps extension'], ['Close-grip bench press'], ['Wrist curl']]],
    ['Legs', [['Back squat'], ['Front squat'], ['Goblet squat'], ['Leg press'], ['Lunge'], ['Bulgarian split squat'], ['Step-up'], ['Leg extension'], ['Leg curl'], ['Hip thrust'], ['Glute bridge', 'b'], ['Calf raise'], ['Hack squat'], ['Sumo deadlift']]],
    ['Core', [['Plank', 't'], ['Side plank', 't'], ['Crunch', 'b'], ['Sit-up', 'b'], ['Hanging leg raise', 'b'], ['Russian twist'], ['Cable crunch'], ['Ab wheel rollout', 'b'], ['Dead bug', 'b'], ['Pallof press']]],
    ['Full body', [['Clean'], ['Power clean'], ['Snatch'], ['Clean and jerk'], ['Thruster'], ['Kettlebell swing'], ['Burpee', 'b'], ['Turkish get-up'], ['Farmer\'s carry', 't'], ['Sled push', 't'], ['Wall ball'], ['Box jump', 'b'], ['Battle ropes', 't'], ['Medicine ball slam']]],
  ];
  const EX = {}; EXERCISES.forEach((g) => g[1].forEach((x) => { EX[x[0]] = { group: g[0], kind: x[1] || '' }; }));
  // Volume load = reps x weight, summed over every set, as strength coaches count it.
  // Body-weight sets count the extra weight only (0 without), timed sets count no volume.
  const volumeOf = (sets) => (sets || []).reduce((a, s) => a + (s.r || 0) * (s.kg || 0), 0);
  const repsOf = (sets) => (sets || []).reduce((a, s) => a + (s.r || 0), 0);
  const groupsOf = (sets) => { const g = {}; (sets || []).forEach((s) => { const k = (EX[s.x] && EX[s.x].group) || 'Other'; g[k] = (g[k] || 0) + (s.r || 0) * (s.kg || 0); }); return g; };

  // ---------- habits ----------
  // [id, question, amount unit, most, step]. Ids already in use keep their meaning.
  // Our own wording; the range follows WHOOP's journal (160+ behaviours in these areas).
  const HABITS = [
    ['Lifestyle', [['alcohol', 'Alcohol', 'Drinks', 20], ['screen', 'Screen in bed'], ['stress', 'Stressful day'], ['travel', 'Travel'], ['workLate', 'Worked late'], ['daylight', 'Morning daylight', 'Minutes', 240, 5], ['social', 'Time with friends or family'], ['nicotine', 'Nicotine', 'Times', 40], ['cannabis', 'Cannabis'], ['vape', 'Vaping', 'Times', 40], ['jetlag', 'Jet lag'], ['timezone', 'Changed time zone'], ['shift', 'Shift work'], ['night', 'Night shift'], ['outdoors', 'Time outdoors', 'Minutes', 600, 15], ['nature', 'Time in nature'], ['commute', 'Long commute'], ['desk', 'Sat most of the day'], ['standing', 'Standing desk'], ['steps10', 'Walked 10,000 steps'], ['music', 'Played music'], ['reading', 'Read a book'], ['hobby', 'Time on a hobby'], ['learning', 'Learned something new'], ['volunteer', 'Volunteered'], ['family', 'Caring for family'], ['childcare', 'Looked after children'], ['pet', 'Time with a pet'], ['romance', 'Sexual activity'], ['party', 'Late night out'], ['games', 'Video games late'], ['news', 'Read the news before bed'], ['phoneFree', 'Phone-free evening'], ['sunlight', 'Sunlight in the afternoon'], ['heat', 'Very hot day'], ['cold', 'Cold shower or bath', 'Minutes', 60, 1], ['altitude', 'At high altitude'], ['sick2', 'Around sick people']]],
    ['Food and drink', [['caffeine', 'Caffeine after 2 pm', 'Cups', 12], ['caffeineAny', 'Any caffeine', 'Milligrams', 1000, 25], ['lateMeal', 'Late meal'], ['water', 'Drank enough water', 'Glasses', 20], ['protein', 'Enough protein', 'Grams', 400, 10], ['veg', 'Fruit and vegetables', 'Portions', 12], ['sugar', 'Added sugar'], ['fasting', 'Fasting', 'Hours', 72], ['bigMeal', 'Very large meal'], ['spicy', 'Spicy food'], ['dairy', 'Dairy'], ['gluten', 'Gluten'], ['redMeat', 'Red meat'], ['fish', 'Oily fish'], ['processed', 'Processed food'], ['fried', 'Fried food'], ['salty', 'Salty food'], ['fiber', 'High-fibre food'], ['carbsLate', 'Carbs in the evening'], ['vegan', 'Plant-based day'], ['keto', 'Low-carb day'], ['energyDrink', 'Energy drink'], ['soda', 'Soft drink'], ['decaf', 'Decaf only'], ['tea', 'Herbal tea'], ['electrolytes', 'Electrolytes'], ['homeMeal', 'Home-cooked meals'], ['snack', 'Late-night snack'], ['breakfast', 'Ate breakfast'], ['skipMeal', 'Skipped a meal'], ['calories', 'Tracked calories', 'Calories', 6000, 50]]],
    ['Supplements', [['magnesium', 'Magnesium'], ['melatonin', 'Melatonin'], ['vitD', 'Vitamin D'], ['vitC', 'Vitamin C'], ['zinc', 'Zinc'], ['iron', 'Iron'], ['omega3', 'Omega-3'], ['multivitamin', 'Multivitamin'], ['creatine', 'Creatine', 'Grams', 30], ['proteinShake', 'Protein shake', 'Shakes', 6], ['ashwagandha', 'Ashwagandha'], ['probiotic', 'Probiotic'], ['collagen', 'Collagen'], ['b12', 'Vitamin B12'], ['glycine', 'Glycine'], ['theanine', 'L-theanine'], ['cbd', 'CBD'], ['preWorkout', 'Pre-workout'], ['beetroot', 'Beetroot juice'], ['turmeric', 'Turmeric'], ['electrolyteTab', 'Salt tablets']]],
    ['Sleep', [['read', 'Read in bed'], ['ownBed', 'Slept in own bed'], ['shared', 'Shared bed'], ['mask', 'Eye mask'], ['earplugs', 'Ear plugs'], ['coolRoom', 'Cool bedroom'], ['darkRoom', 'Dark bedroom'], ['whiteNoise', 'White noise'], ['fan', 'Fan on'], ['petBed', 'Pet in bed'], ['childWoke', 'Woken by a child'], ['noisy', 'Noisy night'], ['lateBed', 'Went to bed late'], ['sameTime', 'Bed at the usual time'], ['alarm', 'Woke with an alarm'], ['mouthTape', 'Mouth tape'], ['nasalStrip', 'Nasal strip'], ['sleepAid', 'Sleeping pill'], ['hotShower', 'Hot shower before bed'], ['blueBlock', 'Blue-light glasses'], ['windDown', 'Wind-down routine'], ['workBed', 'Worked in bed'], ['phoneBed', 'Phone in the bedroom'], ['tv', 'TV before bed'], ['weightedBlanket', 'Weighted blanket'], ['snoring', 'Snoring'], ['cpap', 'CPAP'], ['dream', 'Vivid dreams'], ['napLate', 'Nap after 3 pm']]],
    ['Recovery', [['stretch', 'Stretching or breathing exercises', 'Minutes', 180, 5], ['meditate', 'Meditation', 'Minutes', 180, 5], ['massage', 'Massage'], ['sauna', 'Sauna', 'Minutes', 120, 5], ['nap', 'Nap', 'Minutes', 240, 10], ['foam', 'Foam rolling'], ['iceBath', 'Ice bath', 'Minutes', 30, 1], ['compression', 'Compression'], ['yogaR', 'Gentle yoga'], ['walkR', 'Easy walk'], ['restDay', 'Rest day'], ['journaling', 'Wrote in a journal'], ['gratitude', 'Gratitude practice'], ['nsdr', 'Non-sleep deep rest'], ['breathwork', 'Breathwork', 'Minutes', 120, 5], ['therapy', 'Talk therapy'], ['redLight', 'Red light therapy'], ['hotBath', 'Hot bath'], ['massageGun', 'Massage gun']]],
    ['Training', [['trainedAM', 'Trained in the morning'], ['trainedPM', 'Trained in the evening'], ['trainedLate', 'Trained within 2 hours of bed'], ['hardDay', 'Hard training day'], ['strengthD', 'Strength training'], ['cardio', 'Cardio'], ['sport', 'Played a sport'], ['race', 'Race or match'], ['newWorkout', 'New kind of workout'], ['outdoorEx', 'Exercised outdoors'], ['heatEx', 'Exercised in the heat'], ['fastedEx', 'Exercised fasted'], ['mobility', 'Mobility work'], ['zone2', 'Easy aerobic session']]],
    ['Mind', [['anxious', 'Felt anxious'], ['happy', 'Felt happy'], ['lonely', 'Felt lonely'], ['angry', 'Felt angry'], ['sad', 'Felt low'], ['motivated', 'Felt motivated'], ['focused', 'Deep work'], ['overwhelmed', 'Felt overwhelmed'], ['conflict', 'Conflict with someone'], ['deadline', 'Deadline'], ['examDay', 'Exam or big event'], ['creative', 'Creative work'], ['prayer', 'Prayer'], ['laughter', 'Laughed a lot'], ['mindful', 'Mindful moment']]],
    ['Health', [['sick', 'Feeling ill'], ['pain', 'Pain or injury'], ['medicine', 'Medicine'], ['sore', 'Sore muscles'], ['fever', 'Fever'], ['congested', 'Congested'], ['headache', 'Headache'], ['allergy', 'Allergies'], ['stomach', 'Upset stomach'], ['vaccine', 'Vaccine'], ['antibiotic', 'Antibiotics'], ['painkiller', 'Painkiller'], ['antihistamine', 'Antihistamine'], ['injury', 'New injury'], ['surgery', 'Surgery or procedure'], ['dehydrated', 'Felt dehydrated'], ['hungover', 'Hungover'], ['covid', 'Covid'], ['bloodTest', 'Blood test'], ['doctor', 'Saw a doctor'], ['dental', 'Dental work'], ['skin', 'Skin flare-up'], ['asthma', 'Asthma symptoms'], ['migraine', 'Migraine'], ['backPain', 'Back pain'], ['jointPain', 'Joint pain']]],
    ['Cycle', [['period', 'On my period'], ['cramps', 'Cramps'], ['pms', 'PMS'], ['birthControl', 'Hormonal birth control'], ['hrt', 'Hormone therapy'], ['hotFlash', 'Hot flashes'], ['nightSweats', 'Night sweats'], ['breastfeeding', 'Breastfeeding'], ['pregnant', 'Pregnant']]],
  ];
  const AMT = {}; HABITS.forEach((g) => g[1].forEach((q) => { if (q[2]) AMT[q[0]] = [q[2], q[3], q[4] || 1]; }));
  // the shape app.js reads: [category, [[id, question], ...]]
  const CATALOG = HABITS.map((g) => [g[0], g[1].map((q) => [q[0], q[1]])]);
  let hCat = 'All';

  // ---------- small helpers ----------
  const pad = (n) => String(n).padStart(2, '0');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const local = (t) => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const parseLocal = (v) => { const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(v || ''); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime() : null; };
  const keyOf = (t) => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const clock = (t) => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const n0 = (v) => (v == null || !isFinite(v) ? '--' : Math.round(v).toLocaleString('en-GB'));
  const n1 = (v) => (v == null || !isFinite(v) ? '--' : (Math.round(v * 10) / 10).toFixed(1));
  const OWN = ['id', 'type', 'start', 'end', 'routeTol', 'recovery', 'worn', 'vol', 'sets', 'route', 'from', 'found', 'hide'];
  const own = (a) => { const o = {}; OWN.forEach((k) => { if (a[k] !== undefined) o[k] = a[k]; }); return o; };
  const typeOptions = (sel, blank) => (blank ? '<option value="">Choose</option>' : '') + '<optgroup label="Sports and training">' + SPORTS.map((x) => '<option' + (x === sel ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</optgroup><optgroup label="Recovery (no strain)">' + RECOVERY.map((x) => '<option' + (x === sel ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</optgroup>' + (sel && !SPORTS.includes(sel) && !RECOVERY.includes(sel) ? '<option selected>' + esc(sel) + '</option>' : '');
  const WORN_KEY = 'strap.worn.v1', CYCLE_KEY = 'strap.cycle.v1', ROUTE_KEY = 'strap.route.now.v1', RECENT_KEY = 'strap.types.recent.v1';
  const wornOptions = (sel) => WORN.map((w) => '<option value="' + w[0] + '"' + (w[0] === sel ? ' selected' : '') + '>' + w[1] + '</option>').join('');
  const wornName = (k) => (WORN.find((w) => w[0] === k) || [0, ''])[1];
  const msg = (id, t) => { const e = document.getElementById(id); if (e) e.textContent = t; };
  const val = (id) => { const e = document.getElementById(id); return e ? e.value : ''; };
  const recent = () => C.read(RECENT_KEY, ['Walk', 'Run', 'Strength', 'Tennis', 'Stretching']);
  const used = (t) => C.write(RECENT_KEY, [t].concat(recent().filter((x) => x !== t)).slice(0, 6));

  // ---------- routes (GPS) ----------
  // Encoded like Google's polyline format, with a third number for seconds since
  // the start: about 10 characters a point. A point is kept every 15 m or 30 s.
  function encode(pts) {
    let out = '', last = [0, 0, 0];
    const one = (v) => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
    pts.forEach((p) => { const q = [Math.round(p[1] * 1e5), Math.round(p[2] * 1e5), Math.round(p[0])]; out += one(q[0] - last[0]) + one(q[1] - last[1]) + one(q[2] - last[2]); last = q; });
    return out;
  }
  function decode(str) {
    const pts = [], v = [0, 0, 0]; let i = 0;
    while (i < str.length) {
      for (let k = 0; k < 3; k++) { let r = 0, s = 0, b; do { b = str.charCodeAt(i++) - 63; r |= (b & 0x1f) << s; s += 5; } while (b >= 0x20); v[k] += r & 1 ? ~(r >> 1) : r >> 1; }
      pts.push([v[2], v[0] / 1e5, v[1] / 1e5]);
    }
    return pts; // [secs, lat, lon]
  }
  // Fewer points on straight stretches (Douglas-Peucker, tol in metres), so long routes stay small.
  function simplify(pts, tol) {
    if (pts.length < 3) return pts.slice();
    const k = Math.cos((pts[0][1] * Math.PI) / 180), xy = pts.map((p) => [p[2] * 111320 * k, p[1] * 110540]), keep = new Uint8Array(pts.length), stack = [[0, pts.length - 1]];
    keep[0] = keep[pts.length - 1] = 1;
    while (stack.length) {
      const [a, b] = stack.pop(), A = xy[a], B = xy[b], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1e-9; let far = -1, at = 0;
      for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * xy[i][0] - dx * xy[i][1] + B[0] * A[1] - B[1] * A[0]) / L; if (d > far) { far = d; at = i; } }
      if (far > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  }
  // The day's journal entry must stay under the cloud's size limit (functions/api/sync.js), so a
  // route gets as many characters as the rest of the day leaves free. The full route stays on the phone.
  const LIMIT = 20000;
  function fitRoute(pts, room) {
    let tol = 3, enc = encode(simplify(pts, tol));
    while (enc.length > room && tol < 500) { tol *= 1.4; enc = encode(simplify(pts, tol)); }
    return { route: enc, tol: Math.round(tol) };
  }
  const metres = (a, b) => { const R = 6371000, r = Math.PI / 180, dl = (b[1] - a[1]) * r, dn = (b[2] - a[2]) * r, x = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
  const distance = (pts) => pts.reduce((a, p, i) => a + (i ? metres(pts[i - 1], p) : 0), 0);
  let watch = null;
  function watchRoute() {
    wake(true);
    if (watch != null || !navigator.geolocation) return;
    watch = navigator.geolocation.watchPosition((pos) => {
      const run = C.read(C.RUN, null); if (!run || !run.route) return stopWatch();
      const c = pos.coords, r = C.read(ROUTE_KEY, { start: run.start, pts: [] }); if (r.start !== run.start) { r.start = run.start; r.pts = []; }
      if (c.accuracy > 60) { r.err = 'Waiting for a closer location fix...'; return C.write(ROUTE_KEY, r); }
      const p = [(pos.timestamp - run.start) / 1000, c.latitude, c.longitude], q = r.pts[r.pts.length - 1];
      if (q && metres(q, p) < 15 && p[0] - q[0] < 30) return;
      r.pts.push(p); r.err = ''; C.write(ROUTE_KEY, r);
      const el = document.getElementById('lgGps'); if (el) el.textContent = gpsLine(r);
    }, (err) => {
      const r = C.read(ROUTE_KEY, { pts: [] }); r.err = err.code === 1 ? 'Location was not allowed, so no route is being recorded.' : 'Location isn\'t available right now.'; C.write(ROUTE_KEY, r);
      const el = document.getElementById('lgGps'); if (el) el.textContent = r.err;
      if (err.code === 1) stopWatch();
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
  }
  // Phones pause web GPS once the screen locks, so the screen stays on while a route is recorded (Gemini's advice).
  let lock = null;
  async function wake(on) {
    try { if (on && !lock && navigator.wakeLock && document.visibilityState === 'visible') { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } else if (!on && lock) { await lock.release(); lock = null; } } catch (e) { lock = null; }
  }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { const r = C && C.read(C.RUN, null); if (r && r.route) wake(true); });
  function stopWatch() { if (watch != null && navigator.geolocation) navigator.geolocation.clearWatch(watch); watch = null; wake(false); }
  const gpsLine = (r) => (r.err ? r.err : r.pts.length ? 'Route: ' + (distance(r.pts) / 1000).toFixed(2) + ' km, ' + r.pts.length + ' points' : 'Waiting for your location...');
  function routeSvg(pts) {
    if (pts.length < 2) return '';
    const la = pts.map((p) => p[1]), lo = pts.map((p) => p[2]), mid = (Math.min(...la) + Math.max(...la)) / 2, k = Math.cos((mid * Math.PI) / 180);
    const x0 = Math.min(...lo), y1 = Math.max(...la), w = (Math.max(...lo) - x0) * k || 1e-6, h = (y1 - Math.min(...la)) || 1e-6, s = 300 / Math.max(w, h);
    const xy = pts.map((p) => [(20 + (p[2] - x0) * k * s + (300 - w * s) / 2).toFixed(1), (20 + (y1 - p[1]) * s + (300 - h * s) / 2).toFixed(1)]);
    return '<svg class="lgRoute" viewBox="0 0 340 340" role="img" aria-label="Route shape"><polyline points="' + xy.map((q) => q.join(',')).join(' ') + '"/><circle class="a" cx="' + xy[0][0] + '" cy="' + xy[0][1] + '" r="6"/><circle class="b" cx="' + xy[xy.length - 1][0] + '" cy="' + xy[xy.length - 1][1] + '" r="6"/></svg>';
  }

  // ---------- cloud copy of full routes ----------
  // The journal holds a thinner route; every point goes to /api/routes (main key only), and a
  // new or cleared phone fetches the full route of any activity that has a route in its journal.
  const FULL = 'strap.route.full.', SENT = 'strap.route.sent.v1';
  async function syncRoutes() {
    let key = ''; try { key = localStorage.getItem('strap.cloud.key') || ''; } catch (e) { return; }
    if (!C || !key || C.sample() || location.protocol !== 'https:' || syncRoutes.on) return;
    syncRoutes.on = true;
    const head = { 'content-type': 'application/json', authorization: 'Bearer ' + key }, sent = C.read(SENT, {});
    try {
      const mine = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(FULL)) mine.push(Number(k.slice(FULL.length))); }
      for (const start of mine) {
        const data = C.read(FULL + start, null); if (!data || sent[start] === data.length) continue;
        const r = await fetch('/api/routes', { method: 'POST', headers: head, body: JSON.stringify({ route: { start, day: keyOf(start), data } }) });
        if (!r.ok) break; // tried again later
        sent[start] = data.length; C.write(SENT, sent);
      }
      const all = C.journalAll(), want = [];
      Object.keys(all).forEach((k) => ((all[k].answers && all[k].answers._acts) || []).forEach((a) => { if (a.route && !mine.includes(a.start)) want.push(a.start); }));
      if (want.length) {
        const r = await fetch('/api/routes', { headers: head }); if (!r.ok) return;
        for (const x of (await r.json()).routes || []) {
          if (!want.includes(x.start)) continue;
          const one = await fetch('/api/routes?start=' + x.start, { headers: head }); if (!one.ok) continue;
          const got = await one.json(); if (got.data && C.write(FULL + x.start, got.data)) { sent[x.start] = got.data.length; C.write(SENT, sent); }
        }
      }
    } catch (e) { /* offline: tried again later */ } finally { syncRoutes.on = false; }
  }

  // ---------- Strava file ----------
  // GPX with heart rate when there is a route, TCX with heart rate when there isn't.
  // Strava accepts both by upload. Made on the phone; nothing is sent anywhere.
  const iso = (t) => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const xmlEsc = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
  const STRAVA = { Walk: 'Walking', Run: 'Running', Cycling: 'Biking', 'Mountain Biking': 'Biking', Spin: 'Biking' };
  function fileOf(a, hr) {
    const full = typeof localStorage !== 'undefined' && a.route ? C && C.read(FULL + a.start, null) : null, pts = full ? decode(full) : a.route ? decode(a.route) : [], name = xmlEsc(a.type || 'Activity');
    const hrAt = (t) => { let lo = 0, hi = hr.length - 1, best = null; while (lo <= hi) { const m = (lo + hi) >> 1; if (hr[m][0] < t) lo = m + 1; else hi = m - 1; } [lo - 1, lo].forEach((i) => { if (hr[i] && Math.abs(hr[i][0] - t) < 10000 && (!best || Math.abs(hr[i][0] - t) < Math.abs(best[0] - t))) best = hr[i]; }); return best ? best[1] : null; };
    if (pts.length > 1) {
      return { name: 'activity.gpx', type: 'application/gpx+xml', text: '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Strap" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">\n<metadata><time>' + iso(a.start) + '</time></metadata>\n<trk><name>' + name + '</name><type>' + xmlEsc(STRAVA[a.type] || a.type || 'Other') + '</type><trkseg>\n' +
        pts.map((p) => { const t = a.start + p[0] * 1000, h = hrAt(t); return '<trkpt lat="' + p[1].toFixed(6) + '" lon="' + p[2].toFixed(6) + '"><time>' + iso(t) + '</time>' + (h ? '<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>' + h + '</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions>' : '') + '</trkpt>'; }).join('\n') + '\n</trkseg></trk>\n</gpx>\n' };
    }
    const beats = hr.filter((x) => x[0] >= a.start && x[0] <= a.end), step = Math.max(1, Math.ceil(beats.length / 7200)), sport = /Run|Walk|Hik/.test(a.type || '') ? 'Running' : /Cycl|Bik|Spin/.test(a.type || '') ? 'Biking' : 'Other';
    return { name: 'activity.tcx', type: 'application/vnd.garmin.tcx+xml', text: '<?xml version="1.0" encoding="UTF-8"?>\n<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">\n<Activities><Activity Sport="' + sport + '"><Id>' + iso(a.start) + '</Id><Lap StartTime="' + iso(a.start) + '"><TotalTimeSeconds>' + Math.round((a.end - a.start) / 1000) + '</TotalTimeSeconds><DistanceMeters>0</DistanceMeters>' + (a.kcal ? '<Calories>' + Math.round(a.kcal) + '</Calories>' : '<Calories>0</Calories>') + '<Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod><Track>\n' +
      beats.filter((_, i) => i % step === 0).map((x) => '<Trackpoint><Time>' + iso(x[0]) + '</Time><HeartRateBpm><Value>' + Math.round(x[1]) + '</Value></HeartRateBpm></Trackpoint>').join('\n') + '\n</Track><Notes>' + name + '</Notes></Lap></Activity></Activities>\n</TrainingCenterDatabase>\n' };
  }
  async function exportAct(a) {
    let hr = [];
    try { const d = await C.store().range(a.start - 10000, a.end + 10000); hr = (d && d.hr) || []; } catch (e) { hr = []; }
    const f = fileOf(a, hr), blob = new Blob([f.text], { type: f.type }), stamp = keyOf(a.start) + '-' + clock(a.start).replace(':', ''), name = 'strap-' + (a.type || 'activity').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + stamp + '.' + f.name.split('.')[1];
    const file = typeof File === 'function' ? new File([blob], name, { type: f.type }) : null;
    try { if (file && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return 'Shared ' + name + '.'; } } catch (e) { if (e && e.name === 'AbortError') return ''; }
    const url = URL.createObjectURL(blob), l = Object.assign(document.createElement('a'), { href: url, download: name }); document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
    return 'Saved ' + name + (hr.length ? '' : ' (no heart rate was recorded then)') + '. Upload it at strava.com > Upload activity > File.';
  }

  // ---------- saving activities ----------
  function checkTimes(start, end, list, skip) {
    if (!start || !end) return 'Please enter when it started and ended.';
    if (end <= start) return 'The end must be after the start.';
    if (end > Date.now() + MIN) return 'Both times must be in the past.';
    if (end - start > 2 * DAY) return 'An activity can last up to 48 hours.';
    if (list.some((x) => !x.hide && x !== skip && x.start < end && x.end > start)) return 'Another activity you logged already covers part of that time.';
    return '';
  }
  function logNew() {
    const type = val('lgType'), start = parseLocal(val('lgFrom')), end = parseLocal(val('lgTo')), key = start ? keyOf(start) : null;
    if (!type) return msg('lgMsg', 'Please choose an activity.');
    const bad = checkTimes(start, end, key ? C.actsOf(key).concat(key !== keyOf(end || start) ? C.actsOf(keyOf(end)) : []) : []); if (bad) return msg('lgMsg', bad);
    const a = { id: Date.now(), type, start, end, worn: val('lgWorn') || 'wrist' }; if (isRec(type)) a.recovery = true;
    C.write(WORN_KEY, a.worn); used(type);
    Promise.resolve(C.saveActs(key, C.actsOf(key).concat(a))).then(() => { fromAct = isStrength(type); C.openAct(key, start, fromAct ? 'strength' : 'activity'); });
  }
  function saveEdit() {
    const view = C.view(), a = C.actNow(C.dayOf(view)); if (!a) return C.show('today');
    const type = val('lgType'), start = parseLocal(val('lgFrom')), end = parseLocal(val('lgTo'));
    if (!type) return msg('lgMsg', 'Please choose an activity.');
    const key = start ? keyOf(start) : view, mine = C.actsOf(view);
    const rest = mine.filter((x) => x.start !== a.start && !(x.hide && a.found && x.start === a.found[0]));
    const bad = checkTimes(start, end, key === view ? rest : C.actsOf(key)); if (bad) return msg('lgMsg', bad);
    const gone = a.id && a.from !== 'found' ? [] : [{ id: Date.now() + 1, hide: true, start: a.found ? a.found[0] : a.start, end: a.found ? a.found[1] : a.end }]; // a detected one would come back
    const from = !a.id || a.from === 'found' ? 'found' : a.id === a.start ? 'live' : a.from;
    const was = own(mine.find((x) => x.start === a.start) || {}), n = Object.assign({}, was, { id: a.id || Date.now(), type, start, end, worn: val('lgWorn') || was.worn || 'wrist' });
    if (isRec(type)) n.recovery = true; else delete n.recovery;
    if (from) n.from = from; if (from === 'found') n.found = a.found || [a.start, a.end];
    edit = false; used(type);
    const done = key === view ? C.saveActs(view, rest.concat(gone, [n])) : Promise.all([C.saveActs(view, rest.concat(gone)), C.saveActs(key, C.actsOf(key).concat(n))]);
    Promise.resolve(done).then(() => C.openAct(key, start, 'activity'));
  }
  // Writes one change to the open activity's own entry.
  function patchOpen(fn) {
    const view = C.view(), a = C.actNow(C.dayOf(view)); if (!a || !a.id) return false;
    const fix = (x) => { if (x.sets && x.sets.length) x.vol = Math.round(volumeOf(x.sets)); else delete x.vol; return x; };
    const list = C.actsOf(view).map((x) => (x.start === a.start && !x.hide ? fix(fn(Object.assign({}, x))) : x)); C.saveActs(view, list); return true;
  }

  // ---------- screens ----------
  let edit = false, logType = '', fromAct = false; // fromAct: Strength Trainer shows one activity's sets, else the list
  const fields = (a, blank) => {
    const s = a ? a.start : null, e = a ? a.end : null;
    return '<div class="fields lgF"><label class="w">Activity<select id="lgType">' + typeOptions(a ? a.type : logType, blank) + '</select></label>' +
      '<label class="w">Started<input type="datetime-local" id="lgFrom" value="' + (s ? local(s) : '') + '"></label><label class="w">Ended<input type="datetime-local" id="lgTo" value="' + (e ? local(e) : '') + '"></label>' +
      '<label class="w">Where the band was worn<select id="lgWorn">' + wornOptions((a && a.worn) || C.read(WORN_KEY, 'wrist')) + '</select></label></div>';
  };
  const screens = {
    log() {
      const view = C.view(), now = Date.now(), base = view === C.today() ? Math.floor((now - 60 * MIN) / (5 * MIN)) * 5 * MIN : new Date(C.S.dayStart(view) + 18 * 3600000).getTime();
      const a = { type: logType || recent()[0], start: base, end: Math.min(base + 60 * MIN, now) };
      return C.dayNav() + C.card('Add a past activity', '<div class="lgChips">' + recent().map((t) => '<button class="ghost" data-lgtype="' + esc(t) + '" aria-pressed="' + (t === a.type) + '">' + esc(t) + '</button>').join('') + '</div>' + fields(a) +
        '<div class="row"><button class="primary" id="lgSave">Save activity</button></div><p class="note" id="lgMsg">It may run past midnight. Strain is worked out from the heart rate recorded then. Recovery activities, such as sauna or stretching, add no strain.</p>');
    },
    strength() {
      const view = C.view(), a = fromAct && C.actNow(C.dayOf(view));
      if (!a) return history();
      const sets = a.sets || [], byEx = [];
      sets.forEach((s, i) => { let g = byEx.find((x) => x[0] === s.x); if (!g) byEx.push((g = [s.x, []])); g[1].push([s, i]); });
      const vol = volumeOf(sets), groups = groupsOf(sets), top = Math.max(1, ...Object.values(groups)), prev = lastSession(a);
      const exList = EXERCISES.map((g) => '<optgroup label="' + g[0] + '">' + g[1].map((x) => '<option>' + esc(x[0]) + '</option>').join('') + '</optgroup>').join('');
      return '<p class="aw">' + esc(a.type || 'Activity') + '<br><span>' + C.dateOf(view, { weekday: 'long', day: 'numeric', month: 'long' }) + ', ' + clock(a.start) + ' to ' + clock(a.end) + '</span></p>' +
        '<div class="as"><div><div class="num">' + sets.length + '</div><div class="lab">Sets</div></div><div><div class="num">' + n0(repsOf(sets)) + '</div><div class="lab">Reps</div></div><div><div class="num">' + n0(vol) + '<small>kg</small></div><div class="lab">Volume load</div></div></div>' +
        (Object.keys(groups).length ? C.card('Volume by muscle group', Object.keys(groups).sort((x, y) => groups[y] - groups[x]).map((k) => '<div class="lgBar"><span>' + k + '</span><i><b style="width:' + Math.max(2, (100 * groups[k]) / top) + '%"></b></i><span class="num">' + n0(groups[k]) + '</span></div>').join('') + (prev ? '<p class="note">Last session (' + C.dateOf(keyOf(prev.start), { day: 'numeric', month: 'short' }) + '): ' + n0(volumeOf(prev.sets)) + ' kg.</p>' : '')) : '') +
        byEx.map((g) => C.card(esc(g[0]) + (EX[g[0]] ? ' <span class="dimt">' + EX[g[0]].group + '</span>' : ''), '<div class="lgSets"><span class="lab">Set</span><span class="lab">Reps</span><span class="lab">' + (EX[g[0]] && EX[g[0]].kind === 't' ? 'Seconds' : 'kg') + '</span><span></span>' +
          g[1].map((p, n) => '<span class="num">' + (n + 1) + '</span><input type="number" inputmode="numeric" min="0" max="999" data-lgset="' + p[1] + '" data-f="r" value="' + (p[0].r != null ? p[0].r : '') + '" aria-label="Reps"><input type="number" inputmode="decimal" min="0" max="999" step="0.5" data-lgset="' + p[1] + '" data-f="' + (EX[g[0]] && EX[g[0]].kind === 't' ? 's' : 'kg') + '" value="' + ((EX[g[0]] && EX[g[0]].kind === 't' ? p[0].s : p[0].kg) != null ? (EX[g[0]] && EX[g[0]].kind === 't' ? p[0].s : p[0].kg) : '') + '" aria-label="' + (EX[g[0]] && EX[g[0]].kind === 't' ? 'Seconds' : 'Weight in kg') + '"><button class="lgX" data-lgdel="' + p[1] + '" aria-label="Remove set">' + C.ic('cross') + '</button>').join('') +
          '</div><button class="ghost" data-lgadd="' + esc(g[0]) + '">+ Add a set</button>')).join('') +
        C.card('Add an exercise', '<div class="fields"><label class="w">Exercise<select id="lgEx">' + exList + '</select></label><label class="w">Or type your own<input id="lgExOwn" maxlength="40" placeholder="Name"></label></div><div class="row"><button class="primary" id="lgExGo">Add</button>' + (prev && !sets.length ? '<button class="ghost" id="lgCopy">Copy last session</button>' : '') + '</div>' +
          '<p class="note" id="lgMsg">Volume load is reps times weight, added up over every set. Body-weight moves count only added weight. Timed moves count no volume.</p>');
    },
    cycle() {
      const st = cycleState(), all = C.journalAll(), v = C.view(), e = (all[v] && all[v].answers && all[v].answers._cycle) || {};
      const toggles = '<section class="card rows" style="margin-top:0">' + sw('lgCycOn', 'Track my menstrual cycle', st.on) + sw('lgPregOn', 'Pregnancy', st.preg) + '</section>';
      if (!st.on && !st.preg) return toggles + '<p class="note">Off unless you turn it on. What you enter stays in your journal, on this phone and in your own cloud copy.</p>';
      const out = [toggles];
      if (st.on) {
        const c = cycleStats(), FLOW = [['', 'None'], ['spot', 'Spotting'], ['light', 'Light'], ['medium', 'Medium'], ['heavy', 'Heavy']], SYM = ['Cramps', 'Headache', 'Bloating', 'Tender breasts', 'Acne', 'Tiredness', 'Low mood', 'Cravings', 'Back pain', 'Nausea', 'Hot flashes', 'Trouble sleeping'];
        out.push(C.dayNav() + C.card('Today\'s entry', '<div class="lab" style="margin-bottom:8px">Bleeding</div><div class="seg lgSeg">' + FLOW.map((f) => '<button data-lgflow="' + f[0] + '" aria-pressed="' + ((e.flow || '') === f[0]) + '">' + f[1] + '</button>').join('') + '</div>' +
          '<div class="lab" style="margin:16px 0 8px">Symptoms</div><div class="lgChips">' + SYM.map((s) => '<button class="ghost" data-lgsym="' + esc(s) + '" aria-pressed="' + ((e.sym || []).includes(s)) + '">' + s + '</button>').join('') + '</div>'));
        out.push(C.card('Your cycle', c.starts.length ? '<div class="as"><div><div class="num">' + (c.day || '--') + '</div><div class="lab">Cycle day</div></div><div><div class="num">' + (c.len ? n0(c.len) : '--') + '</div><div class="lab">Avg. length</div></div><div><div class="num">' + (c.next ? C.dateOf(c.next, { day: 'numeric', month: 'short' }) : '--') + '</div><div class="lab">Next period</div></div></div>' +
          '<p class="sub">Phase: <b>' + c.phase + '</b>.' + (c.len ? '' : ' The length and next date show once two periods are logged.') + ' Ovulation is placed 14 days before the next period, a textbook estimate, not a measurement.</p>' + phaseTable(c) : '<p class="sub">Log the first day of bleeding to start. Phases, the next period and how your recovery, HRV and resting heart rate change through the cycle appear once periods are logged.</p>'));
      }
      if (st.preg) {
        const due = st.due, wk = due ? Math.floor((280 - Math.round((C.S.dayStart(due) - C.S.dayStart(C.today())) / DAY)) / 7) : null;
        out.push(C.card('Pregnancy', '<div class="fields"><label class="w">Due date<input type="date" id="lgDue" value="' + (due || '') + '"></label></div><div class="row"><button class="primary" id="lgDueGo">Save</button></div>' +
          (wk != null && wk >= 0 && wk <= 45 ? '<div class="as"><div><div class="num">' + wk + '</div><div class="lab">Week</div></div><div><div class="num">' + (wk < 14 ? '1st' : wk < 28 ? '2nd' : '3rd') + '</div><div class="lab">Trimester</div></div><div><div class="num">' + Math.max(0, Math.round((C.S.dayStart(due) - C.S.dayStart(C.today())) / DAY)) + '</div><div class="lab">Days to go</div></div></div>' + pregTable(due) : '') +
          '<p class="note">Resting heart rate usually rises and HRV falls through pregnancy, so the weekly averages here are worth more than single days. Not medical advice.</p>'));
      }
      return out.join('');
    },
  };
  const sw = (id, label, on) => '<div class="m"><span class="nm">' + label + '</span><button class="lgSw" id="' + id + '" role="switch" aria-checked="' + !!on + '" aria-label="' + label + '"><i></i></button></div>';

  function history() {
    const all = C.journalAll(), rows = [];
    Object.keys(all).sort().reverse().slice(0, 400).forEach((k) => ((all[k].answers && all[k].answers._acts) || []).forEach((a) => { if (!a.hide && (isStrength(a.type) || (a.sets && a.sets.length))) rows.push([k, a]); }));
    const vols = rows.map((r) => volumeOf(r[1].sets)), top = Math.max(1, ...vols);
    return C.card('Strength sessions', rows.length ? rows.slice(0, 40).map((r, i) => '<button class="lgRow" data-lgopen="' + r[0] + '|' + r[1].start + '"><span>' + C.dateOf(r[0], { weekday: 'short', day: 'numeric', month: 'short' }) + '<br><small class="dimt">' + esc(r[1].type) + ', ' + (r[1].sets || []).length + ' sets</small></span><i><b style="width:' + Math.max(2, (100 * vols[i]) / top) + '%"></b></i><span class="num">' + n0(vols[i]) + '<small> kg</small></span></button>').join('') : '<p class="sub">No strength sessions yet. Log one, then add each exercise with its sets, reps and weight.</p>') +
      '<button class="primary" id="lgNewStrength" style="margin-top:12px">Log a strength session</button>';
  }
  function lastSession(a) {
    const all = C.journalAll(); let best = null;
    Object.keys(all).forEach((k) => ((all[k].answers && all[k].answers._acts) || []).forEach((x) => { if (!x.hide && x.start < a.start && x.sets && x.sets.length && (!best || x.start > best.start)) best = x; }));
    return best;
  }

  // ---------- cycle ----------
  function cycleState() {
    const s = C.read(CYCLE_KEY, {}), all = C.journalAll(); let due = null, dueAt = 0, any = false;
    Object.keys(all).forEach((k) => { const A = all[k].answers || {}; if (A._cycle) any = true; if (A._preg && all[k].updated >= dueAt) { due = A._preg.due || null; dueAt = all[k].updated || 0; } });
    return { on: s.on != null ? s.on : any, preg: s.preg != null ? s.preg : !!due, due };
  }
  function cycleStats() {
    const all = C.journalAll(), bleed = Object.keys(all).filter((k) => { const c = all[k].answers && all[k].answers._cycle; return c && c.flow && c.flow !== 'spot'; }).sort();
    const starts = bleed.filter((k) => !bleed.includes(C.S.addDays(k, -1)) && !bleed.includes(C.S.addDays(k, -2)));
    const gaps = starts.slice(1).map((k, i) => Math.round((C.S.dayStart(k) - C.S.dayStart(starts[i])) / DAY)).filter((g) => g >= 15 && g <= 60).slice(-6);
    const len = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null, last = starts[starts.length - 1], t = C.today();
    const day = last ? Math.round((C.S.dayStart(t) - C.S.dayStart(last)) / DAY) + 1 : null, next = last && len ? C.S.addDays(last, Math.round(len)) : null;
    const phaseOf = (d, L) => (d == null ? 'Unknown' : bleed.includes(d.k) ? 'Menstrual' : !L ? (d.n <= 13 ? 'Follicular' : 'Luteal (estimated)') : d.n < L - 16 ? 'Follicular' : d.n <= L - 12 ? 'Ovulation (estimated)' : 'Luteal');
    return { starts, len, day, next, bleed, phase: day ? phaseOf({ k: t, n: day }, len) : 'Unknown', phaseOf };
  }
  function phaseTable(c) {
    if (c.starts.length < 2) return '';
    const L = c.len || 28, sum = {}, days = C.days();
    days.forEach((d) => { const s = c.starts.filter((k) => k <= d.day).pop(); if (!s) return; const n = Math.round((C.S.dayStart(d.day) - C.S.dayStart(s)) / DAY) + 1; if (n > 60) return; const p = c.phaseOf({ k: d.day, n }, L).replace(/ \(estimated\)/, ''); const x = (sum[p] = sum[p] || { r: [], h: [], z: [] }); if (d.recovery != null) x.r.push(d.recovery); if (d.hrv != null) x.h.push(d.hrv); if (d.rest != null) x.z.push(d.rest); });
    const m = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null), ph = ['Menstrual', 'Follicular', 'Ovulation', 'Luteal'].filter((p) => sum[p]);
    if (!ph.length) return '';
    return '<table class="lgT"><tr><th>Phase</th><th>Recovery</th><th>HRV</th><th>Resting HR</th></tr>' + ph.map((p) => '<tr><td>' + p + '</td><td>' + (m(sum[p].r) == null ? '--' : n0(m(sum[p].r)) + '%') + '</td><td>' + n0(m(sum[p].h)) + '</td><td>' + n0(m(sum[p].z)) + '</td></tr>').join('') + '</table><p class="note">Averages of your own days in each phase.</p>';
  }
  function pregTable(due) {
    const start = C.S.addDays(due, -280), w = {}, days = C.days();
    days.forEach((d) => { if (d.day < start || d.day > C.today()) return; const k = Math.floor((C.S.dayStart(d.day) - C.S.dayStart(start)) / (7 * DAY)); const x = (w[k] = w[k] || { h: [], z: [] }); if (d.hrv != null) x.h.push(d.hrv); if (d.rest != null) x.z.push(d.rest); });
    const m = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null), ks = Object.keys(w).map(Number).sort((a, b) => b - a).slice(0, 12);
    return ks.length ? '<table class="lgT"><tr><th>Week</th><th>HRV</th><th>Resting HR</th></tr>' + ks.map((k) => '<tr><td>' + k + '</td><td>' + n0(m(w[k].h)) + '</td><td>' + n0(m(w[k].z)) + '</td></tr>').join('') + '</table>' : '';
  }

  // ---------- pieces that app.js places on its own screens ----------
  // The "Start an activity" card on Add.
  function startCard() {
    const r = recent();
    return C.card('Start an activity', '<div class="sports">' + r.map((x) => '<button class="ghost" data-lgstart="' + esc(x) + '">' + esc(x) + '</button>').join('') + '</div>' +
      '<div class="fields lgF"><label class="w">Or choose any activity<select id="lgStartType">' + typeOptions(r[0]) + '</select></label></div>' +
      '<label class="lgChk"><input type="checkbox" id="lgGpsOn"' + (C.read('strap.gps.want.v1', false) ? ' checked' : '') + '> Record my route (GPS). Your phone asks first, and the screen stays on.</label>' +
      '<div class="row"><button class="primary" id="lgStartGo">Start</button></div><p class="note">Keep this page open and the band connected to record heart rate' + (navigator.geolocation ? ' and the route' : '') + '.</p>');
  }
  // Under the running activity's card.
  function runExtra() {
    const run = C.read(C.RUN, null); if (!run) return '';
    if (run.route) watchRoute();
    return run.route ? '<p class="note" id="lgGps">' + esc(gpsLine(C.read(ROUTE_KEY, { pts: [] }))) + '</p>' : '';
  }
  // On an activity's own screen: route, strength summary, and the ⋯ menu.
  function actPanel(a, sample) {
    const out = [];
    if (a.recovery) out.push('<p class="note">A recovery activity: it adds no strain, as in WHOOP' + (a.secs ? ', and its heart rate is left out of the day\'s strain' : '') + '.</p>');
    if (a.worn && a.worn !== 'wrist') out.push('<p class="note">Band worn on the ' + esc(wornName(a.worn).toLowerCase()) + '.</p>');
    if (a.route) { const pts = decode(a.route), km = distance(pts) / 1000, mins = (a.end - a.start) / MIN; out.push(C.card('Route', routeSvg(pts) + '<div class="as"><div><div class="num">' + km.toFixed(2) + '<small>km</small></div><div class="lab">Distance</div></div><div><div class="num">' + (km > 0.05 ? Math.floor(mins / km) + ':' + pad(Math.round((mins / km % 1) * 60) % 60) : '--') + '</div><div class="lab">Pace /km</div></div><div><div class="num">' + (mins > 0 ? n1(km / (mins / 60)) : '--') + '</div><div class="lab">km/h</div></div></div><p class="note">Recorded on this phone. Kept with your journal, never shared unless you export it.' + (a.routeTol ? ' To fit the cloud copy, straight stretches keep fewer points (within ' + a.routeTol + ' m); every point stays on this phone for the Strava file.' : '') + '</p>')); }
    if (a.sets && a.sets.length) out.push('<button class="card lgSum" data-tab="strength" data-lgact="1"><span><b>Strength Trainer</b><br><small class="dimt">' + a.sets.length + ' sets, ' + n0(repsOf(a.sets)) + ' reps</small></span><span class="num">' + n0(volumeOf(a.sets)) + '<small> kg</small></span></button>');
    else if (!sample && a.id && isStrength(a.type)) out.push('<button class="ghost" data-tab="strength" data-lgact="1" style="margin-bottom:12px">+ Add exercises, sets and weights</button>');
    if (sample) return out.join('');
    if (!a.id || edit) out.push('<section class="card" id="lgEditBox"><h2>' + (a.id ? 'Edit activity' : 'What was it?') + '</h2>' + fields(a, !a.type) + '<div class="row"><button class="primary" id="lgEdit">Save</button>' + (a.id ? '<button class="ghost" id="lgCancel">Cancel</button>' : '<button class="ghost" data-lgdo="del">Not an activity</button>') + '</div><p class="note" id="lgMsg">Slide a finger along the heart rate above to find the times. Strain is worked out again.</p></section>');
    return out.join('');
  }
  // The ⋯ button for the top of an activity.
  const menuButton = (a, sample) => (sample || !a.id ? '' : '<button class="lgDots" id="lgMenu" aria-label="Activity options" aria-haspopup="dialog">' + '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>');
  function menu(a) {
    const el = document.createElement('div'); el.className = 'sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Activity options');
    const it = (k, t) => '<button class="lgMi" data-lgdo="' + k + '">' + t + '</button>';
    el.innerHTML = '<div><h3 style="margin:0 0 8px">' + esc(a.type || 'Activity') + '</h3>' + it('edit', 'Edit type, times and where worn') + it('sets', a.sets && a.sets.length ? 'Edit exercises and sets' : 'Add exercises, sets and weights') + it('file', 'Export for Strava (' + (a.route ? 'GPX' : 'TCX') + ')') + it('share', 'Share a picture') + '<button class="lgMi bad" data-lgdo="ask">Delete activity</button><button class="ghost" data-lgdo="close" style="margin-top:8px">Close</button><p class="note" id="lgMenuMsg"></p></div>';
    el.addEventListener('click', (e) => { if (e.target === el) el.remove(); });
    document.body.appendChild(el);
  }
  // app.js has the handlers for delete and share; press its own (hidden) buttons.
  const press = (attrs) => { const s = document.getElementById('screen'), b = Object.assign(document.createElement('button'), { hidden: true }); Object.keys(attrs).forEach((k) => { if (k === 'id') b.id = attrs[k]; else b.dataset[k] = attrs[k]; }); s.appendChild(b); b.click(); b.remove(); };

  // ---------- the habit picker ----------
  function picker(picked, none) { // none: nothing picked yet, so the list opens
    const cats = ['All'].concat(HABITS.map((g) => g[0]));
    return (none ? '<p class="sub" style="margin:4px 0 10px">Pick the habits you want to track. Only those appear in your journal.</p>' : '') + '<details class="card lgPick"' + (pickOpen || none ? ' open' : '') + '><summary>Choose what to track <span class="dimt">(' + picked.length + ' of ' + HABITS.reduce((a, g) => a + g[1].length, 0) + ')</span></summary>' +
      '<input id="lgFind" type="search" placeholder="Search ' + HABITS.reduce((a, g) => a + g[1].length, 0) + ' habits" aria-label="Search habits" autocomplete="off">' +
      '<div class="lgTabs" role="tablist">' + cats.map((c) => '<button role="tab" data-lgcat="' + c + '" aria-selected="' + (c === hCat) + '">' + c + '</button>').join('') + '</div>' +
      HABITS.map((g) => '<div class="lgG" data-cat="' + g[0] + '"' + (hCat !== 'All' && hCat !== g[0] ? ' hidden' : '') + '><h2 style="margin:16px 0 4px">' + g[0] + '</h2>' + g[1].map((q) => '<div class="q" data-name="' + esc(q[1].toLowerCase()) + '"><span>' + esc(q[1]) + (q[2] ? ' <small class="dimt">(' + q[2].toLowerCase() + ')</small>' : '') + '</span><div class="yn"><button data-pick="' + q[0] + '" aria-label="' + esc(q[1]) + '" aria-pressed="' + picked.includes(q[0]) + '">' + C.ic('check') + '</button></div></div>').join('') + '</div>').join('') +
      '<p class="sub lgNone" hidden>Nothing matches. Add it as your own below.</p><div class="row"><input id="addQ" maxlength="40" placeholder="Add your own" aria-label="Add your own question"><button class="ghost" id="addQGo" style="flex:0 0 80px">Add</button></div></details>';
  }
  let pickOpen = false;
  function filterPicker() {
    const q = (val('lgFind') || '').trim().toLowerCase(); let any = false;
    document.querySelectorAll('.lgPick .lgG').forEach((g) => {
      let n = 0; g.querySelectorAll('.q').forEach((r) => { const ok = !q || r.dataset.name.includes(q); r.hidden = !ok; if (ok) n++; });
      g.hidden = !(n && (q || hCat === 'All' || hCat === g.dataset.cat)); if (!g.hidden) any = true;
    });
    const none = document.querySelector('.lgPick .lgNone'); if (none) none.hidden = any;
  }

  // ---------- events ----------
  if (typeof document !== 'undefined') {
  const stop = (e) => { e.stopImmediatePropagation(); e.preventDefault(); };
  document.addEventListener('click', (e) => {
    if (!C) return;
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.lgdo) {
      stop(e); const sheet = b.closest('.sheet'), view = C.view(), a = C.actNow(C.dayOf(view));
      if (d.lgdo === 'close') return sheet && sheet.remove();
      if (!a) { if (sheet) sheet.remove(); return C.show('today'); }
      if (d.lgdo === 'edit') { sheet.remove(); edit = true; C.render(); const x = document.getElementById('lgEditBox'); if (x) x.scrollIntoView({ block: 'center' }); return; }
      if (d.lgdo === 'sets') { sheet.remove(); fromAct = true; return C.show('strength'); }
      if (d.lgdo === 'share') { sheet.remove(); return press({ share: 'activity' }); }
      if (d.lgdo === 'file') { msg('lgMenuMsg', 'Making the file...'); exportAct(a).then((t) => msg('lgMenuMsg', t)).catch((err) => msg('lgMenuMsg', 'Not saved: ' + (err && err.message || 'unknown error'))); return; }
      if (d.lgdo === 'ask') { b.outerHTML = '<p class="sub">Delete this ' + esc(a.type || 'activity') + '? This can\'t be undone.</p><button class="lgMi bad" data-lgdo="del">Delete</button>'; return; }
      if (d.lgdo === 'del') { if (sheet) sheet.remove(); edit = false; return press({ id: 'delAct' }); }
      return;
    }
    if (d.tab === 'strength') fromAct = !!d.lgact; // app.js opens it
    if (b.id === 'lgMenu') { stop(e); const a = C.actNow(C.dayOf(C.view())); if (a) menu(a); return; }
    if (!document.getElementById('screen').contains(b)) return;
    if (d.lgtype) { stop(e); logType = d.lgtype; const s = document.getElementById('lgType'); if (s) s.value = logType; document.querySelectorAll('[data-lgtype]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); return; }
    if (b.id === 'lgSave') { stop(e); return logNew(); }
    if (b.id === 'lgEdit') { stop(e); return saveEdit(); }
    if (b.id === 'lgCancel') { stop(e); edit = false; return C.render(); }
    if (d.lgstart || b.id === 'lgStartGo') {
      stop(e); const type = d.lgstart || val('lgStartType'), gps = !!(document.getElementById('lgGpsOn') || {}).checked;
      C.write('strap.gps.want.v1', gps); used(type);
      const run = { type, start: Date.now() }; if (gps && navigator.geolocation) run.route = true;
      C.write(C.RUN, run); localStorage.removeItem(ROUTE_KEY); if (run.route) watchRoute();
      return C.show('today');
    }
    if (b.id === 'stopAct') {
      stop(e); const a = C.read(C.RUN, null); if (!a) return C.show('today');
      const r = C.read(ROUTE_KEY, null), key = keyOf(a.start); localStorage.removeItem(C.RUN); stopWatch();
      const act = { id: a.start, type: a.type, start: a.start, end: Date.now(), worn: C.read(WORN_KEY, 'wrist') };
      if (isRec(a.type)) act.recovery = true;
      if (r && r.start === a.start && r.pts && r.pts.length > 1) {
        const all = C.journalAll(), used = JSON.stringify((all[key] && all[key].answers) || {}).length, f = fitRoute(r.pts, Math.max(1500, LIMIT - used - 1500));
        act.route = f.route; if (f.tol > 3) act.routeTol = f.tol;
        C.write(FULL + a.start, encode(r.pts)); // every point, for the Strava file; syncRoutes sends it to the cloud copy
        setTimeout(syncRoutes, 3000);
      }
      localStorage.removeItem(ROUTE_KEY);
      C.show('today'); // until its day is worked out again
      return Promise.resolve(C.saveActs(key, C.actsOf(key).concat(act))).then(() => { fromAct = isStrength(a.type); C.openAct(key, act.start, fromAct ? 'strength' : 'activity'); });
    }
    if (b.id === 'dropAct') { stopWatch(); localStorage.removeItem(ROUTE_KEY); return; } // app.js does the rest
    if (b.id === 'lgExGo' || d.lgadd || b.id === 'lgCopy') {
      stop(e); const name = d.lgadd || (val('lgExOwn') || '').trim() || val('lgEx'), prev = lastSession(C.actNow(C.dayOf(C.view())) || { start: Infinity });
      patchOpen((x) => {
        const s = (x.sets || []).slice();
        if (b.id === 'lgCopy' && prev) return Object.assign(x, { sets: prev.sets.map((q) => Object.assign({}, q)) });
        const like = s.filter((q) => q.x === name).pop() || (prev && (prev.sets || []).filter((q) => q.x === name).pop());
        const n = like ? Object.assign({}, like, { x: name }) : { x: name }; if (EX[name] && EX[name].kind === 'b') n.bw = true; else delete n.bw; // body weight: kg is the added weight
        s.push(n); x.sets = s; return x;
      });
      return C.render();
    }
    if (d.lgdel) { stop(e); const i = Number(d.lgdel); patchOpen((x) => { const s = (x.sets || []).slice(); s.splice(i, 1); if (s.length) x.sets = s; else delete x.sets; return x; }); return C.render(); }
    if (d.lgopen) { stop(e); const p = d.lgopen.split('|'); fromAct = true; return C.openAct(p[0], Number(p[1]), 'strength'); }
    if (b.id === 'lgNewStrength') { stop(e); logType = 'Strength'; return C.show('log'); }
    if (d.lgcat) { stop(e); hCat = d.lgcat; document.querySelectorAll('[data-lgcat]').forEach((x) => x.setAttribute('aria-selected', String(x === b))); return filterPicker(); }
    if (b.id === 'lgCycOn' || b.id === 'lgPregOn') { stop(e); const s = C.read(CYCLE_KEY, {}), st = cycleState(); if (b.id === 'lgCycOn') s.on = !st.on; else s.preg = !st.preg; C.write(CYCLE_KEY, s); return C.render(); }
    if (d.lgflow != null) {
      stop(e); const v = C.view(), all = C.journalAll(), c = Object.assign({}, (all[v] && all[v].answers && all[v].answers._cycle) || {});
      if (d.lgflow) c.flow = d.lgflow; else delete c.flow;
      C.answer(v, '_cycle', Object.keys(c).length ? c : undefined); return C.render();
    }
    if (d.lgsym) {
      stop(e); const v = C.view(), all = C.journalAll(), c = Object.assign({}, (all[v] && all[v].answers && all[v].answers._cycle) || {}), s = (c.sym || []).slice(), i = s.indexOf(d.lgsym);
      if (i >= 0) s.splice(i, 1); else s.push(d.lgsym); if (s.length) c.sym = s; else delete c.sym;
      C.answer(v, '_cycle', Object.keys(c).length ? c : undefined); return C.render();
    }
    if (b.id === 'lgDueGo') { stop(e); const v = val('lgDue'); if (!/^\d{4}-\d\d-\d\d$/.test(v)) return; C.answer(C.today(), '_preg', { due: v }); return C.render(); }
  }, true);
  document.addEventListener('toggle', (e) => { if (e.target.classList && e.target.classList.contains('lgPick')) pickOpen = e.target.open; }, true);
  document.addEventListener('input', (e) => { if (e.target.id === 'lgFind') filterPicker(); });
  document.addEventListener('change', (e) => {
    if (!C) return;
    const t = e.target;
    if (t.dataset && t.dataset.lgset != null) {
      const i = Number(t.dataset.lgset), f = t.dataset.f, v = t.value === '' ? null : Math.max(0, Math.min(999, Number(t.value)));
      patchOpen((x) => { const s = (x.sets || []).map((q) => Object.assign({}, q)); if (!s[i]) return x; if (v == null || !isFinite(v)) delete s[i][f]; else s[i][f] = f === 'r' || f === 's' ? Math.round(v) : Math.round(v * 2) / 2; x.sets = s; return x; });
      t.blur(); C.render();
    }
    if (t.id === 'lgType') { logType = t.value; }
  });

  // ---------- styles ----------
  const css = document.createElement('style');
  css.textContent = [
    '.lgF .w { grid-column: 1 / -1; } .lgF input[type=datetime-local], .lgF input[type=date] { min-width: 0; width: 100%; }',
    '.lgChips { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:14px; } .lgChips button { flex:0 0 auto; width:auto; padding:8px 12px; font-size:13px; } .lgChips button[aria-pressed=true] { background:rgba(0,147,231,.28); color:#fff; }',
    '.lgDots { width:40px; height:40px; padding:8px; border-radius:50%; background:rgba(255,255,255,.09); color:#fff; } .lgDots svg { width:24px; height:24px; fill:currentColor; }',
    '.lgMenuRow { display:flex; justify-content:flex-end; margin:-4px 0 8px; }',
    '.lgMi { display:block; width:100%; text-align:left; padding:14px 4px; background:none; color:inherit; border-top:1px solid rgba(255,255,255,.1); border-radius:0; font-size:15px; } .lgMi.bad { color:#ff4d5e; }',
    '.lgSets { display:grid; grid-template-columns: 34px 1fr 1fr 36px; gap:8px; align-items:center; margin-bottom:12px; } .lgSets input { width:100%; min-width:0; } .lgX { width:32px; height:32px; padding:7px; border-radius:50%; background:rgba(255,255,255,.07); color:#c5cbcf; }',
    '.lgBar { display:grid; grid-template-columns: 90px 1fr 64px; gap:10px; align-items:center; padding:6px 0; font-size:13px; } .lgBar i, .lgRow i { display:block; height:8px; border-radius:4px; background:rgba(255,255,255,.08); overflow:hidden; } .lgBar b, .lgRow b { display:block; height:100%; background:#0093e7; border-radius:4px; } .lgBar .num { text-align:right; }',
    '.lgRow { display:grid; grid-template-columns: 1fr 80px 86px; gap:10px; align-items:center; width:100%; padding:10px 0; background:none; color:inherit; text-align:left; border-top:1px solid rgba(255,255,255,.08); border-radius:0; } .lgRow .num { text-align:right; }',
    '.lgSum { display:flex; justify-content:space-between; align-items:center; width:100%; text-align:left; color:inherit; } .lgSum .num { font-size:24px; }',
    '.lgRoute { display:block; width:100%; max-width:340px; margin:0 auto 10px; background:rgba(255,255,255,.04); border-radius:12px; } .lgRoute polyline { fill:none; stroke:#0093e7; stroke-width:4; stroke-linejoin:round; stroke-linecap:round; } .lgRoute .a { fill:#16ec06; } .lgRoute .b { fill:#ff0026; }',
    '.lgChk { display:flex; gap:10px; align-items:center; margin:12px 0; font-size:14px; } .lgChk input { width:20px; height:20px; flex:none; }',
    '.lgPick [hidden] { display:none !important; }',
    '.lgPick input[type=search] { width:100%; margin:14px 0 10px; padding:12px 14px; border-radius:10px; border:0; background:rgba(255,255,255,.09); color:inherit; font:inherit; font-size:15px; } .lgTabs { display:flex; gap:6px; overflow-x:auto; padding-bottom:4px; scrollbar-width:none; } .lgTabs::-webkit-scrollbar { display:none; } .lgTabs button { flex:0 0 auto; width:auto; padding:7px 12px; border-radius:16px; background:rgba(255,255,255,.08); color:#c5cbcf; font-size:12.5px; } .lgTabs button[aria-selected=true] { background:#fff; color:#111; }',
    '.lgSw { width:52px; height:32px; padding:3px; border-radius:16px; background:rgba(255,255,255,.18); flex:none; } .lgSw i { display:block; width:26px; height:26px; border-radius:50%; background:#fff; transition:transform .2s; } .lgSw[aria-checked=true] { background:#16ec06; } .lgSw[aria-checked=true] i { transform:translateX(20px); }',
    '.lgSeg { display:flex; } .lgSeg button { flex:1; } .lgT { width:100%; margin-top:12px; font-size:13px; } .lgT th, .lgT td { text-align:left; padding:5px 0; }',
  ].join('\n');
  document.head.appendChild(css);
  }

  const api = {
    SPORTS, RECOVERY, STRENGTH, EXERCISES, HABITS, CATALOG, AMT, WORN,
    simplify, fitRoute, LIMIT, canon, isRec, isStrength, icon, volumeOf, repsOf, groupsOf, encode, decode, distance, fileOf,
    screens, TITLE: { strength: 'Strength Trainer', cycle: 'Cycle and pregnancy' }, HOME: { strength: 'plus', cycle: 'more' },
    startCard, runExtra, actPanel, menuButton, picker,
    // app.js passes its helpers once its own are ready.
    init(ctx) { C = ctx; const run = C.read(C.RUN, null); if (run && run.route) watchRoute(); setTimeout(syncRoutes, 4000); setInterval(syncRoutes, 300000); },
    syncRoutes,
  };
  if (typeof window !== 'undefined') window.StrapLog = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
