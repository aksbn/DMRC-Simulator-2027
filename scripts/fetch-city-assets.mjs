// Fetches the free (CC0) ground, road and wall materials and leaves used outdoors, and packs them into public/textures.
// Ground and walls come from Poly Haven, leaves from ambientCG. Usage: node scripts/fetch-city-assets.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'city-')), out = 'public/textures', headers = { 'User-Agent': 'yellow-line-sim/0.1' };
const get = async (url) => { const r = await fetch(url, { headers }); if (!r.ok) throw new Error(`${r.status} ${url}`); return Buffer.from(await r.arrayBuffer()); };

/*
 * Layers of the outdoor material, in the order src/world/city/ground.ts expects. Each is SIZE pixels square and they are
 * stacked in one tall picture: colours in city-colour, and in city-detail the normal (red, green) and roughness (blue).
 */
const SIZE = 512;
const LAYERS = ['dirt_floor', 'withered_grass', 'leafy_grass', 'concrete_debris', 'forrest_ground_01', 'floor_pavement', 'asphalt_04', 'asphalt_02', 'worn_mossy_plasterwall', 'red_brick_03', 'painted_plaster_wall', 'concrete_wall_008'];
const colour = [], detail = [];
for (const [i, id] of LAYERS.entries()) {
  const files = JSON.parse(await get(`https://api.polyhaven.com/files/${id}`));
  const pick = (...names) => { for (const n of names) if (files[n]) return files[n]['1k'].jpg.url; throw new Error(`${id} has no ${names}`); };
  const load = async (url) => sharp(await get(url)).resize(SIZE, SIZE).removeAlpha();
  colour.push({ input: await (await load(pick('Diffuse', 'diffuse', 'diff'))).png().toBuffer(), left: 0, top: i * SIZE });
  const n = await (await load(pick('nor_gl'))).raw().toBuffer(), r = await (await load(pick('Rough', 'rough', 'arm'))).raw().toBuffer(), mix = Buffer.alloc(SIZE * SIZE * 3);
  for (let k = 0; k < SIZE * SIZE; k++) { mix[k * 3] = n[k * 3]; mix[k * 3 + 1] = n[k * 3 + 1]; mix[k * 3 + 2] = r[k * 3 + 1]; }
  detail.push({ input: await sharp(mix, { raw: { width: SIZE, height: SIZE, channels: 3 } }).png().toBuffer(), left: 0, top: i * SIZE });
}
const tall = (background) => sharp({ create: { width: SIZE, height: SIZE * LAYERS.length, channels: 3, background } });
await tall('#777').composite(colour).webp({ quality: 86 }).toFile(`${out}/city-colour.webp`);
await tall('#8080ff').composite(detail).webp({ quality: 88 }).toFile(`${out}/city-detail.webp`);

/** Cuts a sheet of leaves into separate leaves, each upright with its stalk at the bottom. */
async function leaves(id, turn) {
  const dir = path.join(tmp, id), zip = `${dir}.zip`; fs.mkdirSync(dir);
  fs.writeFileSync(zip, await get(`https://ambientcg.com/get?file=${id}_1K-JPG.zip`)); execFileSync('unzip', ['-qo', zip, '-d', dir]);
  const file = (m) => path.join(dir, `${id}_1K-JPG_${m}.jpg`), N = 1024;
  const rgb = await sharp(file('Color')).resize(N, N).removeAlpha().raw().toBuffer(), a = await sharp(file('Opacity')).resize(N, N).greyscale().raw().toBuffer();
  const pixels = Buffer.alloc(N * N * 4), seen = new Uint8Array(N * N), found = [];
  for (let i = 0; i < N * N; i++) { rgb.copy(pixels, i * 4, i * 3, i * 3 + 3); pixels[i * 4 + 3] = a[i * (a.length / (N * N))]; }
  for (let i = 0; i < N * N; i++) {
    if (seen[i] || pixels[i * 4 + 3] < 128) continue;
    const stack = [i]; let x0 = N, x1 = 0, y0 = N, y1 = 0, n = 0; seen[i] = 1;
    while (stack.length) { const p = stack.pop(), x = p % N, y = (p / N) | 0; n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const q of [p - 1, p + 1, p - N, p + N]) if (q >= 0 && q < N * N && !seen[q] && pixels[q * 4 + 3] >= 128) { seen[q] = 1; stack.push(q); } }
    if (n > 2500) found.push({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 });
  }
  const whole = await sharp(pixels, { raw: { width: N, height: N, channels: 4 } }).png().toBuffer();
  return Promise.all(found.map(async (box) => sharp(await sharp(whole).extract(box).png().toBuffer()).rotate(turn, { background: '#0000' }).png().toBuffer()));
}

