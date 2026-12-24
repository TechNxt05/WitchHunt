/** Assembles the eight villagers and one shared animation file. See README.md. */
import { mergeDocuments, simplify, weld } from '@gltf-transform/functions';
import { mat4, vec3 } from 'gl-matrix';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { DIR, MeshoptSimplifier, finish, io, sharp } from './lib.mjs';

const VILLAGERS = {
  midwife:     { sex: 'Female', outfit: 'Peasant', skin: 'Light', hair: 'Hair_Buns', hairTint: '#6b3f26', cloth: { hue: 0, saturation: 0.75, brightness: 1.0 } },
  lamplighter: { sex: 'Male', outfit: 'Peasant', skin: 'Ligh', hair: 'Hair_SimpleParted', hairTint: '#a8763e', cloth: { hue: 20, saturation: 0.9, brightness: 0.95 } },
  herbalist:   { sex: 'Female', outfit: 'Peasant', skin: 'Dark', hair: 'Hair_Long', hairTint: '#2a1d18', cloth: { hue: 75, saturation: 0.6, brightness: 0.85 } },
  blacksmith:  { sex: 'Male', outfit: 'Peasant', skin: 'Dark', hair: 'Hair_Buzzed', beard: true, hairTint: '#231a17', cloth: { hue: -25, saturation: 0.7, brightness: 0.6 } },
  widow:       { sex: 'Female', outfit: 'Ranger', skin: 'Light', hair: null, hairTint: '#3a2a26', cloth: { hue: 200, saturation: 0.3, brightness: 0.42 } },
  woodcutter:  { sex: 'Male', outfit: 'Ranger', skin: 'Ligh', hair: null, beard: true, hairTint: '#8a4a26', cloth: { hue: 0, saturation: 0.75, brightness: 0.85 } },
  gravedigger: { sex: 'Male', outfit: 'Ranger', noHood: true, skin: 'Ligh', hair: 'Hair_Long', hairTint: '#4a4643', cloth: { hue: 180, saturation: 0.25, brightness: 0.6 } },
  elder:       { sex: 'Male', outfit: 'Peasant', skin: 'Ligh', hair: 'Hair_SimpleParted', beard: true, hairTint: '#d8d2c6', cloth: { hue: 190, saturation: 0.45, brightness: 0.75 } },
};

/** Drops every triangle that is not driven by the wanted bones. */
function keepOnly(node, wanted) {
  const names = node.getSkin().listJoints().map((j) => j.getName());
  for (const prim of node.getMesh().listPrimitives()) {
    const joints = prim.getAttribute('JOINTS_0');
    const weights = prim.getAttribute('WEIGHTS_0');
    const isHead = (v) => {
      const j = joints.getElement(v, []);
      const w = weights.getElement(v, []);
      let sum = 0;
      for (let k = 0; k < 4; k++) if (wanted.test(names[j[k]])) sum += w[k];
      return sum > 0.35;
    };
    const src = prim.getIndices().getArray();
    const kept = [];
    for (let i = 0; i < src.length; i += 3) {
      if (isHead(src[i]) && isHead(src[i + 1]) && isHead(src[i + 2])) kept.push(src[i], src[i + 1], src[i + 2]);
    }
    prim.getIndices().setArray(new Uint32Array(kept));
  }
}

/** Dyes a greyscale texture by multiplying, so dark tints really come out dark. */
const dye = (tint, gain = 1.25) => (img) =>
  img.removeAlpha().recomb(
    [1, 3, 5].map((i) => {
      const k = (parseInt(tint.slice(i, i + 2), 16) / 255) * gain;
      return [0.3 * k, 0.59 * k, 0.11 * k];
    })
  );

async function recolor(doc, match, edit) {
  for (const m of doc.getRoot().listMaterials()) {
    if (!match.test(m.getName())) continue;
    const tex = m.getBaseColorTexture();
    if (tex) tex.setImage(await edit(sharp(tex.getImage())).png().toBuffer()).setMimeType('image/png');
  }
}

/** Adds the meshes of `file` to `doc`, bound to the skeleton `doc` already has. */
async function graft(doc, file, bones, prepare) {
  const extra = await io.read(file);
  await prepare?.(extra);
  const before = new Set(doc.getRoot().listScenes());
  const map = mergeDocuments(doc, extra);
  const scene = doc.getRoot().listScenes().find((s) => before.has(s));
  for (const src of extra.getRoot().listNodes()) {
    if (!src.getMesh() || !src.getSkin()) continue;
    const node = map.get(src);
    const skin = node.getSkin();
    const names = skin.listJoints().map((j) => j.getName());
    skin.listJoints().forEach((j) => skin.removeJoint(j));
    names.forEach((n) => skin.addJoint(bones.get(n)));
    skin.setSkeleton(null);
    node.getParentNode()?.removeChild(node);
    scene.addChild(node);
  }
  for (const s of doc.getRoot().listScenes()) {
    if (before.has(s)) continue;
    s.traverse((n) => { if (!n.getMesh()) n.dispose(); });
    s.dispose();
  }
}

