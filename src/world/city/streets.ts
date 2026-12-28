import layout from '../../route/city.json';
import { stationAt } from '../layout';
import { emptyFrame, frameAt, hash, intersects, LANE, MEDIAN, MEDIAN_HALF, ROAD_HALF, route, type Span } from './frames';

/*
 * The road under the viaduct as its drivers see it: side streets from the map with the paths taken in and out of them,
 * traffic signals, zebra crossings and bus stops. India drives on the left, so each side of the road runs one way:
 * `way` is 1 with our train and -1 against it. `u` is distance along the road in the direction of travel, and `q` metres
 * outwards from the middle of the lane beside the median.
 */
export type Way = 1 | -1;
export const LANES = 3, KERB_LANE = (LANES - 1) * LANE;
/** Metres right of our track for a place `q` on the carriageway of `way`. */
export const rightOf = (way: Way, q: number) => MEDIAN - way * (MEDIAN_HALF + 0.25 + LANE / 2 + q);
const EDGE_Q = ROAD_HALF - MEDIAN_HALF - 0.25 - LANE / 2;

/** A path between road and side street, sampled every half metre. `u` and `q` say where it is on the road while it is near. */
export interface Track { x: Float32Array; z: Float32Array; hx: Float32Array; hz: Float32Array; u: Float32Array; q: Float32Array; length: number; /** How far along a vehicle's front may come before it must give way. */ hold: number }
export interface Mouth { u: number; c: number; way: Way; width: number; half: number; out: Track; into: Track; signal?: Signal }
/** Lights hold the main road at `stop`; `beat` shifts one junction's rhythm against the next. */
export interface Signal { u: number; c: number; way: Way; stop: number; beat: number }
export interface Street extends Span { mouths: Record<Way, Mouth[]>; signals: Record<Way, Signal[]>; /** Middle of each bus shelter. */ stops: Record<Way, number[]> }
export const STEP = 0.5;

type Mapped = { j?: number[][]; r?: number[][] };
type Dot = [number, number];
const mapped = layout.blocks as unknown as Record<string, Mapped>, openings = Object.values(mapped).flatMap((b) => b.j ?? []).map(([c, side, w]) => ({ c: c / 10, side, width: w / 10 }));
const lanes = Object.values(mapped).flatMap((b) => b.r ?? []).map((l) => { const p: Dot[] = []; for (let i = 1; i < l.length; i += 2) p.push([l[i] / 10, l[i + 1] / 10]); return p; });
const ends = new Map<string, Dot[][]>(), spotKey = (x: number, z: number) => `${Math.round(x / 3)}/${Math.round(z / 3)}`;
for (const l of lanes) for (const e of [l[0], l[l.length - 1]]) { const k = spotKey(...e), had = ends.get(k); if (had) had.push(l); else ends.set(k, [l]); }
const near = (x: number, z: number) => [-3, 0, 3].flatMap((a) => [-3, 0, 3].flatMap((b) => ends.get(spotKey(x + a, z + b)) ?? [])), far = (a: Dot, b: Dot) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The street that leaves the main road at `from`, followed for as far as the map and `most` allow. */
function follow(from: Dot, most: number): Dot[] {
  const path: Dot[] = [], used = new Set<Dot[]>(); let at = from, within = 2, length = 0;
  for (;;) {
    let best: Dot[] | undefined, miss = within; for (const l of near(...at)) { if (used.has(l)) continue; const d = Math.min(far(l[0], at), far(l[l.length - 1], at)); if (d < miss) { miss = d; best = l; } } if (!best) return path;
    used.add(best); const run = far(best[0], at) <= far(best[best.length - 1], at) ? best : [...best].reverse();
    for (const p of path.length ? run.slice(1) : run) { if (path.length) { const d = far(p, path[path.length - 1]); if (d < 0.05) continue; if (length + d > most) { const k = (most - length) / d, b = path[path.length - 1]; path.push([b[0] + (p[0] - b[0]) * k, b[1] + (p[1] - b[1]) * k]); return path; } length += d; } path.push(p); }
    at = path[path.length - 1]; within = 0.7;
  }
}
/** Moves a path sideways, to its left if `by` is positive. */
function beside(p: Dot[], by: number): Dot[] { return p.map((q, i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], l = far(a, b) || 1; return [q[0] + ((b[1] - a[1]) / l) * by, q[1] - ((b[0] - a[0]) / l) * by]; }); }
function resample(p: Dot[], step: number): Dot[] { const o: Dot[] = [p[0]]; let left = step; for (let i = 1; i < p.length; i++) { const l = far(p[i - 1], p[i]); while (left <= l) { const k = left / l; o.push([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k]); left += step; } left -= l; } return o; }
const bezier = (a: Dot, b: Dot, c: Dot, d: Dot): Dot[] => Array.from({ length: 25 }, (_, i) => { const t = i / 24, s = 1 - t, k = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t]; return [0, 1].map((n) => a[n] * k[0] + b[n] * k[1] + c[n] * k[2] + d[n] * k[3]) as Dot; });

