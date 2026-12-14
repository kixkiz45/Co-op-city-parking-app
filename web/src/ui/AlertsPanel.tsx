import { useEffect, useMemo, useRef, memo } from "react";
import { alertLog, type AlertEntry, type AlertOutcome, type AlertSubscription } from "../domain/alerts";
import type { ArrivalPlan, PlanContext } from "../domain/plan";
import { buildingName, segmentName } from "../domain/labels";
import { clockTime } from "../domain/time";
import { BAND_META } from "./meta";

const OUTCOME_TEXT: Record<AlertOutcome, string> = {
  delivered: "Shown in app",
  suppressed_duplicate: "Not shown: duplicate",
  suppressed_stale: "Not shown: evidence stale",
  expired: "Not shown: window expired",
  revoked: "Not shown: alert cancelled",
};

interface Props {
  onNotice?: (text:string)=>void;
  ctx: PlanContext;
  plan: ArrivalPlan;
  asOf: number;
  startUtc: string;
  sub: AlertSubscription | null;
  onChange: (s: AlertSubscription | null) => void;
}

/** In-app mock alerts. No SMS, push, email or network request exists in this code path. */
function AlertsPanelView({ ctx, plan, asOf, startUtc, sub, onChange, onNotice }: Props) {
  const cache = useRef(new Map());
  const key = sub ? JSON.stringify(sub) : "";
  const cacheKey = useRef("");
  if (cacheKey.current !== key + ctx.fixture.observations.length) {
    cache.current = new Map();
    cacheKey.current = key + ctx.fixture.observations.length;
  }
  const log: AlertEntry[] = useMemo(() => (sub && asOf >= sub.createdT ? alertLog(ctx, sub, asOf, cache.current) : []), [ctx, sub, asOf]);
  const delivered = log.filter((e) => e.outcome === "delivered");
  const newest = delivered[delivered.length-1];
  const last = useRef("");
  useEffect(()=>{
    if(!newest){last.current="";return;}
    const id=key+newest.dedupeKey+newest.t;
    if(last.current!==id){last.current=id;onNotice?.(newest.message);}
  },[key,newest,onNotice]);
  const held = log.filter((e) => e.outcome !== "delivered");
  const create = () =>
    onChange({
      id: `sub-${asOf}`,
      createdT: asOf,
      building: plan.input.building,
      entry: plan.input.entry,
      walkToleranceM: plan.input.walkToleranceM,
      targetT: plan.input.targetT,
      windowEndT: plan.input.targetT + 600,
      threshold: "medium",
      revokedT: null,
    });
  return (
    <section className="card alerts" aria-labelledby="alerts-title" data-testid="alerts">
      <h3 id="alerts-title">Alert preview</h3>
      <p className="notice small">Demo: alerts appear here only. No SMS, push or email is ever sent, and nothing is stored.</p>
      {!sub ? (
        <button type="button" className="btn" onClick={create} disabled={plan.input.targetT <= asOf}>
          🔔 Alert me if this arrival gets worse
        </button>
      ) : (
        <>
          <p className="small">
            Watching {buildingName(sub.building)} for {clockTime(startUtc, sub.targetT)}: tell me if the best side drops below{" "}
            <strong>{sub.threshold}</strong> or the recommended side changes. Window ends {clockTime(startUtc, sub.windowEndT)}.
            {sub.revokedT !== null ? ` Cancelled at ${clockTime(startUtc, sub.revokedT)}.` : ""}
          </p>
          <div className="row">
            {sub.revokedT === null ? (
              <button type="button" className="btn" onClick={() => onChange({ ...sub, revokedT: asOf })}>Cancel alert</button>
            ) : null}
            <button type="button" className="btn" onClick={() => onChange(null)}>Clear</button>
          </div>
          <div role="status" aria-live="polite" data-testid="alert-inbox">
            {delivered.length === 0 ? (
              <p className="muted small">No alerts yet{asOf > sub.windowEndT ? "; the window has ended." : "."}</p>
            ) : (
              <ul className="inbox">
                {delivered.map((e) => (
                  <li key={`${e.t}-${e.dedupeKey}`} className="alert-item">
                    <strong>{clockTime(startUtc, e.t)}</strong> {e.message}{" "}
                    {e.segment ? `Now: ${segmentName(e.segment)}, ${BAND_META[e.band].label.toLowerCase()}.` : ""}{" "}
                    <span className="muted small">Forecast valid until {clockTime(startUtc, e.forecastExpiresT)} · in-app mock</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {held.length ? (
            <details>
              <summary className="small">{held.length} held back (fail-closed)</summary>
              <ul className="small" data-testid="alerts-held">
                {held.map((e) => (
                  <li key={`${e.t}-${e.dedupeKey}-${e.outcome}`}>
                    {clockTime(startUtc, e.t)} · {e.kind.replace(/_/g, " ")} · {OUTCOME_TEXT[e.outcome]}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}
    </section>
  );
}

/** Memoized: re-renders only when its inputs change, not on every animation frame. */
export const AlertsPanel = memo(AlertsPanelView);
