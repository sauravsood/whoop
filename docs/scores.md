# How the scores work

Nothing here is WHOOP's code. WHOOP publishes which inputs it uses, the scales and the thresholds, but not its formulas or weights. "Same as published" means the input, scale or threshold matches what WHOOP says. "Our estimate" means we chose it. Nothing is medical advice. Code: `src/scores.js`, checks: `node test/scores.test.js`.

| Score | Same as published | Our estimate | Shown when |
|---|---|---|---|
| Recovery | HRV and resting heart rate lead, with sleep, breathing rate and skin temperature; 30-day baseline; green 67+, yellow 34 to 66, red under 34 | Weights HRV 55%, resting rate 25%, sleep 20%; breathing and temperature only take away, 0.35 for each SD beyond 1.5; scaled so a typical member averages 58% with a spread of 22, as [WHOOP](https://whoop.com/thelocker/member-averages-recovery-strain-sleep-hrv) and [a study](https://pmc.ncbi.nlm.nih.gov/articles/PMC10333556) report; outliers are pulled in to 3 robust SDs before the baseline is taken; normal curve | 4 earlier nights; "learning" until 14 |
| HRV | RMSSD asleep, more weight to deep sleep and later in the night | 5-minute windows every 30 seconds, waking left out, weighted average, [as WHOOP describes](https://community.whoop.com/t/hrv-extreme-spikes/6472/31); our weights: later windows up to 3 times the first, deep sleep up to double; beats over 20% or 200 ms off a 5-beat median dropped, windows with under 70% of their beats skipped. Resting heart rate uses the same weights, since WHOOP [weights it to the last deep sleep](https://www.whoop.com/thelocker/normal-resting-heart-rate-improve-fitness) | 6 clean windows across 2 h |
| Sleep performance | Hours against need, consistency, efficiency (time to fall asleep counts as time in bed), high sleep stress; all thresholds (85/70, 80/70, 90/80, 1%/5%) | Weights 50/20/15/15. WHOOP's own screenshot (74%, 45%, 98%, 0%) shows 75; ours gives 76 | 80% of the night recorded |
| Sleep consistency | Chance of being in the same state at the same time over four days; needs 3 nights in a row | Scaled like the Sleep Regularity Index (Phillips 2017) | 3 nights |
| Sleep need | Usual need + strain + debt - naps | 7.6 h to start (editable), up to 1 h debt (average shortfall of the last 7 nights, over at least 3), up to 40 min for strain | Always |
| Sleep stages | Awake, light, deep (SWS), REM | Own model on heart rate, see below | 80% of the night, 2 h or more |
| Strain | 0 to 21, hard to climb at the top, whole day; words for light, moderate, strenuous, all out | Every recorded minute adds `0.86 + 1000 * x^3.5`, where x is the share of your own heart rate reserve in use (0 at your resting rate, 1 at your maximum); then `4 + 17 / (1 + (12270 / load)^1.284)`, where the 4 fades in over an activity's first minutes, and over the night and first hours of a day. See "Strain" below. Strength sessions add 90 per minute for muscle load, an average, not a measurement | Age set |
| Heart rate zones | Shares of heart rate reserve: 40, 60, 70, 80, 90%. Zone time adds up logged and detected activities, not the whole day | | Age set |
| Strain target | Rises with recovery | 10 at 34%, 14 at 67%, 17 at 100%, plus or minus 1 | Recovery exists |
| Stress | 0 to 3 from heart rate and HRV against a 14-day baseline; low under 1, medium under 2, high above | Normal curve, stretched so that an ordinary waking day is mostly medium (the stretch is our own estimate); about 1.4 is a usual waking moment, one value every five minutes; from 2 to 3 it climbs in a straight line with effort up to 10 beats above your maximum heart rate, so a new peak still shows and a workout keeps its ups and downs, as on WHOOP's own chart; far below it the scale flattens near 0.3, so nights are low but not a flat zero; walking is left blank, activities count in the total day only | 3 h of calm waking data on earlier days. Until then, from 1 h on, the day's own calm hours count too: marked as an early reading, left out of weekly averages, comparisons and the sleep score |
| Health monitor | Breathing rate, resting heart rate, HRV, skin temperature, usual range | Range is 1.5 SD either side of 30 days | 4 nights |
| Body age, pace | Inputs, targets, plain sum, windows; slopes fitted to WHOOP's own ages | Shapes WHOOP's data could not show, see below | 21 nights in 31 days |
| Journal impact | Yes days against no days, 90 days, 5 of each | Coloured only when beyond two standard errors | 5 + 5 days |

Other pieces: sleep window from the band's sleep state, else heart rate only (Perez-Pozuelo et al. 2022, Sci Rep 12:7956). Breathing rate from beat intervals (after Natarajan et al. 2021, npj Digit Med). Max heart rate 192 - 0.007 x age² (Gellish 2007), your own value, or a higher 30-second mean once two different days have reached it. Calories: resting burn (revised Harris-Benedict, or Schofield 1985 without a height) for the recorded minutes at rest, plus Keytel et al. 2005 above 30% of heart rate reserve. VO2 max: Jurca et al. 2005, once a week.

## Strain

One curve serves the whole day and each activity. It changed three times on 30 December 2026.

**What was wrong.** First, minutes under 30% of heart rate reserve added nothing, so quiet days read near zero. That line was ours and the same for everyone. Then the days were right, but gentle activities still read about 4 points low.

**What WHOOP says.** You [wake up with a relatively low strain](https://www.whoop.com/thelocker/ask-us-anything-strain/), and two activities of 6 make about 8 or 9 together with the rest of the day. [Its worked examples](https://whoop.com/thelocker/how-does-whoop-strain-work-101): activities of 10.2, 8.4 and 5.1 make a day of 14.1, and a second marathon moves 20.4 to 20.6. [An average member's day](https://whoop.com/thelocker/member-averages-recovery-strain-sleep-hrv) is about 11. [One of its patents](https://patents.justia.com/patent/12220112) gives every beat above the resting rate some weight and the hard ones far more, between the person's own resting and maximum rates. A patent example is not proof of what the app does today.

**What real exports say.** Checked on 193 days without a workout and 93 activities (strength left out) from three WHOOP members. No activity of 11 minutes or more scores under 4.0, not even gentle yoga; one of 3 minutes scores 0.3. Days start at about 4.2. So the scale starts at 4. Typical gap to WHOOP (root mean square) and average gap:

| | Cutoff at 30% | First new curve | Second |
|---|---|---|---|
| Days without a workout | 5.7, 3.4 low | 2.6, 0.2 high | 2.5, 0.1 low |
| Activities | not measured on these 93 | 2.7, 1.9 low | 1.4, 0.7 low |
| Activities under 30% of reserve | not measured | 4.4, 4.3 low | 1.7, 1.0 low |

**Checked against a member's private year.** Only the fitted constants are used here. The floor of 4 holds there too. The curve was refitted to it and tested on sessions kept out of the fit. Typical miss (median) on activities other than lifting: 0.3, was about 0.6. Days without activities: 1.0, was 1.3. On the three open exports it does slightly worse than before (days 2.9, was 2.5, root mean square), and the private year won.

**Lifting.** Heart rate alone read those sessions 4 to 5 points low, because WHOOP adds a muscle load. An average amount per minute of lifting brings the typical miss to 1.1. When the session has sets logged, those are used instead: each set counts by its weight against your best on that exercise in the last 90 days (estimated one-rep maximum, `kg * (1 + reps / 30)`, squared), and a set at 85% of your best is worth the three average minutes it usually takes with its rest. Sets of under five repetitions count in proportion. The total stays between 0.4 and 2.5 times the average for that length, so a half-filled log can't distort the day. These amounts are ours; WHOOP doesn't publish its own.

**Invented examples** (resting 55, maximum 180): asleep only about 2, a really quiet day 5.9, an ordinary day without an activity 8.1, that day with a 45 minute walk 9.7, with a hard hour 17.2, a marathon day 20.3. An hour's stroll at 90 bpm scores 4.5 by itself.

**How it is personal.** Only through your own resting rate (nights of the last 14 days) and your own maximum. 110 bpm costs more with a lower maximum. The patent also names age, sex and anaerobic threshold; WHOOP doesn't publish how it uses them, so we don't guess. Age sets the first maximum. A higher one replaces it once two days have reached it, or when an imported WHOOP history has one on record. A single higher reading in an import is left alone, as it can be a misread.

**Limits.** The exports give daily and activity averages, not every beat, so the spread within a day and each member's maximum were assumed. Three members are few. How fast the 4 fades in rests on a handful of short activities. For the day it builds up slowly, because WHOOP says you wake with a relatively low strain and [a member's guide](https://blog.melissau.com/p/whoop-strain-score-explained) calls a few points normal; the exact pace is ours. Sessions above 17 still read about 0.7 low. A wrong maximum shifts the score.

**Walks.** WHOOP [finds activities](https://www.whoop.com/us/en/thelocker/how-whoop-detects-and-labels-your-workouts-activities/) from heart rate and movement together after about 15 minutes, and says long walks show up when the heart works enough. Ours: 15 minutes or more at 60 steps a minute, with the heart rate averaging 20% of reserve. Those two limits are our own.

Data: [whoop-dataset](https://github.com/tanarchytan/whoop-dataset) by the whoop-dataset community contributors, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We only fitted the curve to it; none of it is copied here.

## Every number against WHOOP's description

Checked on 30 December 2026. "Follows" means our way of measuring matches what WHOOP says in public. It doesn't mean the result is the same, because WHOOP keeps the exact formulas private.

| Number | What WHOOP says | Ours |
|---|---|---|
| HRV | Weighted average of overlapping windows asleep, more for deep and later sleep ([staff post](https://community.whoop.com/t/hrv-extreme-spikes/6472/31)) | **Fixed**, follows. It was a weighted median of separate windows. The weights are our estimate |
| Resting heart rate | Asleep, weighted to the last deep sleep ([source](https://www.whoop.com/thelocker/normal-resting-heart-rate-improve-fitness)) | **Fixed**, follows. It was the lowest five minutes |
| Breathing rate | Median over the night, from the heart rhythm ([source](https://www.whoop.com/thelocker/what-is-respiratory-rate-normal)) | **Fixed**, follows. It was one reading of the whole night |
| Skin temperature | Asleep, against your own baseline ([source](https://www.whoop.com/en-au/thelocker/how-whoop-tracks-skin-temperature)) | Follows. How the night is averaged isn't published; ours is the median |
| Maximum heart rate | Gellish's non-linear formula, then your own data, or typed in ([source](https://www.whoop.com/thelocker/calculating-max-heart-rate/)) | **Fixed**, follows. It was Tanaka's formula. When your own data counts isn't published |
| Heart rate zones | Heart rate reserve, 40/60/70/80/90% ([source](https://www.whoop.com/ae/en/thelocker/more-personalized-heart-rate-zones-with-whoop/)) | Follows. Our resting rate is the 14-day median and moves daily; WHOOP says it updates zones monthly |
| Sleep efficiency | Time asleep out of total time in bed ([source](https://www.whoop.com/thelocker/app-feature-improve-sleep-efficiency/)) | **Fixed**, follows. It left out the time to fall asleep. WHOOP doesn't say outright that it counts |
| Sleep consistency | Chance of the same state at the same clock time over four days ([source](https://whoop.com/thelocker/sleep-consistency-more-to-sleep-than-sleep-need)) | Follows. The scaling is our estimate |
| Sleep performance | Four parts with published thresholds | Follows. The weights are our estimate |
| Sleep need, debt | Usual need, strain, debt, naps | Follows for the parts. The amounts are our estimate |
| Recovery | HRV, resting rate, sleep, breathing; first score after about 4 days, full baseline about 30 ([source](https://community.whoop.com/t/how-long-does-it-take-for-whoop-to-learn-your-baseline-metrics/359)) | Follows for the parts and the wait. The weights are our estimate |
| Strain | 0 to 21, whole day, resets at midnight ([source](https://whoop.com/thelocker/how-does-whoop-strain-work-101)) | **Fixed**, follows. Quiet hours counted for nothing before. The curve is our estimate; muscle load is an average per minute of lifting |
| Strain target | Higher on green days, lower on red (same page) | Follows. The exact points are our estimate |
| Calories | Resting burn from height, weight, age and sex, plus active burn ([source](https://whoop.com/thelocker/calorie-tracking-science)) | **Fixed**, follows. It showed active calories only. The formulas are published ones, not WHOOP's |
| VO2 max | Overnight heart rate, activity, sex, age, height and weight; weekly; 14 recoveries in 21 days ([source](https://www.whoop.com/us/en/thelocker/how-accurate-is-whoop-vo2-max/)) | **Fixed**, follows for most inputs. It was maximum over resting heart rate. WHOOP also uses sleep, and running with GPS |
| Body age, pace | Six months of habits; pace sets 30 days against them | **Fitted** to a year of WHOOP ages, 0.6 to 1.0 years off on the half of the year not fitted (31 Dec 2026). Pace reads about 0.5x above WHOOP's |
| Averages with short days | "[A basic average](https://www.whoop.com/us/en/thelocker/ask-us-anything-strain/)" of the past 30 days of data; a day with [too little data](https://developer.whoop.com/docs/developing/user-data/cycle/) gets no score | **Fixed**, follows. It left out days under 10 hours. How little is too little isn't published: ours asks for one hour. The day in progress waits until it is over, which is our choice |
| New day | Starts once a sleep has been processed ([staff post](https://www.community.whoop.com/t/date-isn-t-changing-in-the-bar/16842)) | **Fixed**, follows. It turned at 4 am. Without a sleep ours turns at noon |
| Stress | 0 to 3 against a 14-day baseline | Follows for the scale and baseline. The formula is our estimate |
| Sleep stages, wake events, time to fall asleep, steps, journal impact, bedtime | Method not published in enough detail | Our estimate |

**Stress from 2 to 3**, reviewed by Gemini on 31 December 2026 (method only, no health data) and compared with one day of a member's own WHOOP graph that has two long sessions of sport. Straight line: Gemini's advice, and it fits that graph better than a curve that rises fast at first. 10 beats of room: Gemini would use none, or 3 to 5. The graph can't tell 0 from 20, because five minutes in a row never average the maximum, but its line did stay under 3.0 on a day the maximum was reached, so the room stays. Where high begins: Gemini finds it too early. It matched WHOOP's share of high stress on one weekday, but longer averages since seen suggest WHOOP calls less of a calm day high, so this is open until about a week of days can be compared. High readings for a while after hard sport are also what WHOOP's graph shows. One day is little evidence; this gets checked again with more days.

## Sleep stages

**In use since 31 December 2026: the time between heartbeats** (`src/stages.js`, switched by `BEATS` in `src/scores.js`). The heart rate model below, still used when a night has too few beats, missed deep sleep on a restless night, and lab nights showed why: large swings in heart rate and long waking spells each hide some. The new one also uses how much the beats vary, how strong and how steady breathing shows in them, over 150 seconds at a time. Waking spells the band reports are taken out first. Trained by `tools/train-beat-stages.py` on 144 nights with an ECG (Haaglanden Medisch Centrum sleep staging database, PhysioNet, CC BY 4.0), a sleep clinic's patients, with noisy copies because a wrist sensor is less exact. On people it had not seen, among half minutes asleep:

| | Heart rate alone | With the time between beats | Beats 20 ms off, a tenth lost |
|---|---|---|---|
| Right, light, deep or REM | 67%, kappa 0.42 | 70%, kappa 0.49 | 69%, kappa 0.46 |

It is much better at when deep and REM sleep come than at how much of them a night had: the share of deep sleep was still about 8 points off. Leaning on the person's usual amount, as far as it is known, cut that to about 4 points in a trial with a made-up night-to-night change of 4 points, and got more half minutes right. So the app keeps a fifth of what a night adds to or takes from your usual, which is the middle of the last 90 nights in an imported WHOOP history. Without one it leans on what is typical for adults (18% deep, 22% REM) and keeps about a third. A night that really was very different will therefore look more ordinary than it was. The app says so under the stages.

Gemini reviewed this method on 31 December 2026 (method only, no health data) and advised waiting. The wearer read that and chose to switch it on now. Its points that hold up: the trial leaned on a usual amount it was given, so it was bound to look better; a usual amount from another tracker brings that tracker's bias; and a night's reading should be compared with the wearer's own typical reading, not with the average in the clinic nights. That last one needs about 14 nights. Not tried yet: scaling the inputs within each night.

A night read from heart rate alone, with 4 or more hours asleep and under 6% deep sleep is marked as doubtful, and its restorative sleep is left out. The 6% is our own line; 3 of 31 lab nights were truly under it, so a marked night can still be right.

**When beats are missing: heart rate alone.** The version with movement did better in the test below, but on a real night with this band it found far too little REM sleep, so it is switched off (`MOVE` in `src/scores.js`) until several nights with this band can be compared. Two more reasons: the share of light, deep and REM per night was no closer to the lab than with heart rate alone (typically 11, 8 and 8 points off, against 10, 7 and 7), and leaving out one movement signal changed REM by half, so the model isn't stable. `tools/check-night.js` shows this for any night.

A logistic model on heart rate and wrist movement, smoothed with a hidden Markov model. Trained by `tools/train-stages.py` on 30 nights that have a wrist heart rate, wrist movement and a sleep-lab recording (Walch et al. 2019, sleep-accel on PhysioNet, Open Data Commons Attribution License). Movement is, for each 30 seconds, the share of seconds that moved by more than 0.02 and 0.1 g, how far the arm turned, and how long since and until the next real movement. Tested by leaving each person out in turn:

| | With movement | Heart rate alone |
|---|---|---|
| 30-second pieces right, four stages | 71%, kappa 0.51 | 68%, kappa 0.47 |
| Asleep or awake | 95% | 94% |
| Found: awake, light, deep, REM | 43, 77, 64, 68% | 33, 75, 61, 66% |
| Average error for a night, in minutes: awake, light, deep, REM | 16, 42, 32, 30 | 21, 37, 31, 29 |

Movement did better on 24 of the 30 people. The lab watch was averaged to one value a second, while this band stores one sample a second; testing on single samples instead gave the same result (71%, kappa 0.51). Minutes of light sleep were a little further off, because the settings were chosen for getting the pieces right. Heart rate alone is used when more than a fifth of the night has no movement data.

For scale: a 2020 study of the WHOOP strap found 64% agreement and kappa 0.47 for four stages (Miller et al., J Sports Sci). That was a different group of people and a different setup, so the two can't be ranked. Our model has not been tested on this band.

## Body age

[WHOOP describes](https://www.whoop.com/us/en/thelocker/how-healthspan-on-whoop-helps-you-optimize-longevity/) its age as the plain sum of nine age impacts, each from published death-rate studies and already corrected for overlap (VO2 max and resting heart rate, for example). It reads six months, updates on Sundays, and needs 21 recoveries in 31 days. Ours does the same. Pace of aging projects the last 30 days six months ahead, from -1.0x to 3.0x.

Since 31 December 2026 each impact is a straight line (or a curve, for strength) that is zero at WHOOP's published target, or where WHOOP's own scale turns from orange to green, with a slope fitted to a year of weekly WHOOP ages read off one member's Healthspan screens. The member's numbers are kept private; only the method is here.

| Habit | Zero at | Each step past it | Short of it |
|---|---|---|---|
| Hours of sleep | 7 to 9 h | ours: +0.8 years an hour over 9 | +0.8 years an hour |
| Sleep consistency | 70% | -0.133 years a point | +0.19 years a point |
| Steps | 8,000 a day (5,600 from age 60) | -0.178 years per 1,000 | ours: the same slope |
| Zones 1-3, activities only | 108 min a week | -0.0086 years a minute | ours: up to +1 year at none |
| Zones 4-5, activities only | 12 to 24 min a week | -0.06 years a minute, up to 60 | +0.75 years at none |
| Strength | 40 min a week | levels off at -1.6 years, most of it by about 2 hours | +2 years at none |
| Resting heart rate | 60 (men), 64 (women) | 0.1125 years a beat | the same |
| VO2 max | the "good" level for age and sex (44 for a man of 30, 38 for a woman) | -0.5 years per ml/kg/min | the same |
| Lean body mass | 80% of body weight (men), 67% (women) | nothing, as on WHOOP's scale | +0.094 years a point |

- No habit moves more than 3 years (ours), the total no more than 15.
- Zone time counts activities only (since 31 Dec 2026; before, a band day's own zones covered the whole day), and strength counts weightlifting, strength training and functional fitness: with those rules the six-month numbers from a WHOOP export matched WHOOP's own Healthspan screen for hours, consistency, resting heart rate and zones 1-3 to the minute, and strength within a few minutes.
- Lean body mass counts only with a body fat share in Your details, as WHOOP counts it only with body composition data. An estimate from height and weight is shown, marked "not counted".

How it was tested: weekly WHOOP ages for a year were read off the two age graphs (about 0.1 years either way), and the six habits the export holds were worked out from the export for each week. Steps, VO2 max and lean mass are not in the export, so they were taken as one fixed number. Fitting the slopes on one half of the period and testing on the other gave 0.6 and 1.0 years off; the previous formula, built only from the studies, was 1.8 years off on the same test. Fitting on alternate four-week blocks gave 0.2 years, but that test flatters the fit: each week's six-month average shares most of its days with the weeks around it (Gemini's point, accepted). Strength only changed in the second half, which is the hardest part to predict from the first.

Pace is 1 plus half the difference in years between the last 30 days and the six months, clipped to -1 and 3, so steady habits read 1.0x as WHOOP defines it. Against 26 weeks of one member's WHOOP pace, read off its graph, it rises and falls with WHOOP's (correlation 0.89) but reads about 0.5x higher on average, and the app says so. Most of that gap looks like the test, not the formula: over the 16 weeks where WHOOP's own 30-day VO2 max and steps were known, adding their 30-day part cut the gap from 0.51x to 0.19x. VO2 max is part of this app's own pace, so the gap should be smaller here than in the test. Tried and not used: an offset and slope fitted to those weeks (0.54 + 0.45 times the difference) looked better on alternate four-week blocks, but on a fair test (fit one half of the period, test the other) it was no better (0.63 and 0.51x off, against 0.41 and 0.66x) and made steady habits read 0.54x; 1 plus the difference was worse (0.68 and 0.80x); 1 plus the 30-day years alone, which Gemini suggested as WHOOP's likely method, was far worse (1.84 and 0.89x).

## Sleep times from the band

The band marks each second as awake, still, asleep or up. Its asleep marks set when sleep starts and ends. Two things are read more carefully, after the first real night (30 December 2026):

- "Up" lingers after a short walk. Minutes marked "up" inside the night with almost no movement and a sleeping heart rate are judged by the stage model instead of counted as awake.
- Lying still just before sleep with a heart rate within 10 beats of the sleeping one, up to an hour, counts as time to fall asleep.

## Is the HRV real?

`tools/check-beats.js` compares the pattern of beat-to-beat changes with breathing and with detection noise. Breathing repeats after one breath, noise doesn't. On the first real night the pattern was mostly breathing. In a simulation, the mixes that fitted best had 0 to 10% of the reading coming from noise. There is no chest-strap recording to compare with, so this is a consistency check and not a validation.

## What shaped your night

Fixed rules, no AI. Hours, efficiency, stress asleep and consistency use the poor / sufficient / optimal thresholds above. The rest are our own choices:

- Restorative sleep (deep and REM) helps when its share of the night reaches the low end of your usual range, and holds back when it is more than 7 points below it. With fewer than 4 earlier nights the low end is 35%, the sum of the low ends WHOOP gives for adults (deep 15%, REM 20%), and it never counts as holding back.
- Falling asleep helps from 5 to 20 minutes and holds back above 45. Under 5 minutes it isn't listed.
- Time awake after falling asleep helps up to 20 minutes and holds back above 50.
- Sleep debt shows from 15 minutes and holds back from 45.

Your usual range is the average of the last 30 days give or take one standard deviation, from 4 earlier nights on. The range for light (45 to 55%) and awake (2 to 8%) before that is our spread around the single figures WHOOP gives (about 50% and 5%).

## Bedtime

Wake time, minus sleep need times the goal (100, 85 or 70%), minus the minutes in bed you usually aren't asleep. That last part is your own 30-day average, between 15 and 90 minutes. Until there are three nights, each missing one counts as 15 minutes plus the 5% awake WHOOP gives for adults, and the screen calls the bedtime an early estimate, because [WHOOP's planner asks for three days of sleep](https://www.whoop.com/au/en/thelocker/feature-update-whoop-app-sleep-planner/) first. If the bedtime is an hour or more earlier than usual, the screen says so and gives the bedtime for the next lower goal. WHOOP publishes no formula.

## Shares of the night

Each stage is a share of the time in bed. Lying still before falling asleep counts as awake, as it does in efficiency. Every time range on the screens is time in bed; the sleep stress chart and the edit form start when you fell asleep and say so.

## Steps

The band keeps a running count. A day adds up its rises from midnight to midnight, leaving out rises faster than 5 a second plus 15, which would be a misread. How well the band itself counts is not checked.

The range beside the heart rate graph on Sleep is taken from the drawn one-minute averages, from falling asleep until five minutes before waking. Short wake-ups in between are included.

## Trend view (6 months)

Checked on 31 Dec 2026 against one member's WHOOP Trend View screens and the same months of their WHOOP export (the numbers stay private).

- Daily numbers: the 180 days ending on the chosen day, in six blocks of 30. The header average is the mean of every finished day with a value.
- Weekly totals (heart rate zones, strength activity time): whole Sunday to Saturday weeks in those days, six blocks of weeks, the first taking any extra (25 weeks: 5, 4, 4, 4, 4, 4). The header is the mean weekly total. A week not yet over is drawn but left out.
- Blocks: the first is white. A later block is white when it reads the same as the one before, or when the number is neither good nor bad (strain, recovery, calories, average heart rate, weight, time in bed); otherwise green when better and orange when worse. Lower is better for resting heart rate, respiratory rate, sleep debt and stress. Percent changes use the shown (rounded) values; strain shows the change in points.
- Strain average: WHOOP's is not the plain mean (about 2 points higher), while its count of days at each strain level matches the plain values. We average on the load scale, e^(0.21 x strain), and turn the result back. This is our fit: its blocks land within 0.3 of WHOOP's, not exactly.
- From the export as WHOOP shows it: efficiency is time asleep over time in bed (the export's rounded column is a little off); restorative sleep (%) is deep plus REM over time in bed; hours vs. needed is capped at 100% a night; rock climbing counts in strength activity time; zone 0 is the rest of each activity's time.
- Matched exactly on the test months: resting heart rate, calories, average heart rate, recovery and its day counts, strain day counts, respiratory rate (one block 0.1 off), sleep performance and its day counts, sleep needed and asleep, consistency and its day counts, restorative sleep, efficiency, bed and wake times, zone breakdown. HRV reads up to 1 ms low because the export rounds it down. Weekly zone and strength blocks land within a few minutes.
- Still different: sleep debt (the export's debt column runs higher than WHOOP's trend), the day counts for hours vs. needed, restorative (%) and efficiency, and strain's average (see above).
- Not in the export at all: steps, VO2 max, weight, lean mass, stress, volume load and personal records. These can be imported as numbers read off WHOOP's screens (a JSON row of kind 'trends'), shown on their own card as WHOOP's, never mixed into this app's averages.
- Stress (total day, non-activity, sleep): the headline is the average time at high stress a day. At 6M each 30-day block is split into its shares of low, medium and high time, each line drawn in the middle of its band, as WHOOP draws it. The level cut-offs come from one place in scores.js (STRESS_CUT), so a change there moves every stress screen at once.
- Weight you enter in the Weight trend is used for calories from that day on; days before your first entry keep the weight in Your details, so past days don't change.
