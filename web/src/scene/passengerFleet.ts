import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { PAINT } from "./models";

// Length, width, sill, belt, roof, rear glass foot, roof limits, windscreen foot.
// The wagon carries its roof to the tail. The fastback drops it almost to the deck.
const profiles = {
  fastback: [4.68,1.85,.32,.95,1.37,-2.00,-.90,.12,1.14],
  hatch:    [3.85,1.73,.30,.93,1.47,-1.74,-1.40,.17,.90],
  wagon:    [4.72,1.84,.32,1.02,1.58,-2.13,-1.83,.22,1.10],
  crossover:[4.51,1.89,.40,1.09,1.73,-2.02,-1.47,.22,1.07],
  pickup:   [4.72,1.90,.43,1.11,1.73,-.64,-.55,.42,1.12],
  minivan:  [4.70,1.88,.31,1.04,1.76,-2.15,-1.94,.35,1.38],
} as const;

function model(type:keyof typeof profiles) {
  const [length,width,sill,belt,roof,back,left,right,front]=profiles[type];
  const half=length/2, w=width/2, axle=length*.306, radius=type==="crossover"||type==="pickup"?.355:.318;
  const paint:THREE.BufferGeometry[]=[],fixed:THREE.BufferGeometry[]=[];
  function part(g:THREE.BufferGeometry,x:number,y:number,z:number,color?:number) {
    const m=g.index?g.toNonIndexed():g;
    m.translate(x,y,z);m.deleteAttribute("uv");
    if(color===undefined){paint.push(m);return;}
    const values=new Float32Array(3*m.getAttribute("position").count);
    const c=new THREE.Color(color);
    for(let i=0;i<values.length;i+=3)c.toArray(values,i);
    m.setAttribute("color",new THREE.BufferAttribute(values,3));fixed.push(m);
  }
  const box=(l:number,h:number,d:number,x:number,y:number,z:number,color?:number)=>
    part(Math.min(l,h,d)<.16 ? new THREE.BoxGeometry(l,h,d) : new RoundedBoxGeometry(l,h,d,1,.06),x,y,z,color);
  // The side stamping includes the two open wheel arches rather than covering the tyres.
  const outline=new THREE.Shape();
  outline.moveTo(-half+.06,sill+.06);
  for(const x of [-axle,axle]){
    outline.lineTo(x-radius-.055,sill);
    outline.absarc(x,radius,radius+.055,Math.PI,0,true);
  }
  outline.lineTo(half-.10,sill+.05);outline.quadraticCurveTo(half+.015,.57,half-.09,belt-.20);
  outline.bezierCurveTo(half-.25,belt-.07,front+.18,belt-.06,front,belt);
  outline.lineTo(back,belt);outline.lineTo(-half+.19,belt-.025);
  outline.quadraticCurveTo(-half-.045,belt-.15,-half+.06,sill+.06);
  const stamping = new THREE.ExtrudeGeometry(outline,{depth:width-.18,steps:4,bevelThickness:.065,bevelSize:.042,bevelSegments:2,curveSegments:6});
  stamping.translate(0,0,-w+.09);
  const pos=stamping.getAttribute("position");
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
    const tip=Math.pow(Math.abs(x)/half,4);
    const arch=Math.max(0,1-(z/w)**2);
    pos.setXYZ(i,x*(1-.038*(z/w)**2),y+(y>belt-.24?.09*arch:0),z*(1-.17*tip));
  }
  stamping.computeVertexNormals();part(stamping,0,0,0);
  const rw=w-.20,bw=w-.095;
  // Continuous curved roof and glass. The windscreen bows forward in the centre,
  // side glazing tucks in under the roof, and body-colour rails frame each window.
  type Point = (u:number,v:number)=>THREE.Vector3;
  function patch(sample:Point, us:number[], vs:number[], color?:number) {
    const vertices:number[]=[],indices:number[]=[];
    for(const u of us) for(const v of vs) vertices.push(...sample(u,v).toArray());
    for(let i=0;i<us.length-1;i++) for(let j=0;j<vs.length-1;j++){
      const a=i*vs.length+j,b=a+vs.length;
      indices.push(a,b,a+1,a+1,b,b+1);
    }
    const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));g.setIndex(indices);g.computeVertexNormals();
    part(g,0,0,0,color);
  }
  const across=[0,.14,.32,.5,.68,.86,1], heights=[0,.22,.55,.8,1];
  const roofAt:Point=(u,v)=>{
    const k=2*v-1;
    return new THREE.Vector3(left+(right-left)*u+(2*u-1)*.09*(1-k*k),roof+.095*(1-k*k)+.045*Math.sin(Math.PI*u),k*rw);
  };
  patch(roofAt,[0,.22,.5,.78,1],across);
  const glass=0x344a56;
  for(const nose of [false,true]) {
    const window:Point=(u,v)=>{
      const k=2*v-1, foot=nose?front:back;
      const bottom=new THREE.Vector3(foot+(nose?1:-1)*.145*(1-k*k),belt+.036+.085*(1-k*k),k*bw);
      return bottom.lerp(roofAt(nose?1:0,v),u);
    };
    patch(window,heights,[0,.052]);patch(window,heights,[.948,1]);
    patch(window,[0,.095],[.052,.5,.948],0x252e35);
    patch(window,[.095,.34,.65,.96],[.052,.24,.5,.76,.948],glass);
    patch(window,[.96,1],[.052,.5,.948]);
  }
  for(const sign of [-1,1]) {
    const side:Point=(u,v)=>{
      const lower=new THREE.Vector3(back+(front-back)*u,belt+.036,sign*bw);
      return lower.lerp(roofAt(u,sign<0?0:1),v);
    };
    const pillar=left+(right-left)*.60;
    for(const [u0,u1,shade] of [[0,.075,undefined],[.075,.49,glass],[.49,.53,0x1e272d],[.53,.966,glass],[.966,1,undefined]] as const)
      patch(side,[u0,(u0+u1)/2,u1],heights,shade);
    patch((u,v)=>side(u,v*.034).add(new THREE.Vector3(0,0,sign*.006)),[0,.5,1],[0,1],0x8e979a);
    box(.17,.045,.035,pillar+.25,belt-.105,sign*(w-.008),0x777e7f);
    box(.22,.11,.13,front-.21,belt+.07,sign*(w+.035));
    for(const x of [-axle,axle]) {
      const z=sign*(w-.074);
      part(new THREE.CylinderGeometry(radius,radius,.18,22).rotateX(Math.PI/2),x,radius,z,0x191c20);
      part(new THREE.CylinderGeometry(radius*.65,radius*.65,.022,18).rotateX(Math.PI/2),x,radius,z+sign*.096,0x454d53);
      for(let k=0;k<5;k++){
        const theta=k*Math.PI*2/5;
        part(new THREE.BoxGeometry(.044,radius*.56,.02).rotateZ(-theta),x+Math.sin(theta)*radius*.31,radius+Math.cos(theta)*radius*.31,z+sign*.114,0xc5c9c9);
      }
    }
    box(.11,.115,.31,half-.235,belt-.19,sign*(w-.22),0xe2eced);
    box(.09,.13,.33,-half+.14,belt-.17,sign*(w-.22),0xa82c32);
    if(type==="wagon"||type==="crossover") box(right-left-.12,.052,.056,(left+right)/2,roof+.075,sign*(rw-.08),0x41494e);
  }
  if(type==="fastback"||type==="minivan"){
    patch((u,v)=>roofAt(u,v).add(new THREE.Vector3(0,.009,0)),[.15,.35,.64,.85],[.10,.28,.5,.72,.90],0x2b3a43);
  }
  box(.055,.14,width*.53,half-.04,belt-.33,0,0x242c31);
  box(.038,.11,.29,-half+.005,belt-.32,0,0xd6caaf);
  if(type==="pickup"){
    box(1.49,.05,width-.23,-1.50,belt+.025,0,0x32383b);
    for(const sign of [-1,1])box(1.55,.14,.09,-1.48,belt+.065,sign*(w-.09));
    box(.12,.13,width-.20,-half+.13,belt+.065,0);
  }
  return [mergeGeometries(paint),mergeGeometries(fixed)] as const;
}

