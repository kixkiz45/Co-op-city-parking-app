import { describe, expect, test } from "vitest";
import type { SiteFixture } from "../src/contract/types";
import { CAR_LEN_M, TRAIN_CARS, TRAIN_PERIOD_S, TRAIN_SPEED_M_S, trainAt, tracks } from "../src/scene/railway";
import { readJson } from "./load";

const site = readJson<SiteFixture>("site.json");

describe("the train behind the towers", () => {
  test("the mapped Northeast Corridor joins into two long tracks", () => {
    const ts = tracks(site);
    expect(site.rails?.every((r) => r.name === "Northeast Corridor")).toBe(true);
    expect(ts.length).toBe(2);
    for (const t of ts) expect(t.len).toBeGreaterThan(450);
  });

  test("joins pieces that meet head to head, tail to tail or out of order", () => {
    const ts = tracks({ rails: [{ name: null, line: [[10, 0], [20, 0]] }, { name: null, line: [[30, 0], [20, 0]] }, { name: null, line: [[0, 0], [10, 0]] }] });
    expect(ts).toHaveLength(1);
    expect(ts[0]!.len).toBe(30);
  });

  test("a whole train passes, then the line is quiet until the next one", () => {
    const ts = tracks(site);
    const crossing = (ts[0]!.len + TRAIN_CARS * (CAR_LEN_M + 1)) / TRAIN_SPEED_M_S;
    expect(trainAt(ts, crossing / 2)).toHaveLength(TRAIN_CARS);
    expect(trainAt(ts, crossing + 30)).toHaveLength(0);
    expect(crossing).toBeLessThan(TRAIN_PERIOD_S);
  });

  test("cars keep their spacing and the next run goes the other way", () => {
    const ts = tracks(site);
    const a = trainAt(ts, 15);
    const b = trainAt(ts, TRAIN_PERIOD_S + 15);
    expect(Math.hypot(a[0]!.x - a[1]!.x, a[0]!.y - a[1]!.y)).toBeCloseTo(CAR_LEN_M + 1, 0);
    expect(Math.cos(a[0]!.heading - b[0]!.heading)).toBeLessThan(-0.9);
  });

  test("the same scenario second always shows the same train", () => {
    const ts = tracks(site);
    expect(trainAt(ts, 1234)).toEqual(trainAt(ts, 1234));
  });
});
