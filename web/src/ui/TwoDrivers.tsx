import { useEffect, useRef, useState } from "react";
import { actions, curbChoices, initialRoom, secondDriver, type DriverAction, type DriverRoom } from "../domain/twoDrivers";
const labels:Record<DriverAction,string>={searching:"Reset demo",heading:"Head to Loop North",elsewhere:"Park on Loop East instead",parked:"Park on Loop North"};
const notes:Record<DriverAction,string>={searching:"Both drivers start with Loop North as their first choice.",heading:"Driver 1 is approaching the one likely opening on Loop North. Driver 2 gets Loop East as a backup.",elsewhere:"Driver 1 parked on Loop East. Loop North is available to recommend to Driver 2 again.",parked:"Driver 1 took the Loop North opening. Driver 2 still gets Loop East."};

export function TwoDrivers({onNotice}:{onNotice:(text:string)=>void}){
  const viewId=new URLSearchParams(location.search).get("driverRoom");
  const [room,setRoom]=useState<DriverRoom>(initialRoom);
  const [editor,setEditor]=useState<{id:string;key:string}>();
  const [busy,setBusy]=useState(false),[status,setStatus]=useState("");
  const [local,setLocal]=useState(false);
  const seen=useRef(-1);
  useEffect(()=>{
    if(!viewId)return;
    let active=true;
    const poll=async()=>{
      try{
        const r=await fetch("/api/driver-rooms/"+encodeURIComponent(viewId));
        if(!r.ok)throw Error("This shared demo is unavailable or has expired.");
        const state:DriverRoom=await r.json();
        if(active && state.revision>seen.current){seen.current=state.revision;setRoom(state);setStatus("");if(state.revision>0)onNotice(notes[state.action]);}
      }catch{if(active)setStatus("Cannot reach the shared demo. Ask Driver 1 for a new link.");}
    };
    void poll();const timer=setInterval(poll,1200);
    return ()=>{active=false;clearInterval(timer);};
  },[viewId,onNotice]);
  async function change(action:DriverAction){
    if(viewId || busy)return;
    setBusy(true);
    try{
      let session=editor;
      if(!session && !local){
        const r=await fetch("/api/driver-rooms",{method:"POST"});
        if(r.status===503)throw Error("Demo rooms are busy. Try again shortly.");
        if(r.ok && r.headers.get("content-type")?.includes("application/json")){
          session=await r.json();setEditor(session);
        }else setLocal(true);
      }
      let updated={action,revision:room.revision+1};
      if(session){
        const r=await fetch("/api/driver-rooms/"+session.id,{method:"PATCH",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.key},body:JSON.stringify({action,revision:room.revision})});
        if(r.status===404){setEditor(undefined);setRoom(initialRoom);throw Error("This room expired. Choose an action to start again.");}
        if(r.status===409){setRoom(await r.json());throw Error("The room changed. Choose your action again.");}
        if(!r.ok)throw Error("Could not update the room. Try again.");
        updated=await r.json();
      }
      setRoom(updated);setStatus("");onNotice(notes[action]);
    }catch(e){setStatus(e instanceof Error?e.message:"Could not update demo.");}finally{setBusy(false);}
  }
  const second=secondDriver(room);
  const url=new URL(location.href);if(editor)url.searchParams.set("driverRoom",editor.id);url.hash="two-drivers";
  return <section id="two-drivers" className="card driver-lab">
    <div className="section-kicker">Coordination demo</div><h2>Two drivers, one likely space</h2>
    <p>Both drivers arrive at the same time. Each example curb starts with one likely opening. An approaching driver counts toward expected demand.</p>
    <div className="driver-pair"><article><small>DRIVER 1 · YOUR DECISION</small><h3>{room.action==="searching"?"Looking for parking":room.action==="heading"?"Heading to Loop North":room.action==="parked"?"Parked on Loop North":"Parked on Loop East"}</h3></article>
    <article><small>DRIVER 2 · SUGGESTED CURB</small><h3>{second.street}</h3></article></div>
    <p role="status">{status || notes[room.action]}</p>
    {!viewId && <div className="guide-buttons">{[actions[1],actions[2],actions[3],actions[0]].map(a=><button className="btn" key={a} disabled={busy||room.action===a} onClick={()=>void change(a)}>{labels[a]}</button>)}</div>}
    {editor && <a href={url.href} target="_blank" rel="noreferrer">Open Driver 2’s synchronized view ↗</a>}
    <small>{viewId?"Read-only driver view":local?"This static preview runs both drivers in this tab.":"Temporary demo · Parking recommendations do not reserve spaces."} {curbChoices.length} example curbs.</small>
  </section>;
}
