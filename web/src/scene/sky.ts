/**
 * Time of day for the scene, driven by the scenario clock (seconds after local midnight).
 * A rough mid-November sun for New York: up about 6:40 AM, down about 4:35 PM, low in the south.
 * It sets the mood only; nothing in the forecast depends on it.
 */
import * as THREE from "three";

const SUNRISE_H = 6.67;
const SUNSET_H = 16.58;
const MAX_ELEV = (32 * Math.PI) / 180;

export interface Daylight {
  /** Sun elevation in radians (negative below the horizon). */
  elev: number;
  /** Direction toward the sun in scene space (x east, y up, z south). */
  dir: THREE.Vector3;
  moonDir: THREE.Vector3;
  /** 0 at night, 1 in full day. */
  day: number;
  /** 0 outside dusk/dawn, peaks near sunrise and sunset. */
  golden: number;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function daylight(secondsOfDay: number): Daylight {
  const h = (((secondsOfDay % 86400) + 86400) % 86400) / 3600;
  const span = SUNSET_H - SUNRISE_H;
  const phase = (h - SUNRISE_H) / span; // 0 at sunrise, 1 at sunset
  const elev = phase >= 0 && phase <= 1 ? MAX_ELEV * Math.sin(Math.PI * phase) : -0.25 * Math.min(1, Math.min(Math.abs(phase), Math.abs(phase - 1)) * 4);
  // Azimuth from east (sunrise) through south to west (sunset).
  const az = Math.PI * Math.min(1, Math.max(0, phase));
  const flat = Math.cos(elev);
  const dir = new THREE.Vector3(Math.cos(az) * flat, Math.sin(elev), Math.sin(az) * flat).normalize();
  const day = smooth(-0.1, 0.16, elev);
  const golden = smooth(-0.14, 0.0, elev) * (1 - smooth(0.05, 0.3, elev));
  // A synthetic evening moon rises in the east and crosses south around midnight.
  const lunarAngle = (h - 18) * Math.PI / 12;
  const moonDir = new THREE.Vector3(Math.cos(lunarAngle), 0.8 * Math.sin(lunarAngle), 0.6 * Math.sin(lunarAngle));
  return { elev, dir, moonDir, day, golden };
}

const C = (hex: number) => new THREE.Color(hex);
const PAL = {
  night: { top: C(0x070d22), horizon: C(0x22305a), ground: C(0x10161c) },
  dusk: { top: C(0x24315f), horizon: C(0xf09a6a), ground: C(0x3a3330) },
  day: { top: C(0x4f8fd6), horizon: C(0xd3e6f2), ground: C(0x7d8b6d) },
};

export function skyColors(d: Daylight) {
  const mix = (k: "top" | "horizon" | "ground") => {
    const a = PAL.night[k].clone().lerp(PAL.dusk[k], smooth(-0.2, -0.02, d.elev));
    return a.lerp(PAL.day[k], smooth(0.02, 0.28, d.elev));
  };
  return { top: mix("top"), horizon: mix("horizon"), ground: mix("ground") };
}

/** Vertex-coloured sky dome plus a few stars that fade in after dusk. */
export class SkyDome {
  readonly group = new THREE.Group();
  private readonly geo: THREE.SphereGeometry;
  readonly environment: THREE.Texture;
  private readonly sunDisc: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private readonly moon: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private readonly cloudLayer:THREE.Mesh;
  private readonly clouds: THREE.MeshBasicMaterial;
  private readonly stars: THREE.Points;

