import { describe, expect, test } from "vitest";
import { fixedWeather, weatherAt } from "../src/domain/weather";

const localHour = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" });

/** Every hour of a month (30 days), with New York local hour. */
function month(m: number) {
  const start = `2026-${String(m).padStart(2, "0")}-01T05:00:00Z`;
  return Array.from({ length: 30 * 24 }, (_, h) => ({
    hour: Number(localHour.format(new Date(Date.parse(start) + h * 3600 * 1000))),
    w: weatherAt(start, h * 3600),
  }));
}

describe("synthetic weather", () => {
  test("the same moment always gives the same weather", () => {
    expect(weatherAt("2026-11-10T05:00:00Z", 50000)).toEqual(weatherAt("2026-11-10T05:00:00Z", 50000));
  });

  test("November in New York: mostly dry, some rain, temperatures in the 30s to 60s", () => {
    const hours = month(11);
    const wet = hours.filter((x) => x.w.kind === "rain" || x.w.kind === "snow").length / hours.length;
    expect(wet).toBeGreaterThan(0.02);
    expect(wet).toBeLessThan(0.25);
    for (const { w } of hours) {
      expect(w.tempF).toBeGreaterThan(25);
      expect(w.tempF).toBeLessThan(70);
      expect(w.intensity).toBeGreaterThanOrEqual(0);
      expect(w.intensity).toBeLessThanOrEqual(1);
    }
  });

  test("snow only when it is cold: some in January, none in July", () => {
    expect(month(1).some((x) => x.w.kind === "snow")).toBe(true);
    expect(month(7).some((x) => x.w.kind === "snow")).toBe(false);
    for (const { w } of month(1)) if (w.kind === "snow") expect(w.tempF).toBeLessThanOrEqual(34);
  });

  test("fog only in the early morning", () => {
    for (const m of [1, 4, 11]) for (const { hour, w } of month(m)) if (w.kind === "fog") expect(hour >= 4 && hour < 10).toBe(true);
  });

  test("a rain spell builds and eases, never jumping from nothing to a downpour", () => {
    const start = "2026-11-01T05:00:00Z";
    for (let t = 0; t < 30 * 86400; t += 600) {
      const a = weatherAt(start, t);
      const b = weatherAt(start, t + 600);
      if (a.kind === "rain" && b.kind === "rain") expect(Math.abs(a.intensity - b.intensity)).toBeLessThan(0.3);
    }
  });

  test("a chosen demo weather is fixed and labelled", () => {
    expect(fixedWeather("rain").kind).toBe("rain");
    expect(fixedWeather("snow", 50).tempF).toBeLessThanOrEqual(30);
    expect(fixedWeather("clear").intensity).toBe(0);
  });
});
