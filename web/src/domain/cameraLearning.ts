import type {StreetFrame} from "./cameraData";
import type {Conditions} from "./lifecycle";

export interface Sample {
  id:string; date:string; end:number; scenario:string;
  availability?:Record<string,[number,number]>;
  counts:Record<string,[number,number]>;
}
export function bucket(c:Conditions,minute:number,street:string){
  return [street,c.season,c.pattern,c.holiday?"holiday":c.school?"school":"other",c.weather,Math.floor(minute/30)].join("|");
}
// Only count occupied bays visible at the start and all five subsequent minutes.
// A disappearing box alone never constitutes an observed departure.
export class CameraTrainer{
  constructor(private capacities:Record<string,number>={}){}
  private window:StreetFrame[]=[];
  accept(f:StreetFrame):Sample|undefined{
    const c=f.conditions,m=f.minute;
    if(!c||m===undefined){this.window=[];return;}
    const last=this.window.at(-1);
    if(last&&JSON.stringify(last.conditions)===JSON.stringify(c)){
      if(m===last.minute)return;
      if(m!==last.minute!+1)this.window=[];
    }else this.window=[];
    this.window.push(f);
    if(this.window.length<6)return;
    const frames=this.window;
    this.window=[f];
    const rows=frames.map(frame=>new Map(frame.tracks.filter(t=>t.bay).map(t=>[t.bay!,t])));
    const counts:Sample["counts"]={};
    for(const [bay,first] of rows[0]!){
      if(!first.street||first.status==="Vacant"||!rows.every(r=>r.has(bay)))continue;
      const left=rows.some(r=>r.get(bay)!.status==="Vacant"||r.get(bay)!.key!==first.key);
      const key=bucket(c,m-5,first.street);
      const pair=counts[key]??=[0,0];
      pair[0]+=Number(left);pair[1]++;
    }
    // Evidence of no space requires full coverage. Never treat an occluded bay as full.
    const availability:Sample["counts"]={};
    for(const [side,capacity] of Object.entries(this.capacities)){
      if(!capacity)continue;
      for(let step=1;step<=5;step++){
        const slots=Array.from({length:capacity},(_,i)=>rows[step]!.get(side+"-"+i));
        if(slots.some(t=>!t))continue;
        const k=bucket(c,m-5+step,side);
        const pair=availability[k]??=[0,0];
        pair[0]+=Number(slots.some(t=>t?.status==="Vacant"));pair[1]++;
      }
    }
    if(!Object.keys(counts).length&&!Object.keys(availability).length)return;
    return {id:[c.scenario,c.date,c.season,c.pattern,c.weather,m].join("/"),date:c.date,end:m,scenario:c.scenario,counts,availability};
  }
}

export function learnedCounts(samples:Sample[],c:Conditions,minute:number,field:"counts"|"availability"="counts"){
  const counts:Sample["counts"]={};
  for(const row of samples){
    if(row.date>c.date||row.date===c.date&&row.end>minute)continue;
    for(const [key,[left,n]] of Object.entries(row[field]??{})){
      const pair=counts[key]??=[0,0];pair[0]+=left;pair[1]+=n;
    }
  }
  return counts;
}
export function calibrate(p:number,observed?:[number,number]){
  if(!observed||observed[1]<10)return p;
  const [left,n]=observed;
  // Shrink the small local sample toward the offline model.
  const weight=Math.min(.35,n/(n+100));
  return p*(1-weight)+weight*(left+1)/(n+2);
}