const kinds=Object.keys(profiles) as (keyof typeof profiles)[];
export const passengerLength = (seed:number) => profiles[kinds[seed % kinds.length]!]![0];
const templates=new Map<keyof typeof profiles,ReturnType<typeof model>>();
const enamel=new THREE.MeshPhysicalMaterial({roughness:.34,metalness:.35,clearcoat:.85,clearcoatRoughness:.2,side:THREE.DoubleSide});
const detail=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.36,metalness:.22,side:THREE.DoubleSide});
export class PassengerFleet {
  readonly group=new THREE.Group();
  private batches:THREE.InstancedMesh[][];
  count=0;
  constructor(capacity:number) {
    this.batches=kinds.map(kind=>{
      const geometry=templates.get(kind)??model(kind);templates.set(kind,geometry);
      return geometry.map((g,i)=>{
        const mesh=new THREE.InstancedMesh(g,i===0?enamel:detail,capacity);
        mesh.count=0;mesh.castShadow=true;mesh.frustumCulled=false;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.group.add(mesh);return mesh;
      });
    });
  }
  reset(){this.count=0;for(const batch of this.batches)for(const mesh of batch)mesh.count=0;}
  place(seed:number,matrix:THREE.Matrix4) {
    const batch=this.batches[seed%kinds.length]!;
    const i=batch[0]!.count;
    for(const mesh of batch){mesh.setMatrixAt(i,matrix);mesh.count++;}
    batch[0]!.setColorAt(i,tint.setHex(PAINT[Math.floor(seed/7)%PAINT.length]!));this.count++;
  }
  finish(){
    for(const batch of this.batches)for(const mesh of batch){
      mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    }
  }
}
const tint=new THREE.Color();
