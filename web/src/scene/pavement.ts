import * as THREE from "three";

/** Horizontal walking surfaces indexed once from the actual scene geometry (metres). */
export class Pavement {
  private cells = new Map<string, {a:THREE.Vector3;b:THREE.Vector3;c:THREE.Vector3;top:number}[]>();
  constructor(scene: THREE.Scene) {
    scene.updateMatrixWorld(true);
    scene.traverseVisible(object => {
      if (!(object instanceof THREE.Mesh) || object instanceof THREE.InstancedMesh) return;
      const geometry = object.geometry;
      geometry.computeBoundingBox();
      const bounds = geometry.boundingBox!.clone().applyMatrix4(object.matrixWorld);
      if (bounds.max.y > .55 || bounds.max.y <= 0 || bounds.max.x-bounds.min.x>1500) return;
      const pos=geometry.getAttribute("position"), ids=geometry.index;
      const vertex=(i:number)=>new THREE.Vector3().fromBufferAttribute(pos,ids ? ids.getX(i) : i).applyMatrix4(object.matrixWorld);
      for(let i=0;i<(ids?.count ?? pos.count);i+=3) {
        const a=vertex(i),b=vertex(i+1),c=vertex(i+2);
        if(Math.abs(a.y-b.y)+Math.abs(a.y-c.y)>.002 || a.y<=0) continue;
        if(Math.abs((b.x-a.x)*(c.z-a.z)-(c.x-a.x)*(b.z-a.z))<.0001) continue;
        const tri={a,b,c,top:a.y};
        for(let x=Math.floor(Math.min(a.x,b.x,c.x)/12);x<=Math.floor(Math.max(a.x,b.x,c.x)/12);x++)
          for(let z=Math.floor(Math.min(a.z,b.z,c.z)/12);z<=Math.floor(Math.max(a.z,b.z,c.z)/12);z++) {
            const key=x+","+z, cell=this.cells.get(key);
            if(cell) cell.push(tri); else this.cells.set(key,[tri]);
          }
      }
    });
  }
  height(x:number,z:number) {
    let height=0;
    const edge=(a:THREE.Vector3,b:THREE.Vector3)=>(b.x-a.x)*(z-a.z)-(b.z-a.z)*(x-a.x);
    for(const {a,b,c,top} of this.cells.get(Math.floor(x/12)+","+Math.floor(z/12)) ?? []) {
      if(top<=height) continue;
      const u=edge(a,b),v=edge(b,c),w=edge(c,a);
      if(Math.min(u,v,w)>=-1e-6 || Math.max(u,v,w)<=1e-6) height=top;
    }
    return height;
  }
}
