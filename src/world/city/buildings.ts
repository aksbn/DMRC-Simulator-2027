import * as THREE from 'three';
import { daylit } from '../daylight';
import { hash, random, type Frame } from './frames';
import { LAYER_GLSL, layerUniforms } from './layers';
import { BAY, FLOOR, type BayName, type PropName } from './parts';

export type Point = readonly [number, number];
/** Wall finishes understood by the shader. */
const STYLE = { plain: 0, windows: 1, glass: 2, brick: 3, roof: 4, brickWindows: 5 } as const;

export const inside = (p: readonly Point[], x: number, z: number) => {
  let hit = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) hit = !hit;
  return hit;
};
export const areaOf = (p: readonly Point[]) => Math.abs(p.reduce((s, [x, z], i) => { const [u, w] = p[(i + 1) % p.length]; return s + (x * w - u * z) / 2; }, 0));

/** Walls, parapets and roofs of a block as one mesh. */
export class Walls {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly looks: number[] = [];
  private readonly spans: number[] = [];
  private readonly colours: number[] = [];
  private readonly indices: number[] = [];
  constructor(private readonly origin: Frame) {}

  private vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, c: THREE.Color, style: number, bays: number, floors: number, light: number) {
    this.positions.push(x - this.origin.x, y, z - this.origin.z); this.normals.push(nx, ny, nz); this.uvs.push(u, v); this.looks.push(c.r, c.g, c.b, style); this.spans.push(bays, floors); this.colours.push(light, light, light);
    return this.positions.length / 3 - 1;
  }

  /** An upright wall from a to b, seen from its right. `seed` keeps neighbouring houses different. */
  wall(a: Point, b: Point, y0: number, y1: number, c: THREE.Color, style: number, bays: number, floors: number, seed: number, foot = 0.8) {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.05) return;
    const nx = dz / L, nz = -dx / L, u0 = Math.floor(seed * 40) * 8, i = this.vertex(a[0], y0, a[1], nx, 0, nz, u0, y0, c, style, bays / L, floors / Math.max(0.1, y1 - y0), foot);
    this.vertex(a[0], y1, a[1], nx, 0, nz, u0, y1, c, style, bays / L, floors / Math.max(0.1, y1 - y0), 1); this.vertex(b[0], y1, b[1], nx, 0, nz, u0 + L, y1, c, style, bays / L, floors / Math.max(0.1, y1 - y0), 1); this.vertex(b[0], y0, b[1], nx, 0, nz, u0 + L, y0, c, style, bays / L, floors / Math.max(0.1, y1 - y0), foot);
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  /** A flat top over any outline, or a slab edge between two outlines. */
  top(p: readonly Point[], y: number, c: THREE.Color, style: number = STYLE.roof) {
    const first = this.positions.length / 3; for (const [x, z] of p) this.vertex(x, y, z, 0, 1, 0, x, z, c, style, 0, 0, 1);
    for (const [a, b, d] of THREE.ShapeUtils.triangulateShape(p.map(([x, z]) => new THREE.Vector2(x, z)), [])) this.indices.push(first + a, first + d, first + b);
  }
  ledge(outer: readonly Point[], inner: readonly Point[], y: number, c: THREE.Color) {
    const n = outer.length, first = this.positions.length / 3; for (let i = 0; i < n; i++) { this.vertex(outer[i][0], y, outer[i][1], 0, 1, 0, outer[i][0], outer[i][1], c, STYLE.roof, 0, 0, 1); this.vertex(inner[i][0], y, inner[i][1], 0, 1, 0, inner[i][0], inner[i][1], c, STYLE.roof, 0, 0, 1); }
    for (let i = 0; i < n; i++) { const a = first + i * 2, b = first + ((i + 1) % n) * 2; this.indices.push(a, a + 1, b, b, a + 1, b + 1); }
  }
  /** A free-standing wall with a coping. */
  fence(a: Point, b: Point, h: number, c: THREE.Color, brick: boolean, seed: number) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.5) return; const nx = ((b[1] - a[1]) / L) * 0.12, nz = (-(b[0] - a[0]) / L) * 0.12, style = brick ? STYLE.brick : STYLE.plain;
    const p: Point[] = [[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]];
    p.forEach((q, i) => this.wall(q, p[(i + 1) % 4], 0, h, c, style, 1, 1, seed)); this.top(p, h, c, STYLE.roof);
  }

  geometry() {
    if (!this.indices.length) return;
    const g = new THREE.BufferGeometry(), put = (name: string, a: number[], n: number) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, n));
    put('position', this.positions, 3); put('normal', this.normals, 3); put('uv', this.uvs, 2); put('look', this.looks, 4); put('spans', this.spans, 2); put('color', this.colours, 3); g.setIndex(this.indices);
    return g;
  }
}

