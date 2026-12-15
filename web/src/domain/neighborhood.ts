import {parkingCycle,type Conditions} from "./lifecycle";
import { trafficLanes, type Lane } from "./traffic";
import { curbBayWidth } from "./streetLayout";
import { frontageStart, frontageHeading, frontageLength, frontagePoint, schoolFacingHeading } from "./schoolFrontage";
import type { GeometryFixture, SiteFixture } from "../contract/types";
import type { Vec2 } from "./geometry";

export interface NeighborhoodSpace {
  street: string;
  at: Vec2;
  heading: number;
  seed: number;
}

const distance = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Candidate curb spaces for the synthetic neighborhood model, outside the replayed loop. */
export function neighborhoodSpaces(site: SiteFixture, geometry: GeometryFixture, lanes = trafficLanes(site,geometry.roads)): NeighborhoodSpace[] {
  const spaces: NeighborhoodSpace[] = [];
  const junctions = site.roads.flatMap(r => [r.line[0]!, r.line[r.line.length - 1]!]);
  const keepClear = [...junctions, ...site.bus_stops.map(x => x.at), ...site.crossings.map(x => x.at)];
  for (const road of site.roads) {
    const bay = curbBayWidth(road,geometry.roads);
    if (!road.name || !bay) continue;
    const residentialBlock = ["Boller Avenue","Stillwell Avenue","Palmer Avenue","Hunter Avenue","Erskine Place"].includes(road.name);
    const loop = geometry.roads.find(r => r.name === road.name);
    let next = 4;
    for (let i = 1; i < road.line.length; i++) {
      const a = road.line[i - 1]!, b = road.line[i]!;
      const length = distance(a, b);
      if (!length) continue;
      const dx = (b[0]-a[0])/length, dy = (b[1]-a[1])/length;
      for (; next < length; next += 9.2) {
        const x = a[0]+dx*next, y = a[1]+dy*next;
        if (loop && distance([x,y],loop.start) + distance([x,y],loop.end) < distance(loop.start,loop.end)+15) continue;
        if (!residentialBlock && !geometry.buildings.some(t => distance(t.entrance,[x,y]) < 275)) continue;
        if (keepClear.some(p => distance(p,[x,y]) < 10)) continue;
        for (const side of [-1,1]) {
          const offset = side*(road.width_m/2+bay/2);
          const at: Vec2 = [x+dy*offset,y-dx*offset];
          if(road.name==="Hutchinson River Parkway East" && side===-1){
            const along=(at[0]-frontageStart[0])*Math.cos(frontageHeading)+(at[1]-frontageStart[1])*Math.sin(frontageHeading);
            if(along>=-3 && along<=frontageLength+3 && distance(at,frontagePoint(along))<12)continue;
          }
          spaces.push({street:road.name, at, heading:Math.atan2(dy,dx)+(side<0 && !road.oneway ? Math.PI : 0),
            seed: Math.abs(Math.round(at[0]*97)*179+Math.round(at[1]*113))});
        }
      }
      next -= length;
    }
  }
  for(let along=2;along<frontageLength-2;along+=3.2){
    const at=frontagePoint(along);
    if(keepClear.some(p=>distance(p,at)<10))continue;
    spaces.push({street:"Hutchinson River Parkway East",at,heading:schoolFacingHeading,seed:Math.abs(Math.round(along*7919))});
  }
  return clearTrafficPaths(spaces,lanes);
}

/** Test each parked car against the full swept body of the largest moving vehicle.
 * Lane centres alone miss bumpers crossing a driveway and tails swinging into angled stalls.
 */
export function clearTrafficPaths(spaces: NeighborhoodSpace[], lanes: Lane[]) {
  const sweeps = lanes.flatMap(lane => lane.pts.slice(1).flatMap((b,i) => {
    const a=lane.pts[i]!, dx=b[0]-a[0], dy=b[1]-a[1], len=Math.hypot(dx,dy);
    if (!len) return [];
    const ux=dx/len, uy=dy/len, half=len/2+5.45, width=1.48;
    return [{x:(a[0]+b[0])/2,y:(a[1]+b[1])/2,ux,uy,half,width,
      boundX:Math.abs(ux)*half+Math.abs(uy)*width+2.7,
      boundY:Math.abs(uy)*half+Math.abs(ux)*width+2.7}];
  }));
  return spaces.filter(space => {
    const px=Math.cos(space.heading),py=Math.sin(space.heading);
    return !sweeps.some(s => {
      const dx=space.at[0]-s.x,dy=space.at[1]-s.y;
      if (Math.abs(dx)>s.boundX || Math.abs(dy)>s.boundY) return false;
      const c=Math.abs(px*s.ux+py*s.uy), t=Math.abs(px*s.uy-py*s.ux);
      // Separating axes of the oriented parked and swept rectangles.
      return Math.abs(dx*s.ux+dy*s.uy) <= s.half+2.38*c+.99*t &&
        Math.abs(dy*s.ux-dx*s.uy) <= s.width+2.38*t+.99*c &&
        Math.abs(dx*px+dy*py) <= 2.38+s.half*c+s.width*t &&
        Math.abs(dy*px-dx*py) <= .99+s.half*t+s.width*c;
    });
  });
}

export function spaceOpen(space: NeighborhoodSpace, seconds: number,c?:Conditions) {
  if(c)return parkingCycle(space,seconds,c);
  const period = 1200 + space.seed % 1800;
  // A vacated bay stays available briefly. These dwell times are prototype assumptions.
  const hour = (seconds % 86400) / 3600;
  const daytime = Math.max(0, Math.min(1, hour - 6, 17 - hour));
  const vacancySeconds = 12 + 48 * daytime;
  return (seconds + space.seed) % period < vacancySeconds;
}

/** Nearest simulated opening on each street within the trip's distance limit. */
export function nearbyOpenings(spaces: NeighborhoodSpace[], destination: Vec2, seconds: number, limit: number,c?:Conditions) {
  const streets = new Map<string,{space:NeighborhoodSpace; meters:number; open:number}>();
  for (const space of spaces) {
    const meters = distance(space.at,destination);
    if (meters > limit || !spaceOpen(space,seconds,c)) continue;
    const row = streets.get(space.street);
    if (!row) streets.set(space.street,{space,meters,open:1});
    else { row.open++; if (meters < row.meters) {row.space=space;row.meters=meters;} }
  }
  return [...streets.values()].sort((a,b)=>a.meters-b.meters);
}
