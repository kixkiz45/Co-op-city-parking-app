import {activity,type Season,type DayPattern} from "./activity";
import schedule from "./section5Transit.json";
import type {WeatherKind} from "./weather";
import type {NeighborhoodSpace} from "./neighborhood";
import {schoolFacingHeading} from "./schoolFrontage";

export interface Conditions {
  season?:Season;pattern?:DayPattern;date:string;scenario:string;school:boolean;holiday:boolean;weather:WeatherKind;sweeping:boolean;
}
export const stops=[
  {id:"101729",at:[-69.68,86.47],direction:-1},
  {id:"101730",at:[-143.14,-27.24],direction:-1},
  {id:"101737",at:[-81.9,25.68],direction:1},
  {id:"101738",at:[-21.67,116.8],direction:1},
] as const;
type Arrival=[number,number,string];
const services=schedule as unknown as Record<string,Arrival[]>;
export function arrivals(date:string,t:number,before=0,after=300){
  const rows=services[date]??[];
  let lo=0,hi=rows.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(rows[mid]![0]<t-before)lo=mid+1;else hi=mid;}
  let end=lo;
  while(end<rows.length&&rows[end]![0]<=t+after)end++;
  return rows.slice(lo,end);
}
export function speedFactor(c:Conditions){
  return c.weather==="snow"?.63:c.weather==="rain"?.82:c.weather==="fog"?.76:1;
}
export function schoolRush(t:number){
  return (t>=7*3600+1200&&t<8*3600)||(t>=14*3600+900&&t<15*3600);
}
// Stagger synthetic staff departures over 2:50–3:15 PM, with time to refill.
export function staffExit(s:NeighborhoodSpace,c:Conditions){
  if(!c.school||s.heading!==schoolFacingHeading||s.seed%3===0)return;
  return (890+s.seed%26)*60;
}
export function parkingCycle(s:NeighborhoodSpace,t:number,c:Conditions){
  const leave=staffExit(s,c);
  if(leave!==undefined&&t>=(425+s.seed%35)*60&&t<leave+180)return t>=leave;
  const nearSchool=s.street==="Erdman Place"||s.heading===schoolFacingHeading;
  const rush=c.school&&schoolRush(t)&&nearSchool;
  // Bus arrivals draw short pickups at nearby curbs, never inside the bus stop.
  if(s.seed%4===0&&s.street==="Hutchinson River Parkway East"&&arrivals(c.date,t,90,60).some(([,i])=>{
    const p=stops[i]!.at;return Math.hypot(p[0]-s.at[0],p[1]-s.at[1])<75;
  }))return false;
  const daylight=Math.max(0,Math.min(1,t/3600-6,17-t/3600));
  const busy=(c.pattern==="friday"||c.pattern==="eve")&&t>=14*3600&&t<21*3600;
  if(busy&&s.seed%3===0&&activity(c,t).shopping>.35)return false;
  if(c.pattern==="sunday"&&t>=10.8*3600&&t<12.5*3600&&Math.hypot(s.at[0]+271,s.at[1]+285)<115&&s.seed%2===0)return false;
  const vacancy=(12+48*daylight)*speedFactor(c)*(rush?.35:1)*(c.holiday?(nearSchool?2.2:.62):1);
  return (t+s.seed)%(1200+s.seed%1800)<vacancy;
}
