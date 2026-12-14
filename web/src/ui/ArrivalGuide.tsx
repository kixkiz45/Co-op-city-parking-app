import { useEffect, useRef, useState } from "react";
import type { ArrivalPlan } from "../domain/plan";
import { segmentName } from "../domain/labels";
import { pct } from "./meta";

const portraits = {welcome:"forecast-guide", thinking:"guide-thinking", discovery:"guide-discovery", pointing:"guide-pointing"};
export type Expression = keyof typeof portraits;

export function Portrait({expression}:{expression:Expression}) {
  return <div className="guide-portrait" data-expression={expression} aria-hidden="true">
    {Object.entries(portraits).map(([pose,file])=><img key={file} className={pose===expression?"visible":""} src={import.meta.env.BASE_URL+"neighborhood/"+file+".webp"} alt="" />)}
  </div>;
}

type Street = {space:{street:string};open:number};
function answer(question:string, plan:ArrivalPlan, streets:Street[], at:string) {
  const q=question.toLowerCase();
  const street=streets.find(({space})=>q.includes(space.street.toLowerCase()));
  if(street)return `${street.space.street} has ${street.open} simulated openings at ${at}. Check posted signs at your space.`;
  if(/other|alternate|backup|full/.test(q))return plan.alternate?`Try ${segmentName(plan.alternate.segment)} next. The walk is about ${plan.alternate.walkM} m.`:"There is no ranked alternate within your current walking limit.";
  if(/why|evidence/.test(q))return plan.reasons.join(" ")||"There is too little evidence to rank a curb.";
  if(/driver|reserv/.test(q))return "In the two-driver demo, approaching the last likely opening sends the other driver to a backup. Parking elsewhere releases that demand. Neither driver holds a space.";
  if(/where|curb|walk|chance|arriv|park/.test(q)){
    const b=plan.best;
    return b?`Try ${segmentName(b.segment)} for ${at}. The walk is about ${b.walkM} m. ${b.forecast.p===null?"No probability is available.":`The simulated chance of at least one space is ${pct(b.forecast.p)}.`}`:"No curb within your walking limit has a usable estimate.";
  }
  return "I can explain your curb recommendation, compare a backup, or check a street in the simulated directory. Which would help?";
}

export function ArrivalGuide({plan,streets,at,notices,onMap,open,onClose}:{plan:ArrivalPlan;streets:Street[];at:string;notices:string[];onMap:()=>void;open:boolean;onClose:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const timer=useRef<ReturnType<typeof setTimeout>>();
  const [expression,setExpression]=useState<Expression>("welcome");
  const [question,setQuestion]=useState(""),[reply,setReply]=useState("");
  useEffect(()=>{if(open){dialog.current?.showModal();}else {dialog.current?.close();setReply("");setExpression("welcome");}return ()=>clearTimeout(timer.current);},[open]);
  useEffect(()=>{
    if(notices[0]){
      clearTimeout(timer.current);
      setReply(notices[0]);
      setExpression("discovery");
    }
  },[notices]);
  function ask(q:string){
    if(!q.trim())return;
    clearTimeout(timer.current);setQuestion("");setExpression("thinking");setReply("Checking your trip…");
    const result=answer(q,plan,streets,at);
    const found=streets.some(({space,open})=>open>0 && q.toLowerCase().includes(space.street.toLowerCase()));
    timer.current=setTimeout(()=>{setExpression(found?"discovery":"pointing");setReply(result);},650);
  }
  return <dialog className="guide-dialog" ref={dialog} onClose={onClose} aria-labelledby="guide-title">
    <header><span>CO-OP CITY PARKING</span><button autoFocus onClick={onClose} aria-label="Close arrival guide">×</button></header>
    <Portrait expression={expression}/><h2 id="guide-title">Arrival guide</h2>
    <p role="status">{reply||answer("Where should I park?",plan,streets,at)}</p>
    <div className="guide-buttons">{["Why this curb?","What’s my backup?"].map(q=><button key={q} onClick={()=>ask(q)}>{q}</button>)}{plan.best&&<button onClick={()=>{onClose();onMap();}}>Locate curb ↗</button>}</div>
    <form onSubmit={e=>{e.preventDefault();ask(question);}}><label htmlFor="guide-question">Ask about your trip</label><div><input id="guide-question" value={question} maxLength={240} onChange={e=>setQuestion(e.target.value)} placeholder="Which curb is closest?"/><button disabled={!question.trim()}>Ask</button></div></form>
    {notices.length>0&&<section><h3>Trip notices</h3><ul>{notices.map((n,i)=><li key={i}>{n}</li>)}</ul></section>}
  </dialog>;
}
