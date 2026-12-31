  // ---------- formatting ----------
  const n0 = (v) => (v == null || isNaN(v) ? '--' : String(Math.round(v)));
  const n1 = (v) => (v == null || isNaN(v) ? '--' : v.toFixed(1));
  const pad = (n) => String(n).padStart(2, '0');
  const hm = (m) => (m == null || isNaN(m) ? '--' : Math.floor(Math.round(m) / 60) + ':' + pad(Math.round(m) % 60)); // 6:18
  const words = (m) => { const q = Math.round(m); return (q >= 60 ? Math.floor(q / 60) + ' h ' : '') + (q % 60 || q < 60 ? (q % 60) + ' min' : ''); };
  const clock = (t) => { const d = new Date(t), h = d.getHours(); return (h % 12 || 12) + ':' + pad(d.getMinutes()) + (h < 12 ? 'am' : 'pm'); };
  const big3 = (v) => (v == null ? '--' : Math.round(v).toLocaleString('en-US'));
  const dateOf = (key, o) => new Date(S.dayStart(key) + 12 * 60 * MIN).toLocaleDateString(undefined, o || { weekday: 'short', day: 'numeric', month: 'short' });
  const shortDay = (key) => dateOf(key, { day: 'numeric', month: 'short' });
  // Body age moves once a week: it is worked out for the week that ended last Sunday.
  const spanEnd = (key) => S.addDays(key, -new Date(S.dayStart(key) + 12 * 60 * MIN).getDay());
  const dayName = (key) => (key === today ? 'Today' : key === S.addDays(today, -1) ? 'Yesterday' : dateOf(key));

  // ---------- icons: our own line drawings on a 24 grid ----------
  const ICON = {
    band: 'M8.500 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM10 8h4v8h-4z',
    gear: 'M10.3 5.5L10.5 2.8L13.5 2.8L13.7 5.5L15.3 6.2L17.5 4.5L19.5 6.5L17.8 8.6L18.5 10.3L21.2 10.5L21.2 13.5L18.5 13.7L17.8 15.3L19.5 17.5L17.5 19.5L15.3 17.8L13.7 18.5L13.5 21.2L10.5 21.2L10.3 18.5L8.6 17.8L6.5 19.5L4.5 17.5L6.2 15.4L5.5 13.7L2.8 13.5L2.8 10.5L5.5 10.3L6.2 8.6L4.5 6.5L6.5 4.5L8.6 6.2zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
    alarm: 'M12 6.500a7 7 0 1 0 0 14a7 7 0 0 0 0-14M12 10v4l2.500 1.500M4 7l3-3M20 7l-3-3',
    alarm: 'M12 6.500a7 7 0 1 0 0 14a7 7 0 0 0 0-14M12 10v4l2.500 1.500M4 7l3-3M20 7l-3-3',
    bed: 'M3 19v-7M3 16h18M21 19v-4a3 3 0 0 0-3-3H3M6.5 9.500a1.700 1.700 0 1 0 .100 0M10 12V9h6a3 3 0 0 1 3 3',
    back: 'M15 4l-8 8 8 8', next: 'M9 5l7 7-7 7', info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 11v5.500M12 7.800v.100', check: 'M4.500 12.500l5 5 10-11', cross: 'M6 6l12 12M18 6L6 18', pencil: 'M4 20l1-4.500L16 4.500l3.500 3.500L8.500 19z', expand: 'M14 4h6v6M20 4l-6.500 6.500M10 20H4v-6M4 20l6.500-6.500',
    moon: 'M19.500 14.500A8 8 0 1 1 9.500 4.500a6.500 6.500 0 0 0 10 10z', nights: 'M16 14.800A6 6 0 1 1 9.200 6.600a5 5 0 0 0 6.800 8.200M14 4.200a8.500 8.500 0 1 1-6 16M18 5.600a8.500 8.500 0 0 1 .500 12.500', bars: 'M4 20h16M6 17v-4M9.300 17V8M12.600 17v-6M16 17V5M19 17v-7', sleepHeart: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M7 12.500h2.500l1.500-4 2.500 7 1.500-3H17',
    hrv: 'M3 13h3l2-6 3.500 12L15 6l2 7h4', heart: 'M12 20S4 15 4 9.200A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 8 2.200C20 15 12 20 12 20z', zlow: 'M12 20S4 15 4 9.200A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 8 2.200C20 15 12 20 12 20zM6.500 14h11M5 11h14', zhigh: 'M12 20S4 15 4 9.200A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 8 2.200C20 15 12 20 12 20zM4.500 11l4-1 3.500 3 3-4 4.500 1',
    lungs: 'M12 4v8M12 10c-2 0-2.500-4-4.500-4C5 6 3.500 11.500 3.500 16c0 3 1.500 3.500 3.500 3 2.500-.600 3.500-1 3.500-3.500V11M12 10c2 0 2.500-4 4.500-4C19 6 20.500 11.500 20.500 16c0 3-1.500 3.500-3.500 3-2.500-.600-3.500-1-3.500-3.500V11', temp: 'M10 13.500V5.500a2 2 0 0 1 4 0v8a4 4 0 1 1-4 0M12 10v6', drop: 'M12 3.500s6 6.500 6 10.500a6 6 0 0 1-12 0c0-4 6-10.500 6-10.500z',
    weight: 'M7 6v12M17 6v12M4 9v6M20 9v6M7 12h10', shoe: 'M4 6c1 2 3 2 4.500 1l3 5 6 2.500c2 .800 2.500 2 2.500 4H4zM4 15.500h9', flame: 'M12 3c1 4 5.500 5.500 5.500 11a5.500 5.500 0 0 1-11 0c0-2.500 1.500-3.500 2-5.500 1.500 1 2 2 2 3C12 9.500 12.500 6 12 3z', bolt: 'M13 3L5 14h6l-1 7 8-11h-6z', sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 3v1.500M12 19.500V21M3 12h1.500M19.500 12H21M5.600 5.600l1.100 1.100M17.300 17.300l1.100 1.100M5.600 18.400l1.100-1.100M17.300 6.700l1.100-1.100',
    wave: 'M3 12c2 0 2-5 4.500-5S10 17 12.500 17 15 7 17 7s2 5 4 5', book: 'M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2zM9 9h6M9 13h6', person: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4 21c1-5 4-7 8-7s7 2 8 7', band: 'M8 7h8v10H8zM9 7l.500-4h5l.500 4M9 17l.500 4h5l.500-4', chat: 'M12 3l2.200 6.200L20.500 12l-6.300 2.300L12 21l-2.200-6.700L3.500 12l6.300-2.800z', walk: 'M13 3.500a1.500 1.500 0 1 0 .100 0M12.500 8.500l-1 6 3 2.500 1 4.500M11.500 14.500L9 21M8 12.500l1.500-3.500 3-.500 2.500 3 2.500 1', racket: 'M8.500 4a5.500 5.500 0 1 0 0 11 5.500 5.500 0 0 0 0-11M12.500 13.500L20 21M5 7.500h7.200M3.200 11.200h10.300M6.800 4.500v10M10.600 4.700v9.800M20 5.500a1.200 1.200 0 1 0 .100 0', stretch: 'M12 3a1.500 1.500 0 1 0 .100 0M5 4l4.500 5.500L12 10l2.500-.500L19 4M12 10v5l-3.500 6M12 15l3.500 6', swim: 'M17 7a1.700 1.700 0 1 0 .100 0M4 14l5-6 4 1.500 2.500 4.500M3 18c2 0 2-1.500 4.500-1.500S10 18 12 18s2.500-1.500 4.500-1.500S19 18 21 18', bike: 'M6 13a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7M18 13a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7M6 16.500l3.500-7h5l3.500 7M9.500 9.500l3 7M14 6h2.500', gauge: 'M4.500 18a9 9 0 1 1 15 0M12 13.500l4-4', zoomIn: 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13M15.500 15.500L20 20M10.500 7.500v6M7.500 10.500h6', zoomOut: 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13M15.500 15.500L20 20M7.500 10.500h6', clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3.500 2', run: 'M14.500 4.500a1.500 1.500 0 1 0 .100 0M9 9l4-1.500 2 4 3 1M13 7.500l-2 6 3.500 2.500.500 5M11 13.500l-1.500 4-4 1.500', target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8',
  };
  const ic = (n) => '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="' + (n === 'moonFull' ? ICON.moon + '" fill="currentColor' : ICON[n]) + '"/></svg>';

  // ---------- pieces ----------
  // A piece of a ring from a to b (shares of a turn, clockwise from the top)
  // with slightly rounded corners. The box is 100 wide.
  function sector(a, b, w) {
    const k = 0.9, ro = 50 - k, ri = 50 - w + k, p = (r, t) => (50 + r * Math.sin(2 * Math.PI * t)).toFixed(3) + ' ' + (50 - r * Math.cos(2 * Math.PI * t)).toFixed(3);
    const i = k / (2 * Math.PI * ro); a += i; b = Math.max(a + 0.002, b - i);
    if (b - a > 0.995) b = a + 0.995;
    const l = b - a > 0.5 ? 1 : 0;
    return 'M' + p(ro, a) + 'A' + ro + ' ' + ro + ' 0 ' + l + ' 1 ' + p(ro, b) + 'L' + p(ri, b) + 'A' + ri + ' ' + ri + ' 0 ' + l + ' 0 ' + p(ri, a) + 'Z';
  }
  function ring(o) { // o: { frac, color, w, band: [a, b], tick, inner }
    const w = o.w, piece = (a, b, c, extra) => '<path d="' + sector(a, b, w) + '" fill="' + c + '" stroke="' + c + '" stroke-width="1.8" stroke-linejoin="round"' + (extra || '') + '/>';
    const r = 50 - w / 2, t = o.tick, q = (rr) => (50 + rr * Math.sin(2 * Math.PI * t)).toFixed(2) + ' ' + (50 - rr * Math.cos(2 * Math.PI * t)).toFixed(2);
    return '<div class="ring"><svg viewBox="0 0 100 100" aria-hidden="true">' + (o.learn ? '' : '<circle cx="50" cy="50" r="' + r + '" fill="none" stroke="' + COL.track + '" stroke-width="' + w + '"/>') +
      (o.learn ? Array.from({ length: o.learn[1] }, (_, i) => piece(i / o.learn[1] + 0.012, (i + 1) / o.learn[1] - 0.012, i < o.learn[0] ? '#c3cace' : COL.track)).join('') : '') +
      (o.band ? piece(o.band[0], Math.min(1, o.band[1]), '#596064') : '') +
      (o.frac == null ? '' : o.frac >= 0.999 ? '<circle cx="50" cy="50" r="' + r + '" fill="none" stroke="' + o.color + '" stroke-width="' + w + '"/>' : piece(0, Math.max(0.012, o.frac), o.color, ' class="fill" data-f="' + Math.max(0.012, o.frac) + '" data-w="' + w + '"')) +
      (t == null ? '' : '<path d="M' + q(50) + 'L' + q(50 - w) + '" stroke="#fff" stroke-width="1.3"/>') + '</svg><div class="in">' + o.inner + '</div></div>';
  }
  // Rings fill up when a screen opens, not on every refresh.
  function sweep() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const els = [...document.querySelectorAll('.ring .fill')], t0 = performance.now();
    const step = (now) => {
      const x = Math.min(1, (now - t0) / 800), e = 1 - Math.pow(1 - x, 3);
      els.forEach((p) => p.setAttribute('d', sector(0, Math.max(0.012, p.dataset.f * e), Number(p.dataset.w))));
      if (x < 1 && els.some((p) => p.isConnected)) requestAnimationFrame(step);
    };
    if (els.length) requestAnimationFrame(step);
  }
  // Once the big rings scroll away, small ones stay at the top.
  const mini = (d) => '<div class="mini" id="mini" aria-hidden="true">' + [['sleep', d.sleepPct == null ? null : d.sleepPct / 100, COL.sleep, 'Sleep'], ['recovery', d.recovery == null ? null : d.recovery / 100, COL[d.band], 'Recovery'], ['strain', d.strain == null ? null : d.strain / 21, COL.strain, 'Strain']].map((q) => '<button tabindex="-1" data-tab="' + q[0] + '">' + ring({ frac: q[1], color: q[2], w: 11, inner: '' }).replace('class="fill"', '') + q[3] + '</button>').join('') + '</div>';
  addEventListener('scroll', () => { const m = $('mini'); if (m) m.classList.toggle('on', scrollY > 170); }, { passive: true });
  const NAME = 'STRAP';
  const hero = (o) => '<section class="big">' + ring({ frac: o.frac, color: o.color, w: 6, learn: o.learn, band: o.band, tick: o.tick, inner: '<div class="word">' + NAME + '</div><div class="n">' + o.text + '</div><div class="l">' + o.label + '</div>' + (o.level == null ? '' : levels(o.level)) }) + (o.sub ? '<div class="s">' + o.sub + '</div>' : '') + '</section>';
  const levels = (n) => '<span class="lv">' + ['l0', 'l1', 'l2'].map((c, i) => '<i' + (i === n ? ' class="' + c + '"' : '') + '></i>').join('') + '</span>';
  const card = (title, body, cls) => '<section class="card' + (cls ? ' ' + cls : '') + '">' + (title ? '<h2>' + title + '</h2>' : '') + body + '</section>';
  const arrow = (x) => (!x || x.dir == null ? '<i class="ar no"></i>' : x.dir === 0 ? '<i class="ar dot" title="typical"></i>' : '<i class="ar ' + (x.dir > 0 ? 'up' : 'dn') + (x.good > 0 ? ' g' : x.good < 0 ? ' b' : '') + '" title="' + (x.dir > 0 ? 'above' : 'below') + ' your last 30 days"></i>');
  // o: { icon, name, sub, value, was, arrow, extra, tab, metric, act }
  const row = (o) => { const to = o.metric ? ' data-metric="' + o.metric + '"' : o.tab ? ' data-tab="' + o.tab + '"' : ''; return '<' + (to ? 'button' : 'div') + ' class="m"' + to + '>' + (o.icon ? '<span class="ic">' + ic(o.icon) + '</span>' : '') + '<span class="lab">' + esc(o.name) + (o.sub ? '<em>' + esc(o.sub) + '</em>' : '') + '</span>' + (o.extra || '') + (o.value == null ? '' : '<span class="v">' + o.value + (o.was ? '<small>' + o.was + '</small>' : '') + '</span>') + (o.arrow === undefined ? '' : '<span class="ar-w">' + arrow(o.arrow) + '</span>') + '</' + (to ? 'button' : 'div') + '>'; };
  const VS = '<div class="legend"><i class="ar up g"></i><i class="ar dn b"></i><span><b>Today</b> vs. prior 30 days</span></div>';
  const LV = '<div class="legend"><i class="k" style="background:' + COL.warn + '"></i>Poor<i class="k" style="background:#8d9498"></i>Sufficient<i class="k" style="background:' + COL.teal + '"></i>Optimal</div>';
  const gbox = (text, link, tab) => '<button class="gbox" data-tab="' + tab + '">' + text + '<span>' + link + '<svg viewBox="0 0 17 12" aria-hidden="true"><path d="M1 6h15M11 1l5 5-5 5"/></svg></span></button>';
  

  const charts = [];
  // type 'line' or 'bar'; pts: [{ v, label, tip, color }]; one series each.
  // o.values prints the number above each point, as the weekly charts do.
  function chart(o) {
    const id = charts.push(o) - 1;
    const W = 340, H = o.h || 140, L = 26, B = 18, T = o.marks ? 20 : o.values ? 18 : 6, n = o.pts.length, vals = o.pts.map((p) => p.v).filter((v) => v != null);
    if (!vals.length && !o.frame) return '<p class="sub">' + (o.empty || 'No data for this period.') + '</p>';
    const lo = o.lo != null ? o.lo : Math.floor((Math.min.apply(null, vals) - 3) / 5) * 5, hi = o.hi != null ? o.hi : Math.ceil((Math.max.apply(null, vals) + 3) / 5) * 5;
    const x = (i) => L + ((W - L) * (i + 0.5)) / n, y = (v) => (H - B - T) * (1 - (v - lo) / (hi - lo)) + T;
    let g = '';
    (o.grid || [lo, (lo + hi) / 2, hi]).forEach((v) => { g += '<line x1="' + L + '" x2="' + W + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#fff" stroke-opacity=".09"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + (o.ax ? o.ax(v) : hi - lo < 6 ? Math.round(v * 10) / 10 : Math.round(v)) + '</text>'; });
    if (o.usual) g += '<rect x="' + L + '" width="' + (W - L) + '" y="' + y(Math.min(hi, o.usual[1])) + '" height="' + (y(Math.max(lo, o.usual[0])) - y(Math.min(hi, o.usual[1]))) + '" fill="#fff" fill-opacity=".06"/>';
    (o.spans || []).forEach((q) => { g += '<rect x="' + (L + (W - L) * q[0]).toFixed(1) + '" width="' + Math.max(1.5, (W - L) * (q[1] - q[0])).toFixed(1) + '" y="' + T + '" height="' + (H - B - T) + '" fill="' + o.spanColor + '" fill-opacity=".3"/>'; });
    // a night or an activity: a solid bar along the top edge, its icon above, shading below, and a line where a night ends
    let iconAt = -99;
    (o.marks || []).forEach((q) => { const xa = Math.max(L, x(q.a) - 1), xb = Math.min(W, x(q.b) + 1), w = Math.max(2, xb - xa), ix = Math.min(W - 13, Math.max(L, iconAt + 14, (xa + xb) / 2 - 7)); iconAt = ix; const mid = 'm' + id + '_' + Math.round(xa); g += '<defs><linearGradient id="' + mid + '" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="' + q.color + '" stop-opacity=".2"/><stop offset="1" stop-color="' + q.color + '" stop-opacity=".03"/></linearGradient></defs><rect x="' + xa + '" width="' + w + '" y="' + T + '" height="' + (H - B - T) + '" fill="url(#' + mid + ')"/><rect x="' + xa + '" width="' + w + '" y="' + (T - 1) + '" height="2.2" fill="' + q.color + '"/>' + (q.line ? '<line x1="' + xb + '" x2="' + xb + '" y1="' + T + '" y2="' + (H - B) + '" stroke="#fff" stroke-opacity=".2"/>' : '') + '<g transform="translate(' + ix + ' ' + (T - 18) + ') scale(.583)"><path d="' + ICON[q.icon] + '" fill="' + (q.icon === 'moon' ? '#fff' : 'none') + '" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></g>'; });
    if (o.at != null) g += '<line x1="' + x(o.at) + '" x2="' + x(o.at) + '" y1="' + T + '" y2="' + (H - B) + '" stroke="#fff" stroke-opacity=".7" stroke-dasharray="3 3"/><circle cx="' + x(o.at) + '" cy="' + (H - B) + '" r="2" fill="#fff"/>';
    if (o.now) g += '<rect x="' + (x(n - 1) - 15) + '" width="30" y="0" height="' + (H + 8) + '" rx="5" fill="#fff" fill-opacity=".08"/>';
    const label = (p, i, top) => { if (o.values && p.v != null) g += '<text class="vl" x="' + x(i) + '" y="' + top + '" text-anchor="middle">' + o.values(p.v, p) + '</text>'; };
    const peak = (i) => { const q = [o.pts[i - 1], o.pts[i + 1]].filter((p) => p && p.v != null).map((p) => p.v); return !q.length || q.reduce((a, v) => a + v, 0) / q.length <= o.pts[i].v; };
    if (o.type === 'bar') {
      const w = Math.min(26, ((W - L) / n) * 0.72);
      o.pts.forEach((p, i) => {
        if (p.v == null) return;
        if (!p.v && !lo) return label(p, i, y(lo) - 5);
        const h = Math.max(2, y(lo) - y(p.v)), r = Math.min(4, w / 2, h), l = x(i) - w / 2, b = y(lo);
        g += '<path d="M' + l + ' ' + b + 'v' + (r - h) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'h' + (w - 2 * r) + 'q' + r + ' 0 ' + r + ' ' + r + 'v' + (h - r) + 'z" fill="' + (p.color || o.color) + '"/>';
        if (p.parts && p.v > 0) { let up = p.parts[0][0]; p.parts.slice(1).forEach((q) => { if (!(q[0] > 0)) return; const y1 = y(up + q[0]), y0 = y(up), last = up + q[0] >= p.v - 1e-6; up += q[0]; g += last && y0 - y1 > r ? '<path d="M' + l + ' ' + y0 + 'v' + (r - (y0 - y1)) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'h' + (w - 2 * r) + 'q' + r + ' 0 ' + r + ' ' + r + 'v' + (y0 - y1 - r) + 'z" fill="' + q[1] + '"/>' : '<rect x="' + l + '" width="' + w + '" y="' + y1 + '" height="' + (y0 - y1) + '" fill="' + q[1] + '"/>'; g += '<rect x="' + l + '" width="' + w + '" y="' + (y0 - 0.75) + '" height="1.5" fill="#1b1f22"/>'; }); }
        label(p, i, b - h - 5);
      });
    } else {
      let d = '', on = false, dots = '';
      o.pts.forEach((p, i) => {
        if (p.v == null) { on = false; return; }
        d += (on ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.v).toFixed(1); on = true;
        const alone = (!i || o.pts[i - 1].v == null) && (i === n - 1 || o.pts[i + 1].v == null);
        if ((alone && !o.segs) || n <= 31) dots += '<circle cx="' + x(i) + '" cy="' + y(p.v) + '" r="' + (n <= 7 ? 3.5 : n <= 31 ? 2.4 : 1) + '" fill="#121619" stroke="' + (p.color || o.color) + '" stroke-width="' + (n <= 7 ? 2 : 1.6) + '"/>';
        label(p, i, y(p.v) + (o.two && !(peak(i) && y(p.v) - y(o.two.v[i]) > 28) ? 17 : -9));
      });
      const gid = 'g' + id, flat = d.split('M').slice(1).map((q) => { const xs = q.match(/[\d.]+(?= )/g); return 'M' + q + 'L' + xs[xs.length - 1] + ' ' + y(lo) + 'L' + xs[0] + ' ' + y(lo) + 'Z'; }).join('');
      if (!o.levels && !o.flat && !o.usual && !o.segs && n > 7) g += '<defs><linearGradient id="' + gid + '" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="' + o.color + '" stop-opacity=".28"/><stop offset="1" stop-color="' + o.color + '" stop-opacity="0"/></linearGradient></defs><path d="' + flat + '" fill="url(#' + gid + ')"/>';
      if (o.levels) g += '<defs><linearGradient id="' + gid + '" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="' + y(lo) + '" y2="' + y(hi) + '">' + o.levels.map((q) => '<stop offset="' + q[0] + '" stop-color="' + q[1] + '"/>').join('') + '</linearGradient></defs>';
      g += '<path d="' + d + '" fill="none" stroke="' + (o.levels ? 'url(#' + gid + ')' : o.color) + '" stroke-width="' + (n > 100 ? 1.6 : 2) + '"' + (o.segs ? ' stroke-opacity=".3"' : '') + ' stroke-linejoin="round" stroke-linecap="round"/>' + dots;
    }
    (o.segs || []).forEach((q) => { const y1 = y(q.v), xa = x(q.a), xb = Math.max(xa + 8, x(q.b)); g += '<line x1="' + xa + '" x2="' + xb + '" y1="' + y1 + '" y2="' + y1 + '" stroke="' + q.color + '" stroke-width="2.5"/><text class="vl" x="' + (xa + xb) / 2 + '" y="' + (y1 - 6) + '" text-anchor="middle">' + q.text + '</text>' + (q.sub ? '<text class="vl" x="' + (xa + xb) / 2 + '" y="' + (y1 + 14) + '" text-anchor="middle" style="font-size:11px;fill:' + q.color + '">' + q.sub + '</text>' : ''); });
    if (o.avg != null && o.avg >= lo && o.avg <= hi) g += '<line x1="' + L + '" x2="' + W + '" y1="' + y(o.avg) + '" y2="' + y(o.avg) + '" stroke="#fff" stroke-opacity=".75" stroke-dasharray="3 3"/><rect x="-4" y="' + (y(o.avg) - 8) + '" width="32" height="16" rx="3" fill="#fff"/><text x="12" y="' + (y(o.avg) + 3.5) + '" text-anchor="middle" style="fill:#121619;font-size:9.5px;font-weight:700">AVG.</text>';
    if (o.ref != null) g += '<line x1="' + L + '" x2="' + W + '" y1="' + y(o.ref) + '" y2="' + y(o.ref) + '" stroke="#fff" stroke-opacity=".85" stroke-width="1.6"/>';
    if (o.two) { let d = '', on = false; o.two.v.forEach((v, i) => { if (v == null) { on = false; return; } d += (on ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); on = true; if (n <= 7) { g += '<circle cx="' + x(i) + '" cy="' + y(v) + '" r="3" fill="' + o.two.color + '"/>'; if (o.values) g += '<text class="vl" x="' + x(i) + '" y="' + (y(v) + (o.pts[i].v == null || v >= o.pts[i].v ? -9 : 17)) + '" text-anchor="middle" style="fill:' + o.two.color + '">' + o.values(v) + '</text>'; } }); g += '<path d="' + d + '" fill="none" stroke="' + o.two.color + '" stroke-width="2" stroke-linejoin="round"/>'; }
    if (o.edges) { const e = o.edges.map(x); g += '<rect x="' + L + '" width="' + Math.max(0, e[0] - L) + '" y="' + T + '" height="' + (H - B - T) + '" fill="#1b1f22" fill-opacity=".5" class="veil"/><rect x="' + e[1] + '" width="' + Math.max(0, W - e[1]) + '" y="' + T + '" height="' + (H - B - T) + '" fill="#1b1f22" fill-opacity=".5" class="veil"/>' + e.map((q) => '<line x1="' + q + '" x2="' + q + '" y1="' + T + '" y2="' + (H - B) + '" stroke="#fff" stroke-opacity=".8" stroke-dasharray="3 3"/><circle cx="' + q + '" cy="' + (H - B) + '" r="2" fill="#fff"/>').join(''); }
    (o.ticks || []).forEach((t) => { g += '<text x="' + x(t[0]) + '" y="' + (H + 2) + '" text-anchor="' + (n < 10 ? 'middle' : t[0] < n * 0.1 ? 'start' : t[0] > n * 0.9 ? 'end' : 'middle') + '"' + (t[2] ? ' style="fill:#fff;font-weight:700"' : '') + '>' + esc(t[1]) + '</text>'; });
    return '<div class="chart" data-c="' + id + '" role="img" aria-label="' + esc(o.name) + '"><svg viewBox="0 0 ' + W + ' ' + (H + 6) + '">' + g + '<line class="x" y1="' + T + '" y2="' + (H - B) + '" stroke="#fff" stroke-width="1" visibility="hidden"/></svg><div class="tip" hidden></div></div>';
  }
  document.addEventListener('pointermove', touch); document.addEventListener('pointerdown', touch);
  function touch(e) {
    const el = e.target.closest && e.target.closest('.chart[data-c]');
    document.querySelectorAll('.chart[data-c]').forEach((c) => { if (c !== el) { c.querySelector('.tip').hidden = true; c.querySelector('.x').setAttribute('visibility', 'hidden'); } });
    if (!el) return;
    const o = charts[el.dataset.c], b = el.getBoundingClientRect(), n = o.pts.length, L = 26, W = 340;
    const px = ((e.clientX - b.left) / b.width) * W, i = Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L)) * n - 0.5)));
    const p = o.pts[i], tp = el.querySelector('.tip'), x = L + ((W - L) * (i + 0.5)) / n, line = el.querySelector('.x');
    tp.textContent = p.label + ': ' + (p.v == null ? 'no data' : p.tip || n0(p.v)); tp.hidden = false;
    tp.style.left = Math.max(18, Math.min(82, (x / W) * 100)) + '%';
    line.setAttribute('x1', x); line.setAttribute('x2', x); line.setAttribute('visibility', 'visible');
  }
  // The hours of a day, with the time you woke up in place of the nearest one.
  const hours = (d) => { const w = d.sleep && S.dayKey(d.sleep.wake) === d.day ? Math.floor((d.sleep.wake - S.dayStart(d.day)) / (5 * MIN)) : null, l = [0, 6, 12, 18].map((h) => [h * 12, ['12am', '6am', '12pm', '6pm'][h / 6]]); return w == null || w > 280 ? l : l.filter((q) => Math.abs(q[0] - w) > 40).concat([[w, clock(d.sleep.wake)]]); };
  const dayCurve = (d, big) => chart({ name: 'Heart rate through the day', type: 'line', color: COL.strain, empty: 'No heart rate recorded on this day.', marks: dayMarks(d), h: big ? 150 : 160,
    pts: Array.from({ length: 288 }, (_, i) => ({ v: d.curve ? d.curve[i] : null, label: clock(S.dayStart(d.day) + i * 5 * MIN), tip: (d.curve && d.curve[i]) + ' bpm' })), ticks: hours(d) });
  const heartStats = (d) => { const v = (d.curve || []).filter((x) => x != null), one = (n, x) => '<div><div class="lab">' + n + '</div><div class="num">' + x + '</div></div>'; return '<div class="two hs">' + one('Lowest', v.length ? n0(Math.min(...v)) : '--') + one('Average', v.length ? n0(S.mean(v)) : '--') + one('Highest', v.length ? n0(Math.max(...v, d.max || 0)) : '--') + '</div>'; };
  const heartCard = (d) => '<section class="card"><button class="ch" data-tab="heart"><h2>Heart rate</h2><span class="dimt">' + ic('expand') + '</span></button>' + dayCurve(d) + heartStats(d) + '</section>';
  const dayPill = () => '<button data-go="-1" aria-label="Previous day"' + (view <= S.addDays(today, -HISTORY) ? ' disabled' : '') + '>' + ic('back') + '</button><span>' + dayName(view) + '</span><button data-go="1" aria-label="Next day"' + (view >= today ? ' disabled' : '') + '>' + ic('next') + '</button>';
  const dayNav = () => '<div class="day" style="margin:-6px 0 12px">' + dayPill() + '</div>';

  // Two lines for a week: strain on its own scale, recovery on its own. Every
  // point carries its number, so neither line needs an axis.
  function strainRecovery() {
    const ds = last(7), W = 340, H = 150, x = (i) => 24 + i * ((W - 48) / 6), ys = (v) => 116 - (v / 21) * 90, yr = (v) => 116 - v * 0.9;
    if (!ds.some((d) => d.strain != null || d.recovery != null)) return '<p class="sub">Your week draws itself here once strain or recovery has a score.</p>';
    let g = '', a = '', b = '', dots = '', oa = false, ob = false;
    ds.forEach((d, i) => {
      g += '<line x1="' + x(i) + '" x2="' + x(i) + '" y1="16" y2="134" stroke="#fff" stroke-opacity=".07"/><text x="' + x(i) + '" y="150" text-anchor="middle">' + dateOf(d.day, { weekday: 'short' }) + '</text>';
      const s = d.strain, r = d.recovery, up = s != null && (r == null || ys(s) <= yr(r));
      if (s != null) { a += (oa ? 'L' : 'M') + x(i) + ' ' + ys(s); oa = true; dots += '<circle cx="' + x(i) + '" cy="' + ys(s) + '" r="3.5" fill="#121619" stroke="' + COL.strain + '" stroke-width="2"/><text class="vl" x="' + x(i) + '" y="' + (ys(s) + (up ? -8 : 17)) + '" text-anchor="middle" style="fill:#5cbcf5">' + n1(s) + '</text>'; } else oa = false;
      if (r != null) { b += (ob ? 'L' : 'M') + x(i) + ' ' + yr(r); ob = true; dots += '<circle cx="' + x(i) + '" cy="' + yr(r) + '" r="4" fill="' + COL[d.band] + '"/><text class="vl" x="' + x(i) + '" y="' + (yr(r) + (up ? 17 : -8)) + '" text-anchor="middle">' + r + '%</text>'; } else ob = false;
    });
    return '<div class="chart" role="img" aria-label="Strain and recovery this week"><svg viewBox="0 0 ' + W + ' ' + (H + 4) + '">' + g + '<path d="' + a + '" fill="none" stroke="' + COL.strain + '" stroke-width="2"/><path d="' + b + '" fill="none" stroke="#8d969b" stroke-width="1.5"/>' + dots + '</svg></div>' + '<div class="legend"><i class="k" style="background:' + COL.strain + '"></i>Strain<i class="k" style="background:' + COL.good + '"></i>Recovery</div>';
  }

  // Sleep stages as steps through the night.
  function hypnogram(s, only) {
    if (!s.stages) return '<p class="sub">Needs at least 80% of the night recorded.</p>';
    const W = 340, y = { w: 12, r: 40, l: 68, d: 96 }, st = nightOf(s), n = st.length, x = (i) => (W * i) / n, runs = [];
    for (let i = 0; i < n; i++) { const c = st[i], q = runs[runs.length - 1]; if (q && q[0] === c) q[2] = i + 1; else runs.push([c, i, i + 1]); }
    return '<div class="chart" role="img" aria-label="Sleep stages through the night"><svg viewBox="0 0 ' + W + ' 128">' + runs.map((r, k) => (k ? '<line x1="' + x(r[1]) + '" x2="' + x(r[1]) + '" y1="' + (y[runs[k - 1][0]] + 7) + '" y2="' + (y[r[0]] + 7) + '" stroke="#fff" stroke-opacity=".16"/>' : '') + '<rect x="' + x(r[1]) + '" y="' + y[r[0]] + '" width="' + Math.max(1.2, x(r[2]) - x(r[1])) + '" height="14" rx="2" fill="' + STAGE[r[0]][1] + '"' + (only && only !== r[0] ? ' opacity=".22"' : '') + '/>').join('') +
      '<text x="0" y="126">In bed ' + clock(lying(s)) + '</text><text x="' + W + '" y="126" text-anchor="end">' + clock(s.wake) + '</text></svg></div>';
  }
  const barRow = (name, color, min, share, sub) => '<div class="st5"><div><u style="background:' + color + '"></u>' + name.toUpperCase() + '<em>' + sub + '</em><span class="num">' + hm(min) + '</span></div><div class="bar"><i style="width:' + Math.max(0, Math.min(100, share)) + '%;background:' + color + '"></i></div></div>';

  // ---------- one night, read the way WHOOP reads it ----------
  // Shares of the night WHOOP gives for healthy adults: light about 50%, REM 20 to 25%, deep 15 to 25%, awake about 5%.
  // They stand in until four nights give your own range.
  const ADULT = { w: [2, 8], l: [45, 55], d: [15, 25], r: [20, 25] };
  const STAGE_ABOUT = { w: 'Short wake-ups are normal, and most are forgotten by morning.', l: 'It is the bridge between the other stages, and the largest part of any night.', d: 'This is when the body repairs itself. Most of it comes early in the night.', r: 'This is when the brain sorts memories and learning. Most of it comes towards morning.' };
  let stageOn = null;
  // The whole time in bed: lying still before falling asleep counts as awake, as it does in efficiency.
  const nightOf = (s) => 'w'.repeat(Math.round(2 * (s.lay || 0))) + s.stages, inBed = (s) => s.stages.length / 2 + (s.lay || 0), minOf = (s, c) => s.min[c] + (c === 'w' ? s.lay || 0 : 0), lying = (s) => s.bed - (s.lay || 0) * MIN;
  const share = (s, c) => (100 * minOf(s, c)) / inBed(s);
  function stageRange(c) { const u = S.usual(days, view, (d) => (d.sleep && d.sleep.min ? share(d.sleep, c) : null), 1.5); return u.lo != null ? { lo: u.lo, hi: u.hi, own: true } : { lo: ADULT[c][0], hi: ADULT[c][1], own: false, n: u.n }; }
  const against = (v, q) => (Math.round(v) < Math.round(q.lo) ? 'Below' : Math.round(v) > Math.round(q.hi) ? 'Above' : 'In range');
  function stageRows(s) {
    return ['w', 'l', 'd', 'r'].map((c) => {
      const v = share(s, c), q = stageRange(c), on = stageOn === c;
      const hr = on ? S.mean(s.curve.filter((x, i) => x != null && s.stage5 && s.stage5[i] === c)) : null;
      return '<button class="st5 sr' + (on ? ' on' : '') + '" data-stage="' + c + '" aria-pressed="' + on + '"><div><u style="background:' + STAGE[c][1] + '"></u>' + STAGE[c][0].toUpperCase() + '<em>' + against(v, q) + '</em><em class="pc">' + n0(v) + '%</em><span class="num">' + hm(minOf(s, c)) + '</span></div><div class="rb"><i style="width:' + Math.min(100, v) + '%;background:' + STAGE[c][1] + '"></i><b style="left:' + q.lo + '%;width:' + Math.min(100 - q.lo, q.hi - q.lo) + '%"></b></div>' +
        (on ? '<p class="sub">' + (q.own ? 'Your usual is ' : 'Most adults get ') + n0(q.lo) + ' to ' + n0(q.hi) + '% of the time in bed.' + (hr > 0 ? ' Your heart rate averaged ' + n0(hr) + ' bpm here.' : '') + ' ' + STAGE_ABOUT[c] + '</p>' : '') + '</button>';
    }).join('');
  }
  function stageSpans(s) { // where the chosen stage was, as shares of the night
    const out = [], st = s.stages ? nightOf(s) : '', n = st.length;
    if (stageOn) for (let i = 0; i < n; i++) if (st[i] === stageOn) { const q = out[out.length - 1]; if (q && q[1] === i / n) q[1] = (i + 1) / n; else out.push([i / n, (i + 1) / n]); }
    return out;
  }
  // What helped and what held the night back. Each line is a fixed rule on a real number.
  function nightRead(d) {
    const s = d.sleep, out = [], add = (l, name, text) => { if (l != null) out.push([l, name, text]); };
    if (!s || s.asleep == null) return out;
    if (d.hoursPct != null) { const gap = d.need.total - s.asleep; add(S.levelOf('hours', d.hoursPct), 'Hours', d.hoursPct < 85 ? hm(gap) + ' short of the ' + hm(d.need.total) + ' you needed.' : gap > 5 ? hm(s.asleep) + ' of the ' + hm(d.need.total) + ' you needed.' : 'You got the ' + hm(d.need.total) + ' you needed.'); }
    if (d.efficiency != null) add(S.levelOf('efficiency', d.efficiency), 'Efficiency', 'You slept ' + n0(d.efficiency) + '% of your time in bed.');
    if (s.min && !doubt(s)) { // stages are estimates, so only a clear gap counts
      const v = share(s, 'd') + share(s, 'r'), u = S.usual(days, view, (x) => (x.sleep && x.sleep.min ? share(x.sleep, 'd') + share(x.sleep, 'r') : null), 3), lo = u.lo != null ? u.lo : 35;
      add(v >= lo ? 2 : u.lo == null || v >= lo - 7 ? 1 : 0, 'Restorative sleep', hm(s.min.d + s.min.r) + ' of deep and REM, about ' + n0(v) + '% of your time in bed.');
    }
    if (d.sleepStress && !d.sleepStress.early) add(S.levelOf('stress', d.sleepStress.pct), 'Stress asleep', d.sleepStress.pct ? 'High for ' + n0(d.sleepStress.pct) + '% of the night.' : 'Never high during the night.');
    if (s.latency >= 5) add(s.latency <= 20 ? 2 : s.latency <= 45 ? 1 : 0, 'Falling asleep', 'It took about ' + words(s.latency) + '.'); // under five minutes can also mean you were very tired
    if (s.min && s.wakes != null) { const w = s.lay ? s.min.w : Math.max(0, s.min.w - (s.latency || 0)); add(w <= 20 ? 2 : w <= 50 ? 1 : 0, 'Staying asleep', (s.wakes ? 'Awake for ' + words(Math.round(w)) + ' across ' + s.wakes + (s.wakes > 1 ? ' wake events' : ' wake event') + ' after you fell asleep.' : 'No wake events after you fell asleep.') + (s.lay ? ' That leaves out the ' + words(s.lay) + ' it took to fall asleep.' : '')); }
    if (d.consistency != null) add(S.levelOf('consistency', d.consistency), 'Consistency', 'Your sleep and wake times were ' + n0(d.consistency) + '% alike over four days.');
    if (d.need.debt >= 15) add(d.need.debt >= 45 ? 0 : 1, 'Sleep debt', 'You started the night ' + hm(d.need.debt) + ' behind.');
    return out.sort((a, b) => b[0] - a[0]);
  }
  function nightCard(d) {
    const l = nightRead(d); if (!l.length) return '';
    const tag = [['Held you back', 'b'], ['Room to improve', 'k'], ['Helped', 'g']], n = days.filter((x) => x.day < view && x.sleep && x.sleep.min).length;
    return '<section class="card nr"><h2>What shaped your night</h2>' + [2, 1, 0].map((k) => { const a = l.filter((x) => x[0] === k); return a.length ? '<h4 class="' + tag[k][1] + '">' + tag[k][0] + '</h4>' + a.map((x) => '<div><b>' + x[1] + '</b><span>' + x[2] + '</span></div>').join('') : ''; }).join('') +
      (n < 4 ? '<p class="note">After 4 earlier nights, this compares you with your own usual' + (d.consistency == null ? ', and consistency joins in' : '') + '.</p>' : '') + '</section>';
  }
  // A row of the night with your usual range beneath its name.
  function rangeRow(o, pick, v, fmt, min) { const u = S.usual(days, view, pick, min); return row(Object.assign(o, { value: v == null ? '--' : fmt(v), sub: v != null && u.lo != null ? 'Usual ' + fmt(u.lo) + ' to ' + fmt(u.hi) : o.sub })); }

  // The top of a part: its value, whether that is better than usual, and the 30-day average below.
  function headOf(k, d, title) { const x = vs(k); return '<div class="hd"><div class="ch"><button class="tt" data-metric="' + k + '"><h2>' + (title || MET[k].name) + '</h2>' + ic('next') + '</button><button data-info="' + k + '" aria-label="About ' + MET[k].name.toLowerCase() + '">' + ic('info') + '</button></div><div class="hv"><span class="num">' + val(k, d) + '</span>' + (x.dir == null ? '' : arrow(x)) + '</div>' + (x.n >= 4 ? '<div class="was">' + MET[k].fmt(x.mean) + ' on average</div>' : '') + '</div>'; }
  const strip = (s, awake) => { const st = nightOf(s), n = st.length, runs = []; for (let i = 0; i < n; i++) { const on = (st[i] === 'w') === awake, q = runs[runs.length - 1]; if (on) { if (q && q[1] === i) q[1]++; else runs.push([i, i + 1]); } } return '<div class="strip' + (awake ? ' aw' : '') + '">' + runs.map((q) => '<i style="left:' + (100 * q[0]) / n + '%;width:' + Math.max(0.35, (100 * (q[1] - q[0])) / n) + '%"></i>').join('') + '</div>'; };
  function needBars(d) {
    const s = d.sleep, n = d.need, top = Math.max(s.asleep, n.total), w = (v) => (100 * v) / top + '%', li = (c, name, v) => '<div><u style="background:' + c + '"></u>' + name + '<b class="num">' + v + '</b></div>';
    return '<div class="nb"><div><span class="lab">Hours of sleep</span><b class="num">' + hm(s.asleep) + '</b></div><div class="b1"><i style="width:' + w(s.asleep) + '"></i></div><div class="b2"><i style="width:' + w(n.total - n.extra - n.debt) + '"></i>' + (n.extra >= 1 ? '<i style="width:' + w(n.extra) + ';background:' + COL.strain + '"></i>' : '') + (n.debt >= 1 ? '<i style="width:' + w(n.debt) + ';background:#e3e6e8"></i>' : '') + '</div><div><span class="lab">Sleep needed</span><b class="num">' + hm(n.total) + '</b></div></div><div class="inset">' + li('#6b7378', 'Your usual need', hm(n.base)) + li(COL.strain, 'Recent strain', '+' + hm(n.extra)) + li('#e3e6e8', 'Debt before this night', '+' + hm(n.debt)) + (n.nap ? li('#7ba1bb', 'Naps', '−' + hm(n.nap)) : '') + '</div>';
  }
  // Five nights from bed to wake, with your usual times as dashed lines.
  function bedChart() {
    const ds = last(5, view), W = 340, H = 170, T = 20, B = 26, at0 = (d, x) => (x - S.dayStart(d.day)) / 36e5, got = ds.filter((d) => d.sleep), all = got.reduce((a, d) => a.concat([at0(d, lying(d.sleep)), at0(d, d.sleep.wake)]), []);
    const lo = Math.floor(Math.min(...all) / 2) * 2 - 1, hi = Math.ceil(Math.max(...all) / 2) * 2 + 1, y = (h) => T + ((h - lo) / (hi - lo)) * (H - T - B), x = (i) => 62 + i * 60, hh = (h) => { const q = (((h % 24) + 24) % 24); return (q % 12 || 12) + (q < 12 ? 'am' : 'pm'); };
    let g = ''; const step = hi - lo > 12 ? 4 : 2;
    for (let h = Math.ceil(lo / step) * step; h <= hi; h += step) g += '<line x1="38" x2="' + W + '" y1="' + y(h) + '" y2="' + y(h) + '" stroke="#fff" stroke-opacity=".08"/><text x="32" y="' + (y(h) + 4) + '" text-anchor="end">' + hh(h) + '</text>';
    ds.forEach((d, i) => {
      const on = i === 4; g += '<text x="' + x(i) + '" y="' + (H - 4) + '" text-anchor="middle"' + (on ? ' style="fill:#fff;font-weight:700"' : '') + '>' + dateOf(d.day, { weekday: 'short' }) + '</text>';
      if (!d.sleep) return; const a = y(at0(d, lying(d.sleep))), b = y(at0(d, d.sleep.wake));
      g += '<rect x="' + (x(i) - 6) + '" width="12" y="' + a + '" height="' + (b - a) + '" rx="3" fill="' + (on ? COL.sleep : '#5d6469') + '"/>' + (on ? '<text class="vl" x="' + x(i) + '" y="' + (a - 6) + '" text-anchor="middle">' + clock(lying(d.sleep)) + '</text><text class="vl" x="' + x(i) + '" y="' + (b + 14) + '" text-anchor="middle">' + clock(d.sleep.wake) + '</text>' : '');
    });
    const past = days.filter((d) => d.sleep && d.day < view && d.day >= S.addDays(view, -14)), use = past.length >= 4;
    if (use) [(d) => lying(d.sleep), (d) => d.sleep.wake].forEach((f) => { const v = y(S.mean(past.map((d) => at0(d, f(d))))); g += '<line x1="38" x2="' + W + '" y1="' + v + '" y2="' + v + '" stroke="#fff" stroke-opacity=".6" stroke-dasharray="3 3"/>'; });
    return '<div class="chart" role="img" aria-label="Bed and wake times over five nights"><svg viewBox="0 0 ' + W + ' ' + H + '">' + g + '</svg></div>' + (use ? '<div class="legend"><i class="dl"></i>Your usual times in and out of bed</div>' : '');
  }
  // Heart rate from an hour before bed to an hour after waking, with dashed lines at both, as WHOOP draws it.
  function nightHeart(s) {
    const q = s.near || { from: s.bed, hr: [] }, n = q.hr.length, i = (t) => Math.max(0, Math.min(n - 1, Math.round((t - q.from) / MIN))), a = i(lying(s)), b = i(s.wake);
    return chart({ name: 'Heart rate around the night', type: 'line', color: COL.sleep, flat: true, spans: stageSpans(s).map((x) => x.map((f) => (a + f * (b - a)) / n)), spanColor: stageOn && STAGE[stageOn][1], edges: n ? [a, b] : null, pts: q.hr.map((v, k) => ({ v, label: clock(q.from + k * MIN), tip: v + ' bpm' + (k < a ? ', before bed' : k > b ? ', after waking' : '') })), ticks: [[a, clock(lying(s))], [b, clock(s.wake)]], h: 150 });
  }
  // Stress through the night with the hour on both sides, and a moon over the time in bed.
  function nightStress(d) {
    const s = d.sleep, five = 5 * MIN, from = s.bed - Math.ceil((60 + (s.lay || 0)) / 5) * five, n = Math.round((s.wake + 60 * MIN - from) / five), k0 = Math.round((s.bed - from) / five);
    const c = Array.from({ length: n }, (_, i) => { const k = i - k0; if (k >= 0 && k < s.curve.length) return d.sleepStress.curve[k]; const t = from + i * five, x = dayOf(S.dayKey(t)).stress; return x ? x.curve[Math.floor((t - S.dayStart(S.dayKey(t))) / five)] : null; });
    const a = Math.round((lying(s) - from) / five), b = Math.min(n - 1, k0 + s.curve.length - 1);
    return stressChart(c, (i) => from + i * five, [[a, clock(lying(s))], [b, clock(s.wake)]], { marks: [{ a, b, color: COL.sleep, icon: 'moon' }], h: 165 });
  }
  function sleepParts(d) {
    const s = d.sleep, nights = days.filter((x) => x.sleep && x.day <= view).length; let h = '';
    if (!s.min) stageOn = null;
    const beats = s.curve.filter((v) => v != null), nr = s.near || { from: s.bed, hr: [] }, mins = nr.hr.filter((v, i) => v != null && nr.from + i * MIN >= s.bed && nr.from + i * MIN < s.wake - 5 * MIN), calmB = mins.length ? mins : beats, own = s.min && stageRange('d').own, part = (body) => '<section class="card">' + body + '</section>';
    h += part(headOf('asleep', d, 'Hours of sleep') + hypnogram(s, stageOn) + '<h2 class="mid">Heart rate' + (stageOn ? ': ' + STAGE[stageOn][0] : '') + (beats.length ? '<span class="tag">' + n0(Math.min(...calmB)) + ' to ' + n0(Math.max(...calmB)) + ' bpm overnight</span>' : '') + '</h2>' +
      nightHeart(s) +
      (s.min ? '<div class="tr1"><span><i class="rk"></i>' + (own ? 'Typical range' : 'Typical for adults') + '</span><span>In bed <b class="num">' + hm(inBed(s)) + '</b></span></div>' + stageRows(s) + '<button class="rs" data-metric="restore"><u style="background:linear-gradient(135deg,' + STAGE.d[1] + ' 50%,' + STAGE.r[1] + ' 50%)"></u><span class="lab">Restorative sleep</span><span class="num">' + val('restore', d) + '</span>' + (vs('restore').dir == null ? '' : arrow(vs('restore'))) + '</button>' : '') +
      (doubt(s) ? '<p class="note" id="doubt" style="color:' + COL.warn + '">Almost no deep sleep was found on this night. That is rare, and this estimate can miss it on restless nights, so don\'t rely on the split between light, deep and REM. Time asleep is not affected.</p>' : '') + (s.min ? '<p class="note">' + (s.by === 'beats' ? 'Stages are estimates from the time between your heartbeats. When deep and REM sleep come is read from the night itself. How much of them you get is harder to tell, so it leans on ' + (s.own ? 'your usual amount in your WHOOP history.' : 'what is typical for adults.') + ' A very unusual night will look more ordinary here than it was.' : 'Stages are uncertain for now. They are estimated from heart rate alone, and on some nights deep sleep reads far too low.' + (S.BEATS.on ? '' : ' A better way is being tested.')) + (own ? '' : ' Your own range shows after 4 earlier nights.') + '</p>' : ''));
    if (d.hoursPct != null) h += part(headOf('hoursPct', d) + needBars(d));
    h += part(headOf('consistency', d) + bedChart() + (d.consistency == null ? '<p class="note">' + (nights < 3 ? 'The score needs 3 nights within four days.' : 'The score needs 3 of the last 4 nights.') + '</p>' : ''));
    if (s.min) h += part(headOf('efficiency', d) + '<div class="sl"><span class="lab">Asleep</span><b class="num">' + hm(s.asleep) + '</b></div>' + strip(s, false) + strip(s, true) + '<div class="sl"><span class="lab">Awake</span><b class="num">' + hm(minOf(s, 'w')) + '</b></div><div class="rs"><u style="background:#dfe3e6"></u><span class="lab">Wake events</span><span class="num">' + (s.wakes == null ? '--' : s.wakes) + '</span></div>' + (s.lay ? '<p class="note">Awake includes the ' + words(s.lay) + ' it took you to fall asleep.</p>' : ''));
    if (d.sleepStress) {
      const v = d.sleepStress.curve.filter((x) => x != null), lv = [v.filter((x) => x >= 2).length, v.filter((x) => x >= 1 && x < 2).length, v.filter((x) => x < 1).length];
      h += part(headOf('sleepStress', d) + nightStress(d) + [['High', COL.warn], ['Medium', COL.teal], ['Low', COL.sleep]].map((q, i) => barRow(q[0], q[1], lv[i] * 5, (100 * lv[i]) / v.length, Math.round((100 * lv[i]) / v.length) + '%')).join('') + (d.sleepStress.early ? '<p class="note">An early reading against your calm waking hours so far. It isn\'t in the sleep score yet.</p>' : ''));
    } else if (s.asleep != null) h += part(headOf('sleepStress', d) + (d.calmMin != null ? progress(Math.min(12, d.calmMin), 12, 5 * Math.min(12, d.calmMin) + ' of 60 calm waking minutes') : '') + '<p class="note">Your night on the 0 to 3 stress scale, with the time in bed marked, appears here once a calm waking hour is recorded to compare it with.</p>');
    return h;
  }
  // The week in small charts, one a metric; each opens its trend.
  function weekly(keys) {
    const ks = keys.filter((k) => last(7, view).filter((d) => MET[k].get(d) != null).length > 1);
    if (!ks.length) return days.some((d) => d.sleep || d.hrMin) ? '<h3>Weekly Trends</h3>' + card('', '<p class="sub">These charts start with your second day of data.</p>') : '';
    return '<h3>Weekly Trends</h3>' + ks.map((k) => '<button class="card wk" data-metric="' + k + '"><span class="ch"><h2>' + MET[k].name + '</h2><span class="dimt">' + ic('next') + '</span></span>' + keyOf(k) + trend(k, 7, view, null, true) + '</button>').join('');
  }
  const keyOf = (k) => (MET[k].key ? '<span class="ky">' + MET[k].key.map((q) => '<span><u style="background:' + q[1] + '"></u>' + q[0] + '</span>').join('') + '</span>' : '');

  // ---------- why a number is missing ----------
  // Nights gathered towards the first recovery score: [nights so far, nights needed].
  const learning = (d) => (d.recovery == null && d.sleep && d.sleep.lnrmssd != null && d.sleep.rhr != null && d.nights < 4 ? [d.nights + 1, 4] : null);
  const ofN = (l, unit) => l[0] + '<small>/' + l[1] + (unit ? ' ' + unit : '') + '</small>';
  const progress = (a, b, text) => '<div class="lp"><div class="bar"><i style="width:' + Math.min(100, (100 * a) / b) + '%"></i></div><span>' + text + '</span></div>';
  function whyRecovery(d) {
    const s = d.sleep;
    if (d.recovery != null) return d.calibrating ? 'Still learning you: ' + d.nights + ' of 14 nights' : '';
    if (!s) return 'Needs a night of heart rate from the band';
    if (s.lnrmssd == null || s.rhr == null) return 'Not enough clean heartbeats that night';
    // tonight's night counts for tomorrow, so this is the first day a score can show
    const from = S.addDays(d.day, 4 - d.nights);
    return (d.nights ? d.nights + 1 + ' nights recorded.' : 'First night recorded.') + ' Recovery compares you with 4 earlier nights' + (from > today ? ', so it can start on ' + dateOf(from) : '');
  }
  function whySleep(d) { const s = d.sleep; return !s ? 'No night recorded' : s.asleep == null ? 'The recording has gaps, so time asleep is unknown' : ''; }
  // today's strain only knows what the band has handed over so far
  const behind = (d) => (!sample && d.day === today && d.upTo && Date.now() - d.upTo > 20 * MIN ? clock(d.upTo) : '');
  function whyStrain(d) { const b = behind(d); return d.strain != null ? (b ? 'Up to ' + b + ', ' + words(d.hrMin) + ' recorded' : d.partial ? 'Part of the day: ' + words(d.hrMin) + ' recorded' : '') : d.hrMin && !profileNow().age ? 'Needs your age' : 'No heart rate recorded'; }

