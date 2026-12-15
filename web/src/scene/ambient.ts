import type { SiteFixture } from "../contract/types";
import type { Vec2 } from "../domain/geometry";
import { along, near, polyline, type Mover } from "../domain/traffic";
import { mallPoint,mallPromenades } from "./einsteinMall";

export { along, offsetLine, trafficLanes, trafficAt, trafficLevel, POLICE_EVERY, type Lane, type Mover } from "../domain/traffic";

export interface Walk {
  zone?:"shops"|"church"|"deli";
  pts: Vec2[];
  cum: number[];
  len: number;
  people: { start: number; speed: number; side: number; key: number; jog: boolean }[];
}

/** People on the footpaths within `radius`: about one per `spacing` metres, each walking back and forth. */
export function walks(site: SiteFixture, radius = 260, spacing = 45): Walk[] {
  const out: Walk[] = mallPromenades.map((pts, row) => {
    const {cum,len} = polyline(pts);
    const people = Array.from({length: 14}, (_, i) => ({
      start: (i + .35) * 2 * len / 14, speed: .85 + ((i * 7) % 11) / 16,
      side: .55, key: 900000 + row * 100 + i * 37, jog: false
    }));
    return {pts,cum,len,people,zone:"shops"};
  });
  const deli:Vec2[]=[mallPoint(26,4),mallPoint(6,4),mallPoint(4.6,1.2)];
  out.push({pts:deli,...polyline(deli),zone:"deli",people:Array.from({length:9},(_,i)=>({
    key:960000+i,start:i*8,side:(i%2?1:-1)*.35,speed:1.1,jog:false
  }))});
  // Approach from the mapped Palmer sidewalk to the church frontage.
  const pts:Vec2[]=[[-306.04,-297.84],[-284,-265.3],[-276,-261],[-273,-266]];
  out.push({pts,...polyline(pts),zone:"church",people:Array.from({length:15},(_,i)=>({
    key:970000+i,start:i/15,side:(i%2?1:-1)*.48,speed:1.1,jog:false
  }))});
  site.paths.forEach((p, idx) => {
    if (p.line.length < 2 || !near(p.line, radius)) return;
    const { cum, len } = polyline(p.line);
    if (len < 12) return;
    const n = Math.max(1, Math.round(len / spacing));
    const people = Array.from({ length: n }, (_, k) => {
      const key = idx * 131 + k * 17;
      // About one in eight is out for a run.
      const jog = key % 8 === 3;
      return { start: ((key * 7.31) % 1) * 2 * len, speed: jog ? 2.6 + ((key % 5) / 5) * 0.6 : 1.1 + ((key % 7) / 7) * 0.5, side: (key % 2 ? 1 : -1) * 0.7, key, jog };
    });
    out.push({ pts: p.line, cum, len, people });
  });
  return out;
}

/** Where everyone is at time `t`; `level` (0..1) thins the crowd at night. */
export function peopleAt(ws: readonly Walk[], t: number, level: number, max: number,zones?:{shops:number;church:number;leaving:boolean;deli:number}): Mover[] {
  const out: Mover[] = [];
  for (const w of ws) {
    const density=w.zone==="deli"?zones?.deli??0:w.zone==="church"?zones?.church??0:w.zone==="shops"?zones?.shops??level:level;
    for (const p of w.people) {
      if (out.length >= max) return out;
      if (((p.key*37)%100)/100 >= density) continue;
      // Ping-pong: walk to the end, turn round, walk back.
      const visit=w.zone==="deli";
      const distance=(p.start+t*p.speed)%(2*w.len+(visit?25:0));
      if(visit&&distance>w.len&&distance<w.len+25)continue;
      const d=visit&&distance>w.len?distance-25:distance;
      const visiting=w.zone==="church";
      const back=visiting?!!zones?.leaving:d>w.len;
      const phase=visiting?(p.start*w.len+t*p.speed)%w.len:d;
      const s=back?(visiting?w.len:2*w.len)-phase:phase;
      const at = along(w, s);
      const heading = back ? at.heading + Math.PI : at.heading;
      out.push({ x: at.x - Math.sin(heading) * p.side, y: at.y + Math.cos(heading) * p.side, heading, key: p.key, speed: p.speed, jog: p.jog });
    }
  }
  return out;
}

/** A mapped basketball court: its centre, long axis and half sizes (metres). */
export interface Court {
  cx: number;
  cy: number;
  /** Unit vector along the court's length, hoop to hoop. */
  ux: number;
  uy: number;
  halfLen: number;
  halfWid: number;
  index: number;
}

