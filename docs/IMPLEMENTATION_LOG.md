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
