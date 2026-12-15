import {calibrate} from "./cameraLearning";
/**
 * Resident arrival plan (SRS FR-02..06, §07 ranking). Pure function of fixture data and the
 * evidence cutoff: it mirrors the proposed POST /v1/arrival-plans response without a server.
 */
import type { BaselineFixture, BuildingId, EntryId, GeometryFixture, Observation, ScenarioFixture, SegmentId } from "../contract/types";
import { SEGMENT_IDS } from "../contract/types";
import { band, forecast, type Band, type Forecast } from "./forecast";
import { segmentName } from "./labels";
import { ingest, observedStatus, type IngestResult, type ObservedStatus } from "./observations";
import { clockTime } from "./time";
import { blockingNow, closedLabel, momentOf } from "./curbRules";
import { m1Features, m1Predict, type DayInfo } from "./model";

export const WALK_WEIGHT_PER_M = 1 / 1000; // 0.1 probability per 100 m of walking
export const DETOUR_WEIGHT_PER_S = 1 / 2000; // 0.02 per 40 s road of extra driving
/** From a known starting point every second counts: someone else may take the space first. */
export const DRIVE_WEIGHT_PER_S = 1 / 600; // 0.1 per minute of driving
export const NEAR_TIE = 0.05;
export const COMPARISON_MIN = [0, 15, 30, 60] as const;

export interface PlanInput {
  asOf: number;
  targetT: number;
  building: BuildingId;
  walkToleranceM: number;
  entry: EntryId;
  /**
   * Seconds of driving from where the driver is now to each side (null: no legal route). When set,
   * each side is forecast for the moment you could actually reach it, and drive time weighs heavily.
   */
  driveS?: Partial<Record<SegmentId, number | null>>;
}

export interface ObservedView {
  status: ObservedStatus;
  gaps: number | null;
  occupied: number | null;
  observation?: Observation;
}

export interface SideAssessment {
  segment: SegmentId;
  walkM: number;
  detourS: number;
  /** Seconds of driving from the driver's starting point, when one is known; null if unreachable. */
  driveS?: number | null;
  /** When the driver could reach this side (the forecast's target). */
  reachT: number;
  /** A posted rule that closes this side to residents when you would get there (e.g. "School zone till 6 PM"). */
  closedBy: string | null;
  withinWalk: boolean;
  observed: ObservedView;
  forecast: Forecast;
  band: Band;
  score: number | null;
  /** M1's probability for the same side and moment, when the trained model is loaded. */
  m1P: number | null;
}

export interface Comparison {
  minutesFromNow: number;
  targetT: number;
  best?: { segment: SegmentId; p: number; band: Band };
  abstained: number;
  /** M1's pick for the same moment, when the trained model is loaded. */
  m1Best?: { segment: SegmentId; p: number; band: Band };
}

/** What M1, the trained model, would recommend instead (a second opinion beside the blend). */
export interface SecondOpinion {
  segment: SegmentId;
  p: number;
  band: Band;
  agrees: boolean;
  modelVersion: string;
}

export interface Fallback {
  needed: boolean;
  headline: string;
  laterTime?: { targetT: number; segment: SegmentId; p: number };
  beyondWalk?: { segment: SegmentId; walkM: number; p: number };
  facility: { name: string; status: string; approx_walk_m: number };
  order: SegmentId[];
}

export interface ArrivalPlan {
  input: PlanInput;
  sides: SideAssessment[];
  ranked: SideAssessment[];
  abstained: SideAssessment[];
  best?: SideAssessment;
  alternate?: SideAssessment;
  nearTie: boolean;
  bestNow?: SideAssessment;
  differsFromNow: boolean;
  reasons: string[];
  codes: string[];
  fallback: Fallback;
  comparisons: Comparison[];
  secondOpinion?: SecondOpinion;
  ingestLog: IngestResult["log"];
  modelVersion: string;
  cutoffT: number;
}

export interface PlanContext {
  cameraAvailability?:(segment:SegmentId,t:number)=>[number,number]|undefined;
  fixture: Pick<ScenarioFixture, "observations" | "capacities" | "clock">;
  geometry: Pick<GeometryFixture, "walk_m" | "detour_s" | "fallback_facilities"> & Partial<Pick<GeometryFixture, "segments">>;
  baseline: BaselineFixture;
  /** M1 weights and what it knows about the scenario's day; omit to plan with the blend alone. */
  m1?: { weights: Record<string, number>; modelVersion: string; day: DayInfo };
}

const pct = (p: number) => `${Math.round(p * 100)}%`;

