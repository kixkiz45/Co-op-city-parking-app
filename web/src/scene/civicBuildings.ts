import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Vec2 } from "../domain/geometry";
import { distToLine, extrudeFootprint, pointInRing } from "./models";

// The mounting platform, including its corners, must clear the roof perimeter.
export function roofPads(ring:Vec2[], radius:number, count:number):Vec2[] {
  const xs=ring.map(p=>p[0]), ys=ring.map(p=>p[1]);
  const boundary=[...ring,ring[0]!];
  const sites:{at:Vec2;clearance:number}[]=[];
  for(let x=Math.min(...xs)+radius;x<=Math.max(...xs)-radius;x+=2){
    for(let y=Math.min(...ys)+radius;y<=Math.max(...ys)-radius;y+=2){
      if(!pointInRing(x,y,ring))continue;
      const clearance=distToLine(x,y,boundary);
      if(clearance>=radius)sites.push({at:[x,y],clearance});
    }
  }
  const pads:Vec2[]=[];
  for(const {at} of sites.sort((a,b)=>b.clearance-a.clearance)){
    if(pads.every(p=>Math.hypot(p[0]-at[0],p[1]-at[1])>=2*radius+1))pads.push(at);
    if(pads.length===count)break;
  }
  return pads;
}

// Batch the small architectural pieces by finish so mullions and coping do not
// each require a separate draw call. Local z runs toward the back of the school.
function architecture(scene:THREE.Scene,x:number,z:number,angle:number){
  const group=new THREE.Group();group.position.set(x,0,z);group.rotation.y=angle;scene.add(group);
  const parts=new Map<number,THREE.BufferGeometry[]>();
  function add(geometry:THREE.BufferGeometry,color:number){
    const list=parts.get(color)??[];list.push(geometry);parts.set(color,list);
  }
  function box(x:number,y:number,z:number,w:number,h:number,d:number,color:number,tilt=0){
    add(new THREE.BoxGeometry(w,h,d).rotateX(tilt).translate(x,y,z),color);
  }
  function finish(){
    for(const [color,geometries] of parts){
      const merged=mergeGeometries(geometries);
      const mesh=new THREE.Mesh(merged,new THREE.MeshStandardMaterial({color,roughness:.77}));
      mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);
      geometries.forEach(g=>g.dispose());
    }
  }
  return {box,add,finish,group};
}

const limestone=0xd6d0c1,metal=0x495458,glass=0x36505b;
export const schoolFlagPosition = new THREE.Vector3(-90.8,.12,33.3);

// Campus-side sidewalk of Hutchinson River Parkway East, across from the angled bays.
export const schoolGatePosition=new THREE.Vector3(-147.95,0,66.21);
export function schoolGate(scene:THREE.Scene){
  const {box,finish}=architecture(scene,schoolGatePosition.x,schoolGatePosition.z,Math.atan2(84.23,56.96));
  box(0,.095,7.4,3.9,.19,15.6,0xbab6aa);
  for(const side of [-1,1]){
    const hinge=side*2.05;
    box(hinge,1.18,0,.38,2.36,.38,0x8c7061);
    box(hinge,2.4,0,.5,.1,.5,limestone);
    for(const h of [.35,1.88]){
      box(side*6.1,h,0,8,.075,.085,metal);
      box(hinge,h,1,.08,.075,2,metal);
    }
    for(let i=1;i<=30;i++)box(side*(2.15+i*.26),1.1,0,.045,1.72,.06,metal);
    for(let i=1;i<8;i++)box(hinge,1.1,i*.25,.05,1.72,.05,metal);
  }
  finish();
}

export function schoolEntrance(scene:THREE.Scene,roof:number){
  const {box,finish}=architecture(scene,-109.26,28.09,-.509);
  // The campus front follows Einstein Loop South. The flag and glazed lobby stand on the apron.
  box(16,.13,-2.4,24,.26,5,0xb8b4a9);
  box(16,1.88,-.16,11,3.5,.4,glass);
  for(const x of [10.5,12.65,14.85,17.15,19.35,21.5])box(x,1.86,-.39,.11,3.48,.1,limestone);
  box(16,2.68,-.41,11,.12,.1,limestone);
  box(16,3.98,-1.58,13,.34,3.8,limestone);
  for(const x of [10.1,21.9])box(x,2,-3.1,.25,3.78,.25,metal);
  for(const x of [14.4,15.25,16.8,17.65])box(x,1.15,-.46,.07,.48,.11,limestone);
  // Raised membrane roof sections over the two wings and the street-facing lobby.
  for(const [x,z,w,d] of [[13,44,17,45],[64,44,18,35],[17,6,32,10]]){
    box(x!,roof+.21,z!,w!,.42,d!,0xaba99b);
    for(const side of [-1,1]){
      box(x!+side*w!/2,roof+.56,z!,.23,.35,d!+.23,limestone);
      box(x!,roof+.56,z!+side*d!/2,w!,.35,.23,limestone);
    }
  }
  finish();
}

