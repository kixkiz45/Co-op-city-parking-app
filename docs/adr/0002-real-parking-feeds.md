# ADR 0002: How real parking data plugs in later

**Status:** proposed, not built · **Date:** 2026-12-13

## Context

The app now shows the real Einstein Loop block, and parking is modelled on the curbs of its four streets. Every count is still synthetic. Kwame's goal is a live 3D view, on phone and desktop, that shows which streets have open curb space, built so real data can replace the synthetic feed later.

Three kinds of real data are realistic. Each one supports a different amount of what the 3D view shows.

| Feed | What it gives | Drives in the app |
| --- | --- | --- |
| **Per-side counts.** A person or a fixed counter reports "Loop North, outside curb: 3 open" every few minutes. | Occupied count or open count per side, a timestamp, coverage and quality. | Curb colours, street cards, the live counter in Last observed, the forecast, alerts. **Not** individual open-space markers. |
| **Per-space sensing.** Ground sensors, or a camera that reports occupied/free per marked space. | Occupied or free per space, a timestamp and a quality flag. | Everything above, plus the glowing open-space markers in Last observed. |
| **Resident reports.** "I just left a space on Loop South." | One event at one place, with unknown reliability. | A short-lived hint on one side, never a count. |

Per-side counts are the cheapest and most private, and they are the pilot assumption in the SRS. Per-space sensing is the only way to show real individual open spaces.

## Decision

1. **Keep the `Observation` contract as the only way in.** A real feed produces `Observation` records (`contract/coop-parking.schema.json`) with a new `source_type`, such as `manual_count`, `fixed_counter` or `space_sensor`. It goes into a separate `namespace` (`pilot`), so it can never be mixed with synthetic data. `validateObservation` and `ingest` (`web/src/domain/observations.ts`) already reject impossible counts, duplicates, out-of-order records and the wrong namespace.
2. **Add an optional per-space field for sensors:** `free_slots: number[] | null`, the slot numbers seen free. `openSlots` (`web/src/ui/colors.ts`) reads it in Last observed. Today it reads simulation truth, and only in Simulation.
3. **The scene never knows where data came from.** `LoopScene` takes `openSlots`, `callouts` and curb colours through `SceneUpdate`. Swapping synthetic for real changes the inputs to `curbCallouts`, `openSlots` and `sceneHud`, not the 3D code.
4. **Geometry is versioned.** Each observation names the `geometry_version` it counted against (today `einstein-loop-osm-v1`). Real capacities come from a curb survey, which replaces the 6.7 m per car assumption in `tools/osm/build_site.py` and bumps the version. Observations for an older version are rejected.
5. **A small backend comes first.** It is a FastAPI service wrapping the same pure functions, as ADR 0001 planned. It accepts observations, stores them and serves `latest` per side. The browser keeps its current logic and just loads from the API instead of fixtures.

## What has to happen before any real data (not code)

- Permission from the co-op and the people involved, and a privacy review. No plate reading, no faces, no tracking of people or cars, and counts only by default.
- A curb survey: which sides are legal parking, at what hours, and how many cars fit.
- A decision on who counts and how often. Without that, the forecast has nothing to learn from.

## Consequences

- The demo keeps working unchanged. Synthetic and pilot data can't be mixed, because of the namespace rule.
- Until per-space sensing exists, real-data mode shows coloured curbs and counts, not individual glowing spaces. The UI already labels which mode it is showing.
- Forecast accuracy on real data is unknown until a few weeks of counts exist. The held-out evaluation in `sim/` can run on them unchanged.
