import {useEffect,useRef,useState} from "react";
import {loadDetector} from "../domain/visionDetector";

export default function BartowFeed({onCount}:{onCount:(count:number)=>void}){
  const image=useRef<HTMLCanvasElement>(null);
  const [status,setStatus]=useState("Loading the NYC DOT image and local detector…");
  useEffect(()=>{
    let active=true,timer:ReturnType<typeof setTimeout>;
    const controller=new AbortController();
    const detector=loadDetector("IMAGE");
    async function read(){
      try{
        const model=await detector;if(!active)return;
        const r=await fetch("/api/bartow-camera",{signal:controller.signal});
        if(!r.ok)throw Error();
        const frame=await createImageBitmap(await r.blob());
        try{
          if(!active||!image.current)return;
          const c=image.current;c.width=frame.width;c.height=frame.height;
          const ctx=c.getContext("2d")!;ctx.drawImage(frame,0,0);
          const hits=model.detect(c).detections;
          let cars=0;
          for(const h of hits){
            const b=h.boundingBox,label=h.categories[0]?.categoryName;if(!b||!label)continue;
            const person=label==="person";if(!person)cars++;
            ctx.strokeStyle=ctx.fillStyle=person?"#ff6868":"#54ffac";ctx.strokeRect(b.originX,b.originY,b.width,b.height);
            ctx.fillText(label,b.originX,Math.max(11,b.originY-2));
          }
          onCount(cars);
          const when=new Date(r.headers.get("X-Retrieved-At")??Date.now()).toLocaleTimeString();
          setStatus(`Fetched ${when} · ${cars} vehicle detections. Refreshes every 30 s. Image capture time is unavailable.`);
        }finally{frame.close();}
      }catch{if(active)setStatus("The DOT snapshot or detector is unavailable. Retry in 30 seconds.");}
      if(active)timer=setTimeout(()=>void read(),30000);
    }
    void read();
    return ()=>{active=false;controller.abort();clearTimeout(timer);void detector.then(m=>m.close()).catch(()=>{});};
  },[onCount]);
  return <div><strong>New England Thruway at Bartow · NYC DOT</strong><canvas className="bartow-frame" ref={image}/><p role="status">{status}</p><small>Detected traffic density influences simulated through traffic. This roadside camera does not show residential parking bays.</small></div>;
}
