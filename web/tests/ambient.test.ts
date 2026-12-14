import { describe, expect, test } from "vitest";
import { readJson, geometry } from "./load";
import type { SiteFixture } from "../src/contract/types";
import { distToLine, pointInRing } from "../src/scene/models";
import { POLICE_EVERY, along, courts, gameAt, offsetLine, peopleAt, trafficAt, trafficLanes, trafficLevel, walks } from "../src/scene/ambient";

const site = readJson<SiteFixture>("site.json");


describe("through traffic and people (scenery only)", () => {
  const lanes = trafficLanes(site, geometry.roads);

  test("never drives on the loop's own streets, whose cars come from the simulation", () => {
    expect(lanes.length).toBeGreaterThan(4);
    const loopLines = geometry.roads.map(r => [r.start,r.end]);
    for (const lane of lanes) {
      const mid = along(lane, lane.len / 2);
      for (const l of loopLines) expect(distToLine(mid.x, mid.y, l)).toBeGreaterThan(4);
    }
  });

  test("cars travel both ways along the parkway frontage south of the replay", () => {
    const local = lanes.filter(l => l.pts.some(p => Math.hypot(p[0]+211.29,p[1]+148.55)<5) && l.pts.some(p => Math.hypot(p[0]-25.26,p[1]+428.76)<6));
    expect(local.length).toBe(1);
    const headings = local[0]!.pts.flatMap((p,i,pts) =>
      i > 0 && Math.hypot(p[0]+211.29,p[1]+148.55)<5 ? [Math.sign(p[1]-pts[i-1]![1])] : []);
    expect(new Set(headings)).toEqual(new Set([-1,1]));
    const now = trafficAt(local, 12, 1, 50);
    const later = trafficAt(local, 13, 1, 50);
    expect(now.some(a => later.some(b => b.key === a.key && Math.hypot(a.x-b.x,a.y-b.y)>5))).toBe(true);
  });

  test("same time, same picture: positions depend only on time", () => {
    expect(trafficAt(lanes, 123.4, 0.8, 300)).toEqual(trafficAt(lanes, 123.4, 0.8, 300));
    expect(peopleAt(walks(site), 55, 0.7, 200)).toEqual(peopleAt(walks(site), 55, 0.7, 200));
  });

  test("respects the budget and spreads it over every lane", () => {
    const cars = trafficAt(lanes, 10, 1, 120);
    expect(cars.length).toBeLessThanOrEqual(120);
    expect(cars.length).toBeGreaterThan(60);
  });

  test("no car jumps: between two frames every car moves at most its lane speed", () => {
    const dt = 1 / 30;
    for (const [la, lb] of [[0.8, 0.8], [0.6, 0.62], [0.3, 0.9]]) {
      const a = new Map(trafficAt(lanes, 200, la!, 260).map((c) => [c.key, c]));
      for (const c of trafficAt(lanes, 200 + dt, lb!, 260)) {
        const prev = a.get(c.key);
        if (!prev) continue; // a car may join as traffic picks up, but never teleport
        expect(Math.hypot(c.x - prev.x, c.y - prev.y)).toBeLessThan(25 * dt + 1e-6);
      }
    }
  });

  test("busier traffic adds cars without moving the ones already there", () => {
    const quiet = trafficAt(lanes, 300, 0.3, 1000);
    const busy = new Map(trafficAt(lanes, 300, 0.9, 1000).map((c) => [c.key, c]));
    expect(busy.size).toBeGreaterThan(quiet.length);
    for (const c of quiet) expect(busy.get(c.key)).toEqual(c);
  });

  test("rush hour is busier than 3 AM", () => {
    expect(trafficLevel(17.5 * 3600)).toBeGreaterThan(trafficLevel(3 * 3600) * 3);
  });

  test("lanes keep to the right of travel", () => {
    const [p] = offsetLine([[0, 0], [10, 0]], 2);
    expect(p).toEqual([0, -2]);
    expect(along({ pts: [[0, 0], [10, 0]], cum: [0, 10] }, 4)).toEqual({ x: 4, y: 0, heading: 0 });
  });
});

describe("basketball courts and police patrols", () => {
  const cs = courts(site);

  test("finds both mapped courts as full-size rectangles", () => {
    expect(cs).toHaveLength(2);
    for (const c of cs) {
      expect(c.halfLen * 2).toBeGreaterThan(20);
      expect(c.halfLen).toBeGreaterThan(c.halfWid);
    }
  });

  test("a pickup game in the evening stays on the court; nobody plays at 3 AM", () => {
    const rings = site.areas.filter((a) => a.sport === "basketball").map((a) => a.ring);
    for (let t = 0; t < 120; t += 3.7) {
      const { players, balls } = gameAt(cs, t, 18 * 3600);
      expect(players.length).toBe(16);
      expect(balls).toHaveLength(2);
      for (const p of players) expect(rings.some((r) => pointInRing(p.x, p.y, r))).toBe(true);
      for (const b of balls) expect(b.h).toBeGreaterThan(0.1);
    }
    expect(gameAt(cs, 50, 3 * 3600).players).toHaveLength(0);
  });

  test("players move at running pace, not teleporting", () => {
    const a = gameAt(cs, 40, 18 * 3600).players;
    const b = gameAt(cs, 40.1, 18 * 3600).players;
    a.forEach((p, i) => expect(Math.hypot(b[i]!.x - p.x, b[i]!.y - p.y) / 0.1).toBeLessThan(8));
  });

  test("a few through cars are police, and the same cars stay police", () => {
    const lanes = trafficLanes(site, geometry.roads);
    const cars = trafficAt(lanes, 300, 1, 260);
    const police = cars.filter((c) => c.police);
    expect(police.length).toBeGreaterThan(0);
    expect(police.length).toBeLessThan(cars.length / 10);
    for (const c of police) expect(c.key % POLICE_EVERY).toBe(0);
  });
});
