# How the scores work

Every score is an estimate from published methods. WHOOP's formulas are not public and are not used here. Nothing is medical advice. Code: `src/scores.js`, checks: `node test/scores.test.js`.

| Score | Method | Shown when |
|---|---|---|
| Sleep window | The band's own sleep state if at least 3 h of it exists. Otherwise heart rate only, after Perez-Pozuelo et al. 2022 (Sci Rep 12:7956): personal quantile threshold, 20-minute blocks, 90-minute gap merge, edges at restless heart rate | 3 h or more. You can correct the times |
| Time asleep | Share of the night labelled asleep | 80% of the night recorded, no hole over 30 min |
| HRV | RMSSD in 5-minute windows asleep, median of ln(RMSSD). Beats over 20% off a 5-beat median are dropped | 6 clean windows across 2 h or more |
| Resting heart rate | Lowest 5-minute mean asleep | 60% of the night and 3 h recorded |
| Breathing rate | Spectral peak of beat intervals, after Natarajan et al. 2021 (npj Digit Med), with a simpler straight-line background | 4 clean windows and a clear peak |
| Recovery | HRV 55%, resting heart rate 25%, sleep 20%, against your previous 30 days, scaled so a normal day is 50 | 4 earlier nights; "learning" until 14 |
| Strain | Banister TRIMP above 30% of heart rate reserve, `21 * (1 - exp(-TRIMP / 110))` | Age set. Under 10 h of data is marked as part of the day |
| Max heart rate | 208 - 0.7 x age (Tanaka 2001), your own value, or a higher 30-second mean | Age set |
| Calories | Keytel et al. 2005, active minutes only | Age and weight set |
| VO2 max | 15.3 x max / resting (Uth et al. 2004) | 4 nights |
| Sleep need | 7.6 h (editable) + up to 1 h of last week's shortfall + up to 40 min for strain. The add-ons are our own rule of thumb | Always |

The 110, the weights and the recovery curve are our choices, checked on reference days in the tests.
Stages of sleep and blood oxygen are not shown, because the data can't support them.
