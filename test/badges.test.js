// Badge counts from invented days, and the merge with counts carried over from WHOOP.
const assert = require('assert');
global.window = {}; require('../src/badges.js'); const B = window.StrapBadges;
const day = (i, o) => Object.assign({ day: '2026-03-' + String(i + 1).padStart(2, '0'), hrMin: 1300, sleep: {} }, o);
const days = Array.from({ length: 20 }, (_, i) => day(i, { recovery: i < 8 ? 80 : 40, sleepPct: i % 2 ? 90 : 60, steps: 12000, strain: i === 3 ? 20.5 : 9, workouts: i < 6 ? [{ type: 'Run' }] : [{ type: 'Detected' }] }));
const ctx = (imported) => ({ sports: ['Walk', 'Run', 'Other'], height: 180, imported });
const of = (l, id) => l.find((b) => b.id === id);
let l = B.list(days, ctx(null));
assert.strictEqual(of(l, 'charged').value, 8);
assert.strictEqual(of(l, 'greenRun').value, 1, 'eight greens in a row count once');
assert.strictEqual(of(l, 'restful').value, 10);
assert.strictEqual(of(l, 'allIn').value, 1);
assert.strictEqual(of(l, 'sportRun').value, 6); assert.ok(of(l, 'sportRun').earned);
assert.ok(!of(l, 'sportWalk').earned); assert.strictEqual(of(l, 'sportWalk').first, 5);
assert.ok(!l.some((b) => b.id === 'sportOther'));
assert.strictEqual(of(l, 'allRound').value, 1, 'detected activities have no kind');
assert.ok(Math.abs(of(l, 'distance').value - 20 * 12000 * 180 * 0.00414 / 1000) < 1e-9);
assert.strictEqual(of(l, 'younger').value, null);
// carried over: only days after the import date are added
l = B.list(days, ctx({ at: '2026-03-05', badges: { charged: { count: 100, top: '9%' } } }));
assert.strictEqual(of(l, 'charged').value, 103); assert.strictEqual(of(l, 'charged').from.top, '9%');
assert.strictEqual(of(l, 'charged').stars, 2);
assert.strictEqual(of(l, 'restful').value, 10, 'badges without a carried-over count use every day');
assert.match(B.detail(days, ctx(null), 'charged')[2], /Next step at 10: 2 to go/);
console.log('ok   badges: counts, runs, tiers and carried-over totals');
// A badges row from the cloud wins over the phone-only key; healthspan falls back to WHOOP's value.
window.StrapWhoop = { badges: () => ({ kind: 'badges', key: '2026-03-10', badges: { charged: { count: 7 }, hSteps: { years: -0.5 } } }) };
l = B.list(days, { sports: [] });
assert.strictEqual(of(l, 'charged').value, 7, 'only days after 10 March are added, none of them green');
assert.strictEqual(of(l, 'hSteps').value, -0.5); assert.ok(of(l, 'hSteps').earned);
assert.match(B.detail(days, { sports: [] }, 'hSteps')[2], /WHOOP showed less than a year younger on 2026-03-10/);
console.log('ok   badges: counts carried over from a cloud row');
// WHOOP-only badges, '<0' years, an earned badge with no number, the header line, and export days.
window.StrapWhoop = { badges: () => ({ kind: 'badges', key: '2026-03-10', summary: { total: 9, unique: 4, rare: 2, level: 3, recoveries: 40 }, badges: { birthday: { count: 2 }, hLean: { years: '<0' }, topped: { earned: true }, sportGolf: { count: 3 } } }) };
l = B.list(days, { sports: [] });
assert.strictEqual(of(l, 'birthday').value, 2); assert.ok(of(l, 'birthday').earned);
assert.strictEqual(of(l, 'challenge').value, 0); assert.ok(!of(l, 'challenge').earned);
assert.ok(of(l, 'hLean').earned && of(l, 'hLean').value > -1 && of(l, 'hLean').value < 0);
assert.ok(of(l, 'topped').earned && of(l, 'topped').noCount, 'earned in WHOOP with no number shown');
assert.strictEqual(of(l, 'sportGolf').value, 3);
global.document = { getElementById: () => true };
const html = B.screen(days, { sports: [], icon: () => 'M0 0' });
assert.match(html, /level 3 \(40 recoveries\), 9 badges, 4 unique, 2 rare/); assert.match(html, /&lt;0<small>yrs/);
// days from WHOOP's export, reaching past the carried-over date, replace those counts
window.StrapWhoop = { badges: () => ({ key: '2026-01-15', badges: { sportGolf: { count: 3 }, birthday: { count: 2 } } }) };
const wd = [day(0, { day: '2026-02-01', workouts: [{ type: 'Golf' }, { type: 'Walking' }, { type: 'Strength Trainer' }], recovery: 90 })];
l = B.list(days, { sports: ['Walk', 'Strength'], whoopDays: wd });
assert.strictEqual(of(l, 'sportGolf').value, 1, 'export count, not the carried-over 3');
assert.strictEqual(of(l, 'sportWalk').value, 1); assert.strictEqual(of(l, 'sportStrength').value, 1);
assert.strictEqual(of(l, 'charged').value, 9, 'one green from WHOOP plus eight of the band\'s');
assert.strictEqual(of(l, 'birthday').value, 2, 'WHOOP-only badges keep WHOOP\'s count');
console.log('ok   badges: WHOOP-only values, header and export days');
// An export that ends before the carried-over date doesn't replace the count.
window.StrapWhoop = { badges: () => ({ key: '2026-03-10', badges: { sportGolf: { count: 3 } } }) };
l = B.list(days, { sports: [], whoopDays: [day(0, { day: '2026-01-01', workouts: [{ type: 'Golf' }] })] });
assert.strictEqual(of(l, 'sportGolf').value, 3);
console.log('ok   badges: an older export keeps the carried-over count');
// WHOOP's export days carry no wear time, so they don't count towards "Always On".
l = B.list([], { sports: [], imported: null, whoopDays: [day(0, { from: 'whoop', hrMin: 1440 })] });
assert.strictEqual(of(l, 'worn').value, 0);
console.log('ok   badges: export days don\'t count as worn');
