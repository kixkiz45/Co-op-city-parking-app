/**
 * Three.js view of the loop. Original procedural models only (no external models, textures or
 * basemap). It renders a projection of the shared snapshot and never owns state.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { BuildingId, SegmentId } from "../contract/types";
import { SEGMENT_IDS } from "../contract/types";
import type { LoopGeometry, Vec2 } from "../domain/geometry";
import type { Pose } from "../domain/motion";
import { PAINT, carGeometries, facadeBox, hashId, treeGeometries } from "./models";
import { SkyDome, daylight } from "./sky";
import { facadeTextures, glowTexture, labelSprite, noiseTexture, pavingTexture, seededRandom } from "./textures";

const TOWER_SCALE = 0.85;
const MAX_CARS = 700;
const SEEKING = 0xff7a1a;
const FOLLOW = 0xffd23f;
const PREVIEW = 0xa46bff;

export interface SceneUpdate {
  poses: Pose[] | null;
  curbColors: Record<SegmentId, string>;
  meters: Partial<Record<SegmentId, { fraction: number; color: string }>> | null;
  selected: SegmentId | null;
  highlight: SegmentId | null;
  followId: string | null;
  ghost: { points: Vec2[]; at: Vec2; heading: number } | null;
  /** Scenario seconds after local midnight; sets sun, sky and lights. */
  timeOfDay?: number;
  /** The resident's destination building, drawn with a marker. */
  destination?: BuildingId | null;
}

/** Local (x east, y north) -> three.js (x, y up, z south). */
const v3 = (p: Vec2, h = 0) => new THREE.Vector3(p[0], h, -p[1]);

function flat(w: number, d: number, mat: THREE.Material, at: THREE.Vector3, rotY = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  m.rotation.set(-Math.PI / 2, 0, rotY, "YXZ");
  m.position.copy(at);
  m.receiveShadow = true;
  return m;
}

