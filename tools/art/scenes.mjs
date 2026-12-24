/** Composes the village square and the tavern from modular pieces. See README.md. */
import { Document } from '@gltf-transform/core';
import { EXTMeshGPUInstancing } from '@gltf-transform/extensions';
import { instance, mergeDocuments, simplify, weld } from '@gltf-transform/functions';
import path from 'node:path';
import { DIR, MeshoptSimplifier, finish, io } from './lib.mjs';

/** Deterministic noise so rebuilding gives the same village. */
function rng(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

class Stage {
  doc = new Document();
  scene = this.doc.createScene('scene');
  library = new Map();

  async piece(pack, name) {
    const key = `${pack}/${name}`;
    if (!this.library.has(key)) {
      this.library.set(key, (async () => {
        const src = await io.read(path.join(DIR[pack], `${name}.gltf`));
        const map = mergeDocuments(this.doc, src);
        const parts = [];
        for (const n of src.getRoot().listNodes()) {
          if (!n.getMesh()) continue;
          parts.push({ mesh: map.get(n.getMesh()), t: n.getWorldTranslation(), r: n.getWorldRotation(), s: n.getWorldScale() });
        }
        for (const s of src.getRoot().listScenes()) {
          const copy = map.get(s);
          copy.traverse((n) => n.dispose());
          copy.dispose();
        }
        return parts;
      })());
    }
    return this.library.get(key);
  }

  /** `at` = [x, y, z], `yaw` in radians, `scale` uniform; `tilt` leans the piece. */
  async put(pack, name, at, yaw = 0, scale = 1, tilt = 0) {
    for (const p of await this.piece(pack, name)) {
      const q = mul([0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], [0, 0, Math.sin(tilt / 2), Math.cos(tilt / 2)]);
      const offset = rot(q, p.t.map((v) => v * scale));
      this.scene.addChild(
        this.doc.createNode(name).setMesh(p.mesh)
          .setTranslation([at[0] + offset[0], at[1] + offset[1], at[2] + offset[2]])
          .setRotation(mul(q, p.r)).setScale(p.s.map((v) => v * scale))
      );
    }
  }

  async save(file, maxTexture) {
    this.doc.createExtension(EXTMeshGPUInstancing);
    await finish(this.doc, file, maxTexture, [
      weld(),
      // Trees and ornaments carry far more detail than anyone sees across the square.
      simplify({ simplifier: MeshoptSimplifier, ratio: 0.4, error: 0.004 }),
      instance({ min: 3 }),
    ]);
  }
}

const mul = ([ax, ay, az, aw], [bx, by, bz, bw]) => [
  aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz,
];
const rot = (q, v) => mul(mul(q, [...v, 0]), [-q[0], -q[1], -q[2], q[3]]).slice(0, 3);

/** Places pieces relative to a building's own origin and heading. */
const local = (stage, [ox, oy, oz], yaw) => (pack, name, [x, y, z], turn = 0, scale = 1) =>
  stage.put(pack, name, [ox + x * Math.cos(yaw) + z * Math.sin(yaw), oy + y, oz - x * Math.sin(yaw) + z * Math.cos(yaw)], yaw + turn, scale);

/**
 * A house on the 2 m grid: `w` across the front, `d` deep (metres), gable to the
 * front. Ground floor in brick or plaster, upper floors in plaster.
 */
async function house(stage, at, yaw, { w = 6, d = 8, floors = 2, stone = true, rand, tower = false }) {
  const put = local(stage, at, yaw);
  const jobs = [];
  for (let f = 0; f < floors; f++) {
    const y = f * 3;
    const kind = f === 0 && stone ? 'UnevenBrick' : 'Plaster';
    const side = (cells, place) => {
      for (let c = 0; c < cells; c++) {
        const isDoor = f === 0 && place.front && c === Math.floor(cells / 2);
        const hasWindow = !isDoor && rand() < (place.front ? 0.85 : 0.45);
        const name = isDoor ? `Wall_${kind}_Door_Flat` : hasWindow ? `Wall_${kind}_Window_Wide_Flat` : f && kind === 'Plaster' && rand() < 0.5 ? 'Wall_Plaster_WoodGrid' : `Wall_${kind}_Straight`;
        const [x, z] = place.at(-cells + 1 + c * 2);
        jobs.push(put('village', name, [x, y, z], place.turn));
        if (isDoor) {
          jobs.push(put('village', 'DoorFrame_Flat_WoodDark', [x, y, z], place.turn));
          jobs.push(put('village', 'Door_4_Flat', [x - 0.51, y, z], place.turn));
        } else if (hasWindow) {
          jobs.push(put('village', 'Window_Wide_Flat1', [x, y, z], place.turn));
          if (rand() < 0.4) jobs.push(put('village', 'WindowShutters_Wide_Flat_Open', [x, y, z], place.turn));
        }
      }
    };
    side(w / 2, { front: true, turn: 0, at: (c) => [c, d / 2] });
    side(w / 2, { turn: Math.PI, at: (c) => [c, -d / 2] });
    side(d / 2, { turn: Math.PI / 2, at: (c) => [w / 2, c] });
    side(d / 2, { turn: -Math.PI / 2, at: (c) => [-w / 2, c] });
    for (const [cx, cz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      jobs.push(put('village', 'Corner_ExteriorWide_Wood', [(cx * w) / 2, y, (cz * d) / 2]));
    }
  }
  const top = floors * 3;
  if (tower) {
    jobs.push(put('village', 'Roof_Tower_RoundTiles', [0, top, 0]));
  } else {
    jobs.push(put('village', `Roof_RoundTiles_${w}x${d}`, [0, top, 0]));
    jobs.push(put('village', `Roof_Front_Brick${w}`, [0, top, d / 2]));
    jobs.push(put('village', `Roof_Front_Brick${w}`, [0, top, -d / 2], Math.PI));
    jobs.push(put('village', 'Prop_Chimney', [w / 4, top + 1.6, -d / 5]));
  }
  await Promise.all(jobs);
}

async function buildVillage() {
  const s = new Stage();
  const rand = rng(1692);
  const facing = (x, z) => Math.atan2(-x, -z);
  const homes = [
    [-13, -4, { w: 6, d: 8, floors: 2 }], [-11, -14.5, { w: 6, d: 8, floors: 2, stone: false }],
    [13.5, -5, { w: 6, d: 8, floors: 2, stone: false }], [11, -15, { w: 6, d: 6, floors: 2 }],
    [-14.5, 6.5, { w: 4, d: 6, floors: 1 }], [15, 6, { w: 4, d: 6, floors: 1 }],
    [-24, -12, { w: 6, d: 8, floors: 2 }], [24, -13, { w: 6, d: 8, floors: 2 }],
    [-20, -25, { w: 6, d: 8, floors: 2, stone: false }], [21, -26, { w: 6, d: 10, floors: 2 }],
  ];
  const jobs = homes.map(([x, z, o]) => house(s, [x, 0, z], facing(x, z) + (rand() - 0.5) * 0.35, { ...o, rand }));

  // Chapel: a nave with a bell tower, closing the view to the north.
  jobs.push(house(s, [2.5, 0, -27], 0, { w: 6, d: 10, floors: 2, rand }));
  jobs.push(house(s, [-3, 0, -24.5], 0, { w: 4, d: 4, floors: 4, rand, tower: true }));

  // Graveyard railings either side of the chapel path.
  for (let i = 0; i < 4; i++) {
    jobs.push(s.put('village', 'Prop_MetalFence_Ornament', [-7.5 - i * 2, 0, -19.5], 0, 0.7));
    jobs.push(s.put('village', 'Prop_MetalFence_Ornament', [7.5 + i * 2, 0, -19.5], 0, 0.7));
  }

  // Trees: bare ones close in, twisted ones as the wood behind.
  const dead = [[-8.5, -9.5, 0.62], [9.3, -10.5, 0.55], [-19, 1, 0.7], [19.5, 0, 0.7], [-9, 9.5, 0.5], [17, -20, 0.8], [-15.5, -20, 0.8], [6.5, -20.5, 0.5]];
  dead.forEach(([x, z, k], i) => jobs.push(s.put('nature', `DeadTree_${(i % 3) + 1}`, [x, 0, z], rand() * 6.28, k)));
  for (let i = 0; i < 26; i++) {
    const a = Math.PI * (0.02 + 0.96 * (i / 25));
    const r = 36 + rand() * 9;
    jobs.push(s.put('nature', i % 3 ? 'Pine_1' : 'DeadTree_2', [Math.cos(a) * r, -0.3, -Math.sin(a) * r + 2], rand() * 6.28, i % 3 ? 1.3 + rand() * 0.8 : 0.9));
  }

  // Ground cover, kept off the square itself.
  for (let i = 0; i < 190; i++) {
    const a = rand() * 6.28;
    const r = 8.2 + rand() * 15;
    const kinds = ['Grass_Wispy_Short', 'Grass_Common_Short', 'Grass_Wispy_Tall', 'Pebble_Round_1', 'Fern_1'];
    jobs.push(s.put('nature', kinds[Math.floor(rand() * kinds.length)], [Math.cos(a) * r, 0, Math.sin(a) * r], rand() * 6.28, 0.35 + rand() * 0.35));
  }
  for (const [x, z, k] of [[-17, 3, 0.9], [8, -16.5, 0.6], [17.5, -10, 1], [-6.5, -17, 0.5]]) jobs.push(s.put('nature', 'Rock_Medium_1', [x, 0, z], rand() * 6, k));

  // Signs of life around the square.
  const props = [
    ['village', 'Prop_Wagon', -9.2, 2.6, 0.7], ['props', 'Barrel', -8.7, -4.9, 0], ['props', 'Barrel', -9.4, -5.3, 1], ['props', 'Barrel_Apples', 9, -3.2, 0],
    ['props', 'Crate_Wooden', 9.7, -2.4, 0.4], ['props', 'Crate_Wooden', -9.5, -3.7, 0.2], ['props', 'Stall_Empty', 9.6, 2.6, -1.25], ['props', 'FarmCrate_Carrot', 9.1, 1.4, -1.2],
    ['props', 'Anvil_Log', -8.4, -6.6, 0.8], ['props', 'Bench', 8.2, 5.4, -0.9], ['props', 'Bench', -8.2, 5.8, 0.9], ['props', 'Bucket_Wooden_1', 3.4, -8.3, 0],
    ['props', 'Bag', 9.5, -4.1, 1], ['props', 'Rope_2', -7.4, -7.5, 0], ['props', 'Cage_Small', 7.4, -7.3, 0.5],
  ];
  for (const [pack, name, x, z, yaw] of props) jobs.push(s.put(pack, name, [x, 0, z], yaw));
  for (let i = 0; i < 5; i++) {
    jobs.push(s.put('village', 'Prop_WoodenFence_Extension1', [-17.5 + i * 0.6, 0, 11 + i * 1.9], 1.25));
    jobs.push(s.put('village', 'Prop_WoodenFence_Extension1', [17.5 - i * 0.6, 0, 11 + i * 1.9], -1.25));
  }

  // Scaffold at the north edge of the square.
  for (const x of [-2, 0, 2]) for (const z of [-9.4, -7.4]) jobs.push(s.put('village', 'Floor_WoodDark', [x, 1.1, z]));
  jobs.push(s.put('village', 'Stairs_Exterior_Straight', [0, 0.1, -5.4], 0));
  await Promise.all(jobs);
  await s.save('village.glb', 512);
}

async function buildTavern() {
  const s = new Stage();
  const jobs = [];
  const half = 7;
  for (let x = -half + 1; x < half; x += 2) for (let z = -half + 1; z < half; z += 2) jobs.push(s.put('village', 'Floor_WoodDark', [x, 0, z]));
  for (let i = 0; i < 7; i++) {
    const c = -6 + i * 2;
    const window = i % 2 === 1;
    const wall = window ? 'Wall_Plaster_Window_Wide_Flat' : 'Wall_Plaster_WoodGrid';
    // Walls face outward by default; turn them so the timber shows indoors.
    for (const [x, z, yaw] of [[c, -half, 0], [-half, c, Math.PI / 2], [half, c, -Math.PI / 2]]) {
      jobs.push(s.put('village', wall, [x, 0, z], yaw));
      if (window) jobs.push(s.put('village', 'Window_Wide_Flat1', [x, 0, z], yaw));
    }
  }
  for (const z of [-5.6, -2, 1.6]) jobs.push(s.put('village', 'Roof_Log', [0, -0.55, z], Math.PI / 2, 1.3));
  const props = [
    ['Bookcase_2', -6, 0, -6.4, 0], ['Shelf_Small_Bottles', 0, 1.5, -6.7, 0], ['Cabinet', 0, 0, -6.4, 0], ['Barrel_Holder', 4.1, 0, -6.2, 0], ['Barrel', 5.7, 0, -6, 0], ['Barrel', 6.2, 0, -5.2, 1],
    ['CandleStick_Stand', -4.6, 0, -6, 0], ['CandleStick_Stand', 5.9, 0, -3, 0], ['CandleStick_Stand', -6, 0, 0.5, 0], ['Banner_2_Cloth', -2.05, 2.9, -6.7, 0], ['Banner_2_Cloth', 2.05, 2.9, -6.7, 0],
    ['Cauldron', -6, 0, -3.4, 0], ['Crate_Wooden', 6.1, 0, 1, 0.3], ['Bag', 6, 0, 2.2, 1], ['Chest_Wood', -6.1, 0, 3, 1.57], ['Chandelier', 0, 4.6, 0, 0], ['Shield_Wooden', -6.75, 2, -2, 1.57],
    ['Bottle_1', -0.4, 1, -6.4, 0], ['Mug', 0.2, 1, -6.35, 1], ['Book_Stack_2', 0.45, 1, -6.4, 0], ['Peg_Rack', 6.8, 1.9, -2, -1.57],
  ];
  for (const [name, x, y, z, yaw] of props) jobs.push(s.put('props', name, [x, y, z], yaw));
  await Promise.all(jobs);
  await s.save('tavern.glb', 512);
}

/** Loose items the characters hold, kept as named nodes. */
async function buildProps() {
  const s = new Stage();
  await Promise.all(
    [['props', 'Torch_Metal'], ['props', 'Cauldron'], ['props', 'Shield_Wooden'], ['props', 'Axe_Bronze'], ['props', 'Book_7'], ['props', 'Chair_1'], ['props', 'Mug'], ['props', 'Candle_2'], ['props', 'CandleStick_Triple'], ['props', 'Sword_Bronze'], ['props', 'Chalice'], ['props', 'Potion_2'], ['nature', 'Mushroom_Common']]
      .map(([pack, name]) => s.put(pack, name, [0, 0, 0]))
  );
  await finish(s.doc, 'props.glb', 512);
}

const only = process.argv[4];
const builds = { village: buildVillage, tavern: buildTavern, props: buildProps };
await Promise.all(Object.entries(builds).filter(([k]) => !only || only === k).map(([, b]) => b()));
