import {cameraColors} from "../domain/cameraStatus";
import { monitoredStreets } from "../domain/cameraCoverage";
import { useEffect, useRef, useState } from "react";
import type {ObjectDetector} from "@mediapipe/tasks-vision";
import { loadDetector } from "../domain/visionDetector";
import { record, sampleBay } from "../domain/cameraData";

export default function ClipDetector(){
  const video=useRef<HTMLVideoElement>(null), overlay=useRef<HTMLCanvasElement>(null);
  const [file,setFile]=useState<File>(),[point,setPoint]=useState<[number,number]>(),[status,setStatus]=useState("");
  const [capture,setCapture]=useState("");
  const [street,setStreet]=useState<string>(monitoredStreets[0]);
  useEffect(()=>{
    if(!file||!video.current)return;
    const url=URL.createObjectURL(file);video.current.src=url;
    return ()=>URL.revokeObjectURL(url);
  },[file]);
  useEffect(()=>{
    if(!file)return;
    let active=true,detector:ObjectDetector|undefined,timer:ReturnType<typeof setTimeout>;
    let lastSample=-1;
    let last=-1,stable:boolean|undefined,candidate:boolean|undefined,since=0,vacantAt:number|null=null;
    let previous:{x:number;y:number;width:number}[]=[];
    async function start(){
      setStatus("Loading the local vehicle and pedestrian detector…");
      const model=await loadDetector("VIDEO");
      if(!active){model.close();return;}
      detector=model;setStatus("Ready. Play the clip and click inside one parking bay to monitor it.");
      function frame(){
        if(!active)return;
        const player=video.current,canvas=overlay.current;
        if(player&&canvas&&player.readyState>=2&&player.currentTime!==last){
          const t=player.currentTime;
          if(last<0||t<last||t-last>2){stable=undefined;candidate=undefined;vacantAt=null;previous=[];}
          last=t;
          const result=model.detectForVideo(player,performance.now());
          const w=player.videoWidth,h=player.videoHeight;
          canvas.width=w;canvas.height=h;
          const ctx=canvas.getContext("2d")!;let covered=false;
          const current:typeof previous=[];
          for(const hit of result.detections){
            const box=hit.boundingBox,category=hit.categories[0];if(!box||!category)continue;
            const {originX:x,originY:y,width,height}=box,ped=category.categoryName==="person";
            // Restrict the clip overlay to the marked parking bay and its immediate approach.
            if(!point)continue;
            const near=point[0]*w>=x-width*.4 && point[0]*w<=x+width*1.4 && point[1]*h>=y-height*.4 && point[1]*h<=y+height*1.4;
            if(!near)continue;
            const inBay=!ped&&point[0]*w>=x&&point[0]*w<=x+width&&point[1]*h>=y&&point[1]*h<=y+height;
            const center={x:x+width/2,y:y+height/2,width};
            const shift=Math.min(...previous.filter(b=>Math.abs(b.width-width)<width*.3)
              .map(b=>Math.hypot(center.x-b.x,center.y-b.y)/width));
            if(!ped)current.push(center);
            const moving=shift>.09&&shift<.65;
            const state=ped?"Walking":moving?"Moving":inBay&&stable&&shift<=.09?"Parked":null;
            ctx.strokeStyle=ctx.fillStyle=state?cameraColors[state]:"#e5edf7";
            ctx.lineWidth=Math.max(2,w/500);
            ctx.strokeRect(x,y,width,height);
            ctx.font=Math.max(14,w/70)+"px sans-serif";
            ctx.fillText((state??category.categoryName)+" "+Math.round(category.score*100)+"%",x,Math.max(20,y-4));
            if(inBay)covered=true;
          }
          previous=current;
          if(point){
            ctx.beginPath();ctx.arc(point[0]*w,point[1]*h,Math.max(6,w/120),0,2*Math.PI);ctx.strokeStyle=stable===false&&!covered?cameraColors.Vacant:stable&&covered?cameraColors.Parked:"#e5edf7";ctx.stroke();
            if(candidate!==covered){candidate=covered;since=t;}
            if(t-since>=2&&stable!==covered){
              if(stable!==undefined){
                const id=[file!.name,file!.size,file!.lastModified,point.join(","),Math.round(since*2),covered].join("|");
                void record({id,source:"video",street,camera:"Video · "+street,kind:covered?"parked":"departed",seconds:since,recorded:new Date().toISOString(),refill:covered&&vacantAt!==null?since-vacantAt:null})
                  .then(()=>window.dispatchEvent(new Event("bay-observed"))).catch(()=>setStatus("Observation could not be saved."));
                if(!covered)vacantAt=since;
              }
              stable=covered;setStatus(covered?"Vehicle detected in the marked bay":"Marked bay appears vacant");
            }
            if(capture && stable===covered && street.trim() && street!=="Unspecified street"){
              const date=new Date(Date.parse(capture)+t*1000);
              const bucket=Math.floor(date.getTime()/15000);
              if(Number.isFinite(bucket)&&bucket!==lastSample){
                lastSample=bucket;
                const opts={timeZone:"America/New_York"} as const;
                const [hour,min]=date.toLocaleTimeString("en-GB",{...opts,hour:"2-digit",minute:"2-digit"}).split(":").map(Number);
                void sampleBay({id:[street,point.join(","),bucket].join("|"),street,weekday:date.toLocaleDateString("en-US",{...opts,weekday:"long"}),minute:hour!*60+min!,date:date.toLocaleDateString("en-CA",opts),open:!covered}).catch(()=>setStatus("Training sample could not be saved."));
              }
            }
          }
        }
        timer=setTimeout(()=>{try{frame();}catch{setStatus("The detector could not process this video frame.");}},220);
      }
      frame();
    }
    void start().catch(()=>{if(active)setStatus("The video detector could not start on this device.");});
    return ()=>{active=false;clearTimeout(timer);detector?.close();};
  },[file,point,street,capture]);
  return <div className="clip-detector"><p>Analyze a fixed-camera clip on this device. Parked and departed are estimates after two seconds of consistent bay coverage.</p>
    <label>Street <select value={street} onChange={e=>setStreet(e.target.value)}>{monitoredStreets.map(s=><option key={s}>{s}</option>)}</select></label>
    <label>Capture start for forecast training (device local time) <input type="datetime-local" value={capture} onChange={e=>setCapture(e.target.value)}/></label>
    <label>Street video <input type="file" accept="video/*" onChange={e=>{setPoint(undefined);setFile(e.target.files?.[0]);}}/></label>
    {file&&<><div className="clip-stage"><video muted playsInline ref={video}/><canvas ref={overlay} onClick={e=>{const r=e.currentTarget.getBoundingClientRect();setPoint([(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height]);}}/></div>
    <button onClick={()=>{const p=video.current;if(p?.paused)void p.play().catch(()=>setStatus("Unsupported video format."));else p?.pause();}}>Play / pause clip</button><button onClick={()=>setPoint([.5,.5])}>Monitor center bay</button></>}
    <p role="status">{status}</p></div>;
}
