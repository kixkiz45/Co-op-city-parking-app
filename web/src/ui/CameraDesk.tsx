import {createPortal} from "react-dom";
import {CameraTrainer} from "../domain/cameraLearning";
import {saveTraining} from "../domain/cameraData";
import { lazy, Suspense, useEffect, useState } from "react";
import { curbFrameWidth, curbHorizontalFov } from "../scene/curbCamera";
import type { GeometryFixture } from "../contract/types";
import type { LoopScene } from "../scene/LoopScene";
import { saveFrame, trafficArchive, type StreetFrame, observations, record, type BayEvent } from "../domain/cameraData";
const ClipDetector=lazy(()=>import("./ClipDetector"));
type RoadCount={vol:string;yr:string;m:string;d:string;hh:string;mm:string};
const archive:RoadCount={vol:"68",yr:"2014",m:"9",d:"5",hh:"10",mm:"15"};
export function CameraDesk({scene,onActive,buildings,capacities}:{capacities?:Record<string,number>;scene:LoopScene;buildings:GeometryFixture["buildings"];onActive:(active:boolean)=>void}){
  const requested=new URLSearchParams(location.search).get("camera")?.replace("hunter-roof","hunter-tower");
  const previous:Record<string,string>={"parkway-tower-1":"school-gate","parkway-tower-2":"school-angled-parking","hunter-tower-1":"boller-avenue","hunter-tower-2":"erdman-place"};
  const initial=scene.monitor.mounts.findIndex(m=>m.id===(previous[requested??""]??requested));
  const [index,setIndex]=useState(initial),[open,setOpen]=useState(false),[clip,setClip]=useState(false);
  const [time,setTime]=useState(0),[paused,setPaused]=useState(false);
  const [events,setEvents]=useState<BayEvent[]>([]),[error,setError]=useState("");
  const [frame,setFrame]=useState<StreetFrame>();
  const [volume,setVolume]=useState(archive);
  const monitor=scene.monitor, mount=monitor.mounts[index];
  const visible=frame?.tracks.filter(t=>!mount||t.sources.includes(mount.id))??[];
  useEffect(()=>{
    if(initial<0)return;
    scene.selectMonitor(initial);onActive(true);
    requestAnimationFrame(()=>document.querySelector(".scene-wrap")?.scrollIntoView({block:"start"}));
  },[scene,initial,onActive]);
  useEffect(()=>{
    if(!open)return;
    const controller=new AbortController();
    scene.frontageQuarterHour=Number(archive.vol);
    const url=new URL("https://data.cityofnewyork.us/resource/7ym2-wayt.json");
    url.search=new URLSearchParams({segmentid:"95280",street:"HUTCHINSON RIVER PARKWAY EAST",direction:"SB","$order":"yr DESC,m DESC,d DESC,hh DESC,mm DESC","$limit":"1"}).toString();
    async function refresh(){
      try{
        const response=await fetch(url,{signal:controller.signal});
        if(!response.ok)return;
        const [row]=await response.json() as RoadCount[];
        if(row && Number.isFinite(Number(row.vol)) && !controller.signal.aborted){
          setVolume(row);scene.frontageQuarterHour=Number(row.vol);
        }
      }catch{ /* Use the dated count available with the prototype. */ }
    }
    void refresh();
    return ()=>{controller.abort();scene.frontageQuarterHour=null;};
  },[scene,open]);
  useEffect(()=>{
    if(!open)return;
    let active=true;
    const refresh=()=>observations().then(rows=>{if(active)setEvents(rows);}).catch(()=>{if(active)setError("This browser could not open the observation database.");});
    void refresh();window.addEventListener("bay-observed",refresh);
    return ()=>{active=false;window.removeEventListener("bay-observed",refresh);};
  },[open]);
  useEffect(()=>{
    const trainer=new CameraTrainer(capacities);
    monitor.onFrame=next=>{
      const sample=trainer.accept(next);
      if(sample)void saveTraining(sample).catch(()=>setError("Camera training could not be saved."));
      void saveFrame(next).then(()=>setFrame(next)).catch(()=>setError("Traffic recording unavailable."));
    };
    monitor.onChange=({reading,refill})=>{
      const {bay,occupied,seenAt,sources}=reading;
      const sourceCameras=sources.map(i=>monitor.mounts[i]!.label);
      const camera=sourceCameras.join(" + ");
      const kind=occupied?"parked":"departed";
      const event:BayEvent={at:bay.at,scenarioSeconds:monitor.scenarioSeconds,conditions:monitor.conditions,id:["network",monitor.conditions?.scenario,monitor.conditions?.weather,bay.seed,monitor.staged.has(bay)?"turnover-"+seenAt:monitor.censusMinute,kind].join("-"),source:"simulation",street:bay.street,camera,bayId:bay.seed,sourceCameras,kind,seconds:seenAt,recorded:new Date().toISOString(),refill};
      void record(event).then(()=>window.dispatchEvent(new Event("bay-observed"))).catch(()=>setError("Recording unavailable in this browser."));
    };
    return ()=>{monitor.onFrame=undefined;monitor.onChange=undefined;};
  },[monitor,capacities]);
  useEffect(()=>{
    if(!open&&index<0)return;
    setTime(Math.floor(monitor.elapsed));
    const timer=setInterval(()=>setTime(Math.floor(monitor.elapsed)),250);
    return ()=>clearInterval(timer);
  },[open,index,monitor]);
  function choose(i:number){
    scene.selectMonitor(i);setIndex(i);setTime(Math.floor(monitor.elapsed));setPaused(monitor.paused);onActive(i>=0);
  }
  useEffect(()=>{if(monitor.index<0&&index>=0)setIndex(-1);},[monitor.index,index]);
  const phase=monitor.phaseAt(index);
  const {direct,shared}=monitor.network.forCamera(index,time);
  const overlap=[...direct,...shared].filter(row=>row.sources.length>1).length;
  const peers=monitor.mounts.map((camera,i)=>({camera,i,rows:shared.filter(r=>r.sources.includes(i))})).filter(p=>p.rows.length);
  const counts=new Map<string,number>();
  for(const event of events)if(event.kind==="parked"&&event.source==="simulation")counts.set(event.street,(counts.get(event.street)??0)+1);
  const picker=document.getElementById("camera-picker");
  return <section className="camera-desk" id="curb-cameras">
    {picker&&createPortal(<select aria-label="Rooftop camera" value={index} onChange={e=>{choose(+e.target.value);}}>
      <option value={-1}>{monitor.mounts.length} cameras · Overview</option>
      {monitor.mounts.map((m,i)=><option key={m.id} value={i}>{m.label}</option>)}
    </select>,picker)}
    <details className="network-info" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Curb cameras · shared network ({monitor.mounts.length})</summary>
    {open&&<><div className="camera-switches" aria-label="Building camera selection">{monitor.mounts.map((m,i)=><button key={m.label} aria-pressed={index===i} onClick={()=>choose(i)}>{m.label}</button>)}<button onClick={()=>choose(-1)}>Overview</button></div>
    <section className="camera-network" aria-label="Shared camera network">
      <div><strong>Shared camera network</strong><span>{mount ? `${direct.length} visible bays · ${shared.length} shared by other cameras` : `${monitor.mounts.length} rooftop feeds · ${shared.length} distinct bays observed`}</span></div>
      <details><summary>See around the corner</summary>
        <p>All {monitor.mounts.length} simulated cameras report here every second. {overlap} bays are visible from more than one camera and count once. {Math.max(0,monitor.totalBays-direct.length-shared.length)} mapped bays on these streets have no current reading.</p>
        {peers.map(({camera,i,rows})=><button key={camera.label} onClick={()=>choose(i)}>
          <strong>{camera.label} ↗</strong> {rows.filter(r=>!r.occupied).length} open / {rows.length} shared bays · seen {Math.max(0,time-rows[0]!.seenAt)}s ago
        </button>)}
      </details></section>
    {mount&&<><strong>{mount.bay.street} · {buildings.find(b=>b.building_id===mount.tower)?.name} · lens {Math.round(mount.eye.y)} m above ground · {Math.round(curbHorizontalFov)}° wide · {Math.round(curbFrameWidth(mount))} m across at target · {Math.floor(time/60)}m {time%60}s</strong><p aria-live="off">{phase<6?"Driver walking to the parked vehicle":phase<7?"Driver boards":phase<14?"Vehicle pulls away":phase<19?"Bay vacant":phase<26?"Next vehicle pulls in":"Replacement parked"} · Simulated tracks · departure times are estimates</p><button onClick={()=>{monitor.paused=!monitor.paused;setPaused(monitor.paused);}}>{paused?"Resume sequence":"Pause sequence"}</button> <button onClick={()=>{monitor.restart();setPaused(false);setTime(0);}}>Replay turnover</button></>}
    <div className="camera-switches">
      <strong>{frame?frame.cameras.length+" cameras · Saved at "+frame.seconds+"s":"Starting network"}</strong>
      {frame&&<span>{mount?mount.label:"Network"} · {visible.filter(t=>t.status==="Moving").length} moving · {visible.filter(t=>t.status==="Parked"||t.status.includes("min")).length} parked · {visible.filter(t=>t.status==="Vacant").length} vacant</span>}
      {frame&&<span>{frame.tracks.filter(t=>t.sources.length>1).length} shared tracks counted once</span>}
      <button onClick={async()=>{
        try{
          const url=URL.createObjectURL(await trafficArchive());
          const a=document.createElement("a");a.href=url;a.download="camera-network.json";a.click();
          setTimeout(()=>URL.revokeObjectURL(url),1000);
        }catch{setError("Traffic export unavailable.");}
      }}>Export all cameras</button>
      <small>Latest 600 simulated snapshots · all cameras record once per second while the simulation runs, even with this panel closed · highway excluded</small>
    </div>
    <details><summary>Street traffic source</summary><p>NYC DOT counted {volume.vol} southbound vehicles in 15 minutes on the frontage street between Einstein Loop South and North, {volume.m}/{volume.d}/{volume.yr} at {volume.hh}:{volume.mm.padStart(2,"0")}. This historical count sets the simulated flow there. <a href="https://data.cityofnewyork.us/d/7ym2-wayt">Traffic volume counts ↗</a></p></details>
    <details><summary>Observation log · {events.length} records</summary>
      <p>Stored in this browser. Replay uses the same simulated event IDs. A shared bay produces one event even when multiple cameras see it.</p>
      {Array.from(counts).sort((a,b)=>b[1]-a[1]).map(([street,n])=><p key={street}>{street} · {n} observed simulated refills</p>)}
      {events.slice().sort((a,b)=>b.recorded.localeCompare(a.recorded)).slice(0,12).map(e=><div key={e.id}>{e.camera} · {e.kind} at {e.scenarioSeconds===undefined?e.seconds.toFixed(1)+"s":new Date(e.scenarioSeconds*1000).toISOString().slice(11,19)+" scenario time"} {e.refill!==null?`· ${e.refill.toFixed(1)}s to refill`:""}</div>)}
      <button disabled={!events.length} onClick={()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(events,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="curb-observations.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}>Export observations</button>
    </details><button onClick={()=>setClip(!clip)}>{clip?"Close video detector":"Analyze a street video"}</button>{clip&&<Suspense fallback={<p>Loading detector…</p>}><ClipDetector/></Suspense>}{error&&<p role="alert">{error}</p>}</>}
    </details>
  </section>;
}
