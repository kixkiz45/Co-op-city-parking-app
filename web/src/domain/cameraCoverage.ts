import type { SiteFixture } from "../contract/types";

export const monitoredStreets=["Hutchinson River Parkway East","Hunter Avenue"] as const;
export const isHighway=(kind:string)=>/^(motorway|trunk)(_|$)/.test(kind);

/** Project a ground point onto the local street, including its parking bays and sidewalks. */
export function streetCoverage(site:SiteFixture,street:string){
  const corridor=(roads:SiteFixture["roads"],padding:number)=>{
    const segments=roads.flatMap(r=>r.line.slice(1).map((b,i)=>{
    const a=r.line[i]!,dx=b[0]-a[0],dy=b[1]-a[1];
    return {a,dx,dy,len2:dx*dx+dy*dy,radius:r.width_m/2+padding};
  }));
  return (x:number,y:number)=>segments.some(({a,dx,dy,len2,radius})=>{
    const t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(len2||1)));
    return (x-a[0]-t*dx)**2+(y-a[1]-t*dy)**2<=radius**2;
  });
  };
  const local=corridor(site.roads.filter(r=>r.name===street&&!isHighway(r.kind)),6.5);
  const highway=corridor(site.roads.filter(r=>isHighway(r.kind)),.5);
  return (x:number,y:number)=>local(x,y)&&!highway(x,y);
}
