# WITCHES

**Trust no one after dark.**

A full-stack, server-authoritative, real-time multiplayer social deduction game built with Next.js, Express, Socket.IO, Prisma, and PostgreSQL.

Play happens in a live 3D scene: a haunted village square, or a candlelit tavern table. The light, weather and people follow the game, from night to dawn to the gallows. The host picks the setting and each player can switch their own view.

## Quick Start (Local Development)

No configuration is needed. Without a `DATABASE_URL` the server keeps everything in memory, so rooms, games and profiles are lost when it stops.

1. Install dependencies:
   ```bash
   pnpm install
   ```
2. Generate Prisma client:
   ```bash
   pnpm db:generate
   ```
3. Start backend & frontend (this builds the shared packages first):
   ```bash
   pnpm dev
   ```
   Open http://localhost:3000. The server listens on port 4000.
4. Run automated tests:
   ```bash
   pnpm test
   ```

After editing anything in `packages/`, run `pnpm build:packages`; the apps load the built files.

To use PostgreSQL, copy `.env.example` to `.env`, point `DATABASE_URL` and `DIRECT_URL` at your database, and run `pnpm db:deploy`. Copying the file without a running database will stop the server from working.

## More

- The rules of all six modes are on the site's `/rules` page.
- `tools/art/README.md`: rebuilding the models and pictures.

## Credits

All art is free to use. Characters, animation, buildings and props are by [Quaternius](https://quaternius.com/) and textures by [Poly Haven](https://polyhaven.com/), both CC0. Fonts are IM Fell Double Pica by Igino Marini and Alegreya Sans by Juan Pablo del Peral, both under the SIL Open Font License. The full list is on the site's `/credits` page.
