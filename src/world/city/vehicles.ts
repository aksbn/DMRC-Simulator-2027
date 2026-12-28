import * as THREE from 'three';
import { KINDS, type VehicleName } from '../../sim/vehicle-kinds';
import { daylit } from '../daylight';
import { BLACK, CHROME, curve, GLASS, LOOK, PAINT, person, Shape, STEEL, wheel, type Style, type V3 } from './shape';

/*
 * Delhi's vehicles, modelled here in code. No real maker's name, badge or number is used.
 * Front is towards -z and the driver sits on the right, as in India.
 */
const TRIM: Style = [LOOK.interior, '#23272b'], SEAT: Style = [LOOK.interior, '#4a4640'], LAMP: Style = [LOOK.head, '#dfe3e2'], TAIL: Style = [LOOK.tail, '#8e1512'], RIM: Style = [LOOK.chrome, '#8f9496'];
const signal = (side: number): Style => [side < 0 ? LOOK.left : LOOK.right, '#d9770f'];
const range = (from: number, to: number, step: number) => { const n = Math.max(1, Math.round((to - from) / step)); return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n); };
const tidy = (z: number[], gap = 0.004) => z.sort((a, b) => a - b).filter((x, i, l) => !i || x - l[i - 1] > gap);
/** Where the picture sheet holds each sign, as left, bottom, right, top. */
const cell = (row: number, from = 0, to = 1): [number, number, number, number] => [from, 1 - (row + 1) / 16, to, 1 - row / 16];

interface BodyPlan {
  l: number; w: number; sill: number; r: number; axles: readonly number[]; n: number;
  /** Height of the bonnet, belt and boot along the car. */
  top: readonly (readonly [number, number])[];
  /** Width by height, 0 at the sill and 1 at the top. */
  side: readonly (readonly [number, number])[];
  front: readonly (readonly [number, number])[]; back: readonly (readonly [number, number])[];
  levels: readonly number[]; lines: readonly number[]; taper?: number;
}
/** The rounded lower body of anything with four wheels, with arches cut for them. `style` paints it by place. */
function hull(s: Shape, p: BodyPlan, style: (z: number, x: number, v: number, dz: number, side: number) => Style | undefined, cap?: (z: number, f: number) => Style | undefined) {
  const L = p.l / 2, R = p.r + 0.055, ends = s.fine ? [0.99995, 0.9995, 0.998, 0.994, 0.985, 0.97, 0.945, 0.91, 0.86] : [0.9995, 0.99, 0.95, 0.86];
  const arch = s.fine ? [1, 0.985, 0.93, 0.82, 0.66, 0.45, 0.22, 0] : [1, 0.75, 0], zs = tidy([-L, L, ...ends.flatMap((e) => [e * L, -e * L]), ...range(-L * 0.82, L * 0.82, s.fine ? 0.17 : p.l / 7), ...p.axles.flatMap((a) => arch.flatMap((k) => [a + k * R, a - k * R])), ...(s.fine ? p.lines.flatMap((z) => [z - 0.007, z + 0.007]) : [])], 0.00002);
  const wide = (z: number) => p.w * Math.pow(Math.max(0, 1 - Math.pow(Math.min(1, Math.abs(z) / L), p.n)), 1 / p.n) * (1 - (p.taper ?? 0.05) * curve([[-L, 1], [-L * 0.45, 0]], z)), top = (z: number) => curve(p.top, z);
  const over = (z: number) => { let y = 0; for (const a of p.axles) if (Math.abs(z - a) < R) y = Math.max(y, p.r + Math.sqrt(R * R - (z - a) ** 2)); return y; }, levels = s.fine ? p.levels : p.levels.filter((_, i) => i % 2 === 0 || i === p.levels.length - 1);
  const point = (z: number, v: number, side: number): V3 => { const t = top(z), y = p.sill + (t - p.sill) * v, pull = z < 0 ? curve(p.front, v) * curve([[-L, 1], [-L * 0.72, 0]], z) : -curve(p.back, v) * curve([[L * 0.72, 0], [L, 1]], z); return [side * wide(z) * curve(p.side, v), Math.min(t, Math.max(y, over(z))), z + pull]; };
  for (const side of [-1, 1]) {
    s.surface(zs.map((z) => levels.map((v) => point(z, v, side))), (i, j) => { const z = (zs[i] + zs[i + 1]) / 2; return style(z, wide(z) / p.w, (levels[j] + levels[j + 1]) / 2, zs[i + 1] - zs[i], side); });
    // Dark liners behind the arches.
    for (const a of p.axles) { const ring = range(0, Math.PI, s.fine ? 0.35 : 1.05).map((t) => [a - Math.cos(t) * (R - 0.004), p.r + Math.sin(t) * (R - 0.004)]); s.surface(ring.map(([z, y]) => [p.w * 0.97, p.w * 0.5].map((x): V3 => [side * x, y, z])), () => BLACK); }
  }
  if (cap) { const across = s.fine ? [-1, -0.88, -0.55, 0, 0.55, 0.88, 1] : [-1, -0.88, 0, 0.88, 1]; s.surface(zs.map((z) => { const e = point(z, 1, 1); return across.map((f): V3 => [f * e[0], e[1] + 0.045 * (1 - f * f), e[2]]); }), (i, j) => cap((zs[i] + zs[i + 1]) / 2, (across[j] + across[j + 1]) / 2)); }
  return { wide, top };
}

interface CabinPlan { base: [number, number]; roof: [number, number]; w: (z: number) => number; y: (z: number) => number; high: number; roofW: number; bow: number; posts: readonly (readonly [number, number])[]; roofStyle?: Style; post?: Style; glass?: (z: number) => boolean }
/** Windows, pillars and roof above the belt line. */
function cabin(s: Shape, p: CabinPlan) {
  const fx = s.fine ? [-1, -0.94, -0.5, 0, 0.5, 0.94, 1] : [-1, -0.9, 0.9, 1], fz = tidy([0, 0.045, 0.955, 1, ...p.posts.flat(), ...(s.fine ? [0.25, 0.75] : [])], 0.001), loop: { b: V3; r: V3; pillar: boolean }[] = [], mid = (p.roof[0] + p.roof[1]) / 2, half = (p.roof[1] - p.roof[0]) / 2;
  const add = (f: number, x: number, z: number, rx: number, rz: number, pillar: boolean) => { const y = p.y(z); loop.push({ b: [x, y, z], r: [rx, p.high - 0.045 * ((rz - mid) / half) ** 2, rz], pillar }); void f; }, mark = (list: number[], i: number, own: (m: number) => boolean) => i < list.length - 1 && own((list[i] + list[i + 1]) / 2);
  const post = (m: number) => m < 0.045 || m > 0.955 || p.posts.some(([a, b]) => m > a && m < b);
  fx.forEach((f, i) => add(f, f * p.w(p.base[0]), p.base[0] - p.bow * (1 - f * f), f * p.roofW, p.roof[0] - 0.05 * (1 - f * f), mark(fx, i, (m) => Math.abs(m) > 0.94)));
  fz.slice(1).forEach((f, i) => { const z = p.base[0] + (p.base[1] - p.base[0]) * f; add(f, p.w(z), z, p.roofW, p.roof[0] + (p.roof[1] - p.roof[0]) * f, mark(fz, i + 1, post)); }); loop[fx.length - 1].pillar = true;
  [...fx].reverse().slice(1).forEach((f, i) => add(f, f * p.w(p.base[1]), p.base[1] + p.bow * 0.35 * (1 - f * f), f * p.roofW, p.roof[1] + 0.03 * (1 - f * f), mark([...fx].reverse(), i + 1, (m) => Math.abs(m) > 0.88))); loop[fx.length + fz.length - 2].pillar = true;
  [...fz].reverse().slice(1, -1).forEach((f, i) => { const z = p.base[0] + (p.base[1] - p.base[0]) * f; add(f, -p.w(z), z, -p.roofW, p.roof[0] + (p.roof[1] - p.roof[0]) * f, mark([...fz].reverse(), i + 1, post)); });
  const up = s.fine ? [0, 0.05, 0.5, 0.95, 1] : [0, 1], paint = p.post ?? PAINT;
  s.surface(loop.map(({ b, r }) => up.map((u): V3 => { const swell = 1 + 0.05 * u * (1 - u); return [(b[0] + (r[0] - b[0]) * u) * swell, b[1] + (r[1] - b[1]) * u, b[2] + (r[2] - b[2]) * u]; })), (i, j) => (loop[i].pillar ? paint : s.fine && j === 0 ? BLACK : s.fine && j === up.length - 2 ? paint : p.glass && !p.glass((loop[i].b[2] + loop[(i + 1) % loop.length].b[2]) / 2) ? paint : GLASS), true);
  const across = s.fine ? [-1, -0.94, -0.75, -0.4, 0, 0.4, 0.75, 0.94, 1] : [-1, -0.6, 0, 0.6, 1], along = s.fine ? [0, 0.04, 0.14, 0.32, 0.5, 0.68, 0.86, 0.96, 1] : [0, 0.2, 0.5, 0.8, 1];
  s.surface(along.map((t) => across.map((f): V3 => { const a = p.roof[0] - 0.05 * (1 - f * f), b = p.roof[1] + 0.03 * (1 - f * f), z = a + (b - a) * t; return [f * p.roofW, p.high - 0.045 * ((z - mid) / half) ** 2 + 0.07 * (1 - Math.abs(f) ** 3) * (1 - Math.abs(2 * t - 1) ** 3), z]; })), () => p.roofStyle ?? PAINT);
}

