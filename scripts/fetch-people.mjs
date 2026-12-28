// Fetches the 3D passengers and their movements from Microsoft Rocketbox (MIT), gives them Delhi's looks, and packs them.
// Usage: node scripts/fetch-people.mjs [folder that keeps the originals]   Without a folder they are deleted at the end.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { MeshoptSimplifier } from 'meshoptimizer';
import { body, BONES, fbx, movement, tga, THREE } from './people/read.mjs';
import { backpack, drape, glasses, handbag, joint, lanyard, laptopBag, longKurti, PART, phone, remove, saree, sling, tuck, turban } from './people/clothing.mjs';

const kept = process.argv[2], raw = kept ?? fs.mkdtempSync(path.join(os.tmpdir(), 'people-')), out = 'public/models/people', RATE = 20;
const base = 'https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/', headers = { 'User-Agent': 'yellow-line-sim/1.1' };
fs.mkdirSync(raw, { recursive: true }); fs.mkdirSync(out, { recursive: true });
const tree = (await (await fetch('https://api.github.com/repos/microsoft/Microsoft-Rocketbox/git/trees/master?recursive=1', { headers })).json()).tree.filter((x) => x.type === 'blob').map((x) => x.path);
async function get(test) {
  const from = tree.find(test); if (!from) throw new Error(`Not in the library: ${test}`); const file = path.join(raw, path.basename(from));
  if (!fs.existsSync(file)) { const r = await fetch(base + from.split('/').map(encodeURIComponent).join('/'), { headers }); if (!r.ok) throw new Error(`${r.status} ${from}`); fs.writeFileSync(file, Buffer.from(await r.arrayBuffer())); }
  return file;
}
const picture = (who, kind) => (tree.some((p) => p.includes(`/${who}/Textures/`) && p.startsWith('Assets/') && new RegExp(`_${kind}_color\\.tga$`).test(p)) ? get((p) => p.startsWith('Assets/') && p.includes(`/${who}/Textures/`) && new RegExp(`_${kind}_color\\.tga$`).test(p)).then(tga) : undefined);

/*
 * The cast: mostly students and office people of 18 to 45 in everyday modern clothes, with a few in traditional dress.
 * `skin` is the finished tone; `head` borrows another person's head; `wear` adds clothes and `carry` bags and small things.
 * `tops` and `legs` say whether shirt and trousers may be dyed differently for each passenger; `legsAt` marks the trousers in
 * the body picture where the joints alone cannot tell; `dye` limits dyeing to part of an outfit; `clean` rubs out a print.
 * `often` is how common the person is: the traditional ones together make about one in ten.
 */
