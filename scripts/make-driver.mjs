// Dresses the train operator seen from outside, starting from two of the packed passengers. Needs no download.
// Usage: node scripts/make-driver.mjs    Writes public/models/people/driver.{bin,webp} and src/world/driver.json.
import fs from 'node:fs';
import sharp from 'sharp';
import * as THREE from 'three';

const FROM = 'public/models/people/', NAME = 'RAJESH KUMAR', people = JSON.parse(fs.readFileSync('src/world/people.json')), who = people.people.find((p) => p.name === 'office-m');
/** Colours follow photographs of the uniform; the shirt is paler here because the game's daylight is warm. */
const SKIN = '#885b3e', SHIRT = '#d9ddc4', TROUSERS = '#3f3a35';
const S = ['L', 'R'], NAMES = ['Root', 'Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', ...S.flatMap((s) => ['Thigh', 'Calf', 'Foot', 'Toe0'].map((b) => `${s}_${b}`)), ...S.flatMap((s) => ['Clavicle', 'UpperArm', 'Forearm', 'Hand'].map((b) => `${s}_${b}`)), ...S.flatMap((s) => [0, 1, 2, 3, 4].flatMap((f) => [`${s}_Finger${f}`, `${s}_Finger${f}1`]))], BONE = Object.fromEntries(NAMES.map((n, i) => [n, i]));
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), at = (n) => V(...who.joints[BONE[n]].world);

// Picture: body on the left, head above the small things on the right. ------------------------------------------
const W = 2560, H = 1536, BODY = 1536, HEAD = 1024, KIT = { x: 1536, y: 1024, w: 1024, h: 512 };
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), srgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055), byte = (v) => Math.round(srgb(Math.max(0, Math.min(1, v))) * 255);
const step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, hex = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));
let seed = 7; const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
/** How much a colour looks like skin, 0 to 1. */
const skinny = (r, g, b) => { const hi = Math.max(r, g, b), lo = Math.min(r, g, b), c = hi - lo; if (hi < 60 || r < g || g < b * 0.94 || !c) return 0; const h = ((g - b) / c) * 60, s = c / hi; return step(3, 9, h) * step(46, 36, h) * step(0.13, 0.24, s) * step(0.9, 0.78, s) * step(60, 105, hi); };
const raw = (d, w, h, n = 3) => sharp(Buffer.from(d.buffer, d.byteOffset, d.byteLength), { raw: { width: w, height: h, channels: n } });

