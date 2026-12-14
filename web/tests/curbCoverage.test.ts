import {expect,it} from "vitest";
import {geometry,readJson} from "./load";
import type {SiteFixture} from "../src/contract/types";
import {isHighway,streetCoverage} from "../src/domain/cameraCoverage";
import {trafficAt,trafficLanes} from "../src/domain/traffic";
const site=readJson<SiteFixture>("site.json");
it("separates the residential frontage from the parallel freeway and its ramps",()=>{
  const coverage=streetCoverage(site,"Hutchinson River Parkway East");
  const frontage=site.roads.find(r=>r.name==="Hutchinson River Parkway East")!;
  expect(coverage(...frontage.line[1]!)).toBe(true);
  const freeway=site.roads.filter(r=>isHighway(r.kind)&&r.name==="Hutchinson River Parkway");
  expect(freeway.length).toBeGreaterThan(0);
  expect(freeway.every(r=>r.line.every(p=>!coverage(...p)))).toBe(true);
  expect(isHighway("motorway_link")).toBe(true);
});
it("does not apply the frontage count to highway vehicles",()=>{
  const lanes=trafficLanes(site,geometry.roads);
  const original=trafficAt(lanes,42,.65,10000).filter(c=>c.highway);
  const measured=trafficAt(lanes,42,.65,10000,{quarterHour:0,contains:()=>true}).filter(c=>c.highway);
  expect(original.length).toBeGreaterThan(0);expect(measured).toEqual(original);
});
