// A 6-hour winding route with GPS noise, sampled as the watcher keeps points (15 m or 30 s).
// Run: node test/route.test.js. Two invented 6-hour routes must fit one day's journal.
const L = require('../src/logging.js');
function trial(v, turn) {
  let lat = 51.5, lon = -0.12, h = 0, pts = [], seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let t = 0; t <= 6 * 3600; t += 1) { h += (rnd() - 0.5) * turn;  lat += (v * Math.cos(h)) / 110540; lon += (v * Math.sin(h)) / (110540 * Math.cos(0.9)); const p = [t, lat + (rnd() - 0.5) * 4e-5, lon + (rnd() - 0.5) * 6e-5], q = pts[pts.length - 1]; if (!q || Math.hypot((p[1] - q[1]) * 110540, (p[2] - q[2]) * 70000) >= 15 || t - q[0] >= 30) pts.push(p); }
const raw = L.encode(pts), other = JSON.stringify({ alcohol: true, _amt: { alcohol: 2 }, _acts: [{ id: 1, type: 'Walk', start: 1, end: 2 }] }).length;
const f = L.fitRoute(pts, Math.max(1500, L.LIMIT - other - 1500)), back = L.decode(f.route), km = (x) => (L.distance(x) / 1000).toFixed(1);
const answers = JSON.stringify({ _acts: [{ id: 2, type: 'Hiking', start: 0, end: 6 * 36e5, worn: 'wrist', route: f.route, routeTol: f.tol }], alcohol: true, _amt: { alcohol: 2 } });
console.log('points', pts.length, 'raw chars', raw.length, '-> kept', back.length, 'chars', f.route.length, 'tol m', f.tol, 'km', km(pts), '->', km(back), 'day json', answers.length, answers.length <= L.LIMIT ? 'FITS' : 'TOO BIG');
if (answers.length > L.LIMIT || L.distance(back) < 0.98 * L.distance(pts)) process.exit(1);
}
trial(2.6, 0.08); // a hike
trial(8, 0.9); // a fast, very twisty ride
