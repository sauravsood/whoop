// sample.js: invented data for "See it with sample data" and the score tests.
// It goes through the same score code as real data and is never saved.
(function (root) {
  'use strict';
  const S = typeof module !== 'undefined' && module.exports ? require('./scores.js') : root.StrapScores;
  const MIN = 60000, HOUR = 3600000;
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  // One night and day. o: { bed, wake (hours from midnight, bed is negative),
  //   sleepHr, rmssd, resp, workout: [startHour, minutes, bpm] | null }
  function day(key, o, seed) {
    const r = rng(seed || 1), ds = S.dayStart(key), hr = [], rr = [];
    const bed = ds + o.bed * HOUR, wake = ds + o.wake * HOUR, end = S.dayStart(S.addDays(key, 1));
    for (let t = ds - 6 * HOUR; t < end; t += 3000) {
      let v;
      if (t >= bed && t < wake) {
        const x = (t - bed) / (wake - bed);
        v = o.sleepHr + 6 * (1 - x) * (1 - x) + 2 * Math.sin(x * 25) + (r() - 0.5) * 2;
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
    return { hr, rr };
  }
  function month(today, n) {
    const r = rng(7), days = {}, journal = {};
    for (let i = n; i >= 0; i--) {
      const key = S.addDays(today, -i), prev = S.addDays(today, -i - 1);
      const late = r() < 0.3, hard = r() < 0.4, wine = r() < 0.35;
      const lastWine = journal[prev] && journal[prev].answers.alcohol;
      days[key] = () => day(key, {
        bed: -0.9 + (late ? 1.2 : 0) + (i % 5) * 0.08, wake: 6.6 + (i % 3) * 0.2, sleepHr: 52 + (lastWine ? 4 : 0) + (i % 4) * 0.5,
        rmssd: (lastWine ? 46 : 62) + ((i * 37) % 11) - 5, resp: 14.4 + ((i * 13) % 5) * 0.1,
        workout: hard ? [18, 45, 148] : i % 3 ? [7.5, 30, 112] : null }, 100 + i);
      journal[key] = { answers: { alcohol: wine, lateMeal: late, stress: r() < 0.3 }, updated: 0 };
    }
    return { days, journal };
  }
  const api = { day, month };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.StrapSample = api;
})(typeof window !== 'undefined' ? window : globalThis);
