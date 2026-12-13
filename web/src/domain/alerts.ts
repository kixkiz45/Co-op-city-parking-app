/**
 * In-app mock alerts (FR-07 demo subset, AT-05 demo half). Nothing leaves the page: the only
 * "channel" is an in-app inbox. Alerts fail closed: stale evidence, an expired window or a revoked
 * subscription produce no delivery. The log is a pure function of (subscription, data, clock), so
 * seeking back and forth always shows the same history.
 */
import type { BuildingId, EntryId, SegmentId } from "../contract/types";
import { STALE_S } from "./observations";
import { planArrival, type ArrivalPlan, type PlanContext } from "./plan";
import type { Band } from "./forecast";

export const ALERT_CHANNEL = "in_app_mock" as const;
const BAND_RANK: Record<Band, number> = { unknown: -1, low: 0, medium: 1, high: 2 };

export interface AlertSubscription {
  id: string;
  createdT: number;
  building: BuildingId;
  entry: EntryId;
  walkToleranceM: number;
  targetT: number;
  /** Window of interest; queued alerts expire after `windowEndT`. */
  windowEndT: number;
  threshold: Exclude<Band, "unknown">;
  revokedT: number | null;
}

export type AlertOutcome = "delivered" | "suppressed_duplicate" | "suppressed_stale" | "expired" | "revoked";

export interface AlertEntry {
  t: number;
  kind: "below_threshold" | "side_changed" | "back_above_threshold";
  outcome: AlertOutcome;
  dedupeKey: string;
  message: string;
  segment: SegmentId | null;
  band: Band;
  forecastExpiresT: number;
  channel: typeof ALERT_CHANNEL;
}

function material(prev: ArrivalPlan, cur: ArrivalPlan, sub: AlertSubscription): Omit<AlertEntry, "outcome" | "t" | "forecastExpiresT" | "channel">[] {
  const out: Omit<AlertEntry, "outcome" | "t" | "forecastExpiresT" | "channel">[] = [];
  const pb = prev.best;
  const cb = cur.best;
  const pBand = pb?.band ?? "unknown";
  const cBand = cb?.band ?? "unknown";
  const thr = BAND_RANK[sub.threshold];
  if (BAND_RANK[pBand] >= thr && BAND_RANK[cBand] < thr) {
    out.push({ kind: "below_threshold", dedupeKey: `below:${cb?.segment ?? "none"}`, segment: cb?.segment ?? null, band: cBand, message: `Your best side dropped below ${sub.threshold}.` });
  } else if (BAND_RANK[pBand] < thr && BAND_RANK[cBand] >= thr) {
    out.push({ kind: "back_above_threshold", dedupeKey: `above:${cb?.segment ?? "none"}`, segment: cb?.segment ?? null, band: cBand, message: `A side is back at ${cBand} or better.` });
  }
  if (pb && cb && pb.segment !== cb.segment && !cur.nearTie) {
    out.push({ kind: "side_changed", dedupeKey: `side:${cb.segment}`, segment: cb.segment, band: cBand, message: `Recommended side changed to ${cb.segment}.` });
  }
  return out;
}

/** Replays the subscription minute by minute up to `asOf`. */
export function alertLog(ctx: PlanContext, sub: AlertSubscription, asOf: number, cache = new Map<number, ArrivalPlan>()): AlertEntry[] {
  const log: AlertEntry[] = [];
  const seen = new Set<string>();
  const planAt = (t: number) => {
    let plan = cache.get(t);
    if (!plan) {
      plan = planArrival(ctx, { asOf: t, targetT: Math.max(t, sub.targetT), building: sub.building, walkToleranceM: sub.walkToleranceM, entry: sub.entry });
      cache.set(t, plan);
    }
    return plan;
  };
  let prev = planAt(sub.createdT);
  const end = Math.min(asOf, sub.windowEndT + 60);
  for (let t = sub.createdT + 60; t <= end; t += 60) {
    const cur = planAt(t);
    for (const change of material(prev, cur, sub)) {
      const base = { ...change, t, forecastExpiresT: Math.min(t + 15 * 60, sub.windowEndT), channel: ALERT_CHANNEL };
      let outcome: AlertOutcome = "delivered";
      const age = cur.best?.forecast.evidence_age_s;
      const stale = !cur.best || cur.best.forecast.basis === "baseline_only" || age === null || age === undefined || age > STALE_S;
      if (sub.revokedT !== null && t >= sub.revokedT) outcome = "revoked";
      else if (t > sub.windowEndT) outcome = "expired";
      // Stale evidence is the stronger reason to hold an alert, so it is reported before a repeat.
      else if (stale) outcome = "suppressed_stale";
      else if (seen.has(change.dedupeKey)) outcome = "suppressed_duplicate";
      if (outcome === "delivered") seen.add(change.dedupeKey);
      log.push({ ...base, outcome });
    }
    prev = cur;
  }
  return log;
}
