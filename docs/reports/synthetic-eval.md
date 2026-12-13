# Synthetic held-out forecast evaluation

> **Synthetic only.** The simulator is scored against itself on 10 held-out synthetic weekdays after training B0 on the first 20. This checks that the pipeline, cutoffs and abstentions behave; it says nothing about accuracy in Co-op City.

Target: P(at least one usable vacancy on the side at the target time). As-of times every 15 minutes from 06:00 to 23:00. Inputs are limited to observations received by the as-of time (evidence cutoff).

| Method | Horizon | Scored | Abstained | Brier | Brier (common subset) | False-high-confidence |
| --- | --- | --- | --- | --- | --- | --- |
| B0_seasonal | 15 min | 5440 | 0 | 0.0514 | 0.0522 | 3.0% of 4700 |
| B0_seasonal | 30 min | 5440 | 0 | 0.0538 | 0.0535 | 3.1% of 4640 |
| B0_seasonal | 60 min | 5440 | 0 | 0.0594 | 0.0594 | 3.5% of 4550 |
| B1_persistence | 15 min | 5054 | 386 | 0.134 | 0.134 | 0.0% of 67 |
| B1_persistence | 30 min | 5054 | 386 | 0.1912 | 0.1912 | - |
| B1_persistence | 60 min | 5054 | 386 | 0.2365 | 0.2365 | - |
| blend | 15 min | 5440 | 0 | 0.0382 | 0.0379 | 1.9% of 4799 |
| blend | 30 min | 5440 | 0 | 0.0476 | 0.0468 | 2.6% of 4748 |
| blend | 60 min | 5440 | 0 | 0.058 | 0.0579 | 3.5% of 4608 |

## Calibration (blend, 30 min)

| p bin | n | mean p | observed rate |
| --- | --- | --- | --- |
| 0.0-0.1 | 51 | 0.07 | 0.02 |
| 0.1-0.2 | 80 | 0.14 | 0.175 |
| 0.2-0.3 | 47 | 0.247 | 0.383 |
| 0.3-0.4 | 69 | 0.35 | 0.174 |
| 0.4-0.5 | 98 | 0.459 | 0.378 |
| 0.5-0.6 | 152 | 0.55 | 0.368 |
| 0.6-0.7 | 195 | 0.654 | 0.61 |
| 0.7-0.8 | 286 | 0.747 | 0.822 |
| 0.8-0.9 | 228 | 0.849 | 0.868 |
| 0.9-1.0 | 4234 | 0.979 | 0.99 |

Bands used in the app: high ≥ 0.70, medium ≥ 0.40, low < 0.40 (documented thresholds, FR-04).

Regenerate: `cd sim && python -m coopsim evaluate`.
