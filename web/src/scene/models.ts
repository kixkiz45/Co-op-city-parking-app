/**
 * Procedural models: cars, towers and trees. Original shapes built from primitives; no external
 * model files. Cars are split into parts so each part can be one InstancedMesh.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { FACADE_TILE_H, FACADE_TILE_W } from "./textures";

/** Box whose UVs are in facade-tile units, so windows keep their size on any wall. */
export function facadeBox(w: number, h: number, d: number): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.getAttribute("uv") as THREE.BufferAttribute;
  // Face order: +x, -x, +y, -y, +z, -z; four vertices each.
  const dims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    const [fw, fh] = dims[f]!;
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, (uv.getX(k) * fw) / FACADE_TILE_W, (uv.getY(k) * fh) / FACADE_TILE_H);
    }
  }
  uv.needsUpdate = true;
  return g;
}

function extrudeProfile(points: [number, number][], width: number, bevel: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -width / 2);
  g.computeVertexNormals();
  return g;
}

/** Car parts in a frame where +x is the front and y is up; origin on the ground at the car's centre. */
export function carGeometries() {
  const body = extrudeProfile(
    [
      [-2.28, 0.32], [2.22, 0.32], [2.34, 0.62], [2.18, 0.92], [0.95, 1.02], [0.3, 1.47], [-1.15, 1.49],
      [-1.9, 1.06], [-2.3, 0.98], [-2.36, 0.6],
    ],
    1.72,
    0.08,
  );
  const glass = extrudeProfile([[0.9, 1.06], [0.3, 1.43], [-1.12, 1.45], [-1.84, 1.08]], 1.8, 0);
  const wheelOne = new THREE.CylinderGeometry(0.35, 0.35, 0.26, 14);
  wheelOne.rotateX(Math.PI / 2);
  const wheels = mergeGeometries(
    [[1.42, 0.86], [1.42, -0.86], [-1.42, 0.86], [-1.42, -0.86]].map(([x, z]) => wheelOne.clone().translate(x!, 0.35, z!)),
  )!;
  const lamp = (x: number) =>
    mergeGeometries([0.58, -0.58].map((z) => new THREE.BoxGeometry(0.08, 0.16, 0.38).translate(x, 0.74, z)))!;
  return { body, glass, wheels, head: lamp(2.31), tail: lamp(-2.37) };
}

/** Paint colours weighted like a real car park: mostly white, grey, black and silver. */
export const PAINT = [
  0xf1f1ee, 0xf1f1ee, 0xe6e7e3, 0xb8bdc3, 0xb8bdc3, 0x8d939a, 0x5d636b, 0x5d636b, 0x1d2025, 0x1d2025, 0x1d2025, 0x1f3a6b,
  0x2c66b0, 0x9b1f1b, 0x6b1a24, 0x2c5a45, 0xc8b38a, 0x3a3f46,
];

export function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Round deciduous crown and a layered conifer, merged so each tree type is one draw call. */
export function treeGeometries() {
  const trunk = new THREE.CylinderGeometry(0.35, 0.55, 4, 6).translate(0, 2, 0);
  const crownA = new THREE.IcosahedronGeometry(3.6, 1).translate(0, 6.4, 0);
  const crownB = new THREE.IcosahedronGeometry(2.4, 1).translate(1.4, 7.8, 0.6);
  const round = mergeGeometries([crownA, crownB])!;
  const conifer = mergeGeometries([
    new THREE.ConeGeometry(3.2, 5, 8).translate(0, 5, 0),
    new THREE.ConeGeometry(2.5, 4.2, 8).translate(0, 7.6, 0),
    new THREE.ConeGeometry(1.7, 3.4, 8).translate(0, 10, 0),
  ])!;
  return { trunk, round, conifer };
}

/** A flat strip of the given width along a polyline (x east, y north), lying at height h. */
export function ribbon(line: [number, number][], width: number, h: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let run = 0;
  for (let i = 0; i < line.length; i++) {
    const p = line[i]!;
    const a = line[Math.max(0, i - 1)]!;
    const b = line[Math.min(line.length - 1, i + 1)]!;
    let dx = b[0] - a[0];
    let dy = b[1] - a[1];
    const n = Math.hypot(dx, dy) || 1;
    dx /= n;
    dy /= n;
    if (i > 0) run += Math.hypot(p[0] - line[i - 1]![0], p[1] - line[i - 1]![1]);
    const nx = -dy * (width / 2);
    const ny = dx * (width / 2);
    // three.js frame: x east, y up, z south.
    pos.push(p[0] + nx, h, -(p[1] + ny), p[0] - nx, h, -(p[1] - ny));
    uv.push(run / 4, 0, run / 4, 1);
    if (i > 0) {
      const k = i * 2;
      idx.push(k - 2, k - 1, k, k - 1, k + 1, k);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Strips can wind either way; make the normals face up.
  const nrm = g.getAttribute("normal") as THREE.BufferAttribute;
  for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
  return g;
}

/** A flat polygon (x east, y north) at height h. */
export function flatPolygon(ring: [number, number][], h: number): THREE.BufferGeometry {
  const g = new THREE.ShapeGeometry(new THREE.Shape(ring.map(([x, y]) => new THREE.Vector2(x, y))));
  g.rotateX(-Math.PI / 2);
  g.translate(0, h, 0);
  return g;
}

/** Extruded footprint (x east, y north) standing on the ground, with UVs in metres. */
export function extrudeFootprint(ring: [number, number][], height: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(ring.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  return g;
}

export function pointInRing(x: number, y: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function distToLine(x: number, y: number, line: [number, number][]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [x1, y1] = line[i]!;
    const [x2, y2] = line[i + 1]!;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)));
  }
  return best;
}
