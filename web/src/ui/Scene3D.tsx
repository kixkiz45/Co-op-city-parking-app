import {cameraColors} from "../domain/cameraStatus";
import { useDesktopLayout } from "./useDesktopLayout";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Mode, SegmentId, SiteFixture } from "../contract/types";
import type { LoopGeometry } from "../domain/geometry";
import { LoopScene, webglAvailable, type GraphicsMode, type SceneUpdate } from "../scene/LoopScene";
import { CameraDesk } from "./CameraDesk";
import { ModeLabel } from "./ModeLabel";
import { COLOR } from "./colors";
import { type WeatherKind } from "../domain/weather";

const LEGEND: Record<Mode, [string, string][]> = {
  simulation: [["#2ee88a", "Open space"], [COLOR.free, "3+ spaces"], [COLOR.partial, "1–2 spaces"], [COLOR.full, "Full"], [COLOR.closed, "Closed by sign"], ["#ff7a1a", "Searching car"], ["#ffd23f", "Followed car"]],
  last_observed: [[COLOR.free, "Open"], [COLOR.partial, "Partial view"], [COLOR.full, "Full"], [COLOR.stale, "Stale"], [COLOR.closed, "Closed by sign"], [COLOR.unknown, "Unknown"]],
  arrival_forecast: [[COLOR.high, "High"], [COLOR.medium, "Medium"], [COLOR.low, "Low"], [COLOR.closed, "Closed by sign"], [COLOR.unknown, "No estimate"], ["#a46bff", "Arrival preview"]],
};



interface Props {
  weatherChoice:"auto"|WeatherKind;setWeatherChoice:(choice:"auto"|WeatherKind)=>void;
  toolsHost: HTMLDivElement | null;
  geo: LoopGeometry;
  site: SiteFixture;
  mode: Mode;
  version: number;
  update: SceneUpdate;
  departureAlert?:string;
  marker?: [number,number];
  tour?:{segment?:SegmentId;at:[number,number]};
  focus?: [number,number];
  onSeek: (t: number) => void;
  reducedMotion: boolean;
  onSelect: (s: SegmentId) => void;
  onUnavailable: (reason: string) => void;
  caption: string;
  /** Big live figure over the map, e.g. "13" + "open spaces now". */
  hud?: { value: string; label: string; color: string } | null;
  /** While set, a tap on the map reports where (local metres) instead of selecting a curb. */
  onPickPoint?: ((p: [number, number]) => void) | null;
}

const WEATHER: ["auto" | WeatherKind, string][] = [["auto", "As scheduled"], ["clear", "Clear"], ["cloudy", "Cloudy"], ["rain", "Rain"], ["snow", "Snow"], ["fog", "Fog"]];
const GRAPHICS_KEY = "coop-graphics";
const GRAPHICS: [GraphicsMode, string][] = [["auto", "Auto"], ["low", "Low"], ["medium", "Medium"], ["high", "High"]];
function savedGraphics(): GraphicsMode {
  try {
    const v = localStorage.getItem(GRAPHICS_KEY);
    return GRAPHICS.some(([g]) => g === v) ? (v as GraphicsMode) : "auto";
  } catch {
    return "auto";
  }
}

