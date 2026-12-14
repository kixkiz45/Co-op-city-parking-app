import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { labelSprite } from "./textures";
import type { Vec2 } from "../domain/geometry";

// Local metres registered against the school footprint in the regional aerial image.
const local = (u:number,v:number):Vec2 => [-190+u/3.7,5-v/3.7];
const origin=local(544,257);
const angle=Math.atan2(82,169);
const cs=Math.cos(angle),sn=Math.sin(angle);
export function yardPoint(x:number,z:number):Vec2 {
  return [origin[0]+cs*x-sn*z,origin[1]-sn*x-cs*z];
}
export const yardBoundary:Vec2[]=[[0,0],[51,0],[51,36],[35,36],[35,64],[0,64]].map(p=>yardPoint(p[0]!,p[1]!));

export function schoolyard(scene:THREE.Scene) {
  const yard=new THREE.Group();
  yard.position.set(origin[0],.14,-origin[1]);yard.rotation.y=-angle;scene.add(yard);
  const canvas=document.createElement("canvas"); canvas.width=816;canvas.height=1024;
  const ctx=canvas.getContext("2d")!;ctx.scale(16,16);
  ctx.fillStyle="#626361";ctx.fillRect(0,0,51,64);
  ctx.clearRect(35,36,16,28);
  ctx.fillStyle="#89957a";ctx.beginPath();ctx.roundRect(3,12,25,43,6);ctx.fill();
  ctx.strokeStyle="#d3d7ce";ctx.lineWidth=.18;
  for(const inset of [0,.6,1.2]){ctx.beginPath();ctx.roundRect(2+inset,11+inset,27-2*inset,45-2*inset,6);ctx.stroke();}
  ctx.fillStyle="#738991";ctx.fillRect(10,21,10,21);ctx.strokeRect(10,21,10,21);
  for(const y of [24,31.5,39]){ctx.beginPath();ctx.moveTo(10,y);ctx.lineTo(20,y);ctx.stroke();}
  ctx.beginPath();ctx.moveTo(15,24);ctx.lineTo(15,39);ctx.stroke();
  ctx.fillStyle="#be7e73";ctx.fillRect(25,2,24,9);ctx.fillRect(40,10,9,19);
  for(let i=0;i<40;i++){const x=26+(i*7%22),z=3+(i*3%7);ctx.fillStyle=i%2?"#74959e":"#dbac85";ctx.beginPath();ctx.arc(x,z,.75,0,Math.PI*2);ctx.fill();}
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=8;
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(51,64).rotateX(-Math.PI/2),
    new THREE.MeshStandardMaterial({map:texture,alphaTest:.5,roughness:.95}));
  ground.position.set(25.5,0,32);ground.receiveShadow=true;yard.add(ground);
  const parts=new Map<number,THREE.BufferGeometry[]>();
  function box(x:number,y:number,z:number,w:number,h:number,d:number,color:number,tilt=0){
    const pieces=parts.get(color)??[];pieces.push(new THREE.BoxGeometry(w,h,d).rotateZ(tilt).translate(x,y,z));parts.set(color,pieces);
  }
  for(const [x,z] of [[31,6],[43,7],[44,21]] as const){
    box(x,1.4,z,2.3,.23,2.1,0xb97f41);
    for(const dx of [-1,1])for(const dz of [-.9,.9])box(x+dx,1.55,z+dz,.16,3.1,.16,0x356e75);
    box(x,3.18,z,2.7,.3,2.5,0xc35839);box(x+2.35,.76,z,3.3,.15,.94,0xd6a13c,-.43);
    for(let i=0;i<5;i++)box(x-1.25,.24+i*.25,z, .22,.1,1,0x415c64);
  }
  for(let x=0;x<=50;x+=2.5)if(x<=20||x>=25)box(x,.95,0,.065,1.9,.065,0x505b56);
  // Leave a pedestrian opening in the schoolyard fence, with two gates swung inward.
  for(const [x,width] of [[10,20],[37.5,25]] as const) {
    for(const h of [.32,1.75])box(x,h,0,width,.065,.065,0x505b56);
    for(let j=x-width/2+.3;j<x+width/2;j+=.42)box(j,.98,0,.04,1.55,.04,0x56635d);
  }
  for(const x of [20,25]){
    for(const h of [.3,1.75])box(x,h,1.1,.08,.08,2.2,0x414c46);
    for(let z=.25;z<2.2;z+=.36)box(x,.99,z,.05,1.5,.05,0x56635d);
  }
  for(let z=0;z<36;z+=2.5)box(50,.95,z,.065,1.9,.065,0x505b56);
  box(50,1.75,18,.06,.06,36,0x505b56);
  for(const z of [17,23,30]){box(33,.55,z,1,.14,3,0x896b4c);box(33.45,.93,z,.12,.72,3,0x896b4c);}
  for(const [color,pieces] of parts){const m=new THREE.Mesh(mergeGeometries(pieces),new THREE.MeshStandardMaterial({color,roughness:.83}));m.castShadow=m.receiveShadow=true;yard.add(m);}
  const label=labelSprite("P.S. 160 schoolyard","#fff","rgba(39,61,56,.9)",3.2);label.position.set(29,4,17);yard.add(label);
}
