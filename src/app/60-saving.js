  // ---------- journal saving ----------
  function answer(key, id, value) {
    const j = journal[key] || { answers: {} };
    if (value === undefined) delete j.answers[id]; else j.answers[id] = value;
    j.updated = Date.now(); j.synced = false; journal[key] = j;
    if (!write(JOURNAL, journal)) alertBar('Phone storage is full, so this wasn\'t saved.');
    clearTimeout(answer.t); answer.t = setTimeout(syncJournal, 3000);
  }
  function alertBar(t) { const m = $('msg'); m.className = 'msg show warn now'; m.textContent = t; }
  async function syncJournal() {
    let key = ''; try { key = localStorage.getItem('strap.cloud.key') || ''; } catch (e) {}
    if (!key || sample || location.protocol !== 'https:') return;
    for (const day of Object.keys(journal)) {
      const j = journal[day]; if (j.synced) continue;
      const sent = j.updated;
      try {
        const r = await fetch('/api/sync', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: JSON.stringify({ journal: { day, answers: j.answers, updated: sent } }) });
        if (r.status === 400 || r.status === 413) { // refused, e.g. too big: keep it here, say so once, go on with the other days
          if (!syncJournal.told) { syncJournal.told = true; alertBar('The journal for ' + dateOf(day, { day: 'numeric', month: 'short' }) + ' wasn\'t accepted by the cloud copy (' + r.status + '). It is kept on this phone and will be tried again.'); }
          continue;
        }
        if (!r.ok) return; // tried again later
        if (j.updated === sent) { j.synced = true; write(JOURNAL, journal); }
      } catch (e) { return; }
    }
  }

  // ---------- settings copy ----------
  // Each setting carries the time it was changed, and the newest wins. A phone that has never been in touch
  // with the cloud copy fills its gaps from there first, so a cleared phone can't overwrite it with blanks.
  const COPY = 'strap.settings.sent.v1';
  const cloudKey = () => { try { return localStorage.getItem('strap.cloud.key') || ''; } catch (e) { return ''; } };
  const raw = (k) => { try { const s = localStorage.getItem(k); return s == null ? null : JSON.parse(s); } catch (e) { return null; } };
  function changed(k) {
    const m = raw(COPY) || { at: {} }; m.at[k] = Date.now();
    try { localStorage.setItem(COPY, JSON.stringify(m)); } catch (e) {}
    clearTimeout(changed.t); changed.t = setTimeout(syncSettings, 3000);
  }
  const plainObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const typing = () => /^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement || {}).tagName || '');
  async function syncSettings() {
    const key = cloudKey(); if (!key || sample || location.protocol !== 'https:' || syncSettings.on) return;
    syncSettings.on = true;
    const head = { 'content-type': 'application/json', authorization: 'Bearer ' + key };
    try {
      const r = await fetch('/api/settings', { headers: head }); if (!r.ok) return;
      const cloud = (await r.json()).settings || {};
      if (typing()) { clearTimeout(changed.t); changed.t = setTimeout(syncSettings, 15000); return; } // don't change a form while it is filled in
      const m = raw(COPY) || { at: {} }, first = !m.met, send = {}; let got = false, redo = false;
      COPIED.forEach((k) => {
        const c = cloud[k], mine = raw(k); let v = mine, at = mine == null ? 0 : m.at[k] || 1;
        if (c && c.v != null) {
          if (mine == null) { v = c.v; at = c.at; }
          else if (first && plainObj(mine) && plainObj(c.v)) { v = Object.assign({}, c.v); Object.keys(mine).forEach((f) => { if (mine[f] != null && mine[f] !== '') v[f] = mine[f]; }); at = Date.now(); }
          else if (first && k === ITEMS && Array.isArray(mine) && Array.isArray(c.v)) { v = c.v.concat(mine.filter((x) => !c.v.some((y) => y[0] === x[0]))); at = Date.now(); }
          else if (c.at > at) { v = c.v; at = c.at; }
          if (JSON.stringify(v) === JSON.stringify(c.v)) at = c.at;
        }
        if (v == null) return;
        if (JSON.stringify(v) !== JSON.stringify(mine)) { localStorage.setItem(k, JSON.stringify(v)); got = true; if (k === PROFILE) { profile = v; redo = true; } }
        m.at[k] = at;
        if (!c || c.at !== at) send[k] = { v, at };
      });
      m.met = true; localStorage.setItem(COPY, JSON.stringify(m));
      if (got) render(); if (redo) refresh();
      if (Object.keys(send).length) await fetch('/api/settings', { method: 'POST', headers: head, body: JSON.stringify({ settings: send }) }); // if this fails, the next round finds the same difference
    } catch (e) { /* offline or full: tried again later */ } finally { syncSettings.on = false; }
  }

  // A new or wiped phone gets the journal back from the cloud copy.
  async function loadJournal() {
    let key = ''; try { key = localStorage.getItem('strap.cloud.key') || ''; } catch (e) {}
    if (!key || location.protocol !== 'https:') return;
    try {
      const r = await fetch('/api/journal', { headers: { authorization: 'Bearer ' + key } });
      if (!r.ok) return;
      const redo = [];
      ((await r.json()).journal || []).forEach((x) => {
        if (!/^\d{4}-\d\d-\d\d$/.test(x.day) || !x.answers || (journal[x.day] && journal[x.day].updated >= x.updated)) return;
        journal[x.day] = { answers: x.answers, updated: x.updated, synced: true }; redo.push(x.day);
      });
      if (redo.length) { write(JOURNAL, journal); refresh(redo); }
    } catch (e) { /* offline: the phone's copy is used */ }
  }

