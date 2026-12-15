import {it,expect} from "vitest";
import {CameraTrainer,learnedCounts,bucket,calibrate} from "../src/domain/cameraLearning";
import {type StreetFrame} from "../src/domain/cameraData";
import {staffExit,parkingCycle,speedFactor,arrivals,type Conditions} from "../src/domain/lifecycle";
import {streetServices} from "../src/scene/streetServices";
import {LoopGeometry} from "../src/domain/geometry";
import {schoolFacingHeading} from "../src/domain/schoolFrontage";
import {geometry} from "./load";

const c:Conditions={date:"20261110",scenario:"test",holiday:false,school:true,sweeping:false,weather:"clear"};
const frame=(minute:number):StreetFrame=>({
  recorded:"test",source:"simulation",seconds:minute*60,conditions:c,minute,cameras:["a","b","c"],
  tracks:Array.from({length:12},(_,i)=>({x:i,y:1,key:i===0&&minute>=3?"new":String(i),street:"A-in",bay:"A-in-"+i,heading:0,
    sources:["a","b","c"],status:i===1&&minute===2?"Vacant":"Parked"}))
});
it("trains once per visible bay, including a refill, and never uses a future result",()=>{
  const trainer=new CameraTrainer();
  for(let i=0;i<5;i++){expect(trainer.accept(frame(i))).toBeUndefined();trainer.accept(frame(i));}
  const sample=trainer.accept(frame(5))!;
  expect(learnedCounts([sample],c,4)).toEqual({});
  const evidence=learnedCounts([sample],c,5)[bucket(c,5,"A-in")];
  expect(evidence).toEqual([2,12]);
  expect(calibrate(.65,evidence)).toBeLessThan(.65);
  expect(calibrate(.65,[1,9])).toBe(.65);
});
it("rejects gaps, changes of weather and occluded bays",()=>{
  const trainer=new CameraTrainer();
  for(const m of [0,1,3,4,5,6])expect(trainer.accept(frame(m))).toBeUndefined();
  trainer.accept({...frame(7),conditions:{...c,weather:"rain"}});
  for(let m=8;m<13;m++){
    const f=frame(m);if(m===10)f.tracks.pop();
    expect(trainer.accept(f)).toBeUndefined();
  }
  expect(trainer.accept(frame(13))!.counts[bucket(c,8,"A-in")]?.[1]).toBe(11);
});
it("uses scheduled buses and boards riders, and suppresses cleaning on holidays",()=>{
  const geo=new LoopGeometry(geometry);
  expect(arrivals(c.date,54018,0,0)).toContainEqual([54018,3,"BX28"]);
  const service=streetServices(geo,c,54018);
  expect(service.buses.some(b=>b.route==="BX28")).toBe(true);
  expect(service.riders.length).toBeGreaterThan(0);
  expect(streetServices(geo,{...c,sweeping:true},36030).sweeper).toBeDefined();
  expect(streetServices(geo,{...c,holiday:true,school:false},36030).sweeper).toBeUndefined();
});
it("stages staff turnover, holiday closures and slower movement in snow",()=>{
  const s={street:"Hutchinson River Parkway East",at:[-160,-60] as [number,number],heading:schoolFacingHeading,seed:11};
  const exit=staffExit(s,c)!;
  expect(parkingCycle(s,exit-60,c)).toBe(false);
  expect(parkingCycle(s,exit,c)).toBe(true);
  expect(staffExit(s,{...c,school:false})).toBeUndefined();
  expect(speedFactor({...c,weather:"snow"})).toBeLessThan(speedFactor({...c,weather:"rain"}));
});

import {activity} from "../src/domain/activity";
it("varies 6 PM density by season, moves shoppers and church crowds at different hours",()=>{
  const evening=18*3600;
  const winter=activity({...c,season:"winter"},evening);
  const summer=activity({...c,season:"summer"},evening);
  expect(summer.paths).toBeGreaterThan(winter.paths);
  expect(activity({...c,season:"summer",weather:"rain"},evening).paths).toBeLessThan(summer.paths);
  expect(activity({...c,pattern:"friday"},evening).drive).toBeGreaterThan(1);
  expect(activity({...c,pattern:"eve"},evening).shopping).toBeGreaterThan(.5);
  expect(activity({...c,pattern:"sunday"},39900).church).toBeGreaterThan(.5);
  expect(activity({...c,pattern:"sunday"},evening).church).toBe(0);
});
it("trains arrival availability only for complete scans",()=>{
  const trainer=new CameraTrainer({"A-in":12});
  for(let m=0;m<5;m++){
    const f=frame(m);if(m===1)f.tracks.pop();
    trainer.accept(f);
  }
  const result=trainer.accept(frame(5))!;
  expect(result.availability?.[bucket(c,5,"A-in")]).toEqual([1,4]);
});
