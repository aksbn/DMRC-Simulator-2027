// Indian clothes, cut to fit each body. All shapes are in metres on a body that faces +z with its left hand towards +x.
import { BONES, THREE } from './read.mjs';

/** What each part of a finished person is, for the shader. */
export const PART = { body: 0, head: 1, hair: 2, saree: 3, plain: 4, skin: 5, leather: 6, bag: 7, strap: 8, card: 9, phone: 10, ribbon: 11, frame: 12, print: 13 };
const bone = (n) => BONES.indexOf(`Bip01_${n}`), PELVIS = bone('Pelvis'), HEAD = bone('Head');
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const LIMBS = new Set(BONES.map((n, i) => (/UpperArm|Forearm|Hand|Finger/.test(n) ? i : -1)));

const main = (p, i) => { let b = 0, w = -1; for (let k = 0; k < 4; k++) if (p.weight[i * 4 + k] > w) { w = p.weight[i * 4 + k]; b = p.bone[i * 4 + k]; } return b; };
export const joint = (p, n) => p.joints[bone(n)].world;

/** Drops triangles for which `test(corner)` holds at every corner. */
export function remove(p, test) {
  const keep = []; for (let i = 0; i < p.part.length; i += 3) if (!(test(i) && test(i + 1) && test(i + 2))) keep.push(i, i + 1, i + 2);
  const pick = (a, n) => keep.flatMap((i) => a.slice(i * n, i * n + n)); return { ...p, position: pick(p.position, 3), normal: pick(p.normal, 3), uv: pick(p.uv, 2), bone: pick(p.bone, 4), weight: pick(p.weight, 4), part: pick(p.part, 1) };
}
const place = (p, i) => [p.position[i * 3], p.position[i * 3 + 1], p.position[i * 3 + 2]];

/** How far the body reaches from a middle line in each direction, at one height. Arms are left out. */
function girth(p, y, cx, cz, parts = 48) {
  const r = new Array(parts).fill(0), hit = [];
  for (let i = 0; i < p.part.length; i += 3) {
    if (p.part[i] === PART.hair || LIMBS.has(main(p, i)) || LIMBS.has(main(p, i + 1)) || LIMBS.has(main(p, i + 2))) continue;
    const t = [place(p, i), place(p, i + 1), place(p, i + 2)]; for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3]; if (a[1] > y !== b[1] > y) { const u = (y - a[1]) / (b[1] - a[1]); hit.push([a[0] + (b[0] - a[0]) * u - cx, a[2] + (b[2] - a[2]) * u - cz]); } }
  }
  // The outline a cloth would take: how far any point reaches each way, then the tightest wrap round that.
  const reach = Array.from({ length: parts }, (_, k) => { const t = (k / parts) * 2 * Math.PI; return Math.max(0.01, ...hit.map(([x, z]) => x * Math.cos(t) + z * Math.sin(t))); });
  for (let k = 0; k < parts; k++) { const t = (k / parts) * 2 * Math.PI; let best = Infinity; for (let j = 0; j < parts; j++) { const c = Math.cos(t - (j / parts) * 2 * Math.PI); if (c > 0.12) best = Math.min(best, reach[j] / c); } r[k] = best; }
  return (angle) => { const u = ((((angle / (2 * Math.PI)) * parts) % parts) + parts) % parts, i = Math.floor(u), f = u - i; return r[i] * (1 - f) + r[(i + 1) % parts] * f; };
}

