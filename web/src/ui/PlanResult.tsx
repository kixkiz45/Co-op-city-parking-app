import { memo } from "react";
import type { SegmentId } from "../contract/types";
import type { ArrivalPlan } from "../domain/plan";
import { segmentName } from "../domain/labels";
import { clockTime } from "../domain/time";
import { BAND_META, STATUS_META, pct } from "./meta";
import { ModeLabel } from "./ModeLabel";

export function BandBadge({ p, band }: { p: number | null; band: keyof typeof BAND_META }) {
  const m = BAND_META[band];
  return (
    <span className={`badge ${m.cls}`}>
      <span aria-hidden="true">{m.glyph}</span> {m.label}
      {p !== null ? ` · ${pct(p)} simulated` : ""}
    </span>
  );
}

/** Big likelihood dial for the headline answer. The number is always in text too. */
function ChanceRing({ p, band }: { p: number | null; band: keyof typeof BAND_META }) {
  const r = 44;
  const c = 2 * Math.PI * r;
  const v = p ?? 0;
  return (
    <div className={`ring ${BAND_META[band].cls}`} aria-hidden="true">
      <svg viewBox="0 0 104 104">
        <circle className="track" cx="52" cy="52" r={r} fill="none" strokeWidth="10" />
        <circle className="val" cx="52" cy="52" r={r} fill="none" strokeWidth="10" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v)} />
      </svg>
      <div className="ring-num">
        <b>{p === null ? "–" : pct(p)}</b>
        <span>{BAND_META[band].label}</span>
      </div>
    </div>
  );
}

