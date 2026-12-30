# Scorecard: WHOOP's features against this app

- **Matched**: works the same way and looks the same as WHOOP's public screenshots, with our own name, icons and code.
- **Close**: same idea and layout, with a difference that is written down.
- **Estimated**: same inputs and scale where WHOOP publishes them, but the formula is ours, because WHOOP's is private. The numbers will differ. See [scores.md](scores.md).
- **Not possible**: the real limit is written next to it.

Screens were compared with the App Store screenshots of 29 December 2026 and WHOOP's support articles. Screens WHOOP doesn't show in public are our best reading of its descriptions.

| Area | Feature | Status | Why |
|---|---|---|---|
| Home | Three rings: Sleep, Recovery, Strain with target arc | Matched | |
| Home | Day switcher, streak, battery, insight cards | Close | Insight sentences come from fixed rules; a new day starts once a sleep has been read, as in WHOOP, or at noon without one |
| Home | Health and Stress Monitor cards, My Day, activities, Tonight's Sleep | Matched | |
| Home | My Plan | Close | Four fixed weekly goals |
| Home | My Dashboard you can edit | Matched | |
| Home | Daily Outlook | Close | Fixed rules instead of an AI writer |
| Recovery | Page, four drivers, arrows against 30 days, breakdown | Matched | |
| Recovery | The score | Estimated | Same inputs, colours and baseline, and the same average (58%) and spread as published for members; private weights |
| Sleep | Page, four parts, poor / sufficient / optimal | Matched | Same thresholds |
| Sleep | Sleep Performance, consistency, need, debt | Estimated | Private weights |
| Sleep | Awake, light, deep, REM, restorative sleep, latency, wake events | Estimated | From heart rate, 68% right against sleep-lab nights; not tested on this band |
| Sleep | Each stage against a typical range, tap a stage to see it on the heart rate, restorative sleep over the week, metrics with usual ranges ([source](https://www.whoop.com/us/en/thelocker/app-update-sleep-details-page/)) | Close | Your own range after 4 earlier nights. Until then the shares [WHOOP gives for adults](https://www.whoop.com/thelocker/average-sleep-stages-time) |
| Sleep | What helped and held back the night | Our own | Fixed rules, listed in scores.md |
| Sleep | Sleep planner with goals and bedtime | Close | No vibrating alarm |
| Sleep | Naps | Estimated | Need the band's stored history |
| Strain | Page, zones, strength time, steps, target | Matched | Same zone limits |
| Strain | The score | Estimated | Heart part only |
| Strain | Muscle load, Strength Trainer | Not possible to match | WHOOP works it out from movement with a private method and exercise library |
| Strain | Start, log, detect and name activities | Close | Fewer sports; detection from heart rate |
| Health | Health Monitor ranges: breathing, resting rate, HRV, skin temperature | Estimated | |
| Health | Blood oxygen | Not possible yet | The band sends a raw value whose meaning isn't public |
| Health | Healthspan: body age, pace of aging | Estimated | Weekly update and layout as in WHOOP; own method from published studies; six months of habits, pace over 30 days, as in WHOOP; no VO2 max (ours comes from resting rate and activity, which are already counted) or lean body mass |
| Health | VO2 max | Estimated | Jurca 2005 from sleeping heart rate, activity, sex, age, height and weight; weekly after 14 nights in 21 days, as in WHOOP |
| Health | ECG, blood pressure | Not possible | Other hardware and medical clearance |
| Health | Cycle and pregnancy insights, blood tests | Not possible from the band alone | Need cycle entries or a lab |
| Stress | 0 to 3 through the day, levels, week comparison; total day, sleep and non-activity trends | Estimated | Private formula |
| Stress | Relaxation and alertness breathing | Close | Own exercises |
| Journal | Yes / no habits, choose what to track, own questions | Close | 32 habits, not 160+ |
| Journal | Recovery Impact Analysis | Close | Same layout; own statistics |
| Trends | Week, month, 6 months for every number, weekly report | Close | Reports are read on screen, no PDF |
| Coach | Chat | Not possible privately | Needs an AI service, and health data would leave this app |
| Community | Teams, leaderboards | Not possible | One person uses this app |
| Band | Live heart rate, stored history, cloud copy | See the README | Owned by the sync code |
| Band | Vibrating alarm | Not possible yet | Sending it needs a band command WHOOP doesn't publish; not tried, to avoid harming the band |
| App | Notifications and home-screen widgets | Not possible | Bluefy pages can't send them |
| App | Recording with the page closed | Depends on the band | It relies on the band's own memory and catches up when opened |

## Outside review, 29 December 2026

Gemini compared the screens with the App Store pictures and criticised the scoring. Each point was checked before anything changed.

- **Used:** no tab bar on detail pages, larger link arrow, wording, baselines that resist outliers, a stronger pull from odd breathing or temperature, and deep sleep weighted by share instead of simply doubled.
- **Already there:** the link between HRV and resting rate in the recovery spread, a sleep need with strain and debt, walking and exercise left out of stress, the background gradient, inset legend and square check mark.
- **Second pass:** agreed that sleep stress should keep the waking scale. Best early check of the scores: recovery should drop clearly after alcohol, illness or hard training.
- **Not used:** ignoring the later night in HRV, because WHOOP's own patent takes slow wave sleep nearest waking; lower targets at low recovery, because no published figure supports it.
- **Real limits:** muscle load, movement-based sleep stages until the band's stored movement data is confirmed, and recording while the page is closed, which a native app would do better.

## Outside review, 30 December 2026

Gemini reviewed every scoring method again, including all changes since the day before. Each point was checked against WHOOP's own pages and the code.

- **Used:** one odd reading can no longer raise the maximum heart rate (two different days must reach it), moderate activity counts for VO2 max, and time to fall asleep allows for a heart rate that is still settling.
- **Agreed:** the awake rule, the first nights, and counting the time to fall asleep as time in bed.
- **Already there:** heartbeat pairs across dropped beats are skipped, recovery compares each part with your own normal, and beat intervals are evenly resampled before the breathing rate is read.
- **Not used, because WHOOP describes it differently:** resting heart rate as the lowest part of the night, pace against months that leave out the last 30 days, and strain from sleep to sleep instead of from midnight.
- **Known limit:** calories for light movement below 30% of heart rate reserve read low. WHOOP doesn't publish how it handles them.

## Polish, 30 December 2026

Every screen was gone over at iPhone size with one invented night (`#first`) and with 60 invented days (`#sample`). Gemini reviewed a written list of the sizes, colours and spacing; its picture review never finished.

- **Changed:** calm grey blanks, "1 of 4 nights" progress while scores learn, one compact card per missing step, a list of first readings instead of charts with a single dot, even card padding, saved days shown at once on opening, and press and back animations.
- **Used from the review:** a faint light edge on cards, and brighter grey for blanks and tab labels.
- **Already there:** equal-width digits and the press timing.
- **Not used, to stay close to WHOOP's look:** 16 px corners and flat card colours.
