import * as THREE from 'three';
import layout from '../../route/city.json';
import { elevationAt } from '../../route/track';
import { stationAt } from '../layout';
import { build, distant, inside, Walls, type House, type Point, type Put } from './buildings';
import { emptyFrame, frameAt, hash, KERB_Y, LANE, MEDIAN, MEDIAN_HALF, PAINT_Y, QUAY, random, ROAD_HALF, ROAD_Y, TROUGH_LEFT, TROUGH_RIGHT, WALK, type Block, type Span } from './frames';
import { Ground, KIND, roadShade, type Kind } from './ground';
import { crossingsIn, onTrack, shelters, signalsIn } from './streets';
import { SPECIES, TREE_HEIGHT } from './trees';

type Mapped = Partial<Record<'b' | 'i' | 'r' | 'j' | 'g' | 'f' | 's' | 'w' | 'h' | 'm' | 't', number[][]>>;
const mapped = layout.blocks as unknown as Record<string, Mapped>;
const points = (f: number[], skip: number): Point[] => { const o: Point[] = []; for (let i = skip; i < f.length; i += 2) o.push([f[i] / 10, f[i + 1] / 10]); return o; };
const from3 = (k: number, key: keyof Mapped) => [k - 1, k, k + 1].flatMap((i) => mapped[i]?.[key] ?? []);

/** Repeated things in one block, ready to copy into the shared batches: 16 numbers of placement and 3 of colour each. */
export interface Batch { matrices: Float32Array; colours: Float32Array; count: number }
const WHITE = new THREE.Color('#ffffff'), BRICK = new THREE.Color('#a9705a'), PLASTER = new THREE.Color('#b9ae9a');
const PAINTWORK = ['#c8c9c3', '#8f9698', '#4a5256', '#d9d2c0', '#53708c', '#7c2a28', '#2c3032', '#b9b39f', '#ece8dc'].map((c) => new THREE.Color(c));
const STRAW = ['#8f7f4d', '#7a7a3e', '#a08c58', '#5f6a34'].map((c) => new THREE.Color(c));

/** Everything on the ground beside 120 m of open line: real streets, buildings and greenery, plus made-up street life. */
export class StreetBlock {
  readonly group = new THREE.Group();
  readonly batches = new Map<string, Batch>();
  readonly lamps: { x: number; z: number }[] = [];
  readonly ground: Ground; readonly water: Ground; readonly walls: Walls;
  private readonly lists = new Map<string, { m: number[]; c: number[] }>();
  private readonly frame = emptyFrame();
  private readonly houses: House[] = [];
  private readonly nearHouses: Point[][];
  private readonly lanes: { half: number; p: Point[] }[];
  private readonly bare: Point[][];
  private readonly openings: { at: number; side: number; half: number }[];
  private readonly quiet: boolean; private readonly towers: boolean;

  constructor(private readonly block: Block) {
    const { from, to, road, ramps, index } = block, here = mapped[index] ?? {};
    const origin = emptyFrame(); frameAt(from, origin); this.group.position.set(origin.x, 0, origin.z);
    this.ground = new Ground(origin); this.water = new Ground(origin); this.walls = new Walls(origin);
    this.towers = from >= 42000; this.quiet = from > 30000 && !this.towers;
    this.nearHouses = [...from3(index, 'b'), ...from3(index, 'i')].map((f) => points(f, 2));
    this.lanes = from3(index, 'r').map((f) => ({ half: f[0] / 20, p: points(f, 1) }));
    this.bare = (['g', 'f', 'w', 's'] as const).flatMap((k) => from3(index, k).map((f) => points(f, 0)));
    this.openings = from3(index, 'j').map(([at, side, w]) => ({ at: at / 10, side, half: w / 20 + 1.6 }));

    for (const [key, kind] of [['h', KIND.lived], ['m', KIND.lived], ['s', KIND.scrub], ['g', KIND.park], ['f', KIND.forest]] as const) for (const f of here[key] ?? []) this.ground.shape(points(f, 0), 0.004, kind, key === 'h' || key === 'm' ? 3 : 5);
    for (const f of here.w ?? []) this.water.shape(points(f, 0), 0.006, KIND.waste, 7);
    for (const f of here.r ?? []) { const p = points(f, 1), w = f[0] / 10; this.ground.lane(p, w + 2.6, 0.012, KIND.walk, 8); this.ground.lane(p, w, 0.018, KIND.lane, 12); this.kerbside(p, w); }
    if (road) this.road(Math.max(from, road.from), Math.min(to, road.to), road);
    for (const ramp of ramps) this.ramp(Math.max(from, ramp.from), Math.min(to, ramp.to));
    this.buildings(here); this.greenery(here); this.backdrop();
    for (const [k, { m, c }] of this.lists) this.batches.set(k, { matrices: new Float32Array(m), colours: new Float32Array(c), count: c.length / 3 });
    this.lists.clear();
  }

