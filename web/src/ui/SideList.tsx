import { memo } from "react";
import type { SegmentId } from "../contract/types";
import type { ArrivalPlan } from "../domain/plan";
import type { Snapshot } from "../domain/replay";
import { segmentName } from "../domain/labels";
import { clockTime } from "../domain/time";
import { BAND_META, STATUS_META, pct } from "./meta";
import { ModeLabel } from "./ModeLabel";
import type { CurbRule } from "../contract/types";
import { blockingNow, nextSweepIn, ruleText, type Moment } from "../domain/curbRules";
import { minutes } from "../domain/time";

interface Props {
  plan: ArrivalPlan;
  snapshot: Snapshot;
  startUtc: string;
  selected: SegmentId | null;
  onSelect: (s: SegmentId) => void;
  /** Posted rules per side, and the scenario moment to judge them at. */
  rules?: Partial<Record<SegmentId, readonly CurbRule[]>>;
  moment?: Moment;
}

export function RuleChips({ rules, moment }: { rules: readonly CurbRule[]; moment?: Moment }) {
  if (!rules.length) return <span className="muted small">No signs on record</span>;
  const on = new Set(moment ? blockingNow(rules, moment) : []);
  const sweep = moment ? nextSweepIn(rules, moment) : null;
  return (
    <span className="rule-chips">
      {rules.map((r, i) => (
        <span key={i} className={`rule-chip rule-${r.kind}${on.has(r) ? " rule-on" : ""}`}>
          {on.has(r) ? "Now: " : ""}
          {ruleText(r)}
        </span>
      ))}
      {sweep !== null && sweep > 0 && sweep < 86400 ? <span className="rule-chip rule-soon">Cleaning in {minutes(sweep)}</span> : null}
    </span>
  );
}

/** VIS-07: the list carries every decision the map shows. */
function SideListView({ plan, snapshot, startUtc, selected, onSelect, rules, moment }: Props) {
  const rank = new Map(plan.ranked.map((s, i) => [s.segment, i + 1]));
  return (
    <section className="card" aria-labelledby="sides-title">
      <h3 id="sides-title">All eight curb sides</h3>
      <div className="table-scroll">
        <table className="sides" data-testid="side-list" data-snapshot-version={snapshot.version}>
          <thead>
            <tr>
              <th scope="col">Side</th>
              <th scope="col">Walk</th>
              <th scope="col"><ModeLabel mode="last_observed" /></th>
              <th scope="col"><ModeLabel mode="arrival_forecast" detail={clockTime(startUtc, plan.input.targetT)} /></th>
              <th scope="col"><ModeLabel mode="simulation" detail={`v${snapshot.version}`} /></th>
              {rules ? <th scope="col">Posted signs <span className="muted small">NYC DOT</span></th> : null}
            </tr>
          </thead>
          <tbody>
            {plan.sides.map((s) => {
              const st = STATUS_META[s.observed.status];
              const b = BAND_META[s.band];
              const o = s.observed.observation;
              return (
                <tr key={s.segment} className={selected === s.segment ? "selected" : ""} data-segment={s.segment}>
                  <th scope="row">
                    <button type="button" className="linkish" onClick={() => onSelect(s.segment)} aria-pressed={selected === s.segment}>
                      {rank.has(s.segment) ? <span className="rank">#{rank.get(s.segment)}</span> : null} {segmentName(s.segment)}
                    </button>
                  </th>
                  <td data-l="Walk">{s.walkM} m{s.withinWalk ? "" : <span className="muted"> (beyond limit)</span>}</td>
                  <td className={st.cls} data-l="Last observed · synthetic">
                    <span aria-hidden="true">{st.glyph}</span> {st.label}
                    {s.observed.gaps !== null && s.observed.status !== "unknown" ? ` · ${s.observed.gaps} open` : ""}
                    {o ? <span className="muted small"> · {clockTime(startUtc, o.observed_t)}</span> : null}
                  </td>
                  <td className={b.cls} data-l="Arrival forecast · synthetic">
                    <span aria-hidden="true">{b.glyph}</span> {s.forecast.p === null ? b.label : `${pct(s.forecast.p)} simulated`}
                    {s.forecast.abstain_reason === "observer_blocked" ? <span className="muted small"> · view blocked</span> : null}
                    {s.forecast.basis === "baseline_only" ? <span className="muted small"> · pattern only</span> : null}
                  </td>
                  <td data-testid={`sim-count-${s.segment}`} data-l="Simulation · synthetic">
                    {snapshot.occupancy[s.segment]}/{snapshot.capacity[s.segment]} parked
                  </td>
                  {rules ? (
                    <td data-l="Posted signs · NYC DOT" data-testid={`rules-${s.segment}`}>
                      <RuleChips rules={rules[s.segment] ?? []} moment={moment} />
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Memoized: re-renders only when its inputs change, not on every animation frame. */
export const SideList = memo(SideListView);
