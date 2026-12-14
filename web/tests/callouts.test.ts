import { describe, expect, test } from "vitest";
import { SEGMENT_IDS } from "../src/contract/types";
import { planArrival } from "../src/domain/plan";
import { Replay } from "../src/domain/replay";
import { COLOR, curbCallouts, openSlots, sceneHud } from "../src/ui/colors";
import { baseline, geometry, scenario } from "./load";

const fx = scenario("sim05-now-vs-arrival");
const d = fx.demo;
const snap = new Replay(fx).at(d.now_t);
const plan = planArrival({ fixture: fx, geometry, baseline }, { asOf: d.now_t, targetT: d.now_t + d.eta_min * 60, building: d.building_id, walkToleranceM: d.walk_tolerance_m, entry: "E1" });

describe("open curb spaces in the 3D view", () => {
  test("open slots are exactly the empty spaces, and add up to capacity minus parked cars", () => {
    const open = openSlots(snap);
    for (const seg of SEGMENT_IDS) {
      expect(open[seg].length).toBe(snap.capacity[seg] - snap.occupancy[seg]);
      for (const slot of open[seg]) expect(snap.slots[seg].has(slot)).toBe(false);
    }
  });

  test("simulation callouts match the open-slot count on every side, one callout per street", () => {
    const open = openSlots(snap);
    const callouts = curbCallouts("simulation", plan, snap, (r) => `Street ${r}`);
    expect(Object.keys(callouts).sort()).toEqual(["A", "B", "C", "D"]);
    for (const seg of SEGMENT_IDS) {
      const [road, io] = seg.split("-");
      const row = callouts[road!]!.sides.find((s) => s.side === (io === "in" ? "inside" : "outside"))!;
      expect(row.value).toBe(open[seg].length === 0 ? "Full" : `${open[seg].length} open`);
      expect(row.color).toBe(open[seg].length === 0 ? COLOR.full : open[seg].length <= 2 ? COLOR.partial : COLOR.free);
    }
  });

  test("the forecast callout shows the chance, never a count", () => {
    const callouts = curbCallouts("arrival_forecast", plan, snap, (r) => r);
    for (const side of plan.sides) {
      const [road, curb] = side.segment.split("-");
      const value = callouts[road!]!.sides.find(s => s.side === (curb === "in" ? "inside" : "outside"))!.value;
      if (side.closedBy) expect(value).toBe(side.closedBy);
      else expect(value).toMatch(/^(\d+%|No estimate)$/);
    }
  });

  test("the live counter over the map is the total of open spaces", () => {
    const total = Object.values(openSlots(snap)).reduce((n, l) => n + l.length, 0);
    expect(sceneHud("simulation", plan, snap, "6:05 PM").value).toBe(String(total));
    expect(sceneHud("arrival_forecast", plan, snap, "6:05 PM").label).toContain("6:05 PM");
  });
});
