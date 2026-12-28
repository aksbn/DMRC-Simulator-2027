import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GAUGE, PLATFORM, stationAt, TUNNEL } from './layout';
import { MAT, weathered } from './materials';
import { boxAt, BORE_OFFSET, otherOffset } from './other-track';
import { sweep, trackToWorld, trackYaw, type ProfilePoint } from './sweep';
import { bakedFixed, surface } from './textures';
import { addTrack, BORE } from './tunnel';

const FLOOR = TUNNEL.floor, TOP = PLATFORM.ceiling + 0.05, SIDE = 2.6;
// Columns are far enough apart to see a train coming between them.
const LAMP = 12, LAMP_UP = 3.45, COLUMN = 12, WALK = 0.65, KERB = 1.77;

const two = THREE.DoubleSide;
const M = {
  wall: weathered(bakedFixed({ ...surface('tunnel-concrete'), color: '#d8d6cf', normalScale: new THREE.Vector2(0.5, 0.5) }), 'box'), // seen from inside only, so an outside camera looks straight in
  bulkhead: bakedFixed({ ...surface('tunnel-concrete'), color: '#d8d6cf', normalScale: new THREE.Vector2(0.5, 0.5), side: two }),
  floor: bakedFixed({ ...surface('track-slab'), normalScale: new THREE.Vector2(0.4, 0.4), side: two }),
  column: bakedFixed({ ...surface('tunnel-concrete'), color: '#c9c7c0', normalScale: new THREE.Vector2(0.5, 0.5) }),
  hazard: bakedFixed({ color: '#d9a514', roughness: 0.7 }),
  rail: bakedFixed({ color: '#69615b', metalness: 0.48, roughness: 0.62, side: two }),
  head: bakedFixed({ color: '#d2d2cd', metalness: 0.56, roughness: 0.22, side: two }),
  steel: bakedFixed({ color: '#8b969c', metalness: 0.38, roughness: 0.42, side: two }),
  cable: bakedFixed({ color: '#363d3e', roughness: 0.74, side: two }),
  dark: new THREE.MeshBasicMaterial({ color: '#050606', side: two }),
};

/** Light from the lamps along both walls. */
function shadeAt(c: number, [r, up]: ProfilePoint): number {
  const other = otherOffset(c);
  const from = (x: number, phase: number) => {
    const along = Math.abs(((((c - phase) % LAMP) + LAMP * 1.5) % LAMP) - LAMP / 2), d2 = along * along + (r - x) ** 2 + (up - LAMP_UP) ** 2;
    return 1.75 / (1 + 0.5 * d2 + 0.006 * d2 * d2);
  };
  return 0.26 + from(-SIDE + 0.12, 0) + from(other + SIDE - 0.12, LAMP / 2);
}

const steps = (from: number, to: number, pitch: number, phase = 0) => {
  const out: number[] = [];
  for (let i = Math.ceil((from - phase) / pitch - 1e-9); i * pitch + phase < to - 1e-9; i++) out.push(i * pitch + phase);
  return out;
};

const white = (g: THREE.BufferGeometry) => g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(1), 3));
const T = {
  block: white(new THREE.BoxGeometry(0.31, 0.09, 0.26).translate(0, -0.17, 0)),
  lampBody: white(new THREE.BoxGeometry(0.12, 0.1, 1.32)), lamp: new THREE.BoxGeometry(0.09, 0.05, 1.18).translate(0, -0.05, 0),
  post: white(new THREE.CylinderGeometry(0.021, 0.021, 0.94, 8).translate(0, 0.47, 0)),
  column: white(new THREE.BoxGeometry(0.46, TOP - FLOOR, 0.5).translate(0, (TOP + FLOOR) / 2, 0)),
  band: white(new THREE.BoxGeometry(0.47, 0.32, 0.51).translate(0, 1.55, 0)),
  hanger: white(mergeGeometries([new THREE.BoxGeometry(0.3, 0.05, 0.1).translate(0, 4.46, 0), new THREE.CylinderGeometry(0.045, 0.045, 0.3, 8).translate(0, 4.6, 0)])!),
};

