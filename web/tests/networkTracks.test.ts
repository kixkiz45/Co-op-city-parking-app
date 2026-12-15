import {expect,it} from "vitest";
import {fuseTracks,type StreetTrack} from "../src/domain/cameraData";

it("counts a car once across three views, including repeated detections and a silent camera",()=>{
  const car:StreetTrack={key:"traffic-1",x:10,y:12,heading:0,status:"Moving"};
  const other={...car,key:"traffic-2",x:10.1};
  const feeds=new Map([["one",[car,car,other]],["two",[car]],["three",[car]],["four",[]]]);
  const frame=fuseTracks(feeds,10);
  expect(frame.cameras).toHaveLength(4);
  expect(frame.tracks).toEqual([{...car,sources:["one","two","three"]},{...other,sources:["one"]}]);
  feeds.delete("one");
  expect(fuseTracks(feeds,11).tracks).toEqual([{...car,sources:["two","three"]}]);
  expect(frame.tracks[0]?.sources).toHaveLength(3);
});