  private readonly put: Put = (name, x, y, z, yaw, sx = 1, sy = 1, sz = 1, tint = WHITE) => this.add(name, x, y, z, yaw, sx, sy, sz, tint);
  private add(name: string, x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number, tint: THREE.Color) {
    let l = this.lists.get(name); if (!l) this.lists.set(name, (l = { m: [], c: [] }));
    const c = Math.cos(yaw), s = Math.sin(yaw); l.m.push(c * sx, 0, -s * sx, 0, 0, sy, 0, 0, s * sz, 0, c * sz, 0, x, y, z, 1); l.c.push(tint.r, tint.g, tint.b);
  }
  /** Something standing beside the line; its own +z faces north along the track, +x to the right of it. */
  private at(name: string, c: number, right: number, y = 0, turn = 0, sx = 1, sy = 1, sz = 1, tint = WHITE) {
    frameAt(c, this.frame); const x = this.frame.x - this.frame.cos * right, z = this.frame.z + this.frame.sin * right; this.add(name, x, y, z, Math.atan2(-this.frame.sin, -this.frame.cos) + turn, sx, sy, sz, tint); return { x, z };
  }
  private spot(c: number, right: number): Point { frameAt(c, this.frame); return [this.frame.x - this.frame.cos * right, this.frame.z + this.frame.sin * right]; }
  private opening(c: number, side: number, spare = 0) { return this.openings.some((o) => o.side === side && Math.abs(o.at - c) < o.half + spare); }
  /** True if a round thing would stand clear of buildings, lanes and (unless `green`) parks and water. */
  private free(x: number, z: number, r: number, green = false) {
    for (const p of this.nearHouses) { if (Math.abs(p[0][0] - x) + Math.abs(p[0][1] - z) > 260) continue; if (inside(p, x, z) || inside(p, x + r, z) || inside(p, x - r, z) || inside(p, x, z + r) || inside(p, x, z - r)) return false; }
    for (const { half, p } of this.lanes) for (let i = 1; i < p.length; i++) { const [ax, az] = p[i - 1], dx = p[i][0] - ax, dz = p[i][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); if (Math.hypot(x - ax - t * dx, z - az - t * dz) < half + r) return false; }
    return green || !this.bare.some((p) => inside(p, x, z));
  }
  /** Metres right of the track for a point, judged against the line over this block. */
  private sideways(x: number, z: number) {
    let best = Infinity, r = 0;
    for (let c = this.block.from - 60; c <= this.block.to + 60; c += 12) { frameAt(c, this.frame); const dx = x - this.frame.x, dz = z - this.frame.z, along = Math.abs(dx * this.frame.sin + dz * this.frame.cos); if (along < best) { best = along; r = -dx * this.frame.cos + dz * this.frame.sin; } }
    return r;
  }

