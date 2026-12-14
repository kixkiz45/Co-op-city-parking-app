/**
 * Falling rain or snow in a box around the camera, so it is always close to the viewer.
 * Rain is short streaks; snow is soft drifting flakes. The count scales with the graphics quality.
 */
import * as THREE from "three";

const BOX = 110;
const TOP = 70;

/** A soft round flake, so snow is not drawn as squares. */
function flake(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d");
  if (g) {
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.5, "rgba(255,255,255,0.8)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
  }
  return new THREE.CanvasTexture(c);
}

export class Precipitation {
  readonly group = new THREE.Group();
  private readonly rain: THREE.LineSegments;
  private readonly snow: THREE.Points;
  private readonly seeds: Float32Array;
  private readonly max: number;
  private kind: "rain" | "snow" | null = null;
  private count = 0;
  private t = 0;

  constructor(max = 7000) {
    this.max = max;
    this.seeds = new Float32Array(max * 3);
    for (let i = 0; i < this.seeds.length; i++) this.seeds[i] = Math.random();
    const rg = new THREE.BufferGeometry();
    rg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(max * 6), 3).setUsage(THREE.DynamicDrawUsage));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xaabbcc, transparent: true, opacity: 0.6, depthWrite: false }));
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.snow = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.6, map: flake(), transparent: true, opacity: 0.9, depthWrite: false }));
    for (const o of [this.rain, this.snow]) {
      o.frustumCulled = false;
      o.visible = false;
      o.raycast = () => {};
      this.group.add(o);
    }
  }

  /** What is falling and how much of the budget to use (0..1 of `max`). */
  set(kind: "rain" | "snow" | null, share: number) {
    this.kind = kind;
    this.count = kind ? Math.round(this.max * Math.max(0, Math.min(1, share))) : 0;
    this.rain.visible = kind === "rain" && this.count > 0;
    this.snow.visible = kind === "snow" && this.count > 0;
    this.rain.geometry.setDrawRange(0, this.count * 2);
    this.snow.geometry.setDrawRange(0, this.count);
  }

  get drawn(): number {
    return this.count;
  }

  /** Moves every drop on by `dt` seconds around `center` (the camera). With `frozen`, drops hang still (reduced motion). */
  update(dt: number, center: THREE.Vector3, frozen: boolean) {
    if (!this.kind || !this.count) return;
    if (!frozen) this.t += dt;
    const s = this.seeds;
    const rain = this.kind === "rain";
    const fall = rain ? 26 : 1.3;
    const attr = (rain ? this.rain : this.snow).geometry.getAttribute("position") as THREE.BufferAttribute;
    const a = attr.array as Float32Array;
    for (let i = 0; i < this.count; i++) {
      const sx = s[i * 3]!;
      const sy = s[i * 3 + 1]!;
      const sz = s[i * 3 + 2]!;
      // Each drop falls through the box on its own phase and wraps back to the top.
      // The box spans from the ground (or 35 m under a high camera) up to 35 m above the camera.
      const floor = Math.max(0, center.y - 35);
      const y = floor + TOP - ((sy * TOP + this.t * fall * (0.8 + 0.4 * sz)) % TOP);
      // Snow drifts sideways a little; rain leans with a light wind.
      const drift = rain ? (floor + TOP - y) * 0.08 : Math.sin(this.t * 0.7 + sx * 40) * 1.2;
      const x = center.x + (sx - 0.5) * BOX + drift;
      const z = center.z + (sz - 0.5) * BOX + (rain ? 0 : Math.cos(this.t * 0.5 + sz * 30) * 1.2);
      if (rain) {
        a.set([x, y, z, x - 0.15, y + 1.6, z], i * 6);
      } else {
        a.set([x, y, z], i * 3);
      }
    }
    attr.needsUpdate = true;
  }

  dispose() {
    this.rain.geometry.dispose();
    this.snow.geometry.dispose();
    (this.rain.material as THREE.Material).dispose();
    (this.snow.material as THREE.Material).dispose();
  }
}
