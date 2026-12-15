import type { Pavement } from "./pavement";
/**
 * Detailed pedestrians: Microsoft Rocketbox people (MIT) walking and jogging along the paths.
 *
 * The scene keeps its cheap instanced figures for everyone; this module swaps the people nearest
 * the camera for real, animated characters. Each character has two detail levels on one skeleton:
 * the near one (about 3,000 triangles) close up and the far one (about 700) further out, whose
 * animation updates every third frame. Characters off screen or far away are not drawn at all.
 * Loaded lazily, after the map is up, so the first view is never slower.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { Mover } from "./ambient";

export interface CastMember {
  id: string;
  sex: "f" | "m";
  age: "adult" | "child";
  role: "walker" | "jogger";
  skin: "native" | "brown" | "deep" | "none";
  lods: [string, string];
}

interface Manifest {
  source: string;
  clips: string;
  people: CastMember[];
}

/** Natural pace of the Rocketbox clips, metres per second, before root motion was removed. */
const CLIP_SPEED = { walk: 0.82, jog: 2.4 };
const NEAR_M = 55;
const DRAW_M = 160;
const FAR_EVERY = 3;

/** Orders the cast so that any leading slice keeps the overall mix of skin tones, ages and roles. */
export function mixOrder(people: readonly CastMember[], share = 0.55): CastMember[] {
  const darker = people.filter((p) => p.skin !== "none");
  const lighter = people.filter((p) => p.skin === "none");
  const out: CastMember[] = [];
  let d = 0;
  let l = 0;
  while (out.length < people.length) {
    const wantDark = d < darker.length && (l >= lighter.length || d < share * (out.length + 1));
    out.push(wantDark ? darker[d++]! : lighter[l++]!);
  }
  return out;
}

const vertex = new THREE.Vector3();
type Sole = {mesh:THREE.SkinnedMesh;index:number};
function soleSamples(root:THREE.Object3D): Sole[] {
  root.updateMatrixWorld(true);
  const cells = new Map<string,Sole & {y:number}>();
  root.traverse(obj=>{
    if (!(obj instanceof THREE.SkinnedMesh)) return;
    const count=obj.geometry.getAttribute("position").count;
    for (let index=0;index<count;index++) {
      obj.getVertexPosition(index,vertex).applyMatrix4(obj.matrixWorld);
      const key=Math.floor(vertex.x/.065)+","+Math.floor(vertex.z/.065);
      if (!cells.has(key) || vertex.y<cells.get(key)!.y) cells.set(key,{mesh:obj,index,y:vertex.y});
    }
  });
  const floor=Math.min(...[...cells.values()].map(p=>p.y));
  return [...cells.values()].filter(p=>p.y<floor+.09);
}

interface Person {
  member: CastMember;
  levels: { soles:Sole[]; root: THREE.Object3D; mixer: THREE.AnimationMixer; walk: THREE.AnimationAction; jog: THREE.AnimationAction }[];
  mover: number | null;
  farDt: number;
}

