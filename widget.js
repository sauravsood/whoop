// Strap widget for the free app Scriptable. Paste it there as a new script, then add a
// Scriptable widget to the Home Screen and pick the script. The key only reads your daily scores.
const KEY = 'PASTE-KEY', SITE = 'https://whoop.sauravsood.com';

const fm = FileManager.local(), file = fm.joinPath(fm.documentsDirectory(), 'strap-days.json');
let days = null, old = false;
try {
  const r = new Request(SITE + '/api/summary?days=2');
  r.headers = { Authorization: 'Bearer ' + KEY }; r.timeoutInterval = 15;
  const j = await r.loadJSON();
  if (!Array.isArray(j.days)) throw new Error(j.error || 'no data');
  days = j.days; fm.writeString(file, JSON.stringify(days));
} catch (e) { old = true; if (fm.fileExists(file)) days = JSON.parse(fm.readString(file)); }

const w = new ListWidget(); w.backgroundColor = new Color('#101518'); w.url = SITE + '/home/'; w.setPadding(12, 12, 12, 12);
const text = (s, t, size, color, bold) => { const x = s.addText(String(t)); x.font = bold ? Font.boldSystemFont(size) : Font.mediumSystemFont(size); x.textColor = new Color(color); x.lineLimit = 1; x.minimumScaleFactor = 0.6; return x; };
const d = days && days[0], y = days && days[1];
if (!d) text(w, old ? 'No connection' : 'No days yet', 13, '#9aa3a9');
else {
  // Early in the day the newest day may not hold a night yet.
  const n = d.sleepPct != null || d.recovery != null ? d : y || d;
  const rec = n.recovery, col = rec == null ? '#8d969b' : rec >= 67 ? '#16ec06' : rec >= 34 ? '#ffde00' : '#ff0026';
  const row = (name, v, c) => { const s = w.addStack(); s.centerAlignContent(); text(s, name, 11, '#9aa3a9'); s.addSpacer(); text(s, v == null ? '--' : v, 20, c, true); w.addSpacer(3); };
  row('RECOVERY', rec == null ? null : rec + '%', col);
  row('SLEEP', n.sleepPct == null ? null : n.sleepPct + '%', '#7ba1bb');
  row('STRAIN', d.strain == null ? null : d.strain.toFixed(1), '#0093e7');
  w.addSpacer();
  text(w, (old ? 'Offline, from ' : 'Synced ') + new Date(d.updated).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' }), 9, '#6c757b');
}
w.refreshAfterDate = new Date(Date.now() + 30 * 60000);
if (config.runsInWidget) Script.setWidget(w); else await w.presentSmall();
Script.complete();