  private road(from: number, to: number, road: Span) {
    if (to <= from) return;
    const g = this.ground, paint = (a: number, b: number, r: number, w: number, kind: Kind = KIND.paint) => g.strip(a, b, [[r - w / 2, PAINT_Y], [r + w / 2, PAINT_Y]], kind, 22, roadShade);
    /** Kerbstones painted in turn black and white. */
    const kerb = (a: number, b: number, r: number, side: number) => { for (let k = Math.floor(a / 1.5); k * 1.5 < b; k++) { const x = Math.max(a, k * 1.5), y = Math.min(b, k * 1.5 + 1.5), p: [number, number][] = side < 0 ? [[r - 0.18, KERB_Y + 0.012], [r, KERB_Y + 0.012], [r, ROAD_Y]] : [[r, ROAD_Y], [r, KERB_Y + 0.012], [r + 0.18, KERB_Y + 0.012]]; if (y - x > 0.02) g.strip(x, y, p, k & 1 ? KIND.paint : KIND.black, 24, roadShade); } };
    for (const side of [-1, 1]) {
      const inner = MEDIAN + side * MEDIAN_HALF, edge = MEDIAN + side * ROAD_HALF, outside = edge + side * WALK;
      g.strip(from, to, [[Math.min(inner, edge), ROAD_Y], [Math.max(inner, edge), ROAD_Y]], KIND.road, 16, roadShade);
      paint(from, to, inner + side * 0.3, 0.12); paint(from, to, edge - side * 0.28, 0.12);
      for (let lane = 1; lane <= 2; lane++) for (let c = Math.floor(from / 9) * 9; c < to; c += 9) paint(Math.max(from, c), Math.min(to, c + 3.2), inner + side * (0.25 + lane * LANE), 0.13);
      kerb(from, to, inner, -side);
      // The footpath stops for every side street the map shows.
      const gaps = this.openings.filter((o) => o.side === side && o.at + o.half > from && o.at - o.half < to).sort((a, b) => a.at - b.at); let walk = from;
      const lay = (a: number, b: number) => { if (b - a < 0.3) return; g.strip(a, b, side < 0 ? [[outside, 0.008], [outside, KERB_Y], [edge - 0.18, KERB_Y]] : [[edge + 0.18, KERB_Y], [outside, KERB_Y], [outside, 0.008]], KIND.walk, 18); kerb(a, b, edge, side); };
      for (const o of gaps) { lay(walk, Math.min(to, o.at - o.half)); walk = Math.max(walk, o.at + o.half); } lay(walk, to);
      for (const { stripes, line } of crossingsIn(from, to, side)) { const a = Math.max(from, stripes), b = Math.min(to, stripes + 3.2); if (b > a) for (let r = MEDIAN_HALF + 0.8; r < ROAD_HALF - 0.6; r += 1) paint(a, b, MEDIAN + side * r, 0.5); if (line > from && line + 0.4 < to) g.strip(line, line + 0.4, [[Math.min(inner, edge) + 0.3, PAINT_Y], [Math.max(inner, edge) - 0.3, PAINT_Y]], KIND.paint, 22, roadShade); }
      for (const s of signalsIn(from, to, side)) this.at('signal', s.way * s.stop + s.way * 1.2, edge + side * 0.5, KERB_Y, side < 0 ? 0 : Math.PI);

      const clear = (c: number, spare = 1.5) => c > from + 1 && c < to - 1 && !this.opening(c, side, spare);
      for (let c = Math.ceil(from / 36) * 36; c < to; c += 36) if (clear(c)) { const { x, z } = this.at('lamp', c, edge + side * 0.65, KERB_Y, side > 0 ? Math.PI : 0); const s = this.frame; this.lamps.push({ x: x + s.cos * side * 1.55, z: z - s.sin * side * 1.55 }); }
      const poles: (number | undefined)[] = []; for (let c = Math.ceil((from - 18) / 36) * 36 + 18; c < to + 36; c += 36) poles.push(!this.opening(c, side, 1.2) && stationAt(c) < 0 ? c : undefined);
      poles.forEach((c, i) => { if (c === undefined || c > to) return; const r = MEDIAN + side * (QUAY - 0.25); if (hash(Math.round(c) + side) < 0.12) this.at('transformer', c, r, KERB_Y, side > 0 ? Math.PI / 2 : -Math.PI / 2); else this.at('pole', c, r, KERB_Y);
        const next = poles[i + 1]; if (next === undefined) return; const a = this.spot(c, r), b = this.spot(next, r), L = Math.hypot(b[0] - a[0], b[1] - a[1]); this.add('cable', (a[0] + b[0]) / 2, 8.45, (a[1] + b[1]) / 2, Math.atan2(b[0] - a[0], b[1] - a[1]), 1, 0.75, L, WHITE); });
      for (const c of shelters(road.from, road.to, side)) if (c > from && c <= to) this.at('shelter', c, edge + side * 1.35, KERB_Y, side > 0 ? Math.PI : 0);
      for (let c = Math.ceil((from - 90) / 420) * 420 + 90; c < to; c += 420) if (clear(c, 2) && stationAt(c) < 0) this.at('board', c, edge + side * 0.4, KERB_Y, side < 0 ? 0 : Math.PI);
      for (let c = from + 5; c < to - 3; c += 7) {
        const n = hash(Math.round(c * 3) + side * 71), s = side > 0 ? 0 : Math.PI; if (!clear(c, 3) || this.bare.some((p) => inside(p, ...this.spot(c, MEDIAN + side * (QUAY + 6))))) continue;
        if (n < (this.quiet ? 0.04 : 0.15)) this.at('stall', c, edge + side * 1.55, KERB_Y, s - Math.PI / 2); else if (n < 0.34) for (let k = 0; k < 4; k++) if (hash(k + Math.round(c)) < 0.8) this.at('scooter', c + k * 0.95, edge + side * 1.45, KERB_Y, s + Math.PI / 2 + 0.25, 1, 1, 1, PAINTWORK[Math.floor(hash(k * 7 + Math.round(c)) * PAINTWORK.length)]);
        else if (n < 0.40) this.at('bin', c, edge + side * 1.5, KERB_Y, s - Math.PI / 2, 0.8, 0.8, 0.8);
      }
      // A boundary wall wherever nothing is built along the front.
      for (let c = from; c < to - 0.5; c += 6) { const e = Math.min(to, c + 6), r = MEDIAN + side * (QUAY + 0.7); if (this.opening((c + e) / 2, side, 2.5) || stationAt((c + e) / 2) >= 0) continue; const m = this.spot((c + e) / 2, r + side * 5), f = this.spot((c + e) / 2, r); if (!this.free(m[0], m[1], 3.5, true) || !this.free(f[0], f[1], 1, true) || hash(Math.floor(c / 48) + side * 9) < 0.18) continue; const run = Math.floor(c / 96) + side * 5; this.walls.fence(this.spot(c, r), this.spot(e, r), 1.5 + 0.5 * hash(run), hash(run + 3) < 0.5 ? BRICK : PLASTER, hash(run + 3) < 0.5, hash(run)); }
    }
    g.strip(from, to, [[MEDIAN - MEDIAN_HALF + 0.18, KERB_Y], [MEDIAN + MEDIAN_HALF - 0.18, KERB_Y]], KIND.scrub, 18, roadShade);
    for (let c = Math.ceil(from / 1.9) * 1.9; c < to; c += 1.9) for (const side of [-1, 1]) { const n = Math.round(c / 1.9) * 2 + side; if (hash(n) > 0.8) continue; const k = 0.75 + 0.5 * hash(n + 5); this.at('shrub', c + hash(n + 1), MEDIAN + side * (1.75 + 0.3 * hash(n + 2)), KERB_Y, hash(n + 3) * 6, k, k * 0.95, k, STRAW[0].clone().lerp(WHITE, 0.55 + 0.4 * hash(n + 4))); }
  }

