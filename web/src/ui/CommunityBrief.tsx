import { NoticeboardLead } from "./Noticeboard";
import { useEffect, useRef, useState } from "react";

type Street = {space:{street:string};open:number};
export function CurbTicker({streets,at,onSelect}:{streets:Street[];at:string;onSelect:(street:string)=>void}){
  const [paused,setPaused]=useState(false);
  return <div className="curb-wire">
    <strong>Simulated openings <small>{at}</small></strong>
    <div className="wire-window"><div className="wire-track" data-paused={paused}>
      {[0,1].map(copy=><div className="wire-list" key={copy} aria-hidden={copy===1 || undefined}>
        {streets.map(({space,open})=><a key={space.street} tabIndex={copy===1?-1:0} href="#street-parking" onClick={()=>onSelect(space.street)}>{space.street} <b>{open}</b></a>)}
      </div>)}
      {!streets.length&&<span>No nearby openings</span>}
    </div></div><button onClick={()=>setPaused(!paused)} aria-label={paused?"Resume curb ticker":"Pause curb ticker"}>{paused?"▶":"Ⅱ"}</button>
  </div>;
}
const briefs=[
  ["Riverbay","Section 5 shareholders met with Riverbay about Garage 7.","Co-op City Times · Dec 12, 2026","https://issuu.com/cctimes/docs/co-op_city_times_12-12-26"],
  ["City Hall","Fordham Road bus lane project completed in the Bronx.","Mayor’s Office · Dec 11, 2026","https://www.nyc.gov/mayors-office/news/2026/12/transcript--mayor-mamdani-completes-long-delayed-fordham-road-of"],
  ["Local history","Sonia Sotomayor moved to Co-op City as a teenager.","National Association of Housing Cooperatives","https://coophousing.org/cooperative-homes-for-justices-where-three-supremes-lived/"],
  ["Public safety","45th Precinct weekly crime statistics.","NYPD · Latest report","https://www.nyc.gov/assets/nypd/downloads/pdf/crime_statistics/cs-en-us-045pct.pdf"],
  ["Local weather","View the forecast for Section 5.","National Weather Service","https://forecast.weather.gov/MapClick.php?lat=40.8648&lon=-73.8229"],
  ["Fuel","NYC regular gasoline averaged $3.573 per gallon.","U.S. EIA · Week of Dec 7, 2026","https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=EMM_EPMR_PTE_Y35NY_DPG&f=W"],
  ["Markets","S&P 500 daily closing level.","Federal Reserve Bank of St. Louis","https://fred.stlouisfed.org/series/SP500"],
  ["Digital assets","Bitcoin traded at $47,734.61.","Coinbase Exchange · Dec 13, 2026, 9:48 PM ET","https://exchange.coinbase.com/trade/BTC-USD"],
];
export function CommunityBrief(){
  const panel=useRef<HTMLElement>(null);
  const [readings,setReadings]=useState<Record<string,{title:string;source:string}>>({});
  useEffect(()=>{
    const controller=new AbortController();
    async function refresh(){
      try{
        const r=await fetch("/api/community-readings",{signal:controller.signal});
        if(r.ok && r.headers.get("content-type")?.includes("application/json"))setReadings(await r.json());
      }catch{ /* Dated local entries remain available offline. */ }
    }
    let timer:ReturnType<typeof setInterval>;
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(e=>e.isIntersecting))return;
      void refresh();timer=setInterval(()=>void refresh(),15*60*1000);observer.disconnect();
    });
    if(panel.current)observer.observe(panel.current);
    return ()=>{observer.disconnect();clearInterval(timer);controller.abort();};
  },[]);
  return <section ref={panel} className="card community-brief" id="community"><NoticeboardLead/>
  <div className="board-readings">{briefs.filter(([topic])=>topic!=="Riverbay" && topic!=="Local history").map(([topic,title,source,href])=><a key={topic} href={href} target="_blank" rel="noreferrer"><small>{topic}</small><strong>{readings[topic!]?.title??title}</strong><span>{readings[topic!]?.source??source} ↗</span></a>)}</div>
<footer className="board-credits">Section 5 aerial · NYS Statewide Digital Orthoimagery Program, 2024. Portrait · Collection of the Supreme Court of the United States.</footer></section>;}
