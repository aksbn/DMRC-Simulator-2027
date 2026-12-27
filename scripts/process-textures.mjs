// Turns the ChatGPT originals in assets/source into game-ready files in public/.
// Usage: node scripts/process-textures.mjs [name ...]   (no names = everything)
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import sharp from 'sharp';

const SRC = 'assets/source', OUT = 'public/textures', SIZE = 1024;
const only = process.argv.slice(2);
const wanted = (n) => !only.length || only.includes(n);
mkdirSync(OUT, { recursive: true });

// blend: share of the tile cross-faded to hide the seam (small for regular patterns)
// flatten: how much large-scale blotchiness to remove so repeats are less obvious
// rough: roughness at the darkest and lightest pixels
const TILES = {
  'tunnel-concrete': { blend: 0.12, flatten: 0.55, bump: 1.6, rough: [0.95, 0.82] },
  'platform-granite': { blend: 0.1, flatten: 0.8, bump: 0.25, rough: [0.3, 0.16] },
  'track-slab': { blend: 0.14, flatten: 0.4, bump: 2, rough: [0.7, 0.95] },
  'station-wall': { blend: 0.012, flatten: 0, bump: 0.8, rough: [0.6, 0.3] },
  'brushed-steel': { blend: 0.1, flatten: 0.9, bump: 0.35, rough: [0.42, 0.3] },
  'slat-ceiling': { blend: 0.012, flatten: 0, bump: 2.2, rough: [0.7, 0.4] },
  tactile: { blend: 0.012, flatten: 0.6, bump: 2.5, rough: [0.8, 0.6] },
  'cab-plastic': { blend: 0.12, flatten: 0.85, bump: 1.2, rough: [0.8, 0.62] },
  'cab-laminate': { blend: 0.12, flatten: 0.85, bump: 0.5, rough: [0.65, 0.5] },
  'facade-flats': { blend: 0.012, flatten: 0, bump: 1, rough: [0.8, 0.9] },
  'facade-market': { blend: 0.012, flatten: 0, bump: 1, rough: [0.8, 0.9] },
  'facade-brick': { blend: 0.012, flatten: 0, bump: 1, rough: [0.8, 0.9] },
  'facade-glass': { blend: 0.012, flatten: 0, bump: 0.4, rough: [0.15, 0.4] },
  'facade-tower': { blend: 0.012, flatten: 0, bump: 1, rough: [0.7, 0.85] },
  asphalt: { blend: 0.12, flatten: 0.8, bump: 1, rough: [0.95, 0.8] },
  ground: { blend: 0.14, flatten: 0.6, bump: 1.4, rough: [0.98, 0.9] },
  'train-floor': { blend: 0.12, flatten: 0.8, bump: 0.4, rough: [0.65, 0.45] },
};

const mod = (a, n) => ((a % n) + n) % n;

async function tile(name, o) {
  const m = Math.round(SIZE * o.blend), full = SIZE + m;
  const base = sharp(`${SRC}/textures/${name}.png`).removeAlpha().resize(full, full, { fit: 'fill' });
  const src = await base.clone().raw().toBuffer();
  const low = await base.clone().blur(full / 9).raw().toBuffer();
  const mean = [0, 0, 0];
  for (let i = 0; i < src.length; i++) mean[i % 3] += src[i];
  for (let k = 0; k < 3; k++) mean[k] /= full * full;
  const flat = new Float32Array(src.length);
  for (let i = 0; i < src.length; i++) flat[i] = src[i] + (mean[i % 3] - low[i]) * o.flatten;

  // Cross-fade the overhang into the opposite edge, first across, then down.
  const ease = (t) => t * t * (3 - 2 * t);
  const across = new Float32Array(SIZE * full * 3);
  for (let y = 0; y < full; y++) for (let x = 0; x < SIZE; x++) for (let k = 0; k < 3; k++) {
    const a = flat[(y * full + x) * 3 + k];
    across[(y * SIZE + x) * 3 + k] = x < m ? a * ease(x / m) + flat[(y * full + x + SIZE) * 3 + k] * (1 - ease(x / m)) : a;
  }
  const rgb = Buffer.alloc(SIZE * SIZE * 3), lum = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const i = y * SIZE + x;
    for (let k = 0; k < 3; k++) {
      const a = across[i * 3 + k];
      const v = y < m ? a * ease(y / m) + across[((y + SIZE) * SIZE + x) * 3 + k] * (1 - ease(y / m)) : a;
      rgb[i * 3 + k] = Math.max(0, Math.min(255, Math.round(v)));
    }
    lum[i] = (0.3 * rgb[i * 3] + 0.59 * rgb[i * 3 + 1] + 0.11 * rgb[i * 3 + 2]) / 255;
  }
  const h = (x, y) => lum[mod(y, SIZE) * SIZE + mod(x, SIZE)];
  const normal = Buffer.alloc(SIZE * SIZE * 3), rough = Buffer.alloc(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const i = y * SIZE + x;
    const dx = (h(x - 1, y - 1) + 2 * h(x - 1, y) + h(x - 1, y + 1) - h(x + 1, y - 1) - 2 * h(x + 1, y) - h(x + 1, y + 1)) * o.bump;
    const dy = (h(x - 1, y + 1) + 2 * h(x, y + 1) + h(x + 1, y + 1) - h(x - 1, y - 1) - 2 * h(x, y - 1) - h(x + 1, y - 1)) * o.bump;
    const l = Math.hypot(dx, dy, 1);
    normal[i * 3] = 127.5 + (127.5 * dx) / l; normal[i * 3 + 1] = 127.5 + (127.5 * dy) / l; normal[i * 3 + 2] = 127.5 + 127.5 / l;
    rough[i] = 255 * (o.rough[0] + (o.rough[1] - o.rough[0]) * lum[i]);
  }
  const raw = (b, c) => sharp(b, { raw: { width: SIZE, height: SIZE, channels: c } });
  await raw(rgb, 3).webp({ quality: 84 }).toFile(`${OUT}/${name}.webp`);
  await raw(normal, 3).webp({ quality: 88 }).toFile(`${OUT}/${name}-normal.webp`);
  await raw(rough, 1).webp({ quality: 80 }).toFile(`${OUT}/${name}-rough.webp`);

  // Seam score: the step across the join against the typical step inside the tile.
  let seam = 0, inside = 0;
  for (let i = 0; i < SIZE; i++) {
    seam += Math.abs(h(0, i) - h(SIZE - 1, i)) + Math.abs(h(i, 0) - h(i, SIZE - 1));
    inside += Math.abs(h(512, i) - h(511, i)) + Math.abs(h(i, 512) - h(i, 511));
  }
  console.log(`${name.padEnd(18)} seam/inside ${(seam / inside).toFixed(2)}`);
}

