import { describe, expect, test } from "vitest";
import type { SiteFixture } from "../src/contract/types";
import { SEGMENT_IDS } from "../src/contract/types";
import { LoopGeometry } from "../src/domain/geometry";
import { landmarks, originFromGps } from "../src/domain/origin";
import { planArrival } from "../src/domain/plan";
import { buildRoadGraph, driveTimes, toLocal } from "../src/domain/route";
import { baseline, geometry, readJson, scenario } from "./load";

const site = readJson<SiteFixture>("site.json");
const geo = new LoopGeometry(geometry);
const graph = buildRoadGraph(site);
const curbs = SEGMENT_IDS.map((s) => geo.midpoint(s));

describe("driving times over the real streets", () => {
  test("a one-way street is only driven forwards", () => {
    const g = buildRoadGraph({ roads: [{ kind: "residential", name: "x", width_m: 7, oneway: true, line: [[0, 0], [100, 0]] }] });
    const [ahead] = driveTimes(g, [10, 0], [[90, 0]]);
    const [behind] = driveTimes(g, [90, 0], [[10, 0]]);
    expect(ahead!.s).toBeCloseTo(80 / 7, 3);
    expect(behind!.s).toBeNull();
  });

  test("every curb side on the loop is reachable from every landmark", () => {
    for (const l of landmarks(site, geometry)) {
      for (const r of driveTimes(graph, l.at, curbs)) {
        expect(r.s, l.label).not.toBeNull();
        expect(r.s!).toBeLessThan(600);
      }
    }
  });

  test("a side next to you is quicker to reach than the far side of the loop", () => {
    const school = landmarks(site, geometry).find((l) => l.label === "P.S. 160 school")!;
    const times = Object.fromEntries(SEGMENT_IDS.map((s, i) => [s, driveTimes(graph, school.at, [curbs[i]!])[0]!.s!]));
    expect(times["D-out"]).toBeLessThan(times["B-in"]!);
  });

  test("the route starts where you are and ends at the curb", () => {
    const shops = landmarks(site, geometry).find((l) => l.label === "Section 5 shops")!;
    const [r] = driveTimes(graph, shops.at, [curbs[0]!]);
    expect(r!.path.length).toBeGreaterThan(1);
    const end = r!.path[r!.path.length - 1]!;
    expect(Math.hypot(end[0] - curbs[0]![0], end[1] - curbs[0]![1])).toBeLessThan(10);
  });
});

describe("saying where you are", () => {
  test("GPS converts to the loop's frame and refuses fixes far away or too vague", () => {
    expect(toLocal(site.anchor, site.anchor.lat, site.anchor.lon)).toEqual([0, 0]);
    const north = toLocal(site.anchor, site.anchor.lat + 0.001, site.anchor.lon);
    expect(north[1]).toBeCloseTo(110.6, 0);
    expect(originFromGps(site.anchor, site.anchor.lat + 0.001, site.anchor.lon, 20).ok).toBe(true);
    expect(originFromGps(site.anchor, site.anchor.lat + 0.05, site.anchor.lon, 20).ok).toBe(false);
    expect(originFromGps(site.anchor, site.anchor.lat, site.anchor.lon, 900).ok).toBe(false);
  });

  test("landmarks name places, never a house number", () => {
    const ls = landmarks(site, geometry);
    expect(ls.length).toBeGreaterThanOrEqual(8);
    for (const l of ls) {
      expect(l.label).not.toMatch(/(^|\s)\d+\s+[A-Z][a-z]+\s+(Place|Avenue|Lane|Loop|Boulevard)/); // street number
      expect(l.label).not.toMatch(/\b\d{5}\b/); // zip code
    }
  });
});

describe("ranking from where you are", () => {
  const fx = scenario("sim05-now-vs-arrival");
  const d = fx.demo;
  const ctx = { fixture: fx, geometry, baseline };
  const base = { asOf: d.now_t, targetT: d.now_t, building: d.building_id, walkToleranceM: 300, entry: "E1" as const };

  test("each side is forecast for the moment you could reach it", () => {
    const driveS = Object.fromEntries(SEGMENT_IDS.map((s, i) => [s, 60 + i * 30]));
    const plan = planArrival(ctx, { ...base, driveS });
    for (const side of plan.sides) {
      expect(side.reachT).toBe(base.targetT + driveS[side.segment]!);
      expect(side.forecast.target_t).toBe(side.reachT);
    }
  });

  test("a side you cannot drive to is never recommended", () => {
    const driveS = Object.fromEntries(SEGMENT_IDS.map((s) => [s, 60]));
    const first = planArrival(ctx, { ...base, driveS }).best!.segment;
    const plan = planArrival(ctx, { ...base, driveS: { ...driveS, [first]: null } });
    expect(plan.best?.segment).not.toBe(first);
    expect(plan.ranked.some((s) => s.segment === first)).toBe(false);
  });

  test("being much closer can win over a slightly better chance farther away", () => {
    const even = Object.fromEntries(SEGMENT_IDS.map((s) => [s, 120]));
    const plan = planArrival(ctx, { ...base, driveS: even });
    const runnerUp = plan.ranked[1]!.segment;
    const near = planArrival(ctx, { ...base, driveS: { ...even, [runnerUp]: 10 } });
    expect(near.best!.segment).toBe(runnerUp);
  });
});
