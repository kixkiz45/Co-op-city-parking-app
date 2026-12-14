/**
 * Synthetic weather for the scenario clock. It is not a forecast and not observed weather: it is a
 * seeded, plausible New York City pattern for the season, so the scene can show rain, snow, fog and
 * clear skies the way the neighbourhood really gets them. The same date always gives the same weather.
 *
 * It only sets the mood of the 3D scene and a label; nothing in the parking forecast depends on it.
 */

export type WeatherKind = "clear" | "cloudy" | "rain" | "snow" | "fog";

export interface Weather {
  kind: WeatherKind;
  /** 0..1: how heavy the rain or snow is, how thick the fog, or how overcast. */
  intensity: number;
  /** Air temperature, degrees Fahrenheit. */
  tempF: number;
  /** Plain words for the label, e.g. "Light rain". */
  label: string;
}

/** Rough NYC monthly climate: mean temperature (°F) and the chance a day has rain or snow. */
const CLIMATE = [
  { t: 33, wet: 0.36 }, { t: 35, wet: 0.33 }, { t: 43, wet: 0.36 }, { t: 54, wet: 0.36 },
  { t: 63, wet: 0.36 }, { t: 72, wet: 0.33 }, { t: 78, wet: 0.33 }, { t: 77, wet: 0.33 },
  { t: 70, wet: 0.3 }, { t: 58, wet: 0.3 }, { t: 48, wet: 0.33 }, { t: 38, wet: 0.36 },
];

const TZ = "America/New_York";
const fmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", hourCycle: "h23" });

/** A repeatable 0..1 number for a whole number seed. */
function rand(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function localParts(at: Date) {
  const p = Object.fromEntries(fmt.formatToParts(at).map((x) => [x.type, x.value]));
  return { year: Number(p.year), month: Number(p.month), day: Number(p.day), hour: Number(p.hour) + at.getUTCMinutes() / 60 };
}

/** The weather at a moment, from the scenario start and seconds since. */
export function weatherAt(startUtc: string, t: number): Weather {
  const at = new Date(Date.parse(startUtc) + t * 1000);
  const { year, month, day, hour } = localParts(at);
  const c = CLIMATE[month - 1]!;
  const daySeed = year * 400 + month * 31 + day;
  // Temperature: the month's mean, a day-to-day swing, coolest before dawn, warmest mid-afternoon.
  const tempF = Math.round(c.t + (rand(daySeed) - 0.5) * 16 + 7 * Math.sin(((hour - 9) / 24) * 2 * Math.PI));
  const wetDay = rand(daySeed + 1) < c.wet;
  const overcast = rand(daySeed + 2);
  // A wet day has one spell of rain or snow, 2 to 7 hours long, starting some time in the day.
  const start = 4 + rand(daySeed + 3) * 15;
  const length = 2 + rand(daySeed + 4) * 5;
  const into = (hour - start) / length;
  if (wetDay && into >= 0 && into <= 1) {
    // It builds up, peaks in the middle of the spell and tapers off.
    const heavy = 0.35 + 0.65 * rand(daySeed + 5);
    const intensity = Math.max(0.15, Math.sin(Math.PI * into) * heavy);
    const snow = tempF <= 34;
    const words = intensity < 0.35 ? "Light" : intensity < 0.7 ? "Steady" : "Heavy";
    return { kind: snow ? "snow" : "rain", intensity, tempF, label: `${words} ${snow ? "snow" : "rain"}` };
  }
  // Fog some cool, still mornings, burning off by mid-morning.
  if (rand(daySeed + 6) < 0.12 && hour >= 4 && hour < 9.5) {
    const intensity = hour < 8 ? 0.8 : 0.8 * (9.5 - hour) / 1.5;
    return { kind: "fog", intensity, tempF, label: "Fog" };
  }
  if (wetDay || overcast > 0.6) return { kind: "cloudy", intensity: wetDay ? 0.8 : 0.4 + overcast * 0.4, tempF, label: "Cloudy" };
  return { kind: "clear", intensity: 0, tempF, label: overcast > 0.35 ? "Partly cloudy" : "Clear" };
}

/** A chosen weather for the demo ("rain", "snow"...), at a fixed strength, instead of the synthetic pattern. */
export function fixedWeather(kind: WeatherKind, tempF = 45): Weather {
  const label = { clear: "Clear", cloudy: "Cloudy", rain: "Steady rain", snow: "Steady snow", fog: "Fog" }[kind];
  return { kind, intensity: kind === "clear" ? 0 : kind === "cloudy" ? 0.7 : 0.6, tempF: kind === "snow" ? Math.min(tempF, 30) : tempF, label };
}

export interface DayWeather {
  kind: "dry" | "rain" | "snow";
  /** Local hour the wet spell starts, and how many hours it lasts (0 on a dry day). */
  startH: number;
  hours: number;
  /** Temperature at the middle of the spell, °F. */
  tempF: number;
}

/** The day's wet spell as a whole, the same draw weatherAt uses (mirrors sim/coopsim/history.py day_weather). */
export function dayWeather(year: number, month: number, day: number): DayWeather {
  const c = CLIMATE[month - 1]!;
  const seed = year * 400 + month * 31 + day;
  const startH = 4 + rand(seed + 3) * 15;
  const hours = 2 + rand(seed + 4) * 5;
  const mid = startH + hours / 2;
  const tempF = Math.round(c.t + (rand(seed) - 0.5) * 16 + 7 * Math.sin(((mid - 9) / 24) * 2 * Math.PI));
  if (rand(seed + 1) >= c.wet) return { kind: "dry", startH: 0, hours: 0, tempF };
  return { kind: tempF <= 34 ? "snow" : "rain", startH, hours, tempF };
}