function PlanResultView({ plan, startUtc, onShow }: { plan: ArrivalPlan; startUtc: string; onShow?: (seg: SegmentId) => void }) {
  const { best, alternate, bestNow, fallback } = plan;
  const at = clockTime(startUtc, plan.input.targetT);
  return (
    <section className="card plan-result" aria-labelledby="plan-headline" data-testid="plan-result">
      <div className="answer">
        <ModeLabel mode="arrival_forecast" detail={`for ${at}`} />
        <div className="answer-top">
          <ChanceRing p={best ? best.forecast.p : null} band={best ? best.band : "unknown"} />
          <div>
            {best ? (
              <>
                <h2 id="plan-headline" data-testid="best-side" data-segment={best.segment}>
                  Try {segmentName(best.segment)} first
                </h2>
                <p className="lead">
                  <BandBadge p={best.forecast.p} band={best.band} /> chance of at least one open space when you arrive at <strong>{at}</strong>.
                </p>
              </>
            ) : (
              <h2 id="plan-headline" data-testid="best-side" data-segment="none">No side within your walk has a usable estimate</h2>
            )}
          </div>
        </div>
        {best ? (
          <div className="facts">
            <span className="fact">About {best.walkM} m walk</span>
            <span className="fact">Arrive {at}</span>
            <span className="fact">{plan.ranked.length} of 8 sides ranked</span>
            {onShow ? (
              <button type="button" className="fact show-on-map" onClick={() => onShow(best.segment)}>
                Show on map
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="answer-body">
      <p className="disclaimer">A recommendation, not a reservation. Nothing is held for you.</p>

      {alternate ? (
        <p data-testid="alternate">
          {plan.nearTie ? "Too close to call. Also good: " : "Second choice: "}
          <strong>{segmentName(alternate.segment)}</strong> <BandBadge p={alternate.forecast.p} band={alternate.band} />
        </p>
      ) : null}

      {plan.secondOpinion ? (
        <p className="second-opinion small" data-testid="second-opinion" data-segment={plan.secondOpinion.segment} data-agrees={plan.secondOpinion.agrees}>
          <span className="tag">Trained model</span>{" "}
          {plan.secondOpinion.agrees ? (
            <>Agrees: <strong>{segmentName(plan.secondOpinion.segment)}</strong> at {pct(plan.secondOpinion.p)}.</>
          ) : (
            <>Would try <strong>{segmentName(plan.secondOpinion.segment)}</strong> ({pct(plan.secondOpinion.p)}) instead.</>
          )}{" "}
          <span className="muted">M1, learned from six months of synthetic history; a second opinion, not the recommendation.</span>
        </p>
      ) : null}

      <ul className="reasons" aria-label="Why">
        {plan.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>

      {plan.differsFromNow && bestNow && best ? (
        <div className="now-vs-arrival" data-testid="now-vs-arrival">
          <div>
            <ModeLabel mode="last_observed" detail={bestNow.observed.observation ? `at ${clockTime(startUtc, bestNow.observed.observation.observed_t)}` : undefined} />
            <p><strong>{segmentName(bestNow.segment)}</strong></p>
            <p className="muted">{STATUS_META[bestNow.observed.status].glyph} {bestNow.observed.gaps} open</p>
          </div>
          <div aria-hidden="true" className="arrow">→</div>
          <div>
            <ModeLabel mode="arrival_forecast" detail={`at ${at}`} />
            <p><strong>{segmentName(best.segment)}</strong></p>
            <p className="muted"><BandBadge p={best.forecast.p} band={best.band} /></p>
          </div>
        </div>
      ) : null}

      <div className={`fallback ${fallback.needed ? "urgent" : ""}`} data-testid="fallback">
        <h3>{fallback.needed ? "Fallback" : "If it's full"}</h3>
        <p>{fallback.headline}</p>
        <ul>
          {fallback.order.length ? <li>Next on the list: {fallback.order.map(segmentName).join(", then ")}.</li> : null}
          {fallback.laterTime ? (
            <li>
              Arriving at {clockTime(startUtc, fallback.laterTime.targetT)} looks better: {segmentName(fallback.laterTime.segment)} at {pct(fallback.laterTime.p)} (simulated).
            </li>
          ) : null}
          {fallback.beyondWalk ? (
            <li>
              Beyond your walking limit: {segmentName(fallback.beyondWalk.segment)} ({fallback.beyondWalk.walkM} m) at {pct(fallback.beyondWalk.p)}.
            </li>
          ) : null}
          <li>
            {fallback.facility.name}, about {fallback.facility.approx_walk_m} m: {fallback.facility.status}.
          </li>
        </ul>
      </div>

      <details className="evidence">
        <summary>Evidence and versions</summary>
        <ul className="small">
          <li>Evidence cutoff {clockTime(startUtc, plan.cutoffT)}: only counts received by then were used.</li>
          <li>Feed so far: {plan.ingestLog.accepted} accepted, {plan.ingestLog.duplicate} duplicates dropped, {plan.ingestLog.rejected} impossible counts rejected, {plan.ingestLog.older_than_current} late records kept from overriding newer ones.</li>
          <li>Model {plan.modelVersion}{plan.secondOpinion ? `; second opinion ${plan.secondOpinion.modelVersion}` : ""}. Likelihood bands: high ≥ 70%, medium ≥ 40%, low below 40%.</li>
          {plan.abstained.length ? <li>No estimate for: {plan.abstained.map((s) => segmentName(s.segment)).join(", ")}.</li> : null}
          <li>Synthetic percentages describe the simulator, not Co-op City.</li>
        </ul>
      </details>
      </div>
    </section>
  );
}

function ComparisonsView({ plan, startUtc }: { plan: ArrivalPlan; startUtc: string }) {
  return (
    <section className="card" aria-labelledby="cmp-title">
      <h3 id="cmp-title">Now, 15, 30 or 60 minutes</h3>
      <ModeLabel mode="arrival_forecast" />
      <table className="cmp" data-testid="comparisons">
        <thead>
          <tr><th scope="col">Arrive</th><th scope="col">Best side</th><th scope="col">Likelihood</th><th scope="col">Trained model</th></tr>
        </thead>
        <tbody>
          {plan.comparisons.map((c) => (
            <tr key={c.minutesFromNow}>
              <th scope="row">{c.minutesFromNow === 0 ? "Now" : `+${c.minutesFromNow} min`} <span className="muted">({clockTime(startUtc, c.targetT)})</span></th>
              <td>{c.best ? segmentName(c.best.segment) : "None within walk"}</td>
              <td>{c.best ? <BandBadge p={c.best.p} band={c.best.band} /> : <BandBadge p={null} band="unknown" />}</td>
              <td className="muted">{c.m1Best ? `${c.m1Best.segment === c.best?.segment ? "Same" : segmentName(c.m1Best.segment)} · ${pct(c.m1Best.p)}` : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Memoized: re-renders only when its inputs change, not on every animation frame. */
export const PlanResult = memo(PlanResultView);

/** Memoized: re-renders only when its inputs change, not on every animation frame. */
export const Comparisons = memo(ComparisonsView);
