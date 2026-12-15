import { useEffect, useRef, useState } from "react";
import { SEGMENT_IDS, type SegmentId } from "../contract/types";
import type { CurbDeparture } from "../domain/departures";
import { segmentName } from "../domain/labels";

export function departureText(side:SegmentId, forecast:CurbDeparture, until:string){
  if(!forecast.curb)return segmentName(side)+". "+forecast.reason;
  return `${Math.round(100*forecast.curb.probability)}% simulated chance that at least one parked car leaves ${segmentName(side)} by ${until}.`;
}

export function DepartureWatch({street,streets,onStreet,action,forecasts,side,select,asOf,until,days,onNotice}:{
  street:string;streets:string[];onStreet:(name:string)=>void;action:React.ReactNode;
  forecasts:Record<SegmentId,CurbDeparture>;side:SegmentId;select:(s:SegmentId)=>void;asOf:number;
  until:string;days:number;onNotice:(message:string)=>void;
}){
  const [watch,setWatch]=useState<SegmentId|null>(null);
  const [alert,setAlert]=useState<{text:string;time:number}|null>(null);
  const last=useRef({watch:null as SegmentId|null,high:false,time:-1});
  const chance=watch?forecasts[watch].curb?.probability??0:0;
  useEffect(()=>{
    const prev=last.current, high=chance>=.6;
    if(watch!==prev.watch||asOf<prev.time)setAlert(null);
    if(watch && high && (!prev.high||prev.watch!==watch||asOf<prev.time)){
      const text=`A departure is likely by ${until} on ${segmentName(watch)} (${Math.round(chance*100)}% simulated).`;
      setAlert({text,time:asOf});onNotice(text);
    }
    last.current={watch,high,time:asOf};
  },[watch,chance,asOf,until,onNotice]);
  const result=forecasts[side];
  return <section className="departure-watch" aria-labelledby="departure-title">
    <div><h3 id="departure-title">Leaving in the next 5 minutes</h3>
      <label>Curb <select value={street||side} onChange={e=>{
        const value=e.target.value;
        const loop=SEGMENT_IDS.find(id=>id===value);
        onStreet(loop?"":value);
        if(loop)select(loop);
        setWatch(null);
      }}><optgroup label="Main loop">{SEGMENT_IDS.map(seg=><option key={seg} value={seg}>{segmentName(seg)}</option>)}</optgroup><optgroup label="Surrounding streets">{streets.map(name=><option key={name}>{name}</option>)}</optgroup></select></label>
    </div>
    {action}
    {!street&&<>
    <p>{departureText(side,result,until)}</p>
    <details><summary>Bay estimate and evidence</summary>
      {result.bay && <p>Bay {result.bay.slot+1} has a {Math.round(100*result.bay.probability)}% departure estimate based on {result.bay.support} comparable five-minute observations of occupied bays.</p>}
      <p>Trained on {days} synthetic days using curb, time of day and elapsed parking time. {result.curb && `The curb estimate uses ${result.curb.support} comparable windows. `}Another driver may reach an opening first.</p>
    </details>
    <button className="btn" aria-pressed={watch===side} onClick={()=>setWatch(watch===side?null:side)}>{watch===side?"Stop departure alerts":"Watch this curb"}</button>
    {watch&&<small>Watching {segmentName(watch)} · in-app alert at 60% or higher.</small>}
    <p role="status">{alert&&asOf>=alert.time&&asOf<alert.time+300?alert.text:""}</p>
    </>}
  </section>;
}