/** Front seats, back seat, dashboard and steering wheel, with a driver and perhaps passengers. */
function fittings(s: Shape, floor: number, front: number, w: number, rows: readonly number[], high: number, riders: readonly [number, number][]) {
  s.box(w * 1.7, 0.05, rows[rows.length - 1] - front + 1, 0, floor, (front + rows[rows.length - 1]) / 2 + 0.2, TRIM); s.box(w * 1.66, 0.24, 0.4, 0, floor + 0.5, front + 0.16, TRIM);
  for (const [i, z] of rows.entries()) for (const x of i === rows.length - 1 && rows.length > 1 ? [0] : [-w * 0.42, w * 0.42]) { const wide = x ? 0.48 : w * 1.5; s.box(wide, 0.16, 0.5, x, floor + 0.22, z, SEAT).box(wide, 0.58, 0.12, x, floor + 0.52, z + 0.28, SEAT, 0.2); for (const h of x ? [x] : [-w * 0.42, w * 0.42]) s.box(0.24, 0.15, 0.08, h, floor + 0.87, z + 0.35, SEAT, 0.15); }
  const x = w * 0.42, z = rows[0]; s.add(new THREE.TorusGeometry(0.17, 0.014, 5, 16).rotateX(-0.5).translate(x, floor + 0.62, front + 0.45), BLACK);
  person(s, { hip: [x, floor + 0.35, z + 0.08], lean: -0.22, hands: [[x - 0.13, floor + 0.66, front + 0.47], [x + 0.13, floor + 0.66, front + 0.47]], feet: [[x - 0.09, floor + 0.03, front + 0.28], [x + 0.09, floor + 0.03, front + 0.24]], size: high });
  for (const [px, row] of riders) person(s, { hip: [px * w, floor + 0.35, rows[row] + 0.08], lean: -0.22, hands: [[px * w - 0.1, floor + 0.44, rows[row] - 0.25], [px * w + 0.1, floor + 0.44, rows[row] - 0.25]], feet: [[px * w - 0.09, floor + 0.03, rows[row] - 0.42], [px * w + 0.09, floor + 0.03, rows[row] - 0.42]], size: high * 0.96, head: px < 0 ? 'long' : 'hair' });
}
/** White plates for private vehicles, yellow for those that carry for hire. */
const plates = (s: Shape, front: number, back: number, low: number, high: number, w = 0.5, hire = false) => { const style: Style = hire ? [LOOK.plate, '#ffee00'] : [LOOK.plate]; s.sheet(w, w * 0.22, 0, low, front, -1, style).sheet(w, w * 0.22, 0, high, back, 1, style); };

interface CarPlan { l: number; w: number; roof: number; cowl: number; tail: number; axles: [number, number]; r: number; nose: number; cowlY: number; belt: number; deck: number; roofAt: [number, number]; posts: [number, number][]; rows: number[]; lines: number[]; sill?: number; paint?: Style; roofPaint?: Style; tall?: boolean; riders?: [number, number][]; rim?: 'alloy' | 'steel' }
function car(s: Shape, c: CarPlan) {
  const L = c.l / 2, w = c.w / 2, paint = c.paint ?? PAINT, sill = c.sill ?? 0.21;
  const { wide, top } = hull(s, {
    l: c.l, w, sill, r: c.r, axles: c.axles, n: c.tall ? 7.5 : 6.3, top: [[-L, c.nose], [c.cowl, c.cowlY], [c.cowl + 0.5, c.cowlY + 0.02], [c.tail, c.belt], [L, c.deck]], side: [[0, 0.925], [0.1, 0.97], [0.42, 1], [0.58, 0.985], [0.7, 0.99], [0.92, 0.955], [1, 0.915]],
    front: [[0, 0.16], [0.16, 0.0], [0.4, 0], [0.62, 0.05], [0.86, 0.1], [1, 0.24]], back: [[0, 0.14], [0.2, 0], [0.5, 0], [0.8, 0.04], [1, 0.09]], levels: [0, 0.05, 0.1, 0.2, 0.32, 0.42, 0.5, 0.58, 0.66, 0.74, 0.82, 0.88, 0.94, 1], lines: c.lines,
  }, (z, x, v, dz, side) => {
    const front = z + L, back = L - z;
    if (v < 0.1 || (c.tall && v < 0.2)) return BLACK;
    if (front < 0.16 && v < 0.42 && x < 0.86) return v > 0.2 || x < 0.6 ? BLACK : paint;
    if (front < 0.4 && v > 0.58 && v < (c.tall ? 0.88 : 0.82) && x > 0.62) return LAMP;
    if (front < 0.3 && v > 0.5 && v < 0.58 && x > 0.72) return signal(side);
    if (front < 0.09 && v > 0.58 && v < 0.82 && x < 0.62) return v > 0.66 && v < 0.74 ? CHROME : BLACK;
    if (back < 0.2 && v > 0.58 && v < 0.88 && x > 0.66) return v < 0.66 ? signal(side) : TAIL;
    if (back < 0.12 && v < 0.32 && v > 0.1 && x < 0.9) return BLACK;
    void dz; return s.fine && v < 0.98 && c.lines.some((l) => Math.abs(z - l) < 0.003) ? BLACK : paint;
  }, (z, f) => (z > c.cowl && z < c.tail - 0.04 && Math.abs(f) < 0.88 ? undefined : paint));
  cabin(s, { base: [c.cowl + 0.02, c.tail - 0.02], roof: c.roofAt, w: (z) => wide(z) * 0.875, y: (z) => top(z) + 0.004, high: c.roof - 0.072, roofW: w * 0.71, bow: 0.13, posts: c.posts, roofStyle: c.roofPaint ?? c.paint, post: c.paint });
  for (const x of [-1, 1]) {
    for (const [i, z] of c.axles.entries()) wheel(s, x * (w - 0.1), z, c.r, 0.19, c.rim ?? 'steel', !i);
    s.ball(0.09, 0.065, 0.05, x * (w + 0.075), c.cowlY + 0.11, c.cowl + 0.42, paint, s.fine ? 9 : 5); if (s.fine) { s.box(0.1, 0.025, 0.03, x * (w - 0.01), c.cowlY + 0.07, c.cowl + 0.42, BLACK); for (const z of c.lines.slice(1)) s.box(0.02, 0.025, 0.14, x * (w * 0.995), c.cowlY - 0.13, z - 0.16, c.paint ?? CHROME); }
  }
  plates(s, -L - 0.012, L + 0.012, sill + 0.24, c.tall ? 0.78 : sill + 0.36, 0.44, !!c.roofPaint);
  if (s.fine) { fittings(s, sill + 0.05, c.cowl + 0.12, w, c.rows, c.tall ? 1 : 0.94, c.riders ?? []); s.box(0.5, 0.012, 0.012, -0.32, c.cowlY + 0.03, c.cowl + 0.02, BLACK).box(0.5, 0.012, 0.012, 0.25, c.cowlY + 0.03, c.cowl + 0.02, BLACK); }
}

const HATCH: CarPlan = { l: 3.7, w: 1.66, roof: 1.5, cowl: -0.82, tail: 1.68, axles: [-1.18, 1.2], r: 0.285, nose: 0.74, cowlY: 0.97, belt: 1.03, deck: 0.98, roofAt: [-0.18, 1.38], posts: [[0.4, 0.44], [0.74, 0.79], [0.88, 0.96]], rows: [0.05, 0.92], lines: [-0.72, 0.28, 1.12] };
const SALOON: CarPlan = { l: 3.99, w: 1.68, roof: 1.49, cowl: -0.95, tail: 1.42, axles: [-1.27, 1.23], r: 0.29, nose: 0.74, cowlY: 0.96, belt: 1.02, deck: 0.99, roofAt: [-0.3, 0.92], posts: [[0.42, 0.46], [0.78, 0.83], [0.92, 0.96]], rows: [-0.08, 0.78], lines: [-0.84, 0.15, 1.0] };
const SUV: CarPlan = { l: 4.4, w: 1.8, roof: 1.7, cowl: -0.98, tail: 2.02, axles: [-1.38, 1.3], r: 0.355, nose: 0.98, cowlY: 1.13, belt: 1.19, deck: 1.16, roofAt: [-0.38, 1.78], posts: [[0.36, 0.395], [0.67, 0.71], [0.9, 0.96]], rows: [-0.02, 0.9], lines: [-0.86, 0.14, 1.08], sill: 0.29, tall: true, rim: 'alloy' };

