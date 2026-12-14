import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Vec2 } from "../domain/geometry";
import { noiseTexture } from "./textures";
import { flatPolygon } from "./models";

// Play surface digitized in the local metre frame from Esri World Imagery.
// The roof shadows hide individual apparatus. Equipment is representative.
export const playBoundary: Vec2[] = [
  [-102.7,-210.3],[-83.5,-219.4],[-85.9,-225.2],[-78.7,-229.2],
  [-81,-237.4],[-106.7,-229.7],[-109.8,-225.9],[-108.6,-219.5],
];

export function addCourtyardPlayground(scene: THREE.Scene) {
  const rubber = noiseTexture(57,"#af7767",.13,128,1);
  rubber.wrapS = rubber.wrapT = THREE.RepeatWrapping;
  rubber.repeat.set(.6,.6);
  const surface = new THREE.Mesh(flatPolygon(playBoundary,.11),
    new THREE.MeshStandardMaterial({map:rubber,roughness:.97}));
  surface.receiveShadow = true;
  scene.add(surface);
  const group = new THREE.Group();
  group.position.set(-96,.12,224);
  group.rotation.y = -.42;
  scene.add(group);
  const pieces = new Map<number, THREE.BufferGeometry[]>();
  const steel=0x57676d, coral=0xc45d43, ochre=0xe4aa4b, teal=0x237e83;
  function part(color:number,g:THREE.BufferGeometry) {
    const batch=pieces.get(color) ?? [];
    batch.push(g.index ? g.toNonIndexed() : g);
    pieces.set(color,batch);
  }
  function box(color:number,x:number,y:number,z:number,w:number,h:number,d:number) {
    part(color,new THREE.BoxGeometry(w,h,d).translate(x,y,z));
  }
  type Point=[number,number,number];
  function bar(a:Point,b:Point,r:number,color=steel) {
    const start=new THREE.Vector3(...a), end=new THREE.Vector3(...b);
    const axis=end.clone().sub(start);
    const middle=start.clone().lerp(end,.5);
    part(color,new THREE.CylinderGeometry(r,r,axis.length(),8)
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),axis.normalize()))
      .translate(middle.x,middle.y,middle.z));
  }
  // Contrasting fall zones make the equipment legible from the neighborhood camera.
  box(0xb58861,-2.3,.016,-2,13.6,.03,7.2);
  box(0x84655f,6,.016,2.35,7,.03,4.6);
  // A chalk hopscotch court marks the flat rubber play surface.
  for(let i=0;i<7;i++){
    const z=-4+i*.85;
    for(const x of (i%2 ? [-8.5,-7.7] : [-8.1])){
      box(0xffe7bb,x,.035,z,.8,.02,.055);
      for(const dx of [-.38,.38])box(0xffe7bb,x+dx,.035,z+.4,.05,.02,.8);
      box(0xffe7bb,x,.035,z+.79,.8,.02,.055);
    }
  }
  for(const x of [-5,-1]){
    box(ochre,x,1.42,-2,1.9,.15,1.9);
    for(const dx of [-.85,.85])for(const dz of [-.85,.85])bar([x+dx,0,-2+dz],[x+dx,3.15,-2+dz],.07,teal);
    part(coral,new THREE.ConeGeometry(1.65,.85,4).rotateY(Math.PI/4).translate(x,3.45,-2));
  }
  box(ochre,-3,1.42,-2,2.2,.14,1.05);
  for(const z of [-2.52,-1.48]){
    bar([-4.15,2.14,z],[-1.85,2.14,z],.055,teal);
    for(let x=-4;x<-1.85;x+=.32)bar([x,1.43,z],[x,2.14,z],.03,teal);
  }
  // A curved chute with raised edges and a nearly horizontal runout.
  const slide=new THREE.CatmullRomCurve3([[0,1.45,-2],[.65,1.31,-2],[1.7,.56,-1.9],[2.6,.23,-1.7],[3.1,.22,-1.5]].map(p=>new THREE.Vector3(...p as Point)));
  const verts:number[]=[];
  const sections=slide.getPoints(20).map(p=>[[-.45,.2],[-.33,0],[.33,0],[.45,.2]].map(([z,h])=>[p.x,p.y+h!,p.z+z!]));
  for(let i=1;i<sections.length;i++)for(let j=0;j<3;j++){
    const a=sections[i-1]!,b=sections[i]!;
    for(const v of [a[j]!,b[j]!,b[j+1]!,a[j]!,b[j+1]!,a[j+1]!])verts.push(...v);
  }
  const chute=new THREE.BufferGeometry();chute.setAttribute("position",new THREE.Float32BufferAttribute(verts,3));chute.computeVertexNormals();chute.setAttribute("uv",new THREE.Float32BufferAttribute(new Float32Array(verts.length/3*2),2));part(ochre,chute);
  for(const z of [-2.4,-1.6])bar([-7.2,.05,z],[-5.9,1.46,z],.06,teal);
  for(let i=0;i<6;i++)box(ochre,-7.15+i*.23,.15+i*.245,-2,.29,.10,.9);
  for(const x of [3.5,8.5])for(const z of [1,3.8])bar([x,0,z],[x,2.8,2.4],.085,teal);
  bar([3.3,2.8,2.4],[8.7,2.8,2.4],.095,ochre);
  for(const x of [4.9,7.1]){
    for(const dx of [-.29,.29])bar([x+dx,2.74,2.4],[x+dx,.56,2.4],.018);
    box(0x263237,x,.54,2.4,.69,.09,.34);
  }
  for(const x of [-5,0]){
    box(0x966b4e,x,.49,5.8,2.1,.13,.54);box(0x966b4e,x,.83,6.03,2.1,.48,.1);
    for(const dx of [-.8,.8])box(steel,x+dx,.23,5.8,.1,.46,.4);
  }
  for(const [color,geometries] of pieces){
    const m=new THREE.Mesh(mergeGeometries(geometries),new THREE.MeshStandardMaterial({color,roughness:.72,side:THREE.DoubleSide}));
    m.castShadow=m.receiveShadow=true;group.add(m);
  }
}
