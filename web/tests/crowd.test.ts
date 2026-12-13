import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { mixOrder, type CastMember } from "../src/scene/crowd";
import { detailedPeople } from "../src/scene/LoopScene";

const manifest = JSON.parse(readFileSync(resolve(__dirname, "../public/people/manifest.json"), "utf8")) as { people: CastMember[] };
const darker = (ps: CastMember[]) => ps.filter((p) => p.skin !== "none").length;

describe("Rocketbox cast", () => {
  test("40 people: men, women, kids and joggers, a little over half Black or brown", () => {
    const ps = manifest.people;
    expect(ps).toHaveLength(40);
    expect(darker(ps) / ps.length).toBeCloseTo(0.55, 2);
    expect(ps.filter((p) => p.age === "child").length).toBeGreaterThanOrEqual(4);
    expect(ps.filter((p) => p.role === "jogger").length).toBeGreaterThanOrEqual(4);
    expect(new Set(ps.map((p) => p.sex))).toEqual(new Set(["f", "m"]));
  });

  test("every leading slice keeps the mix, so Medium's 12 look like High's 40", () => {
    const order = mixOrder(manifest.people);
    for (const n of [5, 12, 20, 40]) {
      const share = darker(order.slice(0, n)) / n;
      expect(share).toBeGreaterThanOrEqual(0.5);
      expect(share).toBeLessThanOrEqual(0.6);
    }
    expect(new Set(order.map((p) => p.id)).size).toBe(40);
  });

  test("graphics tiers: no detailed people on Low, a dozen on Medium, up to 40 on High", () => {
    expect(detailedPeople(2, false)).toBe(0);
    expect(detailedPeople(3, false)).toBe(0);
    expect(detailedPeople(1, true)).toBe(12);
    expect(detailedPeople(0, false)).toBe(40);
    expect(detailedPeople(0, true)).toBeLessThan(40);
  });
});