type Build = (s: Shape, parked: boolean) => void;
const MODELS: Record<VehicleName, Build> = {
  hatch: (s) => car(s, { ...HATCH, riders: [[-0.42, 0]] }),
  saloon: (s) => { car(s, { ...SALOON, riders: [] }); if (s.fine) s.box(0.02, 0.16, 0.02, 0.2, 1.52, 0.85, BLACK, -0.5); },
  suv: (s) => { car(s, { ...SUV, riders: [[-0.42, 0], [0.4, 1]] }); for (const x of [-1, 1]) { s.box(0.035, 0.035, 1.75, x * 0.6, 1.735, 0.68, RIM); for (const z of [-0.12, 1.45]) s.box(0.035, 0.05, 0.05, x * 0.6, 1.71, z, BLACK); } if (s.fine) s.add(new THREE.CylinderGeometry(0.3, 0.3, 0.16, 18).rotateX(Math.PI / 2).translate(0.12, 0.98, 2.24), BLACK); },
  /** The old black and yellow Delhi cab. */
  taxi: (s) => {
    const black: Style = [LOOK.paint, '#101112'], yellow: Style = [LOOK.paint, '#e0a90c']; car(s, { ...SALOON, paint: black, roofPaint: yellow, riders: [[-0.42, 1]] });
    for (const x of [-0.42, 0.42]) s.box(0.03, 0.03, 1.1, x, 1.56, 0.3, STEEL); for (const z of s.fine ? [-0.2, 0.05, 0.3, 0.55, 0.8] : [-0.2, 0.8]) s.box(0.9, 0.025, 0.03, 0, 1.58, z, STEEL);
    s.sheet(0.42, 0.13, 0, 1.6, -0.3, -1, [LOOK.picture], cell(8, 0, 0.25)).sheet(0.42, 0.13, 0, 1.6, -0.26, 1, [LOOK.picture], cell(8, 0, 0.25)); for (const x of [-1, 1]) s.box(0.012, 0.07, 3.2, x * 0.842, 0.68, 0, yellow);
  },
  auto: (s, parked) => autoRickshaw(s, parked),
  erickshaw: (s, parked) => electric(s, parked),
  bus: (s) => bus(s),
  truck: (s) => truck(s),
  tempo: (s) => tempo(s),
  motorcycle: (s, parked) => motorcycle(s, parked ? 0 : 1),
  pillion: (s, parked) => motorcycle(s, parked ? 0 : 2),
  scooter: (s, parked) => scooter(s, !parked),
  rickshaw: (s, parked) => rickshaw(s, parked),
};

function autoRickshaw(s: Shape, parked: boolean) {
  const green: Style = [LOOK.paint, '#0f6b3c'], yellow: Style = [LOOK.matt, '#e3ab14'], cloth: Style = [LOOK.matt, '#c99612'], zs = s.fine ? [-1.32, -1.29, -1.2, -1.05, -0.86, -0.66, -0.5, -0.2, 0.12, 0.16, 0.5, 0.86, 1.1, 1.24, 1.3] : [-1.32, -1.2, -0.86, -0.5, 0.14, 0.86, 1.3];
  const wide = (z: number) => curve([[-1.33, 0.1], [-1.24, 0.3], [-0.95, 0.4], [-0.5, 0.56], [0.2, 0.655], [1.1, 0.655], [1.3, 0.6]], z), up = s.fine ? [0, 0.12, 0.35, 0.6, 0.85, 1] : [0, 0.5, 1];
  // Lower body: a rounded nose, open doorways, and closed sides behind.
  const top = (z: number) => curve([[-1.3, 0.72], [-0.92, 0.98], [-0.62, 0.96], [-0.52, 0.42], [0.12, 0.42], [0.18, 0.98], [1.3, 0.98]], z);
  const bend = (z: number, v: number, side: number): V3 => { const y = 0.3 + (top(z) - 0.3) * v, over = Math.abs(z - 0.82) < 0.3 ? 0.25 + Math.sqrt(0.09 - (z - 0.82) ** 2) : 0; return [side * wide(z) * (0.93 + 0.07 * Math.sin(v * 2.4)), Math.max(y, over), z - 0.14 * (v - 0.35) ** 2 * curve([[-1.3, 0], [-0.9, 1]], z) + 0.2 * v * v * curve([[-1.32, 1], [-0.9, 0]], z)]; };
  for (const side of [-1, 1]) s.surface(zs.map((z) => up.map((v) => bend(z, v, side))), (_, j) => (j === 0 ? BLACK : green));
  s.surface(range(-1, 1, s.fine ? 0.25 : 1).map((f) => up.map((v): V3 => { const e = bend(-1.32, v, 1); return [f * e[0], e[1], e[2] - 0.03 * (1 - f * f)]; })), (_, j) => (j === 0 ? BLACK : green));
  // The top of the nose, from the lamp up to the windscreen.
  s.surface(zs.filter((z) => z <= -0.86).map((z) => [-1, -0.5, 0, 0.5, 1].map((f): V3 => { const e = bend(z, 1, 1); return [f * e[0], e[1] + 0.03 * (1 - f * f), e[2]]; })), () => green);
  s.box(1.16, 0.05, 1.9, 0, 0.31, 0.25, BLACK); s.box(1.24, 0.68, 0.04, 0, 0.64, 1.3, green); 
  // Mudguard, wheel, lamp and small nose panel.
  if (s.fine) { s.turning = { roll: false, steer: true, at: [0, 0.25, -1.02] }; s.add(new THREE.CylinderGeometry(0.3, 0.3, 0.2, 14, 1, true, Math.PI * 0.2, Math.PI * 0.85).rotateZ(Math.PI / 2).translate(0, 0.27, -1.02), BLACK); s.rod([0, 0.3, -1.02], [0, 0.98, -0.78], 0.028, STEEL); s.turning = undefined; }
  wheel(s, 0.001, -1.02, 0.235, 0.11, 'steel', true); for (const x of [-1, 1]) { wheel(s, x * 0.55, 0.82, 0.235, 0.12); s.sheet(0.1, 0.13, x * 0.5, 0.62, 1.325, 1, TAIL).sheet(0.07, 0.07, x * 0.5, 0.5, 1.326, 1, signal(x)).ball(0.035, 0.035, 0.03, x * 0.24, 0.7, -1.22, signal(x), 6); s.rod([x * 0.42, 1.12, -0.86], [x * 0.56, 1.16, -0.94], 0.01, BLACK).box(0.09, 0.13, 0.02, x * 0.6, 1.17, -0.94, BLACK); }
  s.add(new THREE.CylinderGeometry(0.078, 0.07, 0.07, s.fine ? 16 : 7).rotateX(Math.PI / 2).translate(0, 0.66, -1.33), LAMP); plates(s, -1.37, 1.33, 0.44, 0.78, 0.3, true);
  // Windscreen, posts and the canvas hood.
  s.surface(range(-0.42, 0.42, s.fine ? 0.14 : 0.84).map((x) => [0.99, 1.62].map((y): V3 => [x * (1 + (y - 1) * 0.35), y, -0.9 - 0.12 * (1 - (x / 0.42) ** 2) + (y - 0.99) * 0.42])), () => GLASS);
  for (const x of [-1, 1]) { s.rod([x * 0.43, 0.97, -0.9], [x * 0.53, 1.62, -0.63], 0.022, BLACK).rod([x * 0.6, 0.42, 0.14], [x * 0.6, 1.64, 0.14], 0.02, BLACK); s.box(0.03, 0.64, 1.04, x * 0.62, 1.3, 0.78, cloth); if (s.fine) s.box(0.034, 0.28, 0.4, x * 0.621, 1.36, 0.72, [LOOK.interior, '#1f2624']); }
  s.rod([-0.53, 1.62, -0.63], [0.53, 1.62, -0.63], 0.024, BLACK); s.box(1.24, 0.66, 0.04, 0, 1.3, 1.3, cloth); s.sheet(0.5, 0.17, 0, 1.45, 1.325, 1, [LOOK.interior, '#1c2422']);
  const roof = s.fine ? [-0.74, -0.7, -0.6, -0.2, 0.3, 0.8, 1.2, 1.32, 1.35] : [-0.74, -0.6, 0.3, 1.2, 1.35], cross = s.fine ? [-1, -0.97, -0.85, -0.5, 0, 0.5, 0.85, 0.97, 1] : [-1, -0.85, 0, 0.85, 1];
  s.surface(roof.map((z) => cross.map((f): V3 => [f * (0.61 + 0.06 * curve([[-0.7, 0], [0.2, 1]], z)), 1.6 + 0.12 * Math.pow(1 - Math.abs(f) ** 5, 0.6) * curve([[-0.75, 0.2], [-0.55, 1], [1.2, 1], [1.36, 0.1]], z), z])), () => yellow);
  s.sheet(0.62, 0.1, 0, 1.63, -0.76, -1, [LOOK.picture], cell(8, 0.25, 0.62)); s.box(1.1, 0.14, 0.5, 0, 0.6, 0.72, SEAT).box(1.1, 0.5, 0.1, 0, 0.88, 1.02, SEAT, 0.12).box(0.5, 0.1, 0.34, 0, 0.62, -0.18, SEAT).box(0.5, 0.36, 0.05, 0, 0.86, 0.02, SEAT);
  s.rod([-0.3, 1.02, -0.68], [0.3, 1.02, -0.68], 0.016, BLACK); if (parked) return;
  person(s, { hip: [0, 0.74, -0.2], lean: 0.04, hands: [[-0.29, 1.03, -0.66], [0.29, 1.03, -0.66]], feet: [[-0.2, 0.34, -0.58], [0.2, 0.34, -0.58]], size: 0.95, shirt: [LOOK.matt, '#8f866c'], head: 'hair' });
  person(s, { hip: [-0.27, 0.73, 0.78], lean: -0.15, hands: [[-0.36, 0.86, 0.42], [-0.18, 0.86, 0.42]], feet: [[-0.36, 0.34, 0.3], [-0.18, 0.34, 0.3]], size: 0.93, head: 'long' }); if (s.fine) person(s, { hip: [0.27, 0.73, 0.78], lean: -0.15, hands: [[0.18, 0.86, 0.42], [0.36, 0.86, 0.42]], feet: [[0.18, 0.34, 0.3], [0.36, 0.34, 0.3]], size: 0.93 });
}

