# M1 (trained model) vs the B0/B1 blend

**SYNTHETIC held-out comparison. The simulator is scored against itself; this is not local accuracy.**

History: 182 simulated days, 2026-06-01 to 2026-11-29. Trained on 2026-06-01 to 2026-10-18 (140 days); scored on 2026-10-19 to 2026-11-29 (42 days), which includes Election Day, Veterans Day and Thanksgiving. 228,480 training rows, 647 weights.

Brier score (lower is better) by horizon. The blend abstains when it lacks evidence; M1 always answers, so the common-subset row compares both on exactly the same points.

| Slice | Method | 15 min | 30 min | 60 min | Coverage (60 min) | Has a space (60 min) |
|---|---|---|---|---|---|---|
| all | blend | 0.0451 | 0.0575 | 0.0715 | 1.0 | 0.857 |
| all | M1 | 0.0325 | 0.0387 | 0.0473 | 1.0 | 0.857 |
| evening rush | blend | 0.1002 | 0.1185 | 0.1302 | 1.0 | 0.782 |
| evening rush | M1 | 0.0775 | 0.0902 | 0.1046 | 1.0 | 0.782 |
| weekday | blend | 0.0436 | 0.0561 | 0.0701 | 1.0 | 0.88 |
| weekday | M1 | 0.0306 | 0.0364 | 0.0454 | 1.0 | 0.88 |
| weekend or major holiday | blend | 0.0485 | 0.0605 | 0.0744 | 1.0 | 0.804 |
| weekend or major holiday | M1 | 0.0367 | 0.0438 | 0.0515 | 1.0 | 0.804 |
| other holiday | blend | 0.0534 | 0.0695 | 0.0873 | 1.0 | 0.813 |
| other holiday | M1 | 0.0338 | 0.0401 | 0.0498 | 1.0 | 0.813 |
| wet day | blend | 0.0471 | 0.0595 | 0.0742 | 1.0 | 0.843 |
| wet day | M1 | 0.0338 | 0.0395 | 0.0486 | 1.0 | 0.843 |
| school day | blend | 0.0422 | 0.0542 | 0.0678 | 1.0 | 0.89 |
| school day | M1 | 0.0299 | 0.0352 | 0.0445 | 1.0 | 0.89 |

Common subset (points where the blend answered):

| Method | 15 min Brier | 30 min Brier | 60 min Brier | 60 min false high-confidence |
|---|---|---|---|---|
| blend | 0.0451 | 0.0575 | 0.0715 | 0.0499 |
| M1 | 0.0325 | 0.0387 | 0.0473 | 0.029 |

## Reading this

- M1 knows things the blend does not: weekend or weekday, holidays, school days, which posted rule is in force at the arrival time, and the day's weather. The blend only has a weekday/weekend time-of-day table and the latest count.
- The catch: the history comes from the same simulator, so M1 is partly learning the simulator's own rules back. Real counts would be messier, and the gap could shrink. Treat this as evidence the features are worth collecting, not as a promise about the real street.
- The data: `data/history/occupancy-15min.csv.gz` (every side, every 15 minutes, six months) and `data/history/m1-weights.json`.

Regenerate: `cd sim && python -m coopsim model`.
