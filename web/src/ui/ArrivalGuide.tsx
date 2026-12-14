import { scheduledArrival } from "../domain/scheduledArrival";
import type {GeometryFixture,BaselineFixture} from "../contract/types";
import { useEffect, useRef, useState } from "react";
import type { ArrivalPlan } from "../domain/plan";
import { segmentName } from "../domain/labels";
import { events, todayNY } from "./Noticeboard";
import { pct } from "./meta";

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
      <button onClick={openGuide}>Chat with Cora <span aria-hidden="true">↗</span></button>
    </div>
  </section>;
}

type Street = {space:{street:string};open:number};
function answer(question:string, plan:ArrivalPlan, streets:Street[], at:string) {
  const q=question.toLowerCase();
  if(/event|calendar|weekend|happening|holiday/.test(q)){
    const next=events.filter(e=>e.day>=todayNY());
    return next.length?next.map(e=>e.day+" · "+e.title+". "+e.detail).join("\n\n"):"Check Riverbay’s events calendar on the neighborhood noticeboard for new dates.";
  }
  const street=streets.find(({space})=>q.includes(space.street.toLowerCase()));
  if(street)return `${street.space.street} has ${street.open} simulated openings at ${at}. Check posted signs at your space.`;
  if(/other|alternate|backup|full/.test(q))return plan.alternate?`Try ${segmentName(plan.alternate.segment)} next. The walk is about ${plan.alternate.walkM} m.`:"There is no ranked alternate within your current walking limit.";
  if(/why|evidence/.test(q))return plan.reasons.join(" ")||"There is too little evidence to rank a curb.";
  if(/driver|reserv/.test(q))return "Two drivers can aim for the same opening. A recommendation does not hold it. Check your backup curb before you arrive.";
  if(/where|curb|walk|chance|arriv|park/.test(q)){
    const b=plan.best;
    return b?`Try ${segmentName(b.segment)} for ${at}. The walk is about ${b.walkM} m. ${b.forecast.p===null?"No probability is available.":`The simulated chance of at least one space is ${pct(b.forecast.p)}.`}`:"No curb within your walking limit has a usable estimate.";
  }
  return "I can explain your curb recommendation, compare a backup, or check a street in the simulated directory. Which would help?";
}

