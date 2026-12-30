// An invented WHOOP export for the tests. Every value is made up.
const zlib = require('zlib');
// A zip as WHOOP's email gives it: deflated entries in a folder.
function zip(files, deflate = true) {
  const crcT = Array.from({ length: 256 }, (_, k) => { let c = k; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const locals = [], centrals = []; let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), data = deflate ? zlib.deflateRawSync(raw) : raw, nm = Buffer.from(name);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(deflate ? 8 : 0, 8);
    h.writeUInt32LE(crc(raw), 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nm.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(deflate ? 8 : 0, 10);
    c.writeUInt32LE(crc(raw), 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42);
    locals.push(h, nm, data); centrals.push(c, nm); off += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(centrals), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0);
  e.writeUInt16LE(centrals.length / 2, 8); e.writeUInt16LE(centrals.length / 2, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, e]));
}

const SLEEPH = 'Sleep onset,Wake onset,Sleep performance %,Respiratory rate (rpm),Asleep duration (min),In bed duration (min),Light sleep duration (min),Deep (SWS) duration (min),REM duration (min),Awake duration (min),Sleep need (min),Sleep debt (min),Sleep efficiency %,Sleep consistency %';
const CYC = '\ufeffCycle start time,Cycle end time,Cycle timezone,Recovery score %,Resting heart rate (bpm),Heart rate variability (ms),Skin temp (celsius),Blood oxygen %,Day Strain,Energy burned (cal),Max HR (bpm),Average HR (bpm),' + SLEEPH + '\r\n' +
  '2026-11-02 23:10:00,2026-11-03 22:40:00,UTC+05:30,71,52,64,33.4,96.2,11.8,2410,171,68,2026-11-02 23:10:00,2026-11-03 06:55:00,88,15.2,410,465,220,95,95,55,470,20,88,79\r\n' +
  '2026-11-03 22:40:00,,UTC+05:30,,,,,,4.2,800,120,64,2026-11-03 22:40:00,2026-11-04 06:20:00,,,,,,,,,,,,\r\n' +
  // Travel: the same kind of row in another zone.
  '2026-11-10 00:30:00,2026-11-11 00:05:00,UTC-05:00,40,58,41,,,15.1,3100,182,77,2026-11-10 00:30:00,2026-11-10 07:10:00,70,15.9,360,400,200,70,90,40,500,60,90,60\r\n';
const SLP = 'Cycle start time,Cycle end time,Cycle timezone,' + SLEEPH + ',Nap\n' +
  '2026-11-02 23:10:00,2026-11-03 22:40:00,UTC+05:30,2026-11-02 23:10:00,2026-11-03 06:55:00,88,15.2,410,465,220,95,95,55,470,20,88,79,false\n' +
  '2026-11-02 23:10:00,2026-11-03 22:40:00,UTC+05:30,2026-11-03 14:00:00,2026-11-03 14:35:00,,,30,35,20,5,5,5,,,86,,true\n';
const WKO = 'Cycle start time,Cycle end time,Cycle timezone,Workout start time,Workout end time,Duration (min),Activity name,Activity Strain,Energy burned (cal),Max HR (bpm),Average HR (bpm),HR Zone 1 %,HR Zone 2 %,HR Zone 3 %,HR Zone 4 %,HR Zone 5 %,GPS enabled\n' +
  '2026-11-02 23:10:00,2026-11-03 22:40:00,UTC+05:30,2026-11-03 18:00:00,2026-11-03 18:45:00,45,Running,12.4,520,171,148,5,15,40,30,10,true\n';
const JRN = 'Cycle start time,Cycle end time,Cycle timezone,Question text,Answered yes,Notes\n' +
  '2026-11-02 23:10:00,2026-11-03 22:40:00,UTC+05:30,Have any alcoholic drinks?,false,\n' +
  '2026-11-02 23:10:00,2026-11-03 22:40:00,UTC+05:30,Read (non-screened device) while in bed?,true,"a book, with ""quotes"""\n';
const EXPORT = { 'my_whoop_data/physiological_cycles.csv': CYC, 'my_whoop_data/sleeps.csv': SLP, 'my_whoop_data/workouts.csv': WKO, 'my_whoop_data/journal_entries.csv': JRN, '__MACOSX/._sleeps.csv': 'x' };


// The same export moved so that its first morning is `day` (YYYY-MM-DD).
function shifted(day) {
  const ms = Date.UTC(+day.slice(0, 4), day.slice(5, 7) - 1, +day.slice(8, 10)) - Date.UTC(2026, 10, 3), move = (txt) => txt.replace(/(\d{4})-(\d\d)-(\d\d)( \d\d:\d\d:\d\d)/g, (m, y, mo, d, rest) => new Date(Date.UTC(+y, mo - 1, +d) + ms).toISOString().slice(0, 10) + rest);
  const out = {}; for (const [k, v] of Object.entries(EXPORT)) out[k] = move(v); return out;
}
// An invented snapshot of WHOOP's own totals and records (src/whoop.js).
const SNAPSHOT = { kind: 'snapshot', key: '2026-11-20', source: 'invented',
  allTime: { bestSleep: 91, peakRecovery: 96, maxStrain: 19.4, streaks: { sleep70: 12, green: 3, strain10: 4 }, lowestRhr: 47, highestRhr: 79, lowestHrv: 30, highestHrv: 140, maxHr: 188, longestSleepMin: 540, lowestRecovery: 4,
    activities: { total: 15, list: [['Running', 9, 11.1], ['Cold Shower', 6, null]] } },
  year: { year: 2026, level: 7, recoveries: 120, dayStreak: 90, bestSleep: [91, 'Mar 3'], maxStrain: [19.4, 'Jun 1'], longestSleepMin: [541, 'Feb 2'], topActivity: ['Running', 9],
    sleep: { peak100: 1, perform85: 20, getBy70: 80, under70: 19, mostSleepDay: 'Sunday', totalAsleepH: 800, totalAsleepHLastYear: 300 },
    recovery: { green: 50, yellow: 60, red: 10, bestMonth: 'Mar', bestMonthLastYear: 'Apr', highestHrv: 140, highestHrvLastYear: 120 },
    strain: { zoneMin: [3000, 1500, 700, 200, 50], avgDayStrain: 11.2, avgDayStrainLastYear: 10.9, volumeLoadKg: 50000 } },
  health: { whoopAge: 33.3, yearsYounger: 1.5, paceOfAging: 0.8, contributors: [['Steps', -0.5, 0.1], ['Hours of Sleep', 0.2, 0.3]], contributorsTotal: [-1.5, 0.4] } };
module.exports = { zip, EXPORT, CYC, shifted, SNAPSHOT };
