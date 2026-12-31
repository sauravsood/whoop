// Sleep stages from the time between heartbeats: a candidate, not used by the app yet.
// Trained on 144 nights of the Haaglanden Medisch Centrum sleep staging database (PhysioNet, CC BY 4.0) with
// heartbeats taken from the ECG, plus noisy copies of them, because a wrist sensor is less exact.
// stages(rr, bed, n, wake): rr [[ms, interval ms, follows the one before]], bed in ms, n pieces of 30 s,
// wake: per piece, whether the band says you were awake. Returns 'w', 'l', 'd', 'r' per piece, or null.
const path = require('path'), M = require(path.join(__dirname, 'beat-stages.json'));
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
function decode(X) {
  const n = X[0].length, pw = 0.35, K = [1, 2, 3], E = [];
  for (let i = 0; i < n; i++) { const e = M.w.map((w, c) => { let q = M.b[c]; for (let j = 0; j < w.length; j++) q += w[j] * X[j][i]; return q; }), top = Math.max(...e), p = e.map((q) => Math.exp(q - top)), all = p.reduce((a, x) => a + x, 0); E.push(K.map((c) => Math.pow(p[c] / all, pw) / Math.pow(M.pi[c], pw / 2))); }
  const norm = (v) => { const q = v[0] + v[1] + v[2]; return v.map((x) => x / q); }, al = [norm(E[0])], be = new Array(n); be[n - 1] = [1, 1, 1];
  for (let i = 1; i < n; i++) al.push(norm(K.map((c, y) => E[i][y] * K.reduce((a, b, x) => a + al[i - 1][x] * M.a[b][c], 0))));
  for (let i = n - 2; i >= 0; i--) be[i] = norm(K.map((b) => K.reduce((a, c, y) => a + M.a[b][c] * E[i + 1][y] * be[i + 1][y], 0)));
  return al.map((a, i) => { const q = a.map((x, c) => x * be[i][c]); return 'ldr'[q.indexOf(Math.max(...q))]; });
}
function stages(rr, bed, n, wake) {
  const m = measure(rr, bed, n); if (!m) return null; const keep = []; // waking spells of two minutes or more are taken out first
  for (let i = 0; i < n;) { let j = i; while (j < n && wake[j]) j++; if (j - i < 4) for (let k = i; k < j; k++) keep.push(k); if (j === i) keep.push(j++); i = j; }
  if (keep.length < 240) return null;
  const st = decode(features(keep.map((i) => m.h[i]), m.Q.map((q) => keep.map((i) => q[i])))), out = new Array(n).fill('w'); keep.forEach((k, i) => { if (!wake[k]) out[k] = st[i]; }); return out.join('');
}
module.exports = { stages, measure };