/** Joins all parts that share a material, so a villager costs 3 or 4 draw calls instead of 12. */
const fuse = () => (doc) => {
  const nodes = doc.getRoot().listNodes().filter((n) => n.getMesh() && n.getSkin());
  const skin = nodes[0].getSkin();
  const order = new Map(skin.listJoints().map((j, i) => [j, i]));
  const bind = (s) => s.listJoints().map((_, i) => s.getInverseBindMatrices().getElement(i, []));
  const target = bind(skin);
  const groups = new Map();
  for (const node of nodes) {
    const remap = node.getSkin().listJoints().map((j) => order.get(j));
    // Hair and heads come from another pack with its own rest pose. Move each
    // vertex into the clothing's pose, blended by the bones that carry it.
    const change = bind(node.getSkin()).map((m, i) =>
      mat4.multiply(mat4.create(), mat4.invert(mat4.create(), target[remap[i]]), m)
    );
    for (const p of node.getMesh().listPrimitives()) {
      const g = groups.get(p.getMaterial()) ?? { POSITION: [], NORMAL: [], TEXCOORD_0: [], JOINTS_0: [], WEIGHTS_0: [], index: [] };
      groups.set(p.getMaterial(), g);
      const base = g.POSITION.length / 3;
      for (const i of p.getIndices().getArray()) g.index.push(base + i);
      const count = p.getAttribute('POSITION').getCount();
      for (let v = 0; v < count; v++) {
        const at = (name) => p.getAttribute(name).getElement(v, []);
        const joints = at('JOINTS_0');
        const weights = at('WEIGHTS_0');
        const total = weights.reduce((a, b) => a + b, 0) || 1;
        const move = new Float32Array(16);
        joints.forEach((j, k) => change[j].forEach((n, i) => (move[i] += (n * weights[k]) / total)));
        const origin = vec3.transformMat4(vec3.create(), [0, 0, 0], move);
        const normal = vec3.transformMat4(vec3.create(), at('NORMAL'), move);
        g.POSITION.push(...vec3.transformMat4(vec3.create(), at('POSITION'), move));
        g.NORMAL.push(...vec3.normalize(normal, vec3.subtract(normal, normal, origin)));
        g.TEXCOORD_0.push(...at('TEXCOORD_0'));
        g.JOINTS_0.push(...joints.map((j) => remap[j]));
        g.WEIGHTS_0.push(...weights.map((w) => w / total));
      }
    }
  }
  const mesh = doc.createMesh('villager');
  const type = { POSITION: 'VEC3', NORMAL: 'VEC3', TEXCOORD_0: 'VEC2', JOINTS_0: 'VEC4', WEIGHTS_0: 'VEC4' };
  for (const [material, g] of groups) {
    const prim = doc.createPrimitive().setMaterial(material)
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(g.index)));
    for (const [name, t] of Object.entries(type)) {
      prim.setAttribute(name, doc.createAccessor().setType(t).setArray(name === 'JOINTS_0' ? new Uint16Array(g[name]) : new Float32Array(g[name])));
    }
    mesh.addPrimitive(prim);
  }
  nodes.forEach((n) => n.dispose());
  doc.getRoot().listScenes()[0].addChild(doc.createNode('villager').setMesh(mesh).setSkin(skin));
};

const HEAD = /^(Head|neck_01)$/;
const HEAD_AND_HANDS = /^(Head|neck_01|(lowerarm|hand|index|middle|ring|pinky|thumb)_\w+)$/;

