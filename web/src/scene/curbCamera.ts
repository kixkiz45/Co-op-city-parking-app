import * as THREE from "three";
import type { SiteFixture } from "../contract/types";
import type { NeighborhoodSpace } from "../domain/neighborhood";
import { streetCoverage } from "../domain/cameraCoverage";
import { PassengerFleet } from "./passengerFleet";

export type Track = {highway?:boolean;x:number;y:number;key:number;heading:number};
type Mount = {label:string; bay:NeighborhoodSpace; eye:THREE.Vector3; aim:THREE.Vector3};
export function cameraMounts(site:SiteFixture,spaces:NeighborhoodSpace[]):Mount[] {
  const mounts:Mount[]=[];
  for(const [street,kind] of [["Hutchinson River Parkway East","tower"],["Hunter Avenue","low"]] as const){
    const bays=spaces.filter(s=>s.street===street);
    const candidates=site.buildings.filter(b=>b.kind===kind).flatMap(b=>{
      let distance=Infinity, closest:Mount|undefined;
      for(const bay of bays)for(const [x,y] of b.footprint){
        const dx=bay.at[0]-x,dy=bay.at[1]-y,d=Math.hypot(dx,dy);
        if(d<9||d>=distance)continue;
        distance=d;
        closest={label:street,bay,eye:new THREE.Vector3(x+dx/d,b.height_m+2.5,-y-dy/d),aim:new THREE.Vector3()};
      }
      return closest?[{mount:closest,distance}]:[];
    }).sort((a,b)=>a.distance-b.distance);
    const chosen:Mount[]=[];
    for(const {mount} of candidates){
      if(chosen.some(c=>c.eye.distanceTo(mount.eye)<35||Math.hypot(c.bay.at[0]-mount.bay.at[0],c.bay.at[1]-mount.bay.at[1])<30))continue;
      // Aim down the mapped block, keeping the demonstration bay in the near field.
      const origin=mount.bay.at, sight=new THREE.Vector2(origin[0]-mount.eye.x,origin[1]+mount.eye.z).normalize();
      let far=origin, best=-Infinity;
      for(const other of bays){
        const dx=other.at[0]-origin[0],dy=other.at[1]-origin[1],d=Math.hypot(dx,dy);
        if(d<10||d>(kind==="tower"?155:65))continue;
        const score=d+.55*(dx*sight.x+dy*sight.y);
        if(score>best){best=score;far=other.at;}
      }
      const lead=kind==="tower"?.36:.20;
      mount.aim.set(origin[0]+lead*(far[0]-origin[0]),.65,-origin[1]-lead*(far[1]-origin[1]));
      chosen.push(mount);mount.label=(kind==="tower"?"Parkway tower":"Hunter roof")+" "+chosen.length;
      if(chosen.length===2)break;
    }
    mounts.push(...chosen);
  }
  return mounts;
}

