// Fetches three metal surfaces from ambientCG (CC0) and packs them for the wheels, bogies and underfloor equipment.
// Usage: node scripts/fetch-gear-assets.mjs [folder that already holds the unpacked surfaces]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const kept = process.argv[2], dir = kept ?? fs.mkdtempSync(path.join(os.tmpdir(), 'gear-')), SIZE = 1024, OUT = 'public/textures';
for (const id of ['Metal021', 'Rust004', 'Metal041B']) {
  const to = path.join(dir, id); if (fs.existsSync(path.join(to, `${id}_1K-JPG_Color.jpg`))) continue; fs.mkdirSync(to, { recursive: true });
  const r = await fetch(`https://ambientcg.com/get?file=${id}_1K-JPG.zip`); if (!r.ok) throw new Error(`${r.status} ${id}`); const zip = path.join(to, `${id}.zip`); fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer())); execFileSync('unzip', ['-qo', zip, '-d', to]);
}
const one = (id, kind) => sharp(path.join(dir, id, `${id}_1K-JPG_${kind}.jpg`)).resize(SIZE, SIZE).greyscale().raw().toBuffer();
// Three measures in one picture. Red: where rust breaks through. Green: soft blotches of wear. Blue: fine relief.
const [metal, blotch, relief] = await Promise.all([one('Metal041B', 'Metalness'), one('Metal021', 'Roughness'), one('Rust004', 'Displacement')]), wear = Buffer.alloc(SIZE * SIZE * 3);
for (let i = 0; i < SIZE * SIZE; i++) { wear[i * 3] = 255 - metal[i]; wear[i * 3 + 1] = blotch[i]; wear[i * 3 + 2] = relief[i]; }
await sharp(wear, { raw: { width: SIZE, height: SIZE, channels: 3 } }).webp({ quality: 88 }).toFile(`${OUT}/gear-wear.webp`);
await sharp(path.join(dir, 'Rust004', 'Rust004_1K-JPG_Color.jpg')).resize(SIZE, SIZE).webp({ quality: 84 }).toFile(`${OUT}/gear-rust.webp`);
if (!kept) fs.rmSync(dir, { recursive: true });
