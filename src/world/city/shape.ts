import * as THREE from 'three';

/** How a piece of a vehicle looks. The shader in vehicles.ts knows each of these. */
export const LOOK = { matt: 0, paint: 1, glass: 2, chrome: 3, head: 4, tail: 5, left: 6, right: 7, shirt: 8, trousers: 9, helmet: 10, skin: 11, picture: 12, plate: 13, interior: 14, rubber: 15 } as const;
export type Look = (typeof LOOK)[keyof typeof LOOK];
export type Style = readonly [look: Look, colour?: string];
export type V3 = readonly [x: number, y: number, z: number];
export const PAINT: Style = [LOOK.paint];
export const BLACK: Style = [LOOK.matt, '#17191a'], RUBBER: Style = [LOOK.rubber, '#141515'], GLASS: Style = [LOOK.glass, '#1b2427'], CHROME: Style = [LOOK.chrome, '#b9bdbd'], STEEL: Style = [LOOK.matt, '#50565a'];

class Buffers {
  readonly position: number[] = []; readonly normal: number[] = []; readonly uv: number[] = []; readonly trim: number[] = []; readonly part: number[] = []; readonly pivot: number[] = [];
  build() {
    const g = new THREE.BufferGeometry(), set = (n: string, a: number[], size: number) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, size)); set('position', this.position, 3); set('normal', this.normal, 3); set('uv', this.uv, 2); set('cityTrim', this.trim, 4); set('part', this.part, 2); set('pivot', this.pivot, 3);
    set('color', new Array(this.position.length).fill(1), 3); return g;
  }
}
const colours = new Map<string, THREE.Color>();
const colourOf = (hex = '#ffffff') => { let c = colours.get(hex); if (!c) colours.set(hex, (c = new THREE.Color(hex))); return c; };

/** Turns a piece with its wheel (`roll`), with the front wheels (`steer`), or with both. */
export interface Turning { roll: boolean; steer: boolean; at: V3 }

/** Collects the pieces of one model. Front is towards -z, the driver's right is +x, and the road is at y = 0. */
export class Shape {
  private readonly solid = new Buffers(); private readonly clear = new Buffers();
  /** Applied to everything added until it is cleared. */
  turning?: Turning;
  constructor(/** Full detail, for vehicles near the camera. */ readonly fine: boolean) {}

  private corner(b: Buffers, p: V3, n: V3, u: number, v: number, [look, colour]: Style) {
    const c = colourOf(colour), t = this.turning; b.position.push(...p); b.normal.push(...n); b.uv.push(u, v); b.trim.push(c.r, c.g, c.b, look === LOOK.paint && !colour ? 1 : 0); b.part.push(look, t ? (t.roll ? 1 : 0) + (t.steer ? 2 : 0) : 0); b.pivot.push(...(t?.at ?? [0, 0, 0] as const));
  }
  private bin(style: Style) { return style[0] === LOOK.glass && this.fine ? this.clear : this.solid; }

