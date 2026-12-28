// Fetches the free (CC0) materials and props used in the cab, and packs them into public/.
// Usage: node scripts/fetch-cab-assets.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cab-')), textures = 'public/textures', models = 'public/models', headers = { 'User-Agent': 'yellow-line-sim/0.1' };
const get = async (url) => { const r = await fetch(url, { headers }); if (!r.ok) throw new Error(`${r.status} ${url}`); return Buffer.from(await r.arrayBuffer()); };

/** Downloads one ambientCG material and returns a loader for its maps. */
async function material(id) {
  const dir = path.join(tmp, id), zip = path.join(tmp, `${id}.zip`); fs.mkdirSync(dir);
  fs.writeFileSync(zip, await get(`https://ambientcg.com/get?file=${id}_1K-JPG.zip`)); execFileSync('unzip', ['-qo', zip, '-d', dir]);
  return (map, size) => sharp(path.join(dir, `${id}_1K-JPG_${map}.jpg`)).resize(size, size);
}
const grey = (s) => s.greyscale().removeAlpha().extractChannel(0).raw().toBuffer();
const save = (planes, size, name) => {
  const out = Buffer.alloc(size * size * 3); for (let i = 0; i < size * size; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = planes[k][i];
  return sharp(out, { raw: { width: size, height: size, channels: 3 } }).webp({ quality: 92 }).toFile(`${textures}/${name}.webp`);
};

// Surface detail: red and green hold the normal, blue the roughness.
for (const [id, name, size] of [['Plastic013A', 'cab-grain', 1024], ['Plastic004', 'cab-coarse', 512], ['Rubber004', 'cab-rubber', 512], ['Fabric061', 'cab-weave', 512]]) {
  const m = await material(id), n = await m('NormalGL', size).removeAlpha().raw().toBuffer(), r = await grey(m('Roughness', size));
  const pick = (k) => { const o = Buffer.alloc(size * size); for (let i = 0; i < o.length; i++) o[i] = n[i * 3 + k]; return o; };
  await save([pick(0), pick(1), r], size, name);
}
// Signs of use: red scratches, green streaks of grime, blue uneven patches. Fingerprints have their own file.
const [scratch, streak, patch, prints] = await Promise.all(['Scratches005', 'SurfaceImperfections003', 'SurfaceImperfections015', 'Fingerprints009'].map(material));
await save([await grey(scratch('Opacity', 1024)), await grey(streak('Opacity', 1024)), await grey(patch('Opacity', 1024))], 1024, 'cab-wear');
await sharp(await grey(prints('Opacity', 1024)), { raw: { width: 1024, height: 1024, channels: 1 } }).webp({ quality: 88 }).toFile(`${textures}/cab-prints.webp`);

// Props from Poly Haven, with their textures halved.
for (const id of ['clipboard', 'korean_fire_extinguisher_01', 'plastic_thermos', 'small_plastic_torch']) {
  const { gltf } = (JSON.parse(await get(`https://api.polyhaven.com/files/${id}`)).gltf['1k']), dir = `${models}/${id}`;
  fs.mkdirSync(`${dir}/textures`, { recursive: true }); fs.writeFileSync(`${dir}/${id}.gltf`, await get(gltf.url));
  for (const [name, f] of Object.entries(gltf.include)) { const b = await get(f.url); fs.writeFileSync(`${dir}/${name}`, /\.jpg$/.test(name) ? await sharp(b).resize(512).jpeg({ quality: 86 }).toBuffer() : b); }
}
fs.rmSync(tmp, { recursive: true });