/** One face from two: hair, jaw and neck of the first; brows, eyes, nose and mouth of the second; then a drawn moustache. */
async function head() {
  const N = HEAD, want = hex(SKIN), read = (n) => sharp(`${FROM}${n}.webp`).removeAlpha().extract({ left: 1024, top: 0, width: 512, height: 512 }).resize(N, N, { kernel: 'lanczos3' }).raw().toBuffer();
  const toned = async (n) => {
    const d = await read(n), sum = [0, 0, 0], o = new Float32Array(N * N * 3); let count = 0;
    for (let y = 190; y < 400; y++) for (let x = 370; x < 660; x++) { const i = (y * N + x) * 3; if (skinny(d[i], d[i + 1], d[i + 2]) > 0.6) { for (let k = 0; k < 3; k++) sum[k] += lin(d[i + k] / 255); count++; } }
    for (let i = 0; i < o.length; i += 3) { const w = skinny(d[i], d[i + 1], d[i + 2]); for (let k = 0; k < 3; k++) o[i + k] = lin(d[i + k] / 255) * (1 + (want[k] / (sum[k] / count) - 1) * w); }
    return o;
  };
  const a = await toned('office-m'), b = await toned('kurta'), out = new Float32Array(N * N * 3), px = (x) => (((x + 150) / 1000) * N).toFixed(1), py = (y) => ((y / 1000) * N).toFixed(1);
  const outline = [[208, 215], [490, 215], [488, 330], [440, 372], [432, 425], [402, 432], [350, 436], [298, 432], [268, 425], [260, 372], [212, 330]].map(([x, y]) => `${px(x)} ${py(y)}`).join('L');
  const mask = await sharp(Buffer.from(`<svg width="${N}" height="${N}"><rect width="100%" height="100%"/><path fill="#fff" d="M${outline}Z"/></svg>`)).blur(11).removeAlpha().extractChannel(0).raw().toBuffer();
  const bump = (x, y, cx, cy, sx, sy) => Math.exp(-(((x - cx) / sx) ** 2) - ((y - cy) / sy) ** 2), EYE = [0.2637, 0.932], IRIS = 0.0176;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 3, m = mask[y * N + x] / 255, X = (x / N) * 1000 - 150, Y = (y / N) * 1000; for (let k = 0; k < 3; k++) out[i + k] = a[i + k] * (1 - m) + b[i + k] * m;
    // Pores and a shaved shadow on the jaw.
    const jaw = bump(X, Y, 350, 470, 190, 62) * 0.26 * (1 - bump(X, Y, 350, 405, 52, 16)), pore = 1 + (random() - 0.5) * 0.09, s = skinny(byte(out[i]), byte(out[i + 1]), byte(out[i + 2])); for (let k = 0; k < 3; k++) out[i + k] *= 1 - s + s * pore * (1 - jaw * [1, 0.92, 0.8][k]);
    // Dark brown eyes.
    const d = Math.hypot(x / N - EYE[0], y / N - EYE[1]); if (d < 0.056) { const w = step(IRIS * 1.12, IRIS * 0.9, d), l = 0.3 * out[i] + 0.59 * out[i + 1] + 0.11 * out[i + 2]; for (let k = 0; k < 3; k++) out[i + k] = out[i + k] * (1 - w) * 0.66 + w * Math.min(1, l * [0.95, 0.55, 0.32][k]); }
  }
  let hairs = ''; for (let n = 0; n < 1900; n++) { const s = random() < 0.5 ? -1 : 1, t = random() ** 0.8, x = 350 + s * (1 + t * 53), y = 378 + t * t * 19 + (random() - 0.42) * (17 - t * 9), l = 8 + random() * 6, turn = 1.25 - t * 0.75, dx = s * Math.cos(turn) * l, dy = Math.sin(turn) * l; hairs += `<path d="M${px(x)} ${py(y)}q${(dx * 0.4).toFixed(1)} ${(dy * 0.6).toFixed(1)} ${dx.toFixed(1)} ${dy.toFixed(1)}" stroke="rgb(${10 + (random() * 22 | 0)},${9 + (random() * 15 | 0)},${8 + (random() * 12 | 0)})" stroke-width="${(0.7 + random() * 0.7).toFixed(2)}" stroke-opacity="${((0.25 + random() * 0.5) * (1 - t * 0.45)).toFixed(2)}"/>`; }
  return raw(Uint8Array.from(out, byte), N, N).composite([{ input: Buffer.from(`<svg width="${N}" height="${N}" fill="none" stroke-linecap="round">${hairs}</svg>`) }]).png().toBuffer();
}

/** Shirt, trousers and belt in the uniform's colours, keeping the light and shade of the folds. */
async function body() {
  const N = BODY, cut = { left: 0, top: 0, width: 1024, height: 1024 }, col = await sharp(`${FROM}office-m.webp`).removeAlpha().extract(cut).resize(N, N, { kernel: 'lanczos3' }).raw().toBuffer(), cloth = await sharp(`${FROM}office-m.webp`).extractChannel(3).extract(cut).resize(N, N, { kernel: 'nearest' }).raw().toBuffer();
  const shirt = hex(SHIRT), trousers = hex(TROUSERS), want = hex(SKIN), mean = [0, 0, 0], out = new Uint8Array(N * N * 3); let count = 0;
  for (let i = 0; i < N * N; i += 3) if (cloth[i] < 130 && skinny(col[i * 3], col[i * 3 + 1], col[i * 3 + 2]) > 0.6) { for (let k = 0; k < 3; k++) mean[k] += lin(col[i * 3 + k] / 255); count++; }
  for (let i = 0; i < N * N; i++) {
    const c = [0, 1, 2].map((k) => lin(col[i * 3 + k] / 255)), l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], x = i % N, y = (i / N) | 0, weave = 1 + (((x >> 1) + (y >> 1)) % 2 ? 0.018 : -0.018), leg = cloth[i] > 140 && cloth[i] <= 217 && y / N < 0.437 && Math.abs(x / N - 0.5) > 0.17; let o;
    if (cloth[i] > 140 && !leg) { const f = Math.max(0.12, Math.min(1.2, (l / 0.8) ** 1.25)); o = shirt.map((v) => v * f * weave); }
    else if (leg) { const f = Math.max(0.45, Math.min(2.1, Math.sqrt(l / 0.0056))); o = y / N < 0.0215 ? [0.0065, 0.006, 0.0058].map((v) => v * (0.6 + f * 0.5)) : trousers.map((v) => v * f * weave); }
    else { const w = skinny(col[i * 3], col[i * 3 + 1], col[i * 3 + 2]); o = c.map((v, k) => v * (1 + ((want[k] * 1.02) / (mean[k] / count) - 1) * w)); }
    for (let k = 0; k < 3; k++) out[i * 3 + k] = byte(o[k]);
  }
  return raw(out, N, N).png().toBuffer();
}