function track(points: Dot[], c: number, way: Way, outwards: boolean): Track {
  const raw = resample(points, STEP), p = raw.map((_, i): Dot => { let x = 0, z = 0, n = 0; for (let k = -3; k <= 3; k++) { const m = raw[Math.max(0, Math.min(raw.length - 1, i + k * Math.min(1, i, raw.length - 1 - i)))]; x += m[0]; z += m[1]; n++; } return [x / n, z / n]; }), n = p.length, f = emptyFrame(), make = () => new Float32Array(n), t: Track = { x: make(), z: make(), hx: make(), hz: make(), u: make(), q: make(), length: (n - 1) * STEP, hold: 0 };
  p.forEach((d, i) => {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(n - 1, i + 1)], l = far(a, b) || 1; t.x[i] = d[0]; t.z[i] = d[1]; t.hx[i] = (b[0] - a[0]) / l; t.hz[i] = (b[1] - a[1]) / l;
    // Place on the road: along and across it, by the frame nearest the point.
    let at = c; for (let k = 0; k < 3; k++) { frameAt(at, f); at += (d[0] - f.x) * f.sin + (d[1] - f.z) * f.cos; } frameAt(at, f); t.u[i] = way * at; t.q[i] = -way * (-(d[0] - f.x) * f.cos + (d[1] - f.z) * f.sin - rightOf(way, 0));
  });
  if (!outwards) { t.hold = 0; for (let i = 0; i < n; i++) if (t.q[i] < EDGE_Q + 0.9) { t.hold = i * STEP; break; } }
  return t;
}

/** Zebra crossings are painted, and at the largest junctions signals stand, just short of these mouths. */
const MAJOR = 9, SIGNAL_GAP = 260;
export interface Crossing { c: number; side: number; /** Lower end of the stripes and the stop line. */ stripes: number; line: number }
const crossingAt = (c: number, side: number, half: number): Crossing => (side < 0 ? { c, side, stripes: c - half - 5.2, line: c - half - 6.4 } : { c, side, stripes: c + half + 2, line: c + half + 6 });
export const crossings: Crossing[] = [];

/** Metres from the middle of the main road, for a point somewhere near chainage `c`. */
function across(p: Dot, c: number) { let at = c; for (let k = 0; k < 4; k++) { frameAt(at, probe); at += (p[0] - probe.x) * probe.sin + (p[1] - probe.z) * probe.cos; } frameAt(at, probe); return -(p[0] - probe.x) * probe.cos + (p[1] - probe.z) * probe.sin - MEDIAN; }
const probe = emptyFrame();

