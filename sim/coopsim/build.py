"""Build every committed fixture and report from config + seeds."""

from __future__ import annotations

import json
from collections import Counter
from pathlib import Path

from . import CONTRACT_VERSION, ENGINE_VERSION
from .baseline import baseline_fixture, evaluate
from .canonical import event_digest
from .config import config_digest, load_raw, scenario_config
from .engine import simulate
from .forecast import forecast, ingest, status
from .geometry import Loop
from .observe import generate_observations
from .paths import CONFIG_DIR, FIXTURE_DIR, REPO_ROOT
from .replay import replay

SYNTHETIC_LABEL = "SYNTHETIC EXAMPLE - simulated cars and counts, not real parking data"


def write_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    compact = path.parent.name == "scenarios"
    text = json.dumps(value, separators=(",", ":")) if compact else json.dumps(value, indent=1)
    path.write_text(text + "\n")


def scenario_stats(sim, events: list[dict], capacities: dict[str, int]) -> dict:
    types = Counter(e["type"] for e in events)
    exits = Counter(e.get("reason") for e in events if e["type"] == "exit")
    enter_t = {e["vehicle_id"]: e["t"] for e in events if e["type"] == "enter" and e.get("entry_id")}
    search = [e["t"] - enter_t[e["vehicle_id"]] for e in events if e["type"] == "park" and e["vehicle_id"] in enter_t]
    final = replay(capacities, events)
    return {
        "events": len(events), "by_type": dict(sorted(types.items())), "exits": dict(sorted(exits.items())),
        "vehicles": len(sim.vehicles), "gave_up": exits.get("gave_up", 0),
        "mean_search_s": round(sum(search) / len(search), 1) if search else None,
        "max_search_s": max(search) if search else None,
        "final_counts": final.counts(), "final_occupancy": final.occupancy(),
    }


def build_scenario(loop: Loop, scenario_id: str, raw: dict) -> dict:
    spec, cfg = scenario_config(scenario_id, raw)
    sim = simulate(loop, cfg, spec["seed"])
    capacities = {sid: seg.capacity for sid, seg in loop.segments.items()}
    events = sim.events
    replay(capacities, events)  # raises if any invariant breaks
    observations, faults = generate_observations(scenario_id, cfg, spec["seed"], capacities, events, loop.geometry_version)
    return {
        "kind": "scenario",
        "contract_version": CONTRACT_VERSION,
        "namespace": "synthetic",
        "mode": "simulation",
        "synthetic_label": SYNTHETIC_LABEL,
        "scenario": {
            "scenario_id": scenario_id, "sim_ref": spec["sim_ref"], "name": spec["name"],
            "description": spec["description"], "seed": spec["seed"], "engine_version": ENGINE_VERSION,
            "config_digest": config_digest(cfg),
        },
        "clock": {"start_utc": cfg["start_utc"], "tz": "America/New_York", "duration_s": cfg["duration_s"], "day_type": cfg["day_type"]},
        "geometry_version": loop.geometry_version,
        "capacities": capacities,
        "events": events,
        "event_digest": event_digest(events),
        "observations": observations,
        "observation_faults": faults,
        "disruptions": sim.disruption_records,
        "demo": spec["demo"],
        "stats": scenario_stats(sim, events, capacities),
    }


GOLDEN_POINTS = {
    "sim05-now-vs-arrival": [61500, 63300, 64800],
    "sim04-observer-blocked": [61200, 63600, 66000],
    "sim07-irregular-replay": [50400, 66600],
}


def golden_cases(fixtures: dict[str, dict], baseline: dict) -> dict:
    cases = []
    for sid, points in GOLDEN_POINTS.items():
        fx = fixtures[sid]
        for as_of in points:
            ing = ingest(fx["observations"], fx["capacities"], as_of)
            for seg in sorted(fx["capacities"]):
                latest = ing["latest"].get(seg)
                for h in (0, 15, 30, 60):
                    f = forecast(seg, as_of, as_of + h * 60, latest, baseline["table"], fx["clock"]["day_type"])
                    cases.append({
                        "scenario_id": sid, "as_of_t": as_of, "horizon_min": h, "segment_id": seg,
                        "latest_observation_id": latest["observation_id"] if latest else None,
                        "status": status(latest, as_of), "p": f["p"], "basis": f["basis"], "abstain_reason": f["abstain_reason"],
                    })
            cases.append({"scenario_id": sid, "as_of_t": as_of, "ingest_log": ing["log"]})
    return {"kind": "golden_forecast_cases", "tolerance": 1e-9, "cases": cases}


