# Implementation log

Short, dated notes on what was found and decided. Newest last.

## 2026-12-13 · Step 1: inspect and checkpoint

- **Found:** greenfield repository; no existing prototype or résumé files to preserve. Inputs: SRS v1.0 (11 sections, FR/VIS/SIM/AT/NFR ids) and the Build Handoff (phase D build order and acceptance list).
- **Stack:** React + TypeScript (Vite) for the app; Python 3.11+ stdlib for the fixture generator (no runtime deps; `pytest` + `jsonschema` for tests). See `docs/adr/0001-architecture.md`.
- **Contract:** `contract/coop-parking.schema.json` + `contract/CONTRACT.md`.
- **Seed/config format:** `config/loop.json` (schematic geometry, capacities) and `config/scenarios.json` (scenario id, seed, demand profiles, observation faults, disruptions).
- **Schematic:** Roads A–D form a one-way clockwise loop around Buildings 1–4; each road has an inner (building) side and an outer side, so 8 curb segments, 130 schematic spaces. Entries at the NW and SE corners. Synthetic WGS84 anchor at (0, 0) so no real location is implied.
- **Open pilot questions (carried, not answered):** exact road loop and permission boundary; curb survey; collection window and cadence; participant plan; ops/corrections owner; reference phones; fallback facilities; alert channel, hosting and budgets.
- **Owner acceptance decision:** pending. Each build step lands as its own pull request for review.

## 2026-12-13 · Step 2: executable simulation

- `sim/coopsim/engine.py`: seeded discrete-event simulator. Cars enter at E1/E2, drive the one-way loop, check both sides of each road, park only in a free slot within their walking tolerance (relaxed after one lap), reroute to the next road otherwise, and give up after a road budget. Departures follow each car's own dwell. Cones (capacity reductions) go only on free spaces, so parked cars are never evicted.
- Truth and observations are separate streams with separate RNGs (`engine.py` vs `observe.py`). Observations carry observed/received time, idempotency key, quality, coverage and namespace; faults (missed, duplicate, delayed/reordered, corrupt, partial, blocked, late) are injected per scenario and listed in `observation_faults` for test reporting only.
- `config/scenarios.json` defines SIM-01..07 with fixed seeds. `python -m coopsim build` writes fixtures to `web/public/fixtures/` (scenarios, geometry, baseline, golden forecast cases) and `docs/reports/synthetic-eval.*`.
- B0 time-of-week baseline is trained on 20 synthetic weekdays and evaluated on the next 10 (chronological). The blend beats B0 at 15 and 30 minutes on synthetic data; that is a pipeline check, not local accuracy.
- SIM-05 uses a busier weekday so the story is visible: at 17:05 the nearest open side for Building 2 is on Road C, but Road B usually opens by 18:05 as daytime parkers leave.
- SIM-06 sweep (`docs/reports/sim06-sensitivity.md`): with more drivers following a naive "most gaps" recommendation, mean search time rises (64 s → 83 s at 100% adoption, synthetic). The simple rotation policy did not help; FR-06 near-tie alternates in the UI remain the mitigation to test next.
- Decision: "Watch my arrival" will select an existing simulated car (see ADR 0001) rather than inject one.
