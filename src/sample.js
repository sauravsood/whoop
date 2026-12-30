// sample.js: invented data for "See it with sample data" and the score tests.
// It goes through the same score code as real data and is never saved.
(function (root) {
  'use strict';
  const S = typeof module !== 'undefined' && module.exports ? require('./scores.js') : root.StrapScores;
  const MIN = 60000, HOUR = 3600000;
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  // One night and day. o: { bed, wake (hours from midnight, bed is negative),
  //   sleepHr, rmssd, resp, workout: [startHour, minutes, bpm] | null }
  // Heart rate above or below the night's level through 90-minute cycles: deep
  // sleep early on, dreaming later, and a few short times awake.
  function cycle(h) {
    const p = (h % 1.55) / 1.55, n = Math.floor(h / 1.55);
    if (h > 0.5 && [2.9, 4.62, 6.1].some((w) => h > w && h < w + 0.05)) return [15, 5];
    if (p > 0.22 && p < 0.6 - n * 0.08) return [-2.5, 0.5];
    if (p > 0.86 - n * 0.06) return [3 + 2 * Math.sin(h * 90), 3];
    return [0.6 * Math.sin(h * 14), 1.8];
  }
  function day(key, o, seed) {
    const r = rng(seed || 1), ds = S.dayStart(key), hr = [], rr = [];
    const bed = ds + o.bed * HOUR, wake = ds + o.wake * HOUR, end = S.dayStart(S.addDays(key, 1));
    for (let t = ds - 6 * HOUR; t < end; t += 3000) {
      let v;
      if (t >= bed && t < wake) {
        const x = (t - bed) / (wake - bed);
        const c = cycle((t - bed) / HOUR);
        v = o.sleepHr + 6 * (1 - x) * (1 - x) + c[0] + (r() - 0.5) * c[1] * 2;
      } else {
        v = 74 + 9 * Math.sin(t / 2.3e6) + 7 * Math.sin(t / 2.1e5) + (r() - 0.5) * 8 + (Math.sin(t / 9e4) > 0.6 ? 10 : 0);
        const w = o.workout, h = (t - ds) / HOUR;
        if (w && h >= w[0] && h < w[0] + w[1] / 60) v = w[2] + 8 * Math.sin(t / 1.5e5) + (r() - 0.5) * 3;
      }
      hr.push([t, Math.round(v)]);
    }
    let t = bed, first = true;
    const f = o.resp / 60, amp = o.rmssd / (2 * Math.sin(Math.PI * f * 60 / o.sleepHr)); // RMSSD of a sine
    while (t < end) {
      if (t >= wake || t < bed) {
        const j = Math.min(hr.length - 1, Math.floor((t - ds + 6 * HOUR) / 3000)), b = hr[j][1], ms2 = Math.round(60000 / b + (r() - 0.5) * (b > 100 ? 20 : 90));
        t += ms2; rr.push([Math.round(t), ms2, 1]); continue;
      }
      const x = (t - bed) / (wake - bed), mid = 60000 / (o.sleepHr + 6 * (1 - x) * (1 - x));
      const ms = Math.round(mid + 0.97 * amp * Math.SQRT2 * Math.sin(2 * Math.PI * f * (t - bed) / 1000) + (r() - 0.5) * 12);
      t += ms; rr.push([Math.round(t), ms, first ? 0 : 1]); first = false;
    }
    const temp = [], steps = [];
    for (let q = ds - 6 * HOUR; q < end; q += 20000) temp.push([q, 34 + (o.temp || 0) + 0.2 * Math.sin(q / 5e6)]);
    for (let q = ds, n = 0; q < end; q += MIN) { const h = (q - ds) / HOUR; if (h > o.wake && h < 22.5) n += Math.round(r() * (o.pace || 18)); steps.push([q, n % 65536]); }
    return { hr, rr, temp, steps };
  }
  function month(today, n) {
    const r = rng(7), days = {}, journal = {};
    for (let i = n; i >= 0; i--) {
      const key = S.addDays(today, -i), prev = S.addDays(today, -i - 1);
      const late = r() < 0.3, hard = r() < 0.4, wine = r() < 0.35;
      const lastWine = journal[prev] && journal[prev].answers.alcohol;
      days[key] = () => day(key, {
        bed: -0.9 + (late ? 1.2 : 0) + (i % 5) * 0.08, wake: 6.6 + (i % 3) * 0.2, sleepHr: 52 + (lastWine ? 2.5 : 0) + (i % 4) * 0.5,
        rmssd: (lastWine ? 53 : 62) + ((i * 37) % 11) - 5, resp: 14.4 + ((i * 13) % 5) * 0.1, temp: ((i * 7) % 5) * 0.08, pace: 14 + ((i * 11) % 9),
        workout: hard ? [18, 45, 148] : i % 3 ? [7.5, 30, 112] : null }, 100 + i);
      journal[key] = { answers: { alcohol: wine, lateMeal: late, stress: r() < 0.3, water: r() < 0.6, read: r() < 0.5, caffeine: r() < 0.4 }, updated: 0 };
      if (wine) journal[key].answers._amt = { alcohol: 1 + (Number(key.slice(8)) % 3) };
      const at = (h) => S.dayStart(key) + h * HOUR;
      if (hard || i % 3) journal[key].answers._acts = [hard ? { id: i + 1, type: i % 2 ? 'Run' : 'Strength', start: at(18), end: at(18.75) } : { id: i + 1, type: 'Walk', start: at(7.5), end: at(8) }];
    }
    return { days, journal };
  }
  const api = { day, month };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.StrapSample = api;
})(typeof window !== 'undefined' ? window : globalThis);