/** Places of the small pictures inside their corner, in pixels: across, down, width, height. */
const TILE = { pocket: [4, 4, 312, 366], card: [330, 4, 312, 492], ribbon: [660, 4, 60, 492], plate: [740, 4, 280, 70] };
const PLAIN = { silver: '#c9cdd1', black: '#15171a', red: '#c8321c', orange: '#e06a1c', crimson: '#b8261a', amber: '#e2912a', pen: '#16233f', dial: '#0e1828', white: '#e9ebe8' };
for (const [i, k] of Object.keys(PLAIN).entries()) TILE[k] = [740 + (i % 5) * 56, 90 + Math.floor(i / 5) * 56, 48, 48];
const FONT = 'font-family="Helvetica Neue, Helvetica, Arial" font-weight="600" text-anchor="middle"', stitch = (d) => `<path d="${d}" fill="none" stroke="#787a46" stroke-opacity=".55" stroke-width="2" stroke-dasharray="7 4"/>`;
const PICTURE = {
  pocket: `<rect width="312" height="366" fill="${SHIRT}"/><rect width="312" height="366" fill="url(#down)"/>${stitch('M8 0V322L156 358L304 322V0')}${stitch('M4 58H308')}<rect width="312" height="14" fill="url(#edge)"/>`,
  card: `<rect width="312" height="492" fill="#f4f5f2"/><rect width="312" height="82" fill="#5d666c"/><text x="156" y="54" font-size="29" fill="#eef1f2" ${FONT}>TRAIN OPERATOR</text><g clip-path="url(#photo)"><rect x="86" y="112" width="140" height="170" fill="#c4d2da"/><ellipse cx="156" cy="290" rx="62" ry="52" fill="${SHIRT}"/><ellipse cx="156" cy="192" rx="32" ry="42" fill="#835839"/><path d="M121 168a35 27 0 0 1 70 0z" fill="#14100e"/><rect x="142" y="206" width="28" height="7" fill="#14100e"/></g><text x="156" y="334" font-size="32" fill="#20262a" ${FONT}>${NAME[0]}${NAME.slice(1).toLowerCase().replace(/ (.)/, (_, c) => ' ' + c.toUpperCase())}</text>${[[366, 190], [392, 150], [418, 170]].map(([y, l]) => `<rect x="${156 - l / 2}" y="${y}" width="${l}" height="9" fill="#7b8489"/>`).join('')}`,
  ribbon: `<rect width="60" height="492" fill="#131416"/><path d="M7 0V492M53 0V492" stroke="#787c82" stroke-opacity=".35" stroke-width="2" stroke-dasharray="7 4"/>`,
  plate: `<rect width="280" height="70" fill="url(#brass)"/><rect x="4" y="4" width="272" height="62" fill="none" stroke="#7a5a1e" stroke-width="3"/><text x="140" y="45" font-size="30" fill="#231a0a" ${FONT}>${NAME}</text>`,
};
const kit = () => sharp(Buffer.from(`<svg width="${KIT.w}" height="${KIT.h}" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="down" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".05"/><stop offset="1" stop-color="#46421e" stop-opacity=".08"/></linearGradient><linearGradient id="edge" x2="0" y2="1"><stop stop-color="#3c3814" stop-opacity=".55"/><stop offset="1" stop-color="#3c3814" stop-opacity="0"/></linearGradient><linearGradient id="brass" x2="1"><stop stop-color="#d9b25a"/><stop offset=".5" stop-color="#f0d68c"/><stop offset="1" stop-color="#c0953f"/></linearGradient><clipPath id="photo"><rect x="86" y="112" width="140" height="170"/></clipPath></defs>${Object.entries(TILE).map(([k, [x, y, w, h]]) => `<g transform="translate(${x} ${y})">${PICTURE[k] ?? `<rect width="${w}" height="${h}" fill="${PLAIN[k]}"/>`}</g>`).join('')}</svg>`)).png().toBuffer();

