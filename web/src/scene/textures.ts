/**
 * Procedural canvas textures for the 3D scene. Everything is drawn at start-up from a seed:
 * no image files, no network.
 */
import * as THREE from "three";

export function seededRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

function toTexture(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** One facade tile covers this many metres; geometry UVs are written in these units. */
export const FACADE_TILE = { bays: 8, floors: 12, bayM: 3.2, floorM: 3.0 } as const;
export const FACADE_TILE_W = FACADE_TILE.bays * FACADE_TILE.bayM;
export const FACADE_TILE_H = FACADE_TILE.floors * FACADE_TILE.floorM;

/**
 * Brick tower facade: a day map (brick, window glass, concrete floor slabs) and an emissive map
 * with a random share of warmly lit windows for dusk and night.
 */
export function facadeTextures(seed: number, brick = "#8b4a3b"): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const px = 32;
  const W = FACADE_TILE.bays * px;
  const H = FACADE_TILE.floors * px;
  const [dc, d] = canvas(W, H);
  const [ec, e] = canvas(W, H);
  const rand = seededRandom(seed);
  d.fillStyle = brick;
  d.fillRect(0, 0, W, H);
  // Brick grain.
  for (let i = 0; i < 2600; i++) {
    const v = Math.floor(rand() * 40) - 20;
    d.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 220 : 0},${v > 0 ? 200 : 0},${Math.abs(v) / 260})`;
    d.fillRect(Math.floor(rand() * W), Math.floor(rand() * H), 3, 1);
  }
  e.fillStyle = "#000";
  e.fillRect(0, 0, W, H);
  const warm = ["#ffd08a", "#ffe2a8", "#ffc46e", "#fff0cf", "#cfe2ff"];
  for (let f = 0; f < FACADE_TILE.floors; f++) {
    const y = f * px;
    // Concrete floor slab line.
    d.fillStyle = "rgba(225,214,196,0.85)";
    d.fillRect(0, y + px - 4, W, 3);
    for (let b = 0; b < FACADE_TILE.bays; b++) {
      const x = b * px;
      const wx = x + 6;
      const wy = y + 7;
      const ww = px - 12;
      const wh = px - 15;
      const g = d.createLinearGradient(wx, wy, wx + ww, wy + wh);
      g.addColorStop(0, "#3c5266");
      g.addColorStop(0.55, "#22303d");
      g.addColorStop(1, "#4a6176");
      d.fillStyle = g;
      d.fillRect(wx, wy, ww, wh);
      d.fillStyle = "rgba(240,235,225,0.9)";
      d.fillRect(wx - 1, wy + wh, ww + 2, 2); // sill
      d.fillRect(wx + ww / 2 - 0.5, wy, 1, wh); // mullion
      if (rand() < 0.34) {
        const c = warm[Math.floor(rand() * warm.length)]!;
        e.fillStyle = c;
        e.globalAlpha = 0.55 + rand() * 0.45;
        e.fillRect(wx, wy, ww, wh);
        e.globalAlpha = 1;
        // A drawn blind on some lit windows.
        if (rand() < 0.4) {
          e.fillStyle = "rgba(0,0,0,0.45)";
          e.fillRect(wx, wy, ww, wh * (0.3 + rand() * 0.4));
        }
      }
    }
  }
  return { map: toTexture(dc), emissive: toTexture(ec) };
}

/** Low-contrast noise used for grass, asphalt and paving. */
export function noiseTexture(seed: number, base: string, spread: number, size = 256, speckle = 1): THREE.CanvasTexture {
  const [c, ctx] = canvas(size, size);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  const rand = seededRandom(seed);
  for (let i = 0; i < size * size * 0.18; i++) {
    const v = (rand() * 2 - 1) * spread;
    ctx.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    ctx.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), speckle, speckle);
  }
  return toTexture(c);
}

/** A weathered pair of painted keys and regulation lines on the existing court footprint. */
export function courtTexture(): THREE.CanvasTexture {
  const [surface, ctx] = canvas(512, 896);
  ctx.fillStyle = "#69776c";
  ctx.fillRect(0, 0, 512, 896);
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#e5dfc9";
  ctx.strokeRect(18, 18, 476, 860);
  ctx.beginPath();
  ctx.moveTo(18, 448);
  ctx.lineTo(494, 448);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(256, 448, 54, 0, Math.PI * 2);
  ctx.stroke();
  for (const reverse of [false, true]) {
    ctx.save();
    if (reverse) {
      ctx.translate(512, 896);
      ctx.rotate(Math.PI);
    }
    ctx.fillStyle = "#976956";
    ctx.fillRect(181, 18, 150, 165);
    ctx.strokeRect(181, 18, 150, 165);
    ctx.beginPath();
    ctx.arc(256, 183, 57, 0, Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(256, 57, 199, 0, Math.PI);
    ctx.stroke();
    ctx.restore();
  }
  return toTexture(surface);
}

/** Square paving slabs. */
export function pavingTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(128, 128);
  ctx.fillStyle = "#cfcac0";
  ctx.fillRect(0, 0, 128, 128);
  const rand = seededRandom(7);
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      const v = 200 + Math.floor(rand() * 18);
      ctx.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
      ctx.fillRect(x * 32 + 1, y * 32 + 1, 30, 30);
    }
  return toTexture(c);
}

/** Rounded pill label drawn to a sprite; the sprite is as wide as its text. */
export function labelSprite(text: string, fg: string, bg: string, height = 6): THREE.Sprite {
  const font = "700 64px 'Figtree Variable', system-ui, sans-serif";
  const probe = document.createElement("canvas").getContext("2d")!;
  probe.font = font;
  const w = Math.ceil(probe.measureText(text).width + 72);
  const [c, ctx] = canvas(w, 128);
  ctx.font = font;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(2, 14, w - 4, 100, 50);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if(bg==="transparent"){
    ctx.strokeStyle="rgba(8,21,35,.9)";
    ctx.lineWidth=12;
    ctx.lineJoin="round";
    ctx.strokeText(text,w/2,68);
  }
  ctx.fillText(text, w / 2, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // Screen-sized: labels stay readable at any zoom (height 6 is about 2.5% of the view's height).
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
  sprite.layers.set(1);
  const k = 0.0042;
  sprite.scale.set((height * k * w) / 128, height * k, 1);
  sprite.renderOrder = 10;
  return sprite;
}

/** Soft radial glow for street lamps and markers (additive). */
export function glowTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,255,255,0.55)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Painted open-space pad: a glowing stall outline with a "P", drawn white so instances can tint it. */
export function openPadTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(128, 320);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.roundRect(12, 12, 104, 296, 22);
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.28)";
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = "800 96px 'Figtree Variable', system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("P", 64, 164);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Vertical fade for light beams over open spaces (bright at the base). */
export function beamTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(4, 128);
  const g = ctx.createLinearGradient(0, 128, 0, 0);
  g.addColorStop(0, "rgba(255,255,255,0.95)");
  g.addColorStop(0.35, "rgba(255,255,255,0.35)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Draws a street callout (street name, then one row per curb side with a colour dot and its value,
 * with a narrow text halo) into `target`, reusing the canvas. Returns [width, height] in pixels.
 */
export function drawCallout(target: HTMLCanvasElement, street: string, rows: { side: string; value: string; color: string }[]): [number, number] {
  const title = "800 44px 'Figtree Variable', system-ui, sans-serif";
  const label = "700 40px 'Figtree Variable', system-ui, sans-serif";
  const big = "800 52px 'Space Grotesk Variable', 'Figtree Variable', system-ui, sans-serif";
  const ctx = target.getContext("2d")!;
  ctx.font = title;
  let w = ctx.measureText(street).width;
  for (const r of rows) {
    ctx.font = label;
    const a = ctx.measureText(r.side).width;
    ctx.font = big;
    w = Math.max(w, 44 + a + 28 + ctx.measureText(r.value).width);
  }
  w = Math.ceil(w + 56);
  const rowH = 62;
  const boxH = 72 + rows.length * rowH + 12;
  const h = boxH + 36;
  target.width = w;
  target.height = h;
  ctx.clearRect(0, 0, w, h);
  // Leave the map visible between glyphs, even over a bright roof.
  ctx.strokeStyle="rgba(8,21,35,.90)";
  ctx.lineJoin="round";
  ctx.lineWidth=9;
  const write=(text:string,x:number,y:number)=>{
    ctx.strokeText(text,x,y);
    ctx.fillText(text,x,y);
  };
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = title;
  ctx.fillStyle = "#ffffff";
  write(street, 28, 44);
  rows.forEach((r, i) => {
    const y = 72 + i * rowH + rowH / 2;
    ctx.fillStyle = r.color;
    ctx.beginPath();
    ctx.arc(42, y, 13, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fill();
    ctx.font = label;
    ctx.fillStyle = "#f5faff";
    write(r.side, 66, y);
    ctx.textAlign = "right";
    ctx.font = big;
    ctx.fillStyle = r.color;
    write(r.value, w - 28, y + 2);
    ctx.textAlign = "left";
  });
  return [w, h];
}
