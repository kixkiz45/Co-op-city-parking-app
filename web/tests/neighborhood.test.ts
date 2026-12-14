import { expect, it } from "vitest";
import { geometry, readJson } from "./load";
import type { SiteFixture } from "../src/contract/types";
import type { Lane } from "../src/domain/traffic";
import { clearTrafficPaths, neighborhoodSpaces, nearbyOpenings, spaceOpen } from "../src/domain/neighborhood";
const spaces = neighborhoodSpaces(readJson<SiteFixture>("site.json"), geometry);

it("covers the approaches to all ten towers and excludes freeway parking", () => {
  const towers = geometry.buildings.filter(b => b.home);
  expect(towers).toHaveLength(10);
  for (const tower of towers) expect(spaces.some(s => Math.hypot(s.at[0]-tower.entrance[0],s.at[1]-tower.entrance[1]) <= 250),tower.name).toBe(true);
  expect(spaces.some(s => s.street === "Hutchinson River Parkway")).toBe(false);
});
it("lists open spaces within the selected distance in nearest-first order", () => {
  const rows = nearbyOpenings(spaces,geometry.buildings[1]!.entrance,54000,250);
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.every(r => r.meters <= 250 && spaceOpen(r.space,54000))).toBe(true);
  expect(rows.map(r=>r.meters)).toEqual(rows.map(r=>r.meters).sort((a,b)=>a-b));
});

it("keeps angled bumpers and cross-street parking outside the swept vehicle body", () => {
  const lane: Lane = {pts:[[0,0],[20,0]],cum:[0,20],len:20,gap:50,phase:0,speed:8};
  const parallel = {street:"Frontage",at:[10,3] as [number,number],heading:0,seed:1};
  const angled = {...parallel,heading:Math.PI/2};
  const atCorner = {...parallel,at:[24,0] as [number,number]};
  expect(clearTrafficPaths([parallel,angled,atCorner],[lane])).toEqual([parallel]);
});

it("leaves most surrounding bays occupied through the evening rush", () => {
  for (let minute=17*60; minute<20*60; minute++) {
    expect(spaces.filter(space=>spaceOpen(space,minute*60)).length).toBeLessThan(spaces.length*.03);
  }
});