export class Crowd {
  private readonly group = new THREE.Group();
  private readonly people: Person[] = [];
  private wanted = 0;
  private frame = 0;
  private disposed = false;
  private readonly frustum = new THREE.Frustum();
  private readonly projScreen = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), 1.2);
  /** Mover keys currently drawn as detailed people (the instanced figure hides for these). */
  readonly detailed = new Set<number>();

  constructor(
    scene: THREE.Scene,
    private readonly baseUrl: string,
    private readonly pavement: Pavement,
  ) {
    this.group.name = "crowd";
    scene.add(this.group);
  }

  /** Loads (or keeps) the first `n` people of the mix. Safe to call repeatedly; never loads twice. */
  async setCount(n: number): Promise<void> {
    this.wanted = n;
    if (n <= this.people.length) return;
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const manifest: Manifest = await fetch(`${this.baseUrl}manifest.json`).then((r) => r.json());
    const clips = (await loader.loadAsync(`${this.baseUrl}${manifest.clips}`)).animations;
    for(const animation of clips)animation.tracks=animation.tracks.filter(track=>track.name!=="MotionExtractionHelper.position");
    const clip = (name: string) => clips.find((c) => c.name === name)!;
    // The clips carry adult bone offsets; children take only the joint rotations so they keep their own proportions.
    const childClip = new Map<string, THREE.AnimationClip>();
    const clipFor = (name: string, age: CastMember["age"]) => {
      if (age === "adult") return clip(name);
      if (!childClip.has(name)) {
        const c = clip(name).clone();
        c.tracks = c.tracks.filter((t) => t.name.endsWith(".quaternion"));
        childClip.set(name, c);
      }
      return childClip.get(name)!;
    };
    for (const member of mixOrder(manifest.people).slice(this.people.length, n)) {
      if (this.disposed || this.people.length >= this.wanted) return;
      const levels = await Promise.all(
        member.lods.map(async (file, lod) => {
          const root = (await loader.loadAsync(`${this.baseUrl}${file}`)).scene;
          root.traverse((o) => {
            const m = o as THREE.SkinnedMesh;
            if (m.isSkinnedMesh) {
              m.frustumCulled = false; // culled per person below, by a sphere around them
              m.castShadow = lod === 0;
            }
            o.raycast = () => {};
          });
          root.visible = false;
          this.group.add(root);
          const mixer = new THREE.AnimationMixer(root);
          const sex = member.sex;
          const walk = mixer.clipAction(clipFor(`walk_${sex}`, member.age));
          const jog = mixer.clipAction(clipFor(`jog_${sex}`, member.age));
          walk.play();
          return { root, mixer, walk, jog, soles:soleSamples(root) };
        }),
      );
      this.people.push({ member, levels, mover: null, farDt: 0 });
    }
  }

  get loaded(): number {
    return this.people.length;
  }

  /**
   * Places the active people on the movers nearest the camera. `dt` is seconds since the last frame.
   * Returns nothing; read `detailed` for which movers are now drawn by a character.
   */
  update(movers: readonly Mover[], camera: THREE.Camera, dt: number, frozen: boolean): void {
    this.frame++;
    this.detailed.clear();
    const active = this.people.slice(0, this.wanted);
    for (const p of this.people.slice(this.wanted)) this.hide(p);
    if (!active.length) return;
    this.projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreen);
    const cam = camera.position;
    const byKey = new Map<number, Mover>();
    const near: { m: Mover; d: number }[] = [];
    for (const m of movers) {
      byKey.set(m.key, m);
      const d = Math.hypot(m.x - cam.x, -m.y - cam.z);
      if (d > DRAW_M) continue;
      this.sphere.center.set(m.x, 1, -m.y);
      if (!this.frustum.intersectsSphere(this.sphere)) continue;
      near.push({ m, d });
    }
    near.sort((a, b) => a.d - b.d);
    const chosen = new Set(near.slice(0, active.length).map((n) => n.m.key));
    // Keep people on the movers they already follow, so nobody swaps clothes mid-stride.
    for (const p of active) if (p.mover !== null && !chosen.has(p.mover)) p.mover = null;
    const taken = new Set(active.map((p) => p.mover).filter((k): k is number => k !== null));
    for (const key of chosen) {
      if (taken.has(key)) continue;
      const m = byKey.get(key)!;
      const free = active.filter((p) => p.mover === null);
      const fit = free.find((p) => (p.member.role === "jogger") === !!m.jog && p.member.age === "adult") ?? free.find((p) => !m.jog || p.member.age === "adult") ?? free[0];
      if (!fit) break;
      fit.mover = key;
      taken.add(key);
    }
    for (const p of active) {
      const m = p.mover === null ? undefined : byKey.get(p.mover);
      if (!m) {
        this.hide(p);
        continue;
      }
      this.detailed.add(m.key);
      const d = Math.hypot(m.x - cam.x, -m.y - cam.z);
      const lod = d < NEAR_M ? 0 : 1;
      p.levels.forEach((l, i) => (l.root.visible = i === lod));
      const level = p.levels[lod]!;
      level.root.position.set(m.x, this.pavement.height(m.x,-m.y), -m.y);
      level.root.rotation.y = m.heading + Math.PI / 2;
      const running = !!m.jog;
      const action = running ? level.jog : level.walk;
      if (!action.isRunning()) {
        (running ? level.walk : level.jog).stop();
        action.play();
      }
      action.timeScale = (m.speed ?? 1.3) / (running ? CLIP_SPEED.jog : CLIP_SPEED.walk);
      if (!frozen && lod === 0) level.mixer.update(dt);
      else if (!frozen) {
        p.farDt += dt;
        if (this.frame % FAR_EVERY === 0) {
          level.mixer.update(p.farDt);
          p.farDt = 0;
        }
      }
      level.root.updateMatrixWorld(true);
      let lift = -Infinity;
      for (const {mesh,index} of level.soles) {
        mesh.getVertexPosition(index,vertex).applyMatrix4(mesh.matrixWorld);
        lift=Math.max(lift,this.pavement.height(vertex.x,vertex.z)+.008-vertex.y);
      }
      if (Number.isFinite(lift)) level.root.position.y += running ? Math.max(0,lift) : lift;
    }
  }

  private hide(p: Person) {
    p.mover = null;
    for (const l of p.levels) l.root.visible = false;
  }

  dispose() {
    this.disposed = true;
    this.group.removeFromParent();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) {
        (mat as THREE.MeshStandardMaterial).map?.dispose();
        mat.dispose();
      }
    });
  }
}
