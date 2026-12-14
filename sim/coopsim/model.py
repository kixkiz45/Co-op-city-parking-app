"""M1: a logistic-regression forecast trained on the six-month synthetic history, scored against
the B0/B1 blend on a chronological hold-out (the last six weeks).

Same question as the blend: P(at least one usable vacancy on this side at the target time), given
the counts received by as_of. Unlike the blend it also knows the date: weekend, holiday, school day,
posted rules in force at the target time, and the day's synthetic weather. Stdlib only (sparse
features, AdaGrad), so the run is deterministic and needs no installs.

Everything is synthetic: the simulator is scored against itself. This is not local accuracy.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass

from .forecast import BIN_MIN, MIN_SUPPORT, band, forecast, ingest, persistence_only, status, b0
from .engine import simulate
from .geometry import Loop
from datetime import datetime

from .calendar import day_status
from .history import TZ, DayWeather, HistoryDay, day_weather, history_days
from .observe import generate_observations
from .replay import occupancy_timeline, value_at
from .rules import DayRules

MODEL_VERSION = "m1-logreg-1.0.0"
TRAIN_DAYS = 140  # 2026-06-01 .. 2026-10-18
HORIZONS_MIN = (15, 30, 60)
EPOCHS = 4
L2 = 1e-5
LR = 0.15
SAMPLE_EVERY_S = 15 * 60


@dataclass(frozen=True)
class DayInfo:
    """What M1 knows about the day: the calendar, the weather and the posted rules."""
    weekend: bool  # Saturday, Sunday or a major (meter) holiday
    holiday: str | None
    school_day: bool
    month: int
    weather: DayWeather
    rules: DayRules


def day_info(loop: Loop, cfg: dict) -> DayInfo:
    """For any scenario config (history day or demo scenario), from its local start date."""
    d = datetime.fromisoformat(cfg["start_utc"].replace("Z", "+00:00")).astimezone(TZ).date()
    st = day_status(d)
    rules = DayRules(loop.curb_rules, cfg)
    return DayInfo(d.weekday() >= 5 or st.meters_suspended, st.holiday, rules.school_day, d.month, day_weather(d), rules)


@dataclass
class DayRun:
    day: HistoryDay
    info: DayInfo
    timeline: dict
    observations: list
    caps: dict


def run(loop: Loop, day: HistoryDay) -> DayRun:
    sim = simulate(loop, day.cfg, day.seed)
    caps = {s: c.capacity_nominal for s, c in sim.curbs.items()}
    obs, _ = generate_observations(f"history-{day.date}", day.cfg, day.seed, caps, sim.events, loop.geometry_version)
    return DayRun(day, day_info(loop, day.cfg), occupancy_timeline(caps, sim.events), obs, caps)


def features(d: DayInfo, sid: str, as_of: int, target: int, latest: dict | None) -> list[str]:
    """Feature names; web/src/domain/model.ts builds the same list (checked by golden cases)."""
    kind = "weekend" if d.weekend else "weekday"
    hour = (target % 86400) // 3600
    f = ["bias", f"{sid}|{kind}|h{hour}", f"{kind}|h{hour}"]
    if d.holiday:
        f.append(f"{sid}|holiday")
    if d.school_day:
        f.append(f"{sid}|school|h{hour}")
    if d.month in (7, 8):
        f.append(f"{sid}|summer")
    wx = d.weather
    if wx.kind != "dry":
        f.append(f"{sid}|{wx.kind}")
        if wx.start_h * 3600 <= target <= (wx.start_h + wx.hours) * 3600:
            f.append(f"{sid}|{wx.kind}_now")
    if d.rules.closed(sid, target, "resident") is not None:
        f.append(f"{sid}|closed")
    m = d.rules.meters.get(sid)
    if m and m.start <= target < m.end:
        f.append(f"{sid}|meter")
    st = status(latest, as_of)
    h_min = (target - as_of) // 60
    f.append(f"obs:{st}|h{h_min}")
    if st in ("free", "full"):
        g = min(latest["usable_gap_count"], 3)
        age = (as_of - latest["observed_t"]) // 300  # 5-minute steps
        f += [f"obs:g{g}|h{h_min}", f"{sid}|obs:g{g}|h{h_min}", f"obs:g{g}|age{age}"]
    return f


def samples(r: DayRun):
    """(segment, as_of, target, latest, label) for every scored point of the day."""
    for as_of in range(6 * 3600, 23 * 3600, SAMPLE_EVERY_S):
        latest = ingest(r.observations, r.caps, as_of)["latest"]
        for h in HORIZONS_MIN:
            target = as_of + h * 60
            if target >= r.day.cfg["duration_s"]:
                continue
            for sid in sorted(r.caps):
                occ, cap = value_at(r.timeline[sid], target)
                yield sid, as_of, target, latest.get(sid), 1 if cap - occ >= 1 else 0


def _sigmoid(z: float) -> float:
    return 1 / (1 + math.exp(-z)) if z >= 0 else math.exp(z) / (1 + math.exp(z))


def train(rows: list[tuple[list[str], int]], seed: int = 1) -> dict[str, float]:
    w: dict[str, float] = {}
    g2: dict[str, float] = {}
    rng = random.Random(seed)
    order = list(range(len(rows)))
    for _ in range(EPOCHS):
        rng.shuffle(order)
        for i in order:
            feats, y = rows[i]
            p = _sigmoid(sum(w.get(k, 0.0) for k in feats))
            grad = p - y
            for k in feats:
                wk = w.get(k, 0.0)
                gk = grad + L2 * wk
                g2[k] = g2.get(k, 0.0) + gk * gk
                w[k] = wk - LR * gk / math.sqrt(g2[k] + 1e-8)
    return {k: round(v, 5) for k, v in sorted(w.items())}


def predict(w: dict[str, float], feats: list[str]) -> float:
    return _sigmoid(sum(w.get(k, 0.0) for k in feats))


def b0_tables(runs: list[DayRun]) -> dict:
    """The blend's time-of-week table, now with a weekend row, from the same training days."""
    nbins = 24 * 60 // BIN_MIN
    table: dict = {}
    for r in runs:
        kind = "weekend" if r.day.weekend else "weekday"
        round_s = r.day.cfg["observation"]["round_s"]
        for sid, tl in r.timeline.items():
            rows = table.setdefault(sid, {}).setdefault(kind, [[0, 0] for _ in range(nbins)])
            for t in range(0, r.day.cfg["duration_s"], round_s):
                occ, cap = value_at(tl, t)
                cell = rows[(t % 86400) // (BIN_MIN * 60)]
                cell[0] += 1 if cap - occ >= 1 else 0
                cell[1] += 1
    return table


def _metrics(pairs: list[tuple[float, int]], abstained: int) -> dict:
    n = len(pairs)
    if not n:
        return {"n_scored": 0, "n_abstained": abstained}
    high = [(p, y) for p, y in pairs if band(p) == "high"]
    calib = []
    for i in range(10):
        lo = i / 10
        cell = [(p, y) for p, y in pairs if lo <= p < lo + 0.1 or (i == 9 and p == 1.0)]
        if cell:
            calib.append({"bin": f"{lo:.1f}-{lo + .1:.1f}", "n": len(cell), "mean_p": round(sum(p for p, _ in cell) / len(cell), 3),
                          "observed": round(sum(y for _, y in cell) / len(cell), 3)})
    eps = 1e-6
    return {
        "n_scored": n, "n_abstained": abstained, "coverage": round(n / (n + abstained), 3),
        "brier": round(sum((p - y) ** 2 for p, y in pairs) / n, 4),
        "log_loss": round(-sum(y * math.log(max(p, eps)) + (1 - y) * math.log(max(1 - p, eps)) for p, y in pairs) / n, 4),
        "false_high_confidence_rate": round(sum(1 for _, y in high if y == 0) / len(high), 4) if high else None,
        "n_high": len(high), "base_rate": round(sum(y for _, y in pairs) / n, 3), "calibration": calib,
    }


def history_csv(runs: list[DayRun]) -> str:
    """The six months as a table: every side every 15 minutes (true occupancy, not observations)."""
    lines = ["date,weekday,day_type,holiday,school_day,weather,time,segment,occupied,capacity"]
    for r in runs:
        d = r.day
        head = f"{d.date},{d.weekday},{'weekend' if d.weekend else 'weekday'},{d.holiday or ''},{int(d.school_day)},{d.weather.kind}"
        for t in range(0, 86400, 15 * 60):
            for sid in sorted(r.timeline):
                occ, cap = value_at(r.timeline[sid], t)
                lines.append(f"{head},{t // 3600:02d}:{t % 3600 // 60:02d},{sid},{occ},{cap}")
    return "\n".join(lines) + "\n"


def compare(loop: Loop | None = None, runs: list[DayRun] | None = None) -> tuple[dict, dict]:
    """Train M1 on the first TRAIN_DAYS, score M1 and the blend on the rest. Returns (report, model)."""
    loop = loop or Loop.load()
    days = history_days()
    runs = runs or [run(loop, d) for d in days]
    train_runs, test_runs = runs[:TRAIN_DAYS], runs[TRAIN_DAYS:]
    rows = [(features(r.info, sid, a, t, lt), y) for r in train_runs for sid, a, t, lt, y in samples(r)]
    w = train(rows)
    table = b0_tables(train_runs)

    slices = ("all", "evening_rush", "weekday", "weekend_or_major_holiday", "other_holiday", "wet_day", "school_day")
    methods = ("blend", "M1")
    scored = {m: {s: {h: [] for h in HORIZONS_MIN} for s in slices} for m in methods}
    common = {m: {h: [] for h in HORIZONS_MIN} for m in methods}
    abst = {h: 0 for h in HORIZONS_MIN}
    for r in test_runs:
        d = r.day
        kind = "weekend" if d.weekend else "weekday"
        tags = ["all", "weekend_or_major_holiday" if d.weekend else "weekday"]
        if d.holiday and not d.weekend:
            tags.append("other_holiday")
        if d.weather.kind != "dry":
            tags.append("wet_day")
        if d.school_day:
            tags.append("school_day")
        for sid, a, t, lt, y in samples(r):
            h = (t - a) // 60
            pb = forecast(sid, a, t, lt, table, kind)["p"]
            pm = predict(w, features(r.info, sid, a, t, lt))
            for tag in tags + (["evening_rush"] if 17 * 3600 <= t < 21 * 3600 else []):
                scored["M1"][tag][h].append((pm, y))
                if pb is not None:
                    scored["blend"][tag][h].append((pb, y))
            if pb is None:
                abst[h] += 1
            else:
                common["blend"][h].append((pb, y))
                common["M1"][h].append((pm, y))

    report = {
        "label": "SYNTHETIC held-out comparison. The simulator is scored against itself; this is not local accuracy.",
        "model_version": MODEL_VERSION,
        "history": {"first_day": str(days[0].date), "last_day": str(days[-1].date), "days": len(days),
                    "train": f"{days[0].date} to {days[TRAIN_DAYS - 1].date} ({TRAIN_DAYS} days)",
                    "holdout": f"{days[TRAIN_DAYS].date} to {days[-1].date} ({len(days) - TRAIN_DAYS} days)",
                    "train_rows": len(rows), "features": len(w)},
        "horizons_min": list(HORIZONS_MIN), "slices": {},
    }
    for tag in slices:
        report["slices"][tag] = {
            m: {str(h): _metrics(scored[m][tag][h], abst[h] if (m == "blend" and tag == "all") else 0) for h in HORIZONS_MIN}
            for m in methods
        }
    report["common_subset"] = {m: {str(h): _metrics(common[m][h], 0) for h in HORIZONS_MIN} for m in methods}
    model = {"kind": "model", "namespace": "synthetic", "model_version": MODEL_VERSION, "weights": w,
             "label": "Logistic regression on six months of synthetic history. Synthetic only."}
    return report, model


def to_markdown(report: dict) -> str:
    hz = report["horizons_min"]
    hist = report["history"]
    out = [
        "# M1 (trained model) vs the B0/B1 blend",
        "",
        f"**{report['label']}**",
        "",
        f"History: {hist['days']} simulated days, {hist['first_day']} to {hist['last_day']}. "
        f"Trained on {hist['train']}; scored on {hist['holdout']}, which includes Election Day, Veterans Day and Thanksgiving. "
        f"{hist['train_rows']:,} training rows, {hist['features']} weights.",
        "",
        "Brier score (lower is better) by horizon. The blend abstains when it lacks evidence; M1 always answers, "
        "so the common-subset row compares both on exactly the same points.",
        "",
        "| Slice | Method | " + " | ".join(f"{h} min" for h in hz) + " | Coverage (60 min) | Has a space (60 min) |",
        "|---|---|" + "---|" * len(hz) + "---|---|",
    ]
    for tag, by_m in report["slices"].items():
        for m, by_h in by_m.items():
            cells = [str(by_h[str(h)].get("brier", "–")) for h in hz]
            out.append(f"| {tag.replace('_', ' ')} | {m} | " + " | ".join(cells) + f" | {by_h[str(hz[-1])].get('coverage', '–')} | {by_h[str(hz[-1])].get('base_rate', '–')} |")
    out += ["", "Common subset (points where the blend answered):", "",
            "| Method | " + " | ".join(f"{h} min Brier" for h in hz) + " | 60 min false high-confidence |",
            "|---|" + "---|" * len(hz) + "---|"]
    for m, by_h in report["common_subset"].items():
        out.append(f"| {m} | " + " | ".join(str(by_h[str(h)]["brier"]) for h in hz) + f" | {by_h[str(hz[-1])]['false_high_confidence_rate']} |")
    out += [
        "",
        "## Reading this",
        "",
        "- M1 knows things the blend does not: weekend or weekday, holidays, school days, which posted rule "
        "is in force at the arrival time, and the day's weather. The blend only has a weekday/weekend "
        "time-of-day table and the latest count.",
        "- The catch: the history comes from the same simulator, so M1 is partly learning the simulator's own "
        "rules back. Real counts would be messier, and the gap could shrink. Treat this as evidence the features "
        "are worth collecting, not as a promise about the real street.",
        "- The data: `data/history/occupancy-15min.csv.gz` (every side, every 15 minutes, six months) and "
        "`data/history/m1-weights.json`.",
        "",
        "Regenerate: `cd sim && python -m coopsim model`.",
        "",
    ]
    return "\n".join(out)
