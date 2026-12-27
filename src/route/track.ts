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

/** Level through each platform, with an eased climb or fall between them (ESTIMATED profile). */
export function elevationAt(c: number): number {
  const n = STATIONS.length;
  if (c <= STATIONS[0].chainage + 15) return -STATIONS[0].depth;
  for (let i = 1; i < n; i++) {
    const from = STATIONS[i - 1].chainage + 15, to = STATIONS[i].chainage - LINE.platformLength - 10;
    if (c < from) return -STATIONS[i - 1].depth;
    if (c <= to) {
      const t = (c - from) / (to - from);
      const e = 0.5 - 0.5 * Math.cos(Math.PI * t);
      return -(STATIONS[i - 1].depth + e * (STATIONS[i].depth - STATIONS[i - 1].depth));
    }
  }
  return -STATIONS[n - 1].depth;
}

/** Rise over run; positive is uphill southbound. */
export const gradientAt = (c: number) => (elevationAt(c + 1) - elevationAt(c - 1)) / 2;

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
