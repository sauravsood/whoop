// scores.js: daily scores from heart rate and beat-to-beat intervals. Pure
// functions, no DOM, no storage. All results are estimates from published
// methods; none of this is WHOOP's formula. See docs/scores.md.
(function (root) {
  'use strict';
  const MIN = 60000, HOUR = 3600000;
  const VERSION = 33; // bump when analyzeDay changes, so cached days are redone

  // ---------- small maths ----------
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const median = (a) => { const b = a.slice().sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
  const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) * (v - m), 0) / Math.max(1, a.length - 1)); };
  const quantile = (a, q) => { const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(q * b.length))]; };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  // Abramowitz & Stegun 7.1.26
  function normCdf(z) {
    const x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.3275911 * x);
    const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
  }

  // ---------- days (local time) ----------
  const pad = (n) => String(n).padStart(2, '0');
  function dayKey(t) { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function dayStart(key) { const p = key.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]).getTime(); }
  function addDays(key, n) { const p = key.split('-').map(Number); return dayKey(new Date(p[0], p[1] - 1, p[2] + n, 12).getTime()); }
  // What analyzeDay needs: the evening before until the end of the day.
  function dayWindow(key) { return { from: dayStart(key) - 6 * HOUR, to: dayStart(addDays(key, 1)) }; }

  // ---------- profile ----------
  // { age, sex: 'm'|'f'|'x', weight (kg), hrMax (own measured), sleepNeed (hours) }
  function hrMaxOf(p, peak) {
    if (p && p.hrMax) return p.hrMax;
    if (!p || !p.age) return null;
    const formula = Math.round(192 - 0.007 * p.age * p.age); // Gellish 2007, non-linear: the one WHOOP names
    const seen = Math.max(peak || 0, p.hrSeen || 0); // hrSeen: the maximum WHOOP had on record, from an import
    return seen > formula && seen <= 220 ? Math.round(seen) : formula;
  }

  // ---------- heart rate in one-minute bins ----------
  function bins(hr, from, to) {
    const n = Math.ceil((to - from) / MIN);
    const c = new Float64Array(n), s = new Float64Array(n), q = new Float64Array(n);
    for (const [t, v] of hr) {
      if (t < from || t >= to || !(v >= 25 && v <= 230)) continue;
      const i = Math.floor((t - from) / MIN); c[i]++; s[i] += v; q[i] += v * v;
    }
    const m = new Array(n);
    for (let i = 0; i < n; i++) m[i] = c[i] ? s[i] / c[i] : null;
    return { n, c, s, q, m };
  }
  function lowest5(b, i0, i1) { // lowest five-minute mean with at least 4 minutes of data
    let best = null;
    for (let i = i0; i + 5 <= i1; i++) {
      const v = b.m.slice(i, i + 5).filter((x) => x != null);
      if (v.length >= 4) { const x = mean(v); if (best == null || x < best) best = x; }
    }
    return best;
  }

  // ---------- sleep window ----------
  // labels: per minute true (asleep) / false (awake) / null (no data)
  function mainBlock(labels, minBlock, maxGap, all) {
    const runs = [];
    let start = -1, last = -1;
    for (let i = 0; i <= labels.length; i++) {
      if (i < labels.length && labels[i] === true) { if (start < 0) start = i; last = i; }
      // a stretch without data over half an hour also ends the run
      else if (start >= 0 && (i === labels.length || labels[i] === false || i - last > 30)) { runs.push([start, last + 1]); start = -1; }
    }
    const kept = runs.filter((r) => r[1] - r[0] >= minBlock), merged = [];
    for (const r of kept) {
      const p = merged[merged.length - 1];
      if (p && r[0] - p[1] <= maxGap) p[1] = r[1]; else merged.push(r.slice());
    }
    return all ? merged : merged.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0] || null;
  }
  function smooth5(labels) {
    return labels.map((v, i) => {
      if (v == null) return null;
      const w = labels.slice(Math.max(0, i - 2), i + 3).filter((x) => x != null);
      return w.filter(Boolean).length * 2 > w.length;
    });
  }
  function fromBand(states, from, n) {
    const votes = Array.from({ length: n }, () => [0, 0]);
    for (const [t, s] of states) {
      const i = Math.floor((t - from) / MIN);
      if (i >= 0 && i < n) votes[i][s === 2 ? 0 : 1]++;
    }
    const labels = votes.map(([a, b]) => (a + b ? a >= b : null));
    const known = labels.filter((x) => x != null).length;
    if (known < 180) return null;
    const blk = mainBlock(labels, 20, 60);
    if (!blk || blk[1] - blk[0] < 60) return null;
    // "still" inside the block is quiet rest, so only wake/up count as awake
    const awake = Array.from({ length: n }, () => [0, 0]);
    for (const [t, s] of states) {
      const i = Math.floor((t - from) / MIN);
      if (i >= 0 && i < n) awake[i][s === 0 || s === 3 ? 0 : 1]++;
    }
    // The band's "up" lingers: on a real night it stayed on for 25 minutes after a
    // short walk, with sleeping heart rate and no movement. Such minutes are
    // marked so that analyzeDay can judge them by movement and heart rate.
    const up = new Array(n).fill(0), rest = new Array(n).fill(0);
    for (const [t, s] of states) { const i = Math.floor((t - from) / MIN); if (i >= 0 && i < n) { if (s === 3) up[i]++; if (s === 1) rest[i]++; } }
    return { a: blk[0], b: blk[1], labels: awake.map(([w, r]) => (w + r ? r >= w : null)), how: 'band', up: up.map((c, i) => c * 2 > awake[i][0] + awake[i][1]), rest: rest.map((c, i) => c > 0 && c * 3 >= awake[i][0] + awake[i][1]),
      // other stretches of band-reported sleep are naps
      naps: mainBlock(labels, 20, 15, true).filter((x) => x[1] <= blk[0] || x[0] >= blk[1]) };
  }
  // Heart-rate-only method after Perez-Pozuelo et al. 2022 (Sci Rep 12:7956):
  // a personal quantile threshold, 5-minute smoothing, 20-minute minimum
  // blocks and gap merging, with edges moved to the nearest restless stretch.
  function fromHr(b) {
    const have = b.m.filter((x) => x != null).length;
    const fullDay = have >= 16 * 60;
    // window starts 18:00, so 21:00 to 11:00 is minutes 180 to 1020
    const lo = fullDay ? 0 : 180, hi = fullDay ? b.n : Math.min(b.n, 1020);
    // part-day data must cover most of midnight to 6 am, or an evening could pass for a night
    if (!fullDay && b.m.slice(360, 720).filter((x) => x != null).length < 180) return null;
    const pool = b.m.slice(lo, hi).filter((x) => x != null);
    if (pool.length < 180) return null;
    const thr = quantile(pool, fullDay ? 0.325 : 0.8);
    const labels = smooth5(b.m.map((v, i) => (v == null || i < lo || i >= hi ? null : v <= thr)));
    const blk = mainBlock(labels, 20, 90);
    if (!blk) return null;
    const restless = (i) => { // SD of the raw beats per minute over ten minutes
      let c = 0, s = 0, q = 0;
      for (let k = Math.max(0, i - 5); k < Math.min(b.n, i + 5); k++) { c += b.c[k]; s += b.s[k]; q += b.q[k]; }
      return c > 60 && Math.sqrt(Math.max(0, q / c - (s / c) * (s / c))) > 6;
    };
    let [a, e] = blk;
    for (let i = Math.min(a + 30, e - 1); i >= Math.max(0, a - 60); i--) if (restless(i)) { a = i + 1; break; }
    for (let i = Math.max(e - 30, a + 1); i < Math.min(b.n, e + 60); i++) if (restless(i)) { e = i; break; }
    if (e - a < 180) return null; // too short to call a night from heart rate alone
    return { a, b: e, labels, how: 'hr' };
  }

  function longestGap(b, i0, i1) {
    let run = 0, best = 0;
    for (let i = i0; i < i1; i++) { run = b.m[i] == null ? run + 1 : 0; if (run > best) best = run; }
    return best;
  }

  // ---------- HRV ----------
  // rr rows: [t, ms, adjacentToPrevious]. A beat is rejected when it is outside
  // 300 to 2000 ms or more than 20%, or 200 ms, off the median of the five beats around it.
  const cleaned = new WeakMap(); // the same window is read for HRV and for breathing
  function cleanBeats(rows) {
    if (cleaned.has(rows)) return cleaned.get(rows);
    const res = rows.map((r, i) => {
      if (!(r[1] >= 300 && r[1] <= 2000)) return false;
      const w = [];
      for (let k = Math.max(0, i - 2); k <= Math.min(rows.length - 1, i + 2); k++) { // insertion sort: this runs for every beat
        const v = rows[k][1]; let j = w.length;
        while (j > 0 && w[j - 1] > v) { w[j] = w[j - 1]; j--; }
        w[j] = v;
      }
      const h = w.length >> 1, m = w.length % 2 ? w[h] : (w[h - 1] + w[h]) / 2;
      return Math.abs(r[1] - m) <= Math.min(200, 0.2 * m);
    });
    cleaned.set(rows, res);
    return res;
  }
  function windowRmssd(rows) {
    if (rows.length < 60) return null;
    const ok = cleanBeats(rows);
    if (ok.filter(Boolean).length < 0.9 * rows.length) return null;
    let sum = 0, n = 0;
    for (let i = 1; i < rows.length; i++) {
      if (!rows[i][2] || !ok[i] || !ok[i - 1]) continue;
      const d = rows[i][1] - rows[i - 1][1]; sum += d * d; n++;
    }
    return n >= 50 ? Math.sqrt(sum / n) : null;
  }

  // ---------- breathing rate ----------
  // After Natarajan et al. 2021 (npj Digit Med): 5-minute windows, 512 evenly
  // spaced samples, Hann, FFT, averaged over the night; the peak above the
  // background is breathing. The background here is one straight line, simpler
  // than theirs.
  const NF = 512, WIN_S = 300;
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -2 * Math.PI / len;
      for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
        const c = Math.cos(ang * k), s = Math.sin(ang * k), p = i + k, q = p + len / 2;
        const xr = re[q] * c - im[q] * s, xi = re[q] * s + im[q] * c;
        re[q] = re[p] - xr; im[q] = im[p] - xi; re[p] += xr; im[p] += xi;
      }
    }
  }
  function windowPsd(rows, t0) {
    const ok = cleanBeats(rows), pts = [];
    if (ok.filter(Boolean).length < 0.9 * rows.length) return null;
    let clock = null, covered = 0;
    rows.forEach((r, i) => {
      const at = (r[0] - t0) / 1000;
      // consecutive beats carry their own clock; re-anchor when it drifts off
      clock = clock != null && r[2] && Math.abs(clock + r[1] / 1000 - at) < 3 ? clock + r[1] / 1000 : at;
      if (pts.length && clock <= pts[pts.length - 1][0]) return;
      if (ok[i]) { pts.push([clock, r[1]]); covered += r[1] / 1000; }
    });
    if (covered < 0.8 * WIN_S || pts.length < 100) return null;
    const re = new Float64Array(NF), im = new Float64Array(NF);
    let k = 0;
    for (let i = 0; i < NF; i++) {
      const x = (i * WIN_S) / NF;
      while (k < pts.length - 2 && pts[k + 1][0] < x) k++;
      const a = pts[k], b = pts[k + 1];
      re[i] = a[1] + (b[1] - a[1]) * clamp((x - a[0]) / (b[0] - a[0]), 0, 1);
    }
    const m = mean(Array.from(re));
    for (let i = 0; i < NF; i++) re[i] = (re[i] - m) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (NF - 1)));
    fft(re, im);
    const psd = [];
    let tot = 0;
    for (let i = 0; i <= 150; i++) { const v = re[i] * re[i] + im[i] * im[i]; psd.push(v); if (i) tot += v; }
    return tot > 0 ? psd.map((v) => v / tot) : null;
  }
  // WHOOP takes the median over the night, so this does too: a rate for each
  // half hour (six windows in a row), then the middle one. When fewer than three
  // half hours are clear, all windows are read together.
  function respNight(psds) {
    const v = [];
    for (let i = 0; i + 6 <= psds.length; i++) { const x = respFrom(psds.slice(i, i + 6)); if (x != null) v.push(x); }
    return v.length >= 3 ? median(v) : respFrom(psds);
  }
  function respFrom(psds) {
    if (psds.length < 4) return null;
    const N = 151, y = [];
    for (let i = 0; i < N; i++) y.push(Math.log10(mean(psds.map((p) => p[i])) + 1e-12));
    const f = (i) => i / WIN_S;
    let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    const bg = [];
    for (let i = 15; i < N; i++) if (f(i) < 0.13 || f(i) > 0.4) { bg.push(i); n++; sx += f(i); sy += y[i]; sxx += f(i) * f(i); sxy += f(i) * y[i]; }
    const k = (n * sxy - sx * sy) / (n * sxx - sx * sx), c = (sy - k * sx) / n;
    const r = y.map((v, i) => v - (c + k * f(i)));
    const noise = sd(bg.map((i) => r[i]));
    const s = r.map((v, i) => (i && i < N - 1 ? median([r[i - 1], v, r[i + 1]]) : v));
    let best = -1;
    for (let i = 39; i <= 120; i++) if (best < 0 || s[i] > s[best]) best = i;
    if (best <= 39 || best >= 120) return null; // an edge is not a peak
    // 3 dB above the middle of the breathing band, and clear of the noise
    const floor = median(s.slice(39, 121));
    if (s[best] - floor < 0.3 || s[best] < 2.5 * noise) return null;
    let a = best, b = best;
    const half = s[best] - (s[best] - floor) * 0.3935;
    while (a > 1 && s[a - 1] > half) a--;
    while (b < N - 1 && s[b + 1] > half) b++;
    return 60 * f((a + b) / 2);
  }

  // ---------- sleep stages ----------
  // Awake, light, deep or REM for every 30 seconds, from heart rate alone.
  // A small logistic model trained by us (tools/train-stages.py) on the public
  // sleep-accel data (Walch et al. 2019, PhysioNet, ODC-By): 30 nights with a
  // sleep-lab recording. Tested on people it had not seen: 68% of 30-second
  // pieces right, kappa 0.46; asleep or awake 94%.
  const SM = { w: [[0.3562,-0.1518,-0.2765,-0.1389,0.5798,0.5485,0.307,-1.208,0.3853,0.05443,-0.09689,0.05403,0.3691,0.1116,0.03727,0.04202,0.111,1.562,0.03086,-0.01335,0.3749,-0.2343,0.01542,0.07212,0.09486,-0.2416,-0.13,0.1831,-0.13,0.1831,0.1627,-0.1497,0.1507,0.1798,-0.1339,0.02985,0.2479,-0.02518,-0.01361,5.851,0.03348,-0.03348,0.2691,-0.004909,-0.1156,0.03939,0.1014,-0.1452,-0.02753,0.04308,0.02242,-0.01579,0.007117,0.02051,-0.09084,1.137,-0.142],[-0.3017,-0.1664,-0.04938,0.1938,-0.3569,-1.601,-0.8971,-1.112,-0.1582,0.1678,-0.02259,0.09425,-0.363,0.06655,0.09589,0.03341,0.0623,1.609,0.1655,0.04046,0.1285,-0.07124,0.04665,0.05714,0.2401,-0.3095,0.2233,1.126,0.2233,1.126,0.08295,-0.01194,-0.09355,-0.007634,0.1794,-0.02919,0.002991,-0.0008879,-0.01903,-2.053,0.0302,-0.0302,0.1998,0.09311,0.195,-0.2315,0.249,0.1608,0.00951,-0.06869,0.07852,0.03215,-0.03112,-0.04035,0.1154,-0.8273,-0.08564],[0.007993,0.1553,0.0957,0.006562,-1.112,-0.919,0.5955,0.5884,-0.6299,-0.2466,-0.3924,-0.3539,-0.03925,0.06477,-0.05766,-0.1815,-0.1852,-2.119,-0.389,-0.0007568,-0.4059,0.2063,-0.08004,0.07693,0.07618,-0.05461,-0.2467,-0.7153,-0.2467,-0.7153,-0.01807,0.08977,-0.03191,-0.2161,0.2698,0.07411,-0.1826,-0.07021,0.01471,-3.573,0.147,-0.147,-0.6282,0.05918,0.1207,-0.1136,0.05865,0.09631,-0.009456,-0.07514,-0.09455,-0.01359,-0.0434,0.05013,0.05091,-0.6642,0.3845],[-0.06243,0.163,0.2301,-0.06144,0.8894,1.971,-0.00544,1.732,0.4028,0.02443,0.5119,0.2056,0.03318,-0.243,-0.0755,0.1061,0.01196,-1.052,0.1926,-0.02635,-0.09759,0.09922,0.01797,-0.2062,-0.4111,0.6057,0.1534,-0.5937,0.1534,-0.5937,-0.2276,0.0719,-0.02525,0.0439,-0.3154,-0.07477,-0.06834,0.09628,0.01793,-0.2253,-0.2107,0.2107,0.1593,-0.1474,-0.2001,0.3057,-0.409,-0.1119,0.02748,0.1007,-0.006383,-0.002766,0.06741,-0.03029,-0.07551,0.3542,-0.1569]],
    b: [-2.095,1.6682,1.2658,-0.839], a: [[0.7423,0.2378,0.001076,0.01883],[0.02337,0.9497,0.01148,0.01544],[0.01294,0.03403,0.9528,0.0002812],[0.01343,0.03038,0.0001766,0.956]], pi: [0.0732,0.5649,0.1395,0.2225] };
  // The same with the wrist's movement added: 71% right, kappa 0.51, better on 24 of the 30 people.
  const MM = { w: [[0.1863,-0.06198,-0.1898,0.02606,0.4245,1.191,0.4994,-1.327,0.07033,0.009614,-0.107,0.07454,0.1767,0.03204,-0.0002189,0.0584,0.1324,0.524,0.0744,-0.09618,0.3239,-0.2825,0.01381,0.06161,0.112,-0.3075,-0.1479,0.09938,-0.1479,0.09938,0.08561,-0.08843,0.183,0.1401,-0.04522,-0.02677,0.2234,-0.0583,-0.007678,5.166,0.01739,-0.01739,0.1408,-0.03619,-0.1214,0.03071,0.04265,-0.08954,0.0005055,0.02957,-0.03215,-0.02189,0.007782,0.03072,-0.09372,0.9823,-0.1137,1.764,0.2635,2.141,0.2092,0.9191,7.147,0.5655,-0.7904,-1.021,-0.422,0.1073,-0.005005],[-0.1844,-0.1852,-0.07571,0.1076,-0.2265,-1.361,-0.8974,-0.9278,-0.1331,0.1646,-0.02121,0.09468,-0.2965,0.06699,0.06113,0.04846,0.0559,1.399,0.1678,0.08507,-0.01514,-0.1063,0.01644,0.03202,0.2429,-0.3051,0.1933,1.185,0.1933,1.185,0.04119,-0.003751,-0.07542,-0.02334,0.158,-0.01025,0.0008319,0.01712,-0.02886,-2.269,0.03516,-0.03516,0.1383,0.1411,0.2227,-0.1708,0.1975,0.2075,-0.004253,-0.07338,0.08797,0.0381,-0.03671,-0.02808,0.122,-0.763,-0.1793,-1.479,-0.617,1.383,0.2688,1.081,3.043,-0.2542,-0.285,-3.708,-0.2544,0.1662,-0.02659],[0.0007117,0.06279,0.02121,-0.08002,-1.097,-1.508,0.3259,0.4642,-0.3655,-0.2791,-0.4452,-0.3218,-0.03783,-0.007805,0.00228,-0.2051,-0.1865,-1.304,-0.3986,-0.01227,-0.2192,0.2611,-0.01678,0.08541,0.1031,-0.0247,-0.1293,-0.7419,-0.1293,-0.7419,0.0621,0.0715,-0.04671,-0.2069,0.2377,0.0691,-0.1913,-0.07996,0.01077,-3.089,0.1341,-0.1341,-0.3633,-0.04263,0.09639,-0.1572,0.1201,-0.0333,-0.01761,-0.05893,-0.04002,-0.01987,-0.0349,0.03519,0.04149,-0.6462,0.3683,-0.1296,1.603,-2.475,0.04429,-0.9928,-1.88,0.09271,-0.03282,3.102,0.7355,-0.2689,-0.03603],[-0.002645,0.1844,0.2443,-0.05366,0.8994,1.677,0.07214,1.791,0.4283,0.1049,0.5735,0.1525,0.1576,-0.09123,-0.06319,0.09822,-0.001761,-0.6193,0.1563,0.02338,-0.08952,0.1276,-0.01347,-0.179,-0.4581,0.6374,0.08395,-0.5429,0.08395,-0.5429,-0.1889,0.02067,-0.06084,0.09016,-0.3504,-0.03207,-0.03295,0.1211,0.02577,0.191,-0.1867,0.1867,0.08409,-0.06226,-0.1976,0.2973,-0.3602,-0.08471,0.02136,0.1027,-0.0158,0.00367,0.06383,-0.03784,-0.06976,0.4268,-0.07532,-0.1557,-1.25,-1.048,-0.5222,-1.008,-8.31,-0.404,1.108,1.627,-0.05903,-0.004656,0.06762]],
    b: [-2.1904,2.3058,-0.0591,-0.0563] };
  function gauss(x, s) {
    const n = x.length, r = Math.floor(3 * s), k = [], y = new Array(n);
    for (let j = -r; j <= r; j++) k.push(Math.exp(-0.5 * (j / s) * (j / s)));
    for (let i = 0; i < n; i++) {
      let a = 0, d = 0;
      for (let j = Math.max(0, i - r), e = Math.min(n - 1, i + r); j <= e; j++) { const w = k[j - i + r]; a += w * x[j]; d += w; }
      y[i] = a / d;
    }
    return y;
  }
  function zed(v) { const m = mean(v), q = Math.sqrt(mean(v.map((x) => (x - m) * (x - m)))) + 1e-6; return v.map((x) => (x - m) / q); }
  // h: mean heart rate of each 30 seconds, no holes. Returns the chance of each stage.
  function stageProbs(h, m) {
    const n = h.length, med = median(h), u = h.map((x) => (x - med) / 6), g = {}, at = (v, i) => v[((i % n) + n) % n];
    for (const q of [1, 4, 14, 40]) g[q] = gauss(u, q);
    const F = [g[1], g[4], g[14], g[40], g[4].map((x, i) => Math.abs(x - g[14][i])), g[14].map((x, i) => Math.abs(x - g[40][i])), g[4].map((x, i) => x - g[14][i]), g[14].map((x, i) => x - g[40][i])];
    const d = u.map((x, i) => (i ? Math.abs(x - u[i - 1]) : 0)), sq = u.map((x) => x * x);
    for (const q of [2, 6, 16, 40]) F.push(zed(gauss(d, q).map((x) => Math.log(x + 0.02))));
    for (const q of [4, 12, 30]) { const a = gauss(sq, q), b = gauss(u, q); F.push(zed(a.map((x, i) => Math.log(Math.sqrt(Math.max(0, x - b[i] * b[i])) + 0.02)))); }
    const t = h.map((_, i) => i / 120);
    F.push(t, t.map((x) => x * x / 8), t.map((x) => Math.exp(-x / 0.3)), t.map((x) => Math.cos(2 * Math.PI * x / 1.6)), t.map((x) => Math.sin(2 * Math.PI * x / 1.6)));
    F.push(g[4].map((x, i) => at(g[4], i - 10) - x), g[4].map((x, i) => at(g[4], i + 10) - x));
    const X = F.concat(F.map((f) => f.map((x) => Math.min(9, x * x))), [[1, 9], [2, 10], [2, 13], [3, 11], [1, 15], [2, 15], [3, 15], [9, 15], [10, 15], [13, 15], [9, 13], [5, 10], [4, 9]].map(([a, b]) => F[a].map((x, i) => x * F[b][i])), m ? moveFeats(m) : []), Q = m ? MM : SM;
    return h.map((_, i) => {
      const e = Q.w.map((w, c) => { let q = Q.b[c]; for (let j = 0; j < w.length; j++) q += w[j] * X[j][i]; return q; }), top = Math.max.apply(null, e), x = e.map((q) => Math.exp(q - top)), all = x[0] + x[1] + x[2] + x[3];
      return x.map((q) => q / all);
    });
  }
  // Off: on a real night with this band it found far too little REM. Heart rate alone is used until that is solved.
  const MOVE = { on: false };
  // Stages from the time between heartbeats (stages.js).
  const BEATS = { on: true }, Beat = typeof module !== 'undefined' && module.exports ? require('./stages.js') : root.StrapStages;
  // accel: [ms, x, y, z] in g, about one a second. For each 30 seconds: the share of seconds that moved by
  // more than 0.02 and 0.1 g, and how far the arm's position changed since the piece before.
  // null when more than a fifth of the night has no movement data.
  function moves(accel, from, n) {
    const P = Array.from({ length: n }, () => [[], [], [], []]); let p = null;
    for (const q of accel || []) {
      const i = Math.floor((q[0] - from) / 30000), j = p && q[0] - p[0] <= 2500 ? Math.hypot(q[1] - p[1], q[2] - p[2], q[3] - p[3]) : 0; p = q;
      if (i >= 0 && i < n) { P[i][0].push(j); for (let k = 1; k < 4; k++) P[i][k].push(q[k]); }
    }
    if (P.filter((x) => x[0].length < 15).length > 0.2 * n) return null;
    let was = null;
    return P.map(([j, x, y, z]) => {
      if (j.length < 15) { was = null; return [0, 0, 0]; }
      const at = [median(x), median(y), median(z)], turn = was ? Math.min(1, Math.hypot(at[0] - was[0], at[1] - was[1], at[2] - was[2])) : 0; was = at;
      return [j.filter((v) => v > 0.02).length / j.length, j.filter((v) => v > 0.1).length / j.length, turn];
    });
  }
  function moveFeats(m) {
    const F = [], n = m.length, run = (v) => { let q = 0; return v.map((x) => (q = x[0] > 0.1 ? 0 : q + 1)); };
    for (const c of [0, 1, 2]) for (const s of [1, 4, 14]) F.push(gauss(m.map((x) => x[c]), s).map((x) => Math.sqrt(Math.max(0, x))));
    const a = run(m), b = run(m.slice().reverse()).reverse();
    F.push(a.map((x) => Math.log1p(x)), b.map((x) => Math.log1p(x)), a.map((x, i) => Math.log1p(Math.min(x, b[i]))));
    return F;
  }
  // Neighbouring pieces help each other: a hidden Markov model with the change
  // rates of the lab nights. Returns 'w', 'l', 'd' or 'r' for each piece.
  function stagesOf(h, m) {
    if (h.length < 240) return null; // under two hours says little
    const pw = m ? 0.3 : 0.2, E = stageProbs(h, m).map((p) => p.map((x, c) => Math.pow(x, pw) / Math.pow(SM.pi[c], pw / 2))), n = h.length, al = [], be = new Array(n), norm = (v) => { const q = v[0] + v[1] + v[2] + v[3]; return v.map((x) => x / q); };
    al.push(norm(E[0]));
    for (let i = 1; i < n; i++) al.push(norm(E[i].map((e, c) => e * (al[i - 1][0] * SM.a[0][c] + al[i - 1][1] * SM.a[1][c] + al[i - 1][2] * SM.a[2][c] + al[i - 1][3] * SM.a[3][c]))));
    be[n - 1] = [1, 1, 1, 1];
    for (let i = n - 2; i >= 0; i--) be[i] = norm(SM.a.map((a) => a[0] * E[i + 1][0] * be[i + 1][0] + a[1] * E[i + 1][1] * be[i + 1][1] + a[2] * E[i + 1][2] * be[i + 1][2] + a[3] * E[i + 1][3] * be[i + 1][3]));
    return al.map((a, i) => { const q = a.map((x, c) => x * be[i][c]); return 'wldr'[q.indexOf(Math.max.apply(null, q))]; }).join('');
  }
  // Stages for a night, with the band's own asleep or awake kept where it has one.
  function addStages(s, hr, labels, accel, rr, usual) {
    const n = Math.floor((s.wake - s.bed) / 30000), c = new Array(n).fill(0), a = new Array(n).fill(0);
    for (const x of hr) { const i = Math.floor((x[0] - s.bed) / 30000); if (i >= 0 && i < n && x[1] >= 25 && x[1] <= 230) { c[i]++; a[i] += x[1]; } }
    const h = a.map((x, i) => (c[i] ? x / c[i] : null));
    for (let i = 0, lastAt = -1; i <= n; i++) if (i === n || h[i] != null) { // fill short holes with a straight line
      for (let k = lastAt + 1; k < i; k++) h[k] = lastAt < 0 ? h[i] : i === n ? h[lastAt] : h[lastAt] + ((h[i] - h[lastAt]) * (k - lastAt)) / (i - lastAt);
      lastAt = i;
    }
    const mv = MOVE.on && accel && accel.length ? moves(accel, s.bed, n) : null;
    let st = stagesOf(h, mv); if (!st) return; s.by = mv ? 'move' : 'hr';
    if (BEATS.on && Beat && rr && rr.length) { // awake comes from the band, or from the heart rate where the band says nothing
      const wake = st.split('').map((x, i) => { const l = labels && labels[i >> 1]; return l === false || (l !== true && x === 'w'); }), y = Beat.stages(rr.filter((x) => x[0] >= s.bed - 2 * MIN && x[0] < s.wake + 2 * MIN), s.bed, n, wake, usual);
      if (y) { st = y; s.by = 'beats'; if (usual) s.own = true; }
    }
    if (labels && s.by !== 'beats') st = st.split('').map((x, i) => { const l = labels[i >> 1]; return l === false ? 'w' : l === true && x === 'w' ? 'l' : x; }).join('');
    s.stages = st; s.min = { w: 0, l: 0, d: 0, r: 0 };
    for (const x of st) s.min[x] += 0.5;
    s.asleep = s.min.l + s.min.d + s.min.r;
    s.stage5 = [];
    for (let i = 0; i < n; i += 10) { const q = st.slice(i, i + 10); s.stage5.push('ldrw'.split('').sort((x, y) => q.split(y).length - q.split(x).length)[0]); }
    const on = st.search(/[ldr]{10}/); s.latency = on < 0 ? null : on / 2; // five minutes without waking
    s.wakes = (st.slice(Math.max(0, on)).match(/w+/g) || []).length; // times awake after that
  }

  // HRV and resting heart rate for the night, the way WHOOP describes them:
  // 5-minute windows moved on by 30 seconds through all of sleep, waking left
  // out, and an average that counts deep sleep and later windows more. How much
  // more is our choice: later windows up to three times the first, and up to
  // double by how much of the window was deep (without stages, the calmest third).
  function nightRest(s, rr, moved) {
    const W5 = 5 * MIN, calm = quantile(s.curve.filter((x) => x != null), 0.33), all = rr.filter((r) => r[0] >= s.bed && r[0] < s.wake);
    const ok = cleanBeats(all), N = all.length, P = [new Float64Array(N + 1), new Float64Array(N + 1), new Float64Array(N + 1), new Float64Array(N + 1)]; // clean beats, pairs, squares, time covered
    for (let i = 0; i < N; i++) {
      const pair = i && all[i][2] && ok[i] && ok[i - 1], d = pair ? all[i][1] - all[i - 1][1] : 0;
      [ok[i] ? 1 : 0, pair ? 1 : 0, d * d, all[i][1]].forEach((v, k) => { P[k][i + 1] = P[k][i] + v; });
    }
    const h = [], v = []; let a = 0, e = 0;
    for (let t = s.bed; t + W5 <= s.wake; t += MIN / 2) {
      while (a < N && all[a][0] < t) a++;
      while (e < N && all[e][0] < t + W5) e++;
      const mid = Math.floor((t + W5 / 2 - s.bed) / W5), k = Math.round((t - s.bed) / (MIN / 2)), st = s.stages ? s.stages.slice(k, k + 10) : '', share = (c) => (st.split(c).length - 1) / 10;
      if (share('w') > 0.5) continue;
      const w = (0.5 + (t - s.bed) / (s.wake - s.bed)) * (1 + (st ? share('d') : s.curve[mid] != null && s.curve[mid] <= calm ? 1 : 0));
      if (s.curve[mid] != null) h.push([s.curve[mid], w]);
      if (moved[mid] && moved[mid][0] > 0.2 * moved[mid][1]) continue;
      const g = (q) => P[q][e] - P[q][a], n = e - a; // skip windows with bad beats or beats missing
      if (n >= 60 && g(0) >= 0.9 * n && g(1) >= 50 && g(3) >= 0.7 * W5) v.push([Math.sqrt(g(2) / g(1)), w, mid]);
    }
    const avg = (l) => { // odd windows are pulled in to 3 robust SDs of the median
      const x = l.map((q) => q[0]), m = median(x), r = 3 * 1.4826 * median(x.map((q) => Math.abs(q - m))), sum = l.reduce((q, y) => q + y[1], 0);
      return l.reduce((q, y) => q + y[1] * (r > 0 ? clamp(y[0], m - r, m + r) : y[0]), 0) / sum;
    };
    return { rhr: h.length ? avg(h) : null, hrv: v.length ? avg(v) : null, n: new Set(v.map((x) => x[2])).size };
  }

  // ---------- one day ----------
  // data: { hr, rr, motion?, temp?, steps?, sleep? } covering dayWindow(key)
  // fix: { bed, wake } in ms when the user set the times, or { none: true }
  // acts: [{ id, start, end, type }] started or logged by the user
  function analyzeDay(key, data, profile, fix, acts) {
    const w = dayWindow(key), ds = dayStart(key), de = w.to;
    const hr = data.hr || [], rr = data.rr || [];
    const out = { day: key, v: VERSION, hrMin: 0 };

    // sleep: 18:00 the evening before to 18:00
    const nightEnd = Math.min(de, w.from + 24 * HOUR), b = bins(hr, w.from, nightEnd);
    let blk = null;
    if (fix && fix.none) blk = null;
    else if (fix && fix.bed && fix.wake > fix.bed) {
      const auto = (data.sleep && data.sleep.length && fromBand(data.sleep, w.from, b.n)) || fromHr(b);
      blk = { a: clamp(Math.floor((fix.bed - w.from) / MIN), 0, b.n), b: clamp(Math.ceil((fix.wake - w.from) / MIN), 0, b.n), labels: auto ? auto.labels : null, how: 'you' };
      if (blk.b - blk.a < 30) blk = null;
    } else blk = (data.sleep && data.sleep.length && fromBand(data.sleep, w.from, b.n)) || fromHr(b);

    if (blk) {
      const len = blk.b - blk.a;
      const cov = b.m.slice(blk.a, blk.b).filter((x) => x != null).length / len;
      const gap = longestGap(b, blk.a, blk.b);
      const s = { bed: w.from + blk.a * MIN, wake: w.from + blk.b * MIN, how: blk.how, coverage: cov };
      // asleep from the first or up to the last minute recorded: the real times are unknown
      if (blk.how !== 'you') {
        let first = 0, end = b.n; while (first < end && b.m[first] == null) first++; while (end > first && b.m[end - 1] == null) end--;
        if (first > 0 && first < end && blk.a - first <= 5) s.early = true;
        if (first < end && end < b.n && end - blk.b <= 5) s.late = true;
      }
      if (blk.how === 'band') {
        const mv = (data.motion || []).filter((x) => x[0] >= s.bed && x[0] < s.wake), usual = median(b.m.slice(blk.a, blk.b).filter((x) => x != null).concat(0));
        if (mv.length > 600) {
          const top = Math.max(0.05, 4 * median(mv.map((x) => x[1]))), c = {};
          for (const [t, g] of mv) { const i = Math.floor((t - w.from) / MIN); c[i] = c[i] || [0, 0]; c[i][1]++; if (g > top) c[i][0]++; }
          for (let i = blk.a; i < blk.b; i++) if (blk.up[i] && c[i] && c[i][0] <= 0.05 * c[i][1] && b.m[i] != null && b.m[i] <= usual + 6) blk.labels[i] = null; // the stage model decides
        }
        // lying still just before, heart rate settling towards sleep: time to fall asleep
        let k = blk.a - 1, first = blk.a;
        for (; k >= 0 && k >= blk.a - 60 && first - k <= 10; k--) if (blk.rest[k] && b.m[k] != null && b.m[k] <= usual + 10) first = k;
        s.lay = blk.a - first;
      }
      const lab = blk.labels ? blk.labels.slice(blk.a, blk.b).filter((x) => x != null) : [];
      const labelled = lab.length / len;
      if ((blk.how === 'band' ? labelled >= 0.8 : cov >= 0.8 && gap <= 30) && lab.length) {
        s.asleep = (len * lab.filter(Boolean).length) / lab.length;
      } else if (blk.how === 'you') s.asleep = len; // only the times you gave
      if (cov >= 0.8 && gap <= 30) { addStages(s, hr, blk.how === 'band' ? blk.labels.slice(blk.a, blk.b) : null, data.accel, rr, profile && profile.stageUsual); if (s.early) s.latency = null; else if (s.lay && s.latency != null) s.latency += s.lay; }
      // minute by minute, with an hour either side, for the night's heart rate graph
      const n0 = Math.max(0, blk.a - (s.lay || 0) - 60), n1 = Math.min(b.n, blk.b + 60);
      s.near = { from: w.from + n0 * MIN, hr: b.m.slice(n0, n1).map((x) => (x == null ? null : Math.round(x))) };
      s.curve = [];
      for (let i = blk.a; i < blk.b; i += 5) { const v = b.m.slice(i, Math.min(i + 5, blk.b)).filter((x) => x != null); s.curve.push(v.length && (i + 3 <= blk.b || !s.curve.length) ? Math.round(mean(v)) : null); }

      // five-minute windows inside sleep; restless ones are left out
      const still = (data.motion || []).filter((x) => x[0] >= s.bed && x[0] < s.wake);
      const limit = still.length > 600 ? Math.max(0.05, 4 * median(still.map((x) => x[1]))) : null;
      const moved = {};
      if (limit) for (const [t, g] of still) { const i = Math.floor((t - s.bed) / (5 * MIN)); moved[i] = moved[i] || [0, 0]; moved[i][1]++; if (g > limit) moved[i][0]++; }
      const wins = {};
      for (const r of rr) if (r[0] >= s.bed && r[0] < s.wake) { const i = Math.floor((r[0] - s.bed) / (5 * MIN)); (wins[i] = wins[i] || []).push(r); }
      const ln = [], at = [], psds = [];
      s.ln5 = s.curve.map(() => null);
      Object.keys(wins).map(Number).sort((x, y) => x - y).forEach((i) => {
        if (moved[i] && moved[i][0] > 0.2 * moved[i][1]) return;
        const v = windowRmssd(wins[i]);
        if (v) { ln.push(Math.log(v)); at.push(i); s.ln5[i] = Math.round(Math.log(v) * 1000) / 1000; }
        const p = windowPsd(wins[i], s.bed + i * 5 * MIN);
        if (p) psds.push(p);
      });
      s.windows = ln.length;
      // six clean windows spread over at least two hours, or it isn't the night
      const night = nightRest(s, rr, moved);
      if (cov >= 0.6 && len * cov >= 180 && night.rhr != null) s.rhr = night.rhr;
      if (ln.length >= 6 && at[at.length - 1] - at[0] >= 24) { if (night.hrv) { s.hrv = night.hrv; s.lnrmssd = Math.log(night.hrv); } s.resp = respNight(psds); }
      const temp = (data.temp || []).filter((x) => x[0] >= s.bed && x[0] < s.wake && x[1] > 25 && x[1] < 42).map((x) => x[1]);
      if (temp.length >= 600) s.temp = median(temp);
      // blood oxygen: the band reads it a few times an hour asleep; the middle of at least three
      const ox = (data.oxygen || []).filter((x) => x[0] >= s.bed && x[0] < s.wake).map((x) => x[1]);
      if (ox.length >= 3) { s.spo2 = median(ox); s.oxN = ox.length; }
      out.sleep = s;
      if (blk.naps && blk.naps.length) out.naps = blk.naps.map((x) => ({ start: w.from + x[0] * MIN, end: w.from + x[1] * MIN }));
    }

    const st = (data.steps || []).filter((x) => x[0] >= ds && x[0] < de);
    // the calendar day: seconds spent at each heart rate, so load can be
    // recomputed when the profile or resting rate changes
    const day = hr.filter((x) => x[0] >= ds && x[0] < de && x[1] >= 25 && x[1] <= 230);
    const { hist, secs, max, min } = histOf(day);
    out.hrMin = Math.round(secs / 60);
    const own = (acts || []).filter((a) => a.end > a.start && a.start < de && a.end > ds); let found = [];
    if (day.length) {
      out.hist = hist; out.max = max; out.min = min; out.upTo = day[day.length - 1][0];
      let lo = 0, sum = 0, peak = 0; // highest 30-second mean
      for (let i = 0; i < day.length; i++) {
        sum += day[i][1];
        while (day[i][0] - day[lo][0] > 30000) sum -= day[lo++][1];
        if (i - lo >= 20 && day[i][0] - day[lo][0] >= 25000) peak = Math.max(peak, sum / (i - lo + 1));
      }
      out.peak = Math.round(peak);
      const d = bins(day, ds, de);
      out.low5 = lowest5(d, 0, d.n);
      out.curve = [];
      for (let i = 0; i < d.n; i += 5) { const v = d.m.slice(i, i + 5).filter((x) => x != null); out.curve.push(v.length ? Math.round(mean(v)) : null); }
      // five-minute HRV through the day, for the stress view, and the windows
      // spent walking or running, which are left out of it
      const by = {};
      for (const x of rr) if (x[0] >= ds && x[0] < de) { const i = Math.floor((x[0] - ds) / (5 * MIN)); (by[i] = by[i] || []).push(x); }
      out.ln5 = out.curve.map((_, i) => { const v = by[i] ? windowRmssd(by[i]) : null; return v ? Math.round(Math.log(v) * 1000) / 1000 : null; });
      const mv = {};
      for (const [t, a] of data.activity || []) if (t >= ds && t < de) { const i = Math.floor((t - ds) / (5 * MIN)); mv[i] = mv[i] || [0, 0]; mv[i][1]++; if (a) mv[i][0]++; }
      out.busy = Object.keys(mv).filter((i) => mv[i][0] > 0.3 * mv[i][1]).map(Number);
      const hard = workouts(d, ds, profile, out.low5), walks = walksOf(d, ds, profile, out.low5, st).filter((w) => !hard.some((a) => a.start < w.end && a.end > w.start));
      found = hard.concat(walks).filter((f) => !own.some((a) => a.start < f.end && a.end > f.start));
    }
    // Saved activities count without the band too. carried: started the day before, so that day has it.
    // Heart rate is read to the activity's own end, which may be past midnight.
    if (day.length || own.length) out.workouts = own.filter((a) => !a.hide && !a.carried).concat(found).sort((a, b) => a.start - b.start).map((a) => {
      const h = histOf(hr.filter((x) => x[0] >= a.start && x[0] < a.end && x[1] >= 25 && x[1] <= 230));
      return Object.assign({}, a, { hist: h.hist, secs: Math.round(h.secs), avg: h.avg, max: h.max });
    });
    const walked = (a, b) => { let n = 0; for (let i = 1; i < st.length; i++) if (st[i][0] > a && st[i][0] <= b) n += stepsIn(st, i); return n; };
    if (st.length > 1) { out.steps = walked(ds, de); (out.workouts || []).forEach((w) => { if (st[0][0] <= w.start + 5 * MIN && st[st.length - 1][0] >= w.end - 5 * MIN) w.steps = walked(w.start, w.end); }); }
    return out;
  }
  function histOf(rows) { // seconds at each heart rate; one sample stands for 3 s at most
    const hist = {};
    let secs = 0, max = 0, min = 999, sum = 0;
    for (let i = 0; i < rows.length; i++) {
      const v = Math.round(rows[i][1]), dt = i + 1 < rows.length ? Math.min(3, Math.max(0, (rows[i + 1][0] - rows[i][0]) / 1000)) : 1;
      hist[v] = Math.round(((hist[v] || 0) + dt) * 10) / 10; secs += dt; sum += v;
      if (v > max) max = v;
      if (v < min) min = v;
    }
    return { hist, secs, max: rows.length ? max : null, min: rows.length ? min : null, avg: rows.length ? Math.round(sum / rows.length) : null };
  }
  // steps between two readings; a rise faster than anyone walks is the counter starting over or misread
  function stepsIn(st, i) { const x = (st[i][1] - st[i - 1][1] + 65536) % 65536; return x < 30000 && x <= 15 + (5 * (st[i][0] - st[i - 1][0])) / 1000 ? x : 0; }
  // A walk the heart barely notices: 15 minutes or more of steady steps, with
  // breaks of up to three minutes, while the heart rate averages 20% of reserve.
  // WHOOP also joins movement to heart rate and asks for about 15 minutes; the
  // step and heart rate limits are ours.
  function walksOf(d, ds, profile, low, st) {
    const top = hrMaxOf(profile), per = [], out = [];
    if (!top || low == null) return out;
    for (let i = 1; i < st.length; i++) if (st[i][0] - st[i - 1][0] <= 2 * MIN) { const m = Math.floor((st[i][0] - ds) / MIN); per[m] = (per[m] || 0) + stepsIn(st, i); }
    const rest = Math.min(low, 70); let cur = null;
    const close = () => {
      if (cur && cur[1] - cur[0] >= 14) {
        const hr = d.m.slice(cur[0], cur[1] + 1).filter((v) => v != null), n = per.slice(cur[0], cur[1] + 1).reduce((a, b) => a + (b || 0), 0);
        if (n / (cur[1] - cur[0] + 1) >= 60 && hr.length && (mean(hr) - rest) / (top - rest) >= 0.2) out.push({ start: ds + cur[0] * MIN, end: ds + (cur[1] + 1) * MIN, type: 'Walk', auto: true });
      }
      cur = null;
    };
    for (let m = 0; m < per.length; m++) { if (!(per[m] >= 50)) continue; if (cur && m - cur[1] <= 4) cur[1] = m; else { close(); cur = [m, m]; } }
    close(); return out;
  }
  // At least ten minutes at half of heart rate reserve or more, allowing
  // three-minute breaks.
  function workouts(d, ds, profile, low) {
    const top = hrMaxOf(profile);
    if (!top || low == null) return [];
    const rest = Math.min(low, 70), thr = rest + 0.5 * (top - rest);
    const blocks = [];
    let cur = null;
    d.m.forEach((v, i) => {
      if (v == null || v < thr) return;
      if (cur && i - cur[1] <= 3) cur[1] = i; else blocks.push(cur = [i, i]);
    });
    return blocks.filter((x) => x[1] - x[0] >= 9).map(([a, b]) => ({ start: ds + a * MIN, end: ds + (b + 1) * MIN, auto: true }));
  }

  // ---------- load ----------
  // Zones are shares of heart rate reserve, as WHOOP publishes them:
  // 40 to 60, 60 to 70, 70 to 80, 80 to 90 and 90 to 100%.
  //
  // x runs from the person's own resting rate (0) to their own maximum (1).
  // Load: every recorded minute counts a little, asleep too, and far more the
  // higher x is. In WHOOP's exports almost any activity over ten minutes scores
  // at least 4, so the scale starts there and load fills the rest. For an
  // activity START fades in over its first minutes above the resting rate. A day
  // builds it up over the night and the first hours, because members wake up with
  // a few points, but is never less far along than its activities.
  // Fitted to exports that members shared openly: see docs/scores.md.
  const START = 4, CALM = 0.86, HARD = 1000, POWER = 3.5, SCALE = 12270, STEEP = 1.284, FADE = 1.5, DAWN = 15;
  // Lifting works muscles harder than the heart rate shows. WHOOP adds a muscle load; without
  // sets and weights this is its usual amount per minute, found the same way as the rest.
  // Muscle load from a strength log. A set counts by its weight against your best on that exercise so far
  // (estimated one-rep maximum, kg * (1 + reps / 30)); a hold by its seconds. An everyday set, about 85% of your best,
  // is worth the three average minutes it takes with its rest, so an ordinary session reads as before.
  // Under five repetitions counts for less: one heavy lift is less work than a full set. Ours: WHOOP doesn't publish its own.
  const SET = (3 * 90) / (0.85 * 0.85), BODY = 0.65; // BODY: share of body weight moved in a push-up or squat
  const liftedOf = (s, kg) => (s.s ? s.s : s.r ? ((s.kg || 0) + (s.bw && kg ? BODY * kg : 0)) * (1 + Math.min(s.r, 30) / 30) : 0);
  function setsLoad(a, best, kg) {
    const w = (a.sets || []).filter((s) => s.r || s.s); if (!w.length || a.recovery) return null;
    const sum = w.reduce((t, s) => { const top = best[s.x], x = liftedOf(s, kg); return t + SET * (s.r && !s.s && s.r < 5 ? s.r / 5 : 1) * (top && x ? Math.max(0.1, Math.pow(x / top, 2)) : 0.7); }, 0);
    const avg = (LIFT * (a.end - a.start)) / MIN; // a half-filled log or a slip in typing stays near the average
    return clamp(sum, 0.4 * avg, 2.5 * avg);
  }
  const LIFT = 90, isLift = (t) => /^(strength|weight|power ?lift|functional|crossfit)/i.test(t || ''), liftOf = (a) => (a && !a.recovery && (isLift(a.type) || /^hiit/i.test(a.type || '')) ? (LIFT * (a.end - a.start)) / MIN : 0);
  const scaleOf = (load, begun) => START * (begun == null ? 1 : begun) + (21 - START) / (1 + Math.pow(SCALE / Math.max(load, 1e-9), STEEP));
  // acts: for a whole day, how far along its activities are; left out for an activity
  // lift: muscle load to add
  // byMax: show zones as shares of the maximum rate instead, 50 to 100%. Strain, fitness and body age don't change with it.
  function strainOf(hist, rest, top, acts, lift, byMax) {
    let load = lift || 0, up = 0;
    const zones = [0, 0, 0, 0, 0], reserve = [0, 0, 0, 0, 0];
    for (const bpm in hist) {
      const x = clamp((bpm - rest) / (top - rest), 0, 1), min = hist[bpm] / 60;
      if (x >= 0.4) reserve[x < 0.6 ? 0 : Math.min(4, Math.floor(x * 10 + 1e-9) - 5)] += min;
      const m = bpm / top; if (byMax && m >= 0.5) zones[Math.min(4, Math.floor(m * 10 + 1e-9) - 5)] += min;
      load += min * (CALM + HARD * Math.pow(x, POWER));
      up += x * min;
    }
    const begun = acts ? Math.max(1 - Math.exp(-up / DAWN), ...acts) : 1 - Math.exp(-Math.pow(up / FADE, 3));
    return { load, begun, strain: scaleOf(load, begun), zones: byMax ? zones : reserve, reserve };
  }
  // Keytel 2005, only for minutes above 30% of reserve, where it applies
  function caloriesOf(hist, rest, top, p) {
    if (!p || !p.age || !p.weight) return null;
    let kj = 0;
    for (const bpm in hist) {
      if ((bpm - rest) / (top - rest) < 0.3) continue;
      const men = -55.0969 + 0.6309 * bpm + 0.1988 * p.weight + 0.2017 * p.age;
      const women = -20.4022 + 0.4472 * bpm - 0.1263 * p.weight + 0.074 * p.age;
      kj += Math.max(0, p.sex === 'f' ? women : p.sex === 'm' ? men : (men + women) / 2) * hist[bpm] / 60;
    }
    return kj / 4.184;
  }

  // Resting burn in kcal a day: revised Harris-Benedict (Roza 1984), or Schofield
  // 1985 for adults, which needs only weight, while the height is unknown.
  function restingBurn(p) {
    if (!p || !p.age || !p.weight) return null;
    const { age: a, weight: w, height: h } = p;
    const m = h ? 88.362 + 13.397 * w + 4.799 * h - 5.677 * a : a < 30 ? 15.057 * w + 692.2 : a < 60 ? 11.472 * w + 873.1 : 11.711 * w + 587.7;
    const f = h ? 447.593 + 9.247 * w + 3.098 * h - 4.33 * a : a < 30 ? 14.818 * w + 486.6 : a < 60 ? 8.126 * w + 845.6 : 9.082 * w + 658.5;
    return p.sex === 'm' ? m : p.sex === 'f' ? f : (m + f) / 2;
  }
  // The whole day: resting burn for the recorded minutes at rest, plus the
  // heart rate estimate for the minutes above 30% of the reserve.
  function dayCalories(hist, rest, top, p) {
    const act = caloriesOf(hist, rest, top, p), bmr = restingBurn(p);
    if (act == null || bmr == null) return null;
    let calm = 0;
    for (const bpm in hist) if ((bpm - rest) / (top - rest) < 0.3) calm += hist[bpm];
    return act + bmr * calm / 86400;
  }

  // VO2 max from resting numbers alone, like WHOOP's passive model: sex, age,
  // height, weight, sleeping heart rate and activity. Jurca et al. 2005, NASA
  // model, in METs. Its activity levels are answers to a question; the minutes
  // a week that stand for each one here are our reading of them.
  function vo2Of(p, rhr, days) {
    if (!p.age || !p.height || !p.weight || rhr == null) return null;
    const full = days.filter((d) => d.hrMin >= 600 && d.zones);
    if (full.length < 7) return null;
    const wk = (f) => 7 * mean(full.map(f)), aerobic = wk((d) => (d.reserve || d.zones).reduce((a, b) => a + b, 0)); // from 40% of the reserve: moderate and up
    const act = aerobic > 180 ? 3.03 : aerobic >= 60 ? 1.76 : aerobic >= 20 ? 1.06 : aerobic >= 10 ? 0.32 : 0;
    const met = 18.07 + 2.77 * (p.sex === 'm' ? 1 : p.sex === 'f' ? 0 : 0.5) - 0.1 * p.age - 0.17 * p.weight / Math.pow(p.height / 100, 2) - 0.03 * rhr + act;
    return clamp(3.5 * met, 10, 90);
  }

  // ---------- recovery ----------
  // Spread of a personal baseline, pulled towards a typical value while there
  // are few nights, so one odd night can't swing the score. From seven values
  // on, outliers are pulled in to 3 robust SDs of the median first, so a few
  // nights of illness don't widen "usual" for a month.
  function baseline(all, prior) {
    let vals = all;
    if (all.length >= 7) {
      const m = median(all), q = 3 * 1.4826 * median(all.map((x) => Math.abs(x - m)));
      if (q > 0) vals = all.map((x) => clamp(x, m - q, m + q));
    }
    const n = vals.length, s = n > 1 ? sd(vals) : 0;
    return { n, mean: mean(vals), sd: Math.sqrt((n * s * s + 5 * prior * prior) / (n + 5)) };
  }
  const W = { hrv: 0.55, rhr: 0.25, sleep: 0.2 }, R = 0.5; // R: usual HRV to resting-rate correlation
  function recoveryOf(night, base, perf) {
    const z = { hrv: (night.lnrmssd - base.hrv.mean) / base.hrv.sd, rhr: (base.rhr.mean - night.rhr) / base.rhr.sd };
    if (perf != null) z.sleep = clamp((perf - 82) / 15, -2, 1); // sleep performance; 82 is the average WHOOP gives
    let w = 0, sum = 0, v = 0;
    for (const k in z) { w += W[k]; sum += W[k] * z[k]; v += W[k] * W[k]; }
    // a weighted sum of z-scores has SD below 1, which would crowd every day
    // towards 50; divide by its expected SD
    const spread = Math.sqrt(v + 2 * W.hrv * W.rhr * R) / w;
    // breathing rate and skin temperature only ever take away, and only when
    // they are well outside your usual
    let off = 0;
    for (const k of ['resp', 'temp']) if (base[k] && night[k] != null) {
      z[k] = (night[k] - base[k].mean) / base[k].sd;
      off += 0.35 * clamp(Math.abs(z[k]) - 1.5, 0, 2);
    }
    // WHOOP says members average 58%, and a study of its data gives 57 with a
    // spread of 22 (PMC10333556). 0.24 and 0.67 give our scores the same shape.
    return { score: Math.round(clamp(100 * normCdf(0.24 + 0.67 * (sum / w / spread) - off), 1, 99)), z };
  }

  // ---------- sleep performance ----------
  // The four parts and their thresholds are WHOOP's; the weights are ours.
  const SW = { hours: 0.5, consistency: 0.2, efficiency: 0.15, stress: 0.15 };
  // Your usual range: the average of the last 30 days give or take one standard deviation, once 4 days are known.
  function usual(days, key, pick, min) {
    const past = days.filter((d) => d.day < key && d.day >= addDays(key, -30)).map(pick).filter((x) => x != null);
    if (past.length < 4) return { n: past.length, lo: null, hi: null };
    const m = mean(past), w = Math.max(sd(past), min || 0);
    return { n: past.length, lo: Math.max(0, m - w), hi: m + w };
  }
  const LEVELS = { perf: [70, 85], hours: [70, 85], consistency: [70, 80], efficiency: [80, 90] };
  // 0 poor, 1 sufficient, 2 optimal
  const levelOf = (k, v) => (v == null ? null : k === 'stress' ? (v > 5 ? 0 : v >= 1 ? 1 : 2) : v >= LEVELS[k][1] ? 2 : v >= LEVELS[k][0] ? 1 : 0);
  function sleepScore(p) {
    if (p.hours == null) return null;
    const v = { hours: p.hours, consistency: p.consistency, efficiency: p.efficiency, stress: p.stress == null ? null : clamp(100 - 6 * p.stress, 0, 100) };
    let w = 0, sum = 0;
    for (const k in SW) if (v[k] != null) { w += SW[k]; sum += SW[k] * v[k]; }
    return Math.round(sum / w);
  }
  // Same clock minute on consecutive days: how often were you in the same state,
  // asleep or awake? Four days, scaled like the Sleep Regularity Index
  // (Phillips 2017), so chance is 0 and identical days are 100. rows: [bed, wake]
  // in minutes from midnight of each day, null for a day without a night.
  function consistencyOf(rows) {
    let same = 0, n = 0;
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1], b = rows[i]; if (!a || !b) continue;
      for (let m = -360; m < 1080; m += 5) { n++; if ((m >= a[0] && m < a[1]) === (m >= b[0] && m < b[1])) same++; }
    }
    return n >= 2 * 288 ? Math.round(clamp(200 * same / n - 100, 0, 100)) : null;
  }

  // ---------- stress, 0 to 3 ----------
  // Heart rate above and HRV below your own waking, resting level of the last
  // 14 days. About 1.4 is a usual moment for you. Exercise, walking and sleep are left out.
  function restingWindows(o, next) {
    if (!o.curve || o.rest == null) return [];
    const ds = dayStart(o.day), busy = new Set(o.busy || []), top = o.hrMax || 190;
    const asleep = (t) => [o.sleep, next && next.sleep].some((s) => s && t + 5 * MIN > s.bed && t < s.wake) || (o.naps || []).some((n) => t + 5 * MIN > n.start && t < n.end);
    const inAct = (t) => (o.workouts || []).some((a) => t + 5 * MIN > a.start && t < a.end + 10 * MIN);
    const res = [];
    o.curve.forEach((hr, i) => {
      const t = ds + i * 5 * MIN;
      if (hr == null || busy.has(i) || asleep(t) || inAct(t) || (hr - o.rest) / (top - o.rest) >= 0.3) return;
      res.push({ i, hr, ln: o.ln5 ? o.ln5[i] : null });
    });
    return res;
  }
  // From how unusual a moment is (z) to 0 to 3. An ordinary waking day should be mostly medium,
  // where a plain normal curve would give low, medium and high a third each. The stretch is our own estimate. Far below a
  // calm waking moment, as in deep sleep, it flattens near 0.3, so a restless spell at night still shows.
  // High runs from there up to a little above the wearer's maximum heart rate (full: how unusual that would be), so hard effort still shows
  // its ups and downs; a plain curve would sit at 3.0 for a whole workout.
  const ROOM = 10; // beats above the maximum before the line touches 3.0, so a new peak still shows
  const HIGH = 1.0; // z where high begins
  const levelAt = (z, full) => { if (z > HIGH) return Math.round(100 * (2 + Math.min(1, (z - HIGH) / Math.max(2, full - HIGH)))) / 100; let u = 0.52 * z - 0.08; if (u < 0) u /= Math.pow(1 + Math.pow(u / 1.3, 4), 0.25); return Math.round(30 * normCdf(u)) / 10; };
  const CALM3 = 36, CALM1 = 12; // calm waking time in 5-minute pieces: three hours for a full reading, one for an early one
  function stressOf(wins, past, least, top) {
    const hrs = past.map((x) => x.hr), lns = past.map((x) => x.ln).filter((x) => x != null);
    if (hrs.length < (least || CALM3)) return null;
    const h = baseline(hrs, 7), l = lns.length >= 24 ? baseline(lns, 0.3) : null;
    const zOf = (hr, ln) => { // 0.75: spread of the mean of two z at r = 0.5
      const z = (bpm) => { const a = (bpm - h.mean) / h.sd; return l && ln != null ? (a + (l.mean - ln) / l.sd) / 2 / Math.sqrt(0.75) : a; };
      return levelAt(z(hr), z((top || 190) + ROOM)); // 190 only while no maximum is known
    };
    const curve = new Array(288).fill(null);
    wins.forEach((x) => { curve[x.i] = zOf(x.hr, x.ln); });
    const v = curve.filter((x) => x != null);
    return v.length ? { curve, zOf, avg: mean(v), last: v[v.length - 1], high: v.filter((x) => x >= STRESS_CUT[1]).length * 5, hrvShare: wins.filter((x) => x.ln != null).length / wins.length } : null;
  }

  // Minutes at low, medium and high stress in a curve of 5-minute windows. The cut-offs live here only.
  const STRESS_CUT = [1, 2], stressLevels = (v) => [v.filter((x) => x < STRESS_CUT[0]).length * 5, v.filter((x) => x >= STRESS_CUT[0] && x < STRESS_CUT[1]).length * 5, v.filter((x) => x >= STRESS_CUT[1]).length * 5];

  // Strain target from recovery: straight lines through 10 at 34%, 14 at 67% and
  // 17 at 100%, so green days aim for high strain and red days for light. The
  // points are read off public descriptions of WHOOP's coach, not its code.
  function targetOf(recovery) {
    const r = recovery, mid = r < 34 ? 5 + (r / 34) * 5 : r < 67 ? 10 + ((r - 34) / 33) * 4 : 14 + ((r - 67) / 33) * 3;
    return { mid: Math.round(mid * 10) / 10, lo: Math.round((mid - 1) * 10) / 10, hi: Math.round((mid + 1) * 10) / 10 };
  }
  const strainWord = (s) => (s >= 18 ? 'all out' : s >= 14 ? 'strenuous' : s >= 10 ? 'moderate' : 'light');

  // Today against the 30 days before. dir: 1 up, -1 down, 0 typical; good: 1, -1
  // or 0 when the change is neither. better: 1 if more is better, -1 if less is.
  function versus(days, key, pick, better, min) {
    const now = days.find((d) => d.day === key), v = now ? pick(now) : null;
    const past = days.filter((d) => d.day < key && d.day >= addDays(key, -30)).map(pick).filter((x) => x != null);
    if (v == null || past.length < 4) return { v, n: past.length, mean: past.length ? mean(past) : null, dir: null };
    const m = mean(past), dz = (v - m) / Math.max(sd(past), min || 0.01 * Math.abs(m) || 1e-6), dir = dz > 0.5 ? 1 : dz < -0.5 ? -1 : 0;
    return { v, n: past.length, mean: m, dir, good: dir * (better || 0) };
  }

  const band = (score) => (score >= 67 ? 'good' : score >= 34 ? 'mid' : 'low');

  // days: analyzeDay results, oldest first. Adds everything that depends on
  // other days or the profile.
  function finalize(days, profile) {
    const p = profile || {}, base0 = (p.sleepNeed || 7.6) * 60;
    const ago = (d, n) => addDays(d.day, -n);
    // a higher maximum counts once two different days have reached it, so one bad reading can't shift every score
    const peak = days.map((d) => d.peak || 0).sort((a, b) => b - a)[1] || 0;
    const top = hrMaxOf(p, peak);
    const res = [], lifted = [];
    days.forEach((d, i) => {
      // your best on each exercise over the last 90 days, so getting stronger or a long break moves it
      (d.workouts || []).forEach((a) => (a.sets || []).forEach((s) => { const x = liftedOf(s, p.weight); if (x) lifted.push([d.day, s.x, x]); }));
      const best = {}; if ((d.workouts || []).some((a) => a.sets)) lifted.forEach(([k, n, x]) => { if (k >= ago(d, 90) && x > (best[n] || 0)) best[n] = x; });
      const muscle = (a) => { const v = setsLoad(a, best, p.weight); return v == null ? liftOf(a) : v; };
      const o = Object.assign({}, d), prev = res.slice(Math.max(0, i - 40));
      const within = (n) => prev.filter((x) => x.day >= ago(d, n));
      const nights = within(30).filter((x) => x.sleep && x.sleep.lnrmssd != null && x.sleep.rhr != null);
      const rhr14 = within(14).concat(d).filter((x) => x.sleep && x.sleep.rhr != null).map((x) => x.sleep.rhr);

      // resting rate: nights if there are any, else the calmest five minutes seen
      const lows = within(14).concat(d).map((x) => x.low5).filter((x) => x != null);
      o.rest = rhr14.length ? median(rhr14) : lows.length ? Math.min(70, Math.min.apply(null, lows)) : null;
      o.restKnown = rhr14.length > 0; o.hrMax = top;
      if (d.hist && top && o.rest != null) {
        o.kcal = dayCalories(d.hist, o.rest, top, p);
        o.partial = d.hrMin < 600; // under 10 hours of heart rate
        o.workouts = (d.workouts || []).map((a) => (a.secs && !a.recovery ? Object.assign({}, a, strainOf(a.hist, o.rest, top, null, muscle(a), p.zoneBy === 'max'), { muscle: muscle(a), kcal: caloriesOf(a.hist, o.rest, top, p) }) : a));
        const whole = strainOf(d.hist, o.rest, top, o.workouts.map((a) => a.begun || 0), o.workouts.reduce((t, a) => t + muscle(a), 0), p.zoneBy === 'max');
        o.load = whole.load; o.strain = whole.strain; o.zones = whole.zones; o.reserve = whole.reserve;
      }
      // VO2 max: once a week, on Sunday, with 14 nights in 21 days, as WHOOP does
      if (new Date(d.day + 'T12:00:00').getDay() === 0) {
        const v = within(20).concat(d).filter((x) => x.sleep && x.sleep.rhr != null).length >= 14 ? vo2Of(p, median(rhr14), within(27).concat(o)) : null;
        if (v != null) o.vo2 = v;
      } else { const yest = prev.find((x) => x.day === ago(d, 1)); if (yest && yest.vo2 != null) o.vo2 = yest.vo2; }

      // sleep need: your usual, plus some for a hard day before, plus debt
      const y = prev.find((x) => x.day === ago(d, 1));
      const short = within(7).filter((x) => x.sleep && x.sleep.asleep != null).map((x) => base0 - x.sleep.asleep);
      // averaged over at least three nights, so one short night isn't read as a week of them
      const debtOf = (l) => clamp(l.reduce((a, b) => a + b, 0) / Math.max(3, l.length), 0, 60), debt = debtOf(short);
      const extraOf = (x) => (x && x.strain != null ? clamp((x.strain - 10) * 4, 0, 40) : 0);
      const napOf = (x) => (x && x.naps ? Math.min(90, x.naps.filter((n) => n.start >= dayStart(x.day)).reduce((a, n) => a + (n.end - n.start) / MIN, 0)) : 0);
      const extra = extraOf(y), nap = napOf(y);
      o.need = { total: base0 + debt + extra - nap, base: base0, debt, extra, nap };
      const short2 = short.concat(d.sleep && d.sleep.asleep != null ? [base0 - d.sleep.asleep] : []).slice(-7), debt2 = debtOf(short2);
      o.tonight = { total: base0 + debt2 + extraOf(o) - napOf(o), base: base0, debt: debt2, extra: extraOf(o), nap: napOf(o) };
      // time in bed starts when you lie down to sleep, so falling asleep counts
      if (d.sleep) o.inBed = (d.sleep.wake - d.sleep.bed) / MIN + (d.sleep.lay || 0);
      if (d.sleep && d.sleep.asleep != null && (d.sleep.how !== 'you' || d.sleep.stages)) o.efficiency = Math.round(Math.min(100, 100 * d.sleep.asleep / o.inBed));
      if (d.sleep && d.sleep.asleep != null) o.hoursPct = Math.round(clamp(100 * d.sleep.asleep / o.need.total, 0, 100));
      const last4 = [3, 2, 1].map((n) => prev.find((x) => x.day === ago(d, n))).concat(d).map((x) => (x && x.sleep ? [(x.sleep.bed - dayStart(x.day)) / MIN, (x.sleep.wake - dayStart(x.day)) / MIN] : null));
      if (d.sleep) o.consistency = consistencyOf(last4);
      // stress asleep: the same 0 to 3 scale, against waking hours of the 14 days before
      if (d.sleep) {
        const pastCalm = [];
        for (const x of within(14)) pastCalm.push.apply(pastCalm, restingWindows(x, prev.find((q) => q.day === addDays(x.day, 1)) || d));
        const ref = stressOf([{ i: 0, hr: 60, ln: null }], pastCalm, CALM3, top);
        if (ref) {
          const c = d.sleep.curve.map((h, k) => (h == null ? null : ref.zOf(h, d.sleep.ln5 && d.sleep.ln5[k]))), v = c.filter((q) => q != null);
          if (v.length >= 24) o.sleepStress = { curve: c, avg: mean(v), pct: Math.round(100 * v.filter((q) => q >= STRESS_CUT[1]).length / v.length), levels: stressLevels(v) };
        }
      }
      o.sleepPct = d.sleep ? sleepScore({ hours: o.hoursPct, consistency: o.consistency, efficiency: o.efficiency, stress: o.sleepStress ? o.sleepStress.pct : null }) : null;
      if (o.sleepPct == null) delete o.sleepPct;
      const beds = within(7).concat(d).filter((x) => x.sleep).map((x) => [(x.sleep.bed - dayStart(x.day)) / MIN, (x.sleep.wake - dayStart(x.day)) / MIN]);
      if (beds.length >= 4) o.regular = Math.round((sd(beds.map((x) => x[0])) + sd(beds.map((x) => x[1]))) / 2);

      o.nights = nights.length;
      if (d.sleep && d.sleep.lnrmssd != null && d.sleep.rhr != null && nights.length >= 4) {
        const bl = { hrv: baseline(nights.map((x) => x.sleep.lnrmssd), 0.15), rhr: baseline(nights.map((x) => x.sleep.rhr), 2.5) };
        o.base = bl;
        for (const [k, prior] of [['resp', 0.6], ['temp', 0.3]]) { const v = nights.map((x) => x.sleep[k]).filter((x) => x != null); if (v.length >= 4) bl[k] = baseline(v, prior); }
        const r = recoveryOf(d.sleep, bl, o.sleepPct);
        o.recovery = r.score; o.z = r.z; o.band = band(r.score); o.calibrating = nights.length < 14; o.target = targetOf(r.score);
      }
      // vitals against your own normal range
      if (d.sleep) { // how far to trust the night
        const q = d.sleep, full = q.windows / Math.max(1, (q.wake - q.bed) / (5 * MIN));
        o.trust = q.asleep == null || q.lnrmssd == null ? 'low' : q.coverage >= 0.9 && full >= 0.5 && q.how !== 'hr' ? 'high' : 'medium';
      }
      o.vitals = {};
      [['hrv', 'lnrmssd', 0.15], ['rhr', 'rhr', 2.5], ['resp', 'resp', 0.6], ['temp', 'temp', 0.3], ['spo2', 'spo2', 1]].forEach(([k, f, prior]) => {
        const now = d.sleep ? d.sleep[f] : null;
        const past = within(30).filter((x) => x.sleep && x.sleep[f] != null).map((x) => x.sleep[f]);
        if (now == null) return;
        const v = { value: k === 'hrv' ? d.sleep.hrv : now };
        if (past.length >= 4) {
          const bl = baseline(past, prior), un = k === 'hrv' ? Math.exp : (x) => x;
          v.lo = un(bl.mean - 1.5 * bl.sd); v.hi = un(bl.mean + 1.5 * bl.sd); v.mid = un(bl.mean);
          v.ok = v.value >= v.lo && v.value <= v.hi;
        }
        o.vitals[k] = v;
      });
      res.push(o);
    });
    const calm = {};
    res.forEach((o, i) => { calm[o.day] = restingWindows(o, res[i + 1]); });
    res.forEach((o) => {
      if (!calm[o.day].length) return;
      const past = [];
      for (let n = 1; n <= 14; n++) past.push.apply(past, calm[addDays(o.day, -n)] || []);
      o.stress = stressOf(calm[o.day], past, CALM3, top);
      // The first days have too little behind them. From one calm hour on they are read against what there is, their
      // own day included: the ups and downs are real, but the level is a guess, so it is marked early and is
      // neither compared with other days nor used in the sleep score.
      if (!o.stress) {
        const all = past.concat(calm[o.day]); o.stressWait = past.length; o.calmMin = all.length;
        o.stress = stressOf(calm[o.day], all, CALM1, top); if (o.stress) o.stress.early = true;
        const ref = o.sleep && !o.sleepStress ? stressOf([{ i: 0, hr: 60, ln: null }], all, CALM1, top) : null;
        if (ref) {
          const c = o.sleep.curve.map((h, k) => (h == null ? null : ref.zOf(h, o.sleep.ln5 && o.sleep.ln5[k]))), v = c.filter((q) => q != null);
          if (v.length >= 24) o.sleepStress = { curve: c, avg: mean(v), pct: Math.round(100 * v.filter((q) => q >= STRESS_CUT[1]).length / v.length), levels: stressLevels(v), early: true };
        }
      }
      if (o.stress) {
        const st = o.stress, ds = dayStart(o.day), nx = res.find((x) => x.day === addDays(o.day, 1));
        st.calm = stressLevels(st.curve.filter((x) => x != null)); // waking hours outside activities, before sleep and activities join
        // the night's stretches that fall on this calendar day
        [o, nx].forEach((x) => { if (x && x.sleep) x.sleep.curve.forEach((h, k) => { const i = Math.floor((x.sleep.bed + k * 5 * MIN - ds) / (5 * MIN)); if (h != null && i >= 0 && i < 288 && st.curve[i] == null) st.curve[i] = st.zOf(h, x.sleep.ln5 && x.sleep.ln5[k]); }); });
        // the whole day includes activities, as WHOOP's total does
        (o.curve || []).forEach((h, i) => { const t = ds + i * 5 * MIN; if (h != null && st.curve[i] == null && (o.workouts || []).some((a) => t + 5 * MIN > a.start && t < a.end)) st.curve[i] = st.zOf(h, null); });
        const v = st.curve.filter((x) => x != null);
        st.day = mean(v); st.last = v[v.length - 1]; st.levels = stressLevels(v);
        delete st.zOf;
      }
    });
    return res;
  }

  // WHOOP describes its day averages as basic ones over your days with data, and gives a day no score only when there
  // is too little data. It names no number of hours, so the hour asked for here is our own line.
  const scored = (d) => d.hrMin >= 60;
  // Averages of the seven days ending on key, and of the seven before. The day in progress adds no strain or steps yet.
  function week(days, key, today) {
    const one = (end) => {
      const ds = days.filter((d) => d.day <= end && d.day > addDays(end, -7));
      const avg = (f) => { const v = ds.map(f).filter((x) => x != null && x !== false); return v.length ? { v: mean(v), n: v.length } : null; };
      const zones = [0, 0, 0, 0, 0];
      ds.forEach((d) => (d.zones || []).forEach((m, i) => { zones[i] += m; }));
      return { recovery: avg((d) => d.recovery), strain: avg((d) => (scored(d) && d.day !== today ? d.strain : null)), asleep: avg((d) => d.sleep && d.sleep.asleep), hrv: avg((d) => d.sleep && d.sleep.hrv), rhr: avg((d) => d.sleep && d.sleep.rhr), steps: avg((d) => (scored(d) && d.day !== today ? d.steps : null)), stress: avg((d) => d.stress && !d.stress.early && d.stress.avg),
        zones, acts: ds.reduce((a, d) => a + (d.workouts || []).length, 0), hrDays: ds.filter(scored).length };
    };
    return { now: one(key), before: one(addDays(key, -7)) };
  }
  // Days in a row with at least an hour of data; today counts once it has it.
  function streak(days, today) {
    const has = {}; days.forEach((d) => { has[d.day] = d.hrMin >= 60; });
    let n = 0, k = has[today] ? today : addDays(today, -1);
    while (has[k]) { n++; k = addDays(k, -1); }
    return n;
  }

  // Days that meet a mark: how many in a row up to today, the longest run, and how many in all.
  // Today only counts once it meets the mark. It ends a run only when its score is final (`known`), like a recovery.
  function runs(days, today, hit, known) {
    const has = {}; let total = 0; days.forEach((d) => { if (d.day <= today && hit(d)) { has[d.day] = true; total++; } });
    const t = days.find((d) => d.day === today); let now = 0, k = has[today] || (known && t && known(t)) ? today : addDays(today, -1); while (has[k]) { now++; k = addDays(k, -1); }
    let best = 0; Object.keys(has).forEach((q) => { if (has[addDays(q, -1)]) return; let n = 0, x = q; while (has[x]) { n++; x = addDays(x, 1); } best = Math.max(best, n); });
    return { now, best, total };
  }
  // Fitness level for age and sex from the Cooper Institute's ratings, as Garmin prints them: fair from the 40th
  // percentile, good 60th, excellent 80th, superior 95th. Ages 20 to 79.
  const VO2_LEVELS = { m: [[41.7, 45.4, 51.1, 55.4], [40.5, 44, 48.3, 54], [38.5, 42.4, 46.4, 52.5], [35.6, 39.2, 43.4, 48.9], [32.3, 35.5, 39.5, 45.7], [29.4, 32.3, 36.7, 42.1]],
    f: [[36.1, 39.5, 43.9, 49.6], [34.4, 37.8, 42.4, 47.4], [33, 36.3, 39.7, 45.3], [30.1, 33, 36.7, 41.1], [27.5, 30, 33, 37.8], [25.9, 28.1, 30.9, 36.7]] };
  function vo2Level(v, age, sex) {
    const t = VO2_LEVELS[sex], q = t && age >= 20 && age < 80 ? t[Math.floor(age / 10) - 2] : null;
    return v == null || !q ? null : ['Poor', 'Fair', 'Good', 'Excellent', 'Superior'][q.filter((x) => v >= x).length];
  }

  // ---------- body age ----------
  // WHOOP says its age is the plain sum of nine age impacts, each from published death-rate studies, already
  // corrected for overlap. Each impact here is zero at WHOOP's published target (or where WHOOP's own scale turns
  // from orange to green) and has the slope that fits a year of weekly WHOOP ages read off a member's screens.
  // Tested on the half of the year it was not fitted on: 0.6 to 1.0 years off (1.8 before). Shapes WHOOP's data could not show are marked
  // "ours" and are guesses. Method and tests in docs/scores.md.
  const PACE = [1, 0.5]; // steady habits read 1.0x, as WHOOP defines it
  const YCAP = 3; // no single habit moves more than 3 years: ours
  const yr = (v) => clamp(v, -YCAP, YCAP);
  // Where each impact is zero. Hours 7-9, consistency 70%, steps 8,000 (5,600 from age 60), zones 1-3 108 min and
  // zones 4-5 12-24 min a week (the grey on WHOOP's scales), strength 40 min a week, resting heart rate 60 (men) or
  // 64 (women), VO2 max the "good" level for age and sex (44 for a man of 30, 38 for a woman), lean mass 80% of
  // body weight (men) or 67% (women).
  const IMPACT = {
    hours: (h) => (h < 7 ? 0.8 * (7 - h) : h > 9 ? 0.8 * (h - 9) : 0), // above 9 h: ours, mirrored
    consistency: (c) => (c >= 70 ? -0.133 * (c - 70) : 0.19 * (70 - c)),
    steps: (s, p) => { const z = p && p.age >= 60 ? 5600 : 8000; return -0.178 * (s - z) / 1000; }, // below the target: ours, same slope
    easy: (m) => (m >= 108 ? -0.0086 * (m - 108) : (108 - m) / 108), // below 108 min: ours, up to +1 year
    hard: (m) => (m < 12 ? 0.75 * (12 - m) / 12 : m <= 24 ? 0 : -0.06 * (Math.min(m, 60) - 24)),
    // strength: most of the gain comes by about 2 hours a week, and none at all costs about 2 years
    strength: (m) => (m < 40 ? 2 * (40 - m) / 40 : -1.6 * (1 - Math.exp(-(m - 40) / 28))),
    rhr: (r, p) => 0.1125 * (r - (p && p.sex === 'f' ? 64 : p && p.sex === 'm' ? 60 : 62)),
    vo2: (v, p, mid) => -0.5 * (v - mid),
    lean: (l, p) => Math.max(0, 0.094 * ((p.sex === 'f' ? 67 : p.sex === 'm' ? 80 : 73.5) - l)), // more than the target removes nothing, as on WHOOP's scale
  };
  function along(x, pts) { // straight lines between points, flat outside
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) return pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * (x - pts[i - 1][0])) / (pts[i][0] - pts[i - 1][0]);
    return pts[pts.length - 1][1];
  }
  // Lean body mass in kg: from a typed body fat share, else Boer 1984 from height and weight.
  function leanOf(p) {
    if (!p || !p.weight || !p.height) return null;
    if (p.fat) return p.weight * (1 - p.fat / 100);
    const m = 0.407 * p.weight + 0.267 * p.height - 19.2, f = 0.252 * p.weight + 0.473 * p.height - 48.3;
    return p.sex === 'm' ? m : p.sex === 'f' ? f : (m + f) / 2;
  }
  // The "good" VO2 max for age and sex, which is WHOOP's target (44 for a man of 30).
  const vo2Target = (p) => { const q = (sex) => VO2_LEVELS[sex][clamp(Math.floor(p.age / 10) - 2, 0, 5)][1]; return p && p.age ? (p.sex === 'm' || p.sex === 'f' ? q(p.sex) : (q('m') + q('f')) / 2) : null; };
  // Zone minutes in logged or found activities only, as WHOOP counts them for Healthspan (a day's own zones
  // cover the whole day). WHOOP's imported days already hold activity zones only.
  const actZones = (d) => (d.from === 'whoop' ? d.zones : (d.workouts || []).filter((w) => !w.recovery).reduce((t, w) => { const z = w.reserve || w.zones || []; return t.map((v, i) => v + (z[i] || 0)); }, [0, 0, 0, 0, 0]));
  function healthYears(ds, p) {
    const avg = (f) => { const v = ds.map(f).filter((x) => x != null); return v.length >= 10 ? mean(v) : null; };
    ds = ds.filter((d) => d.hrMin || d.sleep); // days before the band was worn don't count
    // zone time counts activities only, as WHOOP's does
    const full = ds.filter((d) => scored(d) && d.zones), wk = (f) => (full.length >= 10 ? 7 * mean(full.map(f)) : null);
    const v = { hours: avg((d) => (d.sleep && d.sleep.asleep != null ? d.sleep.asleep / 60 : null)), consistency: avg((d) => d.consistency), rhr: avg((d) => d.sleep && d.sleep.rhr), steps: avg((d) => (scored(d) ? d.steps : null)),
      easy: wk((d) => { const z = actZones(d); return z[0] + z[1] + z[2]; }), hard: wk((d) => { const z = actZones(d); return z[3] + z[4]; }), strength: ds.length ? strengthOf(ds) * 7 / ds.length : null };
    const rows = [], add = (id, value, years, more) => { if (value != null) rows.push(Object.assign({ id, value, years: yr(years) }, more)); };
    ['hours', 'consistency', 'steps', 'easy', 'hard', 'strength', 'rhr'].forEach((k) => add(k, v[k], v[k] == null ? 0 : IMPACT[k](v[k], p)));
    const vo = avg((d) => d.vo2), mid = vo2Target(p);
    if (vo != null && mid != null) add('vo2', vo, IMPACT.vo2(vo, p, mid));
    // lean mass as a share of body weight. WHOOP counts it only with body composition data, so an estimate
    // from height and weight is shown but adds no years.
    const lean = leanOf(p); if (lean != null) { const pc = (100 * lean) / p.weight; add('lean', pc, p.fat ? IMPACT.lean(pc, p) : 0, p.fat ? {} : { off: true }); }
    return { rows, years: clamp(rows.reduce((a, x) => a + x.years, 0), -15, 15) };
  }
  // One habit's years for a value, as the scale on Healthspan colours it. Lean mass only counts with a body fat share.
  function habitYears(id, v, p) {
    if (v == null || !IMPACT[id]) return null;
    if (id === 'vo2') { const m = vo2Target(p); return m == null ? null : yr(IMPACT.vo2(v, p, m)); }
    if (id === 'lean') return p ? yr(IMPACT.lean(v, p)) : null;
    return yr(IMPACT[id](v, p));
  }
  // WHOOP counts rock climbing in strength activity time too (its own breakdown lists it); it stays out of muscular load.
  const isStrengthTime = (t) => isLift(t) || /climb/i.test(t || '');
  const strengthOf = (ds) => ds.reduce((a, d) => a + (d.workouts || []).filter((w) => !w.recovery && isStrengthTime(w.type)).reduce((b, w) => b + (w.end - w.start) / MIN, 0), 0);
  // who: an age, or the whole profile, which adds fitness and lean mass
  function bodyAge(days, key, who) {
    const p = who && typeof who === 'object' ? who : { age: who }, age = p.age;
    const cut = (a, b) => days.filter((d) => d.day <= addDays(key, -a) && d.day > addDays(key, -b)), nights = (ds) => ds.filter((d) => d.sleep && d.sleep.asleep != null).length;
    const month = cut(0, 30), n = nights(cut(0, 31));
    if (!age || n < 21) return { nights: n, age: null }; // WHOOP: 21 recoveries in 31 days
    // as WHOOP describes it: the age from six months, the pace from the last 30 days against them
    const h = healthYears(cut(0, 180), p), m30 = healthYears(month, p), now = nights(cut(30, 180)) >= 21 ? m30 : null;
    // pace: WHOOP projects the last 30 days six months ahead, from -1x to 3x, and 1.0x is steady. 1 + half the
    // difference moves with a member's WHOOP pace (correlation 0.89) but reads about 0.5x higher. A fitted offset
    // did no better on a fair test (first half against second half), so it isn't used. See docs/scores.md.
    return { nights: n, age: age + h.years, years: h.years, rows: h.rows.map((r) => Object.assign({ now: (m30.rows.find((q) => q.id === r.id) || {}).value }, r)), pace: now ? clamp(PACE[0] + PACE[1] * (now.years - h.years), -1, 3) : null };
  }

  // Journal: recovery the morning after "yes" days against "no" days. Needs
  // five of each. This is an association, not a cause.
  function impact(days, journal, id) {
    const yes = [], no = [];
    days.forEach((d) => {
      const j = journal[addDays(d.day, -1)], a = j && j.answers ? j.answers[id] : undefined;
      if (d.recovery != null && a != null) (a ? yes : no).push(d.recovery);
    });
    if (yes.length < 5 || no.length < 5) return { yes: yes.length, no: no.length, diff: null };
    const diff = mean(yes) - mean(no), se = Math.sqrt(sd(yes) ** 2 / yes.length + sd(no) ** 2 / no.length);
    return { yes: yes.length, no: no.length, diff: Math.round(diff), clear: se > 0 && Math.abs(diff) > 2 * se }; // within two standard errors is noise
  }

  // The same comparison for anything that can be read off the days themselves.
  // when(day, dayBefore) gives true, false or null.
  function impactBy(days, when) {
    const by = {}, j = {}; days.forEach((d) => { by[d.day] = d; });
    days.forEach((d) => { const p = addDays(d.day, -1), a = when(d, by[p]); if (a != null) j[p] = { answers: { q: a } }; });
    return impact(days, j, 'q');
  }

  const api = { VERSION, scored, impactBy, dayKey, dayStart, addDays, dayWindow, analyzeDay, finalize, impact, hrMaxOf, vo2Of, dayCalories, strainOf, scaleOf, liftOf, caloriesOf,
    recoveryOf, sleepScore, levelOf, consistencyOf, strainWord, versus, usual, stageProbs, stagesOf, moves, MOVE, BEATS, bodyAge, healthYears, habitYears, leanOf, strengthOf, isStrengthTime, stressLevels, STRESS_CUT, baseline, stressOf, targetOf, week, streak, runs, vo2Level, normCdf, windowRmssd, windowPsd, respFrom, band, mean, median, sd };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StrapScores = api;
})(typeof window !== 'undefined' ? window : globalThis);
