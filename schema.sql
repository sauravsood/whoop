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
CREATE TABLE IF NOT EXISTS history_checks (
  t_ms        INTEGER PRIMARY KEY,
  serial      TEXT,
  firmware    TEXT,
  records     INTEGER,
  used        INTEGER,
  status      TEXT
);
-- Connection logs, for finding out why a band would not connect.
CREATE TABLE IF NOT EXISTS diagnostics (
  t_ms        INTEGER PRIMARY KEY,
  version     TEXT,
  text        TEXT NOT NULL
);