function makeStreet(span: Span): Street {
  const s: Street = { ...span, mouths: { 1: [], [-1]: [] }, signals: { 1: [], [-1]: [] }, stops: { 1: [], [-1]: [] } }, f = emptyFrame();
  for (const way of [1, -1] as const) {
    const side = -way, all = openings.filter((o) => o.side === side && o.c > span.from + 14 && o.c < span.to - 14).sort((a, b) => a.c - b.c), merged: typeof all = [];
    for (const o of all) { const had = merged[merged.length - 1]; if (had && o.c - had.c < 13) { if (o.width > had.width) merged[merged.length - 1] = o; } else merged.push(o); }
    for (const o of merged) {
      frameAt(o.c, f); const r = MEDIAN + side * (ROAD_HALF - 0.4), street = follow([f.x - f.cos * r, f.z + f.sin * r], 110); if (street.length < 2) continue; let smooth = resample(street, 2);
      // Some streets bend round and meet the main road again: use them only up to there.
      const back = smooth.findIndex((p, i) => i > 6 && Math.abs(across(p, o.c)) < ROAD_HALF + 9); if (back > 0) smooth = smooth.slice(0, back - 2); if (smooth.length < 23) continue;
      const away: Dot = [smooth[4][0] - smooth[0][0], smooth[4][1] - smooth[0][1]], square = ((-away[0] * f.cos + away[1] * f.sin) * side) / Math.hypot(...away); if (square < 0.55) continue;
      const by = Math.min(o.width / 4, 1.65), at = (c: number, q: number): Dot => { frameAt(c, f); const k = rightOf(way, q); return [f.x - f.cos * k, f.z + f.sin * k]; }, along: Dot = [f.sin * way, f.cos * way], skip = 4, reach = 5.2;
      const leave = beside(smooth, by).slice(skip), L = far(leave[0], leave[1]), first = at(o.c - way * 10, KERB_LANE), away1: Dot = [(leave[1][0] - leave[0][0]) / L, (leave[1][1] - leave[0][1]) / L];
      const out = [...bezier(first, [first[0] + along[0] * reach, first[1] + along[1] * reach], [leave[0][0] - away1[0] * reach, leave[0][1] - away1[1] * reach], leave[0]), ...leave.slice(1)];
      const come = beside(smooth, -by).slice(skip).reverse(), a = come[come.length - 2], b = come[come.length - 1], M = far(a, b), last = at(o.c + way * 10, KERB_LANE), d: Dot = [(b[0] - a[0]) / M, (b[1] - a[1]) / M];
      const into = [...come.slice(0, -1), ...bezier(b, [b[0] + d[0] * reach, b[1] + d[1] * reach], [last[0] - along[0] * reach, last[1] - along[1] * reach], last)];
      s.mouths[way].push({ u: way * o.c, c: o.c, way, width: o.width, half: o.width / 2 + 1.6, out: track(out, o.c, way, true), into: track(into, o.c, way, false) });
    }
    s.mouths[way].sort((a, b) => a.u - b.u); let last = -Infinity;
    for (const o of merged) if (o.width >= MAJOR && stationAt(o.c) < 0) crossings.push(crossingAt(o.c, side, o.width / 2 + 1.6));
    for (const m of s.mouths[way]) { if (m.width < MAJOR || stationAt(m.c) >= 0 || m.u - last < SIGNAL_GAP) continue; last = m.u; const x = crossingAt(m.c, side, m.half); m.signal = { u: m.u, c: m.c, way, stop: way * (x.line + 0.2) - 0.6, beat: hash(Math.round(m.c)) }; s.signals[way].push(m.signal); }
    s.stops[way] = shelters(span.from, span.to, side).map((c) => way * c).sort((a, b) => a - b);
  }
  return s;
}
const open = (c: number, side: number, spare: number) => openings.some((o) => o.side === side && Math.abs(o.c - c) < o.width / 2 + 1.6 + spare);
/** Bus shelters beside the road, one every 360 m where there is room. */
export function shelters(from: number, to: number, side: number) { const o: number[] = []; for (let c = Math.ceil((from - 52) / 360) * 360 + 52; c < to; c += 360) if (c > from + 1 && c < to - 1 && !open(c, side, 5) && stationAt(c) < 0) o.push(c); return o; }

export const streets: Street[] = route.spans.viaduct.map(makeStreet);
export const crossingsIn = (from: number, to: number, side: number) => crossings.filter((x) => x.side === side && intersects({ from: x.stripes - 2, to: x.stripes + 6 }, from, to));

/** Ground swept by vehicles turning in and out, so that nothing is parked on it. */
const swept = new Set<string>(), cell = (x: number, z: number) => `${Math.floor(x / 2)}/${Math.floor(z / 2)}`;
for (const s of streets) for (const way of [1, -1] as const) for (const m of s.mouths[way]) if (m.width < 9) for (const t of [m.out, m.into]) for (let i = 0; i < t.x.length; i += 2) swept.add(cell(t.x[i], t.z[i]));
export const onTrack = (x: number, z: number) => { for (let a = -2; a <= 2; a += 2) for (let b = -2; b <= 2; b += 2) if (swept.has(cell(x + a, z + b))) return true; return false; };

/** What the drivers need of the road's shape. */
export const roadPlan = { lane: LANE, lanes: LANES, step: STEP, place(way: Way, u: number, q: number, out: { x: number; z: number; hx: number; hz: number }) { frameAt(way * u, held); const r = rightOf(way, q); out.x = held.x - held.cos * r; out.z = held.z + held.sin * r; out.hx = way * held.sin; out.hz = way * held.cos; } };
const held = emptyFrame();
/** Signals whose stop lines are on this stretch, on one side of the road. */
export const signalsIn = (from: number, to: number, side: number) => streets.flatMap((s) => s.signals[-side as Way]).filter((x) => x.way * x.stop > from && x.way * x.stop <= to);
