import {staffExit,type Conditions} from "./lifecycle";
import {spaceOpen,type NeighborhoodSpace} from "./neighborhood";

// Estimate the next visible vacancy from past minute samples only.
// The demo's repeating street cycles are distinct from learned loop probabilities.
export function streetDeparture(spaces:NeighborhoodSpace[],street:string,now:number,staged:Set<number>,c?:Conditions){
  let best:{space:NeighborhoodSpace;minutes:number;bay:number}|undefined;
  let bay=0;
  for(const space of spaces){
    if(space.street!==street)continue;
    bay++;
    if(staged.has(space.seed)||spaceOpen(space,now,c))continue;
    const minutes=minutesToVacancy(space,now,c);
    if(minutes===undefined)continue;
    if(minutes>=1&&minutes<=5&&(!best||minutes<best.minutes))best={space,minutes,bay};
  }
  return best;
}


export function minutesToVacancy(space:NeighborhoodSpace,now:number,c?:Conditions){
    const exit=c&&staffExit(space,c);
    if(exit&&now>=8*3600&&now<exit)return Math.ceil((exit-now)/60);
    const starts:number[]=[];
    for(let t=now-60;t>=Math.max(60,now-10800)&&starts.length<3;t-=60){
      if(spaceOpen(space,t,c)&&!spaceOpen(space,t-60,c))starts.push(t);
    }
    if(starts.length<3)return undefined;
    const [last,prev,first]=starts as [number,number,number];
    if(Math.abs(last-2*prev+first)>60)return undefined;
    const minutes=Math.round((last+(last-first)/2-now)/60);
    return minutes>0?minutes:undefined;
}
