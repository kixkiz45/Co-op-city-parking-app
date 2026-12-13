/** AT-01 / SIM-07: conservation, bounds, seek/reconnect consistency. */
import { describe, expect, test } from "vitest";
import { Replay, ReplayError, checkConservation } from "../src/domain/replay";
import { SEGMENT_IDS } from "../src/contract/types";
import { index, scenario } from "./load";

describe.each(index.scenarios.map((s) => s.scenario_id))("%s", (id) => {
  const fx = scenario(id);
  const replay = new Replay(fx); // strict: throws on any invariant break while building checkpoints

  test("conserved and within capacity at every 5 minutes", () => {
    for (let t = 0; t <= fx.clock.duration_s; t += 300) checkConservation(replay.at(t));
  });

  test("seek is cursor-independent: forward, backward and fresh replays agree", () => {
    const times = [72000, 3600, 64800, 64800, 100, 86399];
    const fresh = (t: number) => new Replay(fx, 50).at(t);
    for (const t of times) {
      const a = replay.at(t);
      const b = fresh(t);
      expect(a.version).toBe(b.version);
      expect(a.occupancy).toEqual(b.occupancy);
      expect(a.counts).toEqual(b.counts);
    }
  });

  test("final occupancy matches the generator's stats", () => {
    const end = replay.at(fx.clock.duration_s);
    expect(end.occupancy).toEqual((fx.stats as { final_occupancy: unknown }).final_occupancy);
  });
});

describe("reconnect (SIM-07)", () => {
  const fx = scenario("sim07-irregular-replay");
  const replay = new Replay(fx);
  test("a shuffled, duplicated batch resumes to the same state as a straight replay", () => {
    const held = replay.at(14 * 3600);
    const target = 19 * 3600;
    const batch = fx.events.filter((e) => e.t <= target + 600);
    const messy = [...batch, ...batch.slice(-300)].reverse();
    const resumed = Replay.resume(held, messy, target);
    const straight = replay.at(target);
    expect(resumed.version).toBe(straight.version);
    expect(resumed.occupancy).toEqual(straight.occupancy);
    expect(resumed.capacity).toEqual(straight.capacity);
    expect(resumed.counts).toEqual(straight.counts);
  });
  test("a gap in the sequence is refused, not papered over", () => {
    const held = replay.at(14 * 3600);
    const gap = fx.events.filter((e) => e.seq > held.version + 1 && e.t < 15 * 3600);
    expect(() => Replay.resume(held, gap, 15 * 3600)).toThrow(ReplayError);
  });
  test("cones never push occupancy above the reduced capacity", () => {
    for (let t = 13 * 3600; t <= 20 * 3600; t += 60) {
      const s = replay.at(t);
      for (const seg of SEGMENT_IDS) expect(s.occupancy[seg]).toBeLessThanOrEqual(s.capacity[seg]);
    }
    expect(replay.at(14 * 3600).capacity["C-in"]).toBeLessThan(16);
  });
});
