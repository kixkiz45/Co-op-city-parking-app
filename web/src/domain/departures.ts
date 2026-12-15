import {calibrate} from "./cameraLearning";
import type { SegmentId } from "../contract/types";
import type { Moment } from "./curbRules";
import type { Snapshot } from "./replay";

export interface DepartureModel {
  contract_version:string;
  days:number;
  counts:Record<string,[number,number]>;
}
export interface DepartureEstimate {
  probability:number;
  support:number;
}
export interface CurbDeparture {
  curb:DepartureEstimate|null;
  bay:({slot:number} & DepartureEstimate)|null;
  reason:string;
}

function estimate(counts:[number,number]|undefined):DepartureEstimate|null {
  if(!counts || counts[1]<30)return null;
  return {probability:(counts[0]+1)/(counts[1]+2),support:counts[1]};
}

export function departureForecast(model:DepartureModel, snapshot:Snapshot, side:SegmentId, moment:Moment, restricted:boolean,observed?:[number,number]):CurbDeparture {
  const empty={curb:null,bay:null};
  if(restricted)return {...empty,reason:"A parking restriction applies during this window."};
  if(moment.secondOfDay+300>=86400)return {...empty,reason:"The five-minute window extends beyond this replay."};
  const slots=snapshot.slots[side];
  if(!slots.size)return {...empty,reason:"There are no parked vehicles on this curb."};
  const day=moment.weekday==="Sun"||moment.weekday==="Sat"||moment.metersSuspended?"off":"weekday";
  const key=`${side}|${day}|${Math.floor(moment.secondOfDay/1800)}`;
  const curb=estimate(model.counts[key]);
  let bay:CurbDeparture["bay"]=null;
  for(const [slot,id] of slots){
    const car=snapshot.vehicles.get(id);
    if(!car||car.state!=="parked"||car.lastEventT>snapshot.t)continue;
    const minutes=(snapshot.t-car.lastEventT)/60;
    const age=car.lastEventT===0?"overnight":[15,30,60,120,240].filter(limit=>minutes>=limit).length;
    const risk=estimate(model.counts[key+"|"+age]);
    if(risk)risk.probability=calibrate(risk.probability,observed);
    if(risk && (!bay||risk.probability>bay.probability))bay={slot,...risk};
  }
  return {curb,bay,reason:curb?"":"Too few comparable parking sessions for a curb estimate."};
}
