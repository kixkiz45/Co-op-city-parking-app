import { mallPoint, mallWings } from "./einsteinMall";
import {fuseTracks,type StreetTrack,type StreetFrame} from "../domain/cameraData";
import {cameraColors,bayStatus,type CameraStatus} from "../domain/cameraStatus";
import * as THREE from "three";
import type { SiteFixture } from "../contract/types";
import type { NeighborhoodSpace } from "../domain/neighborhood";

import { CameraNetwork, type BayChange } from "../domain/cameraNetwork";
import { spaceOpen } from "../domain/neighborhood";
import {along,offsetLine,polyline} from "../domain/traffic";
import { PassengerFleet } from "./passengerFleet";

export type Track = {route?:string;highway?:boolean;x:number;y:number;key:number;heading:number};
type Mount = {id:string;label:string;tower:string; base:THREE.Vector3; bay:NeighborhoodSpace; eye:THREE.Vector3; aim:THREE.Vector3};
// Mounts sit just inside the selected street-facing roof edges in survey metres.
export const placements=[
  {id:"school-gate",label:"School gate frontage",tower:"B10",roof:[-163.21,123.963],space:117201},
  {id:"boller-avenue",label:"Boller Avenue",tower:"B10",roof:[-209.774,236.183],space:4100462},
  {id:"school-angled-parking",label:"School angled parking",tower:"B7",roof:[-100.744,125.362],space:2237968},
  {id:"erdman-place",label:"Erdman parking approach",tower:"B5",roof:[18.844,137.857],space:576779},
  {id:"hunter-avenue",label:"Hunter Avenue",tower:"B11",roof:[-145.938,272.762],space:2020184},
  {id:"erskine-place",label:"Erskine Place",tower:"B12",roof:[67.501,374.48],space:778549},
  {id:"elgar-place",label:"Elgar Place",tower:"B8",roof:[125.387,150.732],space:1454953},
  {id:"earhart-lane",label:"Earhart Lane",tower:"B12",roof:[46.69,363.511],space:200783},
] as const;

// Rectilinear simulated lens, 7.2 mm active sensor width and 2.4 mm focal length.
const sensorWidthMm=7.2;
const focalLengthMm=2.4;
const halfHorizontalTangent=sensorWidthMm/(2*focalLengthMm);
export const curbHorizontalFov=THREE.MathUtils.radToDeg(2*Math.atan(halfHorizontalTangent));

// Three.js accepts a vertical field of view. Preserve the lens width across screen sizes.
export function curbFieldOfView(aspect:number){
  return THREE.MathUtils.radToDeg(2*Math.atan(halfHorizontalTangent/aspect));
}

export function curbFrameWidth(mount:Mount){
  return 2*mount.eye.distanceTo(mount.aim)*halfHorizontalTangent;
}

export function cameraMounts(spaces:NeighborhoodSpace[],site:SiteFixture):Mount[] {
  return placements.flatMap(({id,label,tower,roof,space})=>{
    const bay=spaces.find(s=>s.seed===space);
    const building=site.buildings.find(b=>b.building_id===tower);
    if(!bay||!building)return [];
    const base=new THREE.Vector3(roof[0],building.height_m+2.5,roof[1]);
    const aim=new THREE.Vector3(bay.at[0],.65,-bay.at[1]);
    const arm=aim.clone().sub(base).setY(0).normalize().multiplyScalar(3);
    return [{id,label,tower,bay,base,eye:base.clone().add(arm),aim}];
  });
}

