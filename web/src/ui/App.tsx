import {activity,type DayPattern,type Season} from "../domain/activity";
import {bucket,learnedCounts,type Sample} from "../domain/cameraLearning";
import {trainingData} from "../domain/cameraData";
import {arrivals,stops} from "../domain/lifecycle";
import {streetDeparture} from "../domain/streetDeparture";
import {placements} from "../scene/curbCamera";
import {segmentName as departureName} from "../domain/labels";
const stagedBays=new Set<number>(placements.map(m=>m.space));
import { departureForecast, type CurbDeparture } from "../domain/departures";
import { DepartureWatch } from "./DepartureWatch";
import { useDesktopLayout } from "./useDesktopLayout";
import { LocalDesk, useLocalDesk, headline } from "./LocalDesk";
import { NoticeRail } from "./Noticeboard";
import { ArrivalGuide, CoraCard, type Expression } from "./ArrivalGuide";
import { CommunityBrief, CurbTicker } from "./CommunityBrief";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Mode, ScenarioFixture, SegmentId } from "../contract/types";
import { loadScenario, loadStatic, type StaticData } from "../data/fixtures";
import { LoopGeometry } from "../domain/geometry";
import { MODE_LABEL, roadName, segmentName, streetShort } from "../domain/labels";
import { ingest } from "../domain/observations";
import { planArrival } from "../domain/plan";
import { clockTime } from "../domain/time";
import { MotionIndex } from "../domain/motion";
import { findExampleCar, ghostRoute } from "../domain/arrival";
import { Replay } from "../domain/replay";
import { useClock } from "../state/useClock";
import { PlanForm, type PlanSettings } from "./PlanForm";
import { Comparisons, PlanResult } from "./PlanResult";
import { Playback } from "./Playback";
import { Schematic2D } from "./Schematic2D";
import { pct } from "./meta";
import { RuleChips, SideList } from "./SideList";
import cleaningRecords from "../domain/neighborhoodCleaning.json";
import { nearbyOpenings, neighborhoodSpaces, spaceOpen } from "../domain/neighborhood";
import { Scene3D } from "./Scene3D";
import { WatchArrival } from "./WatchArrival";
import { AlertsPanel } from "./AlertsPanel";
import type { AlertSubscription } from "../domain/alerts";
import { curbCallouts, curbColors, observedMeters, openSlots, sceneHud } from "./colors";
import { LiveSummary } from "./LiveSummary";
import { clock12, ruleText, closedLabel, closures, dayNotice, momentOf } from "../domain/curbRules";
import { fixedWeather,type WeatherKind,weatherAt } from "../domain/weather";
import { dayInfo } from "../domain/model";
import { WhereAreYou } from "./WhereAreYou";
import { ParkedCard } from "./ParkedCard";
import { loadParked, saveParked, type ParkedCar } from "../domain/parked";
import { SEGMENT_IDS } from "../contract/types";
import type { Vec2 } from "../domain/geometry";
import { landmarks as findLandmarks, type Origin } from "../domain/origin";
import { buildRoadGraph, driveTimes } from "../domain/route";

function usePrefersReducedMotion(): boolean {
  const query = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  const [reduced, setReduced] = useState(query?.matches ?? false);
  useEffect(() => {
    if (!query) return;
    const on = () => setReduced(query.matches);
    query.addEventListener("change", on);
    return () => query.removeEventListener("change", on);
  }, [query]);
  return reduced;
}

