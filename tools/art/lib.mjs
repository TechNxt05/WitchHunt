import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, textureCompress } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import path from 'node:path';
import sharp from 'sharp';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);

export { MeshoptSimplifier, sharp };
export const [SRC, OUT] = process.argv.slice(2).map((p) => path.resolve(p));
export const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder,
});

const std = (pack, rest = '') => path.join(SRC, `x-${pack}`, rest);
export const DIR = {
  outfits: std('modular-character-outfits-fantasy', 'Modular Character Outfits - Fantasy[Standard]/Exports/glTF (Godot-Unreal)'),
  base: std('universal-base-characters', 'Universal Base Characters[Standard]'),
  anim1: std('universal-animation-library', 'Universal Animation Library[Standard]/Unreal-Godot/UAL1_Standard.glb'),
  anim2: std('universal-animation-library-2', 'Universal Animation Library 2[Standard]/Unreal-Godot/UAL2_Standard.glb'),
  village: std('medieval-village-megakit', 'Medieval Village MegaKit[Standard]/glTF'),
  nature: std('stylized-nature-megakit', 'glTF'),
  props: std('fantasy-props-megakit', 'Exports/glTF'),
};

export async function finish(doc, file, maxTexture, extra = []) {
  await doc.transform(
    ...extra,
    dedup(),
    prune({ keepAttributes: false }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [maxTexture, maxTexture], quality: 82 }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' })
  );
  const buffers = doc.getRoot().listBuffers();
  for (const a of doc.getRoot().listAccessors()) a.setBuffer(buffers[0]);
  buffers.slice(1).forEach((b) => b.dispose());
  const glb = await io.writeBinary(doc);
  await (await import('node:fs/promises')).writeFile(path.join(OUT, file), glb);
  console.log(file, `${(glb.length / 1024).toFixed(0)} KB`);
}