await sharp({ create: { width: W, height: H, channels: 3, background: '#101010' } }).composite([{ input: await body(), left: 0, top: 0 }, { input: await head(), left: BODY, top: 0 }, { input: await kit(), left: KIT.x, top: KIT.y }]).webp({ quality: 88 }).toFile(`${FROM}driver.webp`);

// Shape ----------------------------------------------------------------------------------------------------------
const file = fs.readFileSync(`${FROM}office-m.bin`), all = file.buffer.slice(file.byteOffset, file.byteOffset + file.length), n = who.corners, [p0, n0, u0, b0, w0, t0, i0] = who.at;
const P0 = new Float32Array(all, p0, n * 3), N0 = new Int8Array(all, n0, n * 3), U0 = new Float32Array(all, u0, n * 2), B0 = new Uint8Array(all, b0, n * 4), W0 = new Uint8Array(all, w0, n * 4), T0 = new Uint8Array(all, t0, n), I0 = new Uint16Array(all, i0, who.levels[0]);
/** The corners of one part as plain lists, with its place in the new picture. */
function part(kind, place) {
  const o = { p: [], n: [], u: [], b: [], w: [], i: [] }, seen = new Map();
  for (let k = 0; k < I0.length; k += 3) if (T0[I0[k]] === kind) for (const v of [I0[k], I0[k + 1], I0[k + 2]]) { let id = seen.get(v); if (id === undefined) { seen.set(v, (id = o.p.length / 3)); o.p.push(...P0.subarray(v * 3, v * 3 + 3)); o.n.push(...[0, 1, 2].map((q) => N0[v * 3 + q] / 127)); o.u.push(...place(U0[v * 2], U0[v * 2 + 1])); o.b.push(...B0.subarray(v * 4, v * 4 + 4)); o.w.push(...[0, 1, 2, 3].map((q) => W0[v * 4 + q] / 255)); } o.i.push(id); }
  return o;
}
/** Rounds a coarse shape: every edge gets a middle point, lifted towards the curve its two ends suggest. */
function rounder(g, lift) {
  const o = { p: [...g.p], n: [...g.n], u: [...g.u], b: [...g.b], w: [...g.w], i: [] }, seen = new Map(), v3 = (a, i) => V(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]);
  const middle = (a, b) => {
    const key = Math.min(a, b) * 1e6 + Math.max(a, b); if (seen.has(key)) return seen.get(key);
    const pa = v3(g.p, a), pb = v3(g.p, b), na = v3(g.n, a), nb = v3(g.n, b), m = pa.clone().add(pb).multiplyScalar(0.5), on = (p, nn) => m.clone().addScaledVector(nn, -m.clone().sub(p).dot(nn)); m.lerp(on(pa, na).add(on(pb, nb)).multiplyScalar(0.5), na.dot(nb) > 0.3 ? lift : 0);
    const id = o.p.length / 3, load = {}; for (const v of [a, b]) for (let q = 0; q < 4; q++) load[g.b[v * 4 + q]] = (load[g.b[v * 4 + q]] ?? 0) + g.w[v * 4 + q] / 2;
    o.p.push(...m.toArray()); o.n.push(...na.add(nb).normalize().toArray()); o.u.push((g.u[a * 2] + g.u[b * 2]) / 2, (g.u[a * 2 + 1] + g.u[b * 2 + 1]) / 2); joints(o, Object.entries(load)); seen.set(key, id); return id;
  };
  for (let k = 0; k < g.i.length; k += 3) { const [a, b, c] = g.i.slice(k, k + 3), x = middle(a, b), y = middle(b, c), z = middle(c, a); o.i.push(a, x, z, x, b, y, z, y, c, x, y, z); }
  return o;
}
/** Keeps the four joints that matter most. */
function joints(o, load) { const four = load.map(([b, w]) => [+b, w]).sort((x, y) => y[1] - x[1]).slice(0, 4), sum = four.reduce((s, x) => s + x[1], 0); for (let q = 0; q < 4; q++) { o.b.push(four[q]?.[0] ?? 0); o.w.push(four[q] ? four[q][1] / sum : 0); } }

