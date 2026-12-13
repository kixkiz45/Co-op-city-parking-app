"""Seeded discrete-event simulator for the four-road loop (truth stream).

The simulator owns state; clients only replay its events. A driver who finds a side full tries the
next road, so pressure across roads is correlated through the *same* car, never drawn independently
per road. Each car is counted once: entered = seeking + parked + departing + exited at every instant.
"""

from __future__ import annotations

import heapq
import random
from dataclasses import dataclass, field
from typing import Callable

from .config import hhmm_to_s
from .geometry import Loop
from .rules import CLEAR_S, STAFF_PROFILE, DayRules

PARK_MIN_S = 5


@dataclass
class Vehicle:
    vid: str
    profile: str
    enter_t: int
    entry_id: str | None
    building_id: str | None
    tol: int
    max_roads: int
    targets: list[str] | None = None
    dwell_s: int | None = None
    depart_at: int | None = None
    follows_app: bool = False
    target_seg: str | None = None
    reason: str | None = None
    state: str = "pending"
    segment: str | None = None
    slot: int | None = None
    roads_searched: int = 0
    giving_up: bool = False
    park_t: int | None = None


@dataclass
class CurbState:
    capacity_nominal: int
    occupied: dict[int, str] = field(default_factory=dict)  # slot -> vehicle (claimed or parked)
    blocked: set[int] = field(default_factory=set)

    @property
    def capacity(self) -> int:
        return self.capacity_nominal - len(self.blocked)

    def free_slots(self) -> list[int]:
        return [k for k in range(self.capacity_nominal) if k not in self.occupied and k not in self.blocked]


class AppView:
    """What a naive app would show: the last observer round, visible after a delay.

    Used only for SIM-06 followers. It reads truth exactly as an observer round would, never the
    future, and is never written into fixtures as training truth.
    """

    def __init__(self, round_s: int, delay_s: int):
        self.round_s = round_s
        self.delay_s = delay_s
        self.rounds: list[tuple[int, dict[str, int]]] = []

    def record(self, t: int, free: dict[str, int]):
        self.rounds.append((t, free))

    def visible(self, t: int) -> dict[str, int] | None:
        seen = [free for (rt, free) in self.rounds if rt + self.delay_s <= t]
        return seen[-1] if seen else None