const grey = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b) < 34, low = (v0, u0 = 0.3) => both((u, v) => v > v0 && u < u0), high = (v0, u0 = 0.3) => both((u, v) => v < v0 && u < u0), both = (f) => (u, v) => f(u, v) || f(1 - u, v);
const CAST = [
  { name: 'student-f', from: 'Female_Adult_08', sex: 'f', kind: 'student', often: 1.3, skin: '#bd8c66', carry: ['backpack'], tops: true, legs: true, legsAt: low(0.555, 0.325), plainTop: true },
  { name: 'student-m', from: 'Male_Adult_17', sex: 'm', kind: 'student', often: 1.3, skin: '#a97a55', carry: ['backpack'], tops: true, legs: true, legsAt: high(0.435), clean: [[0.47, 0.46, 0.60, 0.55]] },
  { name: 'office-m', from: 'Business_Male_06', sex: 'm', kind: 'office', often: 1.4, skin: '#b08059', carry: ['laptop', 'lanyard', 'glasses'], tops: true, legs: true, legsAt: high(0.45) },
  { name: 'office-f', from: 'Female_Adult_05', sex: 'f', kind: 'office', often: 1.2, skin: '#bf906b', carry: ['handbag'], tops: true, legs: true, legsAt: low(0.55, 0.295), skinAt: high(0.29, 0.31), dye: (r, g, b, u, v) => !(v > 0.725 || (v > 0.4 && Math.abs(u - 0.49) < 0.075 && b > r - 6)) },
  { name: 'casual-m', from: 'Male_Adult_07', sex: 'm', kind: 'casual', often: 1.2, skin: '#a87852', carry: ['sling'], tops: true, legs: true, legsAt: high(0.46), dye: grey },
  { name: 'kurti', from: 'Female_Adult_03', sex: 'f', kind: 'casual', often: 1.2, skin: '#b98862', carry: ['purse'], tops: true, legs: true, legsAt: both((u, v) => v > 0.55 && u < 0.29), clean: [[0.24, 0.34, 0.34, 0.46]] },
  { name: 'dress', from: 'Female_Adult_02', head: 'Female_Adult_08', sex: 'f', kind: 'casual', often: 0.9, skin: '#c0916c', carry: ['purse'], tops: true, legs: true, legsAt: both((u, v) => v > 0.505 && v < 0.765 && u < 0.31), plainTop: true },
  { name: 'long-kurti', from: 'Female_Adult_17', head: 'Female_Adult_05', sex: 'f', kind: 'office', often: 1.1, skin: '#b58460', carry: ['kurti', 'handbag'], tops: true, legs: true, legsAt: low(0.545, 0.335), plainTop: true },
  { name: 'shirt-f', from: 'Female_Adult_01', head: 'Female_Adult_03', sex: 'f', kind: 'student', often: 1.0, skin: '#b88863', carry: ['backpack'], tops: true, legs: true, legsAt: low(0.56, 0.31), skinAt: both((u, v) => (v < 0.27 && u < 0.3) || (v > 0.3 && v < 0.52 && u < 0.225)) },
  { name: 'cardigan', from: 'Female_Adult_09', sex: 'f', kind: 'office', often: 0.8, skin: '#bd8d68', carry: ['handbag'], tops: true, legs: true, legsAt: low(0.525, 0.31), skinAt: (u, v) => (v < 0.3 && (u < 0.21 || u > 0.79)) || (v > 0.42 && v < 0.6 && Math.abs(u - 0.5) < 0.06) },
  { name: 'hoodie', from: 'Male_Adult_20', sex: 'm', kind: 'student', often: 1.0, skin: '#ad7e59', carry: ['backpack'], tops: true, legs: true, legsAt: high(0.45, 0.31), skinAt: both((u, v) => v > 0.695 && u < 0.255) },
  { name: 'tee-m', from: 'Male_Adult_09', head: 'Business_Male_05', sex: 'm', kind: 'student', often: 1.0, skin: '#99694a', carry: ['sling'], tops: true, legs: true, legsAt: high(0.44, 0.31), clean: [[0.42, 0.5, 0.62, 0.70], [0.07, 0.7, 0.18, 0.86]] },
  { name: 'shirt-m', from: 'Male_Adult_11', head: 'Business_Male_06', sex: 'm', kind: 'casual', often: 1.0, skin: '#a4744f', tops: true, legs: true, legsAt: high(0.445, 0.31) },
  { name: 'sweater', from: 'Male_Adult_02', sex: 'm', kind: 'office', often: 0.8, skin: '#b4855f', carry: ['laptop'], tops: true, legs: true, legsAt: high(0.45, 0.31), skinAt: both((u, v) => v > 0.83 && u < 0.27) },
  { name: 'turban', from: 'Male_Adult_08', head: 'Male_Adult_15', sex: 'm', kind: 'casual', often: 0.3, skin: '#a97a53', wear: 'turban', tops: true, bare: (u, v) => (v > 0.62 && v < 0.8 && u > 0.11) || (u > 0.68 && v > 0.7) },
  { name: 'saree', from: 'Female_Adult_08', sex: 'f', kind: 'traditional', often: 0.3, skin: '#b98760', wear: 'saree', tops: true, plainTop: true },
  { name: 'kurta', from: 'Male_Adult_15', sex: 'm', kind: 'traditional', often: 0.25, skin: '#ad7d55', tops: true, legs: true, legsAt: both((u, v) => v < 0.445 && u < 0.32) },
];
const CARRY = { kurti: longKurti, backpack, laptop: laptopBag, handbag, purse: (p) => handbag(p, 1, true), sling, lanyard, glasses };
/** Movements for each sex, and how long to keep of the long ones. `loop` ones are blended back to their start. */
const MOVES = { walk: ['walk_neutral_01'], slow: ['walk_slow_01'], stroll: ['walk_stroll_01'], fast: ['walk_fast_01'], stand: ['idle_neutral_01', 8], breathe: ['idle_breathe_01', 7], look: ['idle_look_around_01', 9], phone: ['cell_phone_textmessage', 10], talk: ['gestic_talk_neutral_01', 9], listen: ['gestic_listen_neutral_01', 8], sitdown: ['sit_down_chair_01'], sit: ['sit_chair_idle_neutral_01', 10], standup: ['sit_stand_up_chair_01'], hold: ['idle_neutral_01', 8, [-0.13, 1.9, 0.46]] };
const ONCE = new Set(['sitdown', 'standup']), WALKS = new Set(['walk', 'slow', 'stroll', 'fast']);

