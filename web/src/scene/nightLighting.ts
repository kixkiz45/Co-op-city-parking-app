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

/** A single ground-space irradiance map lets the same lamp light asphalt, cars and lower façades. */
export function streetIllumination(scene:THREE.Scene, lamps:THREE.Vector3[]){
  const bounds=new THREE.Box3().setFromPoints(lamps).expandByScalar(45);
  const size=bounds.getSize(new THREE.Vector3());
  const scale=1024/Math.max(size.x,size.z);
  const canvas=document.createElement("canvas");
  canvas.width=Math.ceil(size.x*scale);canvas.height=Math.ceil(size.z*scale);
  const ctx=canvas.getContext("2d")!;
  ctx.fillStyle="#000";ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.globalCompositeOperation="lighter";
  for(const lamp of lamps){
    const x=(lamp.x-bounds.min.x)*scale,y=(lamp.z-bounds.min.z)*scale,radius=32*scale;
    const glow=ctx.createRadialGradient(x,y,0,x,y,radius);
    glow.addColorStop(0,"rgba(255,255,255,.88)");glow.addColorStop(.42,"rgba(255,255,255,.55)");glow.addColorStop(1,"rgba(255,255,255,0)");
    ctx.fillStyle=glow;ctx.fillRect(x-radius,y-radius,2*radius,2*radius);
  }
  const texture=new THREE.CanvasTexture(canvas);
  texture.flipY=false;
  const strength={value:0};
  const uv=new THREE.Vector4(bounds.min.x,bounds.min.z,scale/canvas.width,scale/canvas.height);
  const materials=new Set<THREE.MeshStandardMaterial>();
  scene.traverse(obj=>{
    if(!(obj instanceof THREE.Mesh))return;
    for(const mat of Array.isArray(obj.material)?obj.material:[obj.material])if(mat instanceof THREE.MeshStandardMaterial)materials.add(mat);
  });
  const restore:Array<()=>void>=[];
  for(const mat of materials){
    const original=mat.onBeforeCompile, originalKey=mat.customProgramCacheKey;
    restore.push(()=>{mat.onBeforeCompile=original;mat.customProgramCacheKey=originalKey;mat.needsUpdate=true;});
    const previous=mat.onBeforeCompile.bind(mat);
    const key=mat.customProgramCacheKey();
    mat.customProgramCacheKey=()=>key+"-street-illumination";
    mat.onBeforeCompile=(shader,renderer)=>{
      previous(shader,renderer);
      shader.uniforms.streetField={value:texture};shader.uniforms.streetUV={value:uv};shader.uniforms.streetNight=strength;
      shader.vertexShader="varying vec3 vLampPosition;\n"+shader.vertexShader.replace("#include <project_vertex>",`#include <project_vertex>
        vec4 lampVertex=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          lampVertex=instanceMatrix*lampVertex;
        #endif
        vLampPosition=(modelMatrix*lampVertex).xyz;`);
      shader.fragmentShader="varying vec3 vLampPosition; uniform sampler2D streetField; uniform vec4 streetUV; uniform float streetNight;\n"+shader.fragmentShader.replace("#include <opaque_fragment>",`
        float spill=texture2D(streetField,(vLampPosition.xz-streetUV.xy)*streetUV.zw).r;
        outgoingLight+=diffuseColor.rgb*vec3(1.,.81,.60)*spill*streetNight*(1.-smoothstep(4.,17.,vLampPosition.y));
        #include <opaque_fragment>`);
    };
  }
  return {strength,dispose(){for(const reset of restore)reset();texture.dispose();}};
}