  /** Any ready-made geometry, already in place. */
  add(g: THREE.BufferGeometry, style: Style) {
    const f = g.index ? g.toNonIndexed() : g, p = f.getAttribute('position'), n = f.getAttribute('normal'), uv = f.getAttribute('uv'), b = this.bin(style);
    for (let i = 0; i < p.count; i++) this.corner(b, [p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0, style);
    g.dispose(); return this;
  }
  box(w: number, h: number, d: number, x: number, y: number, z: number, style: Style, tilt = 0) { if (!this.fine && w * h + h * d + w * d < 0.012) return this; const g = new THREE.BoxGeometry(w, h, d); if (tilt) g.rotateX(tilt); return this.add(g.translate(x, y, z), style); }
  /** The same box on both sides. */
  pair(w: number, h: number, d: number, x: number, y: number, z: number, style: Style, tilt = 0) { return this.box(w, h, d, x, y, z, style, tilt).box(w, h, d, -x, y, z, style, tilt); }
  /** Small things are left out of far models. */
  ball(rx: number, ry: number, rz: number, x: number, y: number, z: number, style: Style, sides = this.fine ? 12 : 6) { return !this.fine && Math.max(rx, ry, rz) < 0.062 ? this : this.add(new THREE.SphereGeometry(1, sides, Math.ceil(sides * 0.7)).scale(rx, ry, rz).translate(x, y, z), style); }
  /** Upright picture or plate facing the front (-1) or the back (1). */
  sheet(w: number, h: number, x: number, y: number, z: number, way: number, style: Style, cell?: readonly [number, number, number, number], tilt = 0) {
    const g = new THREE.PlaneGeometry(w, h); if (cell) { const uv = g.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setXY(i, cell[0] + uv.getX(i) * (cell[2] - cell[0]), cell[1] + uv.getY(i) * (cell[3] - cell[1])); } if (tilt) g.rotateX(tilt); if (way < 0) g.rotateY(Math.PI); return this.add(g.translate(x, y, z), style);
  }
  /** Rod between two points, thinner at one end if wanted. */
  rod(a: V3, b: V3, ra: number, style: Style, rb = ra, sides = this.fine ? 8 : 4) {
    const from = new THREE.Vector3(...a), way = new THREE.Vector3(...b).sub(from), l = way.length(); if (l < 1e-4 || (!this.fine && Math.max(ra, rb) < 0.0165)) return this;
    return this.add(new THREE.CylinderGeometry(rb, ra, l, sides, 1).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.divideScalar(l))).translate(from.x + (way.x * l) / 2, from.y + (way.y * l) / 2, from.z + (way.z * l) / 2), style);
  }

  /** A smooth skin over a grid of points. `style` names each square, or leaves a hole. */
  surface(grid: readonly (readonly V3[])[], style: (i: number, j: number) => Style | undefined, round = false) {
    const m = grid.length, n = grid[0].length, normals = grid.map((r) => r.map(() => new THREE.Vector3())), e = new THREE.Vector3(), f = new THREE.Vector3(), rows = round ? m : m - 1, v = (p: V3, q: V3, o: THREE.Vector3) => o.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    for (let i = 0; i < rows; i++) for (let j = 0; j < n - 1; j++) { const k = (i + 1) % m, a = grid[i][j], b = grid[k][j], c = grid[k][j + 1], d = grid[i][j + 1]; const t = v(c, a, e).cross(v(d, b, f)); for (const q of [normals[i][j], normals[k][j], normals[k][j + 1], normals[i][j + 1]]) q.add(t); }
    for (const r of normals) for (const q of r) { if (q.lengthSq() < 1e-14) q.set(0, 1, 0); q.normalize(); }
    for (let i = 0; i < rows; i++) for (let j = 0; j < n - 1; j++) {
      const s = style(i, j); if (!s) continue; const k = (i + 1) % m, b = this.bin(s), at = (x: number, y: number) => this.corner(b, grid[x][y], normals[x][y].toArray() as unknown as V3, 0, 0, s);
      at(i, j); at(k, j); at(k, j + 1); at(i, j); at(k, j + 1); at(i, j + 1);
    }
    return this;
  }

  build() { return { solid: this.solid.build(), clear: this.clear.position.length ? this.clear.build() : undefined }; }
}

const ease = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Reads a curve through `points`, which are pairs of place and value in rising order. */
export function curve(points: readonly (readonly [number, number])[], x: number, smooth = true) {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) if (x <= points[i][0]) { const [a, p] = points[i - 1], [b, q] = points[i]; return p + (q - p) * (smooth ? ease(a, b, x) : (x - a) / (b - a)); }
  return points[points.length - 1][1];
}