// Movements ----------------------------------------------------------------
const clips = {};
for (const sex of ['m', 'f']) {
  const list = [], turns = [], hips = []; let first = 0, back = 0; // how far the hips move back in sitting down
  for (const [name, [file, longest, strap]] of Object.entries(MOVES)) {
    const m = movement(await get((p) => p.startsWith('Assets/Animations/') && p.endsWith(`/${sex}_${file}.max.fbx`)), RATE, longest, strap), n = m.frames, travel = WALKS.has(name) ? m.hips[n][2] - m.hips[0][2] : 0, fade = ONCE.has(name) || WALKS.has(name) ? 0 : 14; if (name === 'sitdown') back = m.hips[n][2] - m.hips[0][2]; const shift = name === 'sit' ? back : name === 'standup' ? m.hips[0][2] - m.hips[n][2] : 0;
    for (let i = 0; i <= n; i++) {
      // The last part of a long idle eases into its first pose, so that it can go round for ever.
      const k = fade && i > n - fade ? ((i - n + fade) / fade) ** 2 * (3 - 2 * ((i - n + fade) / fade)) : 0;
      m.turns[i].forEach((q, b) => { const e = m.turns[0][b], s = q[0] * e[0] + q[1] * e[1] + q[2] * e[2] + q[3] * e[3] < 0 ? -1 : 1, o = q.map((x, j) => x * (1 - k) + s * e[j] * k), l = Math.hypot(...o); turns.push(...o.map((x) => Math.round((x / l) * 32767))); });
      // A walk is recorded crossing the room; the crossing is taken out, because the game moves the person.
      const [x, y, z] = m.hips[i], a = m.hips[0]; hips.push(x * (1 - k) + a[0] * k, y * (1 - k) + a[1] * k, (WALKS.has(name) ? z - a[2] - travel * (i / n) : z - a[2]) * (1 - k) + shift);
    }
    list.push({ name, first, frames: n, seconds: +m.duration.toFixed(3), speed: +(travel / m.duration).toFixed(3), once: ONCE.has(name) || undefined }); first += n + 1;
  }
  fs.writeFileSync(`${out}/${sex}.bin`, Buffer.concat([Buffer.from(new Int16Array(turns).buffer), Buffer.from(new Float32Array(hips).buffer)])); clips[sex] = { frames: first, list };
}