  private ramp(start: number, end: number) {
    const g = this.ground; g.strip(start, end, [[TROUGH_LEFT - 5, 0.006], [TROUGH_LEFT, 0.53], [TROUGH_LEFT + 0.08, 0.31]], KIND.scrub, 6); g.strip(start, end, [[TROUGH_RIGHT - 0.08, 0.31], [TROUGH_RIGHT, 0.53], [TROUGH_RIGHT + 5, 0.006]], KIND.scrub, 6);
    for (let c = start; c < end - 0.1; c += 6) for (const r of [TROUGH_LEFT - 5.3, TROUGH_RIGHT + 5.3]) this.walls.fence(this.spot(c, r), this.spot(Math.min(end, c + 6), r), 1.5, BRICK, true, 0.4);
  }

  /** Parked cars, scooters, poles and stalls along a side street. */
  private kerbside(p: Point[], width: number) {
    let along = 0; const seed = Math.round(p[0][0] * 7 + p[0][1] * 3);
    for (let i = 1; i < p.length; i++) {
      const [ax, az] = p[i - 1], dx = p[i][0] - ax, dz = p[i][1] - az, L = Math.hypot(dx, dz); if (L < 1) continue; const ux = dx / L, uz = dz / L, yaw = Math.atan2(ux, uz);
      for (let d = 3 + hash(seed + i) * 3; d < L - 2; d += 6.2) {
        const n = hash(seed + i * 53 + Math.round(d)), side = n < 0.5 ? 1 : -1, k = hash(seed + i * 17 + Math.round(d * 3)), off = side * (width / 2 - 0.75), x = ax + ux * d - uz * off, z = az + uz * d + ux * off, r = Math.abs(this.sideways(x, z) - MEDIAN); if (r < QUAY + 3 || r > 130 || onTrack(x, z)) continue;
        const paint = PAINTWORK[Math.floor(hash(seed + i * 5 + Math.round(d)) * PAINTWORK.length)];
        if (k < (this.quiet ? 0.12 : 0.34) && width > 4) this.add(k < 0.11 ? 'hatch' : k < 0.18 ? 'saloon' : k < 0.27 ? 'suv' : k < 0.32 ? 'auto' : 'tempo', x, 0.02, z, yaw + (side > 0 ? 0 : Math.PI), 1, 1, 1, paint);
        else if (k < 0.5) for (let j = 0; j < 3; j++) this.add('scooter', x + ux * j, 0.02, z + uz * j, yaw + Math.PI / 2, 1, 1, 1, PAINTWORK[(Math.round(d) + j * 4) % PAINTWORK.length]);
        else if (k > 0.965) this.add('stall', x, 0.02, z, yaw + Math.PI / 2, 1, 1, 1, WHITE);
      }
      if (Math.floor((along + L) / 34) > Math.floor(along / 34)) { const off = width / 2 + 0.7, x = ax + dx / 2 - uz * off, z = az + dz / 2 + ux * off; if (Math.abs(this.sideways(x, z) - MEDIAN) > QUAY + 2) this.add('pole', x, 0, z, yaw + Math.PI / 2, 1, 0.9, 1, WHITE); } along += L;
    }
  }

