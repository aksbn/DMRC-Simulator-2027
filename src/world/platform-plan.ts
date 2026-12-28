import { STATIONS, TRAIN } from '../route/yellowLine';
import { PLATFORM, stationSpan, VIADUCT } from './layout';

/*
 * Where everything stands on each platform. The station builders draw from these numbers and the passengers walk by them,
 * so people and scenery always agree. Places are metres along the line (`c`) and metres from the centre of the track the
 * platform serves, measured towards the platform (`a`).
 */
const { height: H, edge: E, sideWidth, islandWidth } = PLATFORM;

/** Straight stairs down to the hall below an elevated station. */
export const DOWN_STAIR = (() => {
  const treads = 39, rise = 0.168, run = 0.285, length = treads * run;
  return { treads, rise, run, length, half: 1.04, accessHalf: length / 2 + 1.1, drop: treads * rise, hallHalf: 33, /** Depth of the closed lobby at the hall's far end, through which people leave the building. */ lobby: 3.2, /** Middle of the stairs, metres in from the platform's outer edge. */ inset: 1.55 };
})();
/** Stairs and an escalator side by side, up from an underground platform. Offsets are metres right of the middle. */
export const UP_STAIR = { halfLength: 8.2, halfWidth: 1.9, steps: 30, rise: 0.17, run: 0.36, foot: 5.9, stairs: { x: -0.8, width: 1.48 }, escalator: { x: 0.78, width: 1.02 }, passage: 3.75 } as const;

const every = (from: number, to: number, pitch: number, phase = 0) => { const o: number[] = []; for (let i = Math.ceil((from - phase) / pitch - 1e-9); i < Math.ceil((to - phase) / pitch - 1e-9); i++) o.push(i * pitch + phase); return o; };
const from = (start: number, end: number, pitch: number) => { const o: number[] = []; for (let c = start; c < end; c += pitch) o.push(c); return o; };

/** A thing on the platform that people walk round: a box, or a round one with `c` and `a` at its middle. */
export type Obstacle = { c0: number; c1: number; a0: number; a1: number };
export interface Seat { c: number; a: number; /** Way the sitter faces along `a`: towards higher `a` if 1. */ face: number }
/** A route on or off the platform: chainage, distance from the track and height above the platform. The last point is out of sight. */
export interface Way { points: readonly (readonly [c: number, a: number, y: number])[]; half: number }

export interface PlatformPlan {
  station: number;
  /** The platform for the other track, where the two are separate. */
  far: boolean;
  from: number; to: number;
  /** Platform edges beside a track. `way` is 1 where our southbound trains stop; `out` points from the platform to the rails. */
  edges: { a: number; out: 1 | -1; way: 1 | -1 }[];
  /** Outer limits of the floor. */
  low: number; high: number;
  columns: number[]; columnAt: number; columnRadius: number;
  benches: number[]; seats: Seat[];
  obstacles: Obstacle[];
  ways: Way[];
}

const accessMiddle = (a: number, b: number) => (Math.floor((a + b) / 2 / VIADUCT.pierSpacing) + 0.5) * VIADUCT.pierSpacing;
const plans = new Map<string, PlatformPlan>();