type ChatLine={from:"you"|"cora";text:string};
const greeting = "Hey! How are you doing? I’m Cora.";
function VideoPortrait({expression,active,preview=false}:{expression:Expression;active:boolean;preview?:boolean}){
  const [still,setStill]=useState(()=>matchMedia("(prefers-reduced-motion: reduce)").matches);
  const video=useRef<HTMLVideoElement>(null);

  useEffect(()=>{
    const media=matchMedia("(prefers-reduced-motion: reduce)");
    const update=()=>setStill(media.matches);media.addEventListener("change",update);
    return ()=>media.removeEventListener("change",update);
  },[]);
  const base=import.meta.env.BASE_URL+"neighborhood/";
  const clip=base+portraits[expression]+".mp4";
  const poster=base+(expression==="welcome"?"cora-wave":portraits[expression])+".webp";
  const welcome=expression==="welcome";
  useEffect(()=>{
    if(!active || still || !video.current)return;
    const player=video.current;
    void player.play().catch(()=>{});
  },[active,still,expression,preview,welcome]);
  function replay(){
    const player=video.current;
    if(!player)return;
    player.currentTime=0;void player.play().catch(()=>{});
  }
  return <div className={"cora-film"+(preview?" cora-preview":"")} data-expression={expression}>
    {active&&!still?<video ref={video} key={clip} muted playsInline preload="metadata" poster={poster} src={clip} aria-label={welcome?"Cora waves hello":"Cora "+expression}/>:<img src={poster} alt=""/>}
    {active&&welcome&&!preview&&!still&&<div className="cora-film-controls"><button onClick={replay}>Replay wave</button></div>}
  </div>;
}
export function ArrivalGuide({news,weather,departure,geometry,baseline,plan,streets,at,notices,onMap,open,onClose,onOpen,quiet}:{news:string;weather:string;departure:string;geometry:GeometryFixture;baseline:BaselineFixture;quiet:boolean;onOpen:()=>void;plan:ArrivalPlan;streets:Street[];at:string;notices:string[];onMap:()=>void;open:boolean;onClose:()=>void}){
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
  useEffect(()=>{if(open){dialog.current?.showModal();}else {dialog.current?.close();setReply("");setExpression("welcome");}return ()=>clearTimeout(timer.current);},[open]);
  useEffect(()=>{
    if(notices[0]){
      clearTimeout(timer.current);
      setReply(notices[0]);
      setExpression("discovery");
    }
  },[notices]);
  async function ask(q:string){
    if(!q.trim())return;
    setLines(prev=>[...prev,{from:"you" as const,text:q.trim()}].slice(-30));
    clearTimeout(timer.current);setQuestion("");setExpression("thinking");setReply("Checking your trip…");
    const result=/news|headline/i.test(q)?news:/weather|blizzard|storm|snow alert/i.test(q)?(weather||"The National Weather Service reported no active Section 5 alerts at the last check."):/leav(e|ing)|depart|about to move/i.test(q)?departure:await scheduledArrival(q,plan,geometry,baseline)??answer(q,plan,streets,at);
    const found=streets.some(({space,open})=>open>0 && q.toLowerCase().includes(space.street.toLowerCase()));
    timer.current=setTimeout(()=>{setExpression(found?"discovery":"pointing");setReply("");setLines(prev=>[...prev,{from:"cora" as const,text:result}].slice(-30));},650);
  }
  return <>{!open&&!quiet&&<div className="cora-dock">
    {intro&&<div className="cora-invite"><button aria-label="Dismiss Cora’s suggestion" onClick={dismissIntro}>×</button><VideoPortrait expression="welcome" active preview/><strong>Hi, I’m Cora.</strong><p>I can explain your best curb or find a backup.</p><button onClick={onOpen}>Chat with Cora ↗</button></div>}
    <button className="cora-fab" aria-label="Chat with Cora" onClick={onOpen}><img src={import.meta.env.BASE_URL+"neighborhood/forecast-guide.webp"} alt=""/><b>Cora</b></button>
  </div>}<dialog className="guide-dialog" ref={dialog} onClose={onClose} aria-labelledby="guide-title">
    <header><span>CO-OP CITY PARKING</span><button autoFocus onClick={onClose} aria-label="Close arrival guide">×</button></header>
    <VideoPortrait expression={expression} active={open}/><h2 id="guide-title">Cora <small>Arrival guide</small></h2>
    <div className="cora-thread" ref={thread} role="log" aria-label="Chat with Cora" aria-live="polite"><p className="cora-line"><strong>{greeting}</strong><br/>{answer("Where should I park?",plan,streets,at)}</p>
    {lines.map((line,i)=><p key={i} className={"cora-line "+line.from}><small>{line.from==="you"?"You":"Cora"}</small>{line.text}</p>)}{reply&&<p className="cora-line">{reply}</p>}</div>
    <div className="guide-buttons">{["Will a car leave soon?","Why this curb?","What’s my backup?","Tuesday 3 PM + 20 minute drive","Local events?","Bronx headlines?"].map(q=><button key={q} onClick={()=>ask(q)}>{q}</button>)}{plan.best&&<button onClick={()=>{onClose();onMap();}}>Locate curb ↗</button>}</div>
    <form onSubmit={e=>{e.preventDefault();ask(question);}}><label htmlFor="guide-question">Ask about your trip</label><div><input id="guide-question" value={question} maxLength={240} onChange={e=>setQuestion(e.target.value)} placeholder="Which curb is closest?"/><button disabled={!question.trim()}>Ask</button></div></form>
    {notices.length>0&&<section><h3>Trip notices</h3><ul>{notices.map((n,i)=><li key={i}>{n}</li>)}</ul></section>}
  </dialog></>;
}