/** Plaster, brick and glass, stained by monsoons. Walls without modelled bays have their windows drawn here. */
export function wallMaterial() {
  const m = daylit({ hazeDistance: 1050, roughness: 0.93 }), light = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    light(s, r); Object.assign(s.uniforms, layerUniforms());
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 look; attribute vec2 spans; varying vec4 vLook; varying vec2 vSpans, vWall; varying vec3 vFace;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLook = look; vSpans = spans; vWall = uv; vFace = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vLook; varying vec2 vSpans, vWall; varying vec3 vFace; vec3 wallDetail; float wallGlass;\n${LAYER_GLSL}`)
      .replace('#include <map_fragment>', `{
        vec2 p = vWall, dx = dFdx(p), dy = dFdy(p); int style = int(vLook.a + 0.5); vec3 own = vLook.rgb, d, wall; wallGlass = 0.0;
        float wide = cityCloud(p / 6.3 + 3.0), fine = cityNoise(p * 1.3);
        if (style == 4) { // roofs: cement screed, darker where water stands, with mended patches
          wall = cityLayer(11, p, dx, dy, fine, d) * (0.72 + 0.5 * wide) * mix(vec3(1.0), own, 0.5); float pond = smoothstep(0.52, 0.66, cityCloud(p / 3.1 + 19.0)); wall *= 1.0 - 0.38 * pond;
          vec2 slab = abs(fract(p / 4.2) - 0.5); wall *= 1.0 - 0.25 * smoothstep(0.492, 0.498, max(slab.x, slab.y)); }
        else {
          bool brick = style == 3 || style == 5; vec3 d2, base = brick ? cityLayer(9, p, dx, dy, 0.0, d) * mix(vec3(1.35, 1.2, 1.1), own, 0.25) : cityLayer(10, p, dx, dy, fine, d) * 1.95 * mix(vec3(dot(own, vec3(0.33))) * vec3(1.04, 1.0, 0.93), own, 0.78);
          vec3 worn = cityLayer(8, p * 0.8, dx * 0.8, dy * 0.8, fine, d2) * mix(vec3(1.0), own, 0.55);
          // Rain runs down from every ledge and leaves black streaks; the foot of the wall is splashed with mud.
          float drip = cityNoise(vec2(p.x * 2.3, p.y * 0.16)) * cityNoise(vec2(p.x * 7.0, p.y * 0.25 + 9.0)), below = fract(p.y * max(vSpans.y, 0.02));
          float stain = smoothstep(0.30, 0.62, drip) * (0.35 + 0.65 * below); wall = mix(base, worn, clamp(smoothstep(0.55, 0.75, wide) * 0.8 + stain * 0.5, 0.0, 1.0)); wall *= 1.0 - 0.42 * stain;
          wall *= mix(0.62, 1.0, smoothstep(0.0, 1.1, p.y + fine * 0.5));
          if (style != 0 && style != 3) {
            vec2 bays = vec2((p.x - floor(p.x / 8.0) * 0.0) * vSpans.x, p.y * vSpans.y), cell = fract(bays), id = floor(bays); float aa = clamp(max(length(dx), length(dy)) * 0.4, 0.004, 0.3), who = cityHash(id + floor(own.rg * 97.0));
            vec4 hole = style == 2 ? vec4(0.03, 0.97, 0.24, 1.0) : mix(vec4(0.24, 0.76, 0.30, 0.75), vec4(0.14, 0.62, 0.02, 0.76), step(0.72, who));
            float pane = smoothstep(hole.x - aa, hole.x + aa, cell.x) * smoothstep(hole.y + aa, hole.y - aa, cell.x) * smoothstep(hole.z - aa, hole.z + aa, cell.y) * smoothstep(hole.w + aa, hole.w - aa, cell.y);
            // Set back: the top and one side of each opening lie in shadow, and a sunshade throws more below it.
            float set = 1.0 - 0.75 * smoothstep(hole.w - 0.13, hole.w - 0.02, cell.y), bar = style == 2 ? step(0.965, fract(cell.x * 3.0)) : step(0.94, fract(cell.x * 8.0)) * 0.7;
            vec3 room = mix(vec3(0.045, 0.055, 0.06), mix(vec3(0.20, 0.18, 0.15), mix(vec3(0.13, 0.07, 0.05), vec3(0.06, 0.09, 0.12), fract(who * 5.0)), fract(who * 3.0)), step(0.5, fract(who * 9.0)) * 0.6); if (style == 2) room = mix(vec3(0.05, 0.085, 0.10), vec3(0.11, 0.15, 0.17), fract(who * 5.0));
            wall *= 1.0 - 0.45 * smoothstep(hole.w + 0.035, hole.w, cell.y) * smoothstep(hole.w - 0.1, hole.w, cell.y) * step(hole.x - 0.05, cell.x) * step(cell.x, hole.y + 0.05);
            wall *= 1.0 - 0.3 * smoothstep(0.03, 0.0, cell.y) * float(style != 2); wall = mix(wall, mix(room * set, vec3(0.22), bar), pane); wallGlass = pane * (1.0 - bar);
            float lit = step(style == 2 ? 0.55 : 0.62, fract(who * 57.0)) * pane * smoothstep(0.35, 0.9, night);
            totalEmissiveRadiance += lit * mix(vec3(1.0, 0.62, 0.28), vec3(0.78, 0.9, 1.0), step(style == 2 ? 0.3 : 0.7, fract(who * 23.0))) * (0.25 + 0.5 * fract(who * 41.0)) * (0.5 + 0.5 * cell.y);
          } }
        wallDetail = d; diffuseColor.rgb *= wall; }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec2 b = (wallDetail.xy * 2.0 - 1.0) * 0.7 * (1.0 - wallGlass); vec3 along = vFace.y > 0.5 ? vec3(1.0, 0.0, 0.0) : vec3(-vFace.z, 0.0, vFace.x), up = vFace.y > 0.5 ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0); normal = normalize(normal + (viewMatrix * vec4(along * b.x + up * b.y, 0.0)).xyz); }`)
      .replace('float dayUp', 'roughnessFactor = mix(0.93, 0.12, wallGlass);\n        float dayUp');
  };
  m.customProgramCacheKey = () => 'city-wall';
  return m;
}

const PAINTS = ['#d9cbb0', '#e3dccb', '#d8c391', '#cfa98a', '#c9b7a4', '#c6c8b0', '#d7a58c', '#bfb8ac', '#e6d3a7', '#c4b0b0', '#b9bdb8', '#d2c5b8', '#c98f6b', '#e8e2d6'].map((c) => new THREE.Color(c));
const OFFICE = ['#c9c5ba', '#b4b0a6', '#d7d2c6', '#a8786a', '#9fa5a5'].map((c) => new THREE.Color(c));
const GREY = new THREE.Color('#c4bcad'), WHITE = new THREE.Color('#ffffff');

/** A plain far-off house: four windowed walls and a roof. */
export function distant(walls: Walls, p: Point[], floors: number, seed: number) {
  const c = PAINTS[Math.floor(hash(seed) * PAINTS.length)], h = floors * FLOOR + 0.8, style = hash(seed + 1) < 0.18 ? STYLE.brickWindows : floors > 7 && hash(seed + 2) < 0.4 ? STYLE.glass : STYLE.windows;
  p.forEach((q, i) => { const b = p[(i + 1) % 4], L = Math.hypot(b[0] - q[0], b[1] - q[1]); walls.wall(q, b, 0, h, c, style, Math.max(1, Math.round(L / BAY)), floors, hash(seed + i), 0.7); }); walls.top(p, h, WHITE);
}

/** Where a block collects its repeated parts. */
export interface Put { (name: BayName | PropName, x: number, y: number, z: number, yaw: number, sx?: number, sy?: number, sz?: number, tint?: THREE.Color): void }
export interface House { p: Point[]; levels: number; kind: number; seed: number; /** Metres from the line. */ away: number; toLine: Point; towers: boolean; quiet: boolean }

/** Puts up one building: walls on its real outline, modelled bays facing the line, and a lived-in roof. */
export function build(h: House, walls: Walls, put: Put, neighbours: readonly House[]) {
  const { p, kind } = h, rng = random(h.seed), area = areaOf(p), n = p.length;
  if (area < 9) return;
  const cx = p.reduce((s, q) => s + q[0], 0) / n, cz = p.reduce((s, q) => s + q[1], 0) / n;
  const large = area > 1400, office = (h.towers && (kind === 1 || large) && rng() < 0.7) || (kind === 1 && area > 700);
  const floors = h.levels || (area < 45 ? 1 : kind === 3 ? 1 : kind === 4 ? 2 + Math.floor(rng() * 2) : h.towers && area > 380 ? 5 + Math.floor(rng() * rng() * 16) : h.quiet ? 1 + Math.floor(rng() * 2.6) : large ? 3 + Math.floor(rng() * 3) : 3 + Math.floor(rng() * 2.4));
  const high = kind === 3 && large ? 7 : floors * FLOOR, lip = area < 45 ? 0.12 : 0.95, brick = !office && rng() < 0.16;
  const paint = (office ? OFFICE : PAINTS)[Math.floor(rng() * (office ? OFFICE : PAINTS).length)].clone().multiplyScalar(0.82 + rng() * 0.2);
  // Moved outline for the inside of the parapet.
  const inner = p.map((q, i): Point => { const a = p[(i + n - 1) % n], b = p[(i + 1) % n], u = Math.hypot(q[0] - a[0], q[1] - a[1]) || 1, v = Math.hypot(b[0] - q[0], b[1] - q[1]) || 1, nx = (q[1] - a[1]) / u + (b[1] - q[1]) / v, nz = -(q[0] - a[0]) / u - (b[0] - q[0]) / v, l = Math.hypot(nx, nz) || 1, k = 0.17 / Math.max(0.5, l / 2); return [q[0] - (nx / l) * k, q[1] - (nz / l) * k]; });
  const near = h.away < 78 && kind !== 3, commercial = kind === 1 || (h.away < 34 && !h.quiet);
  // One arrangement of bays for the whole front, as real houses have.
  const plan = [0, 1, 2, 3, 4, 5].map((): BayName => { const t = rng(); return office ? 'office' : t < 0.3 ? 'window' : t < 0.55 ? 'balcony' : t < 0.72 ? 'cooled' : t < 0.86 ? 'closedBalcony' : 'stairs'; });
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.1) continue;
    const nx = dz / L, nz = -dx / L, mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, facing = nx * h.toLine[0] + nz * h.toLine[1], bays = Math.max(1, Math.round(L / BAY)), blind = L < 2.4 || neighbours.some((o) => o !== h && Math.abs(o.p[0][0] - mx) + Math.abs(o.p[0][1] - mz) < 160 && inside(o.p, mx + nx * 1.4, mz + nz * 1.4));
    const modelled = near && !blind && facing > -0.3 && floors < 24;
    const style = blind || modelled ? (brick ? STYLE.brick : STYLE.plain) : kind === 3 ? STYLE.plain : office ? STYLE.glass : brick ? STYLE.brickWindows : STYLE.windows;
    walls.wall(a, b, 0, high, paint, style, bays, kind === 3 ? 1 : floors, hash(h.seed + i), 0.72); walls.wall(a, b, high, high + lip, paint, brick ? STYLE.brick : STYLE.plain, 1, 1, hash(h.seed + i + 7), 1);
    if (lip > 0.5) walls.wall(inner[(i + 1) % n], inner[i], high, high + lip, GREY, STYLE.plain, 1, 1, hash(h.seed + i + 9), 0.8);
    if (!modelled) continue;
    const yaw = Math.atan2(nx, nz), step = L / bays;
    for (let k = 0; k < bays; k++) for (let f = 0; f < floors; f++) {
      const x = a[0] + (dx * (k + 0.5)) / bays, z = a[1] + (dz * (k + 0.5)) / bays; let bay = plan[(k + i) % 6];
      if (f === 0 && !office) bay = commercial && facing > 0.5 ? (hash(h.seed + k * 5 + i) < 0.55 ? 'shop' : 'shutter') : bay === 'balcony' || bay === 'closedBalcony' ? (h.quiet ? 'window' : 'parking') : bay;
      if ((bay === 'balcony' || bay === 'closedBalcony') && facing < -0.05) bay = 'window';
      if (bay === 'window' && hash(h.seed + k * 31 + f * 17 + i) < 0.28) bay = 'cooled';
      put(bay, x, f * FLOOR, z, yaw, step / BAY, 1, 1, brick && !office ? GREY : paint);
    }
  }
  walls.top(inner, lip > 0.5 ? high + 0.02 : high + lip, WHITE); if (lip > 0.5) walls.ledge(p, inner, high + lip, paint);
  if (area < 45 || h.away > 150) return;
  // Longest side sets the direction of what stands on the roof.
  let best = 0, yaw = 0; for (let i = 0; i < n; i++) { const b = p[(i + 1) % n], L = Math.hypot(b[0] - p[i][0], b[1] - p[i][1]); if (L > best) { best = L; yaw = Math.atan2((b[1] - p[i][1]) / L, -(b[0] - p[i][0]) / L); } }
  const roof = high + 0.02, spots: Point[] = [], place = (name: PropName, r: number, k = 1, turn = 0) => {
    for (let t = 0; t < 7; t++) { const i = Math.floor(rng() * n), u = Math.sqrt(rng()) * 0.8, x = cx + (p[i][0] - cx) * u, z = cz + (p[i][1] - cz) * u;
      if (!inside(p, x, z) || p.some((q, j) => { const b = p[(j + 1) % n], dx = b[0] - q[0], dz = b[1] - q[1], l = Math.hypot(dx, dz) || 1; return Math.abs((x - q[0]) * dz - (z - q[1]) * dx) / l < r + 0.3 && (x - q[0]) * dx + (z - q[1]) * dz > -r && (x - b[0]) * dx + (z - b[1]) * dz < r; }) || spots.some((q) => Math.hypot(q[0] - x, q[1] - z) < r + 1.6)) continue;
      spots.push([x, z]); put(name, x, roof, z, yaw + turn, k, k, k, paint); return; }
  };
  if (kind !== 3) { place('hut', 1.7); place(rng() < 0.5 ? 'tank' : 'tanks', 1.2); if (area > 160) place('tank', 1); if (rng() < 0.6) place('washing', 1.6); if (rng() < 0.75) place('dish', 0.5, 1, rng() * 0.8); if (rng() < 0.4) place('heater', 1); if (rng() < 0.3) place('dish', 0.5, 1, rng()); if (rng() < 0.05 && floors > 2) place('mast', 1); }
}