export function platformPlan(station: number, far = false): PlatformPlan {
  const s = STATIONS[station], island = s.platform === 'island';
  if (island) far = false; // one platform serves both tracks
  const key = `${station}${far}`, had = plans.get(key); if (had) return had;
  const span = stationSpan(s), width = island ? islandWidth : sideWidth, outer = E + width, dir = s.doors === 'right' ? 1 : -1, mid = E + width / 2;
  const edges: PlatformPlan['edges'] = [{ a: E, out: -1, way: far ? -1 : 1 }]; if (island) edges.push({ a: outer, out: 1, way: -1 });
  const p: PlatformPlan = { station, far, from: span.from, to: span.to, edges, low: E, high: island ? outer : outer - 0.24, columns: [], columnAt: mid, columnRadius: 0.44, benches: [], seats: [], obstacles: [], ways: [] };
  const benchSeats = (c: number, a: number, face: number) => { for (const k of [-0.6, 0, 0.6]) p.seats.push({ c: c + k, a, face }); };
  const box = (c: number, a: number, dc: number, da: number) => p.obstacles.push({ c0: c - dc, c1: c + dc, a0: a - da, a1: a + da });

  if (s.elevated) {
    const at = accessMiddle(span.from, span.to), { accessHalf, half, length, drop, hallHalf, lobby, inset } = DOWN_STAIR, stairs = island ? mid : outer - inset;
    const clear = (c: number, m: number) => c < at - accessHalf - m || c > at + accessHalf + m;
    p.columnAt = island ? mid : outer - 1.0; p.columnRadius = 0.26;
    p.columns = every(span.from + 4, span.to - 3, 12).filter((c) => clear(c, 1.35));
    p.benches = every(span.from + 8, span.to - 7, 24, 5).filter((c) => clear(c, 2.5));
    const rows = island ? [E + islandWidth / 2 - 0.41, outer - islandWidth / 2 + 0.41] : [E + sideWidth - 1.0];
    for (const [i, a] of rows.entries()) { for (const c of p.benches) { box(c, a + (i ? -0.1 : 0.1), 1.0, 0.34); benchSeats(c, a, i ? 1 : -1); } for (const c of every(span.from + 8, span.to - 7, 24, 8).filter((c) => clear(c, 1.2))) box(c, a + (i ? -0.16 : 0.16), 0.25, 0.25); }
    p.obstacles.push({ c0: at - accessHalf - 0.05, c1: at + accessHalf, a0: stairs - half - 0.06, a1: stairs + half + 0.06 });
    p.ways.push({ half: half - 0.32, points: [[at + accessHalf + 0.75, stairs, 0], [at + length / 2, stairs, 0], [at - length / 2, stairs, -drop], [at - hallHalf + lobby - 1.3, stairs, -drop], [at - hallHalf + lobby - 1.6, stairs - 2.6, -drop]] });
  } else {
    const at = (span.from + span.to) / 2, u = UP_STAIR, along = (offset: number, pitch: number) => from(span.from + offset, span.to - 5, pitch), clear = (c: number, m: number) => c < at - u.halfLength - m || c > at + u.halfLength + m;
    p.columns = along(8, 12).filter((c) => clear(c, 1)); p.benches = along(14, 24).filter((c) => clear(c, 2.1));
    for (const c of p.benches) { box(c, mid, 0.95, island ? 0.62 : 0.6); benchSeats(c, mid + 0.32, 1); if (island) benchSeats(c, mid - 0.32, -1); box(c + 2.25, mid, 0.25, 0.25); }
    p.obstacles.push({ c0: at - u.foot - 0.95, c1: at + u.halfLength + 0.1, a0: mid - 1.72, a1: mid + 1.72 });
    // The stairs are built the same way round on both platforms, so their offset changes sign with the side.
    const turn = far ? -dir : dir, up = u.steps * u.rise, top = u.steps * u.run - u.foot;
    for (const { x, width: w } of [u.stairs, u.escalator]) { const a = mid + turn * x; p.ways.push({ half: w / 2 - 0.3, points: [[at - u.foot - 1.55, a, 0], [at - u.foot, a, 0], [at + top, a, up], [at + u.halfLength + 1, mid, up], [at + u.halfLength + u.passage - 0.5, mid, up]] }); }
  }
  for (const c of p.columns) box(c, p.columnAt, p.columnRadius, p.columnRadius);
  plans.set(key, p); return p;
}

/** Trains stop with their fronts here: ours, then those on the other track. */
export const stopAt = (station: number, way: 1 | -1) => (way > 0 ? STATIONS[station].chainage : STATIONS[station].chainage - TRAIN.length - 0.5);
export const FLOOR_HEIGHT = H;