async function buildVillager(id, v) {
  const doc = await io.read(path.join(DIR.outfits, 'Outfits', `${v.sex}_${v.outfit}.gltf`));
  if (v.noHood) doc.getRoot().listNodes().filter((n) => /Hood/.test(n.getName())).forEach((n) => n.dispose());
  await recolor(doc, /Peasant|Ranger/, (img) => img.modulate(v.cloth));
  const skin = doc.getRoot().listSkins()[0];
  const bones = new Map(skin.listJoints().map((j) => [j.getName(), j]));

  // The men's peasant clothes are the only ones that leave the forearms and hands bare.
  const bareHands = v.sex === 'Male' && v.outfit === 'Peasant';
  const baseDir = path.join(DIR.base, 'Base Characters');
  const skinFile = v.sex === 'Male' ? `T_Superhero_Male_${v.skin}.png` : `T_Superhero_Female_${v.skin}_BaseColor.png`;
  const skinPng = await readFile(path.join(baseDir, 'Textures', skinFile));
  await graft(doc, path.join(baseDir, 'Godot - UE', `Superhero_${v.sex}_FullBody.gltf`), bones, async (d) => {
    for (const n of d.getRoot().listNodes()) {
      if (n.getMesh()?.listPrimitives().some((p) => /Superhero/.test(p.getMaterial().getName()))) keepOnly(n, bareHands ? HEAD_AND_HANDS : HEAD);
    }
    await recolor(d, /Superhero/, () => sharp(skinPng));
    await recolor(d, /Hair/, dye(v.hairTint, 0.9));
  });

  const hairDir = path.join(DIR.base, 'Hairstyles/Rigged to Head Bone/glTF (Godot -Unreal)');
  for (const h of [v.hair, v.beard && 'Hair_Beard'].filter(Boolean)) {
    await graft(doc, path.join(hairDir, `${h}.gltf`), bones, (d) =>
      recolor(d, /Hair/, dye(v.hairTint))
    );
  }
  await finish(doc, `villager-${id}.glb`, 512, [
    fuse(),
    weld(),
    ...(v.outfit === 'Ranger' ? [simplify({ simplifier: MeshoptSimplifier, ratio: 0.5, error: 0.003 })] : []),
  ]);
}

const CLIPS = {
  Idle_Loop: 'idle', Idle_FoldArms_Loop: 'idleArms', Idle_No_Loop: 'refuse', Yes: 'nod',
  Idle_Talking_Loop: 'talk', Idle_Torch_Loop: 'torch', Idle_Lantern_Loop: 'lantern',
  Interact: 'point', Hit_Chest: 'struck', Death01: 'death', Walk_Loop: 'walk',
  Spell_Simple_Idle_Loop: 'spell', Sitting_Idle_Loop: 'sit', Sitting_Talking_Loop: 'sitTalk',
  Fixing_Kneeling: 'kneel', Idle_Shield_Loop: 'shield', Pistol_Aim_Neutral: 'aim',
};

async function buildAnimations() {
  const doc = await io.read(DIR.anim1);
  const scene = doc.getRoot().listScenes()[0];
  const bones = new Map(doc.getRoot().listSkins()[0].listJoints().map((j) => [j.getName(), j]));
  const second = await io.read(DIR.anim2);
  const map = mergeDocuments(doc, second);
  for (const a of second.getRoot().listAnimations()) {
    for (const ch of map.get(a).listChannels()) {
      const bone = bones.get(ch.getTargetNode()?.getName());
      if (bone) ch.setTargetNode(bone); else ch.dispose();
    }
  }
  for (const s of doc.getRoot().listScenes()) {
    if (s === scene) continue;
    s.traverse((n) => n.dispose());
    s.dispose();
  }
  const seen = new Set();
  for (const a of doc.getRoot().listAnimations()) {
    const name = CLIPS[a.getName()];
    if (!name || seen.has(name)) { a.listChannels().forEach((c) => c.dispose()); a.listSamplers().forEach((c) => c.dispose()); a.dispose(); continue; }
    seen.add(name);
    a.setName(name);
    // Bone lengths belong to each villager; only the hips may travel.
    for (const ch of a.listChannels()) {
      const p = ch.getTargetPath();
      const bone = ch.getTargetNode()?.getName();
      if (p === 'scale' || (p === 'translation' && bone !== 'pelvis')) ch.dispose();
    }
  }
  doc.getRoot().listNodes().filter((n) => n.getMesh()).forEach((n) => n.dispose());
  doc.getRoot().listMeshes().forEach((m) => m.dispose());
  doc.getRoot().listSkins().forEach((s) => s.dispose());
  const missing = Object.values(CLIPS).filter((c) => !seen.has(c));
  if (missing.length) throw new Error(`Missing clips: ${missing}`);
  const { resample } = await import('@gltf-transform/functions');
  await finish(doc, 'animations.glb', 256, [resample()]);
}

// Optional third argument: build only this one, e.g. "elder" or "animations".
const only = process.argv[4];
await Promise.all([
  ...(!only || only === 'animations' ? [buildAnimations()] : []),
  ...Object.entries(VILLAGERS).filter(([id]) => !only || only === id).map(([id, v]) => buildVillager(id, v)),
]);
