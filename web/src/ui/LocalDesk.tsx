import { useEffect, useState } from "react";
import archive from "../data/bronx-headlines.json";
import { events,todayNY } from "./Noticeboard";

const forecast="https://forecast.weather.gov/MapClick.php?lat=40.8648&lon=-73.8229";
const date=(value:string)=>new Date(value).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"America/New_York"});
type Alert={title:string;headline:string;expires:string};
type Desk={photo:string|null;stories:typeof archive|null;alerts:Alert[]|null;checked:string};
export function headline(value:string){
  const field=document.createElement("textarea");
  field.innerHTML=value;
  return field.value;
}
export function useLocalDesk(){
  const [stories,setStories]=useState(archive);
  const [reading,setReading]=useState<Desk|null>(null);
  const [loading,setLoading]=useState(true);
  useEffect(()=>{
    const controller=new AbortController();
    const refresh=async()=>{
      try {
        const res=await fetch("/api/local-desk",{signal:controller.signal});
        if(!res.ok || !res.headers.get("content-type")?.includes("application/json"))throw Error();
        const data:Desk=await res.json();
        if(data.stories?.length)setStories(data.stories);
        setReading(data);
      } catch {if(!controller.signal.aborted)setReading(null);}
      finally {if(!controller.signal.aborted)setLoading(false);}
    };
    void refresh();
    const timer=setInterval(refresh,300000);
    return ()=>{controller.abort();clearInterval(timer);};
  },[]);
  const next=events.find(e=>e.day>=todayNY());
  const alerts=reading?.alerts?.filter(a=>Date.parse(a.expires)>Date.now());
  return {reading,stories,loading,next,alerts};
}
export function LocalDesk({desk}:{desk:ReturnType<typeof useLocalDesk>}){
  const {reading,stories,loading,next,alerts}=desk;
  return <section className="local-desk card" id="local-desk" aria-labelledby="desk-title">
    <header><img src={import.meta.env.BASE_URL+"noticeboard/section-five.webp"} alt="" /><div><small>CO-OP CITY · THE BRONX</small><h2 id="desk-title">Cora’s neighborhood brief</h2></div></header>
    <div className="desk-body"><div className="desk-weather"><b>Section 5 weather</b>
      {alerts?.length ? alerts.map(a=><p key={a.headline}>{a.headline} · Through {new Date(a.expires).toLocaleTimeString("en-US",{timeZone:"America/New_York",hour:"numeric",minute:"2-digit"})} ET</p>) :
      <p>{loading?"Checking weather alerts…":alerts?"No active alerts at the last check.":"Live alert status unavailable."}</p>}
      <a href={forecast}>National Weather Service ↗</a>{reading?.alerts && <small> · Checked {new Date(reading.checked).toLocaleTimeString("en-US",{timeZone:"America/New_York",hour:"numeric",minute:"2-digit"})} ET</small>}</div>
      <h3>Bronx headlines</h3>{stories.map(s=><a className="desk-story" href={s.url} key={s.url}>{reading?.photo===s.url&&<img className="desk-photo" src={"/api/local-desk/photo?story="+encodeURIComponent(s.url)} alt="" onError={e=>{e.currentTarget.hidden=true;}}/>}<strong>{headline(s.title)}</strong><small>Bronx Times · {date(s.published)} ↗</small></a>)}
      {!loading&&!reading?.stories?.length&&<small>Showing saved headlines.</small>}
      {next&&<a className="desk-date" href={next.url}><time dateTime={next.day}>{date(next.day+"T12:00:00Z")}</time><strong>{next.title}</strong><small>{next.source} ↗</small></a>}
    </div></section>;
}
