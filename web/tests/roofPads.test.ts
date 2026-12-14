import { expect, it } from "vitest";
import type { SiteFixture } from "../src/contract/types";
import { roofPads } from "../src/scene/civicBuildings";
import { pointInRing } from "../src/scene/models";
import { readJson } from "./load";

it("supports every corner of the four campus AC units on the U-shaped school roof",()=>{
  const campus=readJson<SiteFixture>("site.json").buildings.find(b=>b.name==="11x160 Campus")!;
  const pads=roofPads(campus.footprint,3.2,4);
  expect(pads).toHaveLength(4);
  for(const [x,y] of pads){
    for(const dx of [-2.25,2.25])for(const dy of [-1.25,1.25]){
      expect(pointInRing(x+dx,y+dy,campus.footprint)).toBe(true);
    }
  }
});
