import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export type FleetKind = "pickup" | "van" | "boxTruck" | "bus";

export function fleetMesh(kind: FleetKind, capacity: number) {
  const pieces: THREE.BufferGeometry[] = [];
  function add(shape: THREE.BufferGeometry, color: number, x: number, y: number, z: number) {
    const g = shape.index ? shape.toNonIndexed() : shape;
    g.translate(x, y, z);
    const tint = new THREE.Color(color);
    const colors = new Float32Array(g.getAttribute("position").count * 3);
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    pieces.push(g);
  }
  function box(l: number, h: number, w: number, x: number, y: number, z: number, color: number) {
    add(new RoundedBoxGeometry(l, h, w, 1, Math.min(0.07, h / 4)), color, x, y, z);
  }
  const bus = kind === "bus", truck = kind === "boxTruck", pickup = kind === "pickup";
  const length = bus ? 10.8 : truck ? 7.2 : 4.95;
  const width = bus || truck ? 2.45 : 1.91;
  const roof = bus ? 3.05 : truck ? 2.65 : pickup ? 1.86 : 2.35;
  const paint = bus ? 0xe0e4df : truck ? 0x30605e : pickup ? 0x4a6074 : 0xe2ded0;
  const cabLength = bus ? length : truck ? 2.0 : pickup ? 2.05 : 3.85;
  const cabX = bus ? 0 : truck ? 2.52 : pickup ? 0.44 : -0.22;
  const front = cabX + cabLength / 2;
  box(length, 0.76, width, 0, 0.79, 0, paint);
  box(cabLength, roof - 1.07, width - 0.07, cabX, (roof + 1.07)/2, 0, paint);
  const glass = 0x263f4c;
  box(0.08, roof * 0.30, width - 0.24, front, roof * 0.79, 0, glass);
  for (const side of [-1,1]) {
    const windows = bus ? 9 : pickup ? 2 : 1;
    const span = bus || pickup ? cabLength : 1.22;
    for (let i = 0; i < windows; i++) {
      box(span / windows - 0.13, roof * 0.28, 0.045, front - span * (i + 0.5) / windows, roof * 0.79, side * (width / 2 - 0.035), glass);
    }
    if (bus) box(length - 0.12, 0.20, 0.04, 0, 1.22, side * width / 2, 0x285c8b);
    if (pickup) box(1.85, 0.48, 0.14, -1.49, 1.32, side * (width / 2 - 0.08), paint);
    for (const axle of [-length * 0.31, length * 0.31]) {
      const r = bus || truck ? 0.48 : 0.37;
      for (const [radius, depth, offset, color] of [[r,0.22,0,0x202225],[r*0.58,0.04,0.12,0xa0a7aa]] as const) {
        add(new THREE.CylinderGeometry(radius,radius,depth,16).rotateX(Math.PI / 2),color,axle,r,side * (width / 2 + offset));
      }
    }
    box(0.06,0.15,0.31,length/2,0.88,side*width*0.36,0xffedce);
    box(0.06,0.17,0.23,-length/2,0.88,side*width*0.37,0xa02324);
  }
  if (pickup) {
    box(1.85,0.06,width-0.25,-1.49,1.18,0,0x30373a);
    box(0.13,0.48,width,-2.39,1.32,0,paint);
  }
  if (truck) box(4.91,2.38,2.48,-1.04,2.18,0,0xcacccd);
  if (bus) box(2.6,0.29,1.6,-1.3,roof+0.12,0,0xa6adae);
  const mesh = new THREE.InstancedMesh(mergeGeometries(pieces), new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.55, metalness:0.15}),capacity);
  mesh.name = kind;
  mesh.count = 0;
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return mesh;
}