function electric(s: Shape, parked: boolean) {
  const frame: Style = [LOOK.chrome, '#a7abab']; s.box(0.98, 0.07, 1.95, 0, 0.36, 0.42, [LOOK.matt, '#3b4042']); s.box(1, 0.16, 1.96, 0, 0.33, 0.42, PAINT);
  s.surface(range(-1, 1, s.fine ? 0.2 : 0.66).map((f) => [[0.36, 0.9], [0.62, 1], [0.95, 0.97], [1.02, 0.9]].map(([y, k]): V3 => [f * 0.47 * k, y, -1.02 - 0.2 * (1 - f * f) + (y - 0.4) * 0.16])), () => PAINT);
  s.surface(range(-1, 1, s.fine ? 0.25 : 1).map((f) => [1.02, 1.62].map((y): V3 => [f * 0.45, y, -0.92 - 0.12 * (1 - f * f) + (y - 1) * 0.3])), () => GLASS); s.ball(0.1, 0.1, 0.05, 0, 0.8, -1.17, LAMP);
  for (const x of [-1, 1]) { s.rod([x * 0.45, 1.0, -0.92], [x * 0.46, 1.74, -0.7], 0.018, frame); for (const z of [-0.12, 0.62, 1.36]) s.rod([x * 0.47, 0.4, z], [x * 0.47, 1.74, z], 0.016, frame); for (const z of s.fine ? [0.75, 0.95] : [0.85]) s.rod([x * 0.48, z, -0.1], [x * 0.48, z, 1.36], 0.012, frame); s.ball(0.03, 0.03, 0.02, x * 0.34, 0.86, -1.09, signal(x), 6).sheet(0.08, 0.1, x * 0.4, 0.55, 1.42, 1, TAIL).sheet(0.06, 0.05, x * 0.4, 0.45, 1.42, 1, signal(x)); wheel(s, x * 0.43, 0.88, 0.25, 0.08, 'wire'); }
  wheel(s, 0.001, -1.0, 0.25, 0.08, 'wire', true); s.box(1.08, 0.05, 2.35, 0, 1.78, 0.3, PAINT).box(1.1, 0.1, 0.05, 0, 1.76, -0.87, [LOOK.matt, '#d8cfae']); if (s.fine) for (const x of [-1, 1]) s.box(0.03, 0.1, 2.3, x * 0.54, 1.75, 0.3, [LOOK.matt, '#d8cfae']);
  const seat: Style = [LOOK.interior, '#8a2a22']; s.box(0.86, 0.1, 0.36, 0, 0.72, 1.12, seat).box(0.86, 0.36, 0.06, 0, 0.98, 1.32, seat).box(0.86, 0.1, 0.34, 0, 0.72, 0.18, seat).box(0.86, 0.32, 0.06, 0, 0.96, 0.0, seat).box(0.7, 0.34, 0.3, 0, 0.54, -0.22, PAINT); s.rod([-0.28, 1.0, -0.72], [0.28, 1.0, -0.72], 0.014, BLACK); plates(s, -1.23, 1.42, 0.5, 0.62, 0.3, true);
  if (parked) return; person(s, { hip: [0, 0.78, -0.2], lean: 0.05, hands: [[-0.27, 1.02, -0.7], [0.27, 1.02, -0.7]], feet: [[-0.15, 0.4, -0.62], [0.15, 0.4, -0.62]], size: 0.93, head: 'cap' });
  for (const [x, z, back, head] of [[-0.22, 1.08, false, 'long'], [0.22, 1.08, false, 'hair'], [0.2, 0.22, true, 'long']] as const) { const w = back ? 1 : -1; person(s, { hip: [x, 0.85, z], back, lean: -0.1, hands: [[x - 0.09, 0.98, z + w * 0.33], [x + 0.09, 0.98, z + w * 0.33]], feet: [[x - 0.09, 0.42, z + w * 0.44], [x + 0.09, 0.42, z + w * 0.44]], size: 0.92, head }); }
}

