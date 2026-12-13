/**
 * Lightweight Three.js view of the schematic loop. Original low-poly primitives only (no external
 * models, textures or basemap). It renders a projection of the shared snapshot and never owns state.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { SegmentId } from "../contract/types";
import { SEGMENT_IDS } from "../contract/types";
import type { LoopGeometry, Vec2 } from "../domain/geometry";
import type { Pose } from "../domain/motion";

const HEIGHT_SCALE = 0.45;
const MAX_CARS = 700;
const CAR_COLORS: Record<string, number> = {
  overnight: 0x3c6e9e,
  resident_evening: 0x2f5d8a,
  resident_errand: 0x6d8fb0,
  worker_daytime: 0x8a6d3b,
  visitor_short: 0x7d7d7d,
};

export interface SceneUpdate {
  poses: Pose[] | null;
  curbColors: Record<SegmentId, string>;
  meters: Partial<Record<SegmentId, { fraction: number; color: string }>> | null;
  selected: SegmentId | null;
  highlight: SegmentId | null;
  followId: string | null;
  ghost: { points: Vec2[]; at: Vec2; heading: number } | null;
}

/** Local (x east, y north) -> three.js (x, y up, z south). */
const v3 = (p: Vec2, h = 0) => new THREE.Vector3(p[0], h, -p[1]);

function seededRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function labelSprite(text: string, color = "#10202c", bg = "rgba(255,255,255,0.88)", scale = 10): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(4, 4, 120, 56, 12);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.font = "bold 34px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 64, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sprite.scale.set(scale, scale / 2, 1);
  sprite.renderOrder = 10;
  return sprite;
}

function windowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#d9dde3";
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = "#6f8aa3";
  for (let y = 6; y < 64; y += 16) for (let x = 6; x < 64; x += 16) ctx.fillRect(x, y, 8, 8);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class LoopScene {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(45, 1, 1, 2000);
  private readonly controls: OrbitControls;
  private readonly curbs = new Map<SegmentId, THREE.Mesh>();
  private readonly meters = new Map<SegmentId, THREE.Mesh>();
  private readonly bodies: THREE.InstancedMesh;
  private readonly cabins: THREE.InstancedMesh;
  private readonly followRing: THREE.Mesh;
  private readonly ghostCar: THREE.Group;
  private readonly ghostPath = new THREE.Group();
  private readonly ghostLabel: THREE.Sprite;
  private ghostKey = "";
  private readonly raycaster = new THREE.Raycaster();
  private readonly resizeObserver: ResizeObserver;
  private raf = 0;
  private disposed = false;
  private down: { x: number; y: number } | null = null;
  onPick: (s: SegmentId) => void = () => {};
  version = -1;

  constructor(private readonly host: HTMLElement, private readonly geo: LoopGeometry, reducedMotion: boolean) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power", failIfMajorPerformanceCaveat: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.setAttribute("aria-hidden", "true");
    this.scene.background = new THREE.Color(0xdce9f2);
    this.scene.fog = new THREE.Fog(0xdce9f2, 500, 1100);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7f5e, 1.7));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(120, 260, 80);
    this.scene.add(sun);

    this.buildGround();
    this.buildRoads();
    this.buildCurbs();
    this.buildBuildings();
    this.buildTrees();
    this.buildLabels();

    const carMat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.1 });
    this.bodies = new THREE.InstancedMesh(new THREE.BoxGeometry(5.2, 1.4, 2.3), carMat, MAX_CARS);
    this.cabins = new THREE.InstancedMesh(new THREE.BoxGeometry(2.8, 1.0, 2.1), new THREE.MeshStandardMaterial({ color: 0xe8eef5, roughness: 0.3 }), MAX_CARS);
    for (const m of [this.bodies, this.cabins]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false;
      this.scene.add(m);
    }
    this.followRing = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.45, 8, 32), new THREE.MeshBasicMaterial({ color: 0xf4b400 }));
    this.followRing.rotation.x = Math.PI / 2;
    this.followRing.visible = false;
    this.scene.add(this.followRing);

    this.ghostCar = new THREE.Group();
    const ghostMat = new THREE.MeshBasicMaterial({ color: 0x7a3db8, transparent: true, opacity: 0.35, depthWrite: false });
    const gb = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.1, 1.9), ghostMat);
    gb.position.y = 0.9;
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(gb.geometry), new THREE.LineDashedMaterial({ color: 0x7a3db8, dashSize: 0.6, gapSize: 0.4 }));
    edges.position.y = 0.9;
    edges.computeLineDistances();
    this.ghostCar.add(gb, edges);
    this.ghostCar.scale.setScalar(1.6);
    this.ghostCar.visible = false;
    this.scene.add(this.ghostCar);
    this.scene.add(this.ghostPath);
    this.ghostLabel = labelSprite("Preview", "#ffffff", "rgba(122,61,184,0.92)", 22);
    this.ghostLabel.visible = false;
    this.scene.add(this.ghostLabel);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !reducedMotion;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.05;
    this.controls.minDistance = 20;
    this.controls.maxDistance = 700;
    this.resetCamera();

    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", (e) => (this.down = { x: e.clientX, y: e.clientY }));
    el.addEventListener("pointerup", (e) => {
      if (this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) < 6) this.pick(e);
      this.down = null;
    });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
    const loop = () => {
      if (this.disposed) return;
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this.raf = requestAnimationFrame(loop);
    };
    loop();
  }

  // --- static world -------------------------------------------------------------------------
  private buildGround() {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), new THREE.MeshStandardMaterial({ color: 0xa9c79a, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);
    const h = this.geo.g.loop_half_size_m - this.geo.g.road_width_m / 2 - 4;
    const lawn = new THREE.Mesh(new THREE.PlaneGeometry(2 * h, 2 * h), new THREE.MeshStandardMaterial({ color: 0xbcd8a8, roughness: 1 }));
    lawn.rotation.x = -Math.PI / 2;
    lawn.position.y = 0.05;
    this.scene.add(lawn);
    // Cross paths between buildings.
    const pathMat = new THREE.MeshStandardMaterial({ color: 0xe3ded2, roughness: 1 });
    for (const [w, d] of [[2 * h, 5], [5, 2 * h]] as const) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), pathMat);
      p.rotation.x = -Math.PI / 2;
      p.position.y = 0.08;
      this.scene.add(p);
    }
  }

  private buildRoads() {
    const g = this.geo.g;
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.9 });
    const walkMat = new THREE.MeshStandardMaterial({ color: 0xd3d6d9, roughness: 1 });
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xf2f2f2 });
    for (const r of g.roads) {
      const len = this.geo.roadLength(r.road_id);
      const mid = this.geo.pointAt(r.road_id, len / 2);
      const heading = this.geo.heading(r.road_id);
      const road = new THREE.Mesh(new THREE.BoxGeometry(len + g.road_width_m, 0.2, g.road_width_m), roadMat);
      road.position.copy(v3(mid, 0.1));
      road.rotation.y = heading;
      this.scene.add(road);
      for (const off of [9.5, -9.5]) {
        const walk = new THREE.Mesh(new THREE.BoxGeometry(len + (off > 0 ? -2 : 2 * 9.5 + 2), 0.35, 4), walkMat);
        walk.position.copy(v3(this.geo.pointAt(r.road_id, len / 2, off), 0.18));
        walk.rotation.y = heading;
        this.scene.add(walk);
      }
      for (let s = 10; s < len - 6; s += 12) {
        const dash = new THREE.Mesh(new THREE.BoxGeometry(5, 0.05, 0.35), lineMat);
        dash.position.copy(v3(this.geo.pointAt(r.road_id, s), 0.23));
        dash.rotation.y = heading;
        this.scene.add(dash);
        // Direction chevrons every few dashes: the loop is one-way.
        if (Math.round(s / 12) % 4 === 0) {
          const chev = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.4, 3), lineMat);
          chev.rotation.z = -Math.PI / 2;
          const holder = new THREE.Group();
          holder.add(chev);
          holder.position.copy(v3(this.geo.pointAt(r.road_id, s + 6), 0.4));
          holder.rotation.y = heading;
          this.scene.add(holder);
        }
      }
    }
  }

  private buildCurbs() {
    for (const seg of SEGMENT_IDS) {
      const s = this.geo.segment(seg);
      const len = s.to_s - s.from_s;
      const mid = this.geo.midpoint(seg);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, 0.5, 2.2), new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.6, emissive: 0x000000 }));
      mesh.position.copy(v3(this.geo.midpoint(seg, 2.1), 0.3));
      mesh.rotation.y = this.geo.heading(s.road_id);
      mesh.userData.segment = seg;
      this.curbs.set(seg, mesh);
      this.scene.add(mesh);
      const meter = new THREE.Mesh(new THREE.BoxGeometry(len, 1, 1.4), new THREE.MeshStandardMaterial({ color: 0x888888, transparent: true, opacity: 0.85 }));
      meter.position.copy(v3(mid, 0));
      meter.rotation.y = this.geo.heading(s.road_id);
      meter.visible = false;
      this.meters.set(seg, meter);
      this.scene.add(meter);
    }
  }

  private buildBuildings() {
    const tex = windowTexture();
    for (const b of this.geo.g.buildings) {
      const h = b.height_m * HEIGHT_SCALE;
      const t = tex.clone();
      t.needsUpdate = true;
      t.repeat.set(b.size[0] / 6, h / 6);
      const side = new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 });
      const top = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.9 });
      const tower = new THREE.Mesh(new THREE.BoxGeometry(b.size[0], h, b.size[1]), [side, side, top, top, side, side]);
      tower.position.copy(v3(b.center, h / 2));
      this.scene.add(tower);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(b.size[0] * 0.35, 3, b.size[1] * 0.35), top);
      roof.position.copy(v3(b.center, h + 1.5));
      this.scene.add(roof);
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(6, 0.6, 6), new THREE.MeshStandardMaterial({ color: 0xa17800 }));
      canopy.position.copy(v3(b.entrance, 4));
      this.scene.add(canopy);
      const label = labelSprite(b.building_id.replace("B", "Bldg "), "#10202c", "rgba(255,226,154,0.95)", 16);
      label.position.copy(v3(b.center, h + 10));
      this.scene.add(label);
    }
  }

  private buildTrees() {
    const rand = seededRandom(42);
    const spots: Vec2[] = [];
    const g = this.geo.g;
    const inside = g.loop_half_size_m - 20;
    const blocked = (x: number, y: number) =>
      g.buildings.some((b) => Math.abs(x - b.center[0]) < b.size[0] / 2 + 6 && Math.abs(y - b.center[1]) < b.size[1] / 2 + 6) || Math.abs(x) < 6 || Math.abs(y) < 6;
    while (spots.length < 44) {
      const x = (rand() * 2 - 1) * inside;
      const y = (rand() * 2 - 1) * inside;
      if (!blocked(x, y)) spots.push([x, y]);
    }
    for (let i = 0; i < 40; i++) {
      const a = rand() * Math.PI * 2;
      const r = g.loop_half_size_m + 22 + rand() * 60;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (Math.max(Math.abs(x), Math.abs(y)) > g.loop_half_size_m + 18) spots.push([x, y]);
    }
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.7, 4, 6), new THREE.MeshStandardMaterial({ color: 0x6b4f2a }), spots.length);
    const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(4, 0), new THREE.MeshStandardMaterial({ color: 0x3f7d3a, flatShading: true }), spots.length);
    const m = new THREE.Matrix4();
    spots.forEach((p, i) => {
      const s = 0.8 + rand() * 0.6;
      m.compose(v3(p, 2 * s), new THREE.Quaternion(), new THREE.Vector3(s, s, s));
      trunk.setMatrixAt(i, m);
      m.compose(v3(p, 6.5 * s), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rand() * 3, 0)), new THREE.Vector3(s, s * 1.2, s));
      crown.setMatrixAt(i, m);
    });
    this.scene.add(trunk, crown);
  }

  private buildLabels() {
    for (const r of this.geo.g.roads) {
      const sp = labelSprite(`Road ${r.road_id}`, "#ffffff", "rgba(16,32,44,0.85)", 18);
      sp.position.copy(v3(this.geo.pointAt(r.road_id, this.geo.roadLength(r.road_id) / 2, -24), 6));
      this.scene.add(sp);
    }
    for (const e of this.geo.g.entries) {
      const sp = labelSprite(e.entry_id, "#10202c", "rgba(255,255,255,0.9)", 10);
      sp.position.copy(v3([e.corner[0] * 1.18, e.corner[1] * 1.18], 5));
      this.scene.add(sp);
    }
  }

  // --- interaction ---------------------------------------------------------------------------
  private pick(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObjects([...this.curbs.values(), ...this.meters.values()].filter((m) => m.visible))[0];
    const seg = (hit?.object.userData.segment as SegmentId | undefined) ?? [...this.meters.entries()].find(([, m]) => m === hit?.object)?.[0];
    if (seg) this.onPick(seg);
  }

  resetCamera() {
    this.camera.position.set(170, 210, 250);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  streetView() {
    // Driver-height view entering at the north-west corner, looking along Road A.
    const start = this.geo.pointAt("A", -30, 0);
    const look = this.geo.pointAt("A", 80, 0);
    this.camera.position.copy(v3(start, 5));
    this.controls.target.copy(v3(look, 3));
    this.controls.update();
  }

  private resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // --- per-frame projection -------------------------------------------------------------------
  update(u: SceneUpdate, version: number) {
    for (const [seg, mesh] of this.curbs) {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      mat.color.set(u.curbColors[seg]);
      const sel = u.selected === seg;
      const best = u.highlight === seg;
      mat.emissive.set(sel ? 0x7a5a00 : best ? 0x2a0f45 : 0x000000);
      mesh.scale.set(1, sel || best ? 2.4 : 1, sel || best ? 1.5 : 1);
    }
    for (const [seg, meter] of this.meters) {
      const m = u.meters?.[seg];
      meter.visible = !!m;
      if (m) {
        const h = Math.max(0.3, m.fraction * 10);
        meter.scale.y = h;
        meter.position.y = h / 2;
        (meter.material as THREE.MeshStandardMaterial).color.set(m.color);
      }
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const color = new THREE.Color();
    const poses = u.poses ?? [];
    let n = 0;
    this.followRing.visible = false;
    for (const p of poses) {
      if (n >= MAX_CARS) break;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.heading);
      m.compose(new THREE.Vector3(p.x, 0.95, -p.y), q, one);
      this.bodies.setMatrixAt(n, m);
      m.compose(new THREE.Vector3(p.x - Math.cos(p.heading) * 0.4, 2.1, -p.y + Math.sin(p.heading) * 0.4), q, one);
      this.cabins.setMatrixAt(n, m);
      const followed = p.id === u.followId;
      color.setHex(followed ? 0xf4b400 : p.state === "seeking" ? 0xd9480f : p.state === "departing" ? 0x9aa5b1 : CAR_COLORS[p.profile ?? "overnight"] ?? 0x3c6e9e);
      this.bodies.setColorAt(n, color);
      if (followed) {
        this.followRing.visible = true;
        this.followRing.position.set(p.x, 0.4, -p.y);
      }
      n++;
    }
    this.bodies.count = n;
    this.cabins.count = n;
    this.bodies.instanceMatrix.needsUpdate = true;
    this.cabins.instanceMatrix.needsUpdate = true;
    if (this.bodies.instanceColor) this.bodies.instanceColor.needsUpdate = true;

    if (u.ghost) {
      this.ghostCar.visible = true;
      this.ghostCar.position.copy(v3(u.ghost.at, 0));
      this.ghostCar.rotation.y = u.ghost.heading;
      this.ghostLabel.visible = true;
      this.ghostLabel.position.copy(v3(u.ghost.at, 9));
      const key = JSON.stringify(u.ghost.points);
      if (key !== this.ghostKey) {
        this.ghostKey = key;
        this.ghostPath.clear();
        const mat = new THREE.MeshBasicMaterial({ color: 0x7a3db8, transparent: true, opacity: 0.55, depthWrite: false });
        const pts = u.ghost.points;
        for (let i = 0; i + 1 < pts.length; i++) {
          const a = pts[i]!;
          const b = pts[i + 1]!;
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          // Dashes along each leg: a suggested route, drawn differently from any real movement.
          for (let d = 0; d < len - 1; d += 7) {
            const seg = Math.min(4, len - d);
            const f = (d + seg / 2) / len;
            const dash = new THREE.Mesh(new THREE.BoxGeometry(seg, 0.15, 1.6), mat);
            dash.position.copy(v3([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], 0.35));
            dash.rotation.y = Math.atan2(b[1] - a[1], b[0] - a[0]);
            this.ghostPath.add(dash);
          }
        }
      }
      this.ghostPath.visible = true;
    } else {
      this.ghostCar.visible = false;
      this.ghostLabel.visible = false;
      this.ghostPath.visible = false;
    }
    this.version = version;
    this.host.dataset.snapshotVersion = String(version);
    this.host.dataset.carCount = String(n);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}
