# Synthetic held-out forecast evaluation

> **Synthetic only.** The simulator is scored against itself on 10 held-out synthetic weekdays after training B0 on the first 20. This checks that the pipeline, cutoffs and abstentions behave; it says nothing about accuracy in Co-op City.

Target: P(at least one usable vacancy on the side at the target time). As-of times every 15 minutes from 06:00 to 23:00. Inputs are limited to observations received by the as-of time (evidence cutoff).

| Method | Horizon | Scored | Abstained | Brier | Brier (common subset) | False-high-confidence |
| --- | --- | --- | --- | --- | --- | --- |
| B0_seasonal | 15 min | 5440 | 0 | 0.0877 | 0.0872 | 10.6% of 2510 |
| B0_seasonal | 30 min | 5440 | 0 | 0.0857 | 0.0849 | 10.7% of 2490 |
| B0_seasonal | 60 min | 5440 | 0 | 0.0815 | 0.0821 | 10.7% of 2400 |
| B1_persistence | 15 min | 5054 | 386 | 0.1571 | 0.1571 | 0.0% of 29 |
| B1_persistence | 30 min | 5054 | 386 | 0.2063 | 0.2063 | - |
| B1_persistence | 60 min | 5054 | 386 | 0.2411 | 0.2411 | - |
| blend | 15 min | 5440 | 0 | 0.0717 | 0.07 | 3.8% of 2344 |
| blend | 30 min | 5440 | 0 | 0.0789 | 0.0775 | 7.1% of 2342 |
| blend | 60 min | 5440 | 0 | 0.0802 | 0.0807 | 10.0% of 2351 |

## Calibration (blend, 30 min)

| p bin | n | mean p | observed rate |
| --- | --- | --- | --- |
| 0.0-0.1 | 1556 | 0.024 | 0.007 |
| 0.1-0.2 | 269 | 0.151 | 0.104 |
| 0.2-0.3 | 257 | 0.251 | 0.132 |
| 0.3-0.4 | 202 | 0.349 | 0.129 |
| 0.4-0.5 | 261 | 0.449 | 0.368 |
| 0.5-0.6 | 245 | 0.551 | 0.567 |
| 0.6-0.7 | 308 | 0.65 | 0.604 |
| 0.7-0.8 | 368 | 0.754 | 0.747 |
| 0.8-0.9 | 391 | 0.848 | 0.839 |
| 0.9-1.0 | 1583 | 0.974 | 0.994 |

Bands used in the app: high ≥ 0.70, medium ≥ 0.40, low < 0.40 (documented thresholds, FR-04).

Regenerate: `cd sim && python -m coopsim evaluate`.
