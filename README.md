# Co-op City Parking

An arrival-time curb parking planner for a four-road loop around four buildings, with a 3D replay of simulated cars.

> **Synthetic demonstration (phase D).** Every number in this repository is simulated. Roads A–D and Buildings 1–4 are a schematic, not a survey, and not anyone's address. Nothing here collects data, sends messages, uses location or cameras, or is deployed.

Requirements: *Co-op City Smart Parking – Software Requirements Specification v1.0* and the Claude Build Handoff (phase D).

## Layout

| Path | What |
| --- | --- |
| `contract/` | Shared JSON Schema and contract notes for events, observations, geometry and baseline. |
| `config/` | Schematic loop geometry and capacities (seed/config format). |
| `sim/` | Python seeded discrete-event fixture generator, evaluation and tests (stdlib only). |
| `web/` | React + TypeScript resident app with 3D loop and accessible 2D/list equivalent. |
| `docs/` | Architecture decision, implementation log, test report and demo script. |

## Run (scaffold)

```bash
cd sim && python -m pytest -q          # geometry contract tests
cd web && npm ci && npm run dev        # http://127.0.0.1:5173
```

The build proceeds in reviewable steps (one pull request each): simulator and scenarios → resident decision → 3D scene → evidence modes and alerts → verification and demo script.
