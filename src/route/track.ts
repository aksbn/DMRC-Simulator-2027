import alignment from './alignment.json';
import { LINE, STATIONS } from './yellowLine';

const pts = alignment.points as [number, number][];
const { step, startChainage } = alignment;
export const TRACK_START = startChainage;
export const TRACK_END = startChainage + (pts.length - 1) * step;

export interface TrackPoint { x: number; y: number; z: number }

/** World axes: x = east, y = up, z = south. The southbound train therefore heads towards +z. */
export function positionAt(c: number, out: TrackPoint = { x: 0, y: 0, z: 0 }): TrackPoint {
  const u = (c - startChainage) / step;
  const i = Math.max(1, Math.min(pts.length - 3, Math.floor(u)));
  const t = u - i;
  const cr = (k: 0 | 1) => {
    const [a, b, d, e] = [pts[i - 1][k], pts[i][k], pts[i + 1][k], pts[i + 2][k]];
    return b + 0.5 * t * (d - a + t * (2 * a - 5 * b + 4 * d - e + t * (3 * (b - d) + e - a)));
  };
  // Past either end, carry straight on rather than letting the cubic run away.
  if (t < 0 || t > 1) {
    const [p, q] = t < 0 ? [pts[0], pts[1]] : [pts[pts.length - 2], pts[pts.length - 1]];
    const w = t < 0 ? u : u - (pts.length - 2);
    out.x = p[0] + w * (q[0] - p[0]);
    out.z = -(p[1] + w * (q[1] - p[1]));
  } else {
    out.x = cr(0);
    out.z = -cr(1);
  }
  out.y = elevationAt(c);
  return out;
}

/** Bearing in the x–z plane: atan2(dx, dz). Zero means due south. */
export function headingAt(c: number): number {
  const a = positionAt(c - 2), b = positionAt(c + 2);
  return Math.atan2(b.x - a.x, b.z - a.z);
}

export function curvatureAt(c: number, span = 30): number {
  let d = headingAt(c + span / 2) - headingAt(c - span / 2);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d / span;
}

const ELEVATION_STEP = 2;
const elevations = (() => {
  // Level through each platform, with an eased climb or fall between them (ESTIMATED profile).
  const out = new Float32Array(Math.ceil((TRACK_END - TRACK_START) / ELEVATION_STEP) + 2);
  let next = 1;
  for (let i = 0; i < out.length; i++) {
    const c = TRACK_START + i * ELEVATION_STEP;
    while (next < STATIONS.length && c > STATIONS[next].chainage + 15) next++;
    const a = STATIONS[Math.min(next, STATIONS.length) - 1], b = STATIONS[Math.min(next, STATIONS.length - 1)];
    const from = a.chainage + 15, to = b.chainage - LINE.platformLength - 10;
    const t = a === b ? 1 : Math.max(0, Math.min(1, (c - from) / (to - from)));
    out[i] = -(a.depth + (0.5 - 0.5 * Math.cos(Math.PI * t)) * (b.depth - a.depth));
  }
  return out;
})();

/** Height of the rails above ground, metres. */
export function elevationAt(c: number): number {
  const u = Math.max(0, Math.min(elevations.length - 1.001, (c - TRACK_START) / ELEVATION_STEP));
  const i = Math.floor(u);
  return elevations[i] + (u - i) * (elevations[i + 1] - elevations[i]);
}

/** Viaduct on piers, open ramp between retaining walls, or bored tunnel. */
export type Structure = 'viaduct' | 'ramp' | 'tunnel';
export const VIADUCT_FROM = 4, TUNNEL_BELOW = -6.4;
export function structureAt(c: number): Structure {
  const e = elevationAt(c);
  return e >= VIADUCT_FROM ? 'viaduct' : e <= TUNNEL_BELOW ? 'tunnel' : 'ramp';
}

/** Rise over run; positive is uphill southbound. */
export const gradientAt = (c: number) => (elevationAt(c + 2) - elevationAt(c - 2)) / 4;

const limits: number[] = (() => {
  const raw = pts.map((_, i) => {
    const r = 1 / Math.max(1e-6, Math.abs(curvatureAt(startChainage + i * step, 60)));
    const v = 0.27 * Math.sqrt(r * LINE.cantTotal);
    return Math.min(LINE.maxSpeed, Math.floor(v / 5) * 5);
  });
  // Hold each restriction for at least 60 m either side so limits do not flicker.
  return raw.map((_, i) => Math.min(...raw.slice(Math.max(0, i - 6), i + 7)));
})();

/** Line speed in km/h. */
export function lineLimitAt(c: number): number {
  const i = Math.round((c - startChainage) / step);
  return limits[Math.max(0, Math.min(limits.length - 1, i))];
}