const clothes = rounder(part(0, (u, v) => [(u * 1536 * (BODY / 1024)) / W, (v * BODY) / H]), 0.6), face = rounder(rounder(part(1, (u, v) => [(BODY + ((u * 1536 - 1024) / 512) * HEAD) / W, (v * 2 * HEAD) / H]), 0.7), 0.7);
const small = { p: [], n: [], u: [], b: [], w: [], i: [] }, metal = { p: [], n: [], u: [], b: [], w: [], i: [] };
/** Place in the picture of a point of a tile, both from 0 to 1, downwards. */
const spot = (tile, u, v) => { const [x, y, w, h] = TILE[tile]; return [(KIT.x + x + 1 + u * (w - 2)) / W, (KIT.y + y + 1 + v * (h - 2)) / H]; };
/** Adds a shape that moves with the joints in `load`. */
function fix(g, tile, load, into = small) { const start = into.p.length / 3, a = g.attributes, ix = g.index ? [...g.index.array] : [...Array(a.position.count).keys()]; for (let i = 0; i < a.position.count; i++) { into.p.push(a.position.getX(i), a.position.getY(i), a.position.getZ(i)); into.n.push(a.normal.getX(i), a.normal.getY(i), a.normal.getZ(i)); into.u.push(...(PLAIN[tile] ? spot(tile, 0.5, 0.5) : spot(tile, a.uv.getX(i), 1 - a.uv.getY(i)))); joints(into, load); } into.i.push(...ix.map((i) => i + start)); }

