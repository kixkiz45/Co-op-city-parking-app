/** VIS-04 / VIS-06 / AT-04: example car follows the same rules and can fail; ghost is a route, not tracking. */
import { describe, expect, test } from "vitest";
import { findExampleCar, ghostRoute } from "../src/domain/arrival";
import { LoopGeometry } from "../src/domain/geometry";
import { MotionIndex } from "../src/domain/motion";
import { geometry, scenario } from "./load";

const geo = new LoopGeometry(geometry);

describe("watch my arrival", () => {
  test("picks a simulated arrival after the chosen time, matching building and entry when possible", () => {
    const fx = scenario("sim05-now-vs-arrival");
    const m = new MotionIndex(fx.events, geo);
    const car = findExampleCar(fx.events, (id) => m.eventsOf(id), "B2", "E1", fx.demo.now_t + 3600)!;
    expect(car.vehicleId).toMatch(/^syn-/);
    expect(car.enterT).toBeGreaterThanOrEqual(fx.demo.now_t + 3600);
    expect(car.matchedBuilding).toBe(true);
    expect(["parked", "gave_up"]).toContain(car.outcome.kind);
  });

  test("the demo is not rigged to win: in a full loop some example cars give up", () => {
    const fx = scenario("sim03-loop-full");
    const m = new MotionIndex(fx.events, geo);
    const kinds = new Set<string>();
    for (let t = 17 * 3600; t < 22 * 3600; t += 300) {
      for (const b of ["B1", "B2", "B3", "B4"] as const) kinds.add(findExampleCar(fx.events, (id) => m.eventsOf(id), b, "E1", t)?.outcome.kind ?? "none");
    }
    expect(kinds.has("gave_up")).toBe(true);
    expect(kinds.has("parked")).toBe(true);
  });
});

describe("arrival preview ghost", () => {
  test("route starts at the entry corner and ends on the recommended side", () => {
    const r = ghostRoute(geo, "E1", "B-in", "B2");
    expect(r.points[0]).toEqual(geo.pointAt("A", 0));
    const last = r.points[r.points.length - 1]!;
    expect(last).toEqual(r.at);
    // The preview car sits on the recommended curb line.
    const [[x1, y1], [x2, y2]] = geo.segment("B-in").local_line;
    const cross = (x2 - x1) * (r.at[1] - y1) - (y2 - y1) * (r.at[0] - x1);
    expect(Math.abs(cross) / Math.hypot(x2 - x1, y2 - y1)).toBeLessThan(1e-6);
  });
});
