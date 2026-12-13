/** VIS-02: the moving picture is a projection of the snapshot, never a second source of truth. */
import { describe, expect, test } from "vitest";
import { SEGMENT_IDS } from "../src/contract/types";
import { LoopGeometry } from "../src/domain/geometry";
import { MotionIndex } from "../src/domain/motion";
import { Replay } from "../src/domain/replay";
import { geometry, scenario } from "./load";

const geo = new LoopGeometry(geometry);

describe.each(["sim01-normal-weekday", "sim03-loop-full", "sim07-irregular-replay"])("%s", (id) => {
  const fx = scenario(id);
  const replay = new Replay(fx);
  const motion = new MotionIndex(fx.events, geo);

  test("parked cars drawn = occupancy, on exactly their slot; every pose is finite", () => {
    for (let t = 0; t < fx.clock.duration_s; t += 1800 + 7) {
      const snap = replay.at(t);
      for (const animate of [true, false]) {
        const poses = motion.poses(snap, t + 0.5, animate);
        const active = [...snap.vehicles.values()].filter((v) => v.state !== "exited").length;
        expect(poses).toHaveLength(active);
        for (const p of poses) expect(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.heading)).toBe(true);
        const parked = poses.filter((p) => p.state === "parked");
        expect(parked).toHaveLength(SEGMENT_IDS.reduce((a, s) => a + snap.occupancy[s], 0));
        for (const seg of SEGMENT_IDS) {
          for (const [slot, vid] of snap.slots[seg]) {
            const [x, y] = geo.slotPoint(seg, slot);
            const p = parked.find((q) => q.id === vid)!;
            expect(Math.hypot(p.x - x, p.y - y)).toBeLessThan(1e-9);
          }
        }
      }
    }
  });

  test("moving cars stay on the loop (within the road band)", () => {
    // Distance from a point to the nearest of the four road centre lines.
    const toRoad = (x: number, y: number) =>
      Math.min(
        ...geometry.roads.map(({ start: [x1, y1], end: [x2, y2] }) => {
          const dx = x2 - x1;
          const dy = y2 - y1;
          const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
          return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
        }),
      );
    for (let t = 15 * 3600; t < 20 * 3600; t += 97) {
      for (const p of motion.poses(replay.at(t), t, true)) {
        if (p.state === "parked") continue;
        expect(toRoad(p.x, p.y)).toBeLessThan(geometry.road_width_m / 2 + 2);
      }
    }
  });
});
