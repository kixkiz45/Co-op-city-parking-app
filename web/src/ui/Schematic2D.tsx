import { spaceOpen, type NeighborhoodSpace } from "../domain/neighborhood";
import { memo } from "react";
import type { Mode, SegmentId, SiteFixture } from "../contract/types";
import { SEGMENT_IDS } from "../contract/types";
import type { LoopGeometry, Vec2 } from "../domain/geometry";
import { roadName, segmentName, segmentShort } from "../domain/labels";
import type { ArrivalPlan } from "../domain/plan";
import type { Snapshot } from "../domain/replay";
import { BAND_META, STATUS_META, pct } from "./meta";
import { ModeLabel } from "./ModeLabel";

interface Props {
  conditions?:import("../domain/lifecycle").Conditions;
  spaces?: NeighborhoodSpace[];
  parkingTime?: number;
  geo: LoopGeometry;
  site?: SiteFixture;
  mode: Mode;
  plan: ArrivalPlan;
  snapshot: Snapshot;
  selected: SegmentId | null;
  onSelect: (s: SegmentId) => void;
  ghost?: { points: Vec2[]; at: Vec2; heading: number } | null;
  ghostLabel?: string;
  followed?: string | null;
  origin?: Vec2 | null;
  route?: Vec2[] | null;
  /** While set, a click on the map reports where (local metres) instead of selecting a side. */
  onPickPoint?: ((p: Vec2) => void) | null;
}

const P = ([x, y]: Vec2) => `${x.toFixed(1)},${(-y).toFixed(1)}`;

function sideStyle(mode: Mode, plan: ArrivalPlan, snap: Snapshot, seg: SegmentId) {
  const side = plan.sides.find((s) => s.segment === seg)!;
  if (mode === "simulation") {
    const free = snap.capacity[seg] - snap.occupancy[seg];
    const cls = free === 0 ? "st-full" : free <= 2 ? "st-partial" : "st-free";
    return { cls, dash: free === 0 ? "" : "", text: `${snap.occupancy[seg]}/${snap.capacity[seg]}`, label: `${free} free of ${snap.capacity[seg]} (simulation truth)` };
  }
  if (mode === "last_observed") {
    const m = STATUS_META[side.observed.status];
    const dash = { free: "", full: "", partial: "6 3", stale: "2 3", unknown: "1 4" }[side.observed.status];
    const gaps = side.observed.gaps;
    return { cls: m.cls, dash, text: `${m.glyph}${gaps !== null && side.observed.status !== "unknown" ? ` ${gaps}` : ""}`, label: `${m.label}${gaps !== null ? `, ${gaps} open` : ""}` };
  }
  const b = BAND_META[side.band];
  const dash = side.band === "unknown" ? "1 4" : "";
  return { cls: b.cls, dash, text: `${b.glyph}${side.forecast.p !== null ? ` ${pct(side.forecast.p)}` : ""}`, label: `${b.label}${side.forecast.p !== null ? `, ${pct(side.forecast.p)} simulated` : ""}` };
}

