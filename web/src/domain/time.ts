/** Scenario display clock helpers. Times are shown in America/New_York; the clock is never wall-clock time. */

export const TZ = "America/New_York";

const fmtTime = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const fmtDay = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" });
const fmtZone = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "short" });

export function instant(startUtc: string, t: number): Date {
  return new Date(Date.parse(startUtc) + t * 1000);
}

export function clockTime(startUtc: string, t: number): string {
  return fmtTime.format(instant(startUtc, t));
}

export function clockDay(startUtc: string, t: number): string {
  return fmtDay.format(instant(startUtc, t));
}

export function zoneAbbrev(startUtc: string, t: number): string {
  return fmtZone.formatToParts(instant(startUtc, t)).find((p) => p.type === "timeZoneName")?.value ?? "ET";
}

/** Scenario seconds for a local "HH:MM" on the scenario's first day (scenarios start at local midnight). */
export function localHHMMToT(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 3600 + (m ?? 0) * 60;
}

export function tToLocalHHMM(t: number): string {
  const s = ((t % 86400) + 86400) % 86400;
  return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`;
}

export function minutes(seconds: number): string {
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
