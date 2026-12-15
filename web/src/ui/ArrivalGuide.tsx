import {CoraVoice} from "./CoraVoice";
import { scheduledArrival } from "../domain/scheduledArrival";
import type {GeometryFixture,BaselineFixture} from "../contract/types";
import { useEffect, useRef, useState } from "react";
import type { ArrivalPlan } from "../domain/plan";
import { segmentName } from "../domain/labels";
import { events, todayNY } from "./Noticeboard";
import {topicFor,outlook,walk} from "../domain/coraTopics";
import type {SegmentId} from "../contract/types";

const portraits = {welcome:"forecast-guide", thinking:"guide-thinking", discovery:"guide-discovery", pointing:"guide-pointing"};
export type Expression = keyof typeof portraits;

export function CoraCard({expression,openGuide}:{expression:Expression;openGuide:()=>void}){
  const card=useRef<HTMLElement>(null);
  const [visible,setVisible]=useState(false);
  useEffect(()=>{
    const observer=new IntersectionObserver(entries=>setVisible(entries.some(e=>e.isIntersecting)),{threshold:.35});
    if(card.current)observer.observe(card.current);
    return ()=>observer.disconnect();
  },[]);
  return <section ref={card} className="cora-card" aria-labelledby="cora-card-name">
    <VideoPortrait expression={expression} active={visible}/>
    <div className="cora-card-copy"><small>Your arrival guide</small><h2 id="cora-card-name">Hi, I’m Cora.</h2>
      <p>Looking for a space? Let’s find your first curb and a backup.</p>
      <button onClick={openGuide}>Chat & hear Cora <span aria-hidden="true">↗</span></button>
    </div>
  </section>;
}

type Street = {space:{street:string;at:[number,number]};open:number};
function answer(question:string, plan:ArrivalPlan, streets:Street[], at:string) {
  const q=question.toLowerCase();
  if(/event|calendar|weekend|happening|holiday/.test(q)){
    const next=events.filter(e=>e.day>=todayNY());
    return next.length?next.map(e=>e.day+" · "+e.title+". "+e.detail).join("\n\n"):"Check Riverbay’s events calendar on the neighborhood noticeboard for new dates.";
  }
  const street=streets.find(({space})=>q.includes(space.street.toLowerCase()));
  if(street)return `${street.space.street} has ${street.open} simulated openings at ${at}. Check posted signs at your space.`;
  if(/other|alternate|backup|full/.test(q))return plan.alternate?`Try ${segmentName(plan.alternate.segment)} next. ${walk(plan.alternate.walkM)} ${(plan.alternate.forecast.p??1)<.3?"It may be full too.":outlook(plan.alternate.forecast.p)}`:"There is no ranked alternate within your current walking limit.";
  if(/why|evidence/.test(q))return plan.reasons.join(" ")||"There is too little evidence to rank a curb.";
  if(/driver|reserv/.test(q))return "Two drivers can aim for the same opening. A recommendation does not hold it. Check your backup curb before you arrive.";
  if(/where|curb|walk|chance|arriv|park/.test(q)){
    const b=plan.best;
    return b?`Try ${segmentName(b.segment)} around ${at}. ${outlook(b.forecast.p)} ${walk(b.walkM)}`:"I can’t find a good curb within that walk. Try increasing your walking distance.";
  }
  return "I can explain your curb recommendation, compare a backup, or check a street in the simulated directory. Which would help?";
}