export function App() {
  const [data, setData] = useState<StaticData | null>(null);
  const [scenarioFile, setScenarioFile] = useState<string | null>(null);
  const [fixture, setFixture] = useState<ScenarioFixture | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadStatic()
      .then((d) => {
        setData(d);
        const preferred = new URLSearchParams(location.search).get("scenario");
        const pick = d.index.scenarios.find((s) => s.scenario_id === preferred) ?? d.index.scenarios.find((s) => s.sim_ref === "SIM-05") ?? d.index.scenarios[0]!;
        setScenarioFile(pick.file);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!scenarioFile) return;
    setFixture(null);
    loadScenario(scenarioFile).then(setFixture).catch((e: Error) => setError(e.message));
  }, [scenarioFile]);

  return (
    <div className="shell">
      <header className="hero">
        <div className="hero-inner">
          <div className="brand">
            <span className="parking-mark" aria-hidden="true">P</span>
            <div>
              <h1>Co-op City Parking</h1>
              <p>Section 5 / Bronx, NY</p>
            </div>
          </div>
          <nav className="desktop-nav" aria-label="Main"><a href="#trip-map">Parking map</a><a href="#curb-cameras" onClick={()=>document.querySelector<HTMLDetailsElement>(".camera-desk details.network-info")?.setAttribute("open","")}>Cameras</a><a href="#after-parking">My alerts</a><a href="#community">Neighborhood</a></nav>
          <span className="synthetic-badge" role="note">Synthetic demo · not real parking data</span>
          {data ? (
            <label className="scenario-pick">
              <span>Scenario</span>
              <select value={scenarioFile ?? ""} onChange={(e) => setScenarioFile(e.target.value)}>
                {data.index.scenarios.map((s) => (
                  <option key={s.file} value={s.file}>{s.sim_ref} · {s.name}</option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        {fixture ? (
          <details className="story"><summary>Scenario details</summary>
            <p className="story-text"><strong>{fixture.scenario.sim_ref}: {fixture.scenario.name}.</strong> {fixture.scenario.description}</p>
            <div className="meta">Seed {fixture.scenario.seed} · {fixture.scenario.engine_version} · digest {fixture.event_digest.slice(7, 19)}…</div>
          </details>
        ) : null}
      </header>
      {error ? <p role="alert" className="card error">{error}</p> : null}
      {data && fixture ? <Demo key={fixture.scenario.scenario_id} data={data} fixture={fixture} /> : !error ? <div className="layout"><p className="card">Loading synthetic scenario…</p></div> : null}
      <footer className="muted small">
        Section 5 parking prototype. Rooftop views simulate curb activity. Camera records cover residential parking bays.
        Parking forecasts are estimates. Confirm posted signs when you arrive.
      </footer>
    </div>
  );
}

function Demo({ data, fixture }: { data: StaticData; fixture: ScenarioFixture }) {
  const geo = useMemo(() => new LoopGeometry(data.geometry), [data.geometry]);
  const replay = useMemo(() => new Replay(fixture), [fixture]);
  const motion = useMemo(() => new MotionIndex(fixture.events, geo), [fixture, geo]);
  const reducedMotion = usePrefersReducedMotion();
  const [use3d, setUse3d] = useState(() => new URLSearchParams(location.search).get("no3d") !== "1");
  const [no3dReason, setNo3dReason] = useState<string | null>(null);
  const onUnavailable = useCallback((reason: string) => setNo3dReason(reason), []);
  const duration = fixture.clock.duration_s;
  // The scene comes alive on load (cars driving) unless the reader prefers reduced motion or the URL says ?autoplay=0.
  const [autoPlay] = useState(() => new URLSearchParams(location.search).get("autoplay") !== "0" && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  const [demoWatch]=useState(()=>new URLSearchParams(location.search).get("watch"));
  const clock = useClock(duration, demoWatch==="B-in" ? 39600 : demoWatch ? 37800 : fixture.demo.now_t, autoPlay);
  const [mode, setMode] = useState<Mode>("simulation");
  const [selected, setSelected] = useState<SegmentId | null>(null);
  const [watchFrom, setWatchFrom] = useState(0);
  const [alertSub, setAlertSub] = useState<AlertSubscription | null>(null);
  const basePlanCtx = useMemo(() => {
    const rulesBySide = Object.fromEntries(data.geometry.segments.map((s) => [s.segment_id, s.curb_rules?.rules ?? []]));
    const m1 = { weights: data.model.weights, modelVersion: data.model.model_version, day: dayInfo(fixture.clock.start_utc, rulesBySide) };
    return { fixture, geometry: data.geometry, baseline: data.baseline, m1 };
  }, [fixture, data]);
  const [settings, setSettings] = useState<PlanSettings>({
    building: fixture.demo.building_id,
    etaMin: fixture.demo.eta_min,
    walkToleranceM: fixture.demo.walk_tolerance_m,
    entry: "E1",
  });

  // Where the driver is: drive time from there to every side, over the real street network.
  const graph = useMemo(() => buildRoadGraph(data.site), [data.site]);
  const buildingIds = useMemo(() => data.geometry.buildings.map((b) => b.building_id), [data.geometry]);
  const places = useMemo(() => findLandmarks(data.site, data.geometry), [data.site, data.geometry]);
  const curbPoints = useMemo(() => SEGMENT_IDS.map((s) => geo.midpoint(s)), [geo]);
  const [origin, setOrigin] = useState<Origin | null>(null);
  const scenarioId = fixture.scenario.scenario_id;
  const [parked, setParkedState] = useState<ParkedCar | null>(() => loadParked(scenarioId));
  const setParked = useCallback(
    (car: ParkedCar | null) => {
      setParkedState(car);
      saveParked(scenarioId, car);
    },
    [scenarioId],
  );
  const [picking, setPicking] = useState(false);
  const reach = useMemo(() => (origin ? driveTimes(graph, origin.at, curbPoints) : null), [graph, origin, curbPoints]);
  const driveS = useMemo(() => (reach ? Object.fromEntries(SEGMENT_IDS.map((s, i) => [s, reach[i]!.s])) : undefined), [reach]);
  const pickPoint = useMemo(
    () =>
      picking
        ? (at: Vec2) => {
            setOrigin({ at, label: "The spot you tapped", source: "map" });
            setPicking(false);
          }
        : null,
    [picking],
  );

  const second = Math.floor(clock.t);
  const minute = Math.floor(second / 60) * 60;
  const rules = useMemo(() => Object.fromEntries(data.geometry.segments.map((s) => [s.segment_id, s.curb_rules?.rules ?? []])), [data.geometry]);
  const moment = useMemo(() => momentOf(fixture.clock.start_utc, minute), [fixture, minute]);
  const [weatherChoice,setWeatherChoice]=useState<"auto"|WeatherKind>("auto");
  const weather=useMemo(()=>{
    const scheduled=weatherAt(fixture.clock.start_utc,minute);
    return weatherChoice==="auto"?scheduled:fixedWeather(weatherChoice,scheduled.tempF);
  },[fixture,minute,weatherChoice]);
  const [season,setSeason]=useState<Season>("fall");
  const [pattern,setPattern]=useState<DayPattern|"auto">("auto");
  const conditions=useMemo(()=>{
    const day:DayPattern=pattern==="auto"?(moment.holiday?"holiday":"weekday"):pattern;
    const date=pattern==="auto"?fixture.clock.start_utc.slice(0,10).replaceAll("-",""):
      {friday:"20261113",sunday:"20261115",eve:"20261125",holiday:"20261111",weekday:"20261110"}[pattern];
    return {date,scenario:scenarioId,season,pattern:day,weather:weather.kind,
      school:pattern==="auto"?moment.schoolDay:day==="friday"||day==="weekday"||day==="eve",
      holiday:day==="holiday",sweeping:pattern==="auto"&&moment.weekday==="Wed"&&!moment.aspSuspended};
  },[fixture,scenarioId,weather.kind,moment.schoolDay,moment.holiday,moment.weekday,moment.aspSuspended,season,pattern]);
  const activityNow=activity(conditions,minute);
  const closedNow = useMemo(
    () => Object.fromEntries(Object.entries(closures(rules, moment)).map(([seg, r]) => [seg, closedLabel(r)])) as Partial<Record<SegmentId, string>>,
    [rules, moment],
  );
  const snapshot = replay.at(second);
  const ing = useMemo(() => ingest(fixture.observations, fixture.capacities, minute), [fixture, minute]);
  const [samples,setSamples]=useState<Sample[]>([]);
  useEffect(()=>{
    let active=true;
    const refresh=()=>{void trainingData().then(rows=>{if(active)setSamples(rows);}).catch(()=>{});};
    refresh();window.addEventListener("camera-trained",refresh);
    return ()=>{active=false;window.removeEventListener("camera-trained",refresh);};
  },[]);
  const counts=useMemo(()=>learnedCounts(samples,conditions,minute/60),[samples,conditions,minute]);
  const availability=useMemo(()=>learnedCounts(samples,conditions,minute/60,"availability"),[samples,conditions,minute]);
  const planCtx=useMemo(()=>({...basePlanCtx,cameraAvailability:(side:SegmentId,t:number)=>availability[bucket(conditions,t/60,side)]}),[basePlanCtx,availability,conditions]);
  const plan = useMemo(
    () =>
      planArrival(
        planCtx,
        { asOf: minute, targetT: Math.min(duration - 60, minute + settings.etaMin * 60), building: settings.building, walkToleranceM: settings.walkToleranceM, entry: settings.entry, driveS },
        ing,
      ),
    [planCtx, minute, settings, ing, duration, driveS],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName) || el.isContentEditable) return;
      if (e.key === " " && el.tagName !== "BUTTON" && el.getAttribute("role") !== "button") {
        e.preventDefault();
        clock.setPlaying(!clock.playing);
      } else if (e.key === "]") clock.setT(clock.t + 300);
      else if (e.key === "[") clock.setT(clock.t - 300);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [clock]);

  const targetT = plan.input.targetT;
  const [cleaningStreet,setCleaningStreet] = useState<keyof typeof cleaningRecords>("Einstein Loop South");
  const [streetFocus,setStreetFocus] = useState<[number,number]>();
  const outerSpaces = useMemo(() => neighborhoodSpaces(data.site,data.geometry),[data]);
  const [limitToTrip,setLimitToTrip] = useState(false);
  const [parkingNear, setParkingNear] = useState("");
  const searchPlaces = places.filter(p => /Avenue|Erskine Place/.test(p.label));
  const parkingDestination = places.find(p => p.label === parkingNear)?.at ??
    data.geometry.buildings.find(b => b.building_id === settings.building)!.entrance;
  const nearby = useMemo(() => nearbyOpenings(outerSpaces,
    parkingDestination,
    targetT, limitToTrip ? settings.walkToleranceM : Infinity,conditions), [conditions,outerSpaces,parkingDestination,targetT,settings.walkToleranceM,limitToTrip]);
  const [selectedStreet, setSelectedStreet] = useState("");
  const [allStreets, setAllStreets] = useState(false);
  const visibleStreets = allStreets ? nearby : nearby.slice(0,4);
  const parkingRow = visibleStreets.find(row => row.space.street === selectedStreet) ?? nearby[0];
  const [watching, setWatching] = useState(false);
  const exampleCar = useMemo(
    () => findExampleCar(fixture.events, (id) => motion.eventsOf(id), settings.building, settings.entry, watching ? watchFrom : targetT),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fixture, motion, settings.building, settings.entry, targetT, watching],
  );
  const ghostSeg = mode === "arrival_forecast" && plan.best && targetT > minute ? plan.best.segment : null;
  const ghost = useMemo(() => (ghostSeg ? ghostRoute(geo, settings.entry, ghostSeg, settings.building) : null), [geo, ghostSeg, settings.entry, settings.building]);
  // Per-second and per-minute inputs for the scene, so a frame that only moves cars does not rebuild them.
  const curb = useMemo(
    () => ({
      curbColors: curbColors(mode, plan, snapshot, closedNow),
      openSlots: mode === "simulation" ? openSlots(snapshot, closedNow) : null,
      callouts: curbCallouts(mode, plan, snapshot, streetShort, closedNow),
      meters: mode === "last_observed" ? observedMeters(plan, fixture.capacities) : null,
    }),
    [mode, plan, snapshot, fixture.capacities, closedNow],
  );
  const [guideOpen,setGuideOpen] = useState(false);
  const [expression,setExpression] = useState<Expression>("welcome");
  const [notices,setNotices] = useState<string[]>([]);
  const notify = useCallback((message:string)=>{
    setNotices(previous=>[message,...previous.filter(n=>n!==message)].slice(0,5));
    setExpression("discovery");
  },[]);
  const bestSegment = plan.best?.segment;
  const previousBest = useRef(bestSegment);
  useEffect(()=>{
    if(bestSegment && previousBest.current!==bestSegment){
      notify("Your arrival forecast now favors "+segmentName(bestSegment)+".");
    }
    previousBest.current=bestSegment;
  },[bestSegment,notify]);
  const showOnMap = useCallback(
    (seg: SegmentId) => {
      setExpression("pointing");
      setSelected(seg);
      document.querySelector(".col-map")?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
    },
    [reducedMotion],
  );
  const stopWatching = useCallback(() => setWatching(false), []);
  // On a phone the map sits above this panel: bring it into view so there is something to tap.
  const startPicking = useCallback(
    (on: boolean) => {
      setPicking(on);
      if (on) document.querySelector(".col-map")?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
    },
    [reducedMotion],
  );
  const bestIdx = plan.best ? SEGMENT_IDS.indexOf(plan.best.segment) : -1;
  const [tour,setTour]=useState<{segment?:SegmentId;at:[number,number]}>();
  const guideRoute=useMemo(()=>{
    if(!tour)return null;
    const from=origin?.at??data.geometry.entries.find(e=>e.entry_id===settings.entry)?.corner;
    return from?driveTimes(graph,from,[tour.at])[0]?.path:null;
  },[tour,origin,data.geometry,settings.entry,graph]);
  const route = reach && bestIdx >= 0 ? reach[bestIdx]!.path : null;
  const openGuide = useCallback(()=>setGuideOpen(true),[]);
  const startWatching = () => {
    if (!exampleCar) return;
    setWatchFrom(exampleCar.enterT);
    setWatching(true);
    setMode("simulation");
    clock.setT(exampleCar.enterT - 20);
    // Slow enough that the car drives believably, fast enough to park within half a minute.
    clock.setSpeed(reducedMotion ? 10 : 5);
    clock.setPlaying(true);
  };

  const start = fixture.clock.start_utc;
  const hud = sceneHud(mode, plan, snapshot, clockTime(start, targetT), closedNow);
  const regionalOpen = useMemo(()=>outerSpaces.filter(space=>spaceOpen(space,minute,conditions)).length,[conditions,outerSpaces,minute]);
  const isDesktop = useDesktopLayout();
  const [toolsHost, setToolsHost] = useState<HTMLDivElement | null>(null);
  const activeCurb = selected ? plan.sides.find(side => side.segment === selected) : plan.best;
  const departures=useMemo(()=>{
    const snap=replay.at(minute);
    const closing=closures(rules,momentOf(start,minute+300));
    return Object.fromEntries(SEGMENT_IDS.map(seg=>[seg,departureForecast(data.departures,snap,seg,moment,!!closedNow[seg]||!!closing[seg],counts[bucket(conditions,minute/60,seg)])])) as Record<SegmentId,CurbDeparture>;
  },[replay,minute,rules,start,data.departures,moment,closedNow,counts,conditions]);
  const [departureChoice,setDepartureChoice]=useState<SegmentId|null>(()=>SEGMENT_IDS.find(id=>id===demoWatch)??null);
  const desk=useLocalDesk();
  const departureSide=departureChoice??activeCurb?.segment??"B-in";
  const departureUntil=clockTime(start,minute+300);
  const [outerStreet,setOuterStreet]=useState(()=>outerSpaces.find(s=>s.street===demoWatch)?.street??"");
  const [tracking,setTracking]=useState(false);
  const streetNames=useMemo(()=>Array.from(new Set(outerSpaces.map(s=>s.street))).sort(),[outerSpaces]);
  const nextBus=arrivals(conditions.date,second,0,3600)[0];
  const streetStats=counts[bucket(conditions,minute/60,outerStreet)];
  const nextStreetBay=useMemo(()=>streetDeparture(outerSpaces,outerStreet,minute,stagedBays,conditions),[conditions,outerSpaces,outerStreet,minute]);
  const candidate=useMemo(()=>{
    if(outerStreet){
      const next=nextStreetBay;
      if(!next)return;
      return {at:next.space.at,key:outerStreet+":"+next.space.seed,message:outerStreet+" · Bay "+next.bay+" may clear in about "+next.minutes+" min. Based on simulated parking patterns."+(streetStats&&streetStats[1]>=10?" Camera history: "+streetStats[0]+" of "+streetStats[1]+" occupied bays cleared within five minutes on this street.":"")};
    }
    const bay=departures[departureSide].bay;
    if(!bay||bay.probability<.6)return;
    const id=snapshot.slots[departureSide].get(bay.slot);
    if(!id||replay.at(minute).slots[departureSide].get(bay.slot)!==id)return;
    return {at:geo.slotPoint(departureSide,bay.slot),key:departureSide+":"+id,message:departureName(departureSide)+" · Bay "+(bay.slot+1)+" has a "+Math.round(bay.probability*100)+"% simulated chance of leaving by "+departureUntil+"."};
  },[departures,departureSide,departureUntil,outerStreet,nextStreetBay,minute,geo,snapshot,replay,streetStats]);
  const previewStarted=useRef(false);
  useEffect(()=>{
    if(demoWatch&&candidate&&!previewStarted.current){
      previewStarted.current=true;
      locateDeparture();
    }
  },[demoWatch,candidate]);
  const announced=useRef("");
  useEffect(()=>{
    if(!tracking||!candidate){announced.current="";return;}
    if(announced.current!==candidate.key){
      announced.current=candidate.key;
      notify(candidate.message);
    }
  },[candidate,tracking,notify]);
  function locateDeparture(){
    if(!candidate)return;
    if(!outerStreet)setDepartureChoice(departureSide);
    setTracking(true);
    setUse3d(true);
    setMode("simulation");
    setStreetFocus([...candidate.at]);
    requestAnimationFrame(()=>document.querySelector(".scene-wrap")?.scrollIntoView({block:"center"}));
  }
  const regionalHud = mode === "simulation" ? {...hud,value:String(Number(hud.value)+regionalOpen),label:`simulated openings · ${regionalOpen} on surrounding streets + ${hud.value} on the loop`} : hud;
  return (
    <main className="layout resident">
      <div className="workspace-heading">
        <CurbTicker streets={nearby} at={clockTime(start,targetT)} onSelect={street=>{setSelectedStreet(street);setAllStreets(true);}}/>
        <nav className="trip-links" aria-label="Parking sections">
          <a href="#trip-map">Map</a><a href="#street-parking">Street parking</a>
          <a href="#curb-signs">Curb signs</a><a href="#community">Community</a>
        </nav>
      </div>
      <aside className="curb-sidebar" aria-label="Curb details">
        <div className="curb-tools-card">
        <div className="curb-summary">
          <span>{selected ? "Selected curb" : "Recommended curb"}</span>
          {activeCurb ? <>
            <h2>{roadName(activeCurb.segment[0]!)}</h2>
            <p>{activeCurb.segment.endsWith("-in") ? "Inside curb" : "Outside curb"}</p>
            <p><strong>{activeCurb.walkM} m</strong> walk</p>
            <p>{activeCurb.closedBy ?? (activeCurb.forecast.p === null ? "No arrival estimate" : pct(activeCurb.forecast.p) + " simulated chance")}</p>
          </> : <h2>No curb within your walk has a usable estimate</h2>}
        </div>
        <section className="curb-signs">
          <h3>Posted signs <small>NYC DOT</small></h3>
          {activeCurb ? <>
            <div className="curb-switch">
              {plan.sides.filter(s => s.segment[0] === activeCurb.segment[0]).map(s =>
                <button key={s.segment} type="button" aria-pressed={s.segment === activeCurb.segment}
                  onClick={() => setSelected(s.segment)}>{s.segment.endsWith("-in") ? "Inside curb" : "Outside curb"}</button>)}
            </div>
            <RuleChips rules={rules[activeCurb.segment] ?? []} moment={moment} />
          </> : <p>Select a curb on the map to see its signs.</p>}
        </section>
        {!isDesktop&&<NoticeRail/>}
        </div>
        {!isDesktop&&<CoraCard expression={expression} openGuide={openGuide}/>}
        {isDesktop && <Comparisons plan={plan} startUtc={start} />}
      </aside>
      <div className="col-map stage" id="trip-map">
        <LiveSummary text={`${MODE_LABEL[mode]}: ${hud.value} ${hud.label}.${mode==="simulation"?` ${regionalOpen} open on surrounding streets.`:""}`} stepKey={`${mode}|${minute}|${settings.building}`} />
        <div className="stage-bar">
        <div className="mode-tabs" role="tablist" aria-label="Evidence mode">
          {(Object.keys(MODE_LABEL) as Mode[]).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} className={`tab mode-${m}`} onClick={() => setMode(m)}>
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>
        {isDesktop&&use3d&&!no3dReason&&mode==="simulation"&&<div id="camera-picker"/>}
        <div className="view-toggle">
          <label className="inline">
            <input type="checkbox" checked={use3d && !no3dReason} disabled={!!no3dReason} onChange={(e) => setUse3d(e.target.checked)} /> 3D view
          </label>
        </div>
        </div>
        {dayNotice(moment) ? (
          <p className="notice small day-notice" data-testid="day-notice" role="status">
            {dayNotice(moment)}
          </p>
        ) : null}
        {mode === "last_observed" ? (
          <p className="notice small" data-testid="live-off">
            Synthetic feed demo: aggregate counts per side only, never individual cars. Live tracking, phone location and external alerts are off.
          </p>
        ) : null}
        {no3dReason || !use3d ? (
          <div className="view-toggle">
            {no3dReason ? <span className="notice" role="status">3D unavailable ({no3dReason}). Every decision is in the 2D map and list below.</span> : null}
            {!use3d && !no3dReason ? <span className="muted small">3D turned off. The 2D map and list carry every decision.</span> : null}
          </div>
        ) : null}
        {use3d && !no3dReason ? (
          <Scene3D weatherChoice={weatherChoice} setWeatherChoice={setWeatherChoice}
            toolsHost={toolsHost}
            tour={tour} focus={streetFocus} marker={tracking&&mode==="simulation"?candidate?.at:undefined} departureAlert={tracking&&mode==="simulation"?candidate?.message:undefined}
            onSeek={clock.setT}
            geo={geo}
            site={data.site}
            mode={mode}
            version={snapshot.version}
            reducedMotion={reducedMotion}
            onSelect={setSelected}
            onUnavailable={onUnavailable}
            caption={mode === "simulation" ? "simulated cars with synthetic ids" : mode === "last_observed" ? "aggregate counts per side, no individual cars" : `likelihood per side at your arrival; purple dashed ghost = arrival preview for ${clockTime(start, targetT)}, a possible outcome, not tracking`}
            hud={regionalHud}
            onPickPoint={pickPoint}
            update={{
              poses: mode !== "last_observed" ? motion.poses(snapshot, clock.t, !reducedMotion) : null,
              ...curb,
              selected,
              highlight: tour?.segment ?? (mode === "arrival_forecast" ? plan.best?.segment ?? null : null),
              followId: watching && mode === "simulation" ? exampleCar?.vehicleId ?? null : null,
              ghost,
              origin: origin?.at ?? null,
              route: tour?guideRoute??null:route,
              neighborhoodTime: mode === "arrival_forecast" ? targetT : clock.t,
              timeOfDay: clock.t,
              capacities:fixture.capacities,conditions,schoolDay: conditions.school,
              weather,
              destination: settings.building,
            }}
          />
        ) : null}
        <Playback clock={clock} duration={duration} startUtc={start} snapshotVersion={snapshot.version} onRestart={() => clock.setT(0)} />
        <details className="learning"><summary>Camera learning · {Object.values(counts).reduce((n,p)=>n+p[1],0)} completed bay observations {nextBus&&" · "+nextBus[2]+" at "+clockTime(start,nextBus[0])}</summary>
          <p>All eight simulated views contribute once per visible bay. Five uninterrupted minutes are required. With 10 comparable observations, local departure rates adjust the five-minute vehicle forecast on the loop.</p>
          <p>{Object.values(availability).reduce((n,p)=>n+p[1],0)} complete curb scans. At least 10 matching scans with every bay visible are needed to adjust an arrival estimate. Missing views are excluded.</p>
          <p>{conditions.holiday?"Holiday service":conditions.school?"School day · staff departures 2:50–3:15 PM":"School closed"} · {weather.label} · {conditions.sweeping?"Sweeper pass 10–10:06 AM":"No scheduled sweeper pass"}</p>
          <p><a href="https://www.mta.info/developers">MTA scheduled arrivals</a> at four Einstein Loop stops. Passenger loads, staff shifts and weather effects are synthetic.</p>
        </details>
        <p className="muted small keys">Keys: Space play/pause · [ and ] move 5 minutes.</p>
      </div>
      <div className="resident-strip">
        <div className="watch-tile">
          {isDesktop&&<><h3>Departure watch</h3><p>{candidate?.message??"Watch a curb for a likely opening in the next five minutes."}</p></>}
          <details open={!isDesktop}><summary>Watch a curb or street</summary>
        <DepartureWatch street={outerStreet} streets={streetNames} onStreet={street=>{setOuterStreet(street);setTracking(false);}}
          action={<>
            {!tracking&&<button className="btn" onClick={()=>{if(!outerStreet)setDepartureChoice(departureSide);setTracking(true);}}>{outerStreet?"Watch this street":"Watch for a car · 60%+"}</button>}
            <button className="btn" disabled={!candidate||!!no3dReason} onClick={locateDeparture}>Show car on map</button>
            {tracking&&<button className="btn" onClick={()=>setTracking(false)}>Stop tracking</button>}
            <p role="status"><b>Cora · </b>{candidate?.message??"No individual car meets the five-minute alert criteria yet."}</p>
          </>} forecasts={departures} side={departureSide} select={setDepartureChoice} asOf={minute}
          until={departureUntil} days={data.departures.days} onNotice={notify}/>
          </details>
        </div>
        {isDesktop&&<><NoticeRail/><CoraCard expression={expression} openGuide={openGuide}/></>}
      </div>
      <section className="extra-map">
        {isDesktop&&<div ref={setToolsHost}/>}
        <section className="rhythm" aria-label="Neighborhood activity">
          <strong>Neighborhood activity</strong>
          <label>Day <select value={pattern} onChange={e=>setPattern(e.target.value as DayPattern|"auto")}>
            <option value="auto">Scenario day</option><option value="weekday">Weekday</option>
            <option value="friday">Friday shopping</option><option value="sunday">Sunday services</option>
            <option value="eve">Thanksgiving eve</option><option value="holiday">Veterans Day</option>
          </select></label>
          <label>Season <select value={season} onChange={e=>setSeason(e.target.value as Season)}>
            <option value="winter">Winter</option><option value="spring">Spring</option><option value="summer">Summer</option><option value="fall">Fall</option>
          </select></label>
          <button className="btn" onClick={()=>{clock.setPlaying(false);clock.setT(conditions.pattern==="sunday"?39900:64800);
            setMode("simulation");setUse3d(true);
            setStreetFocus(conditions.pattern==="sunday"?[-282,-266]:[-9,-56]);
            requestAnimationFrame(()=>document.querySelector(".scene-wrap")?.scrollIntoView({block:"center"}));}}>Preview {conditions.pattern==="sunday"?"11:05 AM":"6 PM"}</button>
          <details><summary>Activity sources</summary>
            <p>2025 hourly reference · {Math.round(activityNow.outdoor)} crossings at Concrete Plant Park · {Math.round(activityNow.transit)} Bx23 riders across the route. These are averages, not live Section 5 counts.</p>
            <p>Activity settings change simulated foot traffic, local driving and surrounding parking. The original loop replay, lighting and sign calendar retain their scenario date. Seasonal comparisons use fall MTA timetables. Store visits and worship trips are illustrative.</p>
            <a href="https://data.cityofnewyork.us/d/ct66-47at">NYC DOT counts</a> · <a href="https://data.ny.gov/d/gxb3-akrn">MTA ridership</a> · <a href="https://www.ncei.noaa.gov/data/global-historical-climatology-network-daily/access/USW00094728.csv">NOAA observations</a>
          </details>
        </section>
        <div className="map-actions" id="after-parking">
        <details className="schematic-wrap" open={!use3d || !!no3dReason}>
          <summary>2D schematic · Section 5 street parking</summary>
          <Schematic2D conditions={conditions} spaces={outerSpaces} parkingTime={mode==="arrival_forecast"?targetT:minute} geo={geo} site={data.site} mode={mode} plan={plan} snapshot={snapshot} selected={selected} onSelect={setSelected} ghost={ghost} ghostLabel={clockTime(start, targetT)} followed={watching ? exampleCar?.vehicleId ?? null : null} origin={origin?.at ?? null} route={route} onPickPoint={pickPoint} />
        </details>
        <details><summary>Follow an arrival</summary><WatchArrival
          car={exampleCar}
          live={exampleCar ? snapshot.vehicles.get(exampleCar.vehicleId) : undefined}
          t={second}
          startUtc={start}
          building={settings.building}
          watching={watching}
          onWatch={startWatching}
          onStop={stopWatching}
        />
        </details><details><summary>Parking reminder</summary><ParkedCard parked={parked} suggested={plan.best?.segment ?? null} rules={rules} asOf={minute} startUtc={start} onChange={setParked} />
        </details><details><summary>Arrival alerts</summary><AlertsPanel onNotice={notify} ctx={planCtx} plan={plan} asOf={minute} startUtc={start} sub={alertSub} onChange={setAlertSub} />
        </details>
        </div>
      </section>
      <section className="trip-first" aria-label="Trip settings">
        <PlanForm value={settings} onChange={setSettings} asOf={minute} startUtc={start} duration={duration} buildings={buildingIds} />
        <WhereAreYou
          origin={origin}
          landmarks={places}
          anchor={data.site.anchor}
          picking={picking}
          onPicking={startPicking}
          onChange={setOrigin}
          bestDriveS={plan.best?.driveS ?? null}
        />
        {isDesktop&&<section className="quick-answer">
          <strong>Arrival forecast</strong>
          {plan.best ? <>
            <h2>{roadName(plan.best.segment[0]!)}</h2>
            <p>{plan.best.segment.endsWith("-in")?"Inside":"Outside"} curb · {plan.best.walkM} m walk</p>
            <b>{plan.best.forecast.p===null?"—":pct(plan.best.forecast.p)}</b>
            <p>{plan.best.forecast.model_version.includes("+local-camera")?"Camera-adjusted simulated":"Simulated"} chance of a space at <strong>{clockTime(start,targetT)}</strong></p>
            <button className="btn primary" onClick={()=>showOnMap(plan.best!.segment)}>Show recommended curb ↗</button>
            <h3>Other options</h3>
            {plan.ranked.slice(1,3).map(side=><button className="option-row" key={side.segment} onClick={()=>showOnMap(side.segment)}>
              <span>{roadName(side.segment[0]!)}<small>{side.segment.endsWith("-in")?"Inside":"Outside"} · {side.walkM} m</small></span>
              <strong>{side.forecast.p===null?"—":pct(side.forecast.p)}</strong>
            </button>)}
            <small>A suggestion only. No space is reserved.</small>
          </>:<p>No eligible curb within your walking limit.</p>}
        </section>}
      </section>
      <div className="col-plan">
        <div className="forecast-stack">
          <PlanResult plan={plan} startUtc={start} onShow={showOnMap} />
        </div>
        <div className="street-stack">
        <section className="card street-directory" id="street-parking">
          <h2>Section 5 street parking</h2>
          <p>Simulated openings at {clockTime(start,targetT)}, sorted by straight-line distance to your destination. Confirm posted restrictions on each street.</p>
          <label>Parking near <select value={parkingNear} onChange={e => setParkingNear(e.target.value)}>
            <option value="">Trip destination</option>
            {searchPlaces.map(p => <option key={p.label}>{p.label}</option>)}
          </select></label>
          <label><input type="checkbox" checked={limitToTrip} onChange={e=>setLimitToTrip(e.target.checked)}/> Within my {settings.walkToleranceM} m walking limit</label>
          {parkingRow ? <div className="street-results">
            <table><caption>Simulated openings by street</caption>
              <thead><tr><th scope="col">Street</th><th scope="col">Open</th><th scope="col">Nearest</th></tr></thead>
              <tbody>{visibleStreets.map(({space,open,meters}) => <tr key={space.street} className={space.street === parkingRow.space.street ? "current-street" : ""}>
                <th scope="row"><label><input type="radio" name="parkingStreet" checked={space.street === parkingRow.space.street}
                  onChange={() => setSelectedStreet(space.street)} />{space.street}</label></th>
                <td>{open}</td><td>{Math.round(meters)} m</td>
              </tr>)}</tbody>
            </table>
            {nearby.length > 4 && <button className="btn" aria-expanded={allStreets} onClick={() => setAllStreets(!allStreets)}>{allStreets ? "Show nearest four" : `See all ${nearby.length} streets`}</button>}
            {use3d && !no3dReason && <button className="btn street-focus" onClick={() => {
              setStreetFocus([...parkingRow.space.at]); document.querySelector(".scene3d")?.scrollIntoView({block:"center"});
            }}>Show selected street on map</button>}
          </div> : <p>No simulated openings on additional streets within this distance.</p>}
          <details><summary>Street cleaning by block and side</summary>
            <label>Street <select aria-label="Street cleaning street" value={cleaningStreet} onChange={e => setCleaningStreet(e.target.value as keyof typeof cleaningRecords)}>
              {Object.keys(cleaningRecords).sort().map(street => <option key={street}>{street}</option>)}
            </select></label>
            <p>Cached NYC DOT signs. Check the posted sign at the space.</p>
            <ul>{cleaningRecords[cleaningStreet].map((r,i) => <li key={i}>{r.from} to {r.to}, {r.side} side · {r.days.join(", ")} {clock12(r.start)}–{clock12(r.end)}</li>)}</ul>
          </details>
          <details><summary>Parking and cleaning near P.S. 160</summary>
            <p>The diagonal bay across from the school is on Hutchinson River Parkway East. These two curb rules cover Einstein Loop South.</p>
            {(["D-in","D-out"] as const).map(id => <p key={id}><strong>{id === "D-in" ? "Inside curb" : "School-side curb"}</strong> · {rules[id]?.map(ruleText).join(" · ")}</p>)}
          </details>
        </section>
          <LocalDesk desk={desk}/>
          {!isDesktop && <Comparisons plan={plan} startUtc={start} />}
        </div>
      </div>
      <CommunityBrief/>
      <ArrivalGuide
        canTour={use3d&&!no3dReason}
        onTour={(segment,point)=>{
          setWatching(false);
          setMode("simulation");
          if(segment)setSelected(segment);
          const at=segment?geo.midpoint(segment):point;
          if(at)setTour({segment,at});
          document.querySelector(".scene3d, .col-map canvas")?.scrollIntoView({block:"center",behavior:reducedMotion?"auto":"smooth"});
        }}
        clearTour={()=>setTour(undefined)}
        routeLabel={use3d&&!no3dReason&&guideRoute&&guideRoute.length>1?(origin?"Blue line from your starting point":"Blue line from the selected approach"):""}
        busInfo={q=>{
          const line=q.toUpperCase().match(/\b(?:BX|Q)\s*\d+\b/)?.[0].replace(/\s/g,"");
          const stop=q.match(/\b\d{6}\b/)?.[0];
          const next=arrivals(conditions.date,second,0,86400).find(([,i,r])=>
            (!line||r===line)&&(!stop||stops[i]?.id===stop));
          return next?"The next "+next[2]+" is scheduled for "+clockTime(start,next[0])+" at stop "+stops[next[1]]?.id+" in this simulation. Check the MTA for live arrivals.":"I don’t see another matching bus on this day’s schedule.";
        }}
        school={conditions.school}
        observations={samples.length}
        activity={"The simulation uses weather, school days and local travel patterns. This hour’s reference is about "+Math.round(activityNow.transit)+" riders across the Bx23 route. That’s an average, not a live count."}
        news={desk.stories.map(s=>headline(s.title)+" · Bronx Times, "+s.published.slice(0,10)).join("\n\n")}
        weather={"In the simulation, the weather is "+weather.label+". "+(desk.alerts?.map(a=>a.headline).join("\n")??"Live weather alerts are unavailable.")}
        departurePoint={candidate?.at}
        departure={candidate?(outerStreet?"A car on "+outerStreet+" may leave in the next five minutes.":"A car on "+departureName(departureSide)+" may leave by "+departureUntil+"."):"I can’t confidently point to a car that’s about to leave here."}
        geometry={data.geometry} baseline={data.baseline} quiet={picking||watching} onOpen={openGuide} plan={plan} streets={nearby} at={clockTime(start,targetT)} notices={notices} open={guideOpen} onClose={()=>{setTour(undefined);setGuideOpen(false);}}/>

      <div className="col-wide" id="curb-signs">
        <SideList plan={plan} snapshot={snapshot} startUtc={start} selected={selected} onSelect={setSelected} rules={rules} moment={moment} />
      </div>
    </main>
  );
}
