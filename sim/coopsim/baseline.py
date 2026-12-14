"""Synthetic history, B0 time-of-week table and the chronological held-out evaluation.

Everything here is synthetic. Scores measure the simulator against itself and are never a claim of
local accuracy (SRS §07).
"""

from __future__ import annotations

import random

from .config import merge, scenario_config
from .engine import simulate
from .forecast import BIN_MIN, MIN_SUPPORT, MODEL_VERSION, b0, band, forecast, ingest, persistence_only
from .geometry import Loop
from .observe import generate_observations
from .replay import occupancy_timeline, value_at

TRAIN_DAYS = 20
HOLDOUT_DAYS = 10
HISTORY_SEED = 7_000
HORIZONS_MIN = (15, 30, 60)


def history_day_config(day: int) -> tuple[dict, int]:
    _, weekday = scenario_config("sim01-normal-weekday")
    seed = HISTORY_SEED + day
    rng = random.Random(f"history:{seed}")
    factor = round(rng.uniform(0.85, 1.15), 3)
    profiles = ("worker_daytime", "resident_errand", "visitor_short", "resident_evening")
    cfg = merge(weekday, {"profile_scale": {p: weekday.get("profile_scale", {}).get(p, 1) * factor for p in profiles}})
    return cfg, seed


def run_day(loop: Loop, day: int):
    cfg, seed = history_day_config(day)
    sim = simulate(loop, cfg, seed)
    caps = {s: c.capacity_nominal for s, c in sim.curbs.items()}
    return cfg, seed, sim, caps


def build_table(loop: Loop, days: range) -> tuple[dict, dict]:
    nbins = 24 * 60 // BIN_MIN
    table = {sid: {"weekday": [[0, 0] for _ in range(nbins)]} for sid in loop.segments}
    seeds = []
    for day in days:
        cfg, seed, sim, caps = run_day(loop, day)
        seeds.append(seed)
        timeline = occupancy_timeline(caps, sim.events)
        round_s = cfg["observation"]["round_s"]
        for sid in loop.segments:
            for t in range(0, cfg["duration_s"], round_s):
                occ, cap = value_at(timeline[sid], t)
                cell = table[sid]["weekday"][(t % 86400) // (BIN_MIN * 60)]
                cell[0] += 1 if cap - occ >= 1 else 0
                cell[1] += 1
    training = {
        "days": len(seeds), "day_type": "weekday", "seeds": seeds,
        "sampling": "truth sampled every 10 minutes per side (idealised clean manual rounds)",
        "split": "chronological: first 20 synthetic days train, next 10 held out",
        "note": "Synthetic history only. Weekend has no baseline, so weekend forecasts abstain.",
    }
    return table, training


def baseline_fixture(loop: Loop, contract_version: str) -> dict:
    table, training = build_table(loop, range(TRAIN_DAYS))
    return {
        "kind": "baseline", "contract_version": contract_version, "namespace": "synthetic",
        "model_version": MODEL_VERSION, "bin_minutes": BIN_MIN, "min_support": MIN_SUPPORT,
        "smoothing": "pooled with neighbouring 15-minute bins, Laplace (k+1)/(n+2)",
        "label": "P(at least one usable vacancy) by 15-minute time-of-week bin. Synthetic history.",
        "training": training, "table": table,
    }


def _brier(pairs):
    return sum((p - y) ** 2 for p, y in pairs) / len(pairs) if pairs else None


def evaluate(loop: Loop, baseline: dict) -> dict:
    table = baseline["table"]
    methods = ("B0_seasonal", "B1_persistence", "blend")
    rows = {m: {h: [] for h in HORIZONS_MIN} for m in methods}
    abstain = {m: {h: 0 for h in HORIZONS_MIN} for m in methods}
    common = {m: {h: [] for h in HORIZONS_MIN} for m in methods}
    for day in range(TRAIN_DAYS, TRAIN_DAYS + HOLDOUT_DAYS):
        cfg, seed, sim, caps = run_day(loop, day)
        timeline = occupancy_timeline(caps, sim.events)
        obs, _ = generate_observations(f"holdout-{day}", cfg, seed, caps, sim.events, loop.geometry_version)
        for as_of in range(6 * 3600, 23 * 3600, 15 * 60):
            latest = ingest(obs, caps, as_of)["latest"]
            for h in HORIZONS_MIN:
                target = as_of + h * 60
                if target >= cfg["duration_s"]:
                    continue
                for sid in loop.segments:
                    occ, cap = value_at(timeline[sid], target)
                    y = 1 if cap - occ >= 1 else 0
                    preds = {
                        "B0_seasonal": b0(table, sid, "weekday", target)[0],
                        "B1_persistence": persistence_only(latest.get(sid), as_of, target),
                        "blend": forecast(sid, as_of, target, latest.get(sid), table, "weekday")["p"],
                    }
                    for m, p in preds.items():
                        if p is None:
                            abstain[m][h] += 1
                        else:
                            rows[m][h].append((p, y))
                    if all(p is not None for p in preds.values()):
                        for m, p in preds.items():
                            common[m][h].append((p, y))
    report = {"methods": {}, "horizons_min": list(HORIZONS_MIN), "holdout_days": HOLDOUT_DAYS,
              "label": "SYNTHETIC held-out evaluation. Not local accuracy; the simulator is scored against itself."}
    for m in methods:
        report["methods"][m] = {}
        for h in HORIZONS_MIN:
            pairs = rows[m][h]
            high = [(p, y) for p, y in pairs if band(p) == "high"]
            calib = []
            for lo in [i / 10 for i in range(10)]:
                cell = [(p, y) for p, y in pairs if lo <= p < lo + 0.1 or (lo == 0.9 and p == 1.0)]
                if cell:
                    calib.append({"bin": f"{lo:.1f}-{lo + 0.1:.1f}", "n": len(cell),
                                  "mean_p": round(sum(p for p, _ in cell) / len(cell), 3),
                                  "observed": round(sum(y for _, y in cell) / len(cell), 3)})
            report["methods"][m][str(h)] = {
                "n_scored": len(pairs), "n_abstained": abstain[m][h],
                "coverage": round(len(pairs) / max(1, len(pairs) + abstain[m][h]), 3),
                "brier": round(_brier(pairs), 4) if pairs else None,
                "brier_common_subset": round(_brier(common[m][h]), 4) if common[m][h] else None,
                "n_common_subset": len(common[m][h]),
                "false_high_confidence_rate": round(sum(1 for _, y in high if y == 0) / len(high), 4) if high else None,
                "n_high": len(high), "calibration": calib,
            }
    return report
