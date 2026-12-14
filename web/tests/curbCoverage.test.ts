import {expect,it} from "vitest";
import {pointInRing} from "../src/scene/models";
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

it("keeps the eight calibrated roof cameras framed on distinct residential bays",async()=>{
  const {cameraMounts,curbFieldOfView,curbFrameWidth}=await import("../src/scene/curbCamera");
  const {neighborhoodSpaces}=await import("../src/domain/neighborhood");
  const mounts=cameraMounts(neighborhoodSpaces(site,geometry),site);
  expect(mounts).toHaveLength(8);
  expect(new Set(mounts.map(m=>m.bay.seed)).size).toBe(8);
  expect(mounts.find(m=>m.bay.street==="Boller Avenue")?.tower).toBe("B10");
  for(const m of mounts){
    expect(streetCoverage(site,m.bay.street)(...m.bay.at)).toBe(true);
    for(const aspect of [16/9,4/3]){
      const halfVerticalAngle=curbFieldOfView(aspect)*Math.PI/360;
      const width=2*m.eye.distanceTo(m.aim)*Math.tan(halfVerticalAngle)*aspect;
      expect(width).toBeCloseTo(curbFrameWidth(m));
      expect(width).toBeGreaterThan(225);
    }
    const pitch=Math.atan2(m.eye.y-m.aim.y,Math.hypot(m.eye.x-m.aim.x,m.eye.z-m.aim.z))*180/Math.PI;
    expect(m.eye.y).toBeGreaterThan(60);
    const roof=site.buildings.find(b=>b.building_id===m.tower)!;
    expect(pointInRing(m.base.x,-m.base.z,roof.footprint)).toBe(true);
    expect(m.eye.y).toBeCloseTo(roof.height_m+2.5);
    expect(pitch).toBeGreaterThan(25);expect(pitch).toBeLessThan(65);
  }
});
