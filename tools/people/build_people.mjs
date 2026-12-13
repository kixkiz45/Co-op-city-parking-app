/**
 * Builds the app's pedestrians from Microsoft Rocketbox (MIT, https://github.com/microsoft/Microsoft-Rocketbox).
 *
 *   cd tools/people && npm install
 *   node build_people.mjs /path/to/Microsoft-Rocketbox
 *
 * For each person in cast.json it writes two skinned GLBs to web/public/people/:
 *   <id>.glb       near detail: about 3,000 triangles, 512 px textures
 *   <id>.lod1.glb  far detail: about 700 triangles, 128 px textures
 * Both share the Rocketbox skeleton, so one set of clips (clips.glb: walk and jog, root motion
 * removed so the app moves people itself) animates every person at either detail level.
 * Normal and specular maps are dropped; meshes are meshopt-compressed and quantized.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { dedup, mergeDocuments, meshopt, prune, quantize, simplify, weld } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const out = join(root, "web/public/people");
const src = process.argv[2];
if (!src || !existsSync(join(src, "Assets/Avatars"))) {
  console.error("usage: node build_people.mjs /path/to/Microsoft-Rocketbox");
  process.exit(2);
}
const FBX2GLTF = join(here, "node_modules/fbx2gltf/bin", process.platform === "darwin" ? "Darwin" : process.platform === "win32" ? "Windows_NT" : "Linux", process.platform === "win32" ? "FBX2glTF.exe" : "FBX2glTF");
const tmp = join(here, ".work");
mkdirSync(tmp, { recursive: true });
mkdirSync(out, { recursive: true });

const LODS = [
  { suffix: "", tris: 3000, tex: 512 },
  { suffix: ".lod1", tris: 700, tex: 128 },
];
const CLIPS = [
  ["walk_f", "f_walk_slow_01"],
  ["walk_m", "m_walk_slow_01"],
  ["jog_f", "f_run_slow_01"],
  ["jog_m", "m_run_slow_01"],
];

await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ "meshopt.encoder": MeshoptEncoder });

const fbxToGlb = (fbx, name) => {
  const base = join(tmp, name);
  execFileSync(FBX2GLTF, ["--binary", "--input", fbx, "--output", base], { stdio: "pipe" });
  return `${base}.glb`;
};
const texture = (tga, tone, size, png) => {
  const dst = join(tmp, `${Math.random().toString(36).slice(2)}.${png ? "png" : "jpg"}`);
  execFileSync("python3", [join(here, "skin.py"), tga, dst, png ? "none-rgba" : tone, String(size)], { stdio: "pipe" });
  return readFileSync(dst);
};
const triangles = (doc) => doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0);

async function person(p) {
  const dir = join(src, "Assets/Avatars", p.source);
  const fbx = readdirSync(join(dir, "Export")).find((f) => f.endsWith(".fbx") && !f.includes("facial"));
  const tex = readdirSync(join(dir, "Textures"));
  const raw = fbxToGlb(join(dir, "Export", fbx), p.id);
  const sizes = [];
  for (const lod of LODS) {
    const doc = await io.read(raw);
    const r = doc.getRoot();
    // Children's skeletons are named Bip02; the clips target Bip01 bones by name.
    for (const n of r.listNodes()) n.setName(n.getName().replace(/^Bip0\d\b/, "Bip01"));
    for (const t of r.listTextures()) t.dispose();
    for (const m of r.listMaterials()) {
      // Rocketbox names materials <prefix>_body, <prefix>_head and <prefix>_opacity (hair, lashes).
      const part = m.getName().split("_").pop();
      const file = tex.find((f) => f.endsWith(`_${part}_color.tga`));
      m.setNormalTexture(null).setMetallicFactor(0).setRoughnessFactor(0.85).setBaseColorFactor([1, 1, 1, 1]);
      if (!file) continue;
      const alpha = part === "opacity";
      const img = texture(join(dir, "Textures", file), p.skin, alpha ? Math.min(256, lod.tex) : lod.tex, alpha);
      const t = doc.createTexture(`${p.id}-${part}`).setImage(img).setMimeType(alpha ? "image/png" : "image/jpeg");
      m.setBaseColorTexture(t);
      if (alpha) m.setAlphaMode("MASK").setAlphaCutoff(0.5).setDoubleSided(true);
    }
    for (const mesh of r.listMeshes()) for (const prim of mesh.listPrimitives()) prim.setAttribute("COLOR_0", null);
    for (const a of r.listAnimations()) a.dispose();
    await doc.transform(weld(), dedup());
    const before = triangles(doc);
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, lod.tris / before), error: 0.02, lockBorder: false }), prune(), quantize(), meshopt({ encoder: MeshoptEncoder, level: "high" }));
    const file = join(out, `${p.id}${lod.suffix}.glb`);
    await io.write(file, doc);
    sizes.push({ lod: lod.suffix || "lod0", triangles: Math.round(triangles(doc)), kb: Math.round(readFileSync(file).length / 1024) });
  }
  return sizes;
}

async function clips() {
  const anim = join(src, "Assets/Animations/all_animations_max_motextr_xy");
  let base = null;
  for (const [name, file] of CLIPS) {
    const doc = await io.read(fbxToGlb(join(anim, `${file}.max.fbx`), name));
    const a = doc.getRoot().listAnimations()[0];
    a.setName(name);
    for (const c of a.listChannels()) {
      const node = c.getTargetNode()?.getName() ?? "";
      // In place: the app moves people along the paths. Drop root travel and the footstep helper.
      if (node === "Bip01" && c.getTargetPath() === "translation") {
        const outArr = c.getSampler().getOutput().getArray();
        for (let i = 0; i < outArr.length; i += 3) {
          outArr[i] = 0;
          outArr[i + 2] = 0;
        }
      }
      if (node.includes("Footsteps")) c.dispose();
    }
    if (!base) base = doc;
    else mergeDocuments(base, doc);
  }
  // Keep one skeleton: clips bind to bones by name, so any copy's channels work for every person.
  // Point every clip at the first skeleton's bones, so one skeleton remains and names stay unique.
  const first = new Map();
  for (const n of base.getRoot().listNodes()) if (!first.has(n.getName())) first.set(n.getName(), n);
  for (const a of base.getRoot().listAnimations()) for (const c of a.listChannels()) c.setTargetNode(first.get(c.getTargetNode().getName()));
  const keep = new Set(first.values());
  for (const n of base.getRoot().listNodes()) if (!keep.has(n)) n.dispose();
  for (const sc of base.getRoot().listScenes().slice(1)) sc.dispose();
  const [buffer, ...extra] = base.getRoot().listBuffers();
  for (const a of base.getRoot().listAccessors()) a.setBuffer(buffer);
  for (const b of extra) b.dispose();
  await base.transform(prune(), dedup());
  const file = join(out, "clips.glb");
  await io.write(file, base);
  return Math.round(readFileSync(file).length / 1024);
}

const { cast } = JSON.parse(readFileSync(join(here, "cast.json"), "utf8"));
const only = process.argv[3]?.split(",");
const manifest = { source: "Microsoft Rocketbox (MIT) https://github.com/microsoft/Microsoft-Rocketbox", note: "Skin recoloured for 'brown' and 'deep' entries to widen the cast's range of skin tones.", clips: "clips.glb", people: [] };
for (const p of cast) {
  if (only && !only.includes(p.id)) continue;
  const sizes = await person(p);
  manifest.people.push({ id: p.id, sex: p.sex, age: p.age, role: p.role, skin: p.skin, lods: [`${p.id}.glb`, `${p.id}.lod1.glb`] });
  console.log(p.id, JSON.stringify(sizes));
}
console.log("clips.glb", await clips(), "KB");
if (!only) writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 1) + "\n");
rmSync(tmp, { recursive: true, force: true });