export function churchExterior(scene:THREE.Scene,footprint:Vec2[],height:number){
  const membrane=0xd9d9d0;
  const tile=document.createElement("canvas");tile.width=256;tile.height=128;
  const ctx=tile.getContext("2d")!;
  ctx.fillStyle="#b8a696";ctx.fillRect(0,0,256,128);
  const clay=["#997961","#a58269","#9e7a62","#ad8b70","#987660"];
  for(let row=0;row<8;row++)for(let col=-1;col<8;col++){
    ctx.fillStyle=clay[Math.abs(row*3+col*7)%clay.length]!;
    ctx.fillRect(col*32+(row%2)*16,row*16,31,15);
  }
  const brick=new THREE.CanvasTexture(tile);brick.colorSpace=THREE.SRGBColorSpace;
  brick.wrapS=brick.wrapT=THREE.RepeatWrapping;brick.repeat.set(.53,.98);brick.anisotropy=8;
  const base=new THREE.Mesh(extrudeFootprint(footprint,5.65),[
    new THREE.MeshStandardMaterial({color:membrane}),
    new THREE.MeshStandardMaterial({map:brick,roughness:.93}),
  ]);
  base.castShadow=base.receiveShadow=true;scene.add(base);
  const {box,add,finish,group}=architecture(scene,-272,285,.407);
  // The orthophoto shows a raised square sanctuary, a lower west wing and a small faceted roof.
  box(4,(height+5.65)/2,-2,16.4,height-5.65,15,limestone);
  box(4,height+.1,-2,16.8,.2,15.4,membrane);
  for(const side of [-1,1]){
    box(4+side*8.25,height+.3,-2,.24,.4,15.4,limestone);
    box(4,height+.3,-2+side*7.55,16.6,.4,.24,limestone);
  }
  add(new THREE.ConeGeometry(4.1,2.6,4).rotateY(Math.PI/4).translate(2.3,6.95,-12.3),0x7c8886);
  box(16.87,2.04,-2.3,.18,3.2,6.8,glass);
  for(const z of [-5.6,-3.4,-1.2,1])box(17,2.04,z,.12,3.2,.12,limestone);
  box(18.05,3.92,-2.3,2.9,.22,7.4,membrane);
  box(18.1,.36,-2.3,2.8,.72,7.4,limestone);
  box(18.1,.34,5.4,2.25,.18,8.4,limestone,.076);
  for(const x of [17.05,19.15]){
    box(x,1.35,5.4,.075,.075,8.43,metal,.076);
    for(const z of [1.65,5.4,9.15])box(x,.85-(z-5.4)*.076,z,.07,1,.07,metal);
  }
  for(const x of [-25,-21,-17,-13,-9])box(x,2.75,14.36,2.2,1.75,.14,glass);
  // Boller-facing elevation. The cross, transoms and sign sit on the wall planes.
  box(12.27,7.56,-2,.13,1.25,12,glass);
  for(let z=-8;z<=4;z+=1.5)box(12.36,7.56,z,.12,1.3,.11,limestone);
  box(16.99,2.9,3.25,.14,2.5,.18,metal);
  box(17.01,3.4,3.25,.14,.18,1.45,metal);
  for(const z of [-5.55,-3.35,-1.15,1.05]){
    box(17.05,2.95,z+.98,.08,.07,1.96,limestone);
    box(17.05,1.52,z+.78,.11,.47,.06,limestone);
  }
  const plaque=document.createElement("canvas");plaque.width=1024;plaque.height=128;
  const lettering=plaque.getContext("2d")!;
  lettering.fillStyle="#38453e";lettering.fillRect(0,0,1024,128);
  lettering.fillStyle="#f1ead9";lettering.textAlign="center";lettering.font="bold 46px Georgia";
  lettering.fillText("United Methodist Church",512,56);
  lettering.font="32px Georgia";lettering.fillText("of Co-op City",512,102);
  const enamel=new THREE.CanvasTexture(plaque);enamel.colorSpace=THREE.SRGBColorSpace;enamel.anisotropy=8;
  const sign=new THREE.Mesh(new THREE.PlaneGeometry(6,.75),new THREE.MeshStandardMaterial({map:enamel}));
  sign.rotation.y=Math.PI/2;sign.position.set(16.93,4.83,-2.3);group.add(sign);
  box(13.7,4,-10.24,.18,2.1,.14,metal);
  box(13.7,4.43,-10.25,1.22,.17,.14,metal);
  finish();
}
