import { describe, expect, test } from "vitest";
import { geometry } from "./load";
import { LoopGeometry } from "../src/domain/geometry";
import { SCHOOL_ROAD, SCHOOL_SIDE, schoolBusesAt } from "../src/scene/schoolBus";

const geo = new LoopGeometry(geometry);
const at = (h: number, m: number) => h * 3600 + m * 60;
const seg = geo.segment(SCHOOL_SIDE);

describe("school buses at P.S. 160", () => {
  test("none overnight, at midday or on days without school", () => {
    for (const t of [at(3, 0), at(12, 0), at(19, 0)]) expect(schoolBusesAt(geo, t, true)).toHaveLength(0);
    expect(schoolBusesAt(geo, at(7, 40), false)).toHaveLength(0);
  });

  test("three buses wait at the school-side curb in the morning, lights on", () => {
    const buses = schoolBusesAt(geo, at(7, 40), true);
    expect(buses).toHaveLength(3);
    for (const b of buses) {
      expect(b.loading).toBe(true);
      // On the school side of Loop South, within the posted school zone.
      const curb = geo.pointAt(SCHOOL_ROAD, 0, geo.sideOffset(SCHOOL_SIDE));
      const along = (b.x - curb[0]) * geo.direction(SCHOOL_ROAD)[0] + (b.y - curb[1]) * geo.direction(SCHOOL_ROAD)[1];
      expect(along).toBeGreaterThan(seg.from_s);
      expect(along).toBeLessThan(seg.to_s);
    }
    // Spaced out, one bus length or more apart.
    const [a, b] = buses;
    expect(Math.hypot(a!.x - b!.x, a!.y - b!.y)).toBeGreaterThan(12);
  });

  test("buses arrive one by one and drive in smoothly", () => {
    const early = schoolBusesAt(geo, at(7, 25) - 10, true);
    expect(early).toHaveLength(1);
    expect(early[0]!.loading).toBe(false);
    let prev = schoolBusesAt(geo, at(7, 25) - 29, true)[0]!;
    for (let s = 28; s > 0; s--) {
      const p = schoolBusesAt(geo, at(7, 25) - s, true)[0]!;
      expect(Math.hypot(p.x - prev.x, p.y - prev.y)).toBeLessThan(15);
      prev = p;
    }
  });

  test("afternoon dismissal has buses too, and they all leave", () => {
    expect(schoolBusesAt(geo, at(14, 40), true)).toHaveLength(3);
    expect(schoolBusesAt(geo, at(15, 5), true)).toHaveLength(0);
  });
});
