import * as THREE from 'three';
import { headingAt, positionAt, type TrackPoint } from '../route/track';

/** Point in a track cross-section: metres right of the track centre, metres above rail level. */
export type ProfilePoint = readonly [right: number, up: number];

const p: TrackPoint = { x: 0, y: 0, z: 0 };

/** World position of a cross-section point at a chainage. */
export function trackToWorld(c: number, right: number, up: number, out = new THREE.Vector3()): THREE.Vector3 {
  positionAt(c, p);
  const h = headingAt(c);
  return out.set(p.x - Math.cos(h) * right, p.y + up, p.z + Math.sin(h) * right);
}

/** Rotation that turns a model facing -z to face along the track. */
export const trackYaw = (c: number) => headingAt(c) + Math.PI;

export interface SweepOptions {
  step?: number;
  /** Metres covered by one texture repeat, along the track and around the profile. */
  uv?: [along: number, around: number];
  /** Baked light, 0..1+, at a chainage and profile point. */
  shade?: (c: number, point: ProfilePoint) => number;
  /** Flip which side of the surface is visible. */
  flip?: boolean;
}

/** Extrudes a cross-section along the real track. Vertices are relative to `origin`. */
export function sweep(shape: readonly ProfilePoint[] | ((c: number) => readonly ProfilePoint[]), from: number, to: number, origin: THREE.Vector3, o: SweepOptions = {}) {
  const rows = Math.max(1, Math.round((to - from) / (o.step ?? 2.5)));
  const [ua, va] = o.uv ?? [1, 1];
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  // A function gives a cross-section that changes along the way; the number of points must not.
  const sectionAt = typeof shape === 'function' ? shape : () => shape;
  const profile = sectionAt(from);
  const around = [0];
  for (let i = 1; i < profile.length; i++) around.push(around[i - 1] + Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]));
  const w = new THREE.Vector3();
  for (let r = 0; r <= rows; r++) {
    const c = from + ((to - from) * r) / rows;
    sectionAt(c).forEach((q, i) => {
      trackToWorld(c, q[0], q[1], w).sub(origin);
      pos.push(w.x, w.y, w.z);
      uv.push(c / ua, around[i] / va);
      const k = o.shade ? o.shade(c, q) : 1;
      col.push(k, k, k);
    });
  }
  const n = profile.length;
  for (let r = 0; r < rows; r++) for (let i = 0; i < n - 1; i++) {
    const a = r * n + i, b = a + 1, d = a + n, e = d + 1;
    if (o.flip) idx.push(a, b, d, b, e, d); else idx.push(a, d, b, b, d, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
