# Co-op City Parking

An arrival-time curb parking planner for a four-road loop around four buildings, with a 3D replay of simulated cars.

You enter when you'll get home, which building you're going to and how far you'll walk. The app tells you which side of the loop is most likely to have a space **when you arrive**, explains why, shows a fallback, and lets you watch a simulated car try it.

> **Synthetic demonstration (phase D).** Every number here is simulated. Roads A–D and Buildings 1–4 are a schematic, not a survey and not anyone's address. Nothing collects data, uses location or cameras, sends messages, needs an API key or is deployed. A recommendation is never a reservation.

Requirements: *Co-op City Smart Parking – Software Requirements Specification v1.0* (phase D) and the Claude Build Handoff.

## Run it

Needs Node 20+ (22 tested). Python 3.11+ is only needed to regenerate fixtures or run the Python tests.

```bash
cd web
npm ci
npm run dev            # http://127.0.0.1:5173  (opens on scenario SIM-05)
```

Useful URLs: `?scenario=sim03-loop-full` (or any scenario id) and `?no3d=1` (2D only).

## Test it

```bash
cd sim && pip install pytest jsonschema && python -m pytest -q   # 84 Python tests
cd web && npx tsc -b && npm test                                    # 66 TypeScript tests
cd web && npm run build && npm run e2e                              # 17 browser journeys (needs Chrome; set CHROME_PATH)
```

Results and the requirement matrix: [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md).

## Regenerate fixtures

```bash
cd sim
python -m coopsim build        # scenarios, geometry, baseline, golden cases, synthetic eval report
python -m coopsim sensitivity  # SIM-06 adoption sweep
python -m coopsim digest       # event digests; same seed + version => same digest
```

## What's where

| Path | What |
| --- | --- |
| `contract/` | Shared JSON Schema and [contract notes](contract/CONTRACT.md): events, observations, geometry, baseline. |
| `config/` | Schematic loop (`loop.json`) and the seven scenarios with seeds (`scenarios.json`). |
| `sim/coopsim/` | Python: seeded discrete-event simulator, imperfect observation feed, reference replay, B0/B1 forecast, held-out evaluation, SIM-06 sweep. |
| `web/public/fixtures/` | Generated, committed fixtures the app loads (synthetic namespace only). |
| `web/src/domain/` | TypeScript: replay/snapshots, ingest, forecast, arrival plan, motion projection, example car and ghost, mock alerts. Pure functions. |
| `web/src/scene/` | Three.js scene (original low-poly primitives, no external assets). |
| `web/src/ui/` | React UI: plan form, result, comparisons, side list, 2D schematic, playback, Watch my arrival, alert preview. |
| `docs/` | [ADR 0001](docs/adr/0001-architecture.md), [implementation log](docs/IMPLEMENTATION_LOG.md), [test report](docs/TEST_REPORT.md), [demo script](docs/DEMO_SCRIPT.md), reports. |

## Evidence modes

| Mode | What it shows | How it looks |
| --- | --- | --- |
| **Simulation** | Truth from the simulator: moving cars with synthetic ids. | Solid cars; blue mode label |
| **Last observed** | The imperfect synthetic count feed: aggregate counts per side only, with free/full/partial/stale/unknown states. | Meters, never cars; dashed green label |
| **Arrival forecast** | Likelihood of at least one open space at your arrival, with an evidence cutoff and a model version. | Band colours + ghost route; dotted purple label |

## Implemented, deferred, not verified

- **Implemented:** phase D items FR-01–04 and FR-06; FR-05 and FR-07 against the synthetic feed / in-app mock only; VIS-01–04, VIS-06 and VIS-07; SIM-01–07; AT-01–04; the demo half of AT-05; AT-07 automated in headless Chrome.
- **Deferred to pilot (not built):** FR-08–11, real alerts, contributor and operator tools, backend/API, external data import, AT-06, AT-08 and AT-09.
- **Not verified:** 3D frame rate on real phones, screen readers, 200% zoom, high contrast, and any accuracy claim about Co-op City.

## Open pilot questions (still open)

The exact road loop and permission boundary; the curb survey; the collection window and cadence; the participant plan; who manages ops and corrections; reference phones; fallback facilities; the alert channel, hosting and budgets. None of them block the synthetic demo.