// Pictures -----------------------------------------------------------------
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), srgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055), hex = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255)), step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** How much a colour looks like skin, 0 to 1. */
function skinny(r, g, b) { const hi = Math.max(r, g, b), lo = Math.min(r, g, b), c = hi - lo; if (hi < 70 || r < g || g < b * 0.94 || !c) return 0; const hue = ((g - b) / c) * 60, sat = c / hi; return step(3, 9, hue) * step(46, 36, hue) * step(0.13, 0.24, sat) * step(0.86, 0.72, sat) * step(70, 110, hi); }
/** Turns skin to the wanted tone, keeping its shading, and hair and brows to near black. */
function recolour(t, tone, head, where) {
  const { data } = t, sum = [0, 0, 0, 0]; for (let i = 0; i < data.length; i += 44) { const w = skinny(data[i], data[i + 1], data[i + 2]); if (w > 0.6) { for (let k = 0; k < 3; k++) sum[k] += lin(data[i + k] / 255) * w; sum[3] += w; } }
  const want = hex(tone), gain = want.map((x, k) => x / (sum[k] / (sum[3] || 1) || 1));
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]], w = where && !where(((i / 4) % t.width) / t.width, Math.floor(i / 4 / t.width) / t.height) ? 0 : skinny(r, g, b), l = (0.3 * r + 0.59 * g + 0.11 * b) / 255, dark = head && r >= b - 3 ? step(0.42, 0.24, l) * (1 - w) : 0;
    for (let k = 0; k < 3; k++) { let v = lin(data[i + k] / 255) * (1 + (gain[k] - 1) * w); if (dark) v = v * (1 - dark) + lin(l) * [0.42, 0.38, 0.36][k] * dark; data[i + k] = Math.round(srgb(Math.min(1, v)) * 255); }
  }
  return t;
}
const image = (t) => sharp(t.data, { raw: { width: t.width, height: t.height, channels: 4 } });
/** One picture per person, 1536 by 1024: body on the left, head above hair cards on the right. Clear parts of the body say what may be dyed. */
async function atlas(p, who) {
  const bodyPic = recolour(await picture(who.from, 'body'), who.skin, false, who.skinAt), headPic = recolour(await picture(who.head ?? who.from, 'head'), who.skin, true), hairPic = await picture(who.head ?? who.from, 'opacity');
  const W = 1536, H = 1024, o = Buffer.alloc(W * H * 4), B = 1024, small = await image(bodyPic).removeAlpha().resize(B, B).raw().toBuffer();
  // Which cloth each spot of the body picture belongs to, read off the triangles that use it.
  const cloth = new Uint8Array(B * B); for (let i = 0; i < p.part.length; i += 3) {
    if (p.part[i] !== PART.body) continue; const q = [0, 1, 2].map((k) => [p.uv[(i + k) * 2] * B, p.uv[(i + k) * 2 + 1] * B]), y = (p.position[i * 3 + 1] + p.position[i * 3 + 4] + p.position[i * 3 + 7]) / 3, b = BONES[p.bone[i * 4]], kind = /Foot|Toe/.test(b) ? 0 : /Thigh|Calf/.test(b) || (b === 'Bip01_Pelvis' && y < joint(p, 'Pelvis').y - 0.03) ? 2 : 1;
    const [x0, x1] = [Math.min(...q.map((v) => v[0])), Math.max(...q.map((v) => v[0]))], [y0, y1] = [Math.min(...q.map((v) => v[1])), Math.max(...q.map((v) => v[1]))], area = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]); if (Math.abs(area) < 1e-6) continue;
    for (let y = Math.max(0, Math.floor(y0) - 1); y <= Math.min(B - 1, y1 + 1); y++) for (let x = Math.max(0, Math.floor(x0) - 1); x <= Math.min(B - 1, x1 + 1); x++) { const e = q.map((a, k) => { const c = q[(k + 1) % 3]; return ((c[0] - a[0]) * (y - a[1]) - (x - a[0]) * (c[1] - a[1])) / area; }); if (Math.min(...e) > -0.06) cloth[y * B + x] = who.legsAt?.(x / B, y / B) ? 2 : who.skinAt?.(x / B, y / B) ? 0 : who.legsAt && kind ? 1 : kind; }
  }
  for (const [u0, v0, u1, v1] of who.clean ?? []) { // rub out a mark by smoothing across it
    const soft = await image(bodyPic).removeAlpha().resize(B, B).blur(26).raw().toBuffer(); for (let y = Math.round(v0 * B); y < v1 * B; y++) for (let x = Math.round(u0 * B); x < u1 * B; x++) { const e = Math.min(x / B - u0, u1 - x / B, y / B - v0, v1 - y / B) * B, k = step(0, 12, e), i = (y * B + x) * 3; for (let c = 0; c < 3; c++) small[i + c] = small[i + c] * (1 - k) + soft[i + c] * k; }
  }
  if (who.plainTop) { // a printed shirt becomes plain cloth: only the soft shading of its folds is kept
    const soft = await image(bodyPic).removeAlpha().resize(B, B).blur(9).raw().toBuffer(); for (let i = 0; i < B * B; i++) if (cloth[i] === 1 && skinny(small[i * 3], small[i * 3 + 1], small[i * 3 + 2]) < 0.4) for (let k = 0; k < 3; k++) small[i * 3 + k] = Math.max(110, soft[i * 3 + k] * 0.4 + 130 * 0.6 + (small[i * 3 + k] - soft[i * 3 + k]) * 0.25);
  }
  for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) { const i = y * B + x, k = (y * W + x) * 4; for (let c = 0; c < 3; c++) o[k + c] = small[i * 3 + c]; const s = who.skinAt ? 0 : skinny(small[i * 3], small[i * 3 + 1], small[i * 3 + 2]); o[k + 3] = cloth[i] === 1 && s < 0.45 && (who.dye?.(small[i * 3], small[i * 3 + 1], small[i * 3 + 2], x / B, y / B) ?? true) ? 255 : cloth[i] === 2 && s < 0.45 ? 170 : 90; }
  const put = (buf, size, left, top) => { for (let y = 0; y < size; y++) buf.copy(o, ((top + y) * W + left) * 4, y * size * 4, (y + 1) * size * 4); };
  const face = await image(headPic).removeAlpha().ensureAlpha().resize(512, 512).sharpen(0.6).raw().toBuffer(); for (let i = 3; i < face.length; i += 4) face[i] = 255; put(face, 512, 1024, 0);
  if (hairPic) { const d = hairPic.data; for (let i = 0; i < d.length; i += 4) { const l = lin((0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) / 255); for (let k = 0; k < 3; k++) d[i + k] = Math.round(srgb(Math.max(l, 0.004) * [0.6, 0.52, 0.48][k]) * 255); } put(await image(hairPic).resize(512, 512).raw().toBuffer(), 512, 1024, 512); }
  const mean = (kind) => { let s = 0, n = 0; for (let i = 0; i < B * B; i += 3) if (cloth[i] === kind) { const l = lin((0.3 * small[i * 3] + 0.59 * small[i * 3 + 1] + 0.11 * small[i * 3 + 2]) / 255); s += l; n++; } return +(s / (n || 1)).toFixed(4); };
  await sharp(o, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 86, alphaQuality: 90, exact: true }).toFile(`${out}/${who.name}.webp`); return [mean(1), mean(2)];
}

