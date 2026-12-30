# Importing WHOOP's own data export

More > WHOOP history takes the zip from WHOOP's export email (or its CSV files) and keeps WHOOP's
numbers on the phone and in the cloud, apart from what this app works out. They show on that page
(month by month, latest days, and WHOOP next to this app for days both scored) and as a "WHOOP said"
card on the Recovery, Strain and Sleep pages. They are never fed into this app's own scores.

No real export is in this repository. Tests use invented files (`test/whoop-fixture.js`).

## The export, as far as public sources describe it

Not yet checked against a real export from this account; the reader is lenient on purpose.

- Asked for in the WHOOP app: More > App Settings > Data Export. WHOOP emails a download link
  ("Your WHOOP Export is Ready"). Sources disagree on timing (minutes to 24 hours); the link expires.
- A zip of four CSV files: `physiological_cycles.csv`, `sleeps.csv`, `workouts.csv`, `journal_entries.csv`.
- Accounts in other languages get translated headers (reported for Spanish); the reader matches
  English headers without case, accents or spacing, then falls back to file names.
- Times are local wall-clock `YYYY-MM-DD HH:MM:SS`; each row names its zone in `Cycle timezone`, such
  as `UTC+05:30`. Durations are minutes, temperatures Celsius, energy in kilocalories ("cal").
  Yes/no columns are `true`/`false`.
- A cycle runs from falling asleep to falling asleep. This app files a cycle, its sleeps and workouts
  under the morning the sleep ends (the wake-up date), and journal answers under their cycle's day.
- Columns (by file):
  - cycles: Cycle start time, Cycle end time, Cycle timezone, Recovery score %, Resting heart rate (bpm),
    Heart rate variability (ms), Skin temp (celsius), Blood oxygen %, Day Strain, Energy burned (cal),
    Max HR (bpm), Average HR (bpm), and the sleep columns below.
  - sleep columns: Sleep onset, Wake onset, Sleep performance %, Respiratory rate (rpm), Asleep duration (min),
    In bed duration (min), Light sleep duration (min), Deep (SWS) duration (min), REM duration (min),
    Awake duration (min), Sleep need (min), Sleep debt (min), Sleep efficiency %, Sleep consistency %.
  - sleeps: the cycle columns, the sleep columns, Nap.
  - workouts: the cycle columns, Workout start time, Workout end time, Duration (min), Activity name,
    Activity Strain, Energy burned (cal), Max HR (bpm), Average HR (bpm), HR Zone 1 % to HR Zone 5 %,
    GPS enabled, and for GPS activities Distance (meters), Altitude gain (meters), Altitude change (meters).
  - journal: the cycle columns, Question text, Answered yes, Notes.
- Reported as missing from the export: steps, stress, VO2 max, recovery activities, Strength Trainer
  sessions, and heart rate within activities.

Sources: WHOOP's [data export announcement](https://www.whoop.com/thelocker/access-your-whoop-data-with-new-integrations-data-export-options/),
WHOOP's developer docs on [cycles](https://developer.whoop.com/docs/developing/user-data/cycle), and
open-source readers of the export (for example `vchatela-org/tributary`, `Stebandido77/whoop-lab`,
`tanarchytan/whoop-dataset`, `scandolo/openwhoop`). Facts only; no code was copied.

## Snapshots of WHOOP's totals

Totals and records that the export doesn't hold (all-time peaks and streaks, the activity summary,
the year in review, Healthspan) can be kept as one `snapshot` row: a JSON object
`{ kind: 'snapshot', key: 'YYYY-MM-DD', allTime, year, health }` as WHOOP's app showed them on that
date. It is shown as given on More > WHOOP history and never mixed with daily values.
`window.StrapWhoop.snapshot()` returns the newest. Field names: see the invented one in
`test/whoop-fixture.js`. Real ones are never committed.

## How it is kept

- Phone: IndexedDB database `strap-whoop`, one value keyed `kind:key`. A row's key is its start time
  in ms (journal: cycle start and question), so importing the same export again changes nothing, and a
  newer export updates rows WHOOP has re-scored.
- Cloud: `whoop_rows` in D1 through `POST/GET /api/whoop` (same access key as the rest). The phone
  uploads rows the cloud doesn't have yet, and a new phone gets them back.
- A file is read in full before anything is stored; a broken file changes nothing. Skipped rows are
  counted, and no cell value ever appears in a message.

Tests: `node test/whoop.test.js`, `node --no-warnings test/api.test.mjs`, `node test/ui-whoop.js`.