/** Points round a box with rounded corners, for coaches and lorry cabs. */
function bus(s: Shape) {
  const L = 6, w = 1.275, r = 0.48, axles = [-3.35, 2.75], pitch = 1.42, windows = range(-5.0, 5.3, pitch), doors: [number, number][] = [[-5.35, -4.15], [-0.75, 0.75]], isDoor = (z: number) => doors.some(([a, b]) => z > a && z < b), white: Style = [LOOK.paint, '#d9dbd6'];
  const y = [0.3, 0.42, 0.62, 0.95, 1.08, 1.14, 1.8, 2.52, 2.58, 2.86, 2.98, 3.06], v = y.map((h) => (h - 0.3) / 2.76);
  hull(s, { l: 2 * L, w, sill: 0.3, r, axles, n: 24, taper: 0, top: [[-L, 3.06], [L, 3.06]], side: [[0, 0.985], [0.1, 1], [0.82, 1], [0.93, 0.985], [0.97, 0.95], [1, 0.88]], front: [[0, 0.1], [0.12, 0], [0.3, 0], [0.82, 0.16], [1, 0.3]], back: [[0, 0.06], [0.1, 0], [0.9, 0.02], [1, 0.14]], levels: v, lines: [...windows, ...doors.flat()] },
    (z, x, k, dz, side) => {
      const h = 0.3 + k * 2.76, front = z < -L + 0.12, back = z > L - 0.12, glass = h > 1.14 && h < 2.52;
      if (h < 0.42) return BLACK;
      if (front) { if (h > 2.58 && h < 2.86) return x < 0.93 ? BLACK : PAINT; if (h > 1.08 && h < 2.58) return x < 0.97 ? GLASS : BLACK; if (h > 0.62 && h < 0.95 && x > 0.62 && x < 0.96) return LAMP; if (h > 0.42 && h < 0.62 && x > 0.82) return signal(side); return h < 0.62 && x < 0.8 ? BLACK : PAINT; }
      if (back) { if (h > 1.8 && h < 2.52 && x < 0.9) return GLASS; if (h > 1.14 && h < 1.8 && x > 0.86) return TAIL; if (h > 0.95 && h < 1.14 && x > 0.86) return signal(side); return h > 0.62 && h < 1.08 && x < 0.7 ? BLACK : PAINT; }
      if (side < 0 && isDoor(z) && h > 0.42 && h < 2.58) return dz < 0.016 ? BLACK : GLASS;
      if (glass) return Math.abs(z) > 5.75 ? BLACK : dz < 0.016 ? BLACK : GLASS;
      if (h > 1.08 && h < 1.14) return BLACK; return h > 0.62 && h < 0.95 ? white : PAINT;
    }, () => white);
  for (const x of [-1, 1]) { wheel(s, x * (w - 0.17), axles[0], r, 0.28, 'lorry', true); wheel(s, x * (w - 0.17), axles[1], r, 0.3, 'lorry'); s.rod([x * 1.2, 2.45, -5.95], [x * 1.42, 2.3, -6.18], 0.02, BLACK).box(0.17, 0.36, 0.07, x * 1.44, 2.08, -6.18, BLACK); if (s.fine) for (const z of windows.slice(1, -1)) if (x > 0 || !isDoor(z)) s.box(0.03, 1.42, 0.07, x * 1.272, 1.83, z, BLACK); }
  // Gas tanks and cooler on the roof.
  s.box(1.75, 0.24, 3.1, 0, 3.17, -2.9, white).box(1.55, 0.2, 2.2, 0, 3.15, 2.6, [LOOK.matt, '#b9bdb8']);
  const board = [LOOK.picture] as Style; s.sheet(2.0, 0.25, 0, 2.72, -5.9, -1, board, cell(9)).sheet(1.3, 0.2, 0, 2.7, 6.02, 1, board, cell(10)); { const g = new THREE.PlaneGeometry(1.1, 0.18).rotateY(-Math.PI / 2).translate(-1.285, 2.72, -3.4), uv = g.getAttribute('uv'), c = cell(10); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i), c[1] + uv.getY(i) * (c[3] - c[1])); s.add(g, board); }
  plates(s, -6.02, 6.02, 0.52, 0.62, 0.55, true); if (!s.fine) return;
  s.box(2.36, 0.06, 11.5, 0, 0.4, 0, TRIM).box(2.3, 0.7, 0.5, 0, 0.85, -5.5, TRIM).box(2.42, 0.05, 11.6, 0, 2.93, 0, [LOOK.interior, '#a7aaa5']); const seat: Style = [LOOK.interior, '#2d5fa0'], bar: Style = [LOOK.interior, '#d3a514'];
  let n = 0; for (let z = -2.4; z < 5.3; z += 0.86) for (const x of [-0.78, 0.78]) { if (x < 0 && isDoor(z)) continue; s.box(0.86, 0.09, 0.42, x, 0.92, z, seat).box(0.86, 0.6, 0.07, x, 1.24, z + 0.23, seat, 0.1); for (const d of [-0.21, 0.21]) if ((n = (n * 7 + 3) % 11) < 7) passenger(s, x + d, 1.0, z, n); }
  for (const z of range(-3.6, 4.8, 1.4)) for (const x of [-0.32, 0.32]) s.rod([x, 0.42, z], [x, 2.9, z], 0.016, bar, 0.016, 5); for (const x of [-0.32, 0.32]) s.rod([x, 2.5, -4], [x, 2.5, 5], 0.014, bar, 0.014, 5);
  for (const [x, z] of [[0.05, -3.2], [-0.1, -1.6], [0.12, 0.2], [-0.08, 1.7]]) standing(s, x, 0.43, z); s.box(0.5, 0.12, 0.45, 0.72, 0.98, -4.75, SEAT).box(0.5, 0.65, 0.09, 0.72, 1.32, -4.5, SEAT); s.add(new THREE.TorusGeometry(0.22, 0.016, 5, 16).rotateX(-1.05).translate(0.72, 1.24, -5.2), BLACK);
  person(s, { hip: [0.72, 1.08, -4.75], lean: 0.05, hands: [[0.54, 1.28, -5.18], [0.9, 1.28, -5.18]], feet: [[0.62, 0.5, -5.2], [0.82, 0.5, -5.2]], shirt: [LOOK.matt, '#6d7f94'], head: 'cap' });
}
/** Head and shoulders of someone sitting inside a bus. */
function passenger(s: Shape, x: number, y: number, z: number, n: number) { s.add(new THREE.CylinderGeometry(0.12, 0.17, 0.5, 7).scale(1.15, 1, 0.7).translate(x, y + 0.24, z + 0.08), n % 2 ? [LOOK.matt, ['#a8b3bd', '#7a2f36', '#d6cfbf', '#33506e', '#4c6b45', '#c8883a'][n % 6]] : [LOOK.shirt]); s.ball(0.075, 0.105, 0.09, x, y + 0.63, z + 0.05, [LOOK.skin, '#8a5a3c'], 7).ball(0.083, 0.088, 0.092, x, y + 0.665, z + 0.07, [LOOK.matt, '#15110f'], 7).box(0.3, 0.12, 0.42, x, y + 0.05, z - 0.18, [LOOK.trousers]); }
function standing(s: Shape, x: number, y: number, z: number) { for (const d of [-0.08, 0.08]) s.rod([x + d, y, z], [x + d, y + 0.85, z], 0.06, [LOOK.trousers], 0.08, 6); s.add(new THREE.CylinderGeometry(0.17, 0.15, 0.58, 8).scale(1.15, 1, 0.7).translate(x, y + 1.1, z), [LOOK.shirt]).ball(0.076, 0.108, 0.09, x, y + 1.55, z, [LOOK.skin, '#8a5a3c'], 8).ball(0.084, 0.09, 0.094, x, y + 1.585, z + 0.015, [LOOK.matt, '#15110f'], 8).rod([x + 0.18, y + 1.32, z], [x + 0.27, y + 2.05, z], 0.036, [LOOK.shirt], 0.03, 6); }

function truck(s: Shape) {
  const cab: Style = [LOOK.paint, '#d8791c'], wood: Style = [LOOK.matt, '#8a4b1f'], blue: Style = [LOOK.matt, '#1f5b8a'], cream: Style = [LOOK.matt, '#e4d6a4'], r = 0.5, front = -4.2, w = 1.13;
  s.box(0.9, 0.24, 7.4, 0, 0.72, 0.2, BLACK);
  const cross = s.fine ? [-1, -0.985, -0.93, -0.6, 0, 0.6, 0.93, 0.985, 1] : [-1, -0.93, 0, 0.93, 1], face = (f: number, y: number) => front + 0.22 * Math.abs(f) ** 7 + 0.1 * curve([[1.5, 0], [2.6, 1]], y), high = s.fine ? [0.55, 0.78, 1.05, 1.2, 1.5, 1.56, 2.3, 2.36, 2.62, 2.72] : [0.55, 1.05, 1.56, 2.3, 2.72];
  s.surface(cross.map((f) => high.map((y): V3 => [f * w * (y > 2.6 ? 0.96 : 1), y, face(f, y)])), (i, j) => { const f = Math.abs((cross[i] + cross[i + 1]) / 2), y = (high[j] + high[j + 1]) / 2; return y < 0.78 ? BLACK : y > 1.56 && y < 2.3 ? (f > 0.93 ? cab : GLASS) : y > 0.78 && y < 1.05 && f > 0.6 && f < 0.93 ? LAMP : y > 1.05 && y < 1.2 ? cream : y > 1.2 && y < 1.5 && f < 0.6 ? BLACK : cab; });
  for (const x of [-1, 1]) { const zs = [front + 0.22, front + 0.4, front + 0.55, front + 0.75, front + 1.36, front + 1.62]; s.surface(zs.map((z, i) => [0.55, 1.05, 1.5, 2.3, 2.72].map((y): V3 => [x * w * (y > 2.6 ? 0.96 : 1), Math.max(y, [0.55, 0.55, 0.9, 1.04, 1.04, 0.95][i]), z])), (i, j) => (i > 0 && i < 4 && j === 2 ? GLASS : j === 0 ? cream : cab)); s.sheet(0.15, 0.1, x * 0.98, 0.68, front - 0.02, -1, signal(x)); s.rod([x * 1.12, 2.1, front + 0.2], [x * 1.3, 2.05, front - 0.02], 0.018, BLACK).box(0.17, 0.34, 0.05, x * 1.33, 1.95, front - 0.02, BLACK); }
  s.box(2 * w * 0.97, 0.06, 1.66, 0, 2.73, front + 0.8, cab).box(2 * w, 2.15, 0.04, 0, 1.63, front + 1.62, cab); s.sheet(1.7, 0.26, 0, 2.5, front + 0.055, -1, [LOOK.picture], cell(11)); s.box(2.1, 0.16, 0.1, 0, 0.6, front - 0.05, [LOOK.matt, '#d9b21c']); s.box(1.9, 0.4, 0.6, 0, 2.93, front + 0.75, wood);
  // Painted wooden load body with a tarpaulin.
  const a = -2.45, b = 4.1, floor = 1.08; s.box(2.4, 0.12, b - a, 0, floor, (a + b) / 2, wood);
  for (const x of [-1, 1]) { s.box(0.06, 1.2, b - a, x * 1.18, floor + 0.62, (a + b) / 2, blue).box(0.07, 0.1, b - a, x * 1.19, floor + 1.24, (a + b) / 2, cream).box(0.07, 0.08, b - a, x * 1.19, floor + 0.32, (a + b) / 2, [LOOK.matt, '#c4371f']); for (const z of range(a, b, s.fine ? 0.82 : 2.2)) s.box(0.1, 1.28, 0.08, x * 1.2, floor + 0.62, z, cream); if (s.fine) for (const z of range(a + 0.41, b - 0.41, 0.82)) s.add(new THREE.CircleGeometry(0.2, 4).rotateY((x * Math.PI) / 2).translate(x * 1.215, floor + 0.78, z), [LOOK.matt, z % 1 > 0.5 ? '#d9b21c' : '#c4371f']); }
  s.box(2.4, 1.3, 0.06, 0, floor + 0.62, b, blue).box(2.4, 1.6, 0.06, 0, floor + 0.78, a, blue); s.sheet(2.1, 0.33, 0, floor + 0.95, b + 0.035, 1, [LOOK.picture], cell(12)).sheet(1.5, 0.2, 0, floor + 0.35, b + 0.035, 1, [LOOK.picture], cell(13));
  const ribs = range(a, b, s.fine ? 0.33 : 1.6); s.surface(ribs.map((z, i) => (s.fine ? [-1.2, -1.1, -0.6, 0, 0.6, 1.1, 1.2] : [-1.2, -0.7, 0.7, 1.2]).map((x): V3 => [x, floor + 1.26 + 0.55 * (1 - Math.abs(x / 1.2) ** 2.6) + (i % 2 ? 0.05 : 0) * (1 - Math.abs(x) / 1.3), z])), () => [LOOK.matt, '#6d6a4a']);
  for (const x of [-1, 1]) { s.sheet(0.22, 0.14, x * 0.98, 0.86, b + 0.05, 1, TAIL).sheet(0.12, 0.14, x * 0.8, 0.86, b + 0.05, 1, signal(x)); wheel(s, x * 0.95, -3.12, r, 0.26, 'lorry', true); for (const d of s.fine ? [0.84, 1.12] : [0.98]) wheel(s, x * d, 2.35, r, s.fine ? 0.24 : 0.5, 'lorry'); if (s.fine) s.box(0.5, 0.5, 0.02, x * 0.95, 0.42, 3.0, BLACK); }
  plates(s, front - 0.11, b + 0.05, 0.6, 0.72, 0.5, true); if (s.fine) { s.box(2.1, 0.06, 1.4, 0, 1.06, front + 0.85, TRIM).box(2.1, 0.3, 0.35, 0, 1.42, front + 0.42, TRIM); person(s, { hip: [0.5, 1.5, front + 1.1], lean: -0.05, hands: [[0.35, 1.78, front + 0.68], [0.65, 1.78, front + 0.68]], feet: [[0.42, 1.1, front + 0.6], [0.58, 1.1, front + 0.6]], head: 'turban' }); person(s, { hip: [-0.45, 1.5, front + 1.1], hands: [[-0.55, 1.6, front + 0.8], [-0.35, 1.6, front + 0.8]], feet: [[-0.55, 1.1, front + 0.65], [-0.35, 1.1, front + 0.65]] }); }
}

