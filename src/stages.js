// Sleep stages from the time between heartbeats.
// Trained (tools/train-beat-stages.py) on 144 nights of the Haaglanden Medisch Centrum sleep staging database (PhysioNet,
// CC BY 4.0) with heartbeats taken from the ECG, plus noisy copies of them, because a wrist sensor is less exact.
// On people it had not seen it is better at when deep and REM sleep come than at how much of them there was:
// so the amount leans on the usual one, the person's own where it is known.
// stages(rr, bed, n, wake, usual): rr [[ms, interval ms, follows the one before]], bed in ms, n pieces of 30 s,
// wake: per piece, whether you were awake; usual { d, r }: your usual share of deep and REM sleep, in percent.
// Returns 'w', 'l', 'd', 'r' per piece, or null when there are too few clean beats.
(function (root) {
  'use strict';
  const M = {w:[[1.174,-0.2585,-0.4132,-0.4235,-0.2087,-0.435,0.9777,-0.9585,0.306,-0.03594,0.02103,-0.003568,0.1397,0.1152,0.03866,0.008311,0.02978,1.104,-0.0034,-0.04382,0.6485,-0.08042,0.03732,-0.05325,0.05806,0.07678,0.03076,-0.01709,0.118,-0.1381,-0.2331,0.02851,-0.07287,0.05843,0.08465,-0.01654,-0.1231,-0.08751,0.1303,0.08318,-0.1203,-0.04673,0.006357,-0.02047,-0.08447,-0.1248,-0.02457,0.004939,-0.0001875,0.0221,-0.3019,-0.3067,0.111,-0.05131,-0.08952,0.02757,-0.8827,-0.01909,-0.8827,-0.01909,0.1574,-0.06854,-0.009238,0.04255,-0.1335,0.02957,0.01999,-0.02106,0.03454,3.396,0.01264,-0.01264,0.3434,0.1481,0.01812,-0.0309,-0.02275,-0.06576,0.06287,0.0148,0.02614,0.03144,-0.005529,0.03309,-0.006248,-0.06322,0.004781,-0.0001759,-0.03659,0.06962,0.009488,-0.06316,0.02209,0.005205,0.03401,0.001221,0.008085,0.001497,0.006188,0.01841,0.01608,-0.09713,0.05515,0.7585],[-0.4587,0.13,0.1528,0.2714,0.4194,-0.05804,0.05105,-0.5614,-0.05681,0.04916,-0.04623,-0.01172,-0.2194,-0.01605,0.02677,0.04469,-0.0247,0.2075,0.01995,-0.03831,0.6281,-0.2199,-0.02729,0.01249,-0.06169,-0.1647,0.2391,-0.1843,-0.03618,0.2143,0.138,0.1071,0.1307,-0.1234,0.06966,0.1461,-0.1687,0.05243,-0.053,0.3757,-0.02748,-0.08872,0.06515,0.02112,-0.02559,0.04824,0.03946,-0.1363,-0.01845,0.1363,0.1523,-0.3451,-0.01608,0.009662,0.02056,-0.0332,0.04365,-0.3534,0.04365,-0.3534,0.06612,-0.01113,-0.03078,0.04776,0.109,-0.01131,-0.009793,0.005317,0.01759,2.742,0.006704,-0.006704,0.3356,0.02492,-0.01054,0.02675,-0.03286,0.01045,-0.06008,0.03092,-0.02643,-0.002698,-0.05564,-0.03314,-0.007874,0.04886,0.0395,-0.02921,0.0406,-0.04187,0.05398,-0.01463,-0.01343,-0.009712,0.02009,-0.004297,-0.04267,0.02267,-0.009699,0.01971,0.05145,-0.1016,0.08635,0.0004368],[-0.3162,0.06043,0.1161,0.06283,-0.869,-1.009,-0.4214,0.7179,-0.4886,-0.02778,-0.705,-0.06927,-0.1303,0.2595,-0.02545,-0.1285,0.01695,0.3027,-0.05526,0.09548,-1.158,0.3122,-0.01554,0.1301,0.2469,0.09541,-0.2156,-0.6333,-0.02517,0.1061,0.6256,-0.08017,-0.04639,-0.01252,-0.153,-0.2393,0.155,-0.1093,-0.09668,0.4087,0.06873,-0.08915,0.1552,-0.04395,-0.06704,0.009968,-0.1226,0.07123,-0.05693,0.05587,1.041,0.7012,-0.07924,0.03086,-0.09265,0.3312,0.9938,0.9428,0.9938,0.9428,-0.09821,-0.003806,0.06033,-0.04019,0.2756,0.04688,-0.01815,-0.02281,-0.05912,-5.344,0.02288,-0.02288,-0.938,0.0891,-0.01127,-0.01737,-0.01246,0.1195,-0.09207,0.07923,-0.02973,0.05106,-0.2311,-0.04531,-0.03371,0.1026,-0.0005344,-0.007679,0.1689,-0.04548,-0.1421,0.1119,-0.01418,-0.05424,-0.05383,-0.02155,0.02801,0.003913,0.04353,-0.008296,-0.3136,-0.1685,-0.07818,-0.02341],[-0.3992,0.0681,0.1443,0.08933,0.6583,1.502,-0.6073,0.802,0.2394,0.01455,0.7302,0.08456,0.21,-0.3586,-0.03998,0.07555,-0.02204,-1.614,0.03871,-0.01335,-0.1185,-0.01195,0.005518,-0.08934,-0.2432,-0.007457,-0.05418,0.8347,-0.05663,-0.1824,-0.5305,-0.05544,-0.01141,0.07753,-0.001332,0.1097,0.1368,0.1444,0.01934,-0.8676,0.07909,0.2246,-0.2268,0.04331,0.1771,0.06654,0.1077,0.06009,0.07557,-0.2143,-0.8913,-0.04941,-0.0157,0.01079,0.1616,-0.3256,-0.1548,-0.5703,-0.1548,-0.5703,-0.1253,0.08348,-0.02031,-0.05011,-0.2511,-0.06513,0.007951,0.03856,0.006985,-0.7944,-0.04222,0.04222,0.259,-0.2621,0.003681,0.02153,0.06808,-0.06416,0.08929,-0.1249,0.03002,-0.07981,0.2923,0.04536,0.04783,-0.08829,-0.04374,0.03706,-0.1729,0.01773,0.07862,-0.03412,0.005525,0.05875,-0.0002701,0.02462,0.006569,-0.02808,-0.04002,-0.02982,0.2461,0.3673,-0.06333,-0.7356]],b:[-2.316,1.732,1.838,-1.255],a:[[0.3186,0.6748,0.0006073,0.006073],[0.03091,0.9087,0.03101,0.0294],[0.00507,0.06819,0.9252,0.001509],[0.0125,0.07947,0.0003445,0.9077]],pi:[0.02991,0.5562,0.2318,0.1821]};
  const mean = (v) => v.reduce((a, x) => a + x, 0) / v.length;
  const pct = (v, p) => { const s = Float64Array.from(v).sort(), i = p * (s.length - 1), k = Math.floor(i); return s[k] + (s[Math.min(s.length - 1, k + 1)] - s[k]) * (i - k); };
  function gauss(x, s) {
    const n = x.length, r = Math.floor(3 * s), y = new Array(n), k = []; for (let j = -r; j <= r; j++) k.push(Math.exp(-0.5 * (j / s) * (j / s)));
    for (let i = 0; i < n; i++) { let a = 0, d = 0; for (let j = Math.max(0, i - r), e = Math.min(n - 1, i + r); j <= e; j++) { const w = k[j - i + r]; a += w * x[j]; d += w; } y[i] = a / d; }
    return y;
  }
  const zed = (v) => { const m = mean(v), q = Math.sqrt(mean(v.map((x) => (x - m) * (x - m)))) + 1e-6; return v.map((x) => (x - m) / q); };
  const rz = (v) => { const m = pct(v, 0.5), s = (pct(v, 0.75) - pct(v, 0.25)) / 1.35 + 1e-6; return v.map((x) => Math.max(-4, Math.min(4, (x - m) / s))); };
  const NF = 47, NG = 300, CO = [], SI = [], HAN = [];
  for (let j = 0; j < NG; j++) HAN.push(0.5 - 0.5 * Math.cos((2 * Math.PI * j) / (NG - 1)));
  for (let f = 0; f < NF; f++) { CO.push([]); SI.push([]); for (let j = 0; j < NG; j++) { const a = 2 * Math.PI * (0.04 + 0.01 * f) * (-75 + 0.5 * j); CO[f].push(Math.cos(a)); SI[f].push(Math.sin(a)); } }
  // Per piece: heart rate, and eight numbers about the 150 seconds around it.
  function measure(rows, bed, n) {
    // consecutive beats carry their own clock; it is set again when it drifts from the band's
    const t = [], rr = [], run = []; let clock = null;
    for (const x of rows) { const at = (x[0] - bed) / 1000; clock = clock != null && x[2] && Math.abs(clock + x[1] / 1000 - at) < 3 ? clock + x[1] / 1000 : Math.max(at, clock == null ? -1e9 : clock + 0.001); t.push(clock); rr.push(x[1]); run.push(!!x[2]); }
    const N = t.length, ok = rr.map((v, i) => { if (!(v > 330 && v < 1900)) return false; const m = pct(rr.slice(Math.max(0, i - 5), i + 6), 0.5); return Math.abs(v - m) < 0.25 * m; });
    const at = (x) => { let a = 0, b = N; while (a < b) { const m = (a + b) >> 1; if (t[m] < x) a = m + 1; else b = m; } return a; };
    const h = new Array(n).fill(null), Q = Array.from({ length: 8 }, () => new Array(n).fill(null));
    for (let i = 0; i < n; i++) {
      let s = 0, k = 0; for (let j = at(i * 30), e = at(i * 30 + 30); j < e; j++) if (ok[j]) { s += rr[j]; k++; }
      if (k >= 8) h[i] = (60000 * k) / s;
      const c = i * 30 + 15, A = at(c - 75), B = at(c + 75), X = [], V = [], D = []; for (let j = A; j < B; j++) { if (ok[j]) { X.push(t[j] - c); V.push(rr[j]); } if (j && run[j] && ok[j] && ok[j - 1]) D.push(rr[j] - rr[j - 1]); }
      if (V.length < 70 || V.length < 0.8 * (B - A) || V.reduce((a, x) => a + x, 0) < 105000 || D.length < 40) continue; // at least 70% of the time covered
      const m = mean(V), sd = Math.sqrt(mean(V.map((x) => (x - m) * (x - m)))), g = []; let q = 0;
      for (let j = 0; j < NG; j++) { const x = -75 + 0.5 * j; while (q < X.length - 2 && X[q + 1] < x) q++; g.push(x <= X[0] ? V[0] : x >= X[X.length - 1] ? V[V.length - 1] : V[q] + ((V[q + 1] - V[q]) * (x - X[q])) / (X[q + 1] - X[q])); }
      const gm = mean(g); let sx = 0, sy = 0; g.forEach((v, j) => { const x = -0.25 + 0.5 * (j - 149); sx += x * x; sy += x * (v - gm); }); const b = sy / sx; const y = g.map((v, j) => (v - gm - b * (-0.25 + 0.5 * (j - 149))) * HAN[j]);
      const P = []; for (let f = 0; f < NF; f++) { let a = 0, z = 0; const C = CO[f], S = SI[f]; for (let j = 0; j < NG; j++) { a += y[j] * C[j]; z += y[j] * S[j]; } P.push(a * a + z * z); }
      let lf = 0, hf = 0, H = 0, p = 9; P.forEach((v, f) => { if (f <= 10) lf += v; if (f >= 11 && f <= 35) hf += v; if (f >= 9 && f <= 40) { H += v; if (v > P[p]) p = f; } });
      let pk = 0; for (let f = p - 1; f <= p + 1; f++) pk += P[f];
      let fl = 0; for (let j = 1; j < D.length; j++) if (D[j] * D[j - 1] < 0) fl++;
      [Math.log(Math.sqrt(mean(D.map((x) => x * x))) + 1), Math.log(sd + 1), Math.log(lf + 1), Math.log(hf + 1), Math.log((lf + 1) / (hf + 1)), pk / Math.max(1e-9, H), 0.04 + 0.01 * p, fl / (D.length - 1)].forEach((v, k2) => { Q[k2][i] = v; });
    }
    const miss = (v) => v.filter((x) => x == null).length / n; if (miss(h) > 0.1 || miss(Q[0]) > 0.25) return null;
    const fill = (v) => { const o = v.slice(); let l = -1; for (let i = 0; i <= n; i++) if (i === n || v[i] != null) { for (let k = l + 1; k < i; k++) o[k] = l < 0 ? v[i] : i === n ? v[l] : v[l] + ((v[i] - v[l]) * (k - l)) / (i - l); l = i; } return o; };
    return { h: fill(h), Q: Q.map(fill) };
  }
  function features(h, Q) {
    const n = h.length, med = pct(h, 0.5), u = h.map((x) => (x - med) / 6), g = {}, at = (v, i) => v[((i % n) + n) % n]; for (const q of [1, 4, 14, 40]) g[q] = gauss(u, q);
    const F = [g[1], g[4], g[14], g[40], g[4].map((x, i) => Math.abs(x - g[14][i])), g[14].map((x, i) => Math.abs(x - g[40][i])), g[4].map((x, i) => x - g[14][i]), g[14].map((x, i) => x - g[40][i])], d = u.map((x, i) => (i ? Math.abs(x - u[i - 1]) : 0)), sq = u.map((x) => x * x);
    for (const q of [2, 6, 16, 40]) F.push(zed(gauss(d, q).map((x) => Math.log(x + 0.02))));
    for (const q of [4, 12, 30]) { const a = gauss(sq, q), b = gauss(u, q); F.push(zed(a.map((x, i) => Math.log(Math.sqrt(Math.max(0, x - b[i] * b[i])) + 0.02)))); }
    const t = h.map((_, i) => i / 120); F.push(t, t.map((x) => (x * x) / 8), t.map((x) => Math.exp(-x / 0.3)), t.map((x) => Math.cos((2 * Math.PI * x) / 1.6)), t.map((x) => Math.sin((2 * Math.PI * x) / 1.6)));
    F.push(g[4].map((x, i) => at(g[4], i - 10) - x), g[4].map((x, i) => at(g[4], i + 10) - x));
    for (const q of Q.concat([Q[6].map((x, i) => (i ? Math.abs(x - Q[6][i - 1]) : 0))])) { const z = rz(q); for (const s of [1.5, 5, 15]) F.push(gauss(z, s)); }
    F.push(gauss(Q[6], 3).map((x) => x * 10 - 2.5), gauss(Q[5], 3).map((x) => x * 4 - 2), gauss(Q[7], 3).map((x) => x * 4 - 2));
    return F.concat(F.map((f) => f.map((x) => Math.min(9, x * x))));
  }
  const K = [1, 2, 3];
  function chances(X) { // of light, deep and REM
    const n = X[0].length, pw = 0.35, E = [];
    for (let i = 0; i < n; i++) { const e = M.w.map((w, c) => { let q = M.b[c]; for (let j = 0; j < w.length; j++) q += w[j] * X[j][i]; return q; }), top = Math.max(...e), p = e.map((q) => Math.exp(q - top)), all = p.reduce((a, x) => a + x, 0); E.push(K.map((c) => Math.pow(p[c] / all, pw) / Math.pow(M.pi[c], pw / 2))); }
    return E;
  }
  function decode(C, up) { // a hidden Markov model over the night; up: extra weight for deep and REM
    const n = C.length, E = C.map((e) => [e[0], e[1] * up[0], e[2] * up[1]]), norm = (v) => { const q = v[0] + v[1] + v[2]; return v.map((x) => x / q); }, al = [norm(E[0])], be = new Array(n); be[n - 1] = [1, 1, 1];
    for (let i = 1; i < n; i++) al.push(norm(K.map((c, y) => E[i][y] * K.reduce((a, b, x) => a + al[i - 1][x] * M.a[b][c], 0))));
    for (let i = n - 2; i >= 0; i--) be[i] = norm(K.map((b) => K.reduce((a, c, y) => a + M.a[b][c] * E[i + 1][y] * be[i + 1][y], 0)));
    return al.map((a, i) => { const q = a.map((x, c) => x * be[i][c]); return 'ldr'[q.indexOf(Math.max(...q))]; });
  }
  // Typical reading of the lab nights, the typical amounts of adults, and how much of a night's own difference is kept.
  const READ = { d: 25.4, r: 19.8 }, ADULT = { d: 18, r: 22 };
  function settle(C, usual) {
    const share = (s, c) => (100 * (s.split(c).length - 1)) / s.length, own = !!usual, u = usual || ADULT, keep = own ? 0.2 : 0.35, raw = decode(C, [1, 1]).join('');
    const want = ['d', 'r'].map((c) => Math.max(3, Math.min(45, u[c] + keep * (share(raw, c) - READ[c])))), up = [0, 0]; let s = raw;
    for (let k = 0; k < 6; k++) {
      for (const w of [0, 1]) { let lo = -4, hi = 4; for (let q = 0; q < 8; q++) { up[w] = (lo + hi) / 2; s = decode(C, up.map(Math.exp)).join(''); if (share(s, 'dr'[w]) < want[w]) lo = up[w]; else hi = up[w]; } }
      if (Math.abs(share(s, 'd') - want[0]) < 1.5 && Math.abs(share(s, 'r') - want[1]) < 1.5) break;
    }
    return { st: s, raw };
  }
  function stages(rr, bed, n, wake, usual, asRead) {
    const m = measure(rr, bed, n); if (!m) return null; const keep = []; // waking spells of two minutes or more are taken out first
    for (let i = 0; i < n;) { let j = i; while (j < n && wake[j]) j++; if (j - i < 4) for (let k = i; k < j; k++) keep.push(k); if (j === i) keep.push(j++); i = j; }
    if (keep.length < 240) return null;
    const got = settle(chances(features(keep.map((i) => m.h[i]), m.Q.map((q) => keep.map((i) => q[i])))), usual), st = asRead ? got.raw : got.st, out = new Array(n).fill('w'); keep.forEach((k, i) => { if (!wake[k]) out[k] = st[i]; }); return out.join('');
  }
  const api = { stages, measure };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.StrapStages = api;
})(typeof window !== 'undefined' ? window : globalThis);
