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

/** Cross-sections along the body taper the hood, roof and rear in all three dimensions. */
function coachwork(sections: [number, number, number, number, number][]): THREE.BufferGeometry {
  const vertices: number[] = [];
  const indices: number[] = [];
  for (const [x, bottom, top, baseWidth, roofWidth] of sections) {
    vertices.push(x, bottom, -baseWidth, x, top, -roofWidth, x, top, roofWidth, x, bottom, baseWidth);
  }
  for (let i = 0; i < sections.length - 1; i++) {
    for (let j = 0; j < 4; j++) {
      const a = i * 4 + j, b = i * 4 + (j + 1) % 4;
      indices.push(a, b, a + 4, b, b + 4, a + 4);
    }
  }
  const last = 4 * (sections.length - 1);
  indices.push(0, 2, 1, 0, 3, 2, last, last + 1, last + 2, last, last + 2, last + 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function carGeometries() {
  const chassis = coachwork([
    [-2.32,.44,.78,.68,.71], [-2.13,.34,.96,.84,.82], [-1.45,.31,1.04,.90,.85],
    [.85,.31,1.01,.91,.85], [1.95,.35,.87,.84,.79], [2.29,.44,.69,.69,.70],
  ]);
  const glass = coachwork([[-1.59,.98,1.03,.82,.79],[-.96,1,1.49,.84,.67],
    [-.18,1,1.53,.84,.66],[.24,1,1.45,.84,.65],[.99,.96,1.01,.83,.79]]);
  const roof = new THREE.SphereGeometry(1, 14, 8).scale(.68,.075,.68).translate(-.42,1.49,0);
  const pillar = new THREE.BoxGeometry(.09,.48,.06);
  const pieces = [chassis, roof, ...[-1,1].map(side => pillar.clone().rotateX(-side*.34).translate(-.45,1.24,side*.755))];
  for (const piece of pieces) piece.deleteAttribute("uv");
  const body = mergeGeometries(pieces).toNonIndexed();
  // Project each panel onto the side, rear or front elevation of the same vehicle.
  const panels = body.getAttribute("position");
  const uv: number[] = [];
  const triangle = new THREE.Triangle();
  const normal = new THREE.Vector3();
  for (let i = 0; i < panels.count; i += 3) {
    triangle.a.fromBufferAttribute(panels, i);
    triangle.b.fromBufferAttribute(panels, i + 1);
    triangle.c.fromBufferAttribute(panels, i + 2);
    triangle.getNormal(normal);
    for (let j = i; j < i + 3; j++) {
      const x = panels.getX(j), y = panels.getY(j), z = panels.getZ(j);
      let u = 8 + (x + 2.32) * 383 / 4.61;
      let v = 128 - y * 80;
      if (Math.abs(normal.x) > 0.66) {
        const rear = normal.x < 0;
        u = 200 + z * (rear ? 86 : 92) * (rear ? -1 : 1);
        v = (rear ? 259 : 396) - y * 79;
      } else if (normal.y > 0.7) {
        // Use the silver hood paint on upward-facing panels.
        u = 299 + (x + 2.32) * 7;
        v = 47 + z * 2;
      }
      uv.push(u / 400, 1 - v / 400);
    }
  }
  body.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  const wheelOne = new THREE.CylinderGeometry(0.35, 0.35, 0.26, 14);
  wheelOne.rotateX(Math.PI / 2);
  const wheels = mergeGeometries(
    [[1.42, 0.86], [1.42, -0.86], [-1.42, 0.86], [-1.42, -0.86]].map(([x, z]) => wheelOne.clone().translate(x!, 0.35, z!)),
  )!;
  const trim: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    for (const axle of [-1.42, 1.42]) {
      trim.push(new THREE.CylinderGeometry(0.235, 0.235, 0.028, 14)
        .rotateX(Math.PI / 2).translate(axle, 0.35, side * 0.994));
    }
    trim.push(new THREE.BoxGeometry(0.24, 0.10, 0.17).translate(0.54, 1.09, side * 0.91));
  }
  trim.push(new THREE.BoxGeometry(0.025, 0.16, 0.37).translate(-2.32, 0.59, 0));
  const lamp = (x: number) =>
    mergeGeometries([0.58, -0.58].map((z) => new THREE.BoxGeometry(0.13, 0.12, 0.39).translate(x, 0.73, z)))!;
  return { body, glass, wheels, trim: mergeGeometries(trim), head: lamp(2.22), tail: lamp(-2.29) };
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

/** A flat strip of the given width along a polyline (x east, y north), lying at height h. */
export function ribbon(line: [number, number][], width: number, h: number, lateralOffset = 0): THREE.BufferGeometry {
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
    const cx = p[0] - dy * lateralOffset;
    const cy = p[1] + dx * lateralOffset;
    pos.push(cx + nx, h, -(cy + ny), cx - nx, h, -(cy - ny));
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