// Bodies -------------------------------------------------------------------
await MeshoptSimplifier.ready;
/** Shares corners, lists the triangles, and makes two simpler copies for people further away. */
function pack(p) {
  const key = new Map(), order = [], index = [], n = p.part.length, str = (i) => [0, 1, 2].map((k) => Math.round(p.position[i * 3 + k] * 4e3)).join() + '|' + [0, 1, 2].map((k) => Math.round(p.normal[i * 3 + k] * 24)).join() + '|' + [0, 1].map((k) => Math.round(p.uv[i * 2 + k] * 2e3)).join() + '|' + p.part[i];
  for (let i = 0; i < n; i++) { const k = str(i); let v = key.get(k); if (v === undefined) { v = order.length; key.set(k, v); order.push(i); } index.push(v); }
  const pick = (a, m) => order.flatMap((i) => a.slice(i * m, i * m + m)), position = new Float32Array(pick(p.position, 3)), normal = pick(p.normal, 3), uv = pick(p.uv, 2), bones = pick(p.bone, 4), weight = pick(p.weight, 4), part = pick(p.part, 1);
  // Atlas places. Cloth keeps its own measure in metres.
  for (let i = 0; i < part.length; i++) { const u = ((uv[i * 2] % 1) + 1) % 1, v = ((uv[i * 2 + 1] % 1) + 1) % 1; if (part[i] === PART.body || part[i] === PART.skin) { uv[i * 2] = (u * 1024) / 1536; uv[i * 2 + 1] = v; } else if (part[i] === PART.head) { uv[i * 2] = (1024 + u * 512) / 1536; uv[i * 2 + 1] = v / 2; } else if (part[i] === PART.hair) { uv[i * 2] = (1024 + u * 512) / 1536; uv[i * 2 + 1] = 0.5 + v / 2; } }
  const levels = [index], attributes = new Float32Array(part.length * 3); for (let i = 0; i < part.length; i++) { attributes[i * 3] = uv[i * 2]; attributes[i * 3 + 1] = uv[i * 2 + 1]; attributes[i * 3 + 2] = part[i]; }
  for (const [share, error] of [[0.34, 0.02], [0.1, 0.08]]) { const [small] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(index), position, 3, attributes, 3, [0.6, 0.6, 2], null, Math.floor((index.length * share) / 3) * 3, error); levels.push([...small]); }
  const whole = []; for (let i = 0; i < part.length; i++) { const w = [0, 1, 2, 3].map((k) => Math.round(weight[i * 4 + k] * 255)); w[0] += 255 - w.reduce((a, b) => a + b, 0); whole.push(...w); }
  return { count: part.length, position, normal: new Int8Array(normal.map((x) => Math.round(x * 127))), uv: new Float32Array(uv), bones: new Uint8Array(bones), weight: new Uint8Array(whole), part: new Uint8Array(part), levels: levels.map((l) => new Uint16Array(l)) };
}