// Things sewn or pinned on: points are dropped straight back onto the shirt, and move with it.
const cloth = new THREE.BufferGeometry(); cloth.setAttribute('position', new THREE.Float32BufferAttribute(clothes.p, 3)); cloth.setAttribute('normal', new THREE.Float32BufferAttribute(clothes.n, 3)); cloth.setIndex(clothes.i);
const sheet = new THREE.Mesh(cloth, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster();
function drop(x, y, under = false) {
  ray.set(V(x, y, 1), V(0, 0, -1)); const hits = ray.intersectObject(sheet), h = under ? hits.filter((q) => q.point.z > 0.01).at(-1) : hits[0]; if (!h) throw new Error(`Nothing to pin to at ${x}, ${y}`);
  const c = [h.face.a, h.face.b, h.face.c], part = THREE.Triangle.getBarycoord(h.point, ...c.map((v) => V(...clothes.p.slice(v * 3, v * 3 + 3))), V()), normal = V(), load = {};
  c.forEach((v, j) => { const k = part.getComponent(j); normal.addScaledVector(V(...clothes.n.slice(v * 3, v * 3 + 3)), k); for (let q = 0; q < 4; q++) load[clothes.b[v * 4 + q]] = (load[clothes.b[v * 4 + q]] ?? 0) + clothes.w[v * 4 + q] * k; });
  return { at: h.point.clone(), n: normal.normalize(), load: Object.entries(load) };
}
/** A thick patch laid on the cloth. A stiff one stays flat. */
function patch(tile, nx, ny, place, thick, { stiff = false, under = false } = {}) {
  const top = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) top.push(drop(...place(i / nx, j / ny), under));
  if (stiff) { const normal = V(), mid = V(); for (const t of top) { normal.add(t.n); mid.add(t.at); } normal.normalize(); mid.divideScalar(top.length); const off = (t) => t.at.clone().sub(mid).dot(normal), high = Math.max(...top.map(off)), load = top[(top.length / 2) | 0].load; for (const t of top) { t.at.addScaledVector(normal, high - off(t)); t.n = normal; t.load = load; } }
  const count = top.length, points = [...top.map((t) => t.at.clone().addScaledVector(t.n, thick)), ...top.map((t) => t.at.clone().addScaledVector(t.n, -0.004))], tri = [], id = (i, j) => j * (nx + 1) + i, rim = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) tri.push(id(i, j), id(i, j + 1), id(i + 1, j), id(i + 1, j), id(i, j + 1), id(i + 1, j + 1));
  for (let i = 0; i < nx; i++) rim.push([id(i, 0), id(i + 1, 0)], [id(i + 1, ny), id(i, ny)]); for (let j = 0; j < ny; j++) rim.push([id(0, j + 1), id(0, j)], [id(nx, j), id(nx, j + 1)]); for (const [a, b] of rim) tri.push(a, b, a + count, b, b + count, a + count);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap((q) => q.toArray()), 3)); g.setIndex(tri); g.computeVertexNormals();
  const start = small.p.length / 3; points.forEach((q, i) => { small.p.push(...q.toArray()); small.n.push(...[0, 1, 2].map((k) => g.attributes.normal.getComponent(i, k))); small.u.push(...spot(tile, (i % count % (nx + 1)) / nx, Math.floor((i % count) / (nx + 1)) / ny)); joints(small, top[i % count].load); }); small.i.push(...tri.map((i) => i + start));
}
const square = (x, y, w, h) => (u, v) => [x + (u - 0.5) * w, y + (0.5 - v) * h], one = (n_) => [[BONE[n_], 1]], chestLoad = [[BONE.Spine2, 0.4], [BONE.Spine1, 0.6]];
patch('pocket', 12, 14, square(0.094, 1.252, 0.104, 0.122), 0.0018); patch('plate', 8, 3, square(0.094, 1.346, 0.076, 0.019), 0.0042, { stiff: true });
// Black ribbon from under the collar, with a plain identity card. No emblem anywhere.
const low = 1.236; for (const s of [1, -1]) patch('ribbon', 3, 30, (u, v) => [s * (0.066 - 0.06 * v ** 0.92) + (u - 0.5) * 0.0121, 1.463 + (low + 0.052 - 1.463) * v + s * (u - 0.5) * 0.0038], 0.0028, { under: true });
const chest = Math.max(...[-0.02, 0, 0.02].flatMap((x) => [-0.04, 0, 0.04].map((y) => drop(x, low + y).at.z)));
fix(new THREE.BoxGeometry(0.054, 0.084, 0.0026).translate(0, low, chest + 0.005), 'white', chestLoad); fix(new THREE.PlaneGeometry(0.052, 0.082).translate(0, low, chest + 0.0066), 'card', chestLoad); fix(new THREE.BoxGeometry(0.016, 0.018, 0.004).translate(0, low + 0.05, chest + 0.006), 'silver', chestLoad, metal);
{ // Belt buckle: a plain frame with its pin.
  const y = 0.97, z = drop(0, y).at.z, frame = new THREE.Shape([[-0.021, -0.0165], [0.021, -0.0165], [0.021, 0.0165], [-0.021, 0.0165]].map(([a, b]) => new THREE.Vector2(a, b))); frame.holes.push(new THREE.Path([[-0.0165, -0.012], [-0.0165, 0.012], [0.0165, 0.012], [0.0165, -0.012]].map(([a, b]) => new THREE.Vector2(a, b))));
  fix(new THREE.ExtrudeGeometry(frame, { depth: 0.003, bevelEnabled: true, bevelSize: 0.0008, bevelThickness: 0.0008, bevelSegments: 2 }).translate(0, y, z + 0.002), 'silver', one('Pelvis'), metal); fix(new THREE.BoxGeometry(0.038, 0.0032, 0.003).translate(0, y, z + 0.005), 'silver', one('Pelvis'), metal);
}
{ const z = drop(0.126, 1.3).at.z; fix(new THREE.CylinderGeometry(0.0042, 0.0042, 0.034, 12).translate(0.126, 1.316, z + 0.004), 'pen', one('Spine2')); fix(new THREE.BoxGeometry(0.003, 0.028, 0.0025).translate(0.126, 1.309, z + 0.0098), 'silver', one('Spine2'), metal); }
/** Directions at a wrist: along the forearm, out of the back of the hand, and across. */
const wrist = (s) => { const hand = at(`${s}_Hand`), along = hand.clone().sub(at(`${s}_Forearm`)).normalize(), back = V().crossVectors(along, at(`${s}_Finger1`).sub(at(`${s}_Finger4`)).normalize()).normalize(); if (s === 'L' && back.x < 0) back.negate(); return { hand, along, back, side: V().crossVectors(along, back).normalize() }; };
{ // Watch on the left wrist.
  const { hand, along, back, side } = wrist('L'), c = hand.clone().addScaledVector(along, 0.004), stand = (g, up) => g.applyMatrix4(new THREE.Matrix4().makeBasis(along, back, side.clone().negate()).setPosition(c.clone().addScaledVector(back, up)));
  fix(new THREE.CylinderGeometry(1, 1, 0.018, 28, 1, true).applyMatrix4(new THREE.Matrix4().makeBasis(back.clone().multiplyScalar(0.0235), along, side.clone().multiplyScalar(0.031)).setPosition(c)), 'black', one('L_Hand'));
  fix(stand(new THREE.CylinderGeometry(0.0185, 0.0195, 0.008, 32), 0.0255), 'silver', one('L_Hand'), metal); fix(stand(new THREE.CylinderGeometry(0.0155, 0.0155, 0.001, 32), 0.0301), 'dial', one('L_Hand'));
}
{ // Red and orange thread on the right.
  const { hand, along, back, side } = wrist('R'); for (const [i, k] of ['red', 'orange', 'crimson', 'amber'].entries()) fix(new THREE.TorusGeometry(1, 0.052, 6, 40).applyMatrix4(new THREE.Matrix4().makeBasis(back.clone().multiplyScalar(0.0238 + (i % 2) * 0.0005), side.clone().multiplyScalar(0.0312), along.clone().multiplyScalar(0.026)).setPosition(hand.clone().addScaledVector(along, 0.0075 + i * 0.0027))), k, one('R_Hand'));
}

