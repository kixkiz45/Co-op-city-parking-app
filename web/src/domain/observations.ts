/**
 * "Last observed" ingest. Mirrors sim/coopsim/forecast.py (ingest/validate/status).
 * A missing, old, blocked, corrupt or partial reading never becomes an open curb (FR-05).
 */
import type { Namespace, Observation, SegmentId } from "../contract/types";

export const STALE_S = 15 * 60;

export type ObservedStatus = "free" | "full" | "partial" | "stale" | "unknown";
export type IngestOutcome = "accepted" | "duplicate" | "rejected" | "older_than_current";

export interface IngestLog {
  accepted: number;
  duplicate: number;
  rejected: number;
  older_than_current: number;
}

export interface IngestResult {
  latest: Partial<Record<SegmentId, Observation>>;
  log: IngestLog;
  asOf: number;
}

export function validateObservation(o: Observation, capacity: number, storeNamespace: Namespace = "synthetic"): string | null {
  if (o.namespace !== storeNamespace) return "wrong_namespace";
  if (o.quality === "blocked") return null;
  const occ = o.occupied_count;
  const gaps = o.usable_gap_count;
  if (occ === null || !Number.isInteger(occ) || occ < 0 || occ > capacity) return "impossible_count";
  if (gaps !== null && (gaps < 0 || occ + gaps > capacity)) return "impossible_count";
  if (o.received_t < o.observed_t) return "received_before_observed";
  return null;
}

/** Fold every observation received by `asOf` (the evidence cutoff) into the latest accepted record per side. */
export function ingest(observations: readonly Observation[], capacities: Record<SegmentId, number>, asOf: number): IngestResult {
  const seen = new Set<string>();
  const latest: Partial<Record<SegmentId, Observation>> = {};
  const log: IngestLog = { accepted: 0, duplicate: 0, rejected: 0, older_than_current: 0 };
  const ordered = [...observations].sort((a, b) => a.received_t - b.received_t || (a.observation_id < b.observation_id ? -1 : a.observation_id > b.observation_id ? 1 : 0));
  for (const o of ordered) {
    if (o.received_t > asOf) break;
    if (seen.has(o.idempotency_key)) {
      log.duplicate += 1;
      continue;
    }
    seen.add(o.idempotency_key);
    if (validateObservation(o, capacities[o.segment_id])) {
      log.rejected += 1;
      continue;
    }
    const cur = latest[o.segment_id];
    if (cur && o.observed_t <= cur.observed_t) {
      log.older_than_current += 1;
      continue;
    }
    latest[o.segment_id] = o;
    log.accepted += 1;
  }
  return { latest, log, asOf };
}

export function observedStatus(o: Observation | undefined, asOf: number): ObservedStatus {
  if (!o || o.quality === "blocked") return "unknown";
  if (asOf - o.observed_t > STALE_S) return "stale";
  if (o.usable_gap_count === null) return "partial";
  return o.usable_gap_count === 0 ? "full" : "free";
}

/** The local-observed store used by a future pilot. Synthetic or external records are refused. */
export class LocalObservedStore {
  private readonly records: Observation[] = [];
  submit(o: Observation, capacity: number): { outcome: "accepted" | "invalid"; reason?: string } {
    const reason = validateObservation(o, capacity, "local_observed");
    if (reason) return { outcome: "invalid", reason };
    this.records.push(o);
    return { outcome: "accepted" };
  }
  get size(): number {
    return this.records.length;
  }
}