  constructor(radius = 1600) {
    this.geo = new THREE.SphereGeometry(radius, 32, 16);
    this.geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(this.geo.attributes.position!.count * 3), 3));
    const dome = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    dome.renderOrder = -1;
    this.group.add(dome);
    const sky = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}neighborhood/sky.webp`);
    sky.colorSpace = THREE.SRGBColorSpace;
    this.environment = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}neighborhood/sky.webp`);
    this.environment.mapping = THREE.EquirectangularReflectionMapping;
    this.environment.colorSpace = THREE.SRGBColorSpace;
    this.sunDisc = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.00465, 24, 12),
      new THREE.MeshBasicMaterial({color: 0xfff2cc, fog: false, toneMapped: false}));
    this.group.add(this.sunDisc);
    const lunarSurface = new THREE.SphereGeometry(radius * 0.006, 48, 32);
    const normals = lunarSurface.getAttribute("normal");
    const shades = [];
    for (let i = 0; i < normals.count; i++) {
      const x = normals.getX(i), y = normals.getY(i), z = normals.getZ(i);
      const maria = Math.sin(9*x + 2*y) * Math.cos(7*y - 4*z) + 0.4*Math.sin(17*z + 5*x);
      const shade = 0.81 + 0.13*maria;
      shades.push(shade, shade * 0.97, shade * 0.91);
    }
    lunarSurface.setAttribute("color", new THREE.Float32BufferAttribute(shades, 3));
    this.moon = new THREE.Mesh(lunarSurface, new THREE.MeshBasicMaterial({vertexColors:true, fog:false, toneMapped:false}));
    this.group.add(this.moon);
    this.clouds = new THREE.MeshBasicMaterial({
      map: sky, side: THREE.BackSide, fog: false, transparent: true, depthWrite: false, toneMapped: false,
    });
    const cloudLayer = new THREE.Mesh(this.geo, this.clouds);
    this.cloudLayer=cloudLayer;
    cloudLayer.renderOrder = -1;
    this.group.add(cloudLayer);
    const pts: number[] = [];
    let s = 99;
    const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 420; i++) {
      const az = r() * Math.PI * 2;
      const el = 0.12 + r() * 1.3;
      pts.push(Math.cos(az) * Math.cos(el) * radius * 0.95, Math.sin(el) * radius * 0.95, Math.sin(az) * Math.cos(el) * radius * 0.95);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.group.add(this.stars);
  }

  /** Sets the sky for the time of day; `overcast` (0..1) greys it over and hides the sun, moon and stars. */
  set(d: Daylight, overcast = 0, seconds=0) {
    this.cloudLayer.visible=d.day>.015;
    this.cloudLayer.rotation.y=seconds*Math.PI/21600;
    this.moon.visible = d.moonDir.y > 0;
    this.moon.position.copy(d.moonDir).multiplyScalar(this.geo.parameters.radius * 0.93);
    this.sunDisc.visible = d.elev > 0 && overcast < 0.5;
    this.moon.visible &&= overcast < 0.5;
    this.sunDisc.position.copy(d.dir).multiplyScalar(this.geo.parameters.radius * 0.96);
    this.sunDisc.material.color.set(0xfff7e1).lerp(new THREE.Color(0xffa35b), d.golden);
    this.clouds.opacity = d.day * 0.95;
    this.clouds.color.set(0xffffff).lerp(new THREE.Color(0xffcda1), d.golden * 0.7 * (1 - overcast)).lerp(new THREE.Color(0x9aa1a8), overcast);
    const grey = new THREE.Color(0x8e979f).multiplyScalar(0.18 + 0.82 * d.day);
    const { top, horizon, ground } = skyColors(d);
    const pos = this.geo.attributes.position!;
    const col = this.geo.attributes.color!;
    const radius = this.geo.parameters.radius;
    const c = new THREE.Color();
    const sunGlow = new THREE.Color(0xffb27a);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / radius;
      if (y >= 0) c.copy(horizon).lerp(top, Math.pow(y, 0.55));
      else c.copy(horizon).lerp(ground, Math.min(1, -y * 4));
      // Warm halo toward the sun near the horizon at dusk.
      const dx = pos.getX(i) / radius;
      const dz = pos.getZ(i) / radius;
      const toward = Math.max(0, dx * d.dir.x + dz * d.dir.z);
      c.lerp(sunGlow, d.golden * Math.pow(toward, 6) * Math.max(0, 1 - Math.abs(y) * 2.5) * 0.8);
      c.lerp(grey, overcast * 0.85);
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
    (this.stars.material as THREE.PointsMaterial).opacity = 0.85 * (1 - smooth(-0.2, -0.05, d.elev)) * (1 - overcast);
    return horizon.clone().lerp(grey, overcast * 0.85);
  }
}
