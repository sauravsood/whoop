// scores.js: daily scores from heart rate and beat-to-beat intervals. Pure
// functions, no DOM, no storage. All results are estimates from published
// methods; none of this is WHOOP's formula. See docs/scores.md.
(function (root) {
  'use strict';
  const MIN = 60000, HOUR = 3600000;
  const VERSION = 2; // bump when analyzeDay changes, so cached days are redone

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
    const formula = Math.round(208 - 0.7 * p.age); // Tanaka 2001
    return peak && peak > formula && peak <= 220 ? Math.round(peak) : formula;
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
    return { a: blk[0], b: blk[1], labels: awake.map(([w, r]) => (w + r ? r >= w : null)), how: 'band',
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
  // 300 to 2000 ms or more than 20% off the median of the five beats around it.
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
      return Math.abs(r[1] - m) <= 0.2 * m;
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
      const lab = blk.labels ? blk.labels.slice(blk.a, blk.b).filter((x) => x != null) : [];
      const labelled = lab.length / len;
      if ((blk.how === 'band' ? labelled >= 0.8 : cov >= 0.8 && gap <= 30) && lab.length) {
        s.asleep = (len * lab.filter(Boolean).length) / lab.length;
      } else if (blk.how === 'you') s.asleep = len; // only the times you gave
      if (cov >= 0.6 && len * cov >= 180) s.rhr = lowest5(b, blk.a, blk.b);
      s.curve = [];
      for (let i = blk.a; i < blk.b; i += 5) { const v = b.m.slice(i, i + 5).filter((x) => x != null); s.curve.push(v.length ? Math.round(mean(v)) : null); }

      // five-minute windows inside sleep; restless ones are left out
      const still = (data.motion || []).filter((x) => x[0] >= s.bed && x[0] < s.wake);
      const limit = still.length > 600 ? Math.max(0.05, 4 * median(still.map((x) => x[1]))) : null;
      const moved = {};
      if (limit) for (const [t, g] of still) { const i = Math.floor((t - s.bed) / (5 * MIN)); moved[i] = moved[i] || [0, 0]; moved[i][1]++; if (g > limit) moved[i][0]++; }
      const wins = {};
      for (const r of rr) if (r[0] >= s.bed && r[0] < s.wake) { const i = Math.floor((r[0] - s.bed) / (5 * MIN)); (wins[i] = wins[i] || []).push(r); }
      const ln = [], at = [], psds = [];
      Object.keys(wins).map(Number).sort((x, y) => x - y).forEach((i) => {
        if (moved[i] && moved[i][0] > 0.2 * moved[i][1]) return;
        const v = windowRmssd(wins[i]);
        if (v) { ln.push(Math.log(v)); at.push(i); }
        const p = windowPsd(wins[i], s.bed + i * 5 * MIN);
        if (p) psds.push(p);
      });
      s.windows = ln.length;
      // six clean windows spread over at least two hours, or it isn't the night
      if (ln.length >= 6 && at[at.length - 1] - at[0] >= 24) { s.lnrmssd = median(ln); s.hrv = Math.exp(s.lnrmssd); s.resp = respFrom(psds); }
      const temp = (data.temp || []).filter((x) => x[0] >= s.bed && x[0] < s.wake && x[1] > 25 && x[1] < 42).map((x) => x[1]);
      if (temp.length >= 600) s.temp = median(temp);
      out.sleep = s;
      if (blk.naps && blk.naps.length) out.naps = blk.naps.map((x) => ({ start: w.from + x[0] * MIN, end: w.from + x[1] * MIN }));
    }

    // the calendar day: seconds spent at each heart rate, so load can be
    // recomputed when the profile or resting rate changes
    const day = hr.filter((x) => x[0] >= ds && x[0] < de && x[1] >= 25 && x[1] <= 230);
    const { hist, secs, max, min } = histOf(day);
    out.hrMin = Math.round(secs / 60);
    if (day.length) {
      out.hist = hist; out.max = max; out.min = min;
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
      const own = (acts || []).filter((a) => a.end > a.start && a.start < de && a.end > ds);
      const found = workouts(d, ds, profile, out.low5).filter((f) => !own.some((a) => a.start < f.end && a.end > f.start));
      out.workouts = own.concat(found).sort((a, b) => a.start - b.start).map((a) => {
        const h = histOf(day.filter((x) => x[0] >= a.start && x[0] < a.end));
        return Object.assign({}, a, { hist: h.hist, secs: Math.round(h.secs), avg: h.avg, max: h.max });
      });
    }
    const st = (data.steps || []).filter((x) => x[0] >= ds && x[0] < de);
    if (st.length > 1) { let n = 0; for (let i = 1; i < st.length; i++) { const x = (st[i][1] - st[i - 1][1] + 65536) % 65536; if (x < 1000) n += x; } out.steps = n; }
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
  const K = 110;
  function strainOf(hist, rest, top, sex) {
    let trimp = 0, active = 0;
    const zones = [0, 0, 0, 0, 0];
    for (const bpm in hist) {
      const x = clamp((bpm - rest) / (top - rest), 0, 1), min = hist[bpm] / 60;
      if (x >= 0.5) zones[Math.min(4, Math.floor((x - 0.5) * 10))] += min;
      if (x < 0.3) continue; // sitting and pottering add nothing
      const men = 0.64 * Math.exp(1.92 * x), women = 0.86 * Math.exp(1.67 * x);
      trimp += min * x * (sex === 'f' ? women : sex === 'm' ? men : (men + women) / 2);
      active += min;
    }
    return { trimp, strain: 21 * (1 - Math.exp(-trimp / K)), zones, active };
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

  // ---------- recovery ----------
  // Spread of a personal baseline, pulled towards a typical value while there
  // are few nights, so one odd night can't swing the score.
  function baseline(vals, prior) {
    const n = vals.length, s = n > 1 ? sd(vals) : 0;
    return { n, mean: mean(vals), sd: Math.sqrt((n * s * s + 5 * prior * prior) / (n + 5)) };
  }
  const W = { hrv: 0.55, rhr: 0.25, sleep: 0.2 }, R = 0.5; // R: usual HRV to resting-rate correlation
  function recoveryOf(night, base, needMin) {
    const z = { hrv: (night.lnrmssd - base.hrv.mean) / base.hrv.sd, rhr: (base.rhr.mean - night.rhr) / base.rhr.sd };
    if (night.asleep != null && needMin) z.sleep = clamp((night.asleep - needMin) / 90, -2, 0.5);
    let w = 0, sum = 0, v = 0;
    for (const k in z) { w += W[k]; sum += W[k] * z[k]; v += W[k] * W[k]; }
    // a weighted sum of z-scores has SD below 1, which would crowd every day
    // towards 50; divide by its expected SD
    const spread = Math.sqrt(v + 2 * W.hrv * W.rhr * R) / w;
    return { score: Math.round(clamp(100 * normCdf(sum / w / spread), 1, 99)), z };
  }
  // ---------- stress, 0 to 3 ----------
  // Heart rate above and HRV below your own waking, resting level of the last
  // 14 days. 1.5 is a usual moment for you. Exercise, walking and sleep are left out.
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
  function stressOf(wins, past) {
    const hrs = past.map((x) => x.hr), lns = past.map((x) => x.ln).filter((x) => x != null);
    if (hrs.length < 36) return null; // three hours of ordinary waking time
    const h = baseline(hrs, 7), l = lns.length >= 24 ? baseline(lns, 0.3) : null;
    const curve = new Array(288).fill(null);
    wins.forEach((x) => {
      const a = (x.hr - h.mean) / h.sd;
      const z = l && x.ln != null ? (a + (l.mean - x.ln) / l.sd) / 2 / Math.sqrt(0.75) : a; // 0.75: spread of the mean of two z at r = 0.5
      curve[x.i] = Math.round(30 * normCdf(z)) / 10;
    });
    const v = curve.filter((x) => x != null);
    return v.length ? { curve, avg: mean(v), last: v[v.length - 1], high: v.filter((x) => x >= 2).length * 5, hrvShare: wins.filter((x) => x.ln != null).length / wins.length } : null;
  }

  // Strain range for the day from recovery. Our own rule of thumb.
  function targetOf(recovery) { const mid = 7 + recovery * 0.09; return { lo: Math.round((mid - 1.5) * 10) / 10, hi: Math.round((mid + 1.5) * 10) / 10 }; }

  const band = (score) => (score >= 67 ? 'good' : score >= 34 ? 'mid' : 'low');

  // days: analyzeDay results, oldest first. Adds everything that depends on
  // other days or the profile.
  function finalize(days, profile) {
    const p = profile || {}, base0 = (p.sleepNeed || 7.6) * 60;
    const ago = (d, n) => addDays(d.day, -n);
    const peak = Math.max(0, ...days.map((d) => d.peak || 0));
    const top = hrMaxOf(p, peak);
    const res = [];
    days.forEach((d, i) => {
      const o = Object.assign({}, d), prev = res.slice(Math.max(0, i - 40));
      const within = (n) => prev.filter((x) => x.day >= ago(d, n));
      const nights = within(30).filter((x) => x.sleep && x.sleep.lnrmssd != null && x.sleep.rhr != null);
      const rhr14 = within(14).concat(d).filter((x) => x.sleep && x.sleep.rhr != null).map((x) => x.sleep.rhr);

      // resting rate: nights if there are any, else the calmest five minutes seen
      const lows = within(14).concat(d).map((x) => x.low5).filter((x) => x != null);
      o.rest = rhr14.length ? median(rhr14) : lows.length ? Math.min(70, Math.min.apply(null, lows)) : null;
      o.restKnown = rhr14.length > 0; o.hrMax = top;
      if (d.hist && top && o.rest != null) {
        Object.assign(o, strainOf(d.hist, o.rest, top, p.sex));
        o.kcal = caloriesOf(d.hist, o.rest, top, p);
        o.partial = d.hrMin < 600; // under 10 hours of heart rate
        o.workouts = (d.workouts || []).map((a) => (a.secs ? Object.assign({}, a, strainOf(a.hist, o.rest, top, p.sex), { kcal: caloriesOf(a.hist, o.rest, top, p) }) : a));
      }
      if (o.restKnown && rhr14.length >= 4 && top) o.vo2 = 15.3 * top / o.rest; // Uth 2004

      // sleep need: your usual, plus some for a hard day before, plus debt
      const y = prev.find((x) => x.day === ago(d, 1));
      const short = within(7).filter((x) => x.sleep && x.sleep.asleep != null).map((x) => base0 - x.sleep.asleep);
      const debt = short.length ? clamp(mean(short), 0, 60) : 0;
      const extraOf = (x) => (x && x.strain != null ? clamp((x.strain - 10) * 4, 0, 40) : 0);
      const napOf = (x) => (x && x.naps ? Math.min(90, x.naps.filter((n) => n.start >= dayStart(x.day)).reduce((a, n) => a + (n.end - n.start) / MIN, 0)) : 0);
      const extra = extraOf(y), nap = napOf(y);
      o.need = { total: base0 + debt + extra - nap, base: base0, debt, extra, nap };
      const short2 = short.concat(d.sleep && d.sleep.asleep != null ? [base0 - d.sleep.asleep] : []).slice(-7), debt2 = short2.length ? clamp(mean(short2), 0, 60) : 0;
      o.tonight = { total: base0 + debt2 + extraOf(o) - napOf(o), base: base0, debt: debt2, extra: extraOf(o), nap: napOf(o) };
      if (d.sleep && d.sleep.asleep != null && d.sleep.how !== 'you') o.efficiency = Math.round(100 * d.sleep.asleep / ((d.sleep.wake - d.sleep.bed) / MIN));
      if (d.sleep && d.sleep.asleep != null) o.sleepPct = Math.round(clamp(100 * d.sleep.asleep / o.need.total, 0, 100));
      const beds = within(7).concat(d).filter((x) => x.sleep).map((x) => [(x.sleep.bed - dayStart(x.day)) / MIN, (x.sleep.wake - dayStart(x.day)) / MIN]);
      if (beds.length >= 4) o.regular = Math.round((sd(beds.map((x) => x[0])) + sd(beds.map((x) => x[1]))) / 2);

      o.nights = nights.length;
      if (d.sleep && d.sleep.lnrmssd != null && d.sleep.rhr != null && nights.length >= 4) {
        const bl = { hrv: baseline(nights.map((x) => x.sleep.lnrmssd), 0.15), rhr: baseline(nights.map((x) => x.sleep.rhr), 2.5) };
        o.base = bl;
        const r = recoveryOf(d.sleep, bl, o.need.total);
        o.recovery = r.score; o.z = r.z; o.band = band(r.score); o.calibrating = nights.length < 14; o.target = targetOf(r.score);
      }
      // vitals against your own normal range
      if (d.sleep) { // how far to trust the night
        const q = d.sleep, full = q.windows / Math.max(1, (q.wake - q.bed) / (5 * MIN));
        o.trust = q.asleep == null || q.lnrmssd == null ? 'low' : q.coverage >= 0.9 && full >= 0.5 && q.how !== 'hr' ? 'high' : 'medium';
      }
      o.vitals = {};
      [['hrv', 'lnrmssd', 0.15], ['rhr', 'rhr', 2.5], ['resp', 'resp', 0.6], ['temp', 'temp', 0.3]].forEach(([k, f, prior]) => {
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
      o.stress = stressOf(calm[o.day], past);
      if (!o.stress) o.stressWait = past.length;
    });
    return res;
  }

  // Averages of the seven days ending on key, and of the seven before.
  function week(days, key) {
    const one = (end) => {
      const ds = days.filter((d) => d.day <= end && d.day > addDays(end, -7));
      const avg = (f) => { const v = ds.map(f).filter((x) => x != null); return v.length ? { v: mean(v), n: v.length } : null; };
      const zones = [0, 0, 0, 0, 0];
      ds.forEach((d) => (d.zones || []).forEach((m, i) => { zones[i] += m; }));
      return { recovery: avg((d) => d.recovery), strain: avg((d) => (d.partial ? null : d.strain)), asleep: avg((d) => d.sleep && d.sleep.asleep), hrv: avg((d) => d.sleep && d.sleep.hrv), rhr: avg((d) => d.sleep && d.sleep.rhr), steps: avg((d) => d.steps), stress: avg((d) => d.stress && d.stress.avg),
        zones, acts: ds.reduce((a, d) => a + (d.workouts || []).length, 0), hrDays: ds.filter((d) => d.hrMin >= 600).length };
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
    return { yes: yes.length, no: no.length, diff: Math.round(diff), clear: Math.abs(diff) > 2 * se }; // within two standard errors is noise
  }

  const api = { VERSION, dayKey, dayStart, addDays, dayWindow, analyzeDay, finalize, impact, hrMaxOf, strainOf, caloriesOf,
    recoveryOf, baseline, stressOf, targetOf, week, streak, normCdf, windowRmssd, windowPsd, respFrom, band, mean, median, sd };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StrapScores = api;
})(typeof window !== 'undefined' ? window : globalThis);