/** Slab, rails, blocks and overhead conductor for the northbound track, which can drift away from ours. */
export function addOtherTrack(g: THREE.Group, from: number, to: number, origin: THREE.Vector3, shade: (c: number, p: ProfilePoint) => number) {
  const strip = (pts: ProfilePoint[], m: THREE.Material, uv: [number, number] = [1, 1]) =>
    g.add(new THREE.Mesh(sweep((c) => { const o = otherOffset(c); return pts.map(([x, y]) => [x + o, y] as const); }, from, to, origin, { step: 1.5, shade, uv }), m));
  strip([[-1.33, FLOOR], [-1.26, -0.21], [1.26, -0.21], [1.33, FLOOR]], M.floor, [3, 3]);
  for (const k of [-1, 1]) {
    const x = (k * GAUGE) / 2;
    strip([[x - 0.062, -0.13], [x - 0.034, -0.03], [x - 0.034, -0.002]], M.rail); strip([[x + 0.034, -0.002], [x + 0.034, -0.03], [x + 0.062, -0.13]], M.rail);
    strip([[x - 0.034, 0], [x + 0.034, 0]], M.head);
  }
  strip([[-0.05, 4.43], [-0.05, 4.29], [0.05, 4.29], [0.05, 4.43]], M.steel);
  place(g, T.block, MAT.block, steps(from, to, 0.7).flatMap((c) => [-1, 1].map((k) => [c, otherOffset(c) + (k * GAUGE) / 2, 0] as const)), origin, shade);
  place(g, T.hanger, MAT.hardware, steps(from, to, 8).map((c) => [c, otherOffset(c), 0] as const), origin, () => 0.7);
}

function place(g: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, at: (readonly [c: number, right: number, up: number])[], origin: THREE.Vector3, shade?: (c: number, p: ProfilePoint) => number) {
  if (!at.length) return;
  const mesh = new THREE.InstancedMesh(geometry.clone(), material, at.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), k = new THREE.Color();
  at.forEach(([c, r, y], i) => {
    mesh.setMatrixAt(i, m.compose(trackToWorld(c, r, y, p).sub(origin), q.setFromAxisAngle(up, trackYaw(c)), one));
    if (shade) mesh.setColorAt(i, k.setScalar(shade(c, [r, y + 0.8])));
  });
  g.add(mesh);
}

/** Joins fixed parts that share a material, so a piece draws in a handful of calls. */
function mergeParts(g: THREE.Group) {
  const byMaterial = new Map<THREE.Material, THREE.Mesh[]>();
  for (const o of g.children) if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && o.position.lengthSq() === 0 && o.rotation.y === 0) (byMaterial.get(o.material) ?? byMaterial.set(o.material, []).get(o.material)!).push(o);
  for (const [material, parts] of byMaterial) {
    if (parts.length < 2) continue;
    const merged = mergeGeometries(parts.map((p) => p.geometry))!;
    for (const p of parts) { g.remove(p); p.geometry.dispose(); }
    g.add(new THREE.Mesh(merged, material));
  }
}

/** End of a shared hall: a wall with an opening for each bore, and the start of the northbound one. */
function bulkhead(g: THREE.Group, c: number, into: 1 | -1, origin: THREE.Vector3) {
  const face = new THREE.Shape([[-SIDE - 0.4, FLOOR - 0.2], [BORE_OFFSET + SIDE + 0.4, FLOOR - 0.2], [BORE_OFFSET + SIDE + 0.4, TOP + 0.5], [-SIDE - 0.4, TOP + 0.5]].map(([x, y]) => new THREE.Vector2(x, y)));
  for (const o of [0, BORE_OFFSET]) face.holes.push(new THREE.Path(BORE.map(([x, y]) => new THREE.Vector2(x + o, y))));
  const geometry = new THREE.ShapeGeometry(face, 24), uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3, uv.getY(i) / 3);
  white(geometry); (geometry.getAttribute('color') as THREE.BufferAttribute).array.fill(0.62);
  const wall = new THREE.Mesh(geometry, M.bulkhead); wall.position.copy(trackToWorld(c, 0, 0)).sub(origin); wall.rotation.y = trackYaw(c); g.add(wall);
  // The other bore is only seen from its mouth, so it fades to black.
  const depth = 46, a = into > 0 ? c : c - depth, b = into > 0 ? c + depth : c;
  const dim = (x: number) => 0.4 * Math.exp(-Math.abs(x - c) / 13);
  g.add(new THREE.Mesh(sweep(BORE.map(([x, y]) => [x + BORE_OFFSET, y] as const), a, b, origin, { step: 3, uv: [3, 3], shade: dim }), M.wall));
  g.add(new THREE.Mesh(sweep([[BORE_OFFSET + BORE[0][0], FLOOR], [BORE_OFFSET - BORE[0][0], FLOOR]], a, b, origin, { step: 3, uv: [3, 3], shade: dim }), M.floor));
}

