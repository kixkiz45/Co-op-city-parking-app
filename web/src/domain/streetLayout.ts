import type { GeometryFixture, SiteFixture } from "../contract/types";

type Street = SiteFixture["roads"][number];
type LoopRoads = GeometryFixture["roads"];

export function isReplayStreet(street: Street, loop: LoopRoads) {
  if (street.line.length < 2) return false;
  const a = street.line[0]!, b = street.line[street.line.length - 1]!;
  const close = (p: number[], q: number[]) => Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!) < 1;
  return loop.some(r => street.name === r.name && (
    (close(a,r.start) && close(b,r.end)) || (close(a,r.end) && close(b,r.start))
  ));
}

export function curbBayWidth(street: Street, loop: LoopRoads) {
  return street.name && ["residential","tertiary","secondary","unclassified"].includes(street.kind)
    && !isReplayStreet(street,loop) ? 2.3 : 0;
}