class Simulator:
    def __init__(self, loop: Loop, cfg: dict, seed: int, scenario_tag: str = ""):
        self.loop = loop
        self.cfg = cfg
        self.seed = seed
        self.rng_arrivals = random.Random(f"{seed}:arrivals")
        self.rng_choice = random.Random(f"{seed}:choice")
        self.duration = cfg["duration_s"]
        self.curbs = {sid: CurbState(seg.capacity) for sid, seg in loop.segments.items()}
        self.vehicles: dict[str, Vehicle] = {}
        self.events: list[dict] = []
        self._heap: list = []
        self._counter = 0
        self.app_view = AppView(cfg["observation"]["round_s"], 180)
        self._follower_rr = 0
        self.disruption_records: list[dict] = []
        self.rules = DayRules(loop.curb_rules, cfg)
        self.homes = sorted(b for b, rec in loop.buildings.items() if rec.get("home")) or sorted(loop.buildings)
        self.rng_rules = random.Random(f"{seed}:rules")

    # --- scheduling ---------------------------------------------------------------------
    def at(self, t: int, prio: int, fn: Callable[[int], None]):
        self._counter += 1
        heapq.heappush(self._heap, (t, prio, self._counter, fn))

    def emit(self, t: int, etype: str, **fields):
        event = {"t": t, "type": etype}
        event.update({k: v for k, v in fields.items() if v is not None})
        self.events.append(event)

    # --- population ---------------------------------------------------------------------
    def _uniform_s(self, rng: random.Random, window: list[str]) -> int:
        return rng.randint(hhmm_to_s(window[0]), hhmm_to_s(window[1]))

    def _poisson_times(self, rng: random.Random, rates: list, scale: float) -> list[int]:
        times = []
        for start, end, per_hour in rates:
            t0, t1 = hhmm_to_s(start), hhmm_to_s(end)
            lam = per_hour * scale / 3600.0
            if lam <= 0:
                continue
            t = t0 + rng.expovariate(lam)
            while t < t1:
                times.append(int(t))
                t += rng.expovariate(lam)
        return times

    def _choose_entry(self, rng: random.Random, building: str | None) -> str:
        # Drivers come in at the corner nearest home: the parkway for the west side, the north
        # corner for Loop North and East, and the side streets for the towers south of Loop South.
        faces = self.loop.buildings[building]["faces_road"] if building else "A"
        default = {"B": "E2", "C": "E2", "D": "E3"}.get(faces, "E1")
        preferred = self.cfg["entry_by_building"].get(building or "", default)
        if preferred not in self.loop.entries:
            preferred = "E1"
        if rng.random() < self.cfg["entry_preference_share"]:
            return preferred
        return rng.choice(sorted(e for e in self.loop.entries if e != preferred))

    def build_population(self):
        rng = self.rng_arrivals
        cfg = self.cfg
        scale = cfg.get("profile_scale", {})
        drafts: list[dict] = []

        # Overnight cars present at start.
        initial: list[tuple[str, int]] = []
        for sid, curb in self.curbs.items():
            n = round(curb.capacity_nominal * cfg["initial_occupancy"])
            for slot in sorted(rng.sample(range(curb.capacity_nominal), n)):
                initial.append((sid, slot))
        ov = cfg["overnight"]
        for sid, slot in initial:
            u = rng.random()
            if u < ov["morning_departure_share"]:
                depart = self._uniform_s(rng, ov["morning_window"])
            elif u < ov["morning_departure_share"] + ov["midday_departure_share"]:
                depart = self._uniform_s(rng, ov["midday_window"])
            else:
                depart = None
            drafts.append({"t": 0, "profile": "overnight", "initial": (sid, slot), "depart_at": depart})

        profiles = cfg["profiles"]
        w = profiles["worker_daytime"]
        for _ in range(round(w["count"] * scale.get("worker_daytime", 1.0))):
            drafts.append({
                "t": self._uniform_s(rng, w["arrival_window"]), "profile": "worker_daytime",
                "targets": list(w["targets"]), "depart_at": self._uniform_s(rng, w["depart_window"]),
                "max_roads": w["max_roads"], "tol": 400,
            })
        staff = profiles.get(STAFF_PROFILE)
        if staff and self.rules.school_day:
            for _ in range(round(staff["count"] * scale.get(STAFF_PROFILE, 1.0))):
                drafts.append({
                    "t": self._uniform_s(rng, staff["arrival_window"]), "profile": STAFF_PROFILE,
                    "targets": list(staff["targets"]), "depart_at": self._uniform_s(rng, staff["depart_window"]),
                    "max_roads": staff["max_roads"], "tol": 400,
                })
        for name in ("resident_errand", "visitor_short", "resident_evening", "shopper_metered"):
            p = profiles.get(name)
            if p is None:
                continue
            for t in self._poisson_times(rng, p["rates"], scale.get(name, 1.0)):
                drafts.append(self._resident_draft(rng, name, t, p))
        extra = cfg.get("extra_arrivals")
        if extra:
            p = profiles[extra["profile"]]
            for t in self._poisson_times(rng, extra["rates"], 1.0):
                d = self._resident_draft(rng, extra["profile"], t, p)
                d["reason"] = extra["reason"]
                drafts.append(d)

        drafts.sort(key=lambda d: (d["t"], 0 if d.get("initial") else 1, d.get("initial") or ("", 0)))
        for i, d in enumerate(drafts, start=1):
            vid = f"syn-{i:04d}"
            building = d.get("building")
            v = Vehicle(
                vid=vid, profile=d["profile"], enter_t=d["t"],
                entry_id=None if d.get("initial") else self._choose_entry(rng, building),
                building_id=building, tol=d.get("tol", 0), max_roads=d.get("max_roads", 4),
                targets=d.get("targets"), dwell_s=d.get("dwell_s"), depart_at=d.get("depart_at"),
                reason=d.get("reason"),
            )
            if v.profile == "resident_evening" and cfg["app_adoption"] > 0:
                v.follows_app = rng.random() < cfg["app_adoption"]
            self.vehicles[vid] = v
            if d.get("initial"):
                sid, slot = d["initial"]
                self.at(0, 0, lambda t, v=v, sid=sid, slot=slot: self._place_initial(t, v, sid, slot))
            else:
                self.at(v.enter_t, 2, lambda t, v=v: self._enter(t, v))

    def _resident_draft(self, rng: random.Random, name: str, t: int, p: dict) -> dict:
        # Residents head home to a tower; visitors and shoppers may be bound for the shops or the school too.
        pool = self.homes if name.startswith("resident") else sorted(self.loop.buildings)
        building = rng.choice(pool)
        lo, hi = p["walk_tolerance_m"]
        draft = {"t": t, "profile": name, "building": building, "tol": rng.randint(lo, hi), "max_roads": p["max_roads"]}
        if "dwell_min" in p:
            draft["dwell_s"] = rng.randint(p["dwell_min"][0] * 60, p["dwell_min"][1] * 60)
        if "target_mix" in p:
            # Each driver heads for one metered side first; after a lap they take anything legal.
            sides = sorted(p["target_mix"])
            draft["targets"] = rng.choices(sides, weights=[p["target_mix"][s] for s in sides])
        return draft

    # --- vehicle lifecycle --------------------------------------------------------------
    def _place_initial(self, t: int, v: Vehicle, sid: str, slot: int):
        self.emit(t, "enter", vehicle_id=v.vid, profile=v.profile, reason="present_at_start")
        self.curbs[sid].occupied[slot] = v.vid
        self._park(t, v, sid, slot)

    def _enter(self, t: int, v: Vehicle):
        v.state = "seeking"
        if v.follows_app:
            v.target_seg = self._recommend(t, v)
        self.emit(
            t, "enter", vehicle_id=v.vid, profile=v.profile, entry_id=v.entry_id, building_id=v.building_id,
            walk_tolerance_m=v.tol if v.profile not in ("worker_daytime", STAFF_PROFILE) else None,
            follows_app=True if v.follows_app else None, segment_id=v.target_seg, reason=v.reason,
        )
        first = self.loop.entries[v.entry_id]["first_road"]
        self._arrive_road(t, v, first)

    def _lap(self, v: Vehicle) -> int:
        return v.roads_searched // len(self.loop.road_order)

    def _walk(self, v: Vehicle, sid: str) -> int:
        return self.loop.walk_m[v.building_id][sid] if v.building_id else 0

    def _allowed(self, v: Vehicle, road: str, lap: int) -> list[str]:
        segs = [s.segment_id for s in self.loop.segments_on(road) if self.curbs[s.segment_id].free_slots()]
        if v.giving_up:
            return []
        if v.targets is not None:
            return [s for s in segs if s in v.targets] if lap == 0 else segs
        if v.follows_app and lap == 0 and v.target_seg:
            return [s for s in segs if s == v.target_seg]
        tol = v.tol * (self.cfg["lap_relax_factor"] if lap >= 1 else 1.0)
        best_possible = min(self.loop.walk_m[v.building_id].values())
        out = []
        for s in segs:
            walk = self._walk(v, s)
            if walk > tol:
                continue
            if lap == 0 and walk > best_possible + self.cfg["hold_out_slack_m"]:
                continue
            out.append(s)
        return out

    def _arrive_road(self, t: int, v: Vehicle, road: str):
        lap = self._lap(v)
        self.emit(t, "seek", vehicle_id=v.vid, road_id=road, lap=lap)
        allowed = [s for s in self._allowed(v, road, lap) if not self.rules.closed(s, t, v.profile)]
        v.roads_searched += 1
        road_obj = self.loop.roads[road]
        if allowed:
            if v.targets is not None:
                sid = min(allowed, key=lambda s: (v.targets.index(s) if s in v.targets else 99, s))
                slot = min(self.curbs[sid].free_slots())
            else:
                sid = min(allowed, key=lambda s: (self._walk(v, s), s))
                free = set(self.curbs[sid].free_slots())
                slot = next(k for k in self.loop.nearest_slots(v.building_id, sid) if k in free)
            self.curbs[sid].occupied[slot] = v.vid  # committed once the driver sees the gap
            v.segment, v.slot = sid, slot
            d = max(PARK_MIN_S, round(road_obj.travel_s * self.loop.slot_s(sid, slot) / road_obj.length))
            self.at(t + d, 1, lambda t2, v=v: self._park(t2, v, v.segment, v.slot))
            return
        if v.roads_searched >= v.max_roads:
            v.giving_up = True
        nxt = self.loop.next_road(road)
        if v.giving_up and road in self.loop.exits_after_road:
            self.at(t + road_obj.travel_s, 3, lambda t2, v=v, road=road: self._exit(t2, v, road, "gave_up"))
            return
        reason = "heading_to_exit" if v.giving_up else ("no_acceptable_gap" if self._has_any_free(road) else "road_full")
        self.emit(t, "reroute", vehicle_id=v.vid, road_id=road, to_road_id=nxt, reason=reason)
        self.at(t + road_obj.travel_s, 2, lambda t2, v=v, nxt=nxt: self._arrive_road(t2, v, nxt))

    def _has_any_free(self, road: str) -> bool:
        return any(self.curbs[s.segment_id].free_slots() for s in self.loop.segments_on(road))

    def _park(self, t: int, v: Vehicle, sid: str, slot: int):
        v.state = "parked"
        v.segment, v.slot, v.park_t = sid, slot, t
        self.emit(t, "park", vehicle_id=v.vid, segment_id=sid, slot=slot, lap=self._lap(v) if v.entry_id else None)
        depart = v.depart_at
        if v.dwell_s is not None:
            depart = t + v.dwell_s
        if depart is not None and depart <= t:
            depart = t + 600
        reason = None
        closing = self.rules.closed(sid, t, v.profile)
        if closing is not None:
            # Committed to the gap just before the side closed: move again before the window.
            self.at(max(t + 300, min(closing.start - 60, t + 900)), 1, lambda t2, v=v, kind=closing.kind: self._depart(t2, v, kind))
            return
        deadline = self.rules.meter_deadline(sid, t)
        if deadline is not None and (depart is None or depart > deadline):
            # Most drivers move before the meter runs out; a few overstay by minutes.
            depart = deadline - self.rng_rules.randint(-600, 2 * 3600 if t < 6 * 3600 else 1800)
            depart = max(depart, t + 600)
            reason = "meter_limit"
        if depart is not None and depart < self.duration:
            self.at(depart, 1, lambda t2, v=v, reason=reason: self._depart(t2, v, reason))

    def _depart(self, t: int, v: Vehicle, reason: str | None = None):
        if v.state != "parked":
            return
        sid, slot = v.segment, v.slot
        del self.curbs[sid].occupied[slot]
        v.state = "departing"
        self.emit(t, "depart", vehicle_id=v.vid, segment_id=sid, slot=slot, reason=reason)
        road = self.loop.segments[sid].road_id
        road_obj = self.loop.roads[road]
        remaining = round(road_obj.travel_s * (1 - self.loop.slot_s(sid, slot) / road_obj.length))
        while road not in self.loop.exits_after_road:
            road = self.loop.next_road(road)
            remaining += self.loop.roads[road].travel_s
        self.at(t + max(remaining, PARK_MIN_S), 3, lambda t2, v=v, road=road: self._exit(t2, v, road, "left_area"))

    def _exit(self, t: int, v: Vehicle, road: str, reason: str):
        v.state = "exited"
        self.emit(t, "exit", vehicle_id=v.vid, exit_id=self.loop.exits_after_road[road], reason=reason)

    # --- SIM-06 app recommendation --------------------------------------------------------
    def _recommend(self, t: int, v: Vehicle) -> str | None:
        view = self.app_view.visible(t)
        if view is None or v.building_id is None:
            return None
        walks = self.loop.walk_m[v.building_id]
        cands = [s for s in view if walks[s] <= v.tol and view[s] > 0]
        if not cands:
            return None
        ranked = sorted(cands, key=lambda s: (-view[s], walks[s], s))
        if self.cfg["app_policy"] == "spread":
            # FR-06: when options are close, rotate between them instead of funnelling everyone.
            close = [s for s in ranked if view[s] >= 2 and view[s] >= view[ranked[0]] - 2][:3] or ranked[:1]
            self._follower_rr += 1
            return close[self._follower_rr % len(close)]
        return ranked[0]

    def _observe_round(self, t: int):
        self.app_view.record(t, {sid: len(c.free_slots()) for sid, c in self.curbs.items()})
        nxt = t + self.app_view.round_s
        if nxt < self.duration:
            self.at(nxt, 0, self._observe_round)

    # --- disruptions ----------------------------------------------------------------------
    def schedule_disruptions(self):
        for d in self.cfg.get("disruptions", []):
            start, end = hhmm_to_s(d["start"]), hhmm_to_s(d["end"])
            record = {
                "disruption_id": d["disruption_id"], "kind": d["kind"], "label": d["label"],
                "start_t": start, "end_t": end, "capacity_override": d.get("capacity_override"),
                "review_status": "synthetic_example",
                "provenance": "synthetic scenario injection (not a real closure announcement)",
            }
            if d.get("segment_id"):
                record["segment_id"] = d["segment_id"]
            self.disruption_records.append(record)
            if d["kind"] == "garage_interruption":
                self.at(start, 0, lambda t, d=d: self.emit(t, "disruption_start", disruption_id=d["disruption_id"], reason=d["kind"]))
                self.at(end, 0, lambda t, d=d: self.emit(t, "disruption_end", disruption_id=d["disruption_id"], reason=d["kind"]))
            else:
                self.at(start, 0, lambda t, d=d: self._reduce_capacity(t, d))
                self.at(end, 0, lambda t, d=d: self._restore_capacity(t, d))

    def _reduce_capacity(self, t: int, d: dict):
        curb = self.curbs[d["segment_id"]]
        want = d["capacity_override"]
        free = sorted(curb.free_slots(), reverse=True)
        cut = min(max(curb.capacity - want, 0), len(free))
        # Cones go only on free spaces: parked cars are never evicted, so occupancy <= capacity holds.
        curb.blocked.update(free[:cut])
        self.emit(t, "capacity_change", segment_id=d["segment_id"], capacity=curb.capacity,
                  requested_capacity=want, disruption_id=d["disruption_id"], reason="synthetic_cones")

    def _restore_capacity(self, t: int, d: dict):
        curb = self.curbs[d["segment_id"]]
        curb.blocked.clear()
        self.emit(t, "capacity_change", segment_id=d["segment_id"], capacity=curb.capacity,
                  disruption_id=d["disruption_id"], reason="cones_removed")

    def _extra_departures(self, t: int):
        extra = self.cfg["extra_departures"]
        parked = sorted(v.vid for v in self.vehicles.values() if v.state == "parked")
        rng = random.Random(f"{self.seed}:extra_departures")
        chosen = rng.sample(parked, round(len(parked) * extra["share_of_parked"]))
        t1 = hhmm_to_s(extra["window"][1])
        for vid in sorted(chosen):
            when = rng.randint(t, t1)
            self.at(when, 1, lambda t2, v=self.vehicles[vid]: self._depart(t2, v))

    # --- posted rules -----------------------------------------------------------------------
    def schedule_clear_outs(self):
        for sid, wins in self.rules.windows.items():
            for w in wins:
                if w.start - CLEAR_S >= 0:
                    self.at(w.start - CLEAR_S, 0, lambda t, sid=sid, w=w: self._clear_out(t, sid, w))

    def _clear_out(self, t: int, sid: str, w):
        """Cars on a side about to be swept (or become a school zone) move out before it starts."""
        for slot, vid in sorted(self.curbs[sid].occupied.items()):
            v = self.vehicles[vid]
            if v.state != "parked" or self.rules.exempt(w, v.profile):
                continue
            when = self.rng_rules.randint(t, w.start - 60)
            self.at(when, 1, lambda t2, v=v, kind=w.kind: self._depart(t2, v, kind))

    # --- run ------------------------------------------------------------------------------
    def run(self) -> list[dict]:
        self.build_population()
        self.schedule_disruptions()
        self.schedule_clear_outs()
        self.at(0, 0, self._observe_round)
        if self.cfg.get("extra_departures"):
            self.at(hhmm_to_s(self.cfg["extra_departures"]["window"][0]), 0, self._extra_departures)
        while self._heap:
            t, _, _, fn = heapq.heappop(self._heap)
            if t >= self.duration:
                break
            fn(t)
        for seq, event in enumerate(self.events):
            event["seq"] = seq
        return self.events


def simulate(loop: Loop, cfg: dict, seed: int) -> Simulator:
    sim = Simulator(loop, cfg, seed)
    sim.run()
    return sim
