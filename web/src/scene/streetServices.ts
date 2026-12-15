import {activity} from "../domain/activity";
import * as THREE from "three";
import {arrivals,stops,speedFactor,type Conditions} from "../domain/lifecycle";
import type {LoopGeometry} from "../domain/geometry";
import type {Mover} from "../domain/traffic";
import type {RoadId} from "../contract/types";

export function streetServices(geo:LoopGeometry,c:Conditions,t:number){
  const buses:Mover[]=[],riders:Mover[]=[];
  const [dx,dy]=geo.direction("A"),[x,y]=geo.road("A").start;
  const speed=speedFactor(c);
  const demand=activity(c,t);
  const served=new Set<number>();
  for(const [at,i,route] of arrivals(c.date,t,36,120)){
    if(served.has(i))continue;
    const stop=stops[i]!,dir=stop.direction, [sx,sy]=stop.at;
    const dt=t-at,dwell=Math.round(14/speed);
    if(dt>dwell+10)continue;
    served.add(i);
    const key=50000000+i*100000+at;
    const heading=geo.heading("A")+(dir<0?Math.PI:0);
    const along=(sx-x)*dx+(sy-y)*dy;
    const travel=dt<0?dt:Math.max(0,dt-dwell);
    const offset=dir*2.3;
    if(dt>=-10){
      const [bx,by]=geo.pointAt("A",along+dir*travel*4.5*speed,offset);
      buses.push({x:bx,y:by,heading,key,speed:travel===0?0:4.5*speed,route});
    }
    const n=Math.min(7,Math.round(demand.commuters*5)+(at%3));
    for(let j=0;j<n;j++){
      const boarding=2+j*1.7;
      if(dt< -115+j*14||dt>=boarding)continue;
      const progress=Math.max(0,Math.min(1,(dt-boarding+2.5)/2.5));
      const [doorX,doorY]=geo.pointAt("A",along+dir*3,offset+dir*1.5);
      const queue=dir*(2-j*.85-Math.max(0,-95+j*14-dt)*.75);
      riders.push({x:(sx+dx*queue)*(1-progress)+progress*doorX,y:(sy+dy*queue)*(1-progress)+progress*doorY,
        heading:heading-Math.PI/2,key:key*10+j,speed:progress>0?1:0});
    }
  }
  // A synthetic pass during the fixture's Wednesday inner-curb restriction.
  const elapsed=t-10*3600;
  const road=(["A","B","C","D"] as RoadId[])[Math.floor(elapsed/90)];
  let sweeper:Mover|undefined;
  if(road&&c.sweeping){
    const [px,py]=geo.pointAt(road,4+(geo.roadLength(road)-8)*(elapsed%90)/90,geo.g.curb_offset_m-1);
    sweeper={x:px,y:py,heading:geo.heading(road),key:61000000};
  }
  return {buses,riders,sweeper};
}

export function makeSweeper(){
  const group=new THREE.Group();
  function part(shape:THREE.BufferGeometry,color:number,x:number,y:number,z=0){
    const mesh=new THREE.Mesh(shape,new THREE.MeshStandardMaterial({color}));
    mesh.position.set(x,y,z);mesh.castShadow=true;group.add(mesh);
  }
  part(new THREE.BoxGeometry(5.6,.55,2.15),0x263542,0,.76);
  part(new THREE.BoxGeometry(3.6,2.15,2.22),0xf8faf9,-.95,1.94);
  part(new THREE.BoxGeometry(3.65,.34,2.25),0x207657,-.95,1.72);
  part(new THREE.BoxGeometry(1.9,1.95,2.2),0xf9fbfd,1.9,1.87);
  part(new THREE.BoxGeometry(1.68,.95,2.24),0x294658,2.06,2.19);
  part(new THREE.BoxGeometry(.5,.22,.85),0xff991a,2,2.95);
  for(const side of [-1,1]){
    for(const x of [-1.85,1.8])part(new THREE.CylinderGeometry(.5,.5,.32,14).rotateX(Math.PI/2),0x19212c,x,.57,side*1.02);
    part(new THREE.CylinderGeometry(.42,.73,.37,18),0x414b56,1,.32,side*1.28);
  }
  group.visible=false;
  return group;
}