  private buildings(here: Mapped) {
    [...(here.b ?? []), ...(here.i ?? [])].forEach((f, k) => {
      const p = points(f, 2), x = p.reduce((s, q) => s + q[0], 0) / p.length, z = p.reduce((s, q) => s + q[1], 0) / p.length, r = this.sideways(x, z), side = Math.sign(r - MEDIAN);
      frameAt((this.block.from + this.block.to) / 2, this.frame); const toLine: Point = [side * this.frame.cos, -side * this.frame.sin], away = Math.min(...p.map(([a, b]) => Math.abs(this.sideways(a, b) - MEDIAN)));
      this.houses.push({ p, levels: f[0], kind: f[1], seed: this.block.index * 997 + k * 61, away, toLine, towers: this.towers, quiet: this.quiet });
    });
    for (const h of this.houses) build(h, this.walls, this.put, this.houses);
  }

  private tree(kind: number, x: number, z: number, rng: () => number, tall = 1) {
    const h = ([8.5, 9.5, 8, 11][kind] + rng() * 3.5) * tall, k = h / TREE_HEIGHT, w = k * (0.88 + rng() * 0.24), hue = WHITE.clone().multiplyScalar(0.78 + rng() * 0.3); hue.r *= 0.88 + rng() * 0.3; hue.b *= 0.8 + rng() * 0.2;
    this.add(`${SPECIES[kind]}${rng() < 0.5 ? 0 : 1}`, x, 0, z, rng() * 6.283, w, k, w, hue);
  }

