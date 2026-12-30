# How the scores work

Nothing here is WHOOP's code. WHOOP publishes which inputs it uses, the scales and the thresholds, but not its formulas or weights. "Same as published" means the input, scale or threshold matches what WHOOP says. "Our estimate" means we chose it. Nothing is medical advice. Code: `src/scores.js`, checks: `node test/scores.test.js`.

| Score | Same as published | Our estimate | Shown when |
|---|---|---|---|
| Recovery | HRV and resting heart rate lead, with sleep, breathing rate and skin temperature; 30-day baseline; green 67+, yellow 34 to 66, red under 34 | Weights HRV 55%, resting rate 25%, sleep 20%; breathing and temperature only take away, 0.35 for each SD beyond 1.5; scaled so a typical member averages 58% with a spread of 22, as [WHOOP](https://whoop.com/thelocker/member-averages-recovery-strain-sleep-hrv) and [a study](https://pmc.ncbi.nlm.nih.gov/articles/PMC10333556) report; outliers are pulled in to 3 robust SDs before the baseline is taken; normal curve | 4 earlier nights; "learning" until 14 |
| HRV | RMSSD asleep, more weight to deep sleep and later in the night | 5-minute windows every 30 seconds, waking left out, weighted average, [as WHOOP describes](https://community.whoop.com/t/hrv-extreme-spikes/6472/31); our weights: later windows up to 3 times the first, deep sleep up to double; beats over 20% or 200 ms off a 5-beat median dropped, windows with under 70% of their beats skipped. Resting heart rate uses the same weights, since WHOOP [weights it to the last deep sleep](https://www.whoop.com/thelocker/normal-resting-heart-rate-improve-fitness) | 6 clean windows across 2 h |
| Sleep performance | Hours against need, consistency, efficiency, high sleep stress; all thresholds (85/70, 80/70, 90/80, 1%/5%) | Weights 50/20/15/15. WHOOP's own screenshot (74%, 45%, 98%, 0%) shows 75; ours gives 76 | 80% of the night recorded |
| Sleep consistency | Chance of being in the same state at the same time over four days; needs 3 nights in a row | Scaled like the Sleep Regularity Index (Phillips 2017) | 3 nights |
| Sleep need | Usual need + strain + debt - naps | 7.6 h to start (editable), up to 1 h debt, up to 40 min for strain | Always |
| Sleep stages | Awake, light, deep (SWS), REM | Own model, see below | 80% of the night, 2 h or more |
| Strain | 0 to 21, hard to climb at the top, whole day; words for light, moderate, strenuous, all out | Banister TRIMP above 30% of heart rate reserve, `21 * (1 - exp(-TRIMP / 110))`. Muscle load is not measured | Age set |
| Heart rate zones | Shares of heart rate reserve: 40, 60, 70, 80, 90% | | Age set |
| Strain target | Rises with recovery | 10 at 34%, 14 at 67%, 17 at 100%, plus or minus 1 | Recovery exists |
| Stress | 0 to 3 from heart rate and HRV against a 14-day baseline; low under 1, medium under 2, high above | Normal curve, 1.5 is a usual waking moment, 15-minute mean; walking and exercise are left blank | 3 h of calm waking data on earlier days |
| Health monitor | Breathing rate, resting heart rate, HRV, skin temperature, usual range | Range is 1.5 SD either side of 30 days | 4 nights |
| Body age, pace | The idea and most of the inputs | Everything else, see below | 21 nights in 30 days |
| Journal impact | Yes days against no days, 90 days, 5 of each | Coloured only when beyond two standard errors | 5 + 5 days |

Other pieces: sleep window from the band's sleep state, else heart rate only (Perez-Pozuelo et al. 2022, Sci Rep 12:7956). Breathing rate from beat intervals (after Natarajan et al. 2021, npj Digit Med). Max heart rate 208 - 0.7 x age (Tanaka 2001), your own value, or a higher 30-second mean. Calories: Keytel et al. 2005. VO2 max: 15.3 x max / resting (Uth et al. 2004), often too high.

## Sleep stages

A logistic model on heart rate alone, smoothed with a hidden Markov model. Trained by `tools/train-stages.py` on 30 nights that have both a wrist heart rate and a sleep-lab recording (Walch et al. 2019, sleep-accel on PhysioNet, Open Data Commons Attribution License). Tested by leaving each person out in turn:

- 68% of 30-second pieces right across four stages, kappa 0.46. Asleep or awake: 94%.
- Found: awake 33%, light 75%, deep 61%, REM 66%.
- Average error for a night: awake 21 min, light 37, deep 31, REM 29.

For scale: a 2020 study of the WHOOP strap found 64% agreement and kappa 0.47 for four stages (Miller et al., J Sports Sci). That was a different group of people and a different setup, so the two can't be ranked. Our model has not been tested on this band.

## Body age

Each habit's published link with death rates is turned into years with `ln(ratio) / (ln 2 / 8)`, because adult risk doubles about every 8 years. The sum is cut by 30% because the habits overlap (our choice) and capped at 15 years. It is updated once a week, for the 30 days up to Sunday.

- Hours: 6% more risk per hour under 7, 13% per hour over (Yin 2017); we start the upper side at 8.
- Consistency: 0.80, 0.75, 0.72, 0.70 against the least regular fifth (Windred 2024).
- Steps: 0.60, 0.55, 0.47 against 3,553 a day (Paluch 2022).
- Activity: 0.80, 0.69, 0.63 against none (Arem 2015), hard minutes counted double.
- Strength: about 15% lower risk at 30 to 60 minutes a week (Momma 2022).
- Resting heart rate: 9% per 10 beats (Zhang 2016), against 65.

VO2 max and lean body mass, which WHOOP uses, are left out: ours is derived from resting heart rate, and body composition isn't measured. Pace is 1 plus half the difference in years between the last 30 days and the months before.

## Sleep times from the band

The band marks each second as awake, still, asleep or up. Its asleep marks set when sleep starts and ends. Two things are read more carefully, after the first real night (30 December 2026):

- "Up" lingers after a short walk. Minutes marked "up" inside the night with almost no movement and a sleeping heart rate are judged by the stage model instead of counted as awake.
- Lying still with a sleeping heart rate just before sleep, up to an hour, counts as time to fall asleep.

## Is the HRV real?

`tools/check-beats.js` compares the pattern of beat-to-beat changes with breathing and with detection noise. Breathing repeats after one breath, noise doesn't. On the first real night the pattern was mostly breathing. In a simulation, the mixes that fitted best had 0 to 10% of the reading coming from noise. There is no chest-strap recording to compare with, so this is a consistency check and not a validation.

