import * as THREE from "three";
import type { Vec2 } from "../domain/geometry";
import type { SiteFixture } from "../contract/types";
import { flatPolygon } from "./models";

// The two ends of the movable span on the mapped Northeast Corridor.
export const crossing: Vec2 = [(413.56+435.73)/2,(-165.48-139.97)/2];
export function railHeight(x:number) {
  return 6 * THREE.MathUtils.clamp((x-142)/(324-142),0,1);
}

export function riverSurface() {
  const size = 128, data = new Uint8Array(size*size*4);
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    const a=x*2*Math.PI/size,b=y*2*Math.PI/size, i=4*(y*size+x);
    data[i]=128+32*Math.cos(2*a+7*b+Math.sin(2*b))+16*Math.cos(3*a-13*b);
    data[i+1]=128+28*Math.sin(3*a+9*b)+12*Math.sin(5*a+16*b);
    data[i+2]=249;data[i+3]=255;
  }
  const normal=new THREE.DataTexture(data,size,size);
  normal.wrapS=normal.wrapT=THREE.RepeatWrapping;
  normal.magFilter=THREE.LinearFilter;normal.minFilter=THREE.LinearMipMapLinearFilter;
  normal.generateMipmaps=true;normal.repeat.set(0.06,0.06);normal.needsUpdate=true;
  return new THREE.MeshPhysicalMaterial({color:0x427a80,roughness:0.27,metalness:0.18,
    clearcoat:0.65,clearcoatRoughness:0.24,normalMap:normal,normalScale:new THREE.Vector2(.42,.42)});
}

/** Fill from the mapped western shoreline to the channel; leave the mapped island above water. */
export function addWaterfront(scene:THREE.Scene,site:SiteFixture,water:THREE.Material) {
  const shore=site.waterways?.find(w=>w.kind==="shore" && w.line.length>25);
  const river=site.waterways?.find(w=>w.kind==="river");
  if(!shore || !river)return [];
  const bank=shore.line.filter(p=>p[1]>=-430 && p[1]<=510);
  const edge:Vec2[]=bank.map(([_,y])=>{
    const i=river.line.findIndex((p,i)=>i>0 && p[1]<=y && river.line[i-1]![1]>=y);
    if(i<1)return [crossing[0]+90,y];
    const a=river.line[i-1]!,b=river.line[i]!;
    return [a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+30,y];
  });
  const footprint=[...bank,...edge.reverse()];
  const mesh=new THREE.Mesh(flatPolygon(footprint,0.03),water);
  mesh.renderOrder=-2;scene.add(mesh);
  const island=site.waterways?.find(w=>w.kind==="shore" && w.line[0]?.[0]===w.line[w.line.length-1]?.[0]);
  if(island) scene.add(new THREE.Mesh(flatPolygon(island.line,0.12),new THREE.MeshStandardMaterial({color:0x61754a})));
  return footprint;
}

export function addRailBridge(scene:THREE.Scene,site:SiteFixture) {
  const girder=new THREE.MeshStandardMaterial({color:0x48534e,roughness:0.66,metalness:0.5});
  const pier=new THREE.MeshStandardMaterial({color:0x908779,roughness:0.97});
  for(const rail of site.rails??[]) {
    if(rail.line.length!==2)continue;
    const [a,b]=rail.line as [Vec2,Vec2];
    const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
    const span=new THREE.Group();
    span.position.set((a[0]+b[0])/2,0,-(a[1]+b[1])/2);
    span.rotation.y=Math.atan2(b[1]-a[1],b[0]-a[0]);
    const part=(l:number,h:number,w:number,x:number,y:number,z:number,mat:THREE.Material)=>{
      const mesh=new THREE.Mesh(new THREE.BoxGeometry(l,h,w),mat);
      mesh.position.set(x,y,z);mesh.castShadow=mesh.receiveShadow=true;span.add(mesh);return mesh;
    };
    part(len,1.1,4.4,0,5.61,0,girder);
    const bays=Math.ceil(len/26);
    for(let j=0;j<bays;j++)part(2.4,5.2,4.3,(j/bays-.5)*len,2.6,0,pier);
    if(len<42) for(const side of [-2.05,2.05]) {
      part(len,0.32,.3,0,10,side,girder);
      for(let j=0;j<6;j++) {
        const dx=len/6;
        part(Math.hypot(dx,3.8),.24,.24,(j+.5)*dx-len/2,8.1,side,girder).rotation.z=(j%2?1:-1)*Math.atan2(3.8,dx);
      }
    }
    scene.add(span);
  }
}
