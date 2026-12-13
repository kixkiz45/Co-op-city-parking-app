/** SRS §05: UTC storage, America/New_York display, DST transitions. */
import { expect, test } from "vitest";
import { clockTime, tToLocalHHMM, zoneAbbrev } from "../src/domain/time";
import { index, scenario } from "./load";

test("scenario clocks start at local midnight in New York (the baseline's time-of-day bins rely on it)", () => {
  for (const s of index.scenarios) {
    const fx = scenario(s.scenario_id);
    expect(clockTime(fx.clock.start_utc, 0)).toBe("12:00 AM");
    expect(tToLocalHHMM(17 * 3600 + 5 * 60)).toBe("17:05");
  }
});

test("spring-forward and fall-back render correctly", () => {
  // 2026-03-08: 2:00 AM EST jumps to 3:00 AM EDT.
  expect(clockTime("2026-03-08T05:00:00Z", 2 * 3600)).toBe("3:00 AM");
  expect(zoneAbbrev("2026-03-08T05:00:00Z", 2 * 3600)).toBe("EDT");
  // 2026-11-01: 2:00 AM EDT falls back to 1:00 AM EST.
  expect(clockTime("2026-11-01T04:00:00Z", 2 * 3600)).toBe("1:00 AM");
  expect(zoneAbbrev("2026-11-01T04:00:00Z", 2 * 3600)).toBe("EST");
});