/** A wheel with its tyre, rim and spokes. */
export function wheel(s: Shape, x: number, z: number, r: number, width: number, rim: 'alloy' | 'steel' | 'lorry' | 'wire' = 'steel', steer = false, y = r) {
  s.turning = { roll: true, steer, at: [x, y, z] }; const place = (g: THREE.BufferGeometry, style: Style) => s.add(g.translate(x, y, z), style), out = Math.sign(x) || 1, sides = s.fine ? 22 : 9, h = width / 2, wire = rim === 'wire';
  if (!s.fine && !wire) { place(new THREE.CylinderGeometry(r, r, width, sides).rotateZ(Math.PI / 2), RUBBER); place(new THREE.CylinderGeometry(r * 0.6, r * 0.6, width + 0.02, 7).rotateZ(Math.PI / 2), [LOOK.chrome, '#83888a']); s.turning = undefined; return; }
  const inner = wire ? 0.86 : rim === 'lorry' ? 0.6 : 0.66, tread = [[r * inner, -h], [r * 0.93, -h], [r, -h * 0.62], [r, h * 0.62], [r * 0.93, h], [r * inner, h]].map(([a, b]) => new THREE.Vector2(a, b));
  place(new THREE.LatheGeometry(tread, sides).rotateZ(Math.PI / 2), RUBBER);
  if (wire) {
    place(new THREE.TorusGeometry(r * 0.87, Math.max(0.012, width * 0.22), 5, sides).rotateY(Math.PI / 2), CHROME); place(new THREE.CylinderGeometry(0.035, 0.035, width * 1.4, 7).rotateZ(Math.PI / 2), STEEL);
    const n = s.fine ? 14 : 3; for (let i = 0; i < n; i++) place(new THREE.BoxGeometry(0.006, r * 0.86, 0.006).translate(0, r * 0.43, 0).rotateX((i / n) * Math.PI * 2), CHROME);
  } else {
    const paint: Style = rim === 'alloy' ? [LOOK.chrome, '#a9adae'] : rim === 'lorry' ? [LOOK.matt, '#8a2f24'] : [LOOK.chrome, '#8b9092'], set = out * h * 0.55;
    place(new THREE.CylinderGeometry(r * inner, r * inner, width * 0.9, sides, 1, true).rotateZ(Math.PI / 2), [LOOK.matt, '#2a2c2d']); place(new THREE.CircleGeometry(r * inner, sides).rotateY((out * Math.PI) / 2).translate(set * 0.4, 0, 0), [LOOK.matt, '#1d1f20']);
    if (rim === 'alloy') for (let i = 0; i < 5; i++) place(new THREE.BoxGeometry(0.03, r * inner * 0.94, r * 0.17).translate(set, r * inner * 0.47, 0).rotateX((i / 5) * Math.PI * 2), paint);
    else { place(new THREE.CylinderGeometry(r * inner * 0.92, r * inner * 0.8, 0.03, sides).rotateZ((-out * Math.PI) / 2).translate(set, 0, 0), paint); for (let i = 0; i < 8; i++) place(new THREE.BoxGeometry(0.012, r * 0.1, r * 0.1).translate(set + out * 0.017, r * inner * 0.62, 0).rotateX((i / 8) * Math.PI * 2), [LOOK.matt, '#232526']); }
    place(new THREE.CylinderGeometry(r * 0.13, r * 0.16, 0.05, 9).rotateZ((-out * Math.PI) / 2).translate(set + out * 0.02, 0, 0), paint);
  }
  s.turning = undefined;
}