// One list of corners; cloth, skin and small things share a material, metal has its own. --------------------------
const joined = { p: [], n: [], u: [], b: [], w: [] }, lists = []; for (const group of [[clothes, face, small], [metal]]) { const list = []; for (const g of group) { const start = joined.p.length / 3; for (const k of ['p', 'n', 'u', 'b', 'w']) for (const x of g[k]) joined[k].push(x); for (const i of g.i) list.push(i + start); } lists.push(list); }
const corners = joined.p.length / 3; if (corners > 65535) throw new Error('Too many corners');
const load = []; for (let i = 0; i < corners; i++) { const w = [0, 1, 2, 3].map((k) => Math.round(joined.w[i * 4 + k] * 255)); w[0] += 255 - w.reduce((x, y) => x + y, 0); load.push(...w); }
const parts = [new Float32Array(joined.p), new Int8Array(corners * 4).map((_, i) => (i % 4 === 3 ? 0 : Math.round(joined.n[((i / 4) | 0) * 3 + (i % 4)] * 127))), new Uint16Array(joined.u.map((x) => Math.round(Math.max(0, Math.min(1, x)) * 65535))), new Uint8Array(joined.b), new Uint8Array(load), ...lists.map((l) => new Uint16Array(l))], where = [], chunks = []; let size = 0;
for (const a of parts) { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = (4 - (b.length % 4)) % 4; where.push(size); chunks.push(b, Buffer.alloc(pad)); size += b.length + pad; }
fs.writeFileSync(`${FROM}driver.bin`, Buffer.concat(chunks)); fs.writeFileSync('src/world/driver.json', JSON.stringify({ body: 'office-m', joints: NAMES, corners, at: where, lists: lists.map((l) => l.length) }));
console.log(corners, 'corners', lists.map((l) => l.length / 3).join(' + '), 'triangles', (size / 1e6).toFixed(2), 'MB', (fs.statSync(`${FROM}driver.webp`).size / 1e6).toFixed(2), 'MB picture');
