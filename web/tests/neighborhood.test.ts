import { expect, it } from "vitest";
import { geometry, readJson } from "./load";
import type { SiteFixture } from "../src/contract/types";
import { neighborhoodSpaces, nearbyOpenings, spaceOpen } from "../src/domain/neighborhood";
const spaces = neighborhoodSpaces(readJson<SiteFixture>("site.json"), geometry);

it("covers the approaches to all ten towers and excludes freeway parking", () => {
  const towers = geometry.buildings.filter(b => b.home);
  expect(towers).toHaveLength(10);
  for (const tower of towers) expect(nearbyOpenings(spaces,tower.entrance,54000,250).length,tower.name).toBeGreaterThan(0);
  expect(spaces.some(s => s.street === "Hutchinson River Parkway")).toBe(false);
});
it("lists open spaces within the selected distance in nearest-first order", () => {
  const rows = nearbyOpenings(spaces,geometry.buildings[1]!.entrance,54000,250);
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.every(r => r.meters <= 250 && spaceOpen(r.space,54000))).toBe(true);
  expect(rows.map(r=>r.meters)).toEqual(rows.map(r=>r.meters).sort((a,b)=>a-b));
});