export interface Seated {
  /** Hips, hands and feet. */
  hip: V3; hands: readonly [V3, V3]; feet: readonly [V3, V3];
  /** Lean of the back: forwards if positive, in radians. */
  lean?: number; /** Turned about the hips, radians. */ size?: number;
  head?: 'hair' | 'long' | 'helmet' | 'turban' | 'cap'; shirt?: Style; legs?: Style; /** Facing backwards. */ back?: boolean;
}
/** Place of an elbow or knee between `a` and `b`, bent towards `pole`. */
function bent(a: V3, b: V3, l1: number, l2: number, pole: V3): V3 {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), l = Math.min(d.length(), l1 + l2 - 0.002); d.normalize(); const along = (l * l + l1 * l1 - l2 * l2) / (2 * l), up = Math.sqrt(Math.max(0, l1 * l1 - along * along)), side = new THREE.Vector3(...pole); side.addScaledVector(d, -side.dot(d)).normalize();
  return A.addScaledVector(d, along).addScaledVector(side, up).toArray() as unknown as V3;
}
/** Someone sitting: driver, rider or passenger. */
export function person(s: Shape, p: Seated) {
  const k = p.size ?? 1, way = p.back ? 1 : -1, lean = p.lean ?? -0.12, [hx, hy, hz] = p.hip, shirt: Style = p.shirt ?? [LOOK.shirt], legs: Style = p.legs ?? [LOOK.trousers], skin: Style = [LOOK.skin, '#8a5a3c'], sides = s.fine ? 10 : 5;
  /** A point `up` the back and `out` to the side. */
  const on = (up: number, out: number, fore = 0): V3 => [hx + out * k, hy + (up * Math.cos(lean) - fore * Math.sin(lean)) * k, hz + way * (up * Math.sin(lean) + fore * Math.cos(lean)) * k];
  const body = [[0.02, -0.09], [0.14, -0.05], [0.155, 0.06], [0.16, 0.22], [0.185, 0.36], [0.175, 0.44], [0.11, 0.5], [0.05, 0.525]].map(([r, y]) => new THREE.Vector2(r * k, y * k));
  s.add(new THREE.LatheGeometry(body, sides).scale(1.12, 1, 0.68).rotateX(way * lean).translate(hx, hy, hz), shirt);
  for (const [i, side] of [-1, 1].entries()) {
    const shoulder = on(0.45, side * 0.185), hand = p.hands[i], elbow = bent(shoulder, hand, 0.29 * k, 0.27 * k, [side * 0.7, -1, 0.1 * -way]); s.rod(shoulder, elbow, 0.052 * k, shirt, 0.042 * k, sides - 2).rod(elbow, hand, 0.037 * k, skin, 0.028 * k, sides - 2); if (s.fine) s.ball(0.055 * k, 0.055 * k, 0.055 * k, ...shoulder, shirt, 7).ball(0.04 * k, 0.04 * k, 0.05 * k, ...hand, skin, 6);
    const joint: V3 = [hx + side * 0.09 * k, hy, hz], foot = p.feet[i], ankle: V3 = [foot[0], foot[1] + 0.07, foot[2]], knee = bent(joint, ankle, 0.43 * k, 0.43 * k, [side * 0.25, 1, way * 0.9]); s.rod(joint, knee, 0.085 * k, legs, 0.06 * k, sides - 2).rod(knee, ankle, 0.058 * k, legs, 0.042 * k, sides - 2); if (s.fine) s.ball(0.062 * k, 0.062 * k, 0.062 * k, ...knee, legs, 7); s.box(0.085 * k, 0.07, 0.24 * k, foot[0], foot[1] + 0.035, foot[2] + way * 0.05, [LOOK.matt, '#1d1916']);
  }
  const neck = on(0.5, 0), skull = on(0.66, 0, 0.03), head = p.head ?? 'hair'; s.rod(neck, skull, 0.05 * k, skin);
  if (head === 'helmet') { s.ball(0.122, 0.135, 0.145, skull[0], skull[1] + 0.012, skull[2], [LOOK.helmet], s.fine ? 14 : 7); s.ball(0.106, 0.05, 0.085, skull[0], skull[1] + 0.01, skull[2] + way * 0.078, [LOOK.interior, '#0c0f10'], s.fine ? 10 : 5); return; }
  s.ball(0.077 * k, 0.108 * k, 0.092 * k, skull[0], skull[1], skull[2], skin, s.fine ? 12 : 6); if (s.fine) s.ball(0.014, 0.02, 0.02, skull[0], skull[1] - 0.01, skull[2] + way * 0.095, skin, 5);
  const hair: Style = [LOOK.matt, '#15110f']; s.ball(0.085 * k, 0.09 * k, 0.095 * k, skull[0], skull[1] + 0.035, skull[2] - way * 0.018, hair, s.fine ? 12 : 6);
  if (head === 'long') s.ball(0.085 * k, 0.17 * k, 0.055 * k, skull[0], skull[1] - 0.06, skull[2] - way * 0.075, hair, 7);
  if (head === 'turban') s.ball(0.12, 0.085, 0.13, skull[0], skull[1] + 0.085, skull[2] - way * 0.01, [LOOK.helmet], 9);
  if (head === 'cap') s.ball(0.09, 0.05, 0.1, skull[0], skull[1] + 0.09, skull[2], [LOOK.matt, '#23303f'], 8);
}
