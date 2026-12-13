# Test report (phase D, synthetic demo)

**Date:** 2026-12-13 · **Scope:** SRS v1.0 phase D only. Every result below comes from synthetic data and local runs. None of it is evidence about parking in Co-op City.

## How to reproduce

```bash
cd sim && pip install pytest jsonschema && python -m pytest -q   # 85 passed
cd web && npm ci && npx tsc -b && npm test                          # 75 passed
cd web && npm run build && npm run e2e                              # 21/21 browser journeys passed
```

`npm run e2e` drives a real Chrome through `playwright-core` (no browser download). Set `CHROME_PATH` if Chrome is not at `/usr/bin/google-chrome`. Results are written to [`reports/e2e-results.md`](reports/e2e-results.md).

## Results at a glance

| Suite | Count | Result | Where |
| --- | --- | --- | --- |
| Python unit + contract (`sim/tests`) | 85 | pass | determinism, invariants, ingest, forecast, schema |
| TypeScript unit + contract (`web/tests`) | 75 | pass | digest parity, golden cases, replay, plan, motion, arrival, alerts, DST, street cards and open spaces, background traffic |
| Browser end-to-end (`web/e2e/run.mjs`) | 21 | pass | phone 375×740 and desktop 1280×900 |
| Synthetic held-out forecast eval | n/a | reported | [`reports/synthetic-eval.md`](reports/synthetic-eval.md) |
| SIM-06 sensitivity sweep | n/a | reported | [`reports/sim06-sensitivity.md`](reports/sim06-sensitivity.md) |

## Requirement coverage

✅ implemented and tested · 🟡 demo subset, or partly verified · ⏸ pilot-only, deferred (not implemented)

| ID | Status | Evidence |
| --- | --- | --- |
| FR-01 mode label everywhere | ✅ | `ModeLabel` on map, 3D, list columns and detail cards; e2e "Every scenario loads with a synthetic label" |
| FR-02 manual ETA, building, walk, NY time, presets | ✅ | `PlanForm`; e2e SIM-05 journey; `time.test.ts` DST |
| FR-03 likelihood, order, evidence, timestamp, reason; synthetic says simulated; abstain | ✅ | `plan.test.ts`; side list shows "% simulated" and "Not enough data" |
| FR-04 comparison and fallback; documented bands; no held spot; exact wait only in simulation | ✅ | `plan.test.ts` SIM-03; e2e SIM-03; bands ≥0.70 / ≥0.40 in `forecast.ts`; "not a reservation" disclaimer |
| FR-05 free/full/partial/stale/unknown; bad readings never become open | 🟡 [P] | Implemented against the synthetic feed: `test_forecast.py`, golden cases, e2e SIM-04. A real feed is pilot. |
| FR-06 forecast vs observation side by side; near-tie second option | ✅ | now-vs-arrival card; `near_tie` code; SIM-06 report |
| FR-07 opt-in alerts | 🟡 [P] | In-app mock only: dedupe, stale suppression, expiry, revoke (`alerts.test.ts`, e2e). No real delivery, quiet hours or unsubscribe link. |
| FR-08 phone location | ⏸ [P] | Not implemented. e2e asserts the Geolocation API is never called. |
| FR-09–11 contributor and operator tools | ⏸ [P] | Not implemented. `LocalObservedStore` shows the namespace guard only. |
| VIS-01 3D loop, buildings, trees, curbs, cars; pan/zoom/reset/select/street view | ✅ | `LoopScene.ts`; screenshots checked by hand; real-phone GPU **not verified** |
| VIS-02 shared event stream; same snapshot version; frames never change occupancy | ✅ | `motion.test.ts`; e2e "Seek and replay keep 3D, 2D and list on the same snapshot" |
| VIS-03 playback, pause, restart, scrub, speed; display clock ≠ wall clock | ✅ | `useClock`; e2e play/pause; `replay.test.ts` seek parity |
| VIS-04 Watch my arrival, same rules, can fail | ✅ | `arrival.test.ts` (SIM-03 cars give up); e2e reduced-motion journey |
| VIS-05 live precision | 🟡 [P] | Last observed mode draws aggregate meters only, never cars. No live source exists. |
| VIS-06 distinct ghost with future time | ✅ | dashed purple ghost + "Preview" label; `arrival.test.ts` |
| VIS-07 2D/list equivalent, symbols + colour, reduced motion, keyboard, names | ✅ | e2e keyboard, no-WebGL and reduced-motion journeys; glyph per state in `meta.ts` |
| SIM-01 … SIM-07 | ✅ | `test_simulation.py` per scenario; fixtures in `web/public/fixtures/scenarios/` |
| AT-01 play/pause/seek/rerun; counts match; digest | ✅ | Python and TS digest parity; replay invariants every 5 min; e2e seek |
| AT-02 future arrival differs, reason, fallback, all sides | ✅ | `plan.test.ts` SIM-05; e2e |
| AT-03 delay/reorder never supersedes; blocked = unknown; local API rejects synthetic | ✅ | `test_forecast.py`, `plan.test.ts`, `test_contract.py` |
| AT-04 example car parks or reroutes; no exact car positions from segment counts; no location; no trip history | ✅ | `arrival.test.ts`, Last observed meters, e2e geolocation guard; nothing is persisted |
| AT-05 alert dedupe and expiry | 🟡 | Demo half only. One delivery attempt on pilot hardware is ⏸ [P]. |
| AT-06, AT-08, AT-09 | ⏸ [P] | Pilot-only. AT-08 is partly previewed by the synthetic held-out report (cutoffs, calibration, abstention, baseline comparison); rollback is not exercised. |
| AT-07 phone + desktop, keyboard, reduced motion, no WebGL | 🟡 | Automated in headless Chrome at 375×740 and 1280×900. **Screen reader, 200% zoom and high contrast not tested.** First useful result about 0.5 s on a local preview server: that is not the NFR-02 mobile-network measurement. |
| NFR-01 evidence integrity | ✅ | namespace checks, mode labels, "simulated" percentages, schema forbids non-synthetic scenarios |
| NFR-09 no billable services | ✅ | e2e asserts no request leaves the local server |

## Known limits and failures

- **3D was checked only with software WebGL (SwiftShader).** Frame rate on real mid-range phones has not been measured. The scene lowers its own quality when frames are slow or there is no GPU. If 3D struggles, the "3D view" checkbox and `?no3d=1` give the full 2D path.
- **Forecast numbers are synthetic.** The blend beats the B0 baseline at 15 and 30 minutes on held-out *synthetic* days. That shows the pipeline works, not that the model is accurate.
- **SIM-06:** a naive shared recommendation increases simulated search time (64 s → 83 s at 100% adoption). The simple rotation policy did not fix it. The near-tie alternate in the UI is the current mitigation, and it has not been evaluated.
- **Manual checks still needed:** VoiceOver/TalkBack pass, 200% text zoom, Windows high-contrast, a real phone over a mobile network.

## Manual check steps (for what automation doesn't cover)

1. `cd web && npm run build && npx vite preview --host` and open the LAN URL on a phone.
2. Confirm the live 3D map comes first, with a counter of open spaces and a card on each street. Then check the answer card says "Try Einstein Loop North, outside curb first" and press Show on map.
3. Turn on the screen reader. Every curb in the list reads as "<street name>, inside curb" or "outside curb", then its status word, then the forecast word.
4. Turn on Reduce Motion in OS settings and reload. Cars jump between events instead of gliding.
5. Toggle "3D view" off. Every decision is still in the 2D map and the list.