function assess(ctx: PlanContext, ing: IngestResult, input: PlanInput, targetT: number): SideAssessment[] {
  return SEGMENT_IDS.map((segment) => {
    const latest = ing.latest[segment];
    const status = observedStatus(latest, input.asOf);
    const driveS = input.driveS ? input.driveS[segment] ?? null : undefined;
    const reachT = driveS != null ? targetT + Math.round(driveS) : targetT;
    const f = forecast(segment, input.asOf, reachT, latest, ctx.baseline, ctx.fixture.clock.day_type);
    const evidence=ctx.cameraAvailability?.(segment,reachT);
    if(f.p!==null&&evidence&&evidence[1]>=10){
      f.p=calibrate(f.p,evidence);
      f.model_version+="+local-camera";
    }
    const walkM = ctx.geometry.walk_m[input.building]?.[segment] ?? Infinity;
    const detourS = ctx.geometry.detour_s[input.entry][segment];
    const rules = ctx.geometry.segments?.find((s) => s.segment_id === segment)?.curb_rules?.rules ?? [];
    const closing = rules.length ? blockingNow(rules, momentOf(ctx.fixture.clock.start_utc, reachT))[0] : undefined;
    const closedBy = closing ? closedLabel(closing) : null;
    const withinWalk = walkM <= input.walkToleranceM && driveS !== null && !closedBy;
    const travelPenalty = driveS != null ? driveS * DRIVE_WEIGHT_PER_S : detourS * DETOUR_WEIGHT_PER_S;
    return {
      segment, walkM, detourS, driveS, reachT, closedBy, withinWalk,
      observed: {
        status,
        gaps: status === "free" || status === "full" || status === "stale" ? latest?.usable_gap_count ?? null : null,
        occupied: latest?.occupied_count ?? null,
        observation: latest,
      },
      forecast: f,
      band: band(f.p),
      score: f.p === null || driveS === null || closedBy ? null : f.p - walkM * WALK_WEIGHT_PER_M - travelPenalty,
      m1P: ctx.m1 ? m1Predict(ctx.m1.weights, m1Features(ctx.m1.day, segment, input.asOf, reachT, latest)) : null,
    };
  });
}

function rankEligible(sides: SideAssessment[]): SideAssessment[] {
  return sides
    .filter((s) => s.withinWalk && s.score !== null)
    .sort((a, b) => b.score! - a.score! || a.walkM - b.walkM || a.segment.localeCompare(b.segment));
}

/** M1's ranking: same walk, drive and rule filters and the same travel penalty, with M1's probability. */
function rankByM1(sides: SideAssessment[]): SideAssessment[] {
  const score = (s: SideAssessment) => s.m1P! - (s.score === null ? 0 : s.forecast.p! - s.score);
  return sides
    .filter((s) => s.withinWalk && s.score !== null && s.m1P !== null)
    .sort((a, b) => score(b) - score(a) || a.walkM - b.walkM || a.segment.localeCompare(b.segment));
}

/** Best side right now: the h=0 ranking, restricted to sides whose last count was open. */
function bestByLastObserved(nowSides: SideAssessment[]): SideAssessment | undefined {
  return rankEligible(nowSides).find((s) => s.observed.status === "free");
}

function describe(side: SideAssessment, start: string): string {
  const f = side.forecast;
  const name = segmentName(side.segment);
  const at = clockTime(start, f.target_t);
  const obs = side.observed.observation;
  if (f.p === null) {
    return f.abstain_reason === "observer_blocked"
      ? `${name}: the observer's view is blocked, so there is no estimate for ${at}.`
      : `${name}: not enough data for ${at}.`;
  }
  if (f.basis === "baseline_only") {
    return `${name}: no current count (${side.observed.status}), so this uses the simulated-weekday pattern only: ${pct(f.baseline_p!)} of past counts near ${at} had space.`;
  }
  if (f.basis === "recent_only") {
    return `${name}: ${obs?.usable_gap_count} open at ${clockTime(start, obs!.observed_t)}; no baseline for ${at}, so this short-range estimate leans on that count.`;
  }
  const lead = `${obs?.usable_gap_count} open at ${clockTime(start, obs!.observed_t)}`;
  if (f.weight_recent >= 0.5) return `${name}: ${lead}, and arrival is soon enough for that count to carry most of the weight.`;
  const trend = f.baseline_p! >= 0.7 ? "usually has space" : f.baseline_p! >= 0.4 ? "often fills" : "usually fills";
  return `${name}: ${lead}, but by ${at} the simulated-weekday pattern matters more. It ${trend} around then (${pct(f.baseline_p!)} of ${f.baseline_support} past counts).`;
}