function tempo(s: Shape) {
  const w = 0.73, front = -1.9, cross = s.fine ? [-1, -0.98, -0.9, -0.55, 0, 0.55, 0.9, 0.98, 1] : [-1, -0.9, 0, 0.9, 1], high = s.fine ? [0.3, 0.45, 0.62, 0.8, 0.98, 1.04, 1.68, 1.74, 1.8] : [0.3, 0.62, 1.04, 1.68, 1.8], white = PAINT, face = (f: number, y: number) => front + 0.16 * Math.abs(f) ** 6 + 0.36 * curve([[0.9, 0], [1.8, 1]], y, false);
  s.surface(cross.map((f) => high.map((y): V3 => [f * w * (y > 1.7 ? 0.9 : y > 1 ? 0.97 : 1), y, face(f, y)])), (i, j) => { const f = Math.abs((cross[i] + cross[i + 1]) / 2), y = (high[j] + high[j + 1]) / 2; return y < 0.45 ? BLACK : y > 1.04 && y < 1.68 ? (f > 0.9 ? white : GLASS) : y > 0.62 && y < 0.8 && f > 0.55 ? LAMP : y > 0.62 && y < 0.8 ? BLACK : white; });
  for (const x of [-1, 1]) { s.surface([[front + 0.16, 0.52], [front + 0.3, 0.6], [front + 1.05, 1.1], [front + 1.24, 1.24]].map(([z, t]) => [0.3, 0.6, 1.02, 1.66, 1.8].map((y): V3 => [x * w * (y > 1.7 ? 0.9 : y > 1 ? 0.97 : 1), y, z + (t + front - z) * curve([[0.9, 0], [1.8, 1]], y, false)])), (i, j) => (i === 1 && j === 2 ? GLASS : white)); s.ball(0.045, 0.03, 0.03, x * 0.66, 0.55, front + 0.02, signal(x), 6).rod([x * 0.72, 1.14, front + 0.36], [x * 0.84, 1.2, front + 0.3], 0.012, BLACK).box(0.09, 0.16, 0.04, x * 0.86, 1.2, front + 0.3, BLACK); wheel(s, x * 0.62, front + 0.62, 0.26, 0.15, 'steel', true); wheel(s, x * 0.62, 1.22, 0.26, 0.15); s.box(0.04, 0.34, 2.45, x * 0.73, 0.83, 0.66, white).sheet(0.1, 0.16, x * 0.62, 0.58, 1.905, 1, TAIL).sheet(0.1, 0.06, x * 0.62, 0.46, 1.905, 1, signal(x)); }
  s.box(1.3, 0.05, 0.78, 0, 1.8, front + 0.9, white).box(1.42, 1.4, 0.04, 0, 1.08, front + 1.25, white).box(1.46, 0.08, 2.5, 0, 0.64, 0.66, STEEL).box(1.46, 0.34, 0.04, 0, 0.83, 1.89, white).box(0.8, 0.12, 2.6, 0, 0.45, 0.5, BLACK); if (s.fine) for (const x of [-0.7, 0, 0.7]) s.rod([x, 1.0, front + 1.3], [x, 1.75, front + 1.3], 0.015, STEEL);
  // A load of sacks and crates.
  const sack: Style = [LOOK.matt, '#b59a6a']; for (const [x, y, z, k] of [[-0.35, 0.82, -0.25, 1], [0.35, 0.82, -0.2, 1.05], [-0.33, 0.82, 0.5, 1], [0.36, 0.82, 0.55, 0.95], [0, 1.08, 0.1, 1], [-0.1, 1.08, 0.7, 0.9]] as const) s.ball(0.33 * k, 0.17 * k, 0.36 * k, x, y, z, sack, s.fine ? 9 : 5); s.box(0.6, 0.42, 0.5, -0.36, 0.9, 1.38, [LOOK.matt, '#2f6e8f']).box(0.6, 0.42, 0.5, 0.34, 0.9, 1.4, [LOOK.matt, '#a13b2a']);
  plates(s, front - 0.012, 1.92, 0.53, 0.76, 0.4, true); if (s.fine) { s.box(1.3, 0.05, 1.1, 0, 0.62, front + 0.66, TRIM).box(1.3, 0.2, 0.25, 0, 0.92, front + 0.38, TRIM).box(1.24, 0.5, 0.08, 0, 1.12, front + 1.16, SEAT); person(s, { hip: [0.34, 0.86, front + 0.96], lean: -0.1, hands: [[0.22, 1.14, front + 0.55], [0.46, 1.14, front + 0.55]], feet: [[0.26, 0.62, front + 0.4], [0.42, 0.62, front + 0.4]], size: 0.9 }); }
}

function motorcycle(s: Shape, riders: number) {
  const f = -0.64, b = 0.64, r = 0.3, grey: Style = [LOOK.matt, '#3b3f42'];
  wheel(s, 0.0005, b, r, 0.1, 'wire'); wheel(s, 0.0005, f, r, 0.085, 'wire', true);
  s.turning = { roll: false, steer: true, at: [0, 0.6, f + 0.16] }; for (const x of [-0.075, 0.075]) s.rod([x, r, f], [x * 1.1, 0.95, f + 0.26], 0.02, CHROME); s.add(new THREE.CylinderGeometry(r + 0.03, r + 0.03, 0.11, 12, 1, true, Math.PI * 0.28, Math.PI * 0.74).rotateZ(Math.PI / 2).translate(0, r, f), PAINT); s.ball(0.1, 0.11, 0.08, 0, 0.92, f + 0.06, PAINT, 9).ball(0.078, 0.085, 0.05, 0, 0.92, f + 0.0, LAMP, 9).rod([-0.36, 1.0, f + 0.34], [0.36, 1.0, f + 0.34], 0.013, BLACK); for (const x of [-1, 1]) { s.rod([x * 0.24, 1.0, f + 0.32], [x * 0.33, 1.17, f + 0.26], 0.007, BLACK, 0.007, 4).ball(0.06, 0.04, 0.012, x * 0.34, 1.19, f + 0.25, BLACK, 7).ball(0.024, 0.024, 0.034, x * 0.17, 0.86, f + 0.06, signal(x), 6); } s.turning = undefined;
  s.ball(0.14, 0.13, 0.27, 0, 0.82, -0.13, PAINT, s.fine ? 14 : 7).box(0.16, 0.16, 0.36, 0, 0.62, 0.22, PAINT).box(0.23, 0.08, 0.66, 0, 0.81, 0.38, [LOOK.rubber, '#1c1c1c']).ball(0.115, 0.14, 0.15, 0, 0.46, -0.04, grey, 9).box(0.2, 0.13, 0.32, 0, 0.36, 0.06, [LOOK.chrome, '#777c7e']);
  s.rod([0, 0.9, f + 0.3], [0, 0.34, -0.2], 0.022, BLACK).rod([0.13, 0.32, -0.05], [0.15, 0.4, 0.78], 0.036, CHROME, 0.045); for (const x of [-0.09, 0.09]) s.rod([x, r, b], [x * 0.9, 0.4, 0.05], 0.018, BLACK).rod([x * 1.2, r + 0.02, b], [x * 1.1, 0.74, 0.48], 0.022, CHROME); s.box(0.12, 0.05, 0.3, 0, 0.72, 0.78, PAINT, 0.35).box(0.11, 0.07, 0.03, 0, 0.74, 0.92, TAIL); for (const x of [-1, 1]) s.ball(0.022, 0.022, 0.03, x * 0.12, 0.7, 0.9, signal(x), 6); s.sheet(0.2, 0.1, 0, 0.58, 0.95, 1, [LOOK.plate]).sheet(0.17, 0.06, 0, 0.74, f - 0.06, -1, [LOOK.plate]);
  if (riders) person(s, { hip: [0, 0.93, 0.18], lean: 0.2, hands: [[-0.33, 1.01, f + 0.36], [0.33, 1.01, f + 0.36]], feet: [[-0.17, 0.33, 0.0], [0.17, 0.33, 0.0]], head: 'helmet' });
  if (riders > 1) person(s, { hip: [0, 0.95, 0.5], lean: 0.06, hands: [[-0.17, 0.98, 0.24], [0.17, 0.98, 0.24]], feet: [[-0.17, 0.4, 0.3], [0.17, 0.4, 0.3]], size: 0.94, head: 'helmet', shirt: [LOOK.matt, '#8d4256'] });
}