export class CurbCamera {
  readonly mounts:Mount[];
  index=-1;
  elapsed=0;
  paused=false;
  private overlay=document.createElement("canvas");
  private fleet=new PassengerFleet(1);
  private person:THREE.Mesh;
  private lastDraw=-1;
  parked:NeighborhoodSpace[]=[];
  private readonly masks:ReturnType<typeof streetCoverage>[];
  constructor(scene:THREE.Scene,host:HTMLElement,site:SiteFixture,spaces:NeighborhoodSpace[],person:THREE.BufferGeometry){
    this.mounts=cameraMounts(site,spaces);
    this.masks=this.mounts.map(m=>streetCoverage(site,m.bay.street));
    this.overlay.className="detector-overlay";this.overlay.hidden=true;host.append(this.overlay);
    this.person=new THREE.Mesh(person,new THREE.MeshStandardMaterial({color:0xbb6147}));this.person.visible=false;
    scene.add(this.person,this.fleet.group);
    const shell=new THREE.MeshStandardMaterial({color:0xe4e6e1}),lens=new THREE.MeshStandardMaterial({color:0x152531});
    for(const mount of this.mounts){
      const head=new THREE.Group();head.position.copy(mount.eye);
      head.lookAt(mount.aim);
      head.add(new THREE.Mesh(new THREE.BoxGeometry(.7,.55,1.1),shell));
      const glass=new THREE.Mesh(new THREE.CylinderGeometry(.21,.21,.12,14).rotateX(Math.PI/2),lens);glass.position.z=.59;head.add(glass);scene.add(head);
      const pole=new THREE.Mesh(new THREE.CylinderGeometry(.09,.12,2.4,8),shell);pole.position.copy(mount.eye);pole.position.y-=1.2;scene.add(pole);
    }
  }
  select(i:number){
    this.index=i;this.elapsed=0;this.paused=false;this.lastDraw=-1;
    this.overlay.hidden=i<0;this.fleet.group.visible=i>=0;this.person.visible=false;
  }
  get bay(){return this.mounts[this.index]?.bay;}
  frame(dt:number,camera:THREE.Camera,cars:Track[],people:Track[]){
    const bay=this.bay;if(!bay)return;
    if(!this.paused)this.elapsed+=dt;
    const phase=this.elapsed%32;
    const dx=Math.cos(bay.heading),dy=Math.sin(bay.heading);
    const displacement=phase<7?0:phase<14?(phase-7)**1.7:phase<19?Infinity:phase<26?-((26-phase)**1.7):0;
    const side=Number.isFinite(displacement)?Math.min(3,Math.abs(displacement)*.4):0;
    const x=bay.at[0]+displacement*dx-side*dy,y=bay.at[1]+displacement*dy+side*dx;
    this.fleet.reset();
    if(Number.isFinite(displacement)){
      const pose=new THREE.Object3D();pose.position.set(x,.22,-y);pose.rotation.y=bay.heading;pose.updateMatrix();
      this.fleet.place(bay.seed+Math.floor((this.elapsed+13)/32),pose.matrix);
    }
    this.fleet.finish();
    this.person.visible=phase<6;
    this.person.position.set(bay.at[0]+dy*(7-phase),.23,-bay.at[1]+dx*(7-phase));
    if(this.elapsed-this.lastDraw<.12&&!this.paused)return;
    this.lastDraw=this.elapsed;
    const canvas=this.overlay,w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h)return;
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    const ctx=canvas.getContext("2d")!;ctx.clearRect(0,0,w,h);
    const mark=(px:number,py:number,heading:number,label:string,ped=false)=>{
      if(!Number.isFinite(px)||Math.hypot(px-bay.at[0],py-bay.at[1])>220)return;
      let l=Infinity,r=-Infinity,top=Infinity,bottom=-Infinity;
      for(const a of [-1,1])for(const b of [-1,1])for(const height of [.22,ped?1.9:1.8]){
        const len=ped?.35:2.25,wid=ped?.35:.98;
        const p=new THREE.Vector3(px+a*len*Math.cos(heading)-b*wid*Math.sin(heading),height,-py-a*len*Math.sin(heading)-b*wid*Math.cos(heading)).project(camera);
        if(p.z>1||p.z< -1)return;
        const u=(1+p.x)*w/2,v=(1-p.y)*h/2;l=Math.min(l,u);r=Math.max(r,u);top=Math.min(top,v);bottom=Math.max(bottom,v);
      }
      if(r<0||l>w||bottom<0||top>h)return;
      ctx.strokeStyle=ctx.fillStyle=ped?"#ff6868":"#54ffac";ctx.lineWidth=1.5;ctx.strokeRect(l,top,r-l,bottom-top);
      ctx.font="bold 11px monospace";ctx.fillText(label,l,Math.max(11,top-3));
    };
    const inside=this.masks[this.index]!;
    for(const s of this.parked)if(s.street===bay.street)mark(s.at[0],s.at[1],s.heading,"");
    for(const c of cars)if(!c.highway&&inside(c.x,c.y))mark(c.x,c.y,c.heading,"V"+c.key);
    for(const p of people)if(inside(p.x,p.y))mark(p.x,p.y,p.heading,"P"+p.key,true);
    mark(x,y,bay.heading,phase<7||phase>=26?"PARKED":"MOVING");
    if(this.person.visible)mark(this.person.position.x,-this.person.position.z,0,"WALKING",true);
  }
  dispose(){this.overlay.remove();}
}
