# Synthetic held-out forecast evaluation

> **Synthetic only.** The simulator is scored against itself on 10 held-out synthetic weekdays after training B0 on the first 20. This checks that the pipeline, cutoffs and abstentions behave; it says nothing about accuracy in Co-op City.

Target: P(at least one usable vacancy on the side at the target time). As-of times every 15 minutes from 06:00 to 23:00. Inputs are limited to observations received by the as-of time (evidence cutoff).

| Method | Horizon | Scored | Abstained | Brier | Brier (common subset) | False-high-confidence |
| --- | --- | --- | --- | --- | --- | --- |
| B0_seasonal | 15 min | 5440 | 0 | 0.0843 | 0.085 | 3.9% of 3350 |
| B0_seasonal | 30 min | 5440 | 0 | 0.0858 | 0.087 | 4.0% of 3270 |
| B0_seasonal | 60 min | 5440 | 0 | 0.0902 | 0.0904 | 4.2% of 3110 |
| B1_persistence | 15 min | 5054 | 386 | 0.1542 | 0.1542 | 0.0% of 56 |
| B1_persistence | 30 min | 5054 | 386 | 0.2032 | 0.2032 | - |
| B1_persistence | 60 min | 5054 | 386 | 0.2398 | 0.2398 | - |
| blend | 15 min | 5440 | 0 | 0.0707 | 0.0703 | 1.9% of 3384 |
| blend | 30 min | 5440 | 0 | 0.0796 | 0.0803 | 3.7% of 3283 |
| blend | 60 min | 5440 | 0 | 0.0888 | 0.0889 | 4.2% of 3114 |

## Calibration (blend, 30 min)

| p bin | n | mean p | observed rate |
| --- | --- | --- | --- |
| 0.0-0.1 | 520 | 0.048 | 0.063 |
| 0.1-0.2 | 501 | 0.144 | 0.124 |
| 0.2-0.3 | 191 | 0.253 | 0.215 |
| 0.3-0.4 | 173 | 0.349 | 0.382 |
| 0.4-0.5 | 219 | 0.457 | 0.589 |
| 0.5-0.6 | 295 | 0.55 | 0.688 |
| 0.6-0.7 | 258 | 0.651 | 0.764 |
| 0.7-0.8 | 202 | 0.751 | 0.698 |
| 0.8-0.9 | 423 | 0.853 | 0.894 |
| 0.9-1.0 | 2658 | 0.974 | 0.994 |

Bands used in the app: high ≥ 0.70, medium ≥ 0.40, low < 0.40 (documented thresholds, FR-04).

Regenerate: `cd sim && python -m coopsim evaluate`.