type ChatLine={general?:boolean;from:"you"|"cora";text:string};
const greeting = "Hey! How are you doing? I’m Cora.";
function VideoPortrait({expression,active,preview=false}:{expression:Expression;active:boolean;preview?:boolean}){
  const [still,setStill]=useState(()=>matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [take,replay]=useState(0);
  useEffect(()=>{
    const media=matchMedia("(prefers-reduced-motion: reduce)");
    const update=()=>setStill(media.matches);
    media.addEventListener("change",update);
    return ()=>media.removeEventListener("change",update);
  },[]);
  const moving=active&&!still;
  return <div className={"cora-film"+(preview?" cora-preview":"")} data-expression={expression}>
    <div className="cora-pose" role="img" aria-label={"Cora · "+expression} key={expression+take} data-moving={moving}>

    </div>
    {moving&&expression==="welcome"&&!preview&&<div className="cora-film-controls"><button onClick={()=>replay(t=>t+1)}>Replay wave</button></div>}
  </div>;
}
export function ArrivalGuide({canTour,departurePoint,onTour,clearTour,routeLabel,busInfo,school,observations,activity,news,weather,departure,geometry,baseline,plan,streets,at,notices,open,onClose,onOpen,quiet}:{
  canTour:boolean;departurePoint?:[number,number];
  onTour:(segment?:SegmentId,point?:[number,number])=>void;
  clearTour:()=>void;routeLabel:string;busInfo:(q:string)=>string;
  school:boolean;observations:number;activity:string;
  news:string;weather:string;departure:string;geometry:GeometryFixture;baseline:BaselineFixture;quiet:boolean;onOpen:()=>void;plan:ArrivalPlan;streets:Street[];at:string;notices:string[];open:boolean;onClose:()=>void}){
  const [floating,float]=useState(false);
  const [backupView,setBackupView]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const timer=useRef<ReturnType<typeof setTimeout>>();
  const [expression,setExpression]=useState<Expression>("welcome");
  const [lines,setLines]=useState<ChatLine[]>([]);
  const [intro,setIntro]=useState(false);
  const thread=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    let seen=false;try{seen=sessionStorage.getItem("cora-welcome")==="seen";}catch{}
    if(seen)return;
    const t=setTimeout(()=>{try{if(sessionStorage.getItem("cora-welcome")==="seen")return;}catch{} setIntro(true);},4800);
    return ()=>clearTimeout(t);
  },[]);
  function dismissIntro(){
    setIntro(false);try{sessionStorage.setItem("cora-welcome","seen");}catch{}
  }
  useEffect(()=>{if(open)dismissIntro();},[open]);
  useEffect(()=>{if(thread.current)thread.current.scrollTop=thread.current.scrollHeight;},[lines,open]);
  const [question,setQuestion]=useState(""),[reply,setReply]=useState("");
  useEffect(()=>{if(open){dialog.current?.show();}else {float(false);dialog.current?.close();setReply("");setExpression("welcome");}return ()=>clearTimeout(timer.current);},[open]);
  useEffect(()=>{
    if(notices[0]){
      clearTimeout(timer.current);
      setReply(notices[0]);
      setExpression("discovery");
    }
  },[notices]);
  const worker=useRef<Worker>();
  const request=useRef(0);
  const [chatMode,setChatMode]=useState("Off");
  const [spoken,setSpoken]=useState(greeting+" How can I help you find parking today?");
  function endLocal(error=false){
    worker.current?.terminate();worker.current=undefined;
    setChatMode(error?"Unavailable · Retry":"Off");
    setReply("");
    setExpression("welcome");
    request.current++;
  }
  useEffect(()=>()=>worker.current?.terminate(),[]);
  useEffect(()=>{
    if(!open){request.current++;setSpoken(greeting+" How can I help you find parking today?");}
  },[open]);
  function toggleLocal(){
    if(worker.current){endLocal();return;}
    setChatMode("Loading…");
    const w=new Worker(new URL("./coraChat.worker.ts",import.meta.url),{type:"module"});
    worker.current=w;
    w.onerror=()=>endLocal(true);
    w.onmessage=({data})=>{
      if(w!==worker.current)return;
      if(data.error){endLocal(true);return;}
      if(data.ready){setChatMode("Ready");return;}
      if(data.progress!==undefined){setChatMode("Loading "+data.progress+"%");return;}
      if(data.id===request.current)finish(data.text,false,true);
    };
  }
  function finish(result:string,found:boolean,general=false){
    setExpression(found?"discovery":"pointing");setReply("");setSpoken(result);
    setLines(prev=>[...prev,{from:"cora" as const,general,text:result}].slice(-30));
  }
  async function ask(q:string){
    if(!q.trim())return;
    const id=++request.current;
    const topic=topicFor(q.trim());
    const street=streets.find(({space})=>q.toLowerCase().includes(space.street.toLowerCase()));
    const scheduled=/\b(sun|mon|tues|wednes|thurs|fri|satur)day\b/i.test(q)&&/\d|park|arriv/i.test(q);
    const local=chatMode==="Ready"&&worker.current;
    const appQuestion=topic||street||scheduled||/\b(park(ing)?|curbs?|spots?|streets?|avenue|place|cars?|cameras?|co-op|bus|traffic|spaces?|backup|forecast|weather|news|events?|departures?|leaving|alternate|reserv\w*)\b/i.test(q);
    setLines(prev=>[...prev,{from:"you" as const,general:!!local&&!appQuestion,text:q.trim()}].slice(-30));
    clearTimeout(timer.current);setQuestion("");setExpression("thinking");setReply("Checking your trip…");
    if(local&&!appQuestion){
      setReply("Cora is thinking…");
      const messages=[...lines.filter(l=>l.general).slice(-4).map(l=>({role:l.from==="you"?"user":"assistant",content:l.text.slice(0,260)})),{role:"user",content:q.trim()}];
      if(messages[0]?.role==="assistant")messages.shift();
      local.postMessage({id,messages});
      return;
    }
    const side=topic==="alternate"?plan.alternate:plan.best;
    const showStreet=street&&(!topic||topic==="recommend");
    const trip=scheduled&&topic!=="bus"&&topic!=="reserve"?await scheduledArrival(q,plan,geometry,baseline):undefined;
    const replies={
      hello:"Hi! I’m Cora. I’m ready to help. Where are you headed?",
      thanks:"You’re welcome! Have a good trip.",
      reserve:"No space is held for you. Someone else may get there first, so keep a backup in mind.",
      cameras:"Eight simulated cameras share what they see. If more than one sees the same car, it counts once.",
      training:"This browser has "+observations+" parking samples from the simulation. The app uses past observations to improve its estimates.",
      colors:"Blue means parked, orange means moving and green means empty. Yellow means a car may leave within five minutes, purple within six to sixty minutes. Pink marks people walking.",
      signs:"Open Curb signs to check cleaning times and meter rules. Always check the posted sign before parking.",
      school:school?"In this simulation, school staff start leaving around 2:50 PM. Look for openings through 3:15 PM.":"There’s no school rush in this scenario.",
      voice:"Choose Hear Cora to listen. Mute Cora stops the voice.",
      activity,news:news||"I don’t have fresh headlines right now.",
      weather:weather||"There were no active local weather alerts at the last check.",
      departure,bus:topic==="bus"?busInfo(q):"",
      alternate:answer("backup",plan,streets,at),
      events:answer("events",plan,streets,at),
      recommend:answer("park",plan,streets,at),
      reasons:"I compare where a spot is likely to open, how far you’ll walk and which curbs are off limits. "+answer("park",plan,streets,at),
    };
    const result=trip?.text??(showStreet?answer(street.space.street,plan,streets,at):topic?replies[topic]:
      !appQuestion?"Enable local chat for general questions. I can already help you find parking.":
      "I don’t have a reliable answer for that. Try asking for the best curb or a backup.");
    if(id===request.current)timer.current=setTimeout(()=>{
      if(id!==request.current)return;
      finish(result,!!showStreet);
      setBackupView(topic==="alternate");
      if(!canTour)return;
      if(trip){if(trip.segment){onTour(trip.segment);float(true);}return;}
      if(topic==="departure"&&departurePoint){onTour(undefined,departurePoint);float(true);return;}
      if(showStreet){onTour(undefined,street.space.at);float(true);}
      else if(side&&(topic==="recommend"||topic==="alternate"||topic==="reasons")){
        onTour(side.segment);float(true);
      }
    },350);
  }
  return <>{!open&&!quiet&&<div className="cora-dock">
    {intro&&<div className="cora-invite"><button aria-label="Dismiss Cora’s suggestion" onClick={dismissIntro}>×</button><VideoPortrait expression="welcome" active preview/><strong>Hi, I’m Cora.</strong><p>I can explain your best curb or find a backup.</p><button onClick={onOpen}>Chat with Cora ↗</button></div>}
    <button className="cora-fab" aria-label="Chat with Cora" onClick={onOpen}><span className="cora-avatar"/><b>Cora</b></button>
  </div>}<dialog className={"guide-dialog"+(floating?" guiding":"")} onKeyDown={e=>{if(e.key==="Escape")onClose();}} ref={dialog} onClose={onClose} aria-labelledby="guide-title">
    {floating&&<div className="tour-summary"><div className="cora-avatar"/><div><strong>Cora · Simulation</strong><p>{spoken}</p><small>{routeLabel}</small></div>
      <button aria-label="Close guide" onClick={onClose}>×</button>
      <div className="tour-actions"><button onClick={()=>{float(false);clearTour();}}>Back to chat</button>
      {plan.alternate&&<button onClick={()=>ask(backupView?"Where should I park?":"What’s my backup?")}>{backupView?"First choice":"Show backup"}</button>}</div></div>}
    <header><span>CO-OP CITY PARKING</span><button autoFocus onClick={onClose} aria-label="Close arrival guide">×</button></header>
    <VideoPortrait expression={expression} active={open}/><h2 id="guide-title">Cora <small>Arrival guide</small></h2>
    <CoraVoice open={open} text={spoken}/>
    <div className="cora-local"><button onClick={toggleLocal}>{worker.current?"Turn off local chat":"Enable local chat"}</button> <span>{chatMode}</span>
      <small>{chatMode==="Ready"?"SmolLM2 runs here. General chat may be inaccurate. Parking answers use app data.":"Optional SmolLM2 · about 140 MB plus runtime on first use. Parking help works without it."}</small></div>
    <div className="cora-thread" ref={thread} role="log" aria-label="Chat with Cora" aria-live="polite"><p className="cora-line"><strong>{greeting}</strong><br/>{answer("Where should I park?",plan,streets,at)}</p>
    {lines.map((line,i)=><p key={i} className={"cora-line "+line.from}><small>{line.from==="you"?"You":"Cora"}</small>{line.text}</p>)}{reply&&<p className="cora-line">{reply}</p>}</div>
    <div className="guide-buttons">{["Will a car leave soon?","Why this curb?","What’s my backup?","Tuesday 3 PM + 20 minute drive","Local events?","Bronx headlines?"].map(q=><button key={q} onClick={()=>ask(q)}>{q}</button>)}{plan.best&&<button onClick={()=>ask("Where should I park?")}>Show me where to park ↗</button>}</div>
    <form onSubmit={e=>{e.preventDefault();ask(question);}}><label htmlFor="guide-question">Ask about your trip</label><div><input id="guide-question" value={question} maxLength={240} onChange={e=>setQuestion(e.target.value)} placeholder={chatMode==="Ready"?"Chat or ask about your trip…":"Which curb is closest?"}/><button disabled={!question.trim()}>Ask</button></div></form>
    {notices.length>0&&<section><h3>Trip notices</h3><ul>{notices.map((n,i)=><li key={i}>{n}</li>)}</ul></section>}
  </dialog></>;
}
