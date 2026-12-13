# SIM-06 sensitivity: herding onto one recommendation

> Synthetic. Five seeds per row. Shows a mechanism (everyone told the same side), not a measured effect.

| Policy | Adoption | Mean search (s) | Gave up | Parked on first lap | Top side share of followers |
| --- | --- | --- | --- | --- | --- |
| none | 0% | 64 | 6.5% | 72% | - |
| naive | 30% | 62 | 6.0% | 76% | 37% |
| naive | 60% | 70 | 6.0% | 74% | 22% |
| naive | 100% | 83 | 6.0% | 68% | 17% |
| spread | 30% | 64 | 6.0% | 74% | 38% |
| spread | 60% | 73 | 6.0% | 73% | 22% |
| spread | 100% | 83 | 6.0% | 69% | 17% |

**Policies.** `naive` sends each follower to the side with the most gaps in the last visible observer round. `spread` rotates followers across sides that are within two gaps of the best (FR-06: offer a second option when choices are nearly tied).

Regenerate: `cd sim && python -m coopsim sensitivity`.
