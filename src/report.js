// report.js: the monthly report's charts, and the reports as a PDF file.
// The charts follow what WHOOP lists for its Monthly Performance Assessment
// (daily sleep against need, strain by weekday, activities, zones by activity,
// intensity, a year of days, six months of HRV and resting heart rate).
// The PDF is written here, because a page inside another browser app can't print.
// app.js hands over the days and its drawing helpers; nothing is read or saved here.
(function (root) {
  'use strict';
  const MIN = 60000, mean = (v) => (v.length ? v.reduce((a, x) => a + x, 0) / v.length : null), some = (v) => v.filter((x) => x != null);
  const pad = (n) => String(n).padStart(2, '0');
  const monthDays = (mo) => { const n = new Date(+mo.slice(0, 4), +mo.slice(5, 7), 0).getDate(); return Array.from({ length: n }, (_, i) => mo + '-' + pad(i + 1)); };
  const shift = (mo, by) => { const d = new Date(+mo.slice(0, 4), +mo.slice(5, 7) - 1 + by, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
  const monthName = (mo, o) => new Date(+mo.slice(0, 4), +mo.slice(5, 7) - 1, 15).toLocaleDateString(undefined, o || { month: 'long', year: 'numeric' });
  const wday = (key) => (new Date(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10), 12).getDay() + 6) % 7, WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const whole = (d, today) => d && d.strain != null && d.day < today && d.hrMin >= 60; // a finished day with a score, as in scores.js

  // everything the month's charts need, as plain numbers
  function monthData(all, mo, today, list) {
    const by = {}; all.forEach((d) => { by[d.day] = d; });
    const keys = list || monthDays(mo), ds = keys.map((k) => by[k] || null), types = {}, weeks = [];
    keys.forEach((k, i) => {
      if (!i || !wday(k)) weeks.push({ from: +k.slice(8), low: 0, high: 0 });
      const w = weeks[weeks.length - 1]; w.to = +k.slice(8);
      ((ds[i] && ds[i].workouts) || []).forEach((a) => {
        if (a.recovery) return;
        const n = a.type || 'Activity', t = types[n] || (types[n] = { name: n, count: 0, min: 0, strain: [], zones: [0, 0, 0, 0, 0] });
        t.count++; t.min += (a.end - a.start) / MIN || 0; if (a.strain != null) t.strain.push(a.strain);
        (a.zones || []).forEach((v, z) => { t.zones[z] += v; w[z < 3 ? 'low' : 'high'] += v; });
      });
    });
    return {
      keys, recovery: ds.map((d) => (d && d.recovery != null ? d.recovery : null)),
      asleep: ds.map((d) => (d && d.sleep && d.sleep.asleep != null ? d.sleep.asleep / 60 : null)), need: ds.map((d) => (d && d.sleep && d.sleep.asleep != null && d.need && d.need.total ? d.need.total / 60 : null)),
      strain: ds.map((d) => (d && d.strain != null ? d.strain : null)), short: ds.map((d) => !!(d && d.strain != null && !whole(d, today))),
      weekday: WD.map((_, i) => { const v = ds.filter((d, j) => wday(keys[j]) === i && whole(d, today)).map((d) => d.strain); return { v: mean(v), n: v.length }; }),
      types: Object.values(types).sort((a, b) => b.min - a.min), weeks,
      half: [5, 4, 3, 2, 1, 0].map((q) => { const m = shift(mo, -q), l = all.filter((d) => d.day.slice(0, 7) === m && d.sleep); return { mo: m, hrv: mean(some(l.map((d) => d.sleep.hrv))), rhr: mean(some(l.map((d) => d.sleep.rhr))) }; }),
    };
  }

  // the year up to this month as a square a day, a column a week
  function yearMap(all, mo, kind, c) {
    const by = {}; all.forEach((d) => { by[d.day] = d; });
    const keys = []; for (let q = 11; q >= 0; q--) keys.push(...monthDays(shift(mo, -q)));
    const off = wday(keys[0]), S = 6.2, W = Math.ceil((keys.length + off) / 7) * S; let g = '', n = 0;
    const tone = { recovery: (d) => (d.recovery == null ? null : [d.recovery >= 67 ? c.COL.good : d.recovery >= 34 ? c.COL.mid : c.COL.low, 1, d.recovery + '%']),
      strain: (d) => (d.strain == null ? null : [c.COL.strain, 0.2 + 0.8 * Math.min(1, d.strain / 18), c.n1(d.strain)]), sleep: (d) => (d.sleepPct == null ? null : [c.COL.sleep, 0.15 + 0.85 * Math.max(0, Math.min(1, (d.sleepPct - 40) / 60)), d.sleepPct + '%']) }[kind];
    keys.forEach((k, i) => { const d = by[k], t = d && tone(d), x = Math.floor((i + off) / 7) * S, y = ((i + off) % 7) * S; if (t) n++; g += '<rect x="' + x.toFixed(1) + '" y="' + (y + 9) + '" width="5.2" height="5.2" rx="1.2" fill="' + (t ? t[0] : '#fff') + '" fill-opacity="' + (t ? t[1].toFixed(2) : 0.07) + '"><title>' + c.shortDay(k) + ': ' + (t ? t[2] : 'no data') + '</title></rect>'; if (k.slice(8) === '01') g += '<text x="' + (x + 2).toFixed(1) + '" y="6" style="font-size:6px;fill:#a4abb0">' + monthName(k.slice(0, 7), { month: 'narrow' }) + '</text>'; });
    return { svg: '<svg viewBox="0 0 ' + W + ' ' + (7 * S + 9) + '" role="img" aria-label="A year of ' + kind + ', one square a day" style="width:100%;display:block">' + g + '</svg>', n };
  }

  let kind = 'recovery';
  const pick = (k) => { if (['recovery', 'sleep', 'strain'].includes(k)) kind = k; };
  function charts(c) {
    const m = monthData(c.all, c.mo, c.today), n = m.keys.length, tick = [1, 8, 15, 22, 29].filter((x) => x <= n).map((x) => [x - 1, String(x)]), L = (i) => c.shortDay(m.keys[i]), C = c.COL;
    const bars = (name, v, o) => (some(v).length ? c.chart(Object.assign({ name, type: 'bar', pts: v.map((x, i) => ({ v: x, label: L(i), tip: x == null ? '' : o.say(x, i), color: o.tone && o.tone(x, i) })), ticks: tick, lo: 0 }, o.more)) : null);
    const key = (l) => '<div class="legend">' + l.map((q) => '<i class="k" style="background:' + q[1] + '"></i>' + q[0]).join('') + '</div>', box = (t, b) => (b ? c.card(t, b) : '');
    const rec = bars('Recovery each day', m.recovery, { say: (x) => x + '%', tone: (x) => (x >= 67 ? C.good : x >= 34 ? C.mid : C.low), more: { hi: 100, grid: [0, 33, 66, 100], color: C.good } });
    const top = Math.ceil(Math.max(8, ...some(m.asleep), ...some(m.need)) + 0.5), slp = bars('Sleep each night against what you needed', m.asleep, { say: (x, i) => c.hm(x * 60) + (m.need[i] ? ' of ' + c.hm(m.need[i] * 60) + ' needed' : ''), more: { hi: top, grid: [0, top / 2, top], color: C.sleep, two: { v: m.need, color: C.teal } } });
    const str = bars('Strain each day', m.strain, { say: (x, i) => c.n1(x) + (m.short[i] ? (m.keys[i] === c.today ? ' so far' : ', under an hour recorded') : ''), tone: (x, i) => (m.short[i] ? '#4b6f86' : C.strain), more: { hi: 21, grid: [0, 7, 14, 21], color: C.strain } });
    const wk = some(m.weekday.map((q) => q.v)).length >= 3 ? c.chart({ name: 'Average strain by weekday', type: 'bar', color: C.strain, lo: 0, hi: 21, grid: [0, 7, 14, 21], values: c.n1, pts: m.weekday.map((q, i) => ({ v: q.v, label: WD[i], tip: q.v == null ? '' : c.n1(q.v) + ' over ' + q.n + (q.n === 1 ? ' day' : ' days') })), ticks: WD.map((x, i) => [i, x]) }) : null;
    const zs = (z) => z.reduce((a, b) => a + b, 0), acts = m.types.length ? m.types.map((t) => { const s = zs(t.zones); return '<div class="rpA"><div><b>' + c.esc(t.name) + '</b><span class="num">' + t.count + 'x</span><span class="num">' + c.hm(t.min) + '</span><span class="num" style="color:' + C.strain + '">' + (t.strain.length ? c.n1(mean(t.strain)) : '--') + '</span></div>' + (s ? '<div class="rpZ">' + t.zones.map((v, i) => (v ? '<i style="flex:' + v + ';background:' + c.ZCOL[i] + '"></i>' : '')).join('') + '</div>' : '') + '</div>'; }).join('') + '<p class="note" style="margin-top:10px">Times done, total time and average strain. The bar is time in heart rate zones.</p>' + key(c.ZCOL.map((q, i) => ['Z' + (i + 1), q])) : null;
    const wt = Math.max(...m.weeks.map((w) => w.low + w.high)), ints = wt > 0 ? c.chart({ name: 'Minutes in zones 1 to 3 and 4 to 5, week by week', type: 'bar', color: c.ZCOL[1], lo: 0, hi: Math.ceil(wt / 60) * 60, pts: m.weeks.map((w) => ({ v: w.low + w.high, label: 'From the ' + w.from, tip: c.n0(w.low) + ' min easier, ' + c.n0(w.high) + ' min hard', parts: [[w.low, c.ZCOL[1]], [w.high, c.ZCOL[3]]] })), ticks: m.weeks.map((w, i) => [i, w.from + '-' + w.to]) }) + key([['Zones 1-3', c.ZCOL[1]], ['Zones 4-5', c.ZCOL[3]]]) : null;
    const six = (k, name, unit) => (some(m.half.map((q) => q[k])).length >= 2 ? c.chart({ name, type: 'line', color: C.line, flat: true, h: 120, values: c.n0, pts: m.half.map((q) => ({ v: q[k], label: monthName(q.mo), tip: q[k] == null ? '' : c.n0(q[k]) + ' ' + unit })), ticks: m.half.map((q, i) => [i, monthName(q.mo, { month: 'short' })]) }) : null);
    const y = yearMap(c.all, c.mo, kind, c), seg = '<div class="seg rpS">' + [['recovery', 'Recovery'], ['sleep', 'Sleep'], ['strain', 'Strain']].map((q) => '<button data-year="' + q[0] + '" aria-pressed="' + (q[0] === kind) + '">' + q[1] + '</button>').join('') + '</div>';
    return { recovery: box('Recovery each day', rec), sleep: box('Sleep against need', slp && slp + key([['Hours asleep', C.sleep], ['Needed', C.teal]])), strain: box('Strain each day', str && str + (m.short.some(Boolean) ? key([['Finished day', C.strain], ['Not in the average', '#4b6f86']]) : '')) + box('Strain by weekday', wk),
      acts: box('Activities', acts) + box('Easier and hard time each week', ints), year: c.card('A year of days', seg + y.svg + '<p class="note" style="margin-top:10px">' + y.n + (y.n === 1 ? ' day' : ' days') + ' with a score. Darker or empty squares are lower or missing.</p>'), half: box('Heart rate variability, six months', six('hrv', 'Average heart rate variability by month', 'ms')) + box('Resting heart rate, six months', six('rhr', 'Average resting heart rate by month', 'bpm')) };
  }

  // ---------- PDF ----------
  // A4 pages with the built-in Helvetica, lines and boxes: small, sharp, and the text can be searched.
  const WID = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
  const CODE = { '\u2212': 0x96, '\u2013': 0x96, '\u2019': 0x92, '\u2018': 0x91, '\u2082': 0x32, '\u202f': 0x20, '\u00a0': 0x20 };
  const bytes = (s) => Array.from(String(s)).map((ch) => { const c = ch.charCodeAt(0); return c >= 32 && c < 127 ? c : CODE[ch] || (ch.length === 1 && c >= 0xa1 && c <= 0xff ? c : 0x3f); });
  const widthOf = (s, z) => bytes(s).reduce((a, c) => a + (c >= 32 && c < 127 ? WID[c - 32] : 556), 0) * z / 1000;
  const rgb = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
  const N = (x) => String(Math.round(x * 100) / 100);
  // doc: { title, sub, foot, items: [{ h } | { p } | { table: [[..]], w: [..] } | { bars: [..], hi, color, colors?, line?, labels, h2 }] }
  function pdf(doc) {
    const W = 595, H = 842, M = 48, pages = []; let o, y;
    const text = (s, x, yy, z, o2) => { const q = o2 || {}, at = q.right ? x - widthOf(s, z) : q.mid ? x - widthOf(s, z) / 2 : x; o.push('BT /' + (q.bold ? 'B' : 'F') + ' ' + z + ' Tf ' + rgb(q.color || '#1c2226') + ' rg ' + N(at) + ' ' + N(H - yy) + ' Td <' + bytes(s).map((c) => c.toString(16).padStart(2, '0')).join('') + '> Tj ET'); };
    const rect = (x, yy, w, h, c) => o.push(rgb(c) + ' rg ' + N(x) + ' ' + N(H - yy - h) + ' ' + N(w) + ' ' + N(h) + ' re f'), rule = (x1, y1, x2, y2, c, w) => o.push(rgb(c) + ' RG ' + (w || 0.5) + ' w ' + N(x1) + ' ' + N(H - y1) + ' m ' + N(x2) + ' ' + N(H - y2) + ' l S');
    const page = () => { o = []; pages.push(o); y = M; }, room = (h) => { if (y + h > H - 60) page(); };
    const lines = (s, z, w) => { const l = ['']; String(s).split(' ').forEach((q) => { const t = l[l.length - 1] ? l[l.length - 1] + ' ' + q : q; if (widthOf(t, z) > w && l[l.length - 1]) l.push(q); else l[l.length - 1] = t; }); return l; };
    page(); text(doc.title, M, y + 16, 22, { bold: true }); y += 34; text(doc.sub, M, y, 10, { color: '#5b666d' }); y += 12; rule(M, y, W - M, y, '#c9d0d4'); y += 8;
    const tall = (q) => (q.table ? 40 : q.bars ? 130 : 14);
    doc.items.forEach((q, i) => {
      if (q.h) { room(44 + (doc.items[i + 1] ? tall(doc.items[i + 1]) : 0)); y += i && doc.items[i - 1].table ? 32 : 22; text(q.h, M, y, 13, { bold: true }); y += 8; }
      if (q.p) lines(q.p, 9.5, W - 2 * M).forEach((s) => { room(14); y += 13; text(s, M, y, 9.5, { color: q.color || '#5b666d' }); });
      if (q.table) q.table.forEach((r, k) => { room(18); y += 16; let x = M; r.forEach((s, j) => { const w = q.w[j] * (W - 2 * M); text(s, j ? x + w - 4 : x, y, 9.5, { bold: !k, right: !!j, color: k ? '#1c2226' : '#5b666d' }); x += w; }); rule(M, y + 5, W - M, y + 5, '#e3e7ea'); });
      if (q.bars) {
        room(130); const x0 = M + 24, x1 = W - M, h = 96, t = y + 12, n = q.bars.length, sx = (k) => x0 + ((x1 - x0) * (k + 0.5)) / n, sy = (v) => t + h * (1 - (Math.min(q.hi, Math.max(q.lo || 0, v)) - (q.lo || 0)) / (q.hi - (q.lo || 0)));
        [q.lo || 0, (q.hi + (q.lo || 0)) / 2, q.hi].forEach((v) => { rule(x0, sy(v), x1, sy(v), '#e3e7ea'); text(String(Math.round(v * 10) / 10), x0 - 5, sy(v) + 3, 8, { right: true, color: '#5b666d' }); });
        const w = Math.min(28, ((x1 - x0) / n) * 0.7), path = (v, c) => { let on = false; const s = []; v.forEach((z, k) => { if (z == null) { on = false; return; } s.push(N(sx(k)) + ' ' + N(H - sy(z)) + (on ? ' l' : ' m')); on = true; }); if (s.length) o.push(rgb(c) + ' RG 1.4 w ' + s.join(' ') + ' S'); };
        if (q.type === 'line') { path(q.bars, q.color); q.bars.forEach((v, k) => { if (v != null) rect(sx(k) - 1.5, sy(v) - 1.5, 3, 3, q.color); }); } else q.bars.forEach((v, k) => { if (v != null) rect(sx(k) - w / 2, sy(v), w, Math.max(0.8, t + h - sy(v)), (q.colors && q.colors[k]) || q.color); });
        if (q.line) path(q.line, '#1c2226');
        (q.labels || []).forEach((l) => text(l[1], sx(l[0]), t + h + 12, 8, { mid: true, color: '#5b666d' })); y = t + h + 16;
      }
    });
    pages.forEach((p, i) => { o = p; text(doc.foot, M, H - 30, 8, { color: '#7b868c' }); text((i + 1) + ' / ' + pages.length, W - M, H - 30, 8, { right: true, color: '#7b868c' }); });
    const n = pages.length, obj = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count ' + n + ' /Kids [' + pages.map((_, i) => 5 + 2 * i + ' 0 R').join(' ') + '] >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
    pages.forEach((p, i) => { const s = p.join('\n'); obj.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /Font << /F 3 0 R /B 4 0 R >> >> /Contents ' + (6 + 2 * i) + ' 0 R >>', '<< /Length ' + s.length + ' >>\nstream\n' + s + '\nendstream'); });
    let out = '%PDF-1.4\n'; const at = obj.map((s, i) => { const p = out.length; out += i + 1 + ' 0 obj\n' + s + '\nendobj\n'; return p; }), x = out.length;
    out += 'xref\n0 ' + (obj.length + 1) + '\n0000000000 65535 f \n' + at.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<< /Size ' + (obj.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + x + '\n%%EOF\n';
    return Uint8Array.from(out, (ch) => ch.charCodeAt(0));
  }
  const INK = { good: '#12a150', mid: '#d99a00', low: '#d42a2a', strain: '#0b7fc4', sleep: '#7189a8' };
  const dayTicks = (keys) => keys.map((k, i) => [i, String(+k.slice(8))]).filter((q, i) => i % 7 === 0);
  function weekDoc(c, rows) {
    const keys = [6, 5, 4, 3, 2, 1, 0].map((q) => c.S.addDays(c.today, -q));
    return Object.assign(monthDoc(c, rows, keys), { title: 'Weekly report', sub: c.shortDay(keys[0]) + ' to ' + c.shortDay(c.today) + c.tag });
  }
  // week: the seven days of a weekly report, else the whole month
  function monthDoc(c, rows, week) {
    const m = monthData(c.all, c.mo, c.today, week), items = [{ h: 'Averages' }, { table: [week ? ['', 'Last 7 days', '7 days before'] : ['', 'This month', 'Month before']].concat(rows), w: [0.5, 0.25, 0.25] }], has = (v) => some(v).length, lab = week ? week.map((k, i) => [i, WD[wday(k)] + ' ' + +k.slice(8)]) : dayTicks(m.keys);
    if (has(m.recovery)) items.push({ h: 'Recovery each day, %' }, { bars: m.recovery, hi: 100, color: INK.good, colors: m.recovery.map((x) => (x == null ? null : x >= 67 ? INK.good : x >= 34 ? INK.mid : INK.low)), labels: lab });
    if (has(m.asleep)) items.push({ h: 'Hours asleep each night, with the sleep needed as a line' }, { bars: m.asleep, hi: Math.ceil(Math.max(8, ...some(m.asleep), ...some(m.need))), color: INK.sleep, line: m.need, labels: lab });
    if (has(m.strain)) items.push({ h: 'Strain each day, 0 to 21' }, { bars: m.strain, hi: 21, color: INK.strain, colors: m.short.map((s) => (s ? '#9cc3da' : INK.strain)), labels: lab }); if (m.short.some(Boolean)) items.push({ p: 'Lighter bars: today so far, or under an hour recorded.' });
    if (m.types.length) items.push({ h: 'Activities' }, { table: [['', 'Times', 'Total time', 'Average strain']].concat(m.types.slice(0, 20).map((t) => [t.name, String(t.count), c.hm(t.min), t.strain.length ? c.n1(mean(t.strain)) : '--'])), w: [0.4, 0.2, 0.2, 0.2] });
    if (!week) [['hrv', 'Heart rate variability by month, ms'], ['rhr', 'Resting heart rate by month, bpm']].forEach(([k, h]) => { const v = m.half.map((q) => q[k]), s = some(v); if (s.length >= 2) items.push({ h }, { type: 'line', bars: v, lo: Math.floor((Math.min(...s) - 3) / 5) * 5, hi: Math.ceil((Math.max(...s) + 3) / 5) * 5, color: INK.strain, labels: m.half.map((q, i) => [i, monthName(q.mo, { month: 'short' })]) }); });
    return { title: 'Monthly report', sub: monthName(c.mo) + c.tag, foot: c.foot, items };
  }
  // days: the last 180, rows: the table app.js already shows
  function healthDoc(c, rows, days30) {
    const items = [{ h: 'Averages, with the lowest and highest day' }, { table: [['', '30 days', 'Range', '180 days', 'Range']].concat(rows.map((r) => [r[0], r[1][0], r[1][1], r[2][0], r[2][1]])), w: [0.36, 0.13, 0.19, 0.13, 0.19] }], lab = days30.map((d, i) => [i, c.shortDay(d.day)]).filter((_, i) => i % 7 === 0);
    [['rhr', 'Resting heart rate, last 30 days, bpm'], ['hrv', 'Heart rate variability, last 30 days, ms'], ['resp', 'Breaths a minute asleep, last 30 days'], ['spo2', 'Blood oxygen asleep, last 30 days, % (estimate)']].forEach(([k, h]) => { const v = days30.map((d) => (d.sleep && d.sleep[k] != null ? d.sleep[k] : null)), s = some(v); if (s.length >= 2) items.push({ h }, { type: 'line', bars: v, lo: k === 'spo2' ? 88 : Math.floor(Math.min(...s) - 2), hi: k === 'spo2' ? 100 : Math.ceil(Math.max(...s) + 2), color: INK.strain, labels: lab }); });
    const sl = days30.map((d) => (d.sleep && d.sleep.asleep != null ? d.sleep.asleep / 60 : null)); if (some(sl).length >= 2) items.push({ h: 'Hours asleep, last 30 nights' }, { bars: sl, hi: Math.ceil(Math.max(8, ...some(sl))), color: INK.sleep, labels: lab });
    items.push({ h: 'About these numbers' }, { p: 'Worked out from a wrist band by an app its owner made, not by a medical device. Heart rate variability is RMSSD, and resting heart rate is the calm part of sleep. Strain and steps count every finished day, also when the band was worn for only part of it.' + (c.foreign ? ' Some days come from an import of WHOOP\'s own data export.' : '') });
    return { title: 'Health report', sub: c.date + c.tag, foot: c.foot, items };
  }
  const api = { charts, pick, pdf, monthDoc, weekDoc, healthDoc, monthData, widthOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.StrapReport = api;
})(typeof window !== 'undefined' ? window : this);
