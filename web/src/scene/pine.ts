import * as THREE from "three";
import { seededRandom } from "./textures";

/** An open, layered pine crown, with needles drawn in sprays around the branch tips. */
export function pineTexture() {
  const canvas=document.createElement("canvas"); canvas.width=512;canvas.height=864;
  const ctx=canvas.getContext("2d")!,rand=seededRandom(712);
  function line(x:number,y:number,x2:number,y2:number,width:number,color:string) {
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x2,y2);ctx.stroke();
  }
  for(let y=854;y>20;y-=3) {
    const r=2+6*y/854,x=256+3*Math.sin(y/95);
    line(x-r,y,x+r,y,4,"#66503f");line(x-r*.7,y,x-r*.3,y,3,"#93795a");
  }
  for(let tier=0;tier<32;tier++){
    const base=590-tier*17+rand()*8, length=194*Math.pow((32-tier)/32,.65)+5;
    for(const side of [-1,1]) {
      const reach=length*(.66+rand()*.49), lift=22+rand()*25;
      line(256,base,256+side*reach,base-lift,2.8,"#5e5340");
      for(let twig=0;twig<88;twig++){
        const t=rand(), x=256+side*reach*t, y=base-lift*t;
        const tx=x+side*(rand()-.22)*35,ty=y-6-rand()*23;
        line(x,y,tx,ty,1.5,"#506049");
        const hue=88+rand()*23, light=18+rand()*15+(1-t)*4;
        ctx.strokeStyle=`hsl(${hue},22%,${light}%)`;ctx.lineWidth=1.7;ctx.beginPath();
        for(let needle=0;needle<23;needle++){
          const f=rand(),nx=x+(tx-x)*f,ny=y+(ty-y)*f;
          ctx.moveTo(nx,ny);ctx.lineTo(nx+(rand()-.47)*17,ny-3-rand()*12);
        }
        ctx.stroke();
      }
    }
  }
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;return texture;
}
