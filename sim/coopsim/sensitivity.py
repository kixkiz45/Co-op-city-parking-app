"""SIM-06: what happens when many drivers follow the same recommendation.

Sweeps adoption x policy x seeds on the SIM-06 config and reports search time, give-ups and how
concentrated followers were. A recommendation is never training truth; this is a policy comparison.
"""

from __future__ import annotations

from collections import Counter
from statistics import mean

from .config import merge, scenario_config
from .engine import simulate
from .geometry import Loop

ADOPTION = (0.0, 0.3, 0.6, 1.0)
POLICIES = ("naive", "spread")
SEEDS = tuple(range(5))


def outcome_metrics(sim) -> dict:
    enter_t, park_t, gave_up, laps0 = {}, {}, set(), set()
    for e in sim.events:
        vid = e.get("vehicle_id")
        if e["type"] == "enter" and e.get("profile") == "resident_evening":
            enter_t[vid] = e["t"]
        elif e["type"] == "park" and vid in enter_t:
            park_t[vid] = e["t"]
            if e.get("lap") == 0:
                laps0.add(vid)
        elif e["type"] == "exit" and e.get("reason") == "gave_up" and vid in enter_t:
            gave_up.add(vid)
    followers = [v for v in sim.vehicles.values() if v.follows_app]
    targets = Counter(v.target_seg for v in followers if v.target_seg)
    searched = [park_t[v] - enter_t[v] for v in park_t]
    return {
        "evening_arrivals": len(enter_t),
        "mean_search_s": round(mean(searched), 1) if searched else None,
        "gave_up_rate": round(len(gave_up) / max(1, len(enter_t)), 4),
        "first_lap_park_rate": round(len(laps0) / max(1, len(enter_t)), 4),
        "followers": len(followers),
        "top_target_share": round(targets.most_common(1)[0][1] / max(1, sum(targets.values())), 3) if targets else None,
    }


def sweep(loop: Loop) -> dict:
    spec, cfg = scenario_config("sim06-herding")
    results = []
    for policy in POLICIES:
        for adoption in ADOPTION:
            if adoption == 0.0 and policy != "naive":
                continue
            runs = [outcome_metrics(simulate(loop, merge(cfg, {"app_adoption": adoption, "app_policy": policy}), spec["seed"] + s))
                    for s in SEEDS]
            agg = {"policy": policy if adoption else "none", "adoption": adoption, "seeds": len(runs)}
            for key in ("mean_search_s", "gave_up_rate", "first_lap_park_rate", "top_target_share"):
                vals = [r[key] for r in runs if r[key] is not None]
                agg[key] = round(mean(vals), 4) if vals else None
                agg[key + "_range"] = [min(vals), max(vals)] if vals else None
            results.append(agg)
    return {"scenario": "sim06-herding", "label": "SYNTHETIC sensitivity sweep; illustrates herding, not real impact.", "results": results}


def to_markdown(report: dict) -> str:
    lines = [
        "# SIM-06 sensitivity: herding onto one recommendation",
        "",
        "> Synthetic. Five seeds per row. Shows a mechanism (everyone told the same side), not a measured effect.",
        "",
        "| Policy | Adoption | Mean search (s) | Gave up | Parked on first lap | Top side share of followers |",
        "| --- | --- | --- | --- | --- | --- |",
    ]
    for r in report["results"]:
        top = "-" if r["top_target_share"] is None else f'{r["top_target_share"]:.0%}'
        lines.append(
            f'| {r["policy"]} | {r["adoption"]:.0%} | {r["mean_search_s"]:.0f} | {r["gave_up_rate"]:.1%} | '
            f'{r["first_lap_park_rate"]:.0%} | {top} |'
        )
    lines += [
        "",
        "**Policies.** `naive` sends each follower to the side with the most gaps in the last visible observer round. "
        "`spread` rotates followers across sides that are within two gaps of the best (FR-06: offer a second option when choices are nearly tied).",
        "",
        "Regenerate: `cd sim && python -m coopsim sensitivity`.",
    ]
    return "\n".join(lines) + "\n"
