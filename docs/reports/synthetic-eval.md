# Synthetic held-out forecast evaluation

> **Synthetic only.** The simulator is scored against itself on 10 held-out synthetic weekdays after training B0 on the first 20. This checks that the pipeline, cutoffs and abstentions behave; it says nothing about accuracy in Co-op City.

Target: P(at least one usable vacancy on the side at the target time). As-of times every 15 minutes from 06:00 to 23:00. Inputs are limited to observations received by the as-of time (evidence cutoff).

| Method | Horizon | Scored | Abstained | Brier | Brier (common subset) | False-high-confidence |
| --- | --- | --- | --- | --- | --- | --- |
| B0_seasonal | 15 min | 5440 | 0 | 0.0913 | 0.0913 | 5.1% of 3860 |
| B0_seasonal | 30 min | 5440 | 0 | 0.0928 | 0.0927 | 5.2% of 3800 |
| B0_seasonal | 60 min | 5440 | 0 | 0.0962 | 0.0967 | 5.4% of 3680 |
| B1_persistence | 15 min | 5054 | 386 | 0.1539 | 0.1539 | 0.0% of 61 |
| B1_persistence | 30 min | 5054 | 386 | 0.203 | 0.203 | - |
| B1_persistence | 60 min | 5054 | 386 | 0.2397 | 0.2397 | - |
| blend | 15 min | 5440 | 0 | 0.0746 | 0.0733 | 3.0% of 3804 |
| blend | 30 min | 5440 | 0 | 0.0851 | 0.0844 | 4.3% of 3782 |
| blend | 60 min | 5440 | 0 | 0.0946 | 0.095 | 5.2% of 3672 |

## Calibration (blend, 30 min)

| p bin | n | mean p | observed rate |
| --- | --- | --- | --- |
| 0.0-0.1 | 196 | 0.063 | 0.117 |
| 0.1-0.2 | 433 | 0.149 | 0.173 |
| 0.2-0.3 | 283 | 0.25 | 0.339 |
| 0.3-0.4 | 204 | 0.345 | 0.392 |
| 0.4-0.5 | 179 | 0.444 | 0.564 |
| 0.5-0.6 | 140 | 0.55 | 0.657 |
| 0.6-0.7 | 223 | 0.653 | 0.695 |
| 0.7-0.8 | 397 | 0.752 | 0.788 |
| 0.8-0.9 | 553 | 0.849 | 0.879 |
| 0.9-1.0 | 2832 | 0.981 | 0.996 |

Bands used in the app: high ≥ 0.70, medium ≥ 0.40, low < 0.40 (documented thresholds, FR-04).

Regenerate: `cd sim && python -m coopsim evaluate`.