/** Joins a grid of points into triangles and adds it to the body. `at(i, j)` gives place, cloth position in metres and joints. */
function sheet(p, part, n, m, at, closed = false) {
  const g = []; for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) g.push(at(i, closed && j === m ? 0 : j, j));
  const v = (i, j) => g[i * (m + 1) + j], normal = (i, j) => {
    const wrap = (k) => (closed ? ((k % m) + m) % m : Math.max(0, Math.min(m, k))), a = v(Math.max(0, i - 1), j).p, b = v(Math.min(n, i + 1), j).p, c = v(i, wrap(j - 1)).p, d = v(i, wrap(j + 1)).p;
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [d[0] - c[0], d[1] - c[1], d[2] - c[2]], o = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...o) || 1; return o.map((x) => x / l);
  };
  const add = (i, j, flip) => { const q = v(i, j), o = normal(i, j); p.position.push(...q.p); p.normal.push(...o.map((x) => x * flip)); p.uv.push(...q.uv); const w = q.w.filter(([, x]) => x > 0.01).sort((a, b) => b[1] - a[1]).slice(0, 4), s = w.reduce((t, [, x]) => t + x, 0); for (let k = 0; k < 4; k++) { p.bone.push(w[k]?.[0] ?? 0); p.weight.push((w[k]?.[1] ?? 0) / s); } p.part.push(part); };
  // Face outwards: compare one normal with the direction from the middle of the sheet's body.
  const mid = v(n >> 1, m >> 1), o = normal(n >> 1, m >> 1), flip = o[0] * mid.p[0] + o[2] * (mid.p[2] - 0) + o[1] * 0.001 >= 0 ? 1 : -1;
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) for (const [x, y] of flip > 0 ? [[i, j], [i + 1, j], [i, j + 1], [i + 1, j], [i + 1, j + 1], [i, j + 1]] : [[i, j], [i, j + 1], [i + 1, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]) add(x, y, flip);
}

/** Joints of the nearest point of the torso, so that cloth lying on it moves with it. */
function torso(p) {
  const list = []; for (let i = 0; i < p.part.length; i++) { const b = main(p, i); if (p.part[i] < 2 && !LIMBS.has(b) && !/Head|Foot|Toe/.test(BONES[b])) list.push(i); }
  return (q) => { let best = 0, d = Infinity; for (const i of list) { const e = (p.position[i * 3] - q[0]) ** 2 + (p.position[i * 3 + 1] - q[1]) ** 2 + (p.position[i * 3 + 2] - q[2]) ** 2; if (e < d) { d = e; best = i; } } return [0, 1, 2, 3].map((k) => [p.bone[best * 4 + k], p.weight[best * 4 + k]]); };
}

/** Finds how far out the body reaches along a line from inside it, so that things can be laid on top. */
function surface(p, without = /Forearm|Hand|Finger|Head/) {
  const tri = []; for (let i = 0; i < p.part.length; i += 3) if (p.part[i] < 2 && ![0, 1, 2].some((k) => without.test(BONES[main(p, i + k)]))) tri.push([place(p, i), place(p, i + 1), place(p, i + 2)].map((q) => new THREE.Vector3(...q)));
  const ray = new THREE.Ray(), hit = new THREE.Vector3();
  return (q, from) => { ray.origin.copy(from); ray.direction.copy(q).sub(from).normalize(); let far = 0; for (const [a, b, c] of tri) if (ray.intersectTriangle(a, b, c, false, hit)) far = Math.max(far, hit.distanceTo(from)); return far; };
}
const copy = (p) => ({ ...p, position: [...p.position], normal: [...p.normal], uv: [...p.uv], bone: [...p.bone], weight: [...p.weight], part: [...p.part] });

/** A flat strap laid over the body along `path`. `lift` holds it clear of the clothes. */
function strap(p, body, path, wide, part = PART.strap, lift = 0.008, n = 26, m = 2) {
  const cz = joint(p, 'Pelvis').z, neck = joint(p, 'Neck').y, out = surface(body, /UpperArm|Forearm|Hand|Finger|Head/), near = torso(body), curve = new THREE.CatmullRomCurve3(path.map((q) => new THREE.Vector3(...q))), rows = [];
  for (let i = 0; i <= n; i++) {
    const c = curve.getPointAt(i / n), along = curve.getTangentAt(i / n), core = (q) => new THREE.Vector3(q.x * 0.5, Math.min(q.y - 0.02, neck - 0.1), cz - 0.01), across = new THREE.Vector3().crossVectors(along, c.clone().sub(core(c)).normalize()).normalize();
    rows.push(Array.from({ length: m + 1 }, (_, j) => { const q = c.clone().addScaledVector(across, (j / m - 0.5) * wide), from = core(q), at = from.clone().addScaledVector(q.clone().sub(from).normalize(), Math.max(out(q, from) + lift, 0.05)); return { p: at.toArray(), uv: [j / m, i / n], w: near(at.toArray()) }; }));
  }
  sheet(p, part, n, m, (i, j) => rows[i][j]);
}
/** A rounded solid: `half` sizes, `square` from 2 (egg) to 8 (box). `turn` leans it, `w` ties it to joints. */
function solid(p, part, centre, half, square, w, turn = [0, 0, 0], rows = 10, around = 20) {
  const e = new THREE.Euler(...turn), pow = (x) => Math.sign(x) * Math.abs(x) ** (2 / square);
  sheet(p, part, rows, around, (i, j, k) => { const a = (i / rows - 0.5) * Math.PI * 0.998, t = (j / around) * 2 * Math.PI, q = new THREE.Vector3(pow(Math.cos(a)) * pow(Math.cos(t)) * half[0], -pow(Math.sin(a)) * half[1], pow(Math.cos(a)) * pow(Math.sin(t)) * half[2]).applyEuler(e); return { p: [centre[0] + q.x, centre[1] + q.y, centre[2] + q.z], uv: [k / around, i / rows], w }; }, true);
}
const bones = (o) => Object.entries(o).map(([n, x]) => [bone(n), x]);