/*
 * One sprig of each tree, 512 pixels square, two by two: neem, ashoka, gulmohar, peepal.
 * `stems` are side shoots along the twig; `size` is a leaf's length in pixels.
 */
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const S = 512;
const KINDS = [
  { sheet: 'LeafSet013', turn: 180, stems: 9, reach: 190, per: 13, size: 58, thin: 0.9, tint: { brightness: 0.95, saturation: 1.05 } },
  { sheet: 'LeafSet022', turn: 0, stems: 7, reach: 150, per: 7, size: 118, thin: 0.62, tint: { brightness: 0.82, saturation: 1.1 } },
  { sheet: 'LeafSet022', turn: 0, stems: 13, reach: 215, per: 26, size: 24, thin: 0.8, tint: { brightness: 1.05, saturation: 1.1 } },
  { sheet: 'LeafSet023', turn: -90, stems: 7, reach: 185, per: 5, size: 98, thin: 1, tint: { brightness: 0.8, saturation: 1.0 } },
];
const sheets = {}, sprigs = [];
for (const [k, o] of KINDS.entries()) {
  const all = (sheets[o.sheet + o.turn] ??= await leaves(o.sheet, o.turn)), twigs = [], put = [];
  const add = async (x, y, angle, size, shade) => {
    const leaf = all[Math.floor(rnd() * all.length)], m = await sharp(leaf).metadata(), h = Math.round(size), w = Math.max(3, Math.round(size * Math.min(1, (m.width / m.height)) * o.thin));
    // Turned about the stalk: pad so that the stalk is the middle of the picture first.
    const tall = await sharp(leaf).resize(w, h, { fit: 'fill' }).modulate({ brightness: o.tint.brightness * shade, saturation: o.tint.saturation }).extend({ top: 0, bottom: h, left: 0, right: 0, background: '#0000' }).png().toBuffer();
    const r = await sharp(tall).rotate(angle, { background: '#0000' }).png().toBuffer(), q = await sharp(r).metadata();
    let left = Math.round(x - q.width / 2), top = Math.round(y - q.height / 2), cut = { left: Math.max(0, -left), top: Math.max(0, -top), width: q.width, height: q.height };
    cut.width = Math.min(q.width - cut.left, S - Math.max(0, left)); cut.height = Math.min(q.height - cut.top, S - Math.max(0, top));
    if (cut.width > 2 && cut.height > 2) put.push({ input: await sharp(r).extract(cut).png().toBuffer(), left: Math.max(0, left), top: Math.max(0, top) });
  };
  for (let i = 0; i < o.stems; i++) {
    const t = (i + 0.4) / o.stems, bx = 256 + Math.sin(t * 5 + k) * 16, by = 500 - t * 330, side = i % 2 ? 1 : -1, last = i === o.stems - 1;
    const angle = last ? rnd() * 12 - 6 : side * (38 + 34 * (1 - t) + rnd() * 16), reach = o.reach * (0.62 + 0.38 * Math.sin(Math.PI * (0.18 + 0.72 * t))) * (0.85 + rnd() * 0.3);
    const dx = Math.sin((angle * Math.PI) / 180), dy = -Math.cos((angle * Math.PI) / 180), droop = 0.16 * reach;
    const at = (u) => [bx + dx * reach * u, by + dy * reach * u + droop * u * u];
    const [mx, my] = at(0.5), [ex, ey] = at(1); twigs.push(`<path d="M${bx} ${by} Q${mx} ${my - 6} ${ex} ${ey}" stroke="#4a4a2c" stroke-width="3" fill="none"/>`);
    for (let j = 0; j < o.per; j++) { const u = (j + 0.6) / o.per, [x, y] = at(u), tip = j === o.per - 1; await add(x, y, angle + (tip ? 0 : (j % 2 ? 1 : -1) * (42 + rnd() * 26)), o.size * (0.75 + rnd() * 0.4), 0.72 + rnd() * 0.5); }
  }
  const stem = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><path d="M256 512 Q${240 + k * 8} 340 ${256 + Math.sin(5 + k) * 16} 170" stroke="#4d4530" stroke-width="6" fill="none"/>${twigs.join('')}</svg>`;
  sprigs.push({ input: await sharp({ create: { width: S, height: S, channels: 4, background: '#0000' } }).composite([{ input: Buffer.from(stem), left: 0, top: 0 }, ...put]).png().toBuffer(), left: (k % 2) * S, top: (k >> 1) * S });
}
const sheet = await sharp({ create: { width: 2 * S, height: 2 * S, channels: 4, background: '#0000' } }).composite(sprigs).raw().toBuffer();
// Clear pixels take the colour of the leaves around them, so that edges do not turn dark when seen from far away.
for (let q = 0; q < 4; q++) {
  const sum = [0, 0, 0, 0], ox = (q % 2) * S, oy = (q >> 1) * S, each = (f) => { for (let y = oy; y < oy + S; y++) for (let x = ox; x < ox + S; x++) f((y * 2 * S + x) * 4); };
  each((i) => { if (sheet[i + 3] > 200) { for (let c = 0; c < 3; c++) sum[c] += sheet[i + c]; sum[3]++; } });
  each((i) => { const a = sheet[i + 3] / 255; for (let c = 0; c < 3; c++) sheet[i + c] = Math.round(sheet[i + c] * a + (sum[c] / sum[3]) * (1 - a)); });
}
await sharp(sheet, { raw: { width: 2 * S, height: 2 * S, channels: 4 } }).webp({ quality: 88, alphaQuality: 90, exact: true }).toFile(`${out}/city-leaves.webp`);
fs.rmSync(tmp, { recursive: true });
