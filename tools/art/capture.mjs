// Renders public/art from the live 3D scenes. The web dev server must be running.
//   node capture.mjs <public/art folder> [portraits|scenes] [name filter]
import path from 'node:path';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const [out, kind = 'all', filter = ''] = process.argv.slice(2);
const BASE = process.env.STUDIO_URL ?? 'http://localhost:3000/studio';
const ROLES = ['villager', 'witch', 'hex-witch', 'priest', 'guardian', 'oracle', 'seer', 'warden', 'hunter', 'tracker', 'powder-maker', 'cats-friend', 'banshee', 'hallowed', 'assassin', 'angel', 'demon'];
const VILLAGERS = ['midwife', 'lamplighter', 'herbalist', 'blacksmith', 'widow', 'woodcutter', 'gravedigger', 'elder'];
const MOODS = ['dusk', 'night', 'dawn', 'day', 'vote', 'execution', 'villageWins', 'witchesWin'];

const jobs = [];
if (kind !== 'scenes') {
  for (const r of ROLES) jobs.push({ name: `role-${r}`, query: `role=${r}`, size: [560, 700], wait: 700 });
  for (const v of VILLAGERS) jobs.push({ name: `villager-${v}`, query: `villager=${v}`, size: [288, 288], wait: 500 });
}
if (kind !== 'portraits') {
  for (const m of MOODS) {
    jobs.push({ name: `village-${m}`, query: `still=1&labels=0&view=vista&n=0&mood=${m}`, size: [1600, 900], wait: 2500 });
    jobs.push({ name: `table-${m}`, query: `still=1&labels=0&view=vista&place=TABLE&n=8&pose=gone&mood=${m}`, size: [1600, 900], wait: 2500 });
  }
  jobs.push({ name: 'table-gathering', query: 'still=1&labels=0&place=TABLE&mood=vote&voted=1&n=8', size: [1600, 1000], wait: 3000 });
}
const queue = jobs.filter((j) => j.name.includes(filter));

const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'],
});
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let job; (job = queue.shift()); ) {
      const page = await browser.newPage({ viewport: { width: job.size[0], height: job.size[1] } });
      try {
        await page.goto(`${BASE}?${job.query}`, { waitUntil: 'load' });
        await page.waitForFunction(() => document.documentElement.dataset.stageReady, null, { timeout: 40_000 });
        await page.waitForTimeout(job.wait);
        const png = await page.evaluate(() => document.querySelector('canvas').toDataURL('image/png'));
        const info = await sharp(Buffer.from(png.split(',')[1], 'base64'))
          .webp({ quality: job.name.startsWith('v') && job.size[0] > 1000 ? 74 : 80 })
          .toFile(path.join(out, `${job.name}.webp`));
        console.log(job.name, `${Math.round(info.size / 1024)} KB`);
      } catch (e) {
        console.log(job.name, 'FAILED', e.message.split('\n')[0]);
      }
      await page.close();
    }
  })
);
await browser.close();
