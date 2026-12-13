# Synthetic held-out forecast evaluation

> **Synthetic only.** The simulator is scored against itself on 10 held-out synthetic weekdays after training B0 on the first 20. This checks that the pipeline, cutoffs and abstentions behave; it says nothing about accuracy in Co-op City.

Target: P(at least one usable vacancy on the side at the target time). As-of times every 15 minutes from 06:00 to 23:00. Inputs are limited to observations received by the as-of time (evidence cutoff).

| Method | Horizon | Scored | Abstained | Brier | Brier (common subset) | False-high-confidence |
| --- | --- | --- | --- | --- | --- | --- |
| B0_seasonal | 15 min | 5440 | 0 | 0.0377 | 0.0387 | 1.5% of 4740 |
| B0_seasonal | 30 min | 5440 | 0 | 0.039 | 0.0396 | 1.6% of 4710 |
| B0_seasonal | 60 min | 5440 | 0 | 0.0418 | 0.0421 | 1.8% of 4650 |
| B1_persistence | 15 min | 5054 | 386 | 0.1349 | 0.1349 | 0.0% of 83 |
| B1_persistence | 30 min | 5054 | 386 | 0.1909 | 0.1909 | - |
| B1_persistence | 60 min | 5054 | 386 | 0.2363 | 0.2363 | - |
| blend | 15 min | 5440 | 0 | 0.0314 | 0.0319 | 1.0% of 4726 |
| blend | 30 min | 5440 | 0 | 0.0357 | 0.0361 | 1.4% of 4727 |
| blend | 60 min | 5440 | 0 | 0.0409 | 0.0413 | 1.9% of 4667 |

## Calibration (blend, 30 min)

| p bin | n | mean p | observed rate |
| --- | --- | --- | --- |
| 0.0-0.1 | 203 | 0.054 | 0.069 |
| 0.1-0.2 | 131 | 0.144 | 0.214 |
| 0.2-0.3 | 107 | 0.249 | 0.439 |
| 0.3-0.4 | 78 | 0.347 | 0.474 |
| 0.4-0.5 | 53 | 0.453 | 0.66 |
| 0.5-0.6 | 71 | 0.537 | 0.592 |
| 0.6-0.7 | 70 | 0.641 | 0.486 |
| 0.7-0.8 | 140 | 0.754 | 0.793 |
| 0.8-0.9 | 172 | 0.85 | 0.895 |
| 0.9-1.0 | 4415 | 0.981 | 0.996 |

Bands used in the app: high ≥ 0.70, medium ≥ 0.40, low < 0.40 (documented thresholds, FR-04).

Regenerate: `cd sim && python -m coopsim evaluate`.