export function buildBox(from: number, to: number): THREE.Group {
  const g = new THREE.Group(), origin = trackToWorld(from, 0, 0);
  g.name = 'Twin-track tunnel'; g.position.copy(origin);
  const R = otherOffset;
  const add = (section: (c: number) => readonly ProfilePoint[], m: THREE.Material, uv: [number, number] = [3, 3], step = 1.5) => g.add(new THREE.Mesh(sweep(section, from, to, origin, { step, shade: shadeAt, uv }), m));
  const between = (a: (c: number) => number, b: (c: number) => number, n: number, y: number) => (c: number) => Array.from({ length: n + 1 }, (_, i) => [a(c) + ((b(c) - a(c)) * i) / n, y] as const);

  // Walls, roof with downstand beams at the columns, and the bed between the tracks.
  const heights = [FLOOR, 0.7, 1.7, 2.6, 3.3, 3.9, TOP];
  add(() => heights.map((y) => [-SIDE, y] as const), M.wall); add((c) => [...heights].reverse().map((y) => [R(c) + SIDE, y] as const), M.wall);
  add(between(() => -SIDE, (c) => R(c) + SIDE, 9, TOP), M.wall);
  add(between(() => -SIDE, (c) => R(c) + SIDE, 6, FLOOR - 0.006), M.floor);
  add((c) => [[R(c) / 2 - 0.32, TOP], [R(c) / 2 - 0.32, TOP - 0.36], [R(c) / 2 + 0.32, TOP - 0.36], [R(c) / 2 + 0.32, TOP]], M.wall);

  // A walkway with a handrail, and cables, on each outer wall.
  for (const [wall, k] of [[() => -SIDE, 1], [(c: number) => R(c) + SIDE, -1]] as const) {
    const at = (x: number) => (c: number) => wall(c) + k * x;
    add((c) => [[wall(c), WALK], [at(SIDE - KERB)(c), WALK]], M.floor); add((c) => [[at(SIDE - KERB)(c), WALK], [at(SIDE - KERB)(c), FLOOR]], M.floor);
    for (const [y, r] of [[0.94, 0.026], [0.49, 0.02]]) add((c) => Array.from({ length: 7 }, (_, i) => [at(0.71)(c) + Math.cos((i * Math.PI) / 3) * r, WALK + y + Math.sin((i * Math.PI) / 3) * r] as const), M.steel, [1, 1]);
    for (let i = 0; i < 4; i++) add((c) => Array.from({ length: 6 }, (_, j) => [at(0.05)(c) + Math.cos((j * Math.PI * 2) / 5) * 0.02, 2.55 + i * 0.075 + Math.sin((j * Math.PI * 2) / 5) * 0.02] as const), M.cable, [1, 1]);
    place(g, T.post, MAT.steel, steps(from, to, 1.8).map((c) => [c, at(0.71)(c), WALK] as const), origin, shadeAt);
    const lamps = steps(from, to, LAMP, k > 0 ? 0 : LAMP / 2).map((c) => [c, at(0.1)(c), LAMP_UP] as const);
    place(g, T.lampBody, MAT.hardware, lamps, origin, shadeAt); place(g, T.lamp, MAT.lamp, lamps, origin);
  }

  // The short halls beside stations span both tracks without columns.
  const box = boxAt((from + to) / 2), long = !!box && box.to - box.from > 200;
  const columns = (long ? steps(from, to, COLUMN, 6) : []).map((c) => [c, R(c) / 2, 0] as const);
  place(g, T.column, M.column, columns, origin, (c, [r]) => shadeAt(c, [r, 2.4]) * 1.1);
  place(g, T.band, M.hazard, columns, origin, (c, [r]) => shadeAt(c, [r, 2.4]) * 1.2);

  addTrack(g, from, to, origin, 0, shadeAt);
  addOtherTrack(g, from, to, origin, shadeAt);

  if (box) {
    // Halls end at a wall on the side away from the station.
    if (Math.abs(box.from - from) < 0.01 && stationAt(box.from - 1) < 0) bulkhead(g, from, -1, origin);
    if (Math.abs(box.to - to) < 0.01 && stationAt(box.to + 1) < 0) bulkhead(g, to, 1, origin);
  }
  mergeParts(g);
  return g;
}
