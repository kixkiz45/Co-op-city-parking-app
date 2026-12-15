import * as THREE from "three";
import {mergeGeometries} from "three/examples/jsm/utils/BufferGeometryUtils.js";

// Approximate Section 5 to Bay Plaza crossing, tied to the modeled cycleway near Bartow.
export function mallBridge(){
  const group=new THREE.Group();
  group.position.set(97,0,-402);
  group.rotation.y=-.65;
  const steel:THREE.BufferGeometry[]=[],concrete:THREE.BufferGeometry[]=[];
  function beam(parts:THREE.BufferGeometry[],a:number[],b:number[],width:number,height:number){
    const start=new THREE.Vector3().fromArray(a),end=new THREE.Vector3().fromArray(b);
    const span=end.clone().sub(start);
    const box=new THREE.BoxGeometry(span.length(),height,width);
    box.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1,0,0),span.normalize()));
    const center=start.lerp(end,.5);
    parts.push(box.translate(center.x,center.y,center.z));
  }
  function deck(x:number,y:number,end:number,rise:number,z:number){
    beam(concrete,[x,y,z],[end,rise,z],4.4,.44);
    for(const side of [-2.05,2.05]){
      for(const h of [.35,1,1.75])beam(steel,[x,y+h,z+side],[end,rise+h,z+side],.11,.12);
      for(let t=0;t<1;t+=.04){
        const u=x+(end-x)*t,v=y+(rise-y)*t;
        beam(steel,[u,v,z+side],[u,v+1.76,z+side],.095,.095);
      }
    }
  }
  deck(-34,7.6,34,7.6,0);
  for(const side of [-1,1]){
    deck(side*34,7.6,side*90,3.8,0);
    deck(side*90,3.8,side*34,.05,side*5);
    beam(concrete,[side*34,.05,side*5],[side*28,.05,side*5],4.4,.25);
    beam(concrete,[side*90,3.8,-2.2*side],[side*90,3.8,7.2*side],4.5,.45);
    for(const x of [34,62,90]){
      const h=7.6-(x-34)*3.8/56;
      beam(concrete,[side*x,0,0],[side*x,h,0],1.7,1.7);
      if(x>34)beam(concrete,[side*x,0,side*5],[side*x,7.6-h,side*5],1.2,1.2);
    }
    for(let x=-34;x<34;x+=4){
      const height=(u:number)=>9.4+3.6*(1-(u/34)**2);
      beam(steel,[x,height(x),side*2.1],[x+4,height(x+4),side*2.1],.28,.38);
      beam(steel,[x,7.7,side*2.1],[x+4,height(x+4),side*2.1],.13,.16);
    }
  }
  for(const [parts,color] of [[steel,0x376173],[concrete,0xc5c4ba]] as const){
    const mesh=new THREE.Mesh(mergeGeometries(parts),new THREE.MeshStandardMaterial({color}));
    mesh.castShadow=mesh.receiveShadow=true;
    group.add(mesh);
    parts.forEach(g=>g.dispose());
  }
  return group;
}
