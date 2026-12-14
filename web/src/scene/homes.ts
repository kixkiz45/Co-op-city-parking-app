import * as THREE from "three";
import type { SiteFixture } from "../contract/types";
import type { Vec2 } from "../domain/geometry";

type Building = SiteFixture["buildings"][number];

/** Compact residential footprints in the two southern clusters. The source labels them "low". */
export function isOutskirtsHome(b: Building) {
  if (b.residential) return true;
  if (b.name || b.kind !== "low" || b.building_id || b.height_m < 5 || b.height_m > 12) return false;
  const xs = b.footprint.map(p => p[0]), ys = b.footprint.map(p => p[1]);
  return Math.max(...ys) < -210 && Math.min(...xs) > -310 && Math.max(...xs) < 65 &&
    Math.max(...xs)-Math.min(...xs) < 23 && Math.max(...ys)-Math.min(...ys) < 23;
}

/** Keep the mapped outline, with a continuous pitched roof over its wings and recesses. */
export function homeGeometry(b: Building) {
  const ring = b.footprint;
  let longest = 0, dx = 1, dy = 0;
  for (let i=0; i<ring.length; i++) {
    const a=ring[i]!, c=ring[(i+1)%ring.length]!;
    const length=Math.hypot(c[0]-a[0],c[1]-a[1]);
    if (length>longest) { longest=length; dx=(c[0]-a[0])/length; dy=(c[1]-a[1])/length; }
  }
  const side = (p:Vec2) => -dy*p[0]+dx*p[1];
  const distances=ring.map(side);
  const low=Math.min(...distances), high=Math.max(...distances), ridge=(low+high)/2;
  const rise=Math.min(2.3,(high-low)*0.24);
  const eaves=b.height_m-rise;
  const height=(p:Vec2)=>b.height_m-Math.abs(side(p)-ridge)*2*rise/(high-low);
  const pos:number[]=[], uv:number[]=[];
  function vertex(p:Vec2,h:number,u:number,v:number) {pos.push(p[0],h,-p[1]);uv.push(u,v);}
  for (let i=0;i<ring.length;i++) {
    const a=ring[i]!, c=ring[(i+1)%ring.length]!;
    const span=Math.hypot(c[0]-a[0],c[1]-a[1]);
    const repeats=Math.max(1,Math.round(span/8));
    const left=span<4 ? 0.92 : 0, right=span<4 ? 0.99 : repeats;
    vertex(a,0,left,0);vertex(c,0,right,0);vertex(c,eaves,right,1);
    vertex(a,0,left,0);vertex(c,eaves,right,1);vertex(a,eaves,left,1);
  }
  const walls=pos.length/3;
  // Split each roof triangle at the ridge so concave footprints remain watertight.
  const faces=THREE.ShapeUtils.triangulateShape(ring.map(([x,y])=>new THREE.Vector2(x,y)),[]);
  for (const face of faces) for (const sign of [-1,1]) {
    const poly:Vec2[]=[];
    for (let i=0;i<3;i++) {
      const a=ring[face[i]!]!, c=ring[face[(i+1)%3]!]!;
      const da=(side(a)-ridge)*sign, dc=(side(c)-ridge)*sign;
      if (da>=0) poly.push(a);
      if (da*dc<0) {const t=da/(da-dc);poly.push([a[0]+t*(c[0]-a[0]),a[1]+t*(c[1]-a[1])]);}
    }
    for(let k=1;k+1<poly.length;k++) for(const p of [poly[0]!,poly[k]!,poly[k+1]!]) vertex(p,height(p),p[0]/3,p[1]/3);
  }
  for(let i=0;i<ring.length;i++) {
    const a=ring[i]!,c=ring[(i+1)%ring.length]!, edge:Vec2[]=[a];
    const da=side(a)-ridge,dc=side(c)-ridge;
    if(da*dc<0){const t=da/(da-dc);edge.push([a[0]+t*(c[0]-a[0]),a[1]+t*(c[1]-a[1])]);}
    edge.push(c);
    for(let k=1;k<edge.length;k++){
      const l=edge[k-1]!,r=edge[k]!;
      vertex(l,eaves,0,0);vertex(r,eaves,1,0);vertex(r,height(r),1,1);
      vertex(l,eaves,0,0);vertex(r,height(r),1,1);vertex(l,height(l),0,1);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  g.addGroup(0,walls,0);g.addGroup(walls,pos.length/3-walls,1);
  g.computeVertexNormals();
  return g;
}

/** Use the house's existing photographed windows and door on alternate clapboard finishes. */
export function sidingMaterials(brick: THREE.MeshStandardMaterial) {
  const colors=["#c3bba9","#a5afa9","#c4c8c4","#a1acb1"];
  const panels=colors.map(color=>{
    const canvas=document.createElement("canvas");canvas.width=canvas.height=512;
    const c=canvas.getContext("2d")!;
    c.fillStyle=color;c.fillRect(0,0,512,512);
    for(let y=0;y<512;y+=11){
      c.fillStyle="rgba(0,0,0,.20)";c.fillRect(0,y,512,2);
      c.fillStyle="rgba(255,255,255,.25)";c.fillRect(0,y+2,512,1);
    }
    const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
    map.wrapS=THREE.RepeatWrapping;map.anisotropy=8;
    return {c,map,material:new THREE.MeshStandardMaterial({map,side:THREE.DoubleSide,roughness:.9})};
  });
  const photo=new Image();
  photo.onload=()=>{
    for(const {c,map} of panels){
      for(const [x,y,w,h] of [[40,29,109,108],[208,29,108,108],[37,178,97,182],[197,188,118,115]] as const){
        c.drawImage(photo,x/360*photo.width,y/360*photo.height,w/360*photo.width,h/360*photo.height,
          x/360*512,y/360*512,w/360*512,h/360*512);
      }
      map.needsUpdate=true;
    }
  };
  photo.src=import.meta.env.BASE_URL+"neighborhood/home.webp";
  return [brick,...panels.map(p=>p.material)];
}
