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

## 2026-12-13 · Step 3: resident decision

- `web/src/domain/`: TypeScript replay (checkpointed snapshots, cursor-independent seek, reconnect that replays only newer events and refuses gaps), observation ingest (idempotency, older-never-supersedes, impossible counts rejected, blocked = unknown, 15 min stale), B0/B1 forecast port, and `planArrival` (ranking = likelihood − 0.1 per 100 m walk − 0.02 per extra road, near-tie alternate, now-vs-arrival reason, fallback with later time / beyond-walk side / listed facility that is explicitly unverified).
- Python golden cases (`fixtures/golden/forecast-cases.json`) pass in TypeScript to 1e-9, and TypeScript recomputes every Python event digest.
- UI: plan form (building, now/15/30/60 or custom time in New York time, walking limit, approach), result card with mode label, comparisons table, eight-side list with all three evidence modes side by side, 2D schematic with glyph + colour + dash pattern per state, and a scenario clock with play/pause/speed/scrub that is labelled as not live.
- Fallback is also shown when every side within walking range was full or unknown at last count, even if a forecast is medium (SIM-03 at 20:00 showed the baseline still hoping for Road B).
- Phone layout puts the plan above the map; the side table scrolls horizontally.

## 2026-12-13 · Step 4: 3D loop

- 4a `domain/motion.ts`: car poses are a pure projection of events at display time; parked cars sit exactly on their snapshot slot (tested), so the scene cannot disagree with the list.
- 4b `scene/LoopScene.ts`: Three.js, original low-poly primitives only (no models, textures, basemap or keys). Four buildings with procedural window texture, trees, one-way road with chevrons, eight coloured curb stretches, instanced cars (≤700), road/building/entry labels. Orbit/zoom, reset, street-level camera, tap a curb to select it.
- Simulation mode shows cars; Last observed shows only aggregate meters per side (no fake individual cars, VIS-05 style); Arrival forecast colours curbs by band and highlights the recommended side.
- The 3D view can be switched off (checkbox or `?no3d=1`) and falls back automatically when WebGL is missing; the 2D schematic and list keep every decision.
- Checked in headless Chrome (SwiftShader WebGL): scene host reports the same snapshot version as the list.

## 2026-12-13 · Step 5: evidence modes, arrival preview, alerts

- 5a `domain/arrival.ts`: "Watch my arrival" selects the first simulated arrival at or after the chosen time for the same building (and entry when possible), switches to Simulation at 10×, highlights it in 3D/2D and reports its real outcome (parked after N reroutes, or gave up). In SIM-03 some example cars give up (tested).
- Arrival forecast mode draws a dashed purple ghost route and translucent ghost car labelled "Preview" with the future time; Simulation cars are solid and Last observed shows meters only, so the three evidence modes never look alike.
- 5b `domain/alerts.ts`: in-app mock alerts. Material changes only (best side crosses the chosen band, recommended side changes outside a near-tie). Each dedupe key is delivered once; changes seen through stale or pattern-only evidence are held back; nothing after the window or after cancelling. The log is a pure function of subscription + data + clock, so seeking gives the same history. There is no network code in the path (tested with a fetch spy).

## 2026-12-13 · Step 6: verify and package

- `web/e2e/run.mjs`: 9 browser journeys × phone/desktop (17 runs) in real Chrome via `playwright-core` (no browser download), including no-WebGL, reduced motion and keyboard only. Each run also asserts no external requests, no Geolocation calls and no console errors. Added to CI.
- `docs/TEST_REPORT.md` maps SRS ids to evidence and marks pilot-only items; `docs/DEMO_SCRIPT.md` is the two-minute walkthrough; the README has exact run/test commands.
- Not verified: real-phone GPU frame rate, screen readers, 200% zoom, high contrast.

## 2026-12-13 · Site 1: the real Einstein Loop block

- Replaced the schematic square with the Einstein Loop block from OpenStreetMap (`tools/osm/build_site.py`, cached extract in `data/osm/`). Roads A–D are now Hutchinson River Parkway East and Einstein Loop North, East and South; destinations are the Section 5 shops, the P.S. 160 campus and two towers.
- Curb capacity follows each street's length (148 spaces). Walk distance is straight-line × 1.2, plus 12 m when you have to cross the street.
- The 3D scene and the 2D map draw every nearby building, road, path and crossing from `site.json`.
- SIM-04 and SIM-05 now demo the North tower; the SIM-03 browser check asserts one "dropped below" alert, in-app only and no duplicates, because the uneven street lengths now also produce side-change alerts.
