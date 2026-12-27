import * as THREE from 'three';
import { STATIONS } from '../route/yellowLine';
import { PLATFORM, stationSpan, TUNNEL } from './layout';
import { MAT } from './materials';
import { sweep, trackToWorld, trackYaw, type ProfilePoint } from './sweep';
import { addTrack, BORE } from './tunnel';

const { height: H, edge: E, ceiling: C, trackBay } = PLATFORM;

function signTexture(name: string, hindi: string, accent: string) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#14171a'; g.fillRect(0, 0, 1024, 256);
  g.fillStyle = accent; g.fillRect(0, 232, 1024, 24);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '600 92px "Kohinoor Devanagari", "Noto Sans Devanagari", sans-serif'; g.fillText(hindi, 512, 70, 980);
  g.font = '600 84px "Helvetica Neue", Arial, sans-serif'; g.fillText(name, 512, 174, 980);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export function buildStation(index: number): THREE.Group {
  const s = STATIONS[index], { from, to } = stationSpan(s);
  const g = new THREE.Group(), origin = trackToWorld(from, 0, 0);
  g.position.copy(origin);
  const dir = s.doors === 'right' ? 1 : -1; // side the platform is on
  const island = s.platform === 'island';
  const width = island ? PLATFORM.islandWidth : PLATFORM.sideWidth;
  const far = E + width;
  const x = (v: number): number => v * dir;
  const lights = 0.85;
  const shade = () => lights;
  const add = (pts: ProfilePoint[], m: THREE.Material, uv: [number, number] = [1, 1]) =>
    g.add(new THREE.Mesh(sweep(pts.map(([a, b]) => [x(a), b] as const), from, to, origin, { step: 5, shade, uv }), m));

  // Platform, its edge and the safety line.
  add([[E, TUNNEL.floor], [E, H], ...(island ? [[far, H], [far, TUNNEL.floor]] as ProfilePoint[] : [[far, H]] as ProfilePoint[])], MAT.platform, [1.2, 1.2]);
  add([[E + 0.75, H + 0.006], [E + 1.15, H + 0.006]], MAT.yellow);

  // Second track: beyond an island, or on the opposite side from a side platform.
  const other = island ? far + E : -trackBay;
  addTrack(g, from, to, origin, 0, shade);
  addTrack(g, from, to, origin, x(other), shade);
  const nearWall = island ? -2.35 : other - 2.35, farWall = island ? other + 2.35 : far;
  add([[nearWall, TUNNEL.floor], [farWall, TUNNEL.floor]], MAT.slab);
  add([[nearWall, TUNNEL.floor], [nearWall, C]], MAT.wall);
  add([[farWall, TUNNEL.floor], [farWall, C]], MAT.wall);
  add([[nearWall, C], [farWall, C]], MAT.ceiling);
  for (const [w, k] of [[nearWall, 1], [farWall, -1]]) add([[w + 0.02 * k, 1.75], [w + 0.02 * k, 2.15]], MAT.yellow);

  // Ceiling light strips over the platform.
  for (const lx of [E + 1.6, far - 1.6]) for (let c = from + 3; c < to - 2; c += 4) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 2.6), MAT.lamp);
    l.position.copy(trackToWorld(c, x(lx), C - 0.04)).sub(origin); l.rotation.y = trackYaw(c); g.add(l);
  }

  const sign = new THREE.MeshBasicMaterial({ map: signTexture(s.name, s.hindi, s.accent) });
  const mid = island ? (E + far) / 2 : far - 1.8;
  for (let c = from + 8; c < to - 4; c += 12) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, C - H, 20), MAT.column);
    col.position.copy(trackToWorld(c, x(mid), (C + H) / 2)).sub(origin); g.add(col);
  }
  for (let c = from + 20; c < to - 4; c += 36) for (const turn of [0, Math.PI]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.8), sign);
    m.position.copy(trackToWorld(c + (turn ? 0.03 : -0.03), x(E + 2.6), 3.55)).sub(origin); m.rotation.y = trackYaw(c) + turn; g.add(m);
  }
  // Names on the wall across the track, read from the cab and the train.
  for (let c = from + 14; c < to; c += 24) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.9), sign);
    m.position.copy(trackToWorld(c, x(nearWall + 0.04), 2.85)).sub(origin); m.rotation.y = trackYaw(c) + (dir > 0 ? Math.PI / 2 : -Math.PI / 2); g.add(m);
  }

  // Stop marker board for the driver, on the side away from the platform.
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const k = c.getContext('2d')!; k.fillStyle = '#f2b705'; k.fillRect(0, 0, 128, 128); k.fillStyle = '#111';
  k.font = '700 92px Arial'; k.textAlign = 'center'; k.textBaseline = 'middle'; k.fillText('8', 64, 70);
  const mt = new THREE.CanvasTexture(c); mt.colorSpace = THREE.SRGBColorSpace;
  const marker = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.55), new THREE.MeshBasicMaterial({ map: mt }));
  marker.position.copy(trackToWorld(s.chainage + 3.5, x(-1.95), 2.2)).sub(origin); marker.rotation.y = trackYaw(s.chainage); g.add(marker);

  // End walls with an opening for each bore.
  for (const at of [from, to]) {
    const lo = Math.min(x(nearWall), x(farWall)), hi = Math.max(x(nearWall), x(farWall));
    const shape = new THREE.Shape([[lo - 0.5, TUNNEL.floor - 0.3], [hi + 0.5, TUNNEL.floor - 0.3], [hi + 0.5, C + 1], [lo - 0.5, C + 1]].map(([a, b]) => new THREE.Vector2(a, b)));
    for (const o of [0, x(other)]) shape.holes.push(new THREE.Path(BORE.map(([a, b]) => new THREE.Vector2(a + o, b))));
    const w = new THREE.Mesh(new THREE.ShapeGeometry(shape, 24), MAT.dark);
    w.position.copy(trackToWorld(at, 0, 0)).sub(origin); w.rotation.y = trackYaw(at);
    g.add(w);
  }
  return g;
}