function scooter(s: Shape, ridden: boolean) {
  const f = -0.62, b = 0.56, r = 0.23; wheel(s, 0.0005, b, r, 0.1); wheel(s, 0.0005, f, r, 0.095, 'steel', true);
  s.turning = { roll: false, steer: true, at: [0, 0.6, f + 0.12] }; s.rod([0, r, f], [0, 0.98, f + 0.2], 0.026, STEEL).ball(0.09, 0.09, 0.21, 0, 0.42, f, PAINT, 9).ball(0.13, 0.09, 0.09, 0, 0.98, f + 0.16, PAINT, 10).ball(0.075, 0.05, 0.04, 0, 0.98, f + 0.09, LAMP, 9).rod([-0.33, 1.0, f + 0.28], [0.33, 1.0, f + 0.28], 0.015, BLACK); for (const x of [-1, 1]) s.rod([x * 0.2, 1.0, f + 0.24], [x * 0.31, 1.17, f + 0.18], 0.007, BLACK, 0.007, 4).ball(0.055, 0.04, 0.012, x * 0.32, 1.18, f + 0.17, BLACK, 7); s.turning = undefined;
  const zs = s.fine ? [-0.5, -0.47, -0.42] : [-0.48, -0.42]; s.surface(range(-1, 1, s.fine ? 0.25 : 1).map((x) => [[0.32, 0.12], [0.5, 0.19], [0.75, 0.2], [0.92, 0.13]].map(([y, w]): V3 => [x * w, y, zs[0] - 0.05 * (1 - x * x) + (y - 0.32) * 0.18])), () => PAINT); s.box(0.32, 0.05, 0.5, 0, 0.3, -0.2, BLACK);
  s.surface((s.fine ? [-0.06, 0, 0.12, 0.35, 0.6, 0.78, 0.84] : [-0.06, 0.12, 0.6, 0.84]).map((z) => range(0, Math.PI, s.fine ? 0.314 : 0.785).map((t): V3 => { const k = curve([[-0.06, 0.6], [0.14, 1], [0.45, 0.92], [0.84, 0.32]], z), low = 0.34 + 0.24 * curve([[0.2, 0], [0.84, 1]], z); return [Math.cos(t) * 0.165 * k, low + Math.sin(t) ** 0.7 * (0.745 - low), z]; })), () => PAINT);
  s.box(0.25, 0.09, 0.66, 0, 0.77, 0.3, [LOOK.rubber, '#1d1c1b']).box(0.15, 0.08, 0.04, 0, 0.62, 0.84, TAIL).rod([0.12, 0.24, 0.3], [0.14, 0.3, 0.76], 0.045, [LOOK.matt, '#4a4d4f']); for (const x of [-1, 1]) { s.ball(0.03, 0.02, 0.03, x * 0.13, 0.62, 0.78, signal(x), 6).ball(0.03, 0.02, 0.02, x * 0.13, 0.82, -0.47, signal(x), 6); s.rod([x * 0.09, 0.82, 0.6], [x * 0.07, 0.84, 0.76], 0.01, CHROME); } s.sheet(0.2, 0.1, 0, 0.5, 0.86, 1, [LOOK.plate]).sheet(0.17, 0.05, 0, 0.62, -0.53, -1, [LOOK.plate]);
  if (ridden) person(s, { hip: [0, 0.88, 0.22], lean: 0.04, hands: [[-0.3, 1.01, f + 0.31], [0.3, 1.01, f + 0.31]], feet: [[-0.1, 0.33, -0.22], [0.1, 0.33, -0.22]], size: 0.94, head: 'helmet' });
}

function rickshaw(s: Shape, parked: boolean) {
  const tube: Style = [LOOK.matt, '#2c4a7a'], r = 0.33; wheel(s, 0.0005, -0.92, r, 0.045, 'wire', true); for (const x of [-1, 1]) wheel(s, x * 0.46, 0.72, r, 0.045, 'wire');
  s.turning = { roll: false, steer: true, at: [0, 0.6, -0.78] }; for (const x of [-0.04, 0.04]) s.rod([x, r, -0.92], [x, 0.86, -0.72], 0.013, CHROME); s.rod([-0.27, 1.02, -0.6], [0.27, 1.02, -0.6], 0.013, CHROME).rod([0, 0.86, -0.72], [0, 1.02, -0.66], 0.014, CHROME); s.turning = undefined;
  s.rod([0, 0.82, -0.7], [0, 0.34, -0.22], 0.02, tube).rod([0, 0.34, -0.22], [0, 0.88, -0.02], 0.018, tube).rod([0, 0.8, -0.68], [0, 0.78, -0.06], 0.018, tube).rod([0, 0.34, -0.22], [0, r, 0.72], 0.02, tube).rod([-0.46, r, 0.72], [0.46, r, 0.72], 0.018, STEEL).box(0.13, 0.06, 0.24, 0, 0.92, 0.0, BLACK).rod([-0.16, 0.3, -0.22], [0.16, 0.3, -0.22], 0.012, STEEL);
  const red: Style = [LOOK.matt, '#9c2a25']; s.box(0.82, 0.05, 0.62, 0, 0.5, 0.5, [LOOK.matt, '#6b5a3c']).box(0.84, 0.13, 0.44, 0, 0.84, 0.86, red).box(0.84, 0.46, 0.07, 0, 1.1, 1.1, red, 0.14).box(0.84, 0.3, 0.4, 0, 0.64, 0.88, tube); for (const x of [-1, 1]) s.box(0.04, 0.24, 0.46, x * 0.43, 0.99, 0.86, tube).add(new THREE.CylinderGeometry(r + 0.05, r + 0.05, 0.09, 12, 1, true, Math.PI * 0.05, Math.PI * 0.9).rotateZ(Math.PI / 2).translate(x * 0.46, r, 0.72), tube).sheet(0.05, 0.05, x * 0.36, 0.62, 1.12, 1, TAIL);
  s.surface(range(-0.25, 1.75, s.fine ? 0.22 : 0.66).map((t) => [-0.45, 0.45].map((x): V3 => [x, 1.12 + Math.sin(t) * 0.82, 1.18 - 0.64 * (1 - Math.cos(t)) - Math.max(0, t - 1.4) * 0.5])), () => [LOOK.matt, '#274f3a']); if (parked) return;
  person(s, { hip: [0, 0.98, 0.0], lean: 0.24, hands: [[-0.24, 1.03, -0.57], [0.24, 1.03, -0.57]], feet: [[-0.12, 0.4, -0.3], [0.12, 0.2, -0.16]], size: 0.93, head: 'cap', shirt: [LOOK.matt, '#a9a28b'] }); person(s, { hip: [-0.2, 0.95, 0.82], lean: -0.12, hands: [[-0.28, 1.06, 0.5], [-0.12, 1.06, 0.5]], feet: [[-0.28, 0.53, 0.36], [-0.12, 0.53, 0.36]], size: 0.92, head: 'long' });
}

export type Detail = 'fine' | 'far' | 'parked';
/** Makes one model. `parked` has no riders, and shut dark windows. */
export function vehicle(name: VehicleName, detail: Detail) { const s = new Shape(detail === 'fine'); MODELS[name](s, detail === 'parked'); return s.build(); }