// Which hand holds the phone: the one raised higher while texting.
const texting = Object.fromEntries(await Promise.all(['m', 'f'].map(async (s) => { const g = fbx(await get((p) => p.startsWith('Assets/Animations/') && p.endsWith(`/${s}_cell_phone_textmessage.max.fbx`))), mixer = new THREE.AnimationMixer(g); mixer.clipAction(g.animations[0]).play(); mixer.setTime(4); g.updateMatrixWorld(true); const y = (n) => { let o; g.traverse((x) => { if (x.name === n) o ??= x; }); return o.matrixWorld.elements[13]; }; return [s, y('Bip01_L_Hand') > y('Bip01_R_Hand') ? 'L' : 'R']; })));
console.log('phone hands', texting);

const people = [];
for (const who of CAST) {
  let p = body(await get((q) => q.startsWith('Assets/Avatars/') && q.endsWith(`/${who.from}.fbx`))); const kinds = p.names.map((n) => (/opacity|hair/i.test(n) ? PART.hair : /head/i.test(n) ? PART.head : PART.body)); p.part = p.part.map((m) => kinds[m]);
  if (who.head && who.head !== who.from) { // another head on these shoulders, moved to sit on this neck
    const other = body(await get((q) => q.startsWith('Assets/Avatars/') && q.endsWith(`/${who.head}.fbx`))); other.part = other.part.map((m) => (/opacity|hair/i.test(other.names[m]) ? PART.hair : /head/i.test(other.names[m]) ? PART.head : PART.body)); const move = joint(p, 'Head').clone().sub(joint(other, 'Head')), only = remove(other, (i) => other.part[i] === PART.body || (other.part[i] === PART.head && who.bare?.(((other.uv[i * 2] % 1) + 1) % 1, ((other.uv[i * 2 + 1] % 1) + 1) % 1)));
    p = remove(p, (i) => p.part[i] !== PART.body); for (let i = 0; i < only.part.length; i++) { p.position.push(only.position[i * 3] + move.x, only.position[i * 3 + 1] + move.y, only.position[i * 3 + 2] + move.z); p.normal.push(...only.normal.slice(i * 3, i * 3 + 3)); p.uv.push(...only.uv.slice(i * 2, i * 2 + 2)); p.bone.push(...only.bone.slice(i * 4, i * 4 + 4)); p.weight.push(...only.weight.slice(i * 4, i * 4 + 4)); p.part.push(only.part[i]); }
  }
  const means = await atlas(p, who), whole = p;
  if (who.wear === 'saree') p = drape(whole, saree(p)); if (who.wear === 'turban') p = turban(tuck(p)); if (p === whole) p = { ...p, position: [...p.position], normal: [...p.normal], uv: [...p.uv], bone: [...p.bone], weight: [...p.weight], part: [...p.part] }; for (const c of who.carry ?? []) CARRY[c](p); phone(p, texting[who.sex]);
  const m = pack(p), parts = [m.position, m.normal, m.uv, m.bones, m.weight, m.part, ...m.levels], chunks = [], at = []; let size = 0;
  for (const a of parts) { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = (4 - (b.length % 4)) % 4; at.push(size); chunks.push(b, Buffer.alloc(pad)); size += b.length + pad; }
  fs.writeFileSync(`${out}/${who.name}.bin`, Buffer.concat(chunks));
  people.push({ name: who.name, sex: who.sex, skin: who.skin, means, saree: who.wear === 'saree' || undefined, tops: who.tops, legs: who.legs, wear: who.wear, kind: who.kind, often: who.often, carry: who.carry, corners: m.count, at, levels: m.levels.map((l) => l.length), height: +Math.max(...p.position.filter((_, i) => i % 3 === 1)).toFixed(3), joints: p.joints.map((j) => ({ parent: j.parent, local: j.local.toArray().map((x) => +x.toFixed(5)), world: j.world.toArray().map((x) => +x.toFixed(5)), turn: j.turn.toArray().map((x) => +x.toFixed(6)) })) });
  console.log(who.name, m.count, 'corners', m.levels.map((l) => l.length / 3).join(' / '), 'triangles', people.at(-1).height, 'm');
}
fs.writeFileSync('src/world/people.json', JSON.stringify({ source: 'Microsoft Rocketbox, MIT, © 2020 Microsoft', rate: RATE, joints: BONES.length, clips, people }));
fs.copyFileSync(await get((p) => p === 'LICENSE.md'), `${out}/LICENSE-Rocketbox.md`);
if (!kept) fs.rmSync(raw, { recursive: true });