/** Lengthens a top into a kurti that ends a little above the knee. */
export function longKurti(p) {
  const body = copy(p), hip = joint(p, 'Pelvis'), cz = hip.z, knee = joint(p, 'L_Calf').y, top = hip.y + 0.13, hem = knee + 0.055, rows = 12, around = 40, L = bone('L_Thigh'), R = bone('R_Thigh'), S1 = bone('Spine');
  // What the cloth hides is taken away, so that no knee comes through it.
  const kept = remove(p, (i) => p.part[i] === PART.body && p.position[i * 3 + 1] < hip.y + 0.09 && p.position[i * 3 + 1] > hem + 0.03 && !LIMBS.has(main(p, i))); Object.assign(p, kept);
  const widest = new Array(around).fill(0), rings = Array.from({ length: rows + 1 }, (_, i) => { const y = top - ((top - hem) * i) / rows, r = girth(body, y, 0, cz); return { y, r: widest.map((_, j) => (widest[j] = Math.max(r((j / around) * 2 * Math.PI) + 0.012 + 0.012 * (i / rows), widest[j] * 0.9985))) }; });
  sheet(p, PART.print, rows, around, (i, j, k) => { const t = (j / around) * 2 * Math.PI, { y } = rings[i], u = i / rows, r = rings[i].r[j] + 0.006 * Math.sin(t * 9) * u + 0.02 * u * u, x = Math.cos(t) * r, free = 0.72 * smooth(hip.y + 0.02, hem + 0.05, y), side = smooth(-0.1, 0.1, x), up = smooth(hip.y + 0.02, top, y); return { p: [x, y, cz + Math.sin(t) * r], uv: [(k / around) * 1.1, y - hem], w: [[PELVIS, (1 - free) * (1 - up)], [S1, (1 - free) * up], [L, free * side], [R, free * (1 - side)]] }; }, true);
}
/** Rucksack on both shoulders, with a front pocket and a grab loop. */
export function backpack(p) {
  const body = copy(p), neck = joint(p, 'Neck').y, r = girth(body, neck - 0.17, 0, 0), back = -r(-Math.PI / 2), w = bones({ Spine2: 0.65, Spine1: 0.35 }), y = neck - 0.235, z = back - 0.085;
  solid(p, PART.bag, [0, y, z], [0.148, 0.225, 0.092], 4.2, w, [-0.05, 0, 0], 12, 26); solid(p, PART.bag, [0, y - 0.085, z - 0.078], [0.118, 0.115, 0.042], 4.5, w, [-0.05, 0, 0], 8, 20); solid(p, PART.strap, [0, y + 0.232, z + 0.03], [0.035, 0.014, 0.012], 3, w, [0, 0, 0], 5, 10);
  for (const s of [-1, 1]) strap(p, body, [[s * 0.065, neck - 0.075, back - 0.01], [s * 0.088, neck - 0.012, -0.03], [s * 0.1, neck - 0.05, 0.075], [s * 0.112, neck - 0.16, 0.11], [s * 0.145, neck - 0.27, 0.05], [s * 0.135, neck - 0.36, back + 0.03]], 0.052);
}
/** Office bag at the hip on a long strap from the opposite shoulder. */
export function laptopBag(p, side = -1) {
  const body = copy(p), neck = joint(p, 'Neck').y, hip = joint(p, 'Pelvis').y, cz = joint(p, 'Pelvis').z, r = girth(body, hip, 0, cz)(side < 0 ? Math.PI : 0), w = bones({ Pelvis: 1 }), x = side * (r + 0.05), y = hip - 0.045, z = cz - 0.075;
  solid(p, PART.bag, [x, y, z], [0.042, 0.142, 0.185], 7, w, [0, 0, side * 0.05], 10, 26); solid(p, PART.strap, [x + side * 0.036, y + 0.045, z], [0.014, 0.09, 0.178], 8, w, [0, 0, side * 0.05], 6, 18);
  strap(p, body, [[side * (r + 0.02), y + 0.12, z + 0.13], [side * 0.09, hip + 0.2, 0.13], [-side * 0.02, neck - 0.17, 0.13], [-side * 0.095, neck - 0.03, 0.03], [-side * 0.09, neck - 0.06, -0.09], [side * 0.03, hip + 0.22, -0.13], [side * (r + 0.015), y + 0.12, z - 0.12]], 0.04, PART.strap, 0.009, 34);
}
/** Handbag hung from one shoulder, tucked behind the arm. */
export function handbag(p, side = 1, small = false) {
  const body = copy(p), neck = joint(p, 'Neck').y, hip = joint(p, 'Pelvis').y, cz = joint(p, 'Pelvis').z, k = small ? 0.72 : 1, y = small ? hip + 0.02 : hip + 0.10, r = girth(body, y, 0, cz)(side < 0 ? Math.PI : 0), w = bones(small ? { Pelvis: 1 } : { Pelvis: 0.6, Spine1: 0.4 }), x = side * (r + 0.045 * k), z = cz - 0.085;
  solid(p, PART.bag, [x, y, z], [0.05 * k, 0.13 * k, 0.165 * k], 4.5, w, [0, 0, side * 0.08], 10, 24); solid(p, PART.strap, [x, y + 0.118 * k, z], [0.046 * k, 0.012, 0.15 * k], 5, w, [0, 0, side * 0.08], 5, 18);
  const top = small ? [[-side * 0.095, neck - 0.03, 0.03], [-side * 0.09, neck - 0.07, -0.09]] : [[side * 0.118, neck - 0.035, 0.015], [side * 0.118, neck - 0.05, -0.05]];
  const front = small ? [[side * 0.09, hip + 0.2, 0.12], [-side * 0.03, neck - 0.17, 0.12]] : [[side * 0.15, neck - 0.2, 0.06]], rear = small ? [[side * 0.03, hip + 0.22, -0.13]] : [[side * 0.15, neck - 0.22, -0.12]];
  strap(p, body, [[side * (r + 0.02), y + 0.1 * k, z + 0.1 * k], ...front, ...top, ...rear, [side * (r + 0.02), y + 0.1 * k, z - 0.1 * k]], small ? 0.018 : 0.03, PART.strap, 0.009, 34);
}
/** Small bag worn across the back. */
export function sling(p) {
  const body = copy(p), neck = joint(p, 'Neck').y, hip = joint(p, 'Pelvis').y, back = -girth(body, neck - 0.24, 0, 0)(-Math.PI / 2), w = bones({ Spine2: 0.4, Spine1: 0.6 });
  solid(p, PART.bag, [-0.02, neck - 0.265, back - 0.05], [0.095, 0.165, 0.052], 3.6, w, [0, 0, -0.5], 10, 22);
  strap(p, body, [[0.075, neck - 0.12, back - 0.02], [0.095, neck - 0.012, -0.02], [0.06, neck - 0.13, 0.12], [-0.06, hip + 0.2, 0.13], [-0.16, hip + 0.13, 0.0], [-0.11, neck - 0.38, back - 0.01]], 0.045, PART.strap, 0.009, 30);
}
/** Office identity card on a ribbon. */
export function lanyard(p) {
  const body = copy(p), neck = joint(p, 'Neck').y, low = neck - 0.27, front = girth(body, low, 0, 0)(Math.PI / 2), w = bones({ Spine2: 0.4, Spine1: 0.6 });
  for (const s of [-1, 1]) strap(p, body, [[s * 0.045, neck + 0.02, -0.055], [s * 0.075, neck + 0.0, 0.0], [s * 0.055, neck - 0.08, 0.1], [s * 0.004, low + 0.045, 0.13]], 0.014, PART.ribbon, 0.007, 18, 1);
  solid(p, PART.card, [0, low, front + 0.012], [0.029, 0.045, 0.003], 9, w, [0.1, 0, 0], 6, 12);
}
/** Spectacles, set by the eyes. */
export function glasses(p) {
  const w = [[HEAD, 1]], [l, r] = p.eyes, y = (l.y + r.y) / 2 - 0.003, z = Math.max(l.z, r.z) + 0.024, tube = (points, thick, closed) => { const c = new THREE.CatmullRomCurve3(points.map((q) => new THREE.Vector3(...q)), closed), g = new THREE.TubeGeometry(c, closed ? 22 : 8, thick, 5, closed), at = g.attributes.position, no = g.attributes.normal; for (const i of g.index.array) { p.position.push(at.getX(i), at.getY(i), at.getZ(i)); p.normal.push(no.getX(i), no.getY(i), no.getZ(i)); p.uv.push(0, 0); p.bone.push(HEAD, 0, 0, 0); p.weight.push(1, 0, 0, 0); p.part.push(PART.frame); } };
  for (const e of [l, r]) tube(Array.from({ length: 12 }, (_, i) => { const t = (i / 12) * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t); return [e.x + Math.sign(c) * Math.abs(c) ** 0.7 * 0.0245, y + Math.sign(s) * Math.abs(s) ** 0.75 * 0.0185, z - Math.abs(e.x + c * 0.0245) * 0.12]; }), 0.0016, true);
  tube([[r.x + 0.024, y + 0.005, z - 0.001], [0, y + 0.009, z + 0.002], [l.x - 0.024, y + 0.005, z - 0.001]], 0.0014, false);
  for (const s of [-1, 1]) tube([[s * (Math.abs(l.x) + 0.024), y + 0.006, z - 0.008], [s * (Math.abs(l.x) + 0.041), y + 0.007, z - 0.045], [s * (Math.abs(l.x) + 0.044), y + 0.0, z - 0.105]], 0.0014, false);
}
/** A phone lying in one hand. The game shows it only while the person is using it. */
export function phone(p, s) {
  const at = (n) => joint(p, `${s}_${n}`), hand = at('Hand'), knuckle = at('Finger2'), thumb = at('Finger1'), little = at('Finger4'), along = knuckle.clone().sub(hand).normalize(), across = thumb.clone().sub(little).normalize(), palm = new THREE.Vector3().crossVectors(along, across).normalize(); if (palm.x * hand.x > 0) palm.negate(); // palms face the body
  const c = knuckle.clone().addScaledVector(along, 0.018).addScaledVector(palm, 0.026).addScaledVector(across, 0.004), corner = (a, b, d) => c.clone().addScaledVector(along, a * 0.074).addScaledVector(across, b * 0.036).addScaledVector(palm, d * 0.004).toArray(), w = bone(`${s}_Hand`), quad = (q, n, screen) => { for (const i of [0, 1, 2, 0, 2, 3]) { p.position.push(...q[i]); p.normal.push(...n.toArray()); p.uv.push(screen, i / 3); p.bone.push(w, 0, 0, 0); p.weight.push(1, 0, 0, 0); p.part.push(PART.phone); } };
  quad([corner(-1, -1, 1), corner(1, -1, 1), corner(1, 1, 1), corner(-1, 1, 1)], palm, 1); quad([corner(-1, 1, -1), corner(1, 1, -1), corner(1, -1, -1), corner(-1, -1, -1)], palm.clone().negate(), 0);
  for (const b of [-1, 1]) quad([corner(-1, b, -1), corner(1, b, -1), corner(1, b, 1), corner(-1, b, 1)], across.clone().multiplyScalar(b), 0); for (const a of [-1, 1]) quad([corner(a, -1, -1), corner(a, 1, -1), corner(a, 1, 1), corner(a, -1, 1)], along.clone().multiplyScalar(a), 0);
}

