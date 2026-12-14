import * as THREE from "three";

export function schoolFlag(scene:THREE.Scene,roofY:number){
  const mast=new THREE.Group();
  // Inside the mapped campus footprint, on the wing facing the schoolyard.
  mast.position.set(-65.56,roofY,76.345);mast.rotation.y=.58;
  scene.add(mast);
  const metal=new THREE.MeshStandardMaterial({color:0xbfc7ca,metalness:.65,roughness:.33});
  const pole=new THREE.Mesh(new THREE.CylinderGeometry(.055,.095,6.4,12),metal);
  pole.position.y=3.2;mast.add(pole);
  const base=new THREE.Mesh(new THREE.CylinderGeometry(.28,.33,.3,12),metal);
  base.position.y=.15;mast.add(base);
  const top=new THREE.Mesh(new THREE.SphereGeometry(.12,12,8),new THREE.MeshStandardMaterial({color:0xdab260,metalness:.6}));
  top.position.y=6.47;mast.add(top);
  const canvas=document.createElement("canvas");canvas.width=988;canvas.height=520;
  const ctx=canvas.getContext("2d")!;
  for(let i=0;i<13;i++){ctx.fillStyle=i%2?"#fffaf3":"#ad263c";ctx.fillRect(0,40*i,988,40);}
  ctx.fillStyle="#23365b";ctx.fillRect(0,0,395.2,280);
  ctx.fillStyle="#fffaf3";
  for(let row=0;row<9;row++)for(let col=0;col<(row%2?5:6);col++){
    const x=(col*2+1+row%2)*395.2/12,y=(row+1)*28;
    ctx.beginPath();
    for(let k=0;k<10;k++){
      const angle=k*Math.PI/5-Math.PI/2,r=k%2?4.5:11.8;
      const px=x+r*Math.cos(angle),py=y+r*Math.sin(angle);
      if(k===0)ctx.moveTo(px,py);else ctx.lineTo(px,py);
    }
    ctx.closePath();ctx.fill();
  }
  const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=4;
  const geometry=new THREE.PlaneGeometry(3.8,2,24,5).translate(1.99,5.12,0);
  const cloth=new THREE.MeshStandardMaterial({map,side:THREE.DoubleSide,roughness:.9});
  const flag=new THREE.Mesh(geometry,cloth);flag.castShadow=true;mast.add(flag);
  const pos=geometry.getAttribute("position"),normal=geometry.getAttribute("normal"),uv=geometry.getAttribute("uv");
  function update(t:number){
    for(let i=0;i<pos.count;i++){
      const u=uv.getX(i),a=7*u-2.35*t+.25*uv.getY(i),b=13*u-2.9*t;
      const wave=.31*Math.sin(a)+.085*Math.sin(b);
      pos.setZ(i,u*wave);
      const slope=(wave+u*(2.17*Math.cos(a)+1.105*Math.cos(b)))/3.8;
      const norm=Math.hypot(1,slope);normal.setXYZ(i,-slope/norm,0,1/norm);
    }
    pos.needsUpdate=true;normal.needsUpdate=true;
  }
  update(0);
  return {update,dispose(){map.dispose();geometry.dispose();cloth.dispose();metal.dispose();pole.geometry.dispose();base.geometry.dispose();top.geometry.dispose();top.material.dispose();scene.remove(mast);}};
}