  private greenery(here: Mapped) {
    const { from, to, index } = this.block, rng = random(index * 1879 + 1967);
    for (const side of [-1, 1]) for (let c = from + rng() * 8; c < to; c += 8 + rng() * 9) {
      if (this.opening(c, side, 2) || stationAt(c) >= 0 || elevationAt(c) < 3) continue;
      const [x, z] = this.spot(c, MEDIAN + side * (QUAY + 1.5 + rng() * 0.6)); if (!this.free(x, z, 0.5, true)) continue; const roomy = this.free(x, z, 4, true);
      this.tree(roomy ? [0, 2, 3, 0][Math.floor(rng() * 4)] : 1, x, z, rng, roomy ? 1 : 0.85);
    }
    const scatter = (n: number, near: number, far: number, use: (x: number, z: number) => void) => { for (let i = 0; i < n; i++) { const [x, z] = this.spot(from + rng() * (to - from), MEDIAN + (rng() < 0.5 ? -1 : 1) * (near + Math.pow(rng(), 1.4) * (far - near))); use(x, z); } };
    scatter(this.quiet ? 130 : this.towers ? 70 : 60, QUAY + 4, 150, (x, z) => { if (this.free(x, z, 2.6)) this.tree(Math.floor(rng() * 4), x, z, rng); });
    for (const f of here.g ?? []) this.planted(points(f, 0), 11, 0.55, rng);
    for (const f of here.f ?? []) this.planted(points(f, 0), 7.2, 0.85, rng);
    for (const f of here.s ?? []) this.planted(points(f, 0), 12, 0.5, rng);
    // Weeds, stones and builders' heaps on open earth near the line, where they can be made out.
    scatter(330, QUAY + 0.6, 62, (x, z) => { if (this.free(x, z, 0.4, true)) { const k = 0.7 + rng() * 1.1; this.add('tuft', x, 0, z, rng() * 6, k * 1.4, k, k * 1.4, STRAW[Math.floor(rng() * 4)]); } });
    scatter(5, QUAY + 4, 70, (x, z) => { if (this.free(x, z, 2)) this.add('rubble', x, 0, z, rng() * 6, 1, 1, 1, WHITE); });
    scatter(4, QUAY + 4, 60, (x, z) => { if (this.free(x, z, 1.5)) this.add('bricks', x, 0, z, rng() * 6, 1.3, 1.3, 1.3, WHITE); });
    if (index % 2 && !this.quiet) scatter(1, QUAY + 3, 28, (x, z) => { if (this.free(x, z, 2.5)) { frameAt(from, this.frame); this.add('hoarding', x, 0, z, Math.atan2(-this.frame.sin, -this.frame.cos), 1, 1, 1, WHITE); } });
  }
  /** Beyond what the map file holds: plain made-up houses and trees, so that the city does not simply stop. */
  private backdrop() {
    const { from, to, index } = this.block, rng = random(index * 577 + 41), f = emptyFrame(), clash = (x: number, z: number) => { for (let c = this.block.from - 1300; c < this.block.to + 1300; c += 60) { frameAt(c, f); if (Math.hypot(f.x - x, f.z - z) < 172) return true; } return false; };
    for (const side of [-1, 1]) for (let r = 192; r < 760; r += 30 + (r - 190) * 0.12) for (let c = from + rng() * 12; c < to; c += 20 + rng() * 18) {
      const [x, z] = this.spot(c, MEDIAN + side * (r + rng() * 10)); if (clash(x, z)) continue; const roll = rng();
      if (roll < (this.quiet ? 0.07 : 0.72)) { const yaw = Math.atan2(this.frame.sin, this.frame.cos) + (rng() - 0.5) * 0.3, w = 5 + rng() * (this.towers ? 9 : 5), d = 5 + rng() * 6, s = Math.sin(yaw), k = Math.cos(yaw); distant(this.walls, ([[-w, -d], [w, -d], [w, d], [-w, d]] as Point[]).map(([a, b]): Point => [x + a * k + b * s, z - a * s + b * k]), this.towers ? (rng() < 0.25 ? 9 + Math.floor(rng() * 18) : 4) : this.quiet ? 2 : 2 + Math.floor(rng() * 3.4), index * 131 + Math.round(r * 7 + c)); }
      else if (roll < 0.95) { const h = 7 + rng() * 5; this.add('yon', x, 0, z, rng() * 3, h * 1.05, h, h * 1.05, WHITE.clone().multiplyScalar(0.5 + rng() * 0.25)); }
    }
  }
  private planted(p: Point[], pitch: number, fill: number, rng: () => number) {
    const xs = p.map((q) => q[0]), zs = p.map((q) => q[1]);
    for (let x = Math.min(...xs) + pitch / 2; x < Math.max(...xs); x += pitch) for (let z = Math.min(...zs) + pitch / 2; z < Math.max(...zs); z += pitch) {
      if (rng() > fill) continue; const u = x + (rng() - 0.5) * pitch, v = z + (rng() - 0.5) * pitch; if (!inside(p, u, v) || Math.abs(this.sideways(u, v) - MEDIAN) < QUAY + 3 || !this.free(u, v, 1.6, true)) continue; this.tree([0, 0, 2, 3][Math.floor(rng() * 4)], u, v, rng, 0.8 + rng() * 0.25);
    }
  }
}
