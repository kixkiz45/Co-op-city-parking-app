import { beforeAll, describe, expect, test } from "vitest";
import type { CalendarFixture, CurbRule, SegmentId } from "../src/contract/types";
import { setCalendar } from "../src/domain/calendar";
import { dayInfo, m1Features, m1Predict, type ModelFixture } from "../src/domain/model";
import { ingest } from "../src/domain/observations";
import { dayWeather } from "../src/domain/weather";
import { geometry, readJson, scenario } from "./load";

interface Golden {
  tolerance: number;
  cases: { scenario_id: string; as_of_t: number; target_t: number; segment_id: SegmentId; features: string[]; p: number }[];
  weather: { date: string; kind: string; start_h: number; hours: number; temp_f: number }[];
}

const golden = readJson<Golden>("golden/m1-cases.json");
const model = readJson<ModelFixture>("model.json");
const rules = Object.fromEntries(geometry.segments.map((s) => [s.segment_id, (s.curb_rules?.rules ?? []) as CurbRule[]]));

beforeAll(() => setCalendar(readJson<CalendarFixture>("calendar.json")));

describe("M1 matches Python", () => {
  test(`${golden.cases.length} feature lists and probabilities`, () => {
    for (const c of golden.cases) {
      const fx = scenario(c.scenario_id);
      const latest = ingest(fx.observations, fx.capacities, c.as_of_t).latest[c.segment_id];
      const f = m1Features(dayInfo(fx.clock.start_utc, rules), c.segment_id, c.as_of_t, c.target_t, latest);
      expect(f, `${c.scenario_id} ${c.segment_id} ${c.as_of_t}->${c.target_t}`).toEqual(c.features);
      expect(Math.abs(m1Predict(model.weights, f) - c.p)).toBeLessThan(golden.tolerance);
    }
  });

  test("the day's wet spell is the same draw as Python's", () => {
    for (const w of golden.weather) {
      const [y, m, d] = w.date.split("-").map(Number) as [number, number, number];
      const js = dayWeather(y, m, d);
      expect(js.kind, w.date).toBe(w.kind);
      expect(js.tempF, w.date).toBe(w.temp_f);
      if (w.kind !== "dry") expect(Math.abs(js.startH - w.start_h)).toBeLessThan(1e-9);
    }
  });

  test("the holiday scenario looks like a holiday to the model", () => {
    const info = dayInfo(scenario("sim09-holiday").clock.start_utc, rules);
    expect(info).toMatchObject({ weekend: false, holiday: "Veterans Day", schoolDay: false });
    expect(info.windows["B-in"]).toEqual([]); // no sweeping on a suspended day
  });
});

describe("M1 as a second opinion in the arrival plan", () => {
  test("every side carries M1's probability, and the plan names M1's pick without changing the blend's", async () => {
    const { planArrival } = await import("../src/domain/plan");
    const { baseline } = await import("./load");
    const fx = scenario("sim05-now-vs-arrival");
    const d = fx.demo;
    const input = { asOf: d.now_t, targetT: d.now_t + d.eta_min * 60, building: d.building_id, walkToleranceM: d.walk_tolerance_m, entry: "E1" as const };
    const without = planArrival({ fixture: fx, geometry, baseline }, input);
    const m1 = { weights: model.weights, modelVersion: model.model_version, day: dayInfo(fx.clock.start_utc, rules) };
    const withM1 = planArrival({ fixture: fx, geometry, baseline, m1 }, input);
    expect(withM1.best?.segment).toBe(without.best?.segment);
    expect(without.secondOpinion).toBeUndefined();
    expect(withM1.sides.every((s) => s.m1P !== null && s.m1P > 0 && s.m1P < 1)).toBe(true);
    expect(withM1.secondOpinion).toMatchObject({ modelVersion: "m1-logreg-1.0.0" });
    expect(withM1.secondOpinion!.agrees).toBe(withM1.secondOpinion!.segment === withM1.best?.segment);
    expect(withM1.comparisons.every((c) => c.m1Best !== undefined)).toBe(true);
  });
});