/** A pleated saree: skirt from waist to ankles, then the free end up across the front, over the left shoulder and down the back. */
export function saree(p) {
  const hip = joint(p, 'Pelvis'), knee = joint(p, 'L_Calf').y, neck = joint(p, 'Neck'), waist = hip.y + 0.075, cz = hip.z, hem = 0.035;
  const legs = new Set(['Pelvis', 'Spine', 'L_Thigh', 'R_Thigh', 'L_Calf', 'R_Calf'].map(bone)), under = waist - 0.045;
  p = remove(p, (i) => legs.has(main(p, i)) && p.position[i * 3 + 1] < under && p.position[i * 3 + 1] > 0.12);
  const source = { ...p, position: [...p.position], bone: [...p.bone], weight: [...p.weight], part: [...p.part] }, near = torso(source);
  // A little of the waist shows between blouse and skirt.
  for (let i = 0; i < p.part.length; i += 3) { const y = (p.position[i * 3 + 1] + p.position[i * 3 + 4] + p.position[i * 3 + 7]) / 3; if (p.part[i] === PART.body && y < waist + 0.075 && y > under - 0.02 && !LIMBS.has(main(p, i))) p.part[i] = p.part[i + 1] = p.part[i + 2] = PART.skin; }
  return { p, source, near, waist, hem, knee, cz, neck };
}
export function drape(whole, fit) {
  const { p, near, waist, hem, knee, cz, neck } = fit, rows = 20, around = 56, L = [bone('L_Thigh'), bone('L_Calf')], R = [bone('R_Thigh'), bone('R_Calf')];
  // Heights are measured on the untouched body, legs and all.
  const rings = Array.from({ length: rows + 1 }, (_, i) => { const y = waist - (waist - hem) * (i / rows) ** 0.92; return { y, r: girth(whole, Math.max(y, 0.16), 0, cz) }; });
  const widest = Array.from({ length: around }, () => 0), radius = rings.map(({ y, r }) => widest.map((_, j) => { const t = (j / around) * 2 * Math.PI, own = r(t) + 0.014; widest[j] = Math.max(own, widest[j] * (y > knee ? 0.996 : 0.9995)); return widest[j]; }));
  sheet(p, PART.saree, rows, around, (i, j, k) => {
    const t = (j / around) * 2 * Math.PI, { y } = rings[i], down = (waist - y) / (waist - hem), front = Math.max(0, Math.cos(t - Math.PI / 2)) ** 5;
    const pleat = (front * 0.017 * Math.sin((t - Math.PI / 2) * 34) + 0.004 * Math.sin(t * 11 + 1)) * smooth(0.02, 0.45, down), r = radius[i][j] + pleat + 0.018 * down * down, x = Math.cos(t) * r, z = cz + Math.sin(t) * r;
    const side = smooth(-0.13, 0.13, x), low = smooth(knee + 0.14, knee - 0.2, y), free = smooth(waist - 0.05, knee + 0.12, y), swing = 0.84 * free;
    return { p: [x, y, z], uv: [(k / around) * 1.35, y - hem], w: [[PELVIS, 1 - swing], [L[0], swing * side * (1 - low)], [L[1], swing * side * low], [R[0], swing * (1 - side) * (1 - low)], [R[1], swing * (1 - side) * low]] };
  }, true);

  // The free end. Its middle line is laid over the body, and every point is pushed out to rest on whatever is beneath it.
  const top = neck.y - 0.035, shoulder = 0.115, path = [[-0.10, waist - 0.07, 0.10], [-0.075, waist + 0.04, 0.13], [0.0, waist + 0.15, 0.16], [0.075, waist + 0.26, 0.14], [shoulder, top - 0.02, 0.06], [shoulder + 0.005, top + 0.015, -0.02], [shoulder - 0.005, top - 0.05, -0.10], [0.095, waist + 0.2, -0.15], [0.09, waist - 0.02, -0.17], [0.09, waist - 0.24, -0.185]].map((q) => new THREE.Vector3(q[0], q[1], q[2] + cz));
  const curve = new THREE.CatmullRomCurve3(path), outside = surface(fit.source);
  const n = 40, m = 9, long = curve.getLength(), done = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, c = curve.getPointAt(u), along = curve.getTangentAt(u), inner = new THREE.Vector3(c.x * 0.45, Math.min(c.y - 0.02, neck.y - 0.12), cz - 0.01), out = c.clone().sub(inner).normalize(), across = new THREE.Vector3().crossVectors(along, out).normalize(), wide = u < 0.45 ? THREE.MathUtils.lerp(0.40, 0.17, smooth(0, 0.42, u)) : THREE.MathUtils.lerp(0.17, 0.36, smooth(0.52, 1, u)), row = [];
    for (let j = 0; j <= m; j++) {
      const k = j / m - 0.5, q = c.clone().addScaledVector(across, k * wide), from = new THREE.Vector3(q.x * 0.45, Math.min(q.y - 0.02, neck.y - 0.12), cz - 0.01), far = outside(q, from), fold = 0.0055 * Math.sin(j * 2.4 + u * 5) * (1 - 0.4 * Math.abs(k)) + 0.012, dir = q.clone().sub(from).normalize(); let reach = Math.max(far + fold, u > 0.62 ? q.distanceTo(from) : 0);
      // Below the shoulder blade the end hangs free.
      if (u > 0.72) reach = Math.max(reach, q.distanceTo(from) + 0.01); const at = from.clone().addScaledVector(dir, reach); row.push({ p: [at.x, at.y, at.z], uv: [(j / m) * 0.62, 0.03 + (1 - u) * long], w: near([at.x, Math.max(at.y, waist - 0.02), at.z]) });
    }
    done.push(row);
  }
  sheet(p, PART.saree, n, m, (i, j) => done[i][j]); return p;
}