def eval_markdown(report: dict) -> str:
    lines = [
        "# Synthetic held-out forecast evaluation",
        "",
        "> **Synthetic only.** The simulator is scored against itself on 10 held-out synthetic weekdays after training B0 on the first 20. "
        "This checks that the pipeline, cutoffs and abstentions behave; it says nothing about accuracy in Co-op City.",
        "",
        "Target: P(at least one usable vacancy on the side at the target time). As-of times every 15 minutes from 06:00 to 23:00. "
        "Inputs are limited to observations received by the as-of time (evidence cutoff).",
        "",
        "| Method | Horizon | Scored | Abstained | Brier | Brier (common subset) | False-high-confidence |",
        "| --- | --- | --- | --- | --- | --- | --- |",
    ]
    for m, by_h in report["methods"].items():
        for h, r in by_h.items():
            fh = "-" if r["false_high_confidence_rate"] is None else f'{r["false_high_confidence_rate"]:.1%} of {r["n_high"]}'
            lines.append(f'| {m} | {h} min | {r["n_scored"]} | {r["n_abstained"]} | {r["brier"]} | {r["brier_common_subset"]} | {fh} |')
    lines += ["", "## Calibration (blend, 30 min)", "", "| p bin | n | mean p | observed rate |", "| --- | --- | --- | --- |"]
    for c in report["methods"]["blend"]["30"]["calibration"]:
        lines.append(f'| {c["bin"]} | {c["n"]} | {c["mean_p"]} | {c["observed"]} |')
    lines += [
        "",
        "Bands used in the app: high ≥ 0.70, medium ≥ 0.40, low < 0.40 (documented thresholds, FR-04).",
        "",
        "Regenerate: `cd sim && python -m coopsim evaluate`.",
    ]
    return "\n".join(lines) + "\n"


def build_all(out_dir: Path = FIXTURE_DIR, with_reports: bool = True) -> dict:
    loop = Loop.load()
    raw = load_raw()
    write_json(out_dir / "geometry.json", loop.fixture(CONTRACT_VERSION))
    # Scenery for the 3D view, derived from OpenStreetMap by tools/osm/build_site.py.
    site = json.loads((CONFIG_DIR / "site.json").read_text())
    write_json(out_dir / "site.json", {**site, "contract_version": CONTRACT_VERSION})
    # Holidays, meter holidays and school closures (config/nyc_calendar.json).
    calendar = json.loads((CONFIG_DIR / "nyc_calendar.json").read_text())
    write_json(out_dir / "calendar.json", {**calendar, "contract_version": CONTRACT_VERSION})
    baseline = baseline_fixture(loop, CONTRACT_VERSION)
    write_json(out_dir / "baseline.json", baseline)
    fixtures = {}
    manifest = []
    for spec in raw["scenarios"]:
        fx = build_scenario(loop, spec["scenario_id"], raw)
        fixtures[spec["scenario_id"]] = fx
        write_json(out_dir / "scenarios" / f'{spec["scenario_id"]}.json', fx)
        manifest.append({
            "scenario_id": spec["scenario_id"], "sim_ref": spec["sim_ref"], "name": spec["name"],
            "file": f'scenarios/{spec["scenario_id"]}.json', "seed": spec["seed"], "event_digest": fx["event_digest"],
        })
    write_json(out_dir / "index.json", {
        "kind": "fixture_index", "contract_version": CONTRACT_VERSION, "engine_version": ENGINE_VERSION,
        "namespace": "synthetic", "label": SYNTHETIC_LABEL, "scenarios": manifest,
    })
    write_json(out_dir / "golden" / "forecast-cases.json", golden_cases(fixtures, baseline))
    if with_reports:
        report = evaluate(loop, baseline)
        reports = REPO_ROOT / "docs" / "reports"
        write_json(reports / "synthetic-eval.json", report)
        (reports / "synthetic-eval.md").write_text(eval_markdown(report))
    return {"scenarios": manifest}