export function planArrival(ctx: PlanContext, input: PlanInput, ing?: IngestResult): ArrivalPlan {
  const start = ctx.fixture.clock.start_utc;
  const ingested = ing && ing.asOf === input.asOf ? ing : ingest(ctx.fixture.observations, ctx.fixture.capacities, input.asOf);
  const sides = assess(ctx, ingested, input, input.targetT);
  const ranked = rankEligible(sides);
  const abstained = sides.filter((s) => s.withinWalk && s.forecast.p === null);
  const best = ranked[0];
  const second = ranked[1];
  const nearTie = !!best && !!second && best.score! - second.score! < NEAR_TIE;
  const alternate = second && (nearTie || second.band !== "low") ? second : undefined;

  const nowSides = assess(ctx, ingested, input, input.asOf);
  const bestNowNow = bestByLastObserved(nowSides);
  const bestNow = bestNowNow ? sides.find((s) => s.segment === bestNowNow.segment) : undefined;
  const differsFromNow = !!best && !!bestNow && best.segment !== bestNow.segment && input.targetT > input.asOf;

  const reasons: string[] = [];
  const codes: string[] = [];
  if (best) {
    reasons.push(describe(best, start));
    codes.push(`best:${best.forecast.basis}`);
  }
  if (differsFromNow && bestNow) {
    const gaps = bestNow.observed.gaps;
    const fNow = bestNow.forecast;
    reasons.push(
      `${segmentName(bestNow.segment)} looks best right now (${gaps} open at ${clockTime(start, bestNow.observed.observation!.observed_t)}), ` +
        `but by ${clockTime(start, input.targetT)} its estimate is ${fNow.p === null ? "unknown" : pct(fNow.p)}` +
        (fNow.baseline_p !== null && fNow.baseline_p < 0.7 ? " because it usually fills by then on simulated weekdays." : "."),
    );
    codes.push("now_differs_from_arrival");
  }
  if (nearTie && best && second) {
    reasons.push(`${segmentName(best.segment)} and ${segmentName(second.segment)} are too close to call; both are shown so not everyone is sent to one side.`);
    codes.push("near_tie");
  }
  if (abstained.length) codes.push(`abstained:${abstained.length}`);

  const comparisons: Comparison[] = COMPARISON_MIN.map((m) => {
    const t = input.asOf + m * 60;
    const all = assess(ctx, ingested, input, t);
    const r = rankEligible(all);
    const m1 = ctx.m1 ? rankByM1(all)[0] : undefined;
    return {
      minutesFromNow: m,
      targetT: t,
      best: r[0] ? { segment: r[0].segment, p: r[0].forecast.p!, band: r[0].band } : undefined,
      abstained: sides.filter((s) => s.withinWalk).length - r.length,
      m1Best: m1 ? { segment: m1.segment, p: m1.m1P!, band: band(m1.m1P) } : undefined,
    };
  });

  const poor = !best || best.band === "low";
  const loopFullNow = !sides.some((s) => s.withinWalk && s.observed.status === "free");
  const facility = ctx.geometry.fallback_facilities[0]!;
  const fallback: Fallback = {
    needed: poor || loopFullNow,
    headline: poor
      ? `No good option at ${clockTime(start, input.targetT)}: ${best ? `the best side is only ${pct(best.forecast.p!)}` : "every side within your walk is full or unknown"}.`
      : loopFullNow
        ? `Every side within your walk was full or unknown at last count. ${segmentName(best!.segment)} may open by ${clockTime(start, input.targetT)} (${pct(best!.forecast.p!)}), but have a backup:`
        : `If ${segmentName(best!.segment)} is full when you get there:`,
    facility: { name: facility.name, status: facility.status, approx_walk_m: facility.approx_walk_m },
    order: ranked.slice(1, 4).map((s) => s.segment),
  };
  if (loopFullNow) codes.push("loop_full_now");
  if (poor || loopFullNow) {
    for (const extra of [15, 30, 45, 60]) {
      const t = input.targetT + extra * 60;
      if (t >= ctx.fixture.clock.duration_s) break;
      const r = rankEligible(assess(ctx, ingested, input, t));
      if (r[0] && r[0].band !== "low") {
        fallback.laterTime = { targetT: t, segment: r[0].segment, p: r[0].forecast.p! };
        break;
      }
    }
    const far = sides
      .filter((s) => !s.withinWalk && s.forecast.p !== null && s.band !== "low")
      .sort((a, b) => b.forecast.p! - a.forecast.p! || a.walkM - b.walkM)[0];
    if (far) fallback.beyondWalk = { segment: far.segment, walkM: far.walkM, p: far.forecast.p! };
    codes.push("fallback");
  }

  const m1Top = ctx.m1 ? rankByM1(sides)[0] : undefined;
  const secondOpinion: SecondOpinion | undefined = m1Top
    ? { segment: m1Top.segment, p: m1Top.m1P!, band: band(m1Top.m1P), agrees: m1Top.segment === best?.segment, modelVersion: ctx.m1!.modelVersion }
    : undefined;

  return {
    input, sides, ranked, abstained, best, alternate, nearTie, bestNow, differsFromNow, reasons, codes, fallback, comparisons, secondOpinion,
    ingestLog: ingested.log, modelVersion: best?.forecast.model_version ?? sides[0]!.forecast.model_version, cutoffT: input.asOf,
  };
}