/** Connect each bay to the adjoining travel lane, following bends at either end. */
function curbManeuver(site:SiteFixture,bay:NeighborhoodSpace){
  let nearest=Infinity,center=new THREE.Vector2(),tangent=new THREE.Vector2(1,0);
  let road=site.roads.find(r=>r.name===bay.street)!;
  for(const candidate of site.roads.filter(r=>r.name===bay.street)){
    for(let i=1;i<candidate.line.length;i++){
      const [ax,ay]=candidate.line[i-1]!,[bx,by]=candidate.line[i]!,dx=bx-ax,dy=by-ay;
      const length=Math.hypot(dx,dy);if(!length)continue;
      const t=THREE.MathUtils.clamp(((bay.at[0]-ax)*dx+(bay.at[1]-ay)*dy)/(length*length),0,1);
      const x=ax+t*dx,y=ay+t*dy,d=Math.hypot(x-bay.at[0],y-bay.at[1]);
      if(d<nearest){nearest=d;center.set(x,y);tangent.set(dx/length,dy/length);road=candidate;}
    }
  }
  const reverse=!road.oneway && (bay.at[0]-center.x)*tangent.y-(bay.at[1]-center.y)*tangent.x<0;
  const pts=offsetLine(reverse?[...road.line].reverse():road.line,road.width_m/4);
  const path={pts,...polyline(pts)};
  let origin=0;nearest=Infinity;
  for(let i=1;i<pts.length;i++){
    const a=pts[i-1]!,b=pts[i]!,dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
    if(!len)continue;
    const t=THREE.MathUtils.clamp(((bay.at[0]-a[0])*dx+(bay.at[1]-a[1])*dy)/(len*len),0,1);
    const d=Math.hypot(a[0]+t*dx-bay.at[0],a[1]+t*dy-bay.at[1]);
    if(d<nearest){nearest=d;origin=path.cum[i-1]!+t*len;}
  }
  return (phase:number)=>{
    if(phase>=14&&phase<19)return null;
    const travel=phase<7||phase>=26?0:phase<14?(phase-7)**1.7:-((26-phase)**1.7);
    const lane=along(path,THREE.MathUtils.clamp(origin+travel,0,path.len));
    const blend=THREE.MathUtils.smoothstep(Math.abs(travel),0,7);
    const turn=Math.atan2(Math.sin(lane.heading-bay.heading),Math.cos(lane.heading-bay.heading));
    return {x:THREE.MathUtils.lerp(bay.at[0],lane.x,blend),y:THREE.MathUtils.lerp(bay.at[1],lane.y,blend),heading:bay.heading+blend*turn};
  };
}

export class CurbCamera {
  readonly mounts:Mount[];
  index=-1;
  elapsed=0;
  paused=false;
  private overlay=document.createElement("canvas");
  private readonly maneuvers:ReturnType<typeof curbManeuver>[];
  readonly network=new CameraNetwork();
  readonly staged=new Set<NeighborhoodSpace>();
  onChange?: (change:BayChange)=>void;
  conditions?:import("../domain/lifecycle").Conditions;
  resetConditions(){this.network.reset();this.statusMinute=-1;}
  scenarioSeconds=0;
  censusMinute=-1;
  private lastSample=-1;
  readonly loopVehicles:StreetTrack[]=[];
  readonly loopSpaces:StreetTrack[]=[];
  onFrame?: (frame:StreetFrame)=>void;
  private readonly sensors:THREE.PerspectiveCamera[]=[];
  private recordingTime=0;
  private recordedSecond=-1;
  private anchor=0;
  private coverageAspect=0;
  private readonly mountByBay=new Map<NeighborhoodSpace,number>();
  private coverage=new Map<NeighborhoodSpace,number[]>();
  private fleet=new PassengerFleet(placements.length);
  private people:THREE.Mesh[];

  private readonly spaces:NeighborhoodSpace[];
  private lastDraw=-1;
  private statusMinute=-1;
  private readonly statuses=new Map<NeighborhoodSpace,CameraStatus>();
  private readonly silhouettes:{x:number;y:number;dx:number;dy:number;roof:number}[][];

