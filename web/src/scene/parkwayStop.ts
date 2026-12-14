import * as THREE from "three";
import type { SiteFixture } from "../contract/types";
import { frontageHeading } from "../domain/schoolFrontage";

export function addParkwayStop(scene: THREE.Scene, site: SiteFixture) {
  const stop = site.bus_stops.find(s => s.name === "Hutchinson River Parkway & Einstein Loop South" && s.at[1] < 0);
  if (!stop) return;
  const group = new THREE.Group();
  group.position.set(stop.at[0],0,-stop.at[1]);
  group.rotation.y = frontageHeading;
  scene.add(group);
  const mat = (color:number) => new THREE.MeshStandardMaterial({color,roughness:.56});
  const steel=mat(0x56656b), roof=mat(0x71868c), blue=mat(0x20558a);
  const glass=new THREE.MeshStandardMaterial({color:0x95c1c2,transparent:true,opacity:.32,depthWrite:false});
  const box=(x:number,y:number,z:number,w:number,h:number,d:number,m:THREE.Material)=>{
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);
    mesh.position.set(x,y,z);mesh.castShadow=m!==glass;mesh.receiveShadow=true;group.add(mesh);
  };
  box(0,.14,-.8,7,.26,2.8,mat(0xbab8ac));
  box(0,2.65,-.8,4.8,.19,2.0,roof);
  for(const x of [-2.15,2.15]) box(x,1.46,-1.6,.1,2.48,.1,steel);
  box(0,1.54,-1.6,4.25,1.85,.06,glass);
  box(-2.15,1.56,-.95,.06,1.85,1.3,glass);
  box(0,.72,-1.12,3.2,.12,.49,steel);
  for(const x of [-1.15,1.15]) box(x,.48,-1.1,.12,.46,.35,steel);
  box(3,1.64,.1,.09,2.85,.09,steel);
  box(3,2.75,.1,.62,.75,.08,blue);
  box(3,2.82,.15,.39,.22,.03,mat(0xffffff));
}
