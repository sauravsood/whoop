# Strap: live heart rate for WHOOP bands, in a web page

Open **https://whoop.sauravsood.com** in the free [Bluefy](https://apps.apple.com/app/id1492822055) browser on iPhone (Safari has no Web Bluetooth), tap **Connect band**, and pick your band.

What it does:
- Live heart rate and beat-to-beat (R-R) intervals, with HRV (RMSSD) over the last 2 minutes.
- Reads firmware, battery and serial from the band itself.
- Records a session while connected and keeps it on the phone (localStorage). Export as CSV.
- "Sync stored history" fetches what the band recorded by itself. See "Stored history" below for how nothing gets lost.
- "Try demo" runs against a simulated band.

## How it connects
1. It subscribes to the standard Bluetooth heart rate service (`180D`/`2A37`), which the band streams without pairing. Nothing protected is touched, because an unwanted pairing request makes the band drop the link.
2. If the link drops, it reconnects by itself.
3. Battery, firmware and stored history need the private WHOOP channel, which needs pairing. That only happens when you tap "Unlock stored history" with the band in pairing mode (tap it until the lights flash blue), or when heart rate stays silent. A failed attempt falls back to heart rate.

Every step is written to the log at the bottom of the page (Share log).

## Cloud backup (optional)
Sessions are kept on the phone and, once a cloud key is set, uploaded every minute to a Cloudflare D1 database through the Pages Functions in `functions/api/`. Nothing can be read or written without the key.

Setup: create a D1 database, run `schema.sql` on it, bind it to the Pages project as `DB`, set a random secret `SYNC_TOKEN`, and redeploy. Then open `https://whoop.sauravsood.com/#key=<SYNC_TOKEN>` once in Bluefy; the key is saved on that phone. The key must never be committed here.

`GET /api/sessions` lists what arrived and `GET /api/export` returns every sample as CSV (header `Authorization: Bearer <key>`).

## Scores
Today, Recovery, Sleep, Strain, Trends and Journal are worked out on the phone. Methods and limits: [docs/scores.md](docs/scores.md). Feature list: [docs/features.md](docs/features.md). Add `#sample` to the address to see the app with invented data. More > WHOOP history imports WHOOP's own data export: [docs/whoop-export.md](docs/whoop-export.md).

## Files
- `index.html`: the built single-file app (what Cloudflare Pages serves; every push to `main` deploys).
- `src/core.js`: wire format, decoders and connection logic. `src/sim.js`: simulated band. `src/index.html`: the UI.
- `src/scores.js`: score maths. `src/app/` (one function in parts, joined in name order by build.js: data, pieces, sentences, screens, shared, trends, saving, navigation), `src/app.css`: the screens. `src/sample.js`: invented data for the sample view and tests.
- `node build.js` rebuilds `index.html`. `node test/test.js` runs the protocol tests; `node test/api.test.mjs` runs the API against local SQLite; `test/ui-link.js` checks refusals, drops and reconnects; `test/ui.js` drives the page in headless Chrome with a fake Bluetooth stack.

Written from scratch. Protocol knowledge comes from the open-source [OpenStrap](https://github.com/OpenStrap) project. Not affiliated with WHOOP.

## Stored history

The band records one summary per second by itself, whether or not a phone is near. WHOOP says it keeps up to 14 days. After the one-time unlock, the app fetches what it has missed on every connection and every 15 minutes while open.

- Rule: every packet of a batch is stored raw, whatever its type, and confirmed on the phone and in D1 before the band is told it may erase the batch. Nothing stored, no acknowledgement. Version 3 broke this rule by skipping packet types it did not know.
- `HISTORY_MODE` in `src/index.html` is `sync`. `probe` stores the first batch and gives the band no answer, for a safe look at a new firmware.
- Batches are checked against the band's packet count, damaged packets, and gaps in the record numbers.
- The page compares itself with `version.json` before it talks to the band. An old copy reloads itself, and history stays off if the check fails.
- Raw packets go to `band_records` in D1. A new or wiped phone restores them from there.
- Off the wrist the band writes no per-second records, and its step counter starts again at 0 when it goes back on. So a gap in time with record numbers that run on, followed by a step reset, means it was taken off: no data was lost, and it did not restart. Events 9 (on) and 10 (off) mark the moments; 15 would be a start-up and 13 a lost clock. `tools/band-events.js` lists them for any short window.
- `StrapData.range(from, to)` merges stored records with live sessions for the screens. Besides heart rate and beats it gives, once a second, `accel` ([t, x, y, z] in g), `motion`, `steps`, `temp`, `sleep`, `activity` `spo2` (the band's raw blood oxygen byte with status codes) and `oxygen` ([t, %], one reading per window of about 30 s, every 20 minutes asleep). `tools/check-sensors.js` checks both on real records. The `strap:data` event says which span was added.
- If the band accepts the request but sends nothing, the app says so. Firmware 50.43 is reported to do that without a WHOOP membership.
- Tests: `node test/test.js`, `node --no-warnings test/api.test.mjs`, `node test/ui-link.js`, `node test/ui-cloud.js`, `node test/ui-version.js`, `node test/ui.js`, `node test/whoop.test.js`, `node test/ui-whoop.js`.

## Fonts and data

Text is set in Metropolis (Unlicense). Numbers use a renamed subset of D-DIN (SIL Open Font License, `src/fonts/OFL.txt`). The sleep stage model was trained on sleep-accel from PhysioNet (Walch et al. 2019, Open Data Commons Attribution License), the one from heartbeats on the Haaglanden Medisch Centrum sleep staging database from PhysioNet (Alvarez-Estevez and Rijsman 2022, CC BY 4.0).

## Outside the app

- `src/outside.js` posts a short summary of each changed day to `/api/summary` (table `daily`).
- `/api/settings` (main key only) keeps a copy of the details and choices made in the app, one row per setting in table `outside`. The newest change wins, and a cleared phone gets them back.
- A second key, worked out from `SYNC_TOKEN` (`/api/readkey`, main key only), opens just the summary, the Apple Health feed and notifications. A third one, for the widget script, opens only `/api/widget` (three scores, two days). A new `SYNC_TOKEN` ends both; setting `WIDGET_KEY_VERSION` to a new value (such as `v2`) ends only the widget key.
- `widget.js`: script for the Scriptable app. `home/`: the Home Screen copy with notifications. `/api/health`: one finished day at a time for a Shortcut that writes to Apple Health; HRV is left out because Apple Health keeps SDNN and this app works out RMSSD.
- `worker/`: the timer that sends notifications (`functions/_lib/notify.js`). Pages has no timer, so it is deployed separately (again after changes to `notify.js` or `push.js`): fill in `database_id`, then `npx wrangler deploy` in that folder.
