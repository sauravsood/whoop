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
assert.match(B.detail(days, { sports: [] }, 'hSteps')[2], /WHOOP showed under a year on 2026-03-10/);
console.log('ok   badges: counts carried over from a cloud row');
