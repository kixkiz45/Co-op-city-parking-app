import { lazy, useCallback, Suspense, useEffect, useState } from "react";
import type { LoopScene } from "../scene/LoopScene";
import { observations, record, type BayEvent } from "../domain/cameraData";
const BartowFeed=lazy(()=>import("./BartowFeed"));
const ClipDetector=lazy(()=>import("./ClipDetector"));
type Speed={speed:string;link_name:string;data_as_of:string};
export function CameraDesk({scene,onActive}:{scene:LoopScene;onActive:(active:boolean)=>void}){
  const requested=new URLSearchParams(location.search).get("camera");
  const initial=scene.monitor.mounts.findIndex(m=>m.label.toLowerCase().replaceAll(" ","-")===requested);
  const [index,setIndex]=useState(initial),[open,setOpen]=useState(initial>=0),[clip,setClip]=useState(false);
  const [time,setTime]=useState(0),[paused,setPaused]=useState(false),[epoch,setEpoch]=useState(0);
  const [events,setEvents]=useState<BayEvent[]>([]),[error,setError]=useState("");
  const [bartow,setBartow]=useState(false);
  const countTraffic=useCallback((count:number)=>{scene.trafficDensityScale=Math.min(1.35,.8+.05*count);},[scene]);
  useEffect(()=>()=>{scene.trafficDensityScale=1;},[scene,bartow,open]);
  const [speed,setSpeed]=useState<Speed>(),[trafficStatus,setTrafficStatus]=useState("Looking up the latest Bronx reading…");
  const monitor=scene.monitor, mount=monitor.mounts[index];
  useEffect(()=>{
    if(initial<0)return;
    scene.selectMonitor(initial);onActive(true);
    requestAnimationFrame(()=>document.getElementById("curb-cameras")?.scrollIntoView({block:"start"}));
  },[scene,initial,onActive]);
  useEffect(()=>{
    if(!open)return;
    const controller=new AbortController();
    const url=new URL("https://data.cityofnewyork.us/resource/i4gi-tjb9.json");
    url.search=new URLSearchParams({link_id:"4616247","$order":"data_as_of DESC","$limit":"1"}).toString();
    async function update(){
      try{const response=await fetch(url,{signal:controller.signal});if(!response.ok)throw Error();
        const [row]=await response.json() as Speed[];if(!row||!Number.isFinite(Number(row.speed)))throw Error();
        setSpeed(row);
        // This regional measurement controls the pace of the demonstration traffic.
        scene.trafficSpeedScale=Math.max(.2,Math.min(1.6,Number(row.speed)/35));
      }catch{if(!controller.signal.aborted)setTrafficStatus("NYC DOT reading unavailable. Traffic uses the scenario pace.");}
    }
    void update();const timer=setInterval(()=>void update(),300000);
    return ()=>{controller.abort();clearInterval(timer);scene.trafficSpeedScale=1;};
  },[scene,open]);
  useEffect(()=>{
    if(!open)return;
    let active=true;
    const refresh=()=>observations().then(rows=>{if(active)setEvents(rows);}).catch(()=>{if(active)setError("This browser could not open the observation database.");});
    void refresh();window.addEventListener("bay-observed",refresh);
    return ()=>{active=false;window.removeEventListener("bay-observed",refresh);};
  },[open]);
  useEffect(()=>{
    if(!mount)return;
    let last=0;
    const timer=setInterval(()=>{
      const now=monitor.elapsed;setTime(Math.floor(now));
      for(let cycle=Math.floor(last/32);cycle<=Math.floor(now/32);cycle++){
        for(const [offset,kind] of [[7,"departed"],[26,"parked"]] as const){
          const seconds=cycle*32+offset;
          if(seconds<=last||seconds>now)continue;
          const event:BayEvent={id:mount.label+"-"+seconds,source:"simulation",street:mount.bay.street,camera:mount.label,kind,seconds,recorded:new Date().toISOString(),refill:kind==="parked"?19:null};
          void record(event).then(()=>window.dispatchEvent(new Event("bay-observed"))).catch(()=>setError("Recording unavailable in this browser."));
        }
      }
      last=now;
    },150);
    return ()=>clearInterval(timer);
  },[mount,monitor,epoch]);
  function choose(i:number){
    scene.selectMonitor(i);setIndex(i);setTime(0);setPaused(false);setEpoch(n=>n+1);onActive(i>=0);
  }
  const phase=time%32;
  const counts=new Map<string,number>();
  for(const event of events)if(event.kind==="parked"&&event.source==="simulation")counts.set(event.street,(counts.get(event.street)??0)+1);
  return <section className="camera-desk" id="curb-cameras">
    <button className="btn" aria-expanded={open} onClick={()=>{if(open){choose(-1);setClip(false);}setOpen(!open);}}>Curb cameras {open?"−":"+"}</button>
    {open&&<><div className="camera-switches" aria-label="Building camera selection">{monitor.mounts.map((m,i)=><button key={m.label} aria-pressed={index===i} onClick={()=>choose(i)}>{m.label}</button>)}<button onClick={()=>choose(-1)}>Overview</button></div>
    {mount&&<><strong>{mount.bay.street} · {Math.floor(time/60)}m {time%60}s</strong><p aria-live="off">{phase<6?"Driver walking to the parked vehicle":phase<7?"Driver boards":phase<14?"Vehicle pulls away":phase<19?"Bay vacant":phase<26?"Next vehicle pulls in":"Replacement parked"} · Green vehicles / red pedestrians · simulated tracks</p><button onClick={()=>{monitor.paused=!monitor.paused;setPaused(monitor.paused);}}>{paused?"Resume sequence":"Pause sequence"}</button> <button onClick={()=>choose(index)}>Replay turnover</button></>}
    <p>{speed?`Regional traffic pace · ${speed.speed} mph · ${speed.link_name} · reported ${speed.data_as_of.replace("T"," ").slice(0,16)} New York time (NYC DOT).`:trafficStatus}</p>
    <button aria-expanded={bartow} onClick={()=>setBartow(!bartow)}>Bartow traffic camera</button>{bartow&&<Suspense fallback={<p>Loading DOT camera…</p>}><BartowFeed onCount={countTraffic}/></Suspense>}
    <details><summary>Observation log · {events.length} records</summary>
      <p>Stored in this browser. Replay uses the same simulated event IDs. Recorded completions depend on how long each camera was watched.</p>
      {Array.from(counts).sort((a,b)=>b[1]-a[1]).map(([street,n])=><p key={street}>{street} · {n} observed simulated refills</p>)}
      {events.slice().sort((a,b)=>b.recorded.localeCompare(a.recorded)).slice(0,12).map(e=><div key={e.id}>{e.camera} · {e.kind} at {e.seconds.toFixed(1)}s {e.refill!==null?`· ${e.refill.toFixed(1)}s to refill`:""}</div>)}
      <button disabled={!events.length} onClick={()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(events,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="curb-observations.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}>Export observations</button>
    </details><button onClick={()=>setClip(!clip)}>{clip?"Close video detector":"Analyze a street video"}</button>{clip&&<Suspense fallback={<p>Loading detector…</p>}><ClipDetector/></Suspense>}{error&&<p role="alert">{error}</p>}</>}
  </section>;
}
