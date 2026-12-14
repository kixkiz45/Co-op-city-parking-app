import type { BaselineFixture, GeometryFixture } from "../contract/types";
import { blockingNow, momentOf } from "./curbRules";
import { baselineP } from "./forecast";
import { segmentName } from "./labels";
import type { ArrivalPlan } from "./plan";
import { cameraEstimate } from "./cameraData";

const days=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const localTime=(minutes:number)=>new Date(minutes*60000).toLocaleTimeString("en-US",{timeZone:"UTC",hour:"numeric",minute:"2-digit"});
export async function scheduledArrival(q:string,plan:ArrivalPlan,geometry:GeometryFixture,baseline:BaselineFixture){
  const day=days.findIndex(d=>new RegExp("\\b"+d+"\\b","i").test(q));
  if(day<0)return;
  const time=q.match(/\b(\d{1,2})(?::([0-5]\d))?\s*([ap])\.?m\.?\b/i);
  if(!time||+time[1]!<1||+time[1]!>12)return "What time will you arrive? Try “Tuesday at 3 PM, with a 20 minute drive.”";
  const travel=Number(q.match(/\b(\d{1,3})[- ]*(?:minutes?|mins?)\b/i)?.[1]??0);
  const arrival=((+time[1]!%12)+(time[3]!.toLowerCase()==="p"?12:0))*60+Number(time[2]??0)+travel;
  const today=new Date().toLocaleDateString("en-CA",{timeZone:"America/New_York"});
  const date=new Date(today+"T12:00:00Z");date.setUTCDate(date.getUTCDate()+(day-date.getUTCDay()+7)%7);
  // Noon local offset locates local midnight for standard planning days.
  const offset=Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",timeZoneName:"shortOffset"}).formatToParts(date).find(p=>p.type==="timeZoneName")?.value.replace("GMT","")??-5);
  const start=new Date(Date.parse(date.toISOString().slice(0,10)+"T00:00:00Z")-offset*3600000).toISOString();
  const ranked=plan.sides.flatMap(s=>{
    if(s.walkM>plan.input.walkToleranceM||s.driveS===null)return [];
    const rules=geometry.segments?.find(row=>row.segment_id===s.segment)?.curb_rules?.rules??[];
    const scores=[arrival,arrival+7,arrival+15].map(min=>{
      const m=momentOf(start,min*60);
      if(blockingNow(rules,m).length)return null;
      return baselineP(baseline,s.segment,m.weekday==="Sat"||m.weekday==="Sun"?"weekend":"weekday",min*60)[0];
    });
    if(scores.some(p=>p===null))return [];
    return [{s,p:Math.min(...scores as number[])}];
  }).sort((a,b)=>b.p-a.p||a.s.walkM-b.s.walkM);
  const best=ranked[0],weekday=days[(day+Math.floor(arrival/1440))%7]!;
  const measured=await cameraEstimate(weekday,arrival%1440).catch(()=>"");
  const window=weekday+" "+localTime(arrival)+"–"+localTime(arrival+15);
  return (best?`For ${window}, try ${segmentName(best.s.segment)} (${best.s.walkM} m walk). Across that window the lowest modeled chance of an opening is ${Math.round(best.p*100)}%, based on synthetic time-of-week history. Check the posted signs.`:`For ${window}, there is no supported curb within your walking limit.`)+(measured?" "+measured:"");
}