/** Basketball courts from the site's `sport=basketball` areas, as oriented rectangles. */
export function courts(site: SiteFixture): Court[] {
  return site.areas
    .filter((a) => a.sport === "basketball" && a.ring.length >= 4)
    .map((a, index) => {
      const r = a.ring;
      const cx = r.reduce((n, p) => n + p[0], 0) / r.length;
      const cy = r.reduce((n, p) => n + p[1], 0) / r.length;
      // The longest edge gives the court's direction.
      let best = 0;
      let ux = 1;
      let uy = 0;
      r.forEach((p, i) => {
        const q = r[(i + 1) % r.length]!;
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (l > best) [best, ux, uy] = [l, (q[0] - p[0]) / l, (q[1] - p[1]) / l];
      });
      const proj = (p: Vec2, ax: number, ay: number) => (p[0] - cx) * ax + (p[1] - cy) * ay;
      const halfLen = Math.max(...r.map((p) => Math.abs(proj(p, ux, uy))));
      const halfWid = Math.max(...r.map((p) => Math.abs(proj(p, -uy, ux))));
      return { cx, cy, ux, uy, halfLen, halfWid, index };
    });
}

/** Players on a court at hour `h`: none overnight, a pickup game in the afternoon and evening. */
export function playersOnCourt(court: Court, h: number): number {
  if (h < 7.5 || h >= 21.5) return 0;
  const evening = h >= 15 && h < 20.5;
  // Courts alternate so they are not identical: one runs 5-on-5 at peak, the other a smaller game.
  const peak = court.index % 2 === 0 ? 10 : 6;
  return evening ? peak : h >= 11 && h < 15 ? 4 : 2;
}

function courtPoint(c: Court, along: number, across: number): Vec2 {
  return [c.cx + c.ux * along - c.uy * across, c.cy + c.uy * along + c.ux * across];
}

/**
 * A pickup game at wall-clock time `t`: the play swings from one end of the court to the other and
 * back, and each player runs a lane around it. Positions are a pure function of time, like the
 * rest of the ambient scene. `secondsOfDay` sets how many are playing.
 */
export function gameAt(cs: readonly Court[], t: number, secondsOfDay: number): { players: Mover[]; balls: { x: number; y: number; h: number }[] } {
  const h = (((secondsOfDay / 3600) % 24) + 24) % 24;
  const players: Mover[] = [];
  const balls: { x: number; y: number; h: number }[] = [];
  for (const c of cs) {
    const n = playersOnCourt(c, h);
    if (!n) continue;
    // Where the play is along the court, -1..1: a possession takes about 14 s each way.
    const play = (time: number) => Math.sin((time + c.index * 5) * 0.22) * 0.62 + Math.sin((time + c.index * 3) * 0.61) * 0.12;
    const spot = (k: number, time: number): Vec2 => {
      const lane = n === 1 ? 0 : (k / (n - 1)) * 2 - 1;
      const along = (play(time) + Math.sin(time * (0.9 + k * 0.13) + k * 1.7) * 0.16) * c.halfLen;
      const across = (lane * 0.62 + Math.sin(time * (0.7 + k * 0.11) + k * 2.3) * 0.18) * c.halfWid;
      return courtPoint(c, Math.max(-c.halfLen + 1, Math.min(c.halfLen - 1, along)), Math.max(-c.halfWid + 0.8, Math.min(c.halfWid - 0.8, across)));
    };
    for (let k = 0; k < n; k++) {
      const [x, y] = spot(k, t);
      const [x2, y2] = spot(k, t + 0.2);
      const speed = Math.hypot(x2 - x, y2 - y) / 0.2;
      // Standing still they still face the play, which runs along the court.
      const heading = speed > 0.15 ? Math.atan2(y2 - y, x2 - x) : Math.atan2(c.uy, c.ux) * (k % 2 ? 1 : -1);
      players.push({ x, y, heading, key: 900000 + c.index * 100 + k, speed: Math.max(0.4, speed), jog: speed > 1.8 });
    }
    // The ball handler changes every 6 seconds; the ball bounces beside them (dribbling).
    const handler = players[players.length - n + (Math.floor(t / 6 + c.index) % n)]!;
    const bounce = Math.abs(Math.sin(t * 5.5));
    balls.push({ x: handler.x + Math.cos(handler.heading - 0.6) * 0.45, y: handler.y + Math.sin(handler.heading - 0.6) * 0.45, h: 0.12 + bounce * 0.85 });
  }
  return { players, balls };
}