/** Number plates, taxi signs, route boards and lorry art, drawn once. All made up. */
function pictures() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024; const g = c.getContext('2d')!, H = 64; g.fillStyle = '#ffffff'; g.fillRect(0, 0, 1024, 1024); g.textAlign = 'center'; g.textBaseline = 'middle';
  const text = (t: string, x: number, y: number, font: string, colour: string, most = 1000) => { g.font = font; g.fillStyle = colour; g.fillText(t, x, y, most); }, letters = 'ABCEFGHJKLMNPRSTUVWXYZ';
  // Rows 0 to 7: 32 plates, four to a row. The last eight are the yellow ones of taxis, buses and lorries. District 00 is never issued.
  for (let i = 0; i < 32; i++) { const x = (i % 4) * 256, y = Math.floor(i / 4) * H; g.fillStyle = i >= 24 ? '#eab308' : '#f4f4ef'; g.fillRect(x, y, 256, H); g.strokeStyle = '#1a1a1a'; g.lineWidth = 3; g.strokeRect(x + 3, y + 3, 250, H - 6); text(`DL 00 ${letters[(i * 5) % 22]}${letters[(i * 11 + 3) % 22]} ${String(1000 + ((i * 2749) % 8999))}`, x + 128, y + H / 2 + 2, 'bold 34px "Arial Narrow", Arial, sans-serif', '#151515', 238); }
  g.fillStyle = '#f0b912'; g.fillRect(0, 8 * H, 256, H); text('TAXI', 128, 8.5 * H + 3, 'bold 50px Arial', '#111111'); g.fillStyle = '#e3ab14'; g.fillRect(256, 8 * H, 380, H); text('CNG · DELHI', 446, 8.5 * H + 3, 'bold 40px Arial', '#0f4d2c', 360);
  g.fillStyle = '#0a0a0a'; g.fillRect(0, 9 * H, 1024, 2 * H); text('534  कश्मीरी गेट', 512, 9.5 * H + 4, 'bold 50px "Kohinoor Devanagari", "Noto Sans Devanagari", Arial', '#ffab2e'); text('534  KASHMERE GATE', 512, 10.5 * H + 3, 'bold 50px Arial', '#ffab2e');
  const art = (row: number, t: string, back: string, colour: string) => { g.fillStyle = back; g.fillRect(0, row * H, 1024, H); for (let i = 0; i < 26; i++) { g.fillStyle = i % 2 ? '#d9b21c' : '#c4371f'; g.beginPath(); g.moveTo(i * 41, row * H); g.lineTo(i * 41 + 20, row * H + 8); g.lineTo(i * 41 + 41, row * H); g.fill(); g.beginPath(); g.moveTo(i * 41, (row + 1) * H); g.lineTo(i * 41 + 20, (row + 1) * H - 8); g.lineTo(i * 41 + 41, (row + 1) * H); g.fill(); } text(t, 512, (row + 0.5) * H + 2, 'bold 44px Georgia, serif', colour); };
  art(11, 'GOODS CARRIER', '#143f66', '#f3d95a'); art(12, 'HORN  ❀  OK  ❀  PLEASE', '#e8dcae', '#a3241a'); art(13, 'USE DIPPER AT NIGHT', '#1f5b8a', '#f7efd2');
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

const VERTEX = `
  attribute vec4 cityTrim; attribute vec2 part; attribute vec3 pivot; attribute vec4 drive;
  varying vec4 vTrim; varying vec2 vSign; varying float vLook, vSeed, vGlow; `;
/** Rolls the wheels by the distance covered and turns the front ones. drive: distance, steering, lamps, and which of its kind. */
const TURN = `
  float spins = part.y, rollC = 1.0, rollS = 0.0, steerC = 1.0, steerS = 0.0;
  if (mod(spins, 2.0) > 0.5) { float a = -drive.x / pivot.y; rollC = cos(a); rollS = sin(a); }
  if (spins > 1.5) { steerC = cos(drive.y); steerS = sin(drive.y); }
  vec3 objectNormal = vec3(normal); objectNormal.yz = vec2(rollC * objectNormal.y - rollS * objectNormal.z, rollS * objectNormal.y + rollC * objectNormal.z); objectNormal.xz = vec2(steerC * objectNormal.x + steerS * objectNormal.z, -steerS * objectNormal.x + steerC * objectNormal.z);`;
const PLACE = `
  vec3 transformed = position - pivot; transformed.yz = vec2(rollC * transformed.y - rollS * transformed.z, rollS * transformed.y + rollC * transformed.z); transformed.xz = vec2(steerC * transformed.x + steerS * transformed.z, -steerS * transformed.x + steerC * transformed.z); transformed += pivot;
  vTrim = cityTrim; vLook = part.x; vSign = uv; vSeed = drive.w;
  #ifdef USE_INSTANCING
    if (drive.w > 0.9995) vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
  #endif
  // Lamps are packed as bits: 1 head, 2 brake, 4 left, 8 right.
  float lamps = drive.z; vGlow = 0.0;
  if (abs(part.x - 4.0) < 0.5) vGlow = mod(lamps, 2.0); else if (abs(part.x - 5.0) < 0.5) vGlow = 0.35 * mod(lamps, 2.0) + step(1.5, mod(lamps, 4.0)); else if (abs(part.x - 6.0) < 0.5) vGlow = step(3.5, mod(lamps, 8.0)); else if (abs(part.x - 7.0) < 0.5) vGlow = step(7.5, lamps);
  if (abs(part.x - 13.0) < 0.5) { float plate = cityTrim.b < 0.5 ? 24.0 + floor(vSeed * 7.99) : floor(vSeed * 23.99); vSign = vec2((mod(plate, 4.0) + uv.x) * 0.25, 1.0 - (floor(plate / 4.0) + 1.0 - uv.y) / 16.0); }`;
const FRAGMENT = `
  varying vec4 vTrim; varying vec2 vSign; varying float vLook, vSeed, vGlow; uniform sampler2D signs;
  vec3 oneOf(float r, vec3 a, vec3 b, vec3 c, vec3 d, vec3 e, vec3 f) { r *= 6.0; return r < 1.0 ? a : r < 2.0 ? b : r < 3.0 ? c : r < 4.0 ? d : r < 5.0 ? e : f; }`;

function material(clear: boolean) {
  const m = daylit({ hazeDistance: 1080, side: THREE.DoubleSide, roughness: 0.6, ...(clear ? { transparent: true, opacity: 0.5, depthWrite: false } : {}) }), light = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    light.call(m, s, r); s.uniforms.signs = signs;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>${VERTEX}`).replace('#include <beginnormal_vertex>', TURN).replace('#include <begin_vertex>', PLACE);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${FRAGMENT}`)
      .replace('#include <map_fragment>', `int look = int(vLook + 0.5); diffuseColor.rgb = mix(vTrim.rgb, vColor.rgb, vTrim.a); float shine = 0.62, metal = 0.0;
        if (look == 1) shine = 0.24; else if (look == 2) { shine = 0.07; diffuseColor.rgb = vec3(0.018, 0.024, 0.026); } else if (look == 3) { shine = 0.28; metal = 0.75; } else if (look >= 4 && look <= 7) shine = 0.16;
        else if (look == 8) { diffuseColor.rgb = oneOf(fract(vSeed * 7.3), vec3(0.62, 0.64, 0.62), vec3(0.09, 0.15, 0.27), vec3(0.32, 0.06, 0.05), vec3(0.24, 0.32, 0.42), vec3(0.05, 0.05, 0.055), vec3(0.42, 0.36, 0.23)); shine = 0.9; }
        else if (look == 9) { diffuseColor.rgb = oneOf(fract(vSeed * 13.7), vec3(0.035, 0.05, 0.085), vec3(0.03), vec3(0.17, 0.13, 0.08), vec3(0.07, 0.1, 0.16), vec3(0.05, 0.05, 0.055), vec3(0.1, 0.09, 0.075)); shine = 0.9; }
        else if (look == 10) { diffuseColor.rgb = oneOf(fract(vSeed * 19.1), vec3(0.02), vec3(0.025), vec3(0.3, 0.02, 0.02), vec3(0.04, 0.07, 0.16), vec3(0.5), vec3(0.1, 0.1, 0.11)); shine = 0.22; }
        else if (look == 12 || look == 13) { diffuseColor.rgb = texture2D(signs, vSign).rgb; shine = 0.5; } else if (look == 14) diffuseColor.rgb *= 0.55; else if (look == 15) shine = 0.85;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = shine;').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = metal;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (vGlow > 0.01) totalEmissiveRadiance += vGlow * (look == 4 ? vec3(2.6, 2.4, 2.0) : look == 5 ? vec3(2.3, 0.09, 0.04) : vec3(2.4, 0.85, 0.06));
        if (look == 12) totalEmissiveRadiance += diffuseColor.rgb * diffuseColor.rgb * step(0.31, vSign.y) * step(vSign.y, 0.5) * 0.9;`);
    // Glass is clearer straight on and mirrors the sky at a slant.
    if (clear) s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n gl_FragColor.a = mix(0.34, 0.9, pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.5));');
    s.fragmentShader = s.fragmentShader.replace('vec3 openSky = vColor.rgb;', `vec3 openSky = vec3(look == 14 ? 0.42 : 0.86);`);
  };
  m.customProgramCacheKey = () => `vehicle-${clear}`; return m;
}
const signs: { value: THREE.Texture | null } = { value: null };
let made: { solid: THREE.Material; clear: THREE.Material } | undefined;
export const vehicleMaterials = () => { signs.value ??= pictures(); return (made ??= { solid: material(false), clear: material(true) }); };
export const lampOf = (name: VehicleName) => KINDS[name].lamp;
