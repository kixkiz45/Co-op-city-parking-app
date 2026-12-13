import { memo } from "react";
import type { BuildingId, EntryId } from "../contract/types";
import { BUILDING_IDS } from "../contract/types";
import { buildingName } from "../domain/labels";
import { clockTime, tToLocalHHMM } from "../domain/time";

export interface PlanSettings {
  building: BuildingId;
  etaMin: number;
  walkToleranceM: number;
  entry: EntryId;
}

interface Props {
  value: PlanSettings;
  onChange: (v: PlanSettings) => void;
  asOf: number;
  startUtc: string;
  duration: number;
}

const PRESETS = [0, 15, 30, 60];

function PlanFormView({ value, onChange, asOf, startUtc, duration }: Props) {
  const set = (patch: Partial<PlanSettings>) => onChange({ ...value, ...patch });
  const arrival = asOf + value.etaMin * 60;
  const maxMin = Math.max(0, Math.floor((duration - asOf) / 60) - 1);
  return (
    <form className="card plan-form" aria-label="Plan my arrival" onSubmit={(e) => e.preventDefault()}>
      <h2>Your trip</h2>
      <fieldset>
        <legend>Destination</legend>
        <div className="chips seg" role="radiogroup" aria-label="Building">
          {BUILDING_IDS.map((b) => (
            <label key={b} className={`chip ${value.building === b ? "on" : ""}`}>
              <input type="radio" name="building" value={b} checked={value.building === b} onChange={() => set({ building: b })} />
              {buildingName(b)}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Arriving</legend>
        <div className="chips seg" role="radiogroup" aria-label="Arrival preset">
          {PRESETS.map((m) => (
            <label key={m} className={`chip ${value.etaMin === m ? "on" : ""}`}>
              <input type="radio" name="eta" value={m} checked={value.etaMin === m} onChange={() => set({ etaMin: m })} />
              {m === 0 ? "Now" : `In ${m} min`}
            </label>
          ))}
        </div>
        <div className="trip-time">
          <label className="inline">
            <span>Minutes from now</span>
            <input
              type="number" min={0} max={maxMin} inputMode="numeric" value={value.etaMin}
              onChange={(e) => set({ etaMin: Math.max(0, Math.min(maxMin, Number(e.target.value) || 0)) })}
            />
          </label>
          <label className="inline">
            <span>or at</span>
            <input
              type="time" value={tToLocalHHMM(arrival)} aria-label="Arrival time (New York)"
              onChange={(e) => {
                const [h, m] = e.target.value.split(":").map(Number);
                const target = (h ?? 0) * 3600 + (m ?? 0) * 60;
                set({ etaMin: Math.max(0, Math.min(maxMin, Math.round((target - asOf) / 60))) });
              }}
            />
          </label>
        </div>
        <p className="muted small">Arrival {clockTime(startUtc, arrival)} New York time. Manual ETA only: no location, no trip history.</p>
      </fieldset>
      <fieldset>
        <legend>Walking limit</legend>
        <div className="walk-row">
          <input
            type="range" min={50} max={300} step={10} value={value.walkToleranceM}
            onChange={(e) => set({ walkToleranceM: Number(e.target.value) })} aria-label="Walking limit in metres"
          />
          <output>{value.walkToleranceM} m</output>
        </div>
      </fieldset>
      <fieldset>
        <legend>Approach</legend>
        <div className="chips seg" role="radiogroup" aria-label="Entry">
          {(["E1", "E2"] as const).map((e) => (
            <label key={e} className={`chip ${value.entry === e ? "on" : ""}`}>
              <input type="radio" name="entry" value={e} checked={value.entry === e} onChange={() => set({ entry: e })} />
              {e === "E1" ? "North-west entry" : "South-east entry"}
            </label>
          ))}
        </div>
      </fieldset>
    </form>
  );
}

/** Memoized: re-renders only when its inputs change, not on every animation frame. */
export const PlanForm = memo(PlanFormView);
