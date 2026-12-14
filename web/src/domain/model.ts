/**
 * M1: the logistic-regression forecast trained on six months of synthetic history
 * (sim/coopsim/model.py). This file builds the same feature names as Python, checked by golden
 * cases, and scores them with the published weights. Synthetic only; shown beside the blend as a
 * second opinion, never instead of it.
 */
import type { CurbRule, Observation, SegmentId } from "../contract/types";
import { momentOf } from "./curbRules";
import { observedStatus } from "./observations";
import { localHHMMToT } from "./time";
import { dayWeather, type DayWeather } from "./weather";

export interface ModelFixture {
  contract_version: string;
  kind: "model";
  namespace: "synthetic";
  model_version: string;
  label: string;
  weights: Record<string, number>;
}

/** Drivers steer clear of a closing side this long before it closes (sim/coopsim/rules.py LEAD_S). */
const LEAD_S = 2700;

export interface DayInfo {
  /** Saturday, Sunday, or a major holiday when meters are off. */
  weekend: boolean;
  holiday: string | null;
  schoolDay: boolean;
  month: number;
  weather: DayWeather;
  /** Closing windows and meter hours per side, in seconds of the scenario's first day. */
  windows: Partial<Record<SegmentId, { start: number; end: number }[]>>;
  meters: Partial<Record<SegmentId, { start: number; end: number }>>;
}

const fmtDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });

/** The scenario's first local day, as M1 sees it. */
export function dayInfo(startUtc: string, rulesBySide: Partial<Record<SegmentId, readonly CurbRule[]>>): DayInfo {
  const m = momentOf(startUtc, 0);
  const [y, mo, d] = fmtDate.format(new Date(startUtc)).split("-").map(Number) as [number, number, number];
  const windows: DayInfo["windows"] = {};
  const meters: DayInfo["meters"] = {};
  for (const [seg, rules] of Object.entries(rulesBySide) as [SegmentId, readonly CurbRule[]][]) {
    const wins: { start: number; end: number }[] = [];
    for (const r of rules) {
      const span = () => ({ start: localHHMMToT((r as { start: string }).start), end: localHHMMToT((r as { end: string }).end) });
      if (r.kind === "sweeping" && r.days.includes(m.weekday) && !m.aspSuspended) wins.push(span());
      else if (r.kind === "school_no_standing" && m.schoolDay) wins.push(span());
      else if (r.kind === "metered" && r.days.includes(m.weekday) && !m.metersSuspended) meters[seg] = span();
    }
    windows[seg] = wins;
  }
  return {
    weekend: m.weekday === "Sat" || m.weekday === "Sun" || m.metersSuspended,
    holiday: m.holiday,
    schoolDay: m.schoolDay,
    month: mo,
    weather: dayWeather(y, mo, d),
    windows,
    meters,
  };
}

export function m1Features(d: DayInfo, seg: SegmentId, asOf: number, target: number, latest: Observation | undefined): string[] {
  const kind = d.weekend ? "weekend" : "weekday";
  const hour = Math.floor((target % 86400) / 3600);
  const f = ["bias", `${seg}|${kind}|h${hour}`, `${kind}|h${hour}`];
  if (d.holiday) f.push(`${seg}|holiday`);
  if (d.schoolDay) f.push(`${seg}|school|h${hour}`);
  if (d.month === 7 || d.month === 8) f.push(`${seg}|summer`);
  const wx = d.weather;
  if (wx.kind !== "dry") {
    f.push(`${seg}|${wx.kind}`);
    if (wx.startH * 3600 <= target && target <= (wx.startH + wx.hours) * 3600) f.push(`${seg}|${wx.kind}_now`);
  }
  if ((d.windows[seg] ?? []).some((w) => w.start - LEAD_S <= target && target < w.end)) f.push(`${seg}|closed`);
  const meter = d.meters[seg];
  if (meter && meter.start <= target && target < meter.end) f.push(`${seg}|meter`);
  const st = observedStatus(latest, asOf);
  const hMin = Math.floor((target - asOf) / 60);
  f.push(`obs:${st}|h${hMin}`);
  if (latest && (st === "free" || st === "full")) {
    const g = Math.min(latest.usable_gap_count!, 3);
    const age = Math.floor((asOf - latest.observed_t) / 300);
    f.push(`obs:g${g}|h${hMin}`, `${seg}|obs:g${g}|h${hMin}`, `obs:g${g}|age${age}`);
  }
  return f;
}

export function m1Predict(weights: Record<string, number>, features: readonly string[]): number {
  let z = 0;
  for (const k of features) z += weights[k] ?? 0;
  return z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z));
}