/** VIS-01: 3D projection of the same snapshot the list shows. */
export function Scene3D({ weatherChoice,setWeatherChoice,toolsHost, geo, site, mode, version, update, tour, focus, marker, departureAlert, onSeek, reducedMotion, onSelect, onUnavailable, caption, hud, onPickPoint = null }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<LoopScene | null>(null);
  const [monitorActive,setMonitorActive]=useState(false);
  const [ready, setReady] = useState(false);
  const [graphics, setGraphics] = useState<GraphicsMode>(savedGraphics);

  // "As scheduled" follows the synthetic weather for the scenario time; any other choice is a demo override.
  const weather = update.weather ?? null;

  useEffect(() => {
    if (!host.current) return;
    if (!webglAvailable()) {
      onUnavailable("WebGL is not available in this browser");
      return;
    }
    try {
      scene.current = new LoopScene(host.current, geo, site, reducedMotion, savedGraphics());
      setReady(true);
    } catch (e) {
      onUnavailable(`3D view failed to start: ${(e as Error).message}`);
    }
    return () => {
      scene.current?.dispose();
      scene.current = null;
    };
  }, [geo, site, reducedMotion, onUnavailable]);

  useEffect(() => {
    if (scene.current) scene.current.onPick = onSelect;
  }, [onSelect]);

  useEffect(() => {
    if (scene.current) scene.current.onPickPoint = onPickPoint;
  }, [onPickPoint, ready]);

  useEffect(() => {
    scene.current?.update({ ...update, weather }, version);
  });

  useEffect(()=>{
    if(!ready||!focus||!scene.current)return;
    if(scene.current.monitor.index>=0){scene.current.selectMonitor(-1);setMonitorActive(false);}
    scene.current.focusPoint(focus);
  },[focus,ready]);
  useEffect(()=>{
    if(!ready||!tour||!scene.current)return;
    const view=scene.current;
    if(view.monitor.index>=0){view.selectMonitor(-1);setMonitorActive(false);}
    if(tour.segment)view.flyTo(tour.segment,true);
    else view.focusPoint(tour.at,true);
  },[tour,ready]);
  useEffect(()=>{scene.current?.markDeparture(monitorActive?undefined:marker);},[marker,ready,monitorActive]);

  useEffect(()=>{
    if(mode!=="simulation" && scene.current && scene.current.monitor.index>=0){scene.current.selectMonitor(-1);setMonitorActive(false);}
  },[mode]);

  const isDesktop = useDesktopLayout();
  const jumpGroups = [
    { label: "Places", views: [
      ["Bay Plaza footbridge · Bartow Avenue",()=>scene.current?.showMallBridge()],
      ["Tower playground near P.S. 160", () => scene.current?.showTowerCourtyard()],
      ["P.S. 160 entrance & flag", () => scene.current?.showSchoolFlag()],
      ["School gate on the frontage road", () => scene.current?.showSchoolGate()],
      ["P.S. 160 schoolyard", () => scene.current?.showSchoolyard()],
      ["Loop South shops", () => scene.current?.showMall(false)],
      ["Einstein Post Office", () => scene.current?.showMall(true)],
      ["Earhart Lane homes", () => scene.current?.showEarhartHomes()],
      ["Boller Avenue homes & church", () => scene.current?.showBollerHomes()],
    ] },
    { label: "Traffic and parking", views: [
      ["Neighborhood traffic", () => scene.current?.showNeighborhoodTraffic()],
      ["Parkway-side traffic", () => scene.current?.showParkwayFrontage()],
      ["School-facing angled row", () => scene.current?.showSchoolFrontage()],
      ["Back-in angle parking", () => scene.current?.flyTo("C-out")],
    ] },
    { label: "Timed scenes", views: [
      ["Train behind Erskine Place", () => seek(scene.current?.previewTrain(true))],
      ["Train on the river bridge", () => seek(scene.current?.previewTrain())],
      ["School buses · 2:26 PM", () => {
        onSeek(14*3600 + 26*60);
        scene.current?.focusPoint(geo.pointAt("D",145,geo.sideOffset("D-out")));
      }, !update.schoolDay],
      ["Sun · 3 PM", () => seek(scene.current?.skyView(false))],
      ["Moon · 9 PM", () => seek(scene.current?.skyView(true))],
    ] },
  ] as const;
  function seek(t: number | undefined) { if (t !== undefined) onSeek(t); }
  const tools = <section className="map-navigation" aria-label="Map controls">
    <h3>Explore the map</h3>
    <fieldset className="camera-controls" disabled={monitorActive}><div className="camera-pair">
      <button disabled={!ready} onClick={() => scene.current?.resetCamera()}>Overview</button>
      <button disabled={!ready} onClick={() => scene.current?.streetView()}>Street level</button>
    </div>
    <label>Jump to
      <select disabled={!ready} defaultValue="" onChange={e => {
        const choice = e.currentTarget.value;
        for (const group of jumpGroups) {
          const view = group.views.find(([name]) => name === choice);
          if (view) view[1]();
        }
        e.currentTarget.value = "";
      }}>
        <option value="" disabled>Choose a place or scene…</option>
        {jumpGroups.map(group => <optgroup key={group.label} label={group.label}>
          {group.views.map(([name, , disabled = false]: readonly [string, () => void, boolean?]) =>
            <option key={name} value={name} disabled={disabled}>{name}</option>)}
        </optgroup>)}
      </select>
    </label>
    </fieldset><div className="scene-settings">
        <label className="inline small graphics">
          Graphics{" "}
          <select
            value={graphics}
            data-testid="graphics"
            onChange={(e) => {
              const g = e.target.value as GraphicsMode;
              setGraphics(g);
              scene.current?.setGraphics(g);
              try {
                localStorage.setItem(GRAPHICS_KEY, g);
              } catch {
                /* private mode: the choice lasts this visit */
              }
            }}
          >
            {GRAPHICS.map(([g, label]) => (
              <option key={g} value={g}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="inline small graphics">
          Weather{" "}
          <select value={weatherChoice} data-testid="weather" onChange={(e) => setWeatherChoice(e.target.value as "auto" | WeatherKind)}>
            {WEATHER.map(([w, label]) => (
              <option key={w} value={w}>
                {label}
              </option>
            ))}
          </select>
        </label>
    </div>
  </section>;

  return (
    <figure className="scene3d" aria-label="3D view of the loop">
      <div className={`scene-wrap${monitorActive ? " monitoring" : ""}${onPickPoint ? " picking" : ""}`}>
        {departureAlert&&!monitorActive&&<div className="cora-map-alert" role="status"><span className="cora-avatar"/><span><b>Cora · </b>{departureAlert}</span></div>}
        {onPickPoint ? <div className="pick-hint" role="status">Tap where you are</div> : null}
      <div className="scene-host" ref={host} data-testid="scene-3d" role="img" aria-label={`3D view, ${caption}. The same information is in the list and the 2D schematic.`} />
        {monitorActive && mode==="simulation" && (
          <div className="camera-key" role="group" aria-label="Camera detection colors">
            {Object.entries(cameraColors).map(([name,color])=>(
              <span key={name}><i style={{borderColor:color,borderStyle:name==="Vacant"?"dashed":"solid"}}/>
                {name==="≤5 min"?"May leave ≤5 min":name==="6–60 min"?"May leave 6–60 min":name==="Walking"?"Pedestrian":name==="Vacant"?"Empty space":name}
              </span>
            ))}
          </div>
        )}
        {hud && !monitorActive ? (
          <div className="scene-hud" aria-hidden="true" data-testid="scene-hud">
            <strong style={{ color: hud.color }}>{hud.value}</strong>
            <span>{hud.label}</span>
          </div>
        ) : null}
        {weather ? (
          <div className="scene-weather" data-testid="scene-weather" data-kind={weather.kind}>
            {weather.label} · {weather.tempF}°F <span>synthetic weather</span>{mode==="simulation"&&<div><b className="pedestrian-count"/> simulated pedestrians · area total</div>}
          </div>
        ) : null}
        <div hidden={monitorActive} className="scene-legend" aria-hidden="true">
          {LEGEND[mode].map(([c, t]) => (
            <span key={t}><i style={{ background: c }} />{t}</span>
          ))}
        </div>
      </div>
      <figcaption>
        <ModeLabel mode={mode} detail={`snapshot v${version}`} /> {caption}
      </figcaption>
      {mode==="simulation" && ready && scene.current && <CameraDesk capacities={update.capacities} buildings={geo.g.buildings} scene={scene.current} onActive={setMonitorActive}/>}
      {isDesktop && toolsHost ? createPortal(tools, toolsHost) : tools}
      <p className="scene-credit">Drag to orbit, scroll or pinch to zoom, and select a curb. Map data © OpenStreetMap contributors. Canopy: NYC Parks and The Nature Conservancy. People: Microsoft Rocketbox (MIT).</p>
    </figure>
  );
}
