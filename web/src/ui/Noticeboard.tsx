const issue=(date:string)=>"https://issuu.com/cctimes/docs/co-op_city_times_"+date;
export const events=[
  {day:"2026-12-15",title:"Community center survey closes",detail:"Riverbay is collecting residents’ ideas for the community centers.",source:"Co-op City Times · Dec 12",url:issue("12-12-26")},
  {day:"2026-12-19",title:"Building 16 holiday celebration",detail:"4–7 PM · Building 16B association room, 600 Baychester Avenue.",source:"Co-op City Times · Dec 5",url:issue("12-05-26"),start:"20261219T210000Z",end:"20261220T000000Z"},
  {day:"2026-12-25",title:"Christmas Day",detail:"Federal holiday. Check individual service and parking schedules.",source:"U.S. Office of Personnel Management",url:"https://www.opm.gov/policy-data-oversight/pay-leave/federal-holidays/#url=2026"},
];
type EventItem=typeof events[number];
export const todayNY=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const month=(d:string)=>new Date(d+"T12:00:00Z").toLocaleString("en-US",{month:"short",timeZone:"UTC"});
function saveDate(e:EventItem){
  const escape=(s:string)=>s.replace(/\\/g,"\\\\").replace(/\n/g,"\\n").replace(/[,;]/g,c=>"\\"+c);
  const date=e.day.replaceAll("-","");
  const lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Co-op City Parking//Neighborhood dates//EN","BEGIN:VEVENT","UID:"+date+"@co-op-city-parking","DTSTAMP:"+new Date().toISOString().replace(/[-:]/g,"").replace(/\.\d{3}/,""),e.start?"DTSTART:"+e.start:"DTSTART;VALUE=DATE:"+date,...(e.end?["DTEND:"+e.end]:[]),"SUMMARY:"+escape(e.title),"DESCRIPTION:"+escape(e.detail),"URL:"+e.url,"BEGIN:VALARM","TRIGGER:-P1D","ACTION:DISPLAY","DESCRIPTION:"+escape(e.title),"END:VALARM","END:VEVENT","END:VCALENDAR"];
  const url=URL.createObjectURL(new Blob([lines.join("\r\n")+"\r\n"],{type:"text/calendar"}));
  const a=document.createElement("a");a.href=url;a.download=date+"-coop-city.ics";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function NoticeRail(){
  const next=events.find(e=>e.day>=todayNY());
  return <a className="notice-rail" href="#community"><img src={import.meta.env.BASE_URL+"noticeboard/section-five.webp"} alt=""/><span>Neighborhood noticeboard ↘</span>
    {next?<><b>{month(next.day)} {Number(next.day.slice(-2))}</b><strong>{next.title}</strong></>:<strong>Local stories and resources</strong>}
  </a>;
}
function NeighborhoodStory(){
  return <article className="board-cover">
      <img src={import.meta.env.BASE_URL+"noticeboard/section-five.webp"} alt="Aerial view of the towers, streets and green spaces of Section 5"/>
      <div><small>From the Co-op City Times · Dec 12, 2026</small><h3>Garage 7 and the streets around it</h3><p>Section 5 shareholders met with Riverbay on December 10 about the garage vacate order.</p><a href={issue("12-12-26")}>Read the neighborhood report ↗</a></div>
    </article>;
}
export function NoticeboardLead(){
  const upcoming=events.filter(e=>e.day>=todayNY());
  return <>
  <header className="board-mast"><div><small>Co-op City · The Bronx</small><h2>Neighborhood noticeboard</h2></div><a href="https://issuu.com/cctimes" target="_blank" rel="noreferrer">Read the Times ↗</a></header>
  <div className="board-leads"><NeighborhoodStory/>

    <section className="board-dates"><h3>On the calendar</h3>{upcoming.map(e=><article key={e.day}><time dateTime={e.day}><small>{month(e.day)}</small><b>{e.day.slice(-2)}</b></time><div><strong>{e.title}</strong><p>{e.detail}</p><a href={e.url}>{e.source} ↗</a> · <button onClick={()=>saveDate(e)}>Save date</button></div></article>)}<a href="https://www.coopcity.com/events">Riverbay events calendar ↗</a></section>
    <article className="neighbor-profile"><img src={import.meta.env.BASE_URL+"noticeboard/sotomayor.webp"} alt="Justice Sonia Sotomayor in her judicial robes"/><div><small>People of Co-op City</small><h3>Sonia Sotomayor</h3><p>Before joining the U.S. Supreme Court, Sotomayor lived in Co-op City with her family as a teenager.</p><a href="https://coophousing.org/cooperative-homes-for-justices-where-three-supremes-lived/">Read her story ↗</a></div></article>
  </div>
  <div className="board-resources">
    <article><small>On this day · May 14, 1966</small><h3>Breaking ground in the Bronx</h3><a href="https://www.coopcity.com/aboutus/">Riverbay’s neighborhood history ↗</a></article>
    <article><small>Driver safety</small><h3>Leave extra stopping distance on snow and ice</h3><a href="https://dmv.ny.gov/book/export/html/1551">New York driver’s manual ↗</a></article>
    <article><small>Insurance desk</small><h3>New York’s 2026 auto insurance reforms</h3><a href="https://www.dfs.ny.gov/industry-guidance/circular-letters/c32026-01">Read the state’s bulletin ↗</a></article>
    <article><small>Auto services</small><h3>Find a registered shop or dealer</h3><a href="https://dmv.ny.gov/know-your-rights-in-auto-repair">Repairs ↗</a> · <a href="https://dmv.ny.gov/brochure/let-the-buyer-be-aware">Buying a car ↗</a></article>
  </div></>;
}
