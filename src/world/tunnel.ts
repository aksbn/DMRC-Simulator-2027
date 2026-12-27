import * as THREE from 'three';
import { GAUGE, TUNNEL } from './layout';
import { MAT } from './materials';
import { sweep, trackToWorld, trackYaw, type ProfilePoint } from './sweep';

const { radius: R, centre: CY, floor: FLOOR, lampSpacing, lampAngle } = TUNNEL;

/** The bore, drawn clockwise from the left floor edge over the crown to the right. */
export const BORE: ProfilePoint[] = (() => {
  const low = Math.asin((FLOOR - CY) / R);
  const n = 28, from = Math.PI - low, to = low;
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / n;
    return [R * Math.cos(a), CY + R * Math.sin(a)] as const;
  });
})();

const lampAt: ProfilePoint = [-(R - 0.12) * Math.cos(lampAngle), CY + (R - 0.12) * Math.sin(lampAngle)];

/** Light reaching a point from the row of tunnel lamps. */
export function lampShade(c: number, [x, y]: ProfilePoint): number {
  const along = Math.abs(((c % lampSpacing) + lampSpacing * 1.5) % lampSpacing - lampSpacing / 2);
  const d2 = along * along + (x - lampAt[0]) ** 2 + (y - lampAt[1]) ** 2;
  return 0.16 + 1.5 / (1.1 + d2 * 0.42);
}

/** Slab, rails, sleepers and overhead conductor, shared by tunnels and stations. */
export function addTrack(g: THREE.Group, from: number, to: number, origin: THREE.Vector3, offset = 0, shade = lampShade) {
  const add = (pts: ProfilePoint[], m: THREE.Material, o = {}) =>
    g.add(new THREE.Mesh(sweep(pts.map(([x, y]) => [x + offset, y] as const), from, to, origin, { shade, ...o }), m));
  for (const side of [-1, 1]) {
    const x = (side * GAUGE) / 2;
    add([[x - 0.036, -0.15], [x - 0.036, 0], [x + 0.036, 0], [x + 0.036, -0.15]], MAT.rail);
  }
  add([[-0.05, 4.28], [-0.05, 4.4], [0.05, 4.4], [0.05, 4.28]], MAT.steel);

  const spacing = 0.75, first = Math.ceil(from / spacing), count = Math.max(0, Math.floor((to - 1e-6) / spacing) - first + 1);
  const pads = new THREE.InstancedMesh(new THREE.BoxGeometry(2.3, 0.1, 0.26), MAT.sleeper, count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < count; i++) {
    const c = (first + i) * spacing;
    pads.setMatrixAt(i, m.compose(trackToWorld(c, offset, -0.2).sub(origin), q.setFromAxisAngle(up, trackYaw(c)), one));
  }
  pads.computeBoundingSphere();
  g.add(pads);
}

export function buildTunnel(from: number, to: number): THREE.Group {
  const g = new THREE.Group();
  const origin = trackToWorld(from, 0, 0);
  g.position.copy(origin);
  const step = 1.5;
  g.add(new THREE.Mesh(sweep(BORE, from, to, origin, { step, uv: [1.5, 2.6], shade: lampShade }), MAT.lining));
  const half = BORE[BORE.length - 1][0];
  g.add(new THREE.Mesh(sweep([[-half, FLOOR], [half, FLOOR]], from, to, origin, { step, shade: lampShade }), MAT.slab));
  // Evacuation walkway on the left.
  const wx = -1.78, wy = 0.75;
  g.add(new THREE.Mesh(sweep([[-half - 0.55, wy], [wx, wy], [wx, FLOOR]], from, to, origin, { step, shade: lampShade }), MAT.slab));
  g.add(new THREE.Mesh(sweep([[-2.62, wy + 0.95], [-2.58, wy + 0.99], [-2.54, wy + 0.95]], from, to, origin, { step, shade: lampShade }), MAT.steel));
  addTrack(g, from, to, origin);

  const first = Math.ceil(from / lampSpacing);
  for (let c = first * lampSpacing; c < to; c += lampSpacing) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 1.2), MAT.lamp);
    lamp.position.copy(trackToWorld(c, lampAt[0], lampAt[1])).sub(origin);
    lamp.rotation.set(0, trackYaw(c), 0);
    g.add(lamp);
  }
  return g;
}
