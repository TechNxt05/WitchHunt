# Art tools

These scripts built the files in `apps/web/public/models` and `apps/web/public/art`. You only need them to change the art; the site ships with the finished files.

They need `playwright-core`, `@gltf-transform/core`, `@gltf-transform/extensions`, `@gltf-transform/functions`, `meshoptimizer`, `gl-matrix` and `sharp`, which are not project dependencies. Install them in a separate folder, copy the scripts there, and run them from it.

| Script | Makes |
| --- | --- |
| `node characters.mjs <packs> <models> [name or animations]` | Eight villagers and one shared animation file |
| `node scenes.mjs <packs> <models> [village, tavern or props]` | The village, the tavern and loose props |
| `node capture.mjs <art> [portraits or scenes] [filter]` | Role cards, villager faces and still scenes, photographed from `/studio` with `pnpm dev` running. Uses Microsoft Edge. |

`<packs>` holds the unpacked free Standard editions of these packs by Quaternius (CC0): Universal Base Characters, Modular Character Outfits: Fantasy, Universal Animation Library 1 and 2, Medieval Village MegaKit, Stylized Nature MegaKit and Fantasy Props MegaKit.