export class LoopScene {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 1, 4000);
  private readonly controls: OrbitControls;
  private readonly sky = new SkyDome();
  private readonly hemi = new THREE.HemisphereLight(0xdfeeff, 0x4a5a3a, 1);
  private readonly sun = new THREE.DirectionalLight(0xffffff, 2);
  private readonly curbs = new Map<SegmentId, { lane: THREE.Mesh; edge: THREE.Mesh }>();
  private readonly meters = new Map<SegmentId, THREE.Mesh>();
  private readonly facades: THREE.MeshStandardMaterial[] = [];
  private readonly nightGlow: THREE.MeshStandardMaterial[] = [];
  private readonly lampGlows: THREE.Sprite[] = [];
  private readonly carParts: Record<"body" | "glass" | "wheels" | "head" | "tail", THREE.InstancedMesh>;
  private readonly seekRings: THREE.InstancedMesh;
  private readonly followRing: THREE.Mesh;
  private readonly bestPin: THREE.Group;
  private readonly destMarkers = new Map<BuildingId, { group: THREE.Group; ring: THREE.Mesh; label: THREE.Sprite }>();
  private readonly ghostCar: THREE.Group;
  private readonly ghostPath = new THREE.Group();
  private readonly ghostLabel: THREE.Sprite;
  private ghostKey = "";
  private lastTime = Number.NaN;
  private highlight: SegmentId | null = null;
  private readonly raycaster = new THREE.Raycaster();
  private readonly resizeObserver: ResizeObserver;
  private readonly timer = new THREE.Clock();
  private intro: { from: THREE.Vector3; to: THREE.Vector3; t: number } | null = null;
  private raf = 0;
  /** Adaptive quality: 0 full, 1 pixel ratio 1, 2 no shadows and pixel ratio 0.75, 3 also ~20 fps. */
  private quality = 0;
  private slowFrames = 0;
  private lastFrame = 0;
  private skip = 0;
  private disposed = false;
  private down: { x: number; y: number } | null = null;
  onPick: (s: SegmentId) => void = () => {};
  version = -1;

  constructor(private readonly host: HTMLElement, private readonly geo: LoopGeometry, private readonly reducedMotion: boolean) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", failIfMajorPerformanceCaveat: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.setAttribute("aria-hidden", "true");

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.fog = new THREE.Fog(0xd3e6f2, 520, 1500);
    this.scene.add(this.sky.group, this.hemi, this.sun, this.sun.target);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -200;
    sc.right = sc.top = 200;
    sc.near = 10;
    sc.far = 900;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;

    this.buildGround();
    this.buildRoads();
    this.buildCurbs();
    this.buildBuildings();
    this.buildTrees();
    this.buildLamps();
    this.buildLabels();

    // Cars: one instanced mesh per part, sharing each car's matrix.
    const g = carGeometries();
    const paint = new THREE.MeshPhysicalMaterial({ roughness: 0.35, metalness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x18222d, roughness: 0.08, metalness: 0.7 });
    const tyre = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.85 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xf2f2ea, emissive: 0xfff3d6, emissiveIntensity: 0 });
    const tailMat = new THREE.MeshStandardMaterial({ color: 0x7a0d0d, emissive: 0xff2a1a, emissiveIntensity: 0.3 });
    this.nightGlow.push(headMat, tailMat);
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow: boolean) => {
      const m = new THREE.InstancedMesh(geo, mat, MAX_CARS);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = shadow;
      this.scene.add(m);
      return m;
    };
    this.carParts = {
      body: inst(g.body, paint, true),
      glass: inst(g.glass, glassMat, false),
      wheels: inst(g.wheels, tyre, false),
      head: inst(g.head, headMat, false),
      tail: inst(g.tail, tailMat, false),
    };
    this.seekRings = new THREE.InstancedMesh(
      new THREE.RingGeometry(2.3, 3.0, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: SEEKING, transparent: true, opacity: 0.9, depthWrite: false }),
      MAX_CARS,
    );
    this.seekRings.count = 0;
    this.seekRings.frustumCulled = false;
    this.scene.add(this.seekRings);
    this.followRing = new THREE.Mesh(new THREE.RingGeometry(3.2, 4.2, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: FOLLOW, transparent: true, depthWrite: false }));
    this.followRing.visible = false;
    this.scene.add(this.followRing);

    this.bestPin = this.makePin(PREVIEW);
    this.scene.add(this.bestPin);

    this.ghostCar = new THREE.Group();
    const gb = new THREE.Mesh(g.body, new THREE.MeshBasicMaterial({ color: PREVIEW, transparent: true, opacity: 0.45, depthWrite: false }));
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(g.body, 30), new THREE.LineDashedMaterial({ color: 0xe9dbff, dashSize: 0.4, gapSize: 0.3 }));
    edges.computeLineDistances();
    this.ghostCar.add(gb, edges);
    this.ghostCar.scale.setScalar(1.35);
    this.ghostCar.visible = false;
    this.scene.add(this.ghostCar, this.ghostPath);
    this.ghostLabel = labelSprite("Your arrival preview", "#ffffff", "rgba(115,55,196,0.95)", 5);
    this.ghostLabel.visible = false;
    this.scene.add(this.ghostLabel);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !reducedMotion;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.06;
    this.controls.minDistance = 25;
    this.controls.maxDistance = 900;
    this.resetCamera(!reducedMotion);
    this.setTime(61500);

    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", (e) => (this.down = { x: e.clientX, y: e.clientY }));
    el.addEventListener("pointerup", (e) => {
      if (this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) < 6) this.pick(e);
      this.down = null;
    });

    // Without a GPU, start without shadows rather than wait for slow frames to prove it.
    if (this.softwareGL()) this.setQuality(2);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
    const loop = (now: number) => {
      if (this.disposed) return;
      this.raf = requestAnimationFrame(loop);
      this.adapt(now);
      if (this.quality >= 3 && this.skip++ % 3 !== 0) return;
      this.tick();
    };
    this.raf = requestAnimationFrame(loop);
  }

  // --- static world -------------------------------------------------------------------------
  private buildGround() {
    const g = this.geo.g;
    const grass = noiseTexture(11, "#6f8f4e", 0.09, 256, 2);
    grass.repeat.set(40, 40);
    this.scene.add(flat(3000, 3000, new THREE.MeshStandardMaterial({ map: grass, roughness: 1 }), new THREE.Vector3(0, 0, 0)));
    const inner = g.loop_half_size_m - g.road_width_m / 2 - 4;
    const lawnTex = noiseTexture(12, "#7da35a", 0.08, 256, 2);
    lawnTex.repeat.set(8, 8);
    this.scene.add(flat(2 * inner, 2 * inner, new THREE.MeshStandardMaterial({ map: lawnTex, roughness: 1 }), new THREE.Vector3(0, 0.04, 0)));
    const paving = (rx: number, ry: number) => {
      const t = pavingTexture();
      t.repeat.set(rx, ry);
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 });
    };
    // Walks between the towers and a paved plaza around each base.
    this.scene.add(flat(2 * inner, 6, paving(30, 1), new THREE.Vector3(0, 0.07, 0)));
    this.scene.add(flat(6, 2 * inner, paving(1, 30), new THREE.Vector3(0, 0.07, 0)));
    for (const b of g.buildings) {
      this.scene.add(flat(b.size[0] + 14, b.size[1] + 14, paving(5, 5), v3(b.center, 0.09)));
      const vertical = Math.abs(b.entrance[1] - b.center[1]) > Math.abs(b.entrance[0] - b.center[0]);
      const len = g.loop_half_size_m - 10 - (vertical ? Math.abs(b.entrance[1]) : Math.abs(b.entrance[0]));
      const mid: Vec2 = vertical
        ? [b.entrance[0], b.entrance[1] + (Math.sign(b.entrance[1]) * len) / 2]
        : [b.entrance[0] + (Math.sign(b.entrance[0]) * len) / 2, b.entrance[1]];
      this.scene.add(flat(vertical ? 4 : len, vertical ? len : 4, paving(1, 6), v3(mid, 0.08)));
    }
  }

  private buildRoads() {
    const g = this.geo.g;
    const asphaltTex = noiseTexture(21, "#34383d", 0.1, 256, 1);
    asphaltTex.repeat.set(30, 2);
    const asphalt = new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.92 });
    const walkTex = pavingTexture();
    walkTex.repeat.set(40, 1);
    const walkMat = new THREE.MeshStandardMaterial({ map: walkTex, roughness: 0.95 });
    const curbMat = new THREE.MeshStandardMaterial({ color: 0xbdb8ae, roughness: 0.9 });
    const paint = new THREE.MeshStandardMaterial({ color: 0xf4f4ef, roughness: 0.6 });
    const half = g.road_width_m / 2;
    const add = (m: THREE.Mesh, at: THREE.Vector3, rotY: number, receive = true) => {
      m.position.copy(at);
      m.rotation.y = rotY;
      m.receiveShadow = receive;
      this.scene.add(m);
      return m;
    };
    for (const r of g.roads) {
      const len = this.geo.roadLength(r.road_id);
      const heading = this.geo.heading(r.road_id);
      const at = (s: number, off = 0, h = 0) => v3(this.geo.pointAt(r.road_id, s, off), h);
      add(new THREE.Mesh(new THREE.BoxGeometry(len + g.road_width_m, 0.2, g.road_width_m), asphalt), at(len / 2, 0, 0.1), heading);
      for (const side of [1, -1]) {
        // Sidewalk with a raised curb; the inner one stops short of the corners, the outer wraps them.
        const walkLen = len + (side > 0 ? -g.road_width_m - 2 : g.road_width_m + 10);
        add(new THREE.Mesh(new THREE.BoxGeometry(walkLen, 0.32, 5), walkMat), at(len / 2, side * (half + 2.5), 0.16), heading);
        add(new THREE.Mesh(new THREE.BoxGeometry(len + (side > 0 ? -g.road_width_m : g.road_width_m), 0.36, 0.3), curbMat), at(len / 2, side * half, 0.18), heading);
        add(new THREE.Mesh(new THREE.BoxGeometry(len - 30, 0.02, 0.14), paint), at(len / 2, side * (half - 2.4), 0.215), heading, false);
      }
      // Painted arrows: the loop is one-way.
      const arrow = new THREE.ShapeGeometry(
        new THREE.Shape([[-2.2, -0.25], [0.6, -0.25], [0.6, -0.8], [2.2, 0], [0.6, 0.8], [0.6, 0.25], [-2.2, 0.25]].map(([x, y]) => new THREE.Vector2(x, y))),
      );
      for (let s = 30; s < len - 20; s += 45) {
        const m = new THREE.Mesh(arrow, paint);
        m.rotation.set(-Math.PI / 2, 0, heading, "YXZ");
        m.position.copy(at(s, 0, 0.22));
        this.scene.add(m);
      }
    }
    // Stall ticks along every curb segment.
    const tickGeo = new THREE.BoxGeometry(0.12, 0.02, 2.2);
    for (const seg of SEGMENT_IDS) {
      const s = this.geo.segment(seg);
      for (let k = 0; k <= s.capacity; k++) {
        const ss = s.from_s + (k * (s.to_s - s.from_s)) / s.capacity;
        add(new THREE.Mesh(tickGeo, paint), v3(this.geo.pointAt(s.road_id, ss, this.geo.sideOffset(seg)), 0.215), this.geo.heading(s.road_id), false);
      }
    }
    // Entry and exit approaches at the two corners, with zebra crossings.
    const stub = (from: Vec2, dir: Vec2, label: string) => {
      const len = 90;
      const rot = Math.atan2(dir[1], dir[0]);
      add(new THREE.Mesh(new THREE.BoxGeometry(len, 0.2, g.road_width_m), asphalt), v3([from[0] + (dir[0] * len) / 2, from[1] + (dir[1] * len) / 2], 0.1), rot);
      for (let i = -5; i <= 5; i++) {
        const c: Vec2 = [from[0] + dir[0] * 14 - dir[1] * i * 1.1, from[1] + dir[1] * 14 + dir[0] * i * 1.1];
        add(new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.02, 0.7), paint), v3(c, 0.215), rot, false);
      }
      const sp = labelSprite(label, "#0d1a16", "rgba(255,255,255,0.94)", 4.2);
      sp.position.copy(v3([from[0] + dir[0] * 40, from[1] + dir[1] * 40], 7));
      this.scene.add(sp);
    };
    const H = g.loop_half_size_m + half;
    const L = g.loop_half_size_m;
    stub([-H, L], [-1, 0], "E1 entry");
    stub([-L, H], [0, 1], "Exit");
    stub([H, -L], [1, 0], "E2 entry");
    stub([L, -H], [0, -1], "Exit");
  }

  private buildCurbs() {
    for (const seg of SEGMENT_IDS) {
      const s = this.geo.segment(seg);
      const len = s.to_s - s.from_s;
      const heading = this.geo.heading(s.road_id);
      // A tinted parking lane under the cars, plus a bright painted curb face.
      const lane = new THREE.Mesh(
        new THREE.BoxGeometry(len, 0.05, 2.3),
        new THREE.MeshStandardMaterial({ color: 0x888888, transparent: true, opacity: 0.5, emissive: 0x000000, roughness: 0.7, depthWrite: false }),
      );
      lane.position.copy(v3(this.geo.midpoint(seg), 0.24));
      lane.rotation.y = heading;
      lane.userData.segment = seg;
      const edge = new THREE.Mesh(new THREE.BoxGeometry(len, 0.5, 0.45), new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.5, emissive: 0x000000 }));
      edge.position.copy(v3(this.geo.midpoint(seg, 1.15), 0.3));
      edge.rotation.y = heading;
      edge.userData.segment = seg;
      edge.receiveShadow = true;
      this.curbs.set(seg, { lane, edge });
      this.scene.add(lane, edge);
      const meter = new THREE.Mesh(
        new THREE.BoxGeometry(len, 1, 1.6),
        new THREE.MeshStandardMaterial({ color: 0x888888, transparent: true, opacity: 0.8, emissive: 0x888888, emissiveIntensity: 0.25 }),
      );
      meter.position.copy(v3(this.geo.midpoint(seg), 0));
      meter.rotation.y = heading;
      meter.visible = false;
      meter.userData.segment = seg;
      this.meters.set(seg, meter);
      this.scene.add(meter);
    }
  }

  private buildBuildings() {
    const brick = ["#8b4a3b", "#7f4636", "#94543f", "#86483a"];
    const concrete = new THREE.MeshStandardMaterial({ color: 0xd7d2c8, roughness: 0.9 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x6d6f72, roughness: 0.95 });
    const tankMat = new THREE.MeshStandardMaterial({ color: 0x6a4a32, roughness: 0.9 });
    const lobbyMat = new THREE.MeshStandardMaterial({ color: 0x223040, roughness: 0.1, metalness: 0.6, emissive: 0xffe0a8, emissiveIntensity: 0 });
    this.nightGlow.push(lobbyMat);
    const solid = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
      return m;
    };
    this.geo.g.buildings.forEach((b, i) => {
      const { map, emissive } = facadeTextures(100 + i, brick[i % brick.length]);
      const side = new THREE.MeshStandardMaterial({ map, emissiveMap: emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.82 });
      this.facades.push(side);
      const mats = [side, side, roofMat, roofMat, side, side];
      const H = b.height_m * TOWER_SCALE;
      const [w, d] = b.size;
      const c = v3(b.center);
      // A cross-shaped tower: two crossing wings and a taller core, each with a parapet and a pale base.
      for (const [pw, ph, pd] of [[w * 0.94, H, d * 0.34], [w * 0.34, H * 0.93, d * 0.94], [w * 0.42, H + 4, d * 0.42]] as const) {
        solid(facadeBox(pw, ph, pd), mats, c.x, ph / 2, c.z);
        solid(new THREE.BoxGeometry(pw + 0.8, 1.2, pd + 0.8), concrete, c.x, ph + 0.4, c.z);
        solid(new THREE.BoxGeometry(pw + 0.3, 4.2, pd + 0.3), concrete, c.x, 2.1, c.z);
      }
      // Rooftop bulkhead and a timber water tank on legs.
      solid(new THREE.BoxGeometry(7, 4, 6), concrete, c.x - 3, H + 6, c.z + 2);
      solid(new THREE.CylinderGeometry(2.6, 2.6, 5, 16), tankMat, c.x + 4, H + 10, c.z - 3);
      solid(new THREE.ConeGeometry(2.9, 1.8, 16), tankMat, c.x + 4, H + 13.4, c.z - 3);
      for (const [lx, lz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]] as const) {
        solid(new THREE.CylinderGeometry(0.15, 0.15, 3.5, 6), roofMat, c.x + 4 + lx, H + 5.6, c.z - 3 + lz);
      }
      // Lobby glass and canopy at the entrance.
      const e = v3(b.entrance);
      const facesNS = Math.abs(b.entrance[1] - b.center[1]) > Math.abs(b.entrance[0] - b.center[0]);
      solid(
        new THREE.BoxGeometry(facesNS ? 12 : 1.2, 3.4, facesNS ? 1.2 : 12),
        lobbyMat,
        e.x - (facesNS ? 0 : Math.sign(e.x - c.x) * 1.5),
        1.8,
        e.z - (facesNS ? Math.sign(e.z - c.z) * 1.5 : 0),
      );
      solid(new THREE.BoxGeometry(facesNS ? 10 : 6, 0.5, facesNS ? 6 : 10), concrete, e.x, 4.4, e.z);
      const label = labelSprite(b.name, "#0d1a16", "rgba(255,255,255,0.94)", 8);
      label.position.set(c.x, H + 22, c.z);
      this.scene.add(label);
      // Destination marker: a pulsing ring at the door and a yellow name tag above the roof.
      const group = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.RingGeometry(4, 5.4, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: FOLLOW, transparent: true, depthWrite: false }));
      ring.position.set(e.x, 0.3, e.z);
      const beacon = labelSprite(`${b.name} · your destination`, "#241c00", "rgba(255,210,63,0.97)", 8);
      beacon.position.set(c.x, H + 22, c.z);
      group.add(ring, beacon);
      group.visible = false;
      this.destMarkers.set(b.building_id, { group, ring, label });
      this.scene.add(group);
    });
  }

  private buildTrees() {
    const rand = seededRandom(42);
    const g = this.geo.g;
    const spots: Vec2[] = [];
    const inside = g.loop_half_size_m - 22;
    const blocked = (x: number, y: number) =>
      g.buildings.some((b) => Math.abs(x - b.center[0]) < b.size[0] / 2 + 10 && Math.abs(y - b.center[1]) < b.size[1] / 2 + 10) || Math.abs(x) < 8 || Math.abs(y) < 8;
    for (let guard = 0; spots.length < 70 && guard < 4000; guard++) {
      const x = (rand() * 2 - 1) * inside;
      const y = (rand() * 2 - 1) * inside;
      if (!blocked(x, y)) spots.push([x, y]);
    }
    // Street trees along the outer sidewalks, then a looser ring of park trees beyond.
    const H = g.loop_half_size_m + g.road_width_m / 2 + 14;
    for (let s = -H + 12; s < H; s += 18) {
      for (const p of [[s, H], [s, -H], [H, s], [-H, s]] as Vec2[]) if (Math.abs(Math.abs(p[0]) - Math.abs(p[1])) > 20) spots.push(p);
    }
    const L = g.loop_half_size_m;
    for (let i = 0; i < 160; i++) {
      const a = rand() * Math.PI * 2;
      const r = H + 30 + rand() * 220;
      const p: Vec2 = [Math.cos(a) * r, Math.sin(a) * r];
      const nearStub = (Math.abs(p[1] - L) < 16 && p[0] < 0) || (Math.abs(p[0] + L) < 16 && p[1] > 0) || (Math.abs(p[1] + L) < 16 && p[0] > 0) || (Math.abs(p[0] - L) < 16 && p[1] < 0);
      if (!nearStub) spots.push(p);
    }
    const tg = treeGeometries();
    const n = spots.length;
    const trunks = new THREE.InstancedMesh(tg.trunk, new THREE.MeshStandardMaterial({ color: 0x5b4330, roughness: 1 }), n);
    const leafMat = new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true });
    const rounds = new THREE.InstancedMesh(tg.round, leafMat, n);
    const conifers = new THREE.InstancedMesh(tg.conifer, leafMat, n);
    // Mid-November: mostly green, with autumn yellows, oranges and reds mixed in.
    const leaves = [0x4f7f3a, 0x5d8c3e, 0x3f6e34, 0x7f9a3a, 0xc9a23a, 0xd9852b, 0xb8532a, 0x8f3b24];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    let nr = 0;
    let nc = 0;
    spots.forEach((p, i) => {
      const s = 0.85 + rand() * 0.7;
      q.setFromEuler(new THREE.Euler(0, rand() * Math.PI * 2, 0));
      m.compose(v3(p), q, new THREE.Vector3(s, s, s));
      trunks.setMatrixAt(i, m);
      if (rand() < 0.22) {
        conifers.setMatrixAt(nc, m);
        conifers.setColorAt(nc++, col.setHex(rand() < 0.5 ? 0x2f5a35 : 0x3a6a3c));
      } else {
        rounds.setMatrixAt(nr, m);
        rounds.setColorAt(nr++, col.setHex(leaves[Math.floor(rand() * leaves.length)]!));
      }
    });
    rounds.count = nr;
    conifers.count = nc;
    for (const t of [trunks, rounds, conifers]) {
      t.castShadow = t.receiveShadow = true;
      this.scene.add(t);
    }
  }

  private buildLamps() {
    const g = this.geo.g;
    const H = g.loop_half_size_m + g.road_width_m / 2 + 1.2;
    const spots: [Vec2, number][] = [];
    for (let s = -H + 20; s < H - 10; s += 36) spots.push([[s, H], -Math.PI / 2], [[s, -H], Math.PI / 2], [[H, s], Math.PI], [[-H, s], 0]);
    const pole = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.12, 0.18, 8, 6).translate(0, 4, 0),
      new THREE.MeshStandardMaterial({ color: 0x3b4148, metalness: 0.5, roughness: 0.5 }),
      spots.length,
    );
    const headMat = new THREE.MeshStandardMaterial({ color: 0xdedad0, emissive: 0xffd9a0, emissiveIntensity: 0 });
    this.nightGlow.push(headMat);
    const head = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 0.3, 0.6).translate(1.1, 8, 0), headMat, spots.length);
    const glow = glowTexture();
    const m = new THREE.Matrix4();
    const up = new THREE.Vector3(0, 1, 0);
    spots.forEach(([p, rot], i) => {
      m.makeRotationY(rot).setPosition(v3(p));
      pole.setMatrixAt(i, m);
      head.setMatrixAt(i, m);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffcf8a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
      sp.position.copy(new THREE.Vector3(2.1, 7.8, 0).applyAxisAngle(up, rot).add(v3(p)));
      sp.scale.setScalar(7);
      this.lampGlows.push(sp);
      this.scene.add(sp);
    });
    pole.castShadow = true;
    this.scene.add(pole, head);
  }

  private buildLabels() {
    for (const r of this.geo.g.roads) {
      const sp = labelSprite(`Road ${r.road_id}`, "#ffffff", "rgba(13,26,22,0.88)", 7);
      sp.position.copy(v3(this.geo.pointAt(r.road_id, this.geo.roadLength(r.road_id) / 2, -26), 5));
      this.scene.add(sp);
    }
  }

  private makePin(color: number): THREE.Group {
    const pin = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6, roughness: 0.4 });
    const head = new THREE.Mesh(new THREE.SphereGeometry(2.2, 20, 14), mat);
    head.position.y = 12;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(1.6, 5, 20).rotateX(Math.PI), mat);
    tip.position.y = 9;
    head.castShadow = tip.castShadow = true;
    pin.add(head, tip);
    pin.visible = false;
    return pin;
  }

  // --- time of day --------------------------------------------------------------------------
  private setTime(secondsOfDay: number) {
    if (Math.abs(secondsOfDay - this.lastTime) < 30) return;
    this.lastTime = secondsOfDay;
    const d = daylight(secondsOfDay);
    (this.scene.fog as THREE.Fog).color.copy(this.sky.set(d));
    const night = 1 - d.day;
    const isDay = d.day > 0.25;
    // Sun by day, a cool moon by night, so the scene keeps shape and shadows after dark.
    const dir = isDay ? d.dir : new THREE.Vector3(-0.35, 0.8, 0.45).normalize();
    this.sun.position.copy(dir.multiplyScalar(400));
    this.sun.color.set(isDay ? new THREE.Color(0xfff1dc).lerp(new THREE.Color(0xffa060), d.golden) : new THREE.Color(0x9fb6ff));
    this.sun.intensity = isDay ? 0.6 + 2.6 * d.day : 0.55;
    this.hemi.color.set(0xdfeeff).lerp(new THREE.Color(0x4a5a8a), night * 0.8);
    this.hemi.groundColor.set(0x4a5a3a).lerp(new THREE.Color(0x1a1f28), night);
    this.hemi.intensity = 0.35 + 0.9 * d.day;
    this.scene.environmentIntensity = 0.15 + 0.6 * d.day;
    this.renderer.toneMappingExposure = 1.0 + 0.25 * night;
    for (const f of this.facades) f.emissiveIntensity = 0.08 + 1.25 * night;
    for (const mat of this.nightGlow) mat.emissiveIntensity = 0.05 + 2.2 * night;
    for (const s of this.lampGlows) s.material.opacity = 0.95 * night;
  }

  // --- interaction ---------------------------------------------------------------------------
  private pick(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const targets = [...[...this.curbs.values()].flatMap((c) => [c.lane, c.edge]), ...[...this.meters.values()].filter((m) => m.visible)];
    const seg = this.raycaster.intersectObjects(targets)[0]?.object.userData.segment as SegmentId | undefined;
    if (seg) this.onPick(seg);
  }

  resetCamera(animate = false) {
    const to = new THREE.Vector3(150, 115, 185);
    this.controls.target.set(0, 12, 0);
    this.intro = animate ? { from: new THREE.Vector3(380, 360, 460), to, t: 0 } : null;
    this.camera.position.copy(animate ? this.intro!.from : to);
    this.controls.update();
  }

  streetView() {
    // Driver-height view entering at the north-west corner, looking along Road A.
    this.intro = null;
    this.camera.position.copy(v3(this.geo.pointAt("A", -40, 0), 4));
    this.controls.target.copy(v3(this.geo.pointAt("A", 80, 0), 4));
    this.controls.update();
  }

  private resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Widen the lens on tall, narrow screens so the whole loop stays in view.
    this.camera.fov = w / h < 0.9 ? 55 : 38;
    this.camera.updateProjectionMatrix();
  }

  /** Steps rendering cost down when frames are slow (weak phones, software GL), never back up. */
  private adapt(now: number) {
    const dt = this.lastFrame ? now - this.lastFrame : 0;
    this.lastFrame = now;
    if (this.quality >= 3 || dt === 0 || document.hidden) return;
    // A stalled frame counts once per 45 ms it took, so a GPU that stalls for seconds steps down at once.
    this.slowFrames = dt > 45 ? this.slowFrames + Math.floor(dt / 45) : Math.max(0, this.slowFrames - 1);
    if (this.slowFrames < 12) return;
    this.slowFrames = 0;
    this.setQuality(this.quality + 1);
  }

  private setQuality(q: number) {
    this.quality = Math.min(3, q);
    if (this.quality >= 1) this.renderer.setPixelRatio(1);
    if (this.quality >= 2) {
      this.renderer.setPixelRatio(0.75);
      this.renderer.shadowMap.enabled = false;
      this.sun.castShadow = false;
    }
    this.resize();
    this.host.dataset.quality = String(this.quality);
  }

  /** True when WebGL runs on the CPU (no GPU: some VMs, remote desktops, CI). */
  private softwareGL(): boolean {
    const gl = this.renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    return /swiftshader|llvmpipe|software/i.test(name);
  }

  private tick() {
    const dt = Math.min(0.05, this.timer.getDelta());
    const t = this.timer.elapsedTime;
    if (this.intro) {
      this.intro.t = Math.min(1, this.intro.t + dt / 1.8);
      this.camera.position.lerpVectors(this.intro.from, this.intro.to, 1 - Math.pow(1 - this.intro.t, 3));
      if (this.intro.t >= 1) this.intro = null;
    }
    if (this.highlight && !this.reducedMotion) {
      const c = this.curbs.get(this.highlight);
      if (c) (c.edge.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.6 + 0.45 * Math.sin(t * 3);
      this.bestPin.position.y = Math.sin(t * 2) * 0.8;
    }
    if (!this.reducedMotion) {
      for (const d of this.destMarkers.values()) {
        if (!d.group.visible) continue;
        const s = 1 + 0.15 * Math.sin(t * 2.5);
        d.ring.scale.set(s, 1, s);
      }
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  // --- per-frame projection -------------------------------------------------------------------
  update(u: SceneUpdate, version: number) {
    if (u.timeOfDay !== undefined) this.setTime(u.timeOfDay);
    for (const [b, d] of this.destMarkers) {
      d.group.visible = u.destination === b;
      d.label.visible = u.destination !== b;
    }
    this.highlight = u.highlight;
    for (const [seg, { lane, edge }] of this.curbs) {
      const color = new THREE.Color(u.curbColors[seg]);
      const strong = u.selected === seg || u.highlight === seg;
      const lm = lane.material as THREE.MeshStandardMaterial;
      lm.color.copy(color);
      lm.emissive.copy(color);
      lm.emissiveIntensity = strong ? 0.6 : 0.25;
      lm.opacity = strong ? 0.75 : 0.5;
      const em = edge.material as THREE.MeshStandardMaterial;
      em.color.copy(color);
      em.emissive.set(u.selected === seg ? FOLLOW : color);
      em.emissiveIntensity = u.selected === seg ? 0.9 : 0.35;
      edge.scale.set(1, strong ? 2.2 : 1, strong ? 1.6 : 1);
    }
    this.bestPin.visible = !!u.highlight;
    if (u.highlight) {
      const p = this.geo.midpoint(u.highlight, 1.2);
      this.bestPin.position.set(p[0], this.bestPin.position.y, -p[1]);
    }
    for (const [seg, meter] of this.meters) {
      const m = u.meters?.[seg];
      meter.visible = !!m;
      if (!m) continue;
      const h = Math.max(0.3, m.fraction * 10);
      meter.scale.y = h;
      meter.position.y = h / 2;
      const mat = meter.material as THREE.MeshStandardMaterial;
      mat.color.set(m.color);
      mat.emissive.set(m.color);
    }
    this.updateCars(u);
    this.updateGhost(u);
    this.version = version;
    this.host.dataset.snapshotVersion = String(version);
  }

  private updateCars(u: SceneUpdate) {
    const parts = Object.values(this.carParts);
    const { body } = this.carParts;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const scale = new THREE.Vector3();
    const pos = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);
    const ident = new THREE.Quaternion();
    const color = new THREE.Color();
    let n = 0;
    let rings = 0;
    this.followRing.visible = false;
    for (const p of u.poses ?? []) {
      if (n >= MAX_CARS) break;
      const h = hashId(p.id);
      // About one car in four is a taller, longer SUV.
      const suv = h % 4 === 0;
      scale.set(suv ? 1.08 : 1, suv ? 1.18 : 1, suv ? 1.06 : 1);
      q.setFromAxisAngle(up, p.heading);
      pos.set(p.x, 0.2, -p.y);
      m.compose(pos, q, scale);
      for (const part of parts) part.setMatrixAt(n, m);
      const followed = p.id === u.followId;
      body.setColorAt(n, color.setHex(followed ? FOLLOW : PAINT[h % PAINT.length]!));
      if (p.state === "seeking" && !followed) {
        m.compose(pos.setY(0.26), ident, one);
        this.seekRings.setMatrixAt(rings++, m);
      }
      if (followed) {
        this.followRing.visible = true;
        this.followRing.position.set(p.x, 0.3, -p.y);
      }
      n++;
    }
    for (const part of parts) {
      part.count = n;
      part.instanceMatrix.needsUpdate = true;
    }
    if (body.instanceColor) body.instanceColor.needsUpdate = true;
    this.seekRings.count = rings;
    this.seekRings.instanceMatrix.needsUpdate = true;
    this.host.dataset.carCount = String(n);
  }

  private updateGhost(u: SceneUpdate) {
    const on = !!u.ghost;
    this.ghostCar.visible = this.ghostLabel.visible = this.ghostPath.visible = on;
    if (!u.ghost) return;
    this.ghostCar.position.copy(v3(u.ghost.at, 0.2));
    this.ghostCar.rotation.y = u.ghost.heading;
    this.ghostLabel.position.copy(v3(u.ghost.at, 8));
    const key = JSON.stringify(u.ghost.points);
    if (key === this.ghostKey) return;
    this.ghostKey = key;
    this.ghostPath.clear();
    const mat = new THREE.MeshBasicMaterial({ color: PREVIEW, transparent: true, opacity: 0.85, depthWrite: false });
    const dash = new THREE.BoxGeometry(1, 0.12, 1.2);
    const pts = u.ghost.points;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // Dashes along each leg: a suggested route, drawn differently from any real movement.
      for (let d = 0; d < len - 1; d += 6) {
        const seg = Math.min(3.5, len - d);
        const f = (d + seg / 2) / len;
        const m = new THREE.Mesh(dash, mat);
        m.scale.x = seg;
        m.position.copy(v3([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], 0.32));
        m.rotation.y = Math.atan2(b[1] - a[1], b[0] - a[0]);
        this.ghostPath.add(m);
      }
    }
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.scene.environment?.dispose();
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
