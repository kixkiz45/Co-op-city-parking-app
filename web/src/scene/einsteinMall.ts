import * as THREE from "three";
import type { Vec2 } from "../domain/geometry";

// Local metre frame fitted to the Einstein Mall roof and plaza in Esri World Imagery.
// Along-frontage distance increases towards Loop East, depth towards Loop South.
const angle = -Math.atan2(0.49, 0.88);
const cos = Math.cos(angle), sin = Math.sin(angle);
const origin: Vec2 = [-15.5, -48.8];
export function mallPoint(x: number, depth: number): Vec2 {
  return [origin[0] + cos * x + sin * depth, origin[1] + sin * x - cos * depth];
}
export const mallWings = [[32,-8,64,16,5.2],[34,-79,60,26,5.5],[48,-41,30,50,7.3]] as const;
export const mallBoundary = [[-3, 6], [69, 6], [69, -99], [-3, -99]].map(([x,z]) => mallPoint(x!,z!));
export const mallPromenades = [3, -95].map(z => [mallPoint(1,z), mallPoint(60,z)]);
const south = ["MNY DELI", "CO-OP CITY PHARMACY", "JADE PALACE", "SECTION 5 BARBER SHOP", "ANDY’S TERIYAKI & TACO", "KILSIS HAIRSTYLISTS", "TOWNHOUSE CLEANERS"];
const north = ["FOOD UNIVERSE", "HE & JAY STATIONERY", "EINSTEIN POST OFFICE", "H & M FOOD", "SECTION 5 PIZZA"];
const colors = ["#5d4337", "#235c50", "#803c31", "#223646", "#714e33", "#604555", "#324e50"];

function shopfront(names: string[]) {
  const c = document.createElement("canvas");
  c.width = names.length * 448; c.height = 64;
  const g = c.getContext("2d")!;
  names.forEach((name, i) => {
    g.save(); g.translate(i * 448, 0);
    g.fillStyle = "#92755e"; g.fillRect(0, 0, 448, 256);
    g.fillStyle = name === "EINSTEIN POST OFFICE" ? "#203956" : colors[i % colors.length]!; g.fillRect(4, 8, 440, 54);
    g.font = "bold 24px Arial"; g.textAlign = "center"; g.fillStyle = "#fff3dc";
    g.fillText(name, 224, 44, 416);
    g.restore();
  });
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({map, roughness: .68});
}

export function buildEinsteinMall(scene: THREE.Scene) {
  const mall = new THREE.Group();
  mall.position.set(origin[0],0,-origin[1]); mall.rotation.y = angle;
  scene.add(mall);
  const material = (color: number) => new THREE.MeshStandardMaterial({color, roughness: .87});
  const brick = material(0x96745e), roof = material(0xc2bfb3), coping = material(0xafa99a);
  const box = (x:number, y:number, z:number, w:number, h:number, d:number, mat:THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
    mesh.position.set(x,y,z); mesh.castShadow = mesh.receiveShadow = true; mall.add(mesh);
  };
  box(32,.06,-46,68,.12,102,material(0xb9b5a8));
  function wing(x:number,z:number,w:number,d:number,h:number) {
    box(x,h/2,z,w,h,d,brick); box(x,h+.1,z,w+.25,.2,d+.25,roof);
  }
  for(const [x,z,w,d,h] of mallWings)wing(x,z,w,d,h);
  for (const [x,z,h] of [[41,-30,7.3],[51,-52,7.3],[24,-80,5.5],[45,-9,5.2]] as const) box(x,h+.8,z,3.8,1.2,2.2,coping);
  for (const [names,z,width,center,reverse] of [[south,.025,64,32,false],[north,-92.025,60,34,true]] as const) {
    const direction = reverse ? -1 : 1;
    const shops = reverse ? [...names].reverse() : [...names];
    const glazing = new THREE.TextureLoader().load(import.meta.env.BASE_URL + "neighborhood/shop.webp");
    glazing.colorSpace = THREE.SRGBColorSpace; glazing.wrapS = THREE.RepeatWrapping;
    glazing.repeat.set(names.length / 3, 1); glazing.anisotropy = 8;
    const windowWall = new THREE.Mesh(new THREE.PlaneGeometry(width,3.8),new THREE.MeshStandardMaterial({map:glazing,roughness:.65}));
    windowWall.position.set(center,2,z); windowWall.rotation.y = reverse ? Math.PI : 0;
    mall.add(windowWall);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(width,.92),shopfront(shops));
    face.position.set(center,4.05,z+direction*.7);
    face.rotation.y = windowWall.rotation.y; mall.add(face);
    box(center,4.55,z+direction*.35,width,.13,.84,coping);
    box(center,3.58,z+direction*.35,width,.12,.75,coping);
    if (reverse) {
      const blue = material(0x254774);
      box(34,.78,z-1.4,.72,1.23,.63,blue);
      box(34,1.22,z-1.76,.52,.08,.14,material(0x516786));
    } else {
      const stripes = [material(0xf6e7ce),material(0x9c3530),material(0x385b88)];
      for (let k=0; k<10; k++) {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(.14,.14,.105,12),stripes[k%3]);
        band.position.set(35.9,1.8+k*.104,z+.28); mall.add(band);
      }
    }
  }
}
