# Contract notes (v1.0.0)

One JSON Schema, `coop-parking.schema.json`, is shared by the Python generator (`sim/`) and the browser app (`web/`). Both test suites validate every generated fixture against it.

## Records

| Record | Where | SRS §05 mapping |
| --- | --- | --- |
| `SimEvent` | `fixtures/scenarios/*.json` → `events` | Simulation record: scenario id, seed, engine version, clock, event sequence, ephemeral `syn-NNNN` id, event type, segment, route (`road_id` → `to_road_id`). |
| `Observation` | `fixtures/scenarios/*.json` → `observations` | Observation record: id + idempotency key, segment/geometry version, observed and received time (UTC + scenario seconds), source, method, counts (`null` = unknown), quality, coverage, mode, namespace, reason. |
| `Disruption` | `fixtures/scenarios/*.json` → `disruptions` | Synthetic example only (`review_status: synthetic_example`). |
| Geometry | `fixtures/geometry.json` | CurbSegment: segment id, road, side, local line + GeoJSON LineString, length, capacity + source, geometry version, `verified_at: null` (never surveyed). |
| Baseline | `fixtures/baseline.json` | B0 time-of-week table with model version, bin size, min support and training provenance. |

Forecast and alert records are produced in the browser at run time (`web/src/domain/forecast.ts`, `alerts.ts`); the forecast shape follows SRS §05 (`as_of`, arrival window, `p_any_vacancy` or `null` + abstention reason, evidence age, model version, cutoff).

## Rules both sides enforce

- **Event digest.** `event_digest = "sha256:" + sha256(canonical_json(events))`, where canonical JSON is `JSON.stringify` with keys sorted and no whitespace. Events carry integers and strings only, so Python and TypeScript produce identical bytes.
- **Time.** `t`, `observed_t`, `received_t` are seconds since `clock.start_utc`. ISO strings are UTC (`...Z`). Display is America/New_York. The display clock is never wall-clock time.
- **Unknown is not zero.** `occupied_count: null` / `usable_gap_count: null` means unknown. A blocked, missing, stale, corrupt or out-of-range reading never becomes an open curb.
- **Namespaces.** Every record carries `namespace`. Demo fixtures are `synthetic`. The local-observed store rejects anything else.
- **`observation_faults`** exists only so tests can report which fault was injected. App ingest must not read it.

## Versioning

Bump `contract_version` (and the `$id`) when a required field or enum changes. Regenerate fixtures with `python -m coopsim build` and commit them with the bump.