for (const [n, o] of Object.entries(TILES)) if (wanted(n) && existsSync(`${SRC}/textures/${n}.png`)) await tile(n, o);

const pictures = async (dir, prefix, width, height) => {
  const from = join(SRC, dir);
  if (!existsSync(from)) return;
  for (const f of readdirSync(from).filter((x) => x.endsWith('.png'))) {
    const n = `${prefix}-${basename(f, '.png')}`;
    if (wanted(n)) await sharp(join(from, f)).resize(height ? { width, height, fit: 'cover' } : { width, withoutEnlargement: true }).webp({ quality: 82 }).toFile(`${OUT}/${n}.webp`);
  }
};
await pictures('murals', 'mural', 1280, 640);
await pictures('posters', 'poster', 512);

const trimmed = async (file) => sharp(await sharp(file).ensureAlpha().trim({ threshold: 12 }).png().toBuffer());
for (const [n, width] of [['front', 1024], ['side', 2048]]) {
  const f = `${SRC}/train/${n}.png`;
  if (wanted(`train-${n}`) && existsSync(f)) await (await trimmed(f)).resize({ width }).webp({ quality: 88, alphaQuality: 95 }).toFile(`${OUT}/train-${n}.webp`);
}
for (const f of existsSync(`${SRC}/outdoors`) ? readdirSync(`${SRC}/outdoors`).filter((x) => x.endsWith('.png')) : []) {
  const n = basename(f, '.png');
  if (!wanted(n)) continue;
  // Cut-outs are trimmed so their bottom edge is the ground line; the sky is used whole.
  const img = n === 'sky' ? sharp(`${SRC}/outdoors/${f}`).removeAlpha() : await trimmed(`${SRC}/outdoors/${f}`);
  await img.resize({ width: n.startsWith('tree') ? 640 : 2048, withoutEnlargement: true }).webp({ quality: 86, alphaQuality: 95 }).toFile(`${OUT}/${n}.webp`);
}
if (wanted('menu') && existsSync(`${SRC}/concepts/menu.png`)) await sharp(`${SRC}/concepts/menu.png`).webp({ quality: 84 }).toFile(`${OUT}/menu.webp`);

// Passengers share one sheet so a whole crowd draws in one call.
const pdir = `${SRC}/passengers`;
if (wanted('passengers') && existsSync(pdir)) {
  const files = readdirSync(pdir).filter((f) => f.endsWith('.png')).sort();
  const CW = 448, CH = 1024, COLS = 4, rows = Math.ceil(files.length / COLS), cells = [], parts = [];
  for (const [i, f] of files.entries()) {
    const img = await (await trimmed(join(pdir, f))).resize({ width: CW - 16, height: CH - 16, fit: 'inside' }).png().toBuffer({ resolveWithObject: true });
    const col = i % COLS, row = Math.floor(i / COLS), { width: w, height: h } = img.info;
    const left = col * CW + Math.round((CW - w) / 2), top = row * CH + CH - 8 - h;
    parts.push({ input: img.data, left, top });
    cells.push({ u: left / (COLS * CW), v: 1 - (top + h) / (rows * CH), w: w / (COLS * CW), h: h / (rows * CH), aspect: w / h });
  }
  if (files.length) {
    await sharp({ create: { width: COLS * CW, height: rows * CH, channels: 4, background: { r: 60, g: 55, b: 50, alpha: 0 } } })
      .composite(parts).webp({ quality: 86, alphaQuality: 95 }).toFile(`${OUT}/passengers.webp`);
    writeFileSync('src/world/passengers.json', JSON.stringify({ cells }));
    console.log('passengers', files.length);
  }
}