/** A Sikh turban: overlapping folds that rise to a point over the forehead. */
export function turban(p) {
  const h = joint(p, 'Head'), skull = []; for (let i = 0; i < p.part.length; i++) if (p.part[i] === PART.head && p.position[i * 3 + 1] > h.y + 0.08) skull.push(place(p, i));
  const xs = skull.map((q) => Math.abs(q[0])), zs = skull.map((q) => q[2]), y1 = Math.max(...skull.map((q) => q[1])), cz = (Math.max(...zs) + Math.min(...zs)) / 2, rx = Math.max(...xs) + 0.011, rz = (Math.max(...zs) - Math.min(...zs)) / 2 + 0.008, rows = 40, around = 72;
  sheet(p, PART.plain, rows, around, (i, j, k) => {
    const t = (j / around) * 2 * Math.PI, u = i / rows, front = Math.sin(t), off = Math.abs(Math.atan2(Math.cos(t), front)) / Math.PI, peak = Math.max(0, 1 - off / 0.16);
    // The rim runs low behind the head, just over the ears, and rises to a narrow point above the forehead.
    const rim = y1 - 0.150 + 0.056 * smooth(-0.75, 0.35, front) + 0.030 * smooth(0.35, 1, front) + 0.022 * peak ** 1.4, crown = y1 + 0.056, a = (u * Math.PI) / 2, lift = Math.sin(a) ** 0.92;
    // Full at the sides and rounded on top. Each fold climbs from the ear towards the front and laps over the one below.
    const full = (1 + 0.215 * Math.sin(Math.PI * Math.min(1, 0.06 + u * 0.98)) + 0.05 * Math.abs(Math.cos(t))) * Math.cos(a) ** 0.36, wrap = u * 6.4 + 3.1 * off, fold = wrap - Math.floor(wrap), step = 0.0075 * smooth(0, 0.06, u) * smooth(0.97, 0.75, u) * (1 - fold ** 0.6);
    const r = full, x = Math.cos(t) * (rx * r + step), z = cz + Math.sin(t) * (rz * r + step); return { p: [x, rim + (crown - rim) * lift, z], uv: [(k / around) * 0.7, u * 0.4], w: [[HEAD, 1]] };
  }, true);
  return p;
}
/** Hides hair that would come through a turban. */
export const tuck = (p) => { const h = joint(p, 'Head'); return remove(p, (i) => p.part[i] === PART.hair && p.position[i * 3 + 1] > h.y + 0.02); };
