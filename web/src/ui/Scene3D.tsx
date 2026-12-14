import { useEffect, useRef, useState } from "react";
import type { Mode, SegmentId, SiteFixture } from "../contract/types";
import type { LoopGeometry } from "../domain/geometry";
import { LoopScene, webglAvailable, type GraphicsMode, type SceneUpdate } from "../scene/LoopScene";
import { ModeLabel } from "./ModeLabel";
import { COLOR } from "./colors";
import { fixedWeather, type WeatherKind } from "../domain/weather";

const LEGEND: Record<Mode, [string, string][]> = {
  simulation: [["#2ee88a", "Open space"], [COLOR.free, "3+ spaces"], [COLOR.partial, "1–2 spaces"], [COLOR.full, "Full"], [COLOR.closed, "Closed by sign"], ["#ff7a1a", "Searching car"], ["#ffd23f", "Followed car"]],
  last_observed: [[COLOR.free, "Open"], [COLOR.partial, "Partial view"], [COLOR.full, "Full"], [COLOR.stale, "Stale"], [COLOR.closed, "Closed by sign"], [COLOR.unknown, "Unknown"]],
  arrival_forecast: [[COLOR.high, "High"], [COLOR.medium, "Medium"], [COLOR.low, "Low"], [COLOR.closed, "Closed by sign"], [COLOR.unknown, "No estimate"], ["#a46bff", "Arrival preview"]],
};

interface Props {
  geo: LoopGeometry;
  site: SiteFixture;
  mode: Mode;
  version: number;
  update: SceneUpdate;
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
export function Scene3D({ geo, site, mode, version, update, focus, onSeek, reducedMotion, onSelect, onUnavailable, caption, hud, onPickPoint = null }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<LoopScene | null>(null);
  const [ready, setReady] = useState(false);
  const [graphics, setGraphics] = useState<GraphicsMode>(savedGraphics);
  const [weatherChoice, setWeatherChoice] = useState<"auto" | WeatherKind>("auto");
  // "As scheduled" follows the synthetic weather for the scenario time; any other choice is a demo override.
  const weather = weatherChoice === "auto" ? update.weather ?? null : fixedWeather(weatherChoice, update.weather?.tempF);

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

  useEffect(() => { if (focus) scene.current?.focusPoint(focus); }, [focus]);

  return (
    <figure className="scene3d" aria-label="3D view of the loop">
      <figcaption>
        <ModeLabel mode={mode} detail={`snapshot v${version}`} /> {caption}
      </figcaption>
      <div className={`scene-wrap${onPickPoint ? " picking" : ""}`}>
        {onPickPoint ? <div className="pick-hint" role="status">Tap where you are</div> : null}
      <div className="scene-host" ref={host} data-testid="scene-3d" role="img" aria-label={`3D view, ${caption}. The same information is in the list and the 2D schematic.`} />
        {hud ? (
          <div className="scene-hud" aria-hidden="true" data-testid="scene-hud">
            <strong style={{ color: hud.color }}>{hud.value}</strong>
            <span>{hud.label}</span>
          </div>
        ) : null}
        {weather ? (
          <div className="scene-weather" data-testid="scene-weather" data-kind={weather.kind}>
            {weather.label} · {weather.tempF}°F <span>synthetic weather</span>
          </div>
        ) : null}
        <div className="scene-legend" aria-hidden="true">
          {LEGEND[mode].map(([c, t]) => (
            <span key={t}><i style={{ background: c }} />{t}</span>
          ))}
        </div>
      </div>
      <div className="scene-tools">
        <button type="button" className="btn" disabled={!ready} onClick={() => scene.current?.resetCamera()}>Overview</button>
        <button type="button" className="btn" disabled={!ready} onClick={() => scene.current?.showSchoolyard()}>Zoom to P.S. 160 schoolyard</button>
        <button type="button" className="btn" disabled={!ready} onClick={() => scene.current?.showMall(false)}>Loop South shops</button>
        <button type="button" className="btn" disabled={!ready} onClick={() => scene.current?.showNeighborhoodTraffic()}>Neighborhood traffic</button>
        <button type="button" className="btn" disabled={!ready} onClick={() => scene.current?.showParkwayFrontage()}>Parkway-side traffic</button>
        <button type="button" className="btn" disabled={!ready} onClick={() => scene.current?.showMall(true)}>Einstein Post Office</button>
        <button type="button" className="btn" disabled={!ready} onClick={() => scene.current?.showEarhartHomes()}>Earhart Lane homes</button>
        <button type="button" className="btn" disabled={!ready} onClick={()=>scene.current?.showBollerHomes()}>Boller Avenue homes &amp; church</button>
        <button type="button" className="btn" disabled={!ready} onClick={()=>{
          const time=scene.current?.previewTrain(true);
          if(time!==undefined) onSeek(time);
        }}>Train behind Erskine Place</button>
        <button type="button" className="btn" disabled={!ready} onClick={() => scene.current?.streetView()}>Street level</button>
        <button type="button" className="btn" disabled={!ready} onClick={() => {
          const t = scene.current?.previewTrain();
          if (t !== undefined) onSeek(t);
        }}>Train on the river bridge</button>
        <button type="button" className="btn" disabled={!ready || !update.schoolDay} onClick={() => {
          onSeek(14*3600 + 26*60);
          scene.current?.focusPoint(geo.pointAt("D",145,geo.sideOffset("D-out")));
        }}>School buses · 2:26 PM</button>
        <button type="button" className="btn" disabled={!ready} onClick={() => {
          scene.current?.showSchoolFrontage();
        }}>School-facing angled row</button>
        <button type="button" className="btn" disabled={!ready} onClick={() => scene.current?.flyTo("C-out")}>
          Back-in angle parking
        </button>
        <button className="btn" disabled={!ready} onClick={()=>{if(scene.current)onSeek(scene.current.skyView(false));}}>Show sun · 3 PM</button>
        <button className="btn" disabled={!ready} onClick={()=>{if(scene.current)onSeek(scene.current.skyView(true));}}>Show moon · 9 PM</button>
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
        <span className="muted small">Drag to orbit, pinch or scroll to zoom, tap a curb to select it. Map data © OpenStreetMap contributors. People: Microsoft Rocketbox (MIT).</span>
      </div>
    </figure>
  );
}
