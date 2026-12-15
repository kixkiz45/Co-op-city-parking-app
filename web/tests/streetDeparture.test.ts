import {expect,it} from "vitest";
import {streetDeparture} from "../src/domain/streetDeparture";
const space={street:"Hunter Avenue",seed:0,heading:0,at:[0,0] as [number,number]};
it("requires three observed cycles and excludes staged or empty bays",()=>{
  const predict=(t:number,staged=new Set<number>())=>streetDeparture([space],space.street,t,staged);
  expect(predict(3540)).toBeUndefined();
  expect(predict(4740)?.minutes).toBe(1);
  expect(predict(4740,new Set([0]))).toBeUndefined();
  expect(predict(4800)).toBeUndefined();
});