  constructor(scene:THREE.Scene,host:HTMLElement,site:SiteFixture,spaces:NeighborhoodSpace[],person:THREE.BufferGeometry){
    this.mounts=cameraMounts(spaces,site);
    this.maneuvers=this.mounts.map(m=>curbManeuver(site,m.bay));
    this.spaces=spaces;
    this.mounts.forEach((m,index)=>{this.staged.add(m.bay);this.mountByBay.set(m.bay,index);});
    // An object behind a facade cannot be observed by this camera.
    const wings=mallWings.map(([x,z,w,d,h])=>({
      footprint:[mallPoint(x-w/2,z-d/2),mallPoint(x+w/2,z-d/2),mallPoint(x+w/2,z+d/2),mallPoint(x-w/2,z+d/2)],
      height_m:h+.2
    }));
    this.silhouettes=this.mounts.map(({eye})=>[...site.buildings,...wings].flatMap(building=>{
      if(!building.footprint.some(([x,y])=>Math.hypot(x-eye.x,y+eye.z)<500))return [];
      return building.footprint.map(([x,y],i)=>{
        const end=building.footprint[(i+1)%building.footprint.length]!;
        return {x,y,dx:end[0]-x,dy:end[1]-y,roof:building.height_m};
      });
    }));

    this.overlay.className="detector-overlay";this.overlay.hidden=true;host.append(this.overlay);
    const coat=new THREE.MeshStandardMaterial({color:0xbb6147});
    this.people=this.mounts.map(()=>{const mesh=new THREE.Mesh(person,coat);mesh.visible=false;scene.add(mesh);return mesh;});
    scene.add(this.fleet.group);
    const shell=new THREE.MeshStandardMaterial({color:0xe4e6e1}),lens=new THREE.MeshStandardMaterial({color:0x152531});
    for(const mount of this.mounts){
      const head=new THREE.Group();head.position.copy(mount.eye);
      head.lookAt(mount.aim);
      head.add(new THREE.Mesh(new THREE.BoxGeometry(.7,.55,1.1),shell));
      const glass=new THREE.Mesh(new THREE.CylinderGeometry(.21,.21,.12,14).rotateX(Math.PI/2),lens);glass.position.z=.59;head.add(glass);scene.add(head);
      const pole=new THREE.Mesh(new THREE.CylinderGeometry(.09,.12,2.4,8),shell);pole.position.copy(mount.base);pole.position.y-=1.2;scene.add(pole);
      const arm=new THREE.Mesh(new THREE.BoxGeometry(.16,.18,mount.base.distanceTo(mount.eye)),shell);
      arm.position.copy(mount.base).lerp(mount.eye,.5);arm.lookAt(mount.eye);scene.add(arm);
    }
  }
  select(i:number){
    this.index=i;this.lastDraw=-1;
    this.overlay.hidden=i<0;
    for(const person of this.people)person.visible=false;
  }
  private phaseOffset(i:number){return (i-this.anchor+this.mounts.length)%this.mounts.length*32/this.mounts.length;}
  phaseAt(i:number){return (this.elapsed+this.phaseOffset(i))%32;}
  restart(anchor=this.index){this.anchor=anchor;this.elapsed=0;this.paused=false;this.lastDraw=-1;this.lastSample=-1;this.network.reset();}
  get bay(){return this.mounts[this.index]?.bay;}
  private blocked(index:number,x:number,y:number){
    const eye=this.mounts[index]!.eye,dx=x-eye.x,dy=y+eye.z;
    return this.silhouettes[index]!.some(edge=>{
      const det=dx*edge.dy-dy*edge.dx;
      if(Math.abs(det)<1e-7)return false;
      const ax=edge.x-eye.x,ay=edge.y+eye.z;
      const t=(ax*edge.dy-ay*edge.dx)/det,u=(ax*dy-ay*dx)/det;
      return t>0 && t<1 && u>=0 && u<=1 && eye.y+(1.6-eye.y)*t<edge.roof;
    });
  }
  private calibrate(aspect:number){
    this.coverage.clear();this.coverageAspect=aspect;
    this.mounts.forEach((m,i)=>{
      const sensor=new THREE.PerspectiveCamera(curbFieldOfView(aspect),aspect,1,4000);
      sensor.position.copy(m.eye);sensor.lookAt(m.aim);sensor.updateMatrixWorld();
      this.sensors[i]=sensor;
      for(const bay of this.spaces){
        const [x,y]=bay.at;
        if(this.blocked(i,x,y))continue;
        const p=new THREE.Vector3(x,1.6,-y).project(sensor);
        if(Math.abs(p.x)>.98||Math.abs(p.y)>.98||Math.abs(p.z)>1||m.eye.distanceTo(new THREE.Vector3(x,1.6,-y))>440)continue;
        const sources=this.coverage.get(bay)??[];sources.push(i);this.coverage.set(bay,sources);
      }
    });
  }
  get totalBays(){return this.spaces.length;}
  frame(dt:number,camera:THREE.PerspectiveCamera,cars:Track[],people:Track[]){
    const bay=this.bay;
    this.fleet.group.visible=this.censusMinute>=0;
    if(this.censusMinute<0){
      for(const person of this.people)person.visible=false;
      return;
    }
    if(!this.paused)this.elapsed+=dt;
    const sensorAspect=camera.aspect;
    if(this.coverageAspect!==sensorAspect)this.calibrate(sensorAspect);
    this.recordingTime+=dt;
    const second=Math.floor(this.elapsed);
    const sample=Math.floor(this.recordingTime);
    const capture=sample!==this.recordedSecond||this.statusMinute!==this.censusMinute;
    const draw=!!bay&&(this.elapsed-this.lastDraw>=.12||this.paused);
    const stagedTracks:StreetTrack[]=[];
    if(second!==this.lastSample){
      this.lastSample=second;
      for(const [space,sources] of this.coverage){
        const staged=this.mountByBay.get(space)??-1;
        const t=staged>=0?this.phaseAt(staged):0;
        const occupied=staged>=0?(t<7||t>=26):!spaceOpen(space,this.censusMinute*60,this.conditions);
        const change=this.network.observe(space,occupied,sources,second,staged>=0?second:this.censusMinute*60);
        if(change)this.onChange?.(change);
      }
    }
    this.fleet.reset();

    this.mounts.forEach((m,i)=>{
      const phase=this.phaseAt(i);
      const space=m.bay,dx=Math.cos(space.heading),dy=Math.sin(space.heading);
      const car=this.maneuvers[i]!(phase);
      if(car){
        const pose=new THREE.Object3D();pose.position.set(car.x,.22,-car.y);pose.rotation.y=car.heading;pose.updateMatrix();
        this.fleet.place(space.seed+Math.floor((this.elapsed+this.phaseOffset(i)+13)/32),pose.matrix);
      }
      const person=this.people[i]!;person.visible=phase<6;
      person.position.set(space.at[0]+dy*(7-phase),.23,-space.at[1]+dx*(7-phase));
      if(!capture&&!draw)return;
      if(car)stagedTracks.push({...car,key:"demo-"+m.id,status:phase<7?"≤5 min":phase>=26?"Parked":"Moving"});
      else stagedTracks.push({key:"empty-"+m.id,x:space.at[0],y:space.at[1],heading:space.heading,status:"Vacant"});
      if(person.visible)stagedTracks.push({key:"driver-"+m.id,x:person.position.x,y:-person.position.z,heading:0,status:"Walking"});
    });
    this.fleet.finish();
    if(!capture&&!draw)return;
    if(this.statusMinute!==this.censusMinute){
      this.statusMinute=this.censusMinute;
      this.statuses.clear();
    }
    const moving:StreetTrack[]=[...this.loopVehicles,...this.loopSpaces,...stagedTracks];
    for(const c of cars)if(!c.highway)moving.push({key:"traffic-"+c.key,route:c.route,x:c.x,y:c.y,heading:c.heading,status:"Moving"});
    for(const p of people)moving.push({key:"walk-"+p.key,x:p.x,y:p.y,heading:p.heading,status:"Walking"});

    // Project into each fixed rooftop lens without rendering extra WebGL scenes.
    const feeds=new Map<string,StreetTrack[]>();
    this.mounts.forEach((mount,i)=>{
      if(!capture&&!(draw&&i===this.index))return;
      const tracks:StreetTrack[]=[];
      feeds.set(mount.id,tracks);
      const sensor=this.sensors[i]!;
      const canvas=this.overlay;
      const paint=draw&&i===this.index;
      const w=paint&&canvas.clientWidth||1000,h=paint&&canvas.clientHeight||1000/sensor.aspect;
      const ctx=paint?canvas.getContext("2d"):null;
      if(ctx){
        this.lastDraw=this.elapsed;
        if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
        ctx.clearRect(0,0,w,h);
      }
      const point=new THREE.Vector3();
      const mark=(track:StreetTrack,prechecked=false)=>{
        const {x:px,y:py,heading,status,key}=track;
        const ped=status==="Walking";
        if(!prechecked){
          if(Math.hypot(px-mount.eye.x,py+mount.eye.z,mount.eye.y)>440)return;
          point.set(px,1,-py).project(sensor);
          if(Math.abs(point.x)>1||Math.abs(point.y)>1||Math.abs(point.z)>1||this.blocked(i,px,py))return;
        }
        let l=Infinity,r=-Infinity,top=Infinity,bottom=-Infinity;
        const cos=Math.cos(heading),sin=Math.sin(heading);
        for(const a of [-1,1])for(const b of [-1,1])for(const height of [.22,status==="Vacant"?.26:ped?1.9:1.8]){
          const len=ped?.35:2.25,wid=ped?.35:.98;
          const p=point.set(px+a*len*cos-b*wid*sin,height,-py-a*len*sin-b*wid*cos).project(sensor);
          if(Math.abs(p.z)>1)return;
          const u=(1+p.x)*w/2,v=(1-p.y)*h/2;l=Math.min(l,u);r=Math.max(r,u);top=Math.min(top,v);bottom=Math.max(bottom,v);
        }
        if(l<w*.02||r>w*.98||top<h*.02||bottom>h*.98)return;
        if(capture)tracks.push(track);
        if(!ctx)return;
        const label=key==="driver-"+mount.id?"WALKING":key==="empty-"+mount.id?"OPEN":key==="demo-"+mount.id?status.toUpperCase():status==="≤5 min"?"≤5m":"";
        const color=cameraColors[status];
        ctx.setLineDash(status==="Vacant"?[5,3]:[]);
        ctx.strokeStyle="#0b192b9c";
        ctx.lineWidth=3;
        ctx.strokeRect(l,top,r-l,bottom-top);
        ctx.strokeStyle=color;
        ctx.lineWidth=status==="≤5 min"?2.8:1.6;
        ctx.strokeRect(l,top,r-l,bottom-top);
        ctx.setLineDash([]);
        if(label){
          ctx.font="bold 11px monospace";
          ctx.strokeStyle="#101c2d";
          ctx.lineWidth=3;
          ctx.strokeText(label,l,Math.max(11,top-3));
          ctx.fillStyle=color;
          ctx.fillText(label,l,Math.max(11,top-3));
        }
      };
      for(const [space,sources] of this.coverage){
        if(!sources.includes(i)||this.staged.has(space))continue;
        let status=this.statuses.get(space);
        if(!status){
          status=bayStatus(space,this.censusMinute*60,this.conditions);
          this.statuses.set(space,status);
        }
        mark({key:"bay-"+space.seed,bay:"bay-"+space.seed,street:space.street,x:space.at[0],y:space.at[1],heading:space.heading,status},true);
      }
      for(const track of moving)mark(track);
    });
    if(capture){
      this.recordedSecond=sample;
      this.onFrame?.({...fuseTracks(feeds,sample),conditions:this.conditions,minute:this.censusMinute,scenarioSeconds:this.scenarioSeconds});
    }
  }
  dispose(){this.overlay.remove();}
}
