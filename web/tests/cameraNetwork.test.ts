import {expect,it} from "vitest";
import {CameraNetwork} from "../src/domain/cameraNetwork";
const bay={seed:10,at:[0,0] as [number,number],heading:0,street:"Hunter Avenue"};

it("shares visible bays across cameras and records an overlapping observation once",()=>{
  const hub=new CameraNetwork();
  expect(hub.observe(bay,true,[1,2],0)).toBeNull();
  expect(hub.forCamera(0,0).shared.map(r=>r.sources)).toEqual([[1,2]]);
  expect(hub.forCamera(1,0).direct).toHaveLength(1);
  expect(hub.observe(bay,false,[1,2],1)?.reading.occupied).toBe(false);
  expect(hub.observe(bay,false,[2],2)).toBeNull();
  expect(hub.observe(bay,true,[2],3)?.refill).toBe(2);
});
it("does not infer turnover or vacancy during a coverage gap",()=>{
  const hub=new CameraNetwork();
  hub.observe(bay,true,[1],0);hub.observe(bay,false,[1],1);
  expect(hub.observe(bay,true,[],2)).toBeNull();
  expect(hub.forCamera(0,5).shared).toHaveLength(0);
  expect(hub.observe(bay,true,[1],8)).toBeNull();
});