/** 2D schematic: a complete equivalent of the 3D view for every decision (VIS-07). */
function Schematic2DView({ conditions,spaces=[], parkingTime=0, geo, site, mode, plan, snapshot, selected, onSelect, ghost, ghostLabel, followed, origin, route, onPickPoint }: Props) {
  const g = geo.g;
  const best = plan.best?.segment;
  const corners = g.roads.map((r) => r.start);
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const pad = 45;
  // Widen the view to take in where you are and your route, when they lie outside the loop.
  const extra = [...spaces.map(s=>s.at), ...g.buildings.map(b=>b.center),...(origin ? [origin] : []), ...(route ?? [])];
  const ex = extra.map((p) => p[0]);
  const ey = extra.map((p) => p[1]);
  const box = { x0: Math.min(...xs, ...ex) - pad, x1: Math.max(...xs, ...ex) + pad, y0: Math.min(...ys, ...ey) - pad, y1: Math.max(...ys, ...ey) + pad };
  const inBox = (p: Vec2) => p[0] > box.x0 - 30 && p[0] < box.x1 + 30 && p[1] > box.y0 - 30 && p[1] < box.y1 + 30;
  const loopPts = corners.map(P).join(" ");
  const centre: Vec2 = [xs.reduce((a, b) => a + b) / 4, ys.reduce((a, b) => a + b) / 4];
  return (
    <figure className="schematic" data-testid="schematic-2d" data-snapshot-version={snapshot.version}>
      <figcaption>
        <ModeLabel mode={mode} detail={mode === "simulation" ? `snapshot v${snapshot.version}` : undefined} /> Einstein Loop from OpenStreetMap; curb spaces are assumptions.
      </figcaption>
      <svg
        className={onPickPoint ? "picking" : undefined}
        onClick={
          onPickPoint
            ? (e) => {
                const m = e.currentTarget.getScreenCTM();
                if (!m) return;
                const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
                onPickPoint([Math.round(pt.x * 10) / 10, Math.round(-pt.y * 10) / 10]);
              }
            : undefined
        }
        viewBox={`${box.x0} ${-box.y1} ${box.x1 - box.x0} ${box.y1 - box.y0}`}
        role="group"
        aria-label={`Map of the Einstein Loop: ${g.roads.map((r) => r.name).join(", ")}`}
      >
        <rect x={box.x0} y={-box.y1} width={box.x1 - box.x0} height={box.y1 - box.y0} className="block" />
        {site?.roads.filter((r) => r.line.some(inBox)).map((r, i) => (
          <polyline key={`r${i}`} points={r.line.map(P).join(" ")} className="site-road" strokeWidth={r.width_m} />
        ))}
        {site?.buildings.filter((b) => !b.building_id && b.footprint.some(inBox)).map((b, i) => (
          <polygon key={`b${i}`} points={b.footprint.map(P).join(" ")} className="site-building" />
        ))}
        {mode!=="last_observed" && spaces.map((s,i)=><circle key={i} cx={s.at[0]} cy={-s.at[1]} r={spaceOpen(s,parkingTime,conditions)?2.5:1.3} fill={spaceOpen(s,parkingTime,conditions)?"#008858":"#595e64"}/>)}
        {site?.rails?.map((r,i)=><polyline key={i} points={r.line.map(P).join(" ")} fill="none" stroke="#697077" strokeWidth={1.6}/>)}
        <polygon points={loopPts} className="road-loop" strokeWidth={g.road_width_m} />
        {g.buildings.map((b) => {
          const fp = site?.buildings.find((x) => x.building_id === b.building_id)?.footprint;
          return (
            <g key={b.building_id} className={`building ${plan.input.building === b.building_id ? "dest" : ""}`}>
              {fp ? (
                <polygon points={fp.map(P).join(" ")} />
              ) : (
                <rect x={b.center[0] - b.size[0] / 2} y={-b.center[1] - b.size[1] / 2} width={b.size[0]} height={b.size[1]} rx={3} />
              )}
              <text x={b.center[0]} y={-b.center[1] + 4} textAnchor="middle">{b.name}</text>
              <circle cx={b.entrance[0]} cy={-b.entrance[1]} r={3} className="entrance" />
            </g>
          );
        })}
        {g.entries.map((e) => {
          const dx = e.corner[0] - centre[0];
          const dy = e.corner[1] - centre[1];
          const n = Math.hypot(dx, dy) || 1;
          return (
            <text key={e.entry_id} x={e.corner[0] + (dx / n) * 16} y={-(e.corner[1] + (dy / n) * 16)} className="entry-label" textAnchor="middle" dominantBaseline="middle">
              {e.entry_id}
            </text>
          );
        })}
        {mode === "simulation"
          ? SEGMENT_IDS.flatMap((seg) =>
              [...snapshot.slots[seg].keys()].map((slot) => {
                const [x, y] = geo.slotPoint(seg, slot);
                const vid = snapshot.slots[seg].get(slot);
                return <rect key={`${seg}-${slot}`} x={x - 2} y={-y - 2} width={4} height={4} className={`car-dot ${vid === followed ? "followed" : ""}`} />;
              }),
            )
          : null}
        {SEGMENT_IDS.map((seg) => {
          const line = geo.segment(seg).local_line;
          const st = sideStyle(mode, plan, snapshot, seg);
          const [tx, ty] = geo.midpoint(seg, 10);
          return (
            <g
              key={seg}
              className={`seg ${st.cls} ${selected === seg ? "selected" : ""} ${mode === "arrival_forecast" && best === seg ? "best" : ""}`}
              role="button"
              tabIndex={0}
              aria-pressed={selected === seg}
              aria-label={`${segmentName(seg)}: ${st.label}`}
              onClick={() => !onPickPoint && onSelect(seg)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(seg);
                }
              }}
              data-segment={seg}
            >
              <polyline points={`${P(line[0])} ${P(line[1])}`} strokeDasharray={st.dash} />
              <text x={tx} y={-ty} textAnchor="middle" dominantBaseline="middle" className="seg-text">{st.text}</text>
              <title>{`${segmentShort(seg)}: ${st.label}`}</title>
            </g>
          );
        })}
        {ghost ? (
          <g className="ghost" data-testid="ghost-2d">
            <polyline points={ghost.points.map(P).join(" ")} />
            <rect x={ghost.at[0] - 3.5} y={-ghost.at[1] - 3.5} width={7} height={7} rx={1.5} />
            <text x={ghost.at[0]} y={-ghost.at[1] - 8} textAnchor="middle">Preview {ghostLabel}</text>
          </g>
        ) : null}
        {route && route.length > 1 ? <polyline className="you-route" points={route.map(P).join(" ")} data-testid="route-2d" /> : null}
        {origin ? (
          <g className="you" data-testid="origin-2d">
            <circle cx={origin[0]} cy={-origin[1]} r={6} />
            <text x={origin[0]} y={-origin[1] - 10} textAnchor="middle">You</text>
          </g>
        ) : null}
        {g.roads.map((r) => {
          const mid = geo.pointAt(r.road_id, geo.roadLength(r.road_id) / 2, 0);
          const [dx, dy] = geo.direction(r.road_id);
          // Text runs along the road and reads left to right; the arrow shows the simulated direction.
          let deg = (-Math.atan2(dy, dx) * 180) / Math.PI;
          const flip = deg > 90 || deg < -90;
          if (flip) deg += 180;
          return (
            <g key={r.road_id} className="road-label" transform={`translate(${mid[0]} ${-mid[1]}) rotate(${deg})`}>
              <text textAnchor="middle" dominantBaseline="middle">
                {flip ? "◀ " : ""}
                {roadName(r.road_id)}
                {flip ? "" : " ▶"}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

/** Memoized: re-renders only when its inputs change, not on every animation frame. */
export const Schematic2D = memo(Schematic2DView);
