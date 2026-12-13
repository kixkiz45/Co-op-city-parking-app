/** Contract checks: same schema, same digest, same forecast rules as the Python generator. */
import Ajv2020 from "ajv/dist/2020";
import { describe, expect, test } from "vitest";
import { eventDigest } from "../src/domain/digest";
import { forecast } from "../src/domain/forecast";
import { ingest, observedStatus } from "../src/domain/observations";
import type { SegmentId } from "../src/contract/types";
import { baseline, geometry, index, readJson, scenario, schema } from "./load";

const ajv = new Ajv2020({ allErrors: true, strict: false });
const validate = ajv.compile(schema);

describe("shared contract", () => {
  test.each(index.scenarios.map((s) => s.scenario_id))("%s validates against the schema", (id) => {
    expect(validate(scenario(id)), JSON.stringify(validate.errors?.slice(0, 2))).toBe(true);
  });
  test("geometry and baseline validate", () => {
    expect(validate(geometry)).toBe(true);
    expect(validate(baseline)).toBe(true);
  });
  test.each(index.scenarios.map((s) => s.scenario_id))("%s digest recomputed in TypeScript equals Python's", async (id) => {
    const fx = scenario(id);
    expect(await eventDigest(fx.events)).toBe(fx.event_digest);
    expect(index.scenarios.find((s) => s.scenario_id === id)!.event_digest).toBe(fx.event_digest);
  });
});

interface GoldenCase {
  scenario_id: string;
  as_of_t: number;
  horizon_min?: number;
  segment_id?: SegmentId;
  latest_observation_id?: string | null;
  status?: string;
  p?: number | null;
  basis?: string | null;
  abstain_reason?: string | null;
  ingest_log?: Record<string, number>;
}

describe("golden forecast cases from Python", () => {
  const golden = readJson<{ tolerance: number; cases: GoldenCase[] }>("golden/forecast-cases.json");
  test(`${golden.cases.length} cases match`, () => {
    for (const c of golden.cases) {
      const fx = scenario(c.scenario_id);
      const ing = ingest(fx.observations, fx.capacities, c.as_of_t);
      if (c.ingest_log) {
        expect(ing.log).toEqual(c.ingest_log);
        continue;
      }
      const latest = ing.latest[c.segment_id!];
      expect(latest?.observation_id ?? null).toBe(c.latest_observation_id);
      expect(observedStatus(latest, c.as_of_t)).toBe(c.status);
      const f = forecast(c.segment_id!, c.as_of_t, c.as_of_t + c.horizon_min! * 60, latest, baseline, fx.clock.day_type);
      expect(f.basis).toBe(c.basis);
      expect(f.abstain_reason).toBe(c.abstain_reason);
      if (c.p === null) expect(f.p).toBeNull();
      else expect(Math.abs(f.p! - c.p!)).toBeLessThan(golden.tolerance);
    }
  });
});
