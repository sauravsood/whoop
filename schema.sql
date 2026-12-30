-- D1 schema for whoop.sauravsood.com (database name: whoop, binding: DB)
CREATE TABLE IF NOT EXISTS sessions (
  id          INTEGER PRIMARY KEY,   -- session start in ms, set by the phone
  start_ms    INTEGER NOT NULL,
  end_ms      INTEGER NOT NULL,
  source      TEXT NOT NULL,         -- 'band' or 'demo'
  serial      TEXT,
  firmware    TEXT,
  updated_ms  INTEGER NOT NULL
);
-- Samples arrive in chunks (one row per upload) to stay far inside D1's free
-- write quota. (session_id, hr_from, rr_from) makes a retried upload a no-op.
CREATE TABLE IF NOT EXISTS chunks (
  session_id  INTEGER NOT NULL REFERENCES sessions(id),
  hr_from     INTEGER NOT NULL,      -- index of the first hr sample in the session
  rr_from     INTEGER NOT NULL,
  t_first     INTEGER,
  t_last      INTEGER,
  hr_count    INTEGER NOT NULL,
  rr_count    INTEGER NOT NULL,
  hr          TEXT NOT NULL,         -- JSON [[t_ms, bpm], ...]
  rr          TEXT NOT NULL,         -- JSON [[t_ms, rr_ms, adjacent 0|1], ...]
  received_ms INTEGER NOT NULL,
  PRIMARY KEY (session_id, hr_from, rr_from)
);
CREATE INDEX IF NOT EXISTS chunks_time ON chunks (t_first);
-- Records the band stored by itself, exactly as it sent them (one per second).
-- One row holds up to an hour of equal-length records: transposed column by
-- column and gzipped (enc 'col+gz'), see pack() in src/store.js. Keeping the raw
-- bytes means fields we learn to read later can still be decoded.
CREATE TABLE IF NOT EXISTS band_records (
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  id          TEXT NOT NULL UNIQUE,  -- set by the phone; a retried upload is a no-op
  serial      TEXT,
  t_first     INTEGER NOT NULL,      -- unix seconds
  t_last      INTEGER NOT NULL,
  n           INTEGER NOT NULL,      -- number of records
  rec_len     INTEGER NOT NULL,      -- bytes per record
  enc         TEXT NOT NULL,
  data        BLOB NOT NULL,
  received_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS band_records_time ON band_records (t_last);
-- One row per attempt to sync the band's stored history.
CREATE TABLE IF NOT EXISTS history_checks (
  t_ms        INTEGER PRIMARY KEY,
  serial      TEXT,
  firmware    TEXT,
  records     INTEGER,
  used        INTEGER,               -- size of the backlog the band reported
  status      TEXT                   -- complete, withheld, dropped, ...
);
-- Journal answers, one row per day.
CREATE TABLE IF NOT EXISTS journal (
  day         TEXT PRIMARY KEY,      -- YYYY-MM-DD
  answers     TEXT NOT NULL,         -- JSON
  updated_ms  INTEGER NOT NULL
);
-- Connection logs, for finding out why a band would not connect.
CREATE TABLE IF NOT EXISTS diagnostics (
  t_ms        INTEGER PRIMARY KEY,
  version     TEXT,
  text        TEXT NOT NULL
);
-- WHOOP's own data export, imported on the phone (src/whoop.js). WHOOP's values,
-- never mixed with what the band recorded. functions/api/whoop.js also creates it.
CREATE TABLE IF NOT EXISTS whoop_rows (
  kind        TEXT NOT NULL,         -- cycle, sleep, workout, journal
  key         TEXT NOT NULL,         -- start time in ms (journal: cycle start | question)
  day         TEXT NOT NULL,         -- YYYY-MM-DD, the morning it belongs to
  data        TEXT NOT NULL,         -- JSON
  updated_ms  INTEGER NOT NULL,
  PRIMARY KEY (kind, key)
);
-- One short summary per day, as the app worked it out: for widgets, Apple Health and notifications.
CREATE TABLE IF NOT EXISTS daily (day TEXT PRIMARY KEY, data TEXT NOT NULL, updated_ms INTEGER NOT NULL);
-- Small values: what Apple Health already has, which notification was sent, the push key pair.
CREATE TABLE IF NOT EXISTS outside (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_ms INTEGER NOT NULL);

-- Full GPS routes (every point) for the Strava file; the journal keeps a thinner copy.
-- Made by functions/api/routes.js when first needed. Main key only.
CREATE TABLE IF NOT EXISTS routes (start INTEGER PRIMARY KEY, day TEXT NOT NULL, data TEXT NOT NULL, updated_ms INTEGER NOT NULL);
