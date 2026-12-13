import type { Mode, SegmentId } from "../contract/types";
import { SEGMENT_IDS } from "../contract/types";
import type { LoopGeometry, Vec2 } from "../domain/geometry";
import { segmentName, segmentShort } from "../domain/labels";
import type { ArrivalPlan } from "../domain/plan";
import type { Snapshot } from "../domain/replay";
import { BAND_META, STATUS_META, pct } from "./meta";
import { ModeLabel } from "./ModeLabel";

interface Props {
  geo: LoopGeometry;
  mode: Mode;
  plan: ArrivalPlan;
  snapshot: Snapshot;
  selected: SegmentId | null;
  onSelect: (s: SegmentId) => void;
  ghost?: { points: Vec2[]; at: Vec2; heading: number } | null;
  ghostLabel?: string;
  followed?: string | null;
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
export function Schematic2D({ geo, mode, plan, snapshot, selected, onSelect, ghost, ghostLabel, followed }: Props) {
  const g = geo.g;
  const half = g.loop_half_size_m;
  const best = plan.best?.segment;
  return (
    <figure className="schematic" data-testid="schematic-2d" data-snapshot-version={snapshot.version}>
      <figcaption>
        <ModeLabel mode={mode} detail={mode === "simulation" ? `snapshot v${snapshot.version}` : undefined} /> Schematic, not to scale or location.
      </figcaption>
      <svg viewBox="-150 -150 300 300" role="group" aria-label="Schematic of Roads A to D around Buildings 1 to 4">
        <rect x={-half - 8} y={-half - 8} width={2 * half + 16} height={2 * half + 16} className="road-loop" rx={10} />
        <rect x={-half + 8} y={-half + 8} width={2 * half - 16} height={2 * half - 16} className="block" rx={6} />
        {g.buildings.map((b) => (
          <g key={b.building_id} className={`building ${plan.input.building === b.building_id ? "dest" : ""}`}>
            <rect x={b.center[0] - b.size[0] / 2} y={-b.center[1] - b.size[1] / 2} width={b.size[0]} height={b.size[1]} rx={3} />
            <text x={b.center[0]} y={-b.center[1] + 5} textAnchor="middle">{b.building_id.slice(1)}</text>
            <circle cx={b.entrance[0]} cy={-b.entrance[1]} r={3} className="entrance" />
          </g>
        ))}
        {g.entries.map((e) => (
          <text key={e.entry_id} x={e.corner[0] * 1.2} y={-e.corner[1] * 1.2} className="entry-label" textAnchor="middle">{e.entry_id}</text>
        ))}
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
          const [tx, ty] = geo.midpoint(seg, 9);
          return (
            <g
              key={seg}
              className={`seg ${st.cls} ${selected === seg ? "selected" : ""} ${mode === "arrival_forecast" && best === seg ? "best" : ""}`}
              role="button"
              tabIndex={0}
              aria-pressed={selected === seg}
              aria-label={`${segmentName(seg)}: ${st.label}`}
              onClick={() => onSelect(seg)}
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
        {g.roads.map((r) => {
          const mid = geo.pointAt(r.road_id, geo.roadLength(r.road_id) / 2, 0);
          const [dx, dy] = geo.direction(r.road_id);
          return (
            <g key={r.road_id} className="road-label">
              <text x={mid[0] - dy * 0} y={-mid[1]} textAnchor="middle" dominantBaseline="middle">
                {r.road_id} {dx > 0 ? "→" : dx < 0 ? "←" : dy > 0 ? "↑" : "↓"}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
