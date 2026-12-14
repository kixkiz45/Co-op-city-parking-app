import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { seededRandom } from "./textures";

/** Four repeats of the photographed brick tile per axis, with individual rooms lit. */
export function apartmentWindows(seed: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext("2d")!;
  const rand = seededRandom(seed);
  ctx.fillStyle = "#000";
  ctx.fillRect(0,0,1024,1024);
  const lamps = ["#dcc498","#e1d4ba","#c0cddd","#ceae87","#b9c4bf","#d2cabb"];
  for (let floor=0; floor<16; floor++) for (let bay=0; bay<16; bay++) {
    const warmBay = (bay + floor * 3) % 5 === 0;
    if (rand()>(warmBay ? .53 : .31)) continue;
    // The brick photograph has four bays and four floors, inset from each tile edge.
    const x=Math.floor(bay/4)*256 + [14,76,137,199][bay%4]!;
    const y=Math.floor(floor/4)*256 + [21,84,147,210][floor%4]!;
    ctx.fillStyle=warmBay ? "#f4cd99" : lamps[Math.floor(rand()*lamps.length)]!;
    ctx.globalAlpha=.32+.64*rand();
    ctx.fillRect(x,y,42,32);
    ctx.globalAlpha=1;
    ctx.fillStyle="#0c1014";
    ctx.fillRect(x+20,y,2,32);
    if (rand()<.48) {
      ctx.fillStyle="rgba(10,15,20,.72)";
      ctx.fillRect(x,y,42,5+rand()*18);
    }
  }
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.repeat.set(1/52,-1/48);
  return texture;
}

/** Three batched draws per traffic stream: front lamps, tail lamps and soft road beams. */
export class DrivingLights {
  readonly group=new THREE.Group();
  private readonly front: THREE.InstancedMesh;
  private readonly rear: THREE.InstancedMesh;
  private readonly road: THREE.InstancedMesh;
  private readonly matrix=new THREE.Matrix4();
  private readonly offset=new THREE.Matrix4();
  count=0;

  constructor(capacity:number) {
    const lamps=mergeGeometries([-.68,.68].map(z=>new THREE.SphereGeometry(1,8,5).scale(.095,.10,.19).translate(0,.74,z)));
    const mesh=(g:THREE.BufferGeometry,material:THREE.Material)=>{
      const m=new THREE.InstancedMesh(g,material,capacity);
      m.count=0;m.frustumCulled=false;m.raycast=()=>{};m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(m);return m;
    };
    this.front=mesh(lamps,new THREE.MeshBasicMaterial({color:0xfff3db,toneMapped:false}));
    this.rear=mesh(lamps,new THREE.MeshBasicMaterial({color:0xfe4031,toneMapped:false}));
    const canvas=document.createElement("canvas");canvas.width=128;canvas.height=64;
    const ctx=canvas.getContext("2d")!, pixels=ctx.createImageData(128,64);
    for(let x=0;x<128;x++)for(let y=0;y<64;y++){
      const t=x/127,z=(y-31.5)/8,spread=.22+t*1.45;
      const strength=Math.exp(-((Math.abs(z)-(.68+.38*t))**2)/(2*spread*spread));
      const i=4*(128*y+x);pixels.data.set([255,241,207,Math.round(140*strength*(1-t)**1.5*Math.min(t*20,1))],i);
    }
    ctx.putImageData(pixels,0,0);
    const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;
    this.road=mesh(new THREE.PlaneGeometry(11,8).rotateX(-Math.PI/2).translate(5.5,.08,0),
      new THREE.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false}));
  }
  place(pose:THREE.Matrix4,length:number) {
    if (!this.group.visible) return;
    this.matrix.multiplyMatrices(pose,this.offset.makeTranslation(length/2,0,0));
    this.front.setMatrixAt(this.count,this.matrix);this.road.setMatrixAt(this.count,this.matrix);
    this.matrix.multiplyMatrices(pose,this.offset.makeTranslation(-length/2,0,0));
    this.rear.setMatrixAt(this.count++,this.matrix);
  }
  finish() {
    for(const mesh of [this.front,this.rear,this.road]){mesh.count=this.count;mesh.instanceMatrix.needsUpdate=true;}
  }
}
