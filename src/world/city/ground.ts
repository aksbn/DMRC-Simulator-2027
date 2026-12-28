import * as THREE from 'three';
import { climate, daylit } from '../daylight';
import { emptyFrame, FRAME_STEP, frameAt, MEDIAN, MEDIAN_HALF, ROAD_HALF, type Frame } from './frames';
import { LAYER_GLSL, layerUniforms } from './layers';

/** What a piece of ground is. The shader below mixes materials for each. */
export const KIND = { waste: 0, park: 1, forest: 2, yard: 3, scrub: 4, road: 5, lane: 6, walk: 7, lived: 8, paint: 9, black: 10 } as const;
export type Kind = (typeof KIND)[keyof typeof KIND];

/**
 * Horizontal land of every kind, in metres relative to the block's origin. Each vertex carries what it is, its place in the
 * stack (thin layers win over those beneath them however far away) and, on roads, metres along and across.
 */
export class Ground {
  private readonly positions: number[] = [];
  private readonly uvs: number[] = [];
  private readonly colours: number[] = [];
  private readonly about: number[] = [];
  private readonly indices: number[] = [];
  private readonly frame = emptyFrame();

  constructor(private readonly origin: Frame) {}

  private vertex(x: number, y: number, z: number, light: number, kind: Kind, order: number, along: number, across: number) {
    this.positions.push(x - this.origin.x, y, z - this.origin.z); this.uvs.push(x, z); this.colours.push(light, light, light); this.about.push(kind, order, along, across);
    return this.positions.length / 3 - 1;
  }

  /** A band following the line. `profile` lists metres right of the track and height. */
  strip(from: number, to: number, profile: readonly (readonly [number, number])[], kind: Kind, order: number, shade: (right: number) => number = openSky) {
    if (to <= from) return;
    const n = profile.length, rows = Math.max(1, Math.ceil((to - from) / FRAME_STEP)); let first = 0;
    for (let row = 0; row <= rows; row++) {
      const c = THREE.MathUtils.lerp(from, to, row / rows); frameAt(c, this.frame);
      for (let k = 0; k < n; k++) {
        const [right, y] = profile[k], v = this.vertex(this.frame.x - this.frame.cos * right, y, this.frame.z + this.frame.sin * right, shade(right), kind, order, c, right - MEDIAN);
        if (row === 0 && k === 0) first = v;
        if (row === 0 || k === 0) continue;
        const d = first + row * n + k - 1, a = d - n; this.indices.push(a, a + 1, d, a + 1, d + 1, d);
      }
    }
  }

  /** A lane along a line of world points, with square-cut corners mitred. `across` in the shader is metres in from the edge. */
  lane(points: readonly (readonly [number, number])[], width: number, y: number, kind: Kind, order: number) {
    let along = 0, before = -1;
    points.forEach(([x, z], i) => {
      const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], u = unit(x - a[0], z - a[1]), v = unit(b[0] - x, b[1] - z);
      const t = i === 0 ? v : i === points.length - 1 ? u : unit(u[0] + v[0], u[1] + v[1]), k = Math.min(1.6, 1 / Math.max(0.3, i ? t[0] * u[0] + t[1] * u[1] : 1)) * width / 2;
      if (i) along += Math.hypot(x - a[0], z - a[1]);
      const at = [-1, 0, 1].map((s) => this.vertex(x - t[1] * k * s, y, z + t[0] * k * s, 1, kind, order, along, s ? 0 : width / 2));
      if (before >= 0) for (const s of [0, 1]) this.indices.push(before + s, before + s + 1, at[0] + s, before + s + 1, at[0] + s + 1, at[0] + s);
      before = at[0];
    });
  }

  /** Any flat shape, given in world metres. */
  shape(points: readonly (readonly [number, number])[], y: number, kind: Kind, order: number) {
    const first = this.positions.length / 3, flat = points.map(([x, z]) => new THREE.Vector2(x, z));
    for (const [x, z] of points) this.vertex(x, y, z, 1, kind, order, 0, 9);
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(flat, [])) {
      const [p, q, r] = [flat[a], flat[b], flat[c]], up = (q.x - p.x) * (r.y - p.y) - (r.x - p.x) * (q.y - p.y) < 0;
      this.indices.push(first + a, first + (up ? b : c), first + (up ? c : b));
    }
  }

  geometry() {
    if (!this.indices.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3)); g.setAttribute('about', new THREE.Float32BufferAttribute(this.about, 4));
    g.setIndex(this.indices); g.computeVertexNormals();
    return g;
  }
}
export const openSky = () => 1;
/** Shade under the viaduct deck. */
export const roadShade = (r: number) => THREE.MathUtils.smoothstep(Math.abs(r - MEDIAN), 2.2, 7.5) * 0.64 + 0.32;
const unit = (x: number, z: number): [number, number] => { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; };

/** Everything lying flat: earth, grass, roads, footpaths and paint. */
export function groundMaterial(sheet = false) {
  const m = daylit({ hazeDistance: 1050, roughness: 0.95, ...(sheet ? { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 60 } : {}) }), light = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    light(s, r); Object.assign(s.uniforms, layerUniforms());
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 about; varying vec4 vAbout; varying vec2 vLand;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvAbout = about; vLand = uv; gl_Position.z -= about.y * 6e-7 * gl_Position.w;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vAbout; varying vec2 vLand; vec3 landDetail; float landPuddle;
      ${LAYER_GLSL}
      const float MIDDLE = ${MEDIAN_HALF.toFixed(2)}, EDGE = ${ROAD_HALF.toFixed(2)};`)
      .replace('#include <map_fragment>', `{
        vec2 p = vLand, dx = dFdx(p), dy = dFdy(p); int kind = int(vAbout.x + 0.5);
        float wide = cityCloud(p / 21.0), mid = cityCloud(p / 5.3 + 11.0), fine = cityNoise(p * 1.7), region = cityNoise(p / 47.0 + 5.0);
        int A = 0, B = 1; float w = smoothstep(0.42, 0.62, wide); vec3 tintA = vec3(1.0), tintB = vec3(1.0);
        landPuddle = smoothstep(0.60, 0.72, cityCloud(p / 7.7 + 31.0));
        if (kind == 0) { // dusty earth with dry grass, weeds and rubble
          float clearOf = smoothstep(0.0, 0.05, abs(region - 0.36)) * smoothstep(0.0, 0.05, abs(region - 0.66)); w *= clearOf;
          if (region < 0.36) { B = 3; w *= 0.8; } else if (region > 0.66) { B = 2; tintB = vec3(0.95, 1.0, 0.72); }
          tintA = vec3(0.74, 0.83, 0.98); }
        else if (kind == 1) { A = 2; B = 0; w = smoothstep(0.60, 0.74, mid) * 0.9; tintA = mix(vec3(0.72, 0.98, 0.50), vec3(1.05, 1.02, 0.62), wide); tintB = vec3(0.9); }
        else if (kind == 2) { A = 4; B = 1; w = smoothstep(0.5, 0.7, mid); tintA = vec3(0.85, 0.92, 0.68); }
        else if (kind == 3) { A = 5; B = 0; w = smoothstep(0.52, 0.64, mid) * 0.85; tintA = vec3(0.92, 0.9, 0.86); }
        else if (kind == 4) { A = 1; B = 2; w = smoothstep(0.40, 0.6, mid); tintA = vec3(1.0, 0.95, 0.8); tintB = vec3(0.95, 1.0, 0.7); }
        else if (kind == 5 || kind >= 9) { // the main road: patched, polished by tyres down each lane, dusty at the kerbs
          A = 6; B = 7; float across = abs(vAbout.w), lane = (across - MIDDLE - 0.25) / ${(3.35).toFixed(2)};
          vec2 slab = vec2(floor(lane * 1.0), floor(vAbout.z / 7.0 + cityHash(vec2(floor(lane), 3.0)) * 9.0)); float mended = step(0.90, cityHash(slab + 0.5));
          w = clamp(smoothstep(0.56, 0.66, wide) + mended, 0.0, 1.0); tintA = vec3(0.78); tintB = vec3(1.0 - 0.18 * mended);
          float track = exp(-pow((abs(fract(lane) - 0.5) - 0.24) / 0.10, 2.0)), oil = exp(-pow((fract(lane) - 0.5) / 0.09, 2.0));
          float worn = 1.0 - 0.20 * track * (0.6 + 0.6 * cityNoise(vec2(vAbout.z * 0.15, floor(lane)))) - 0.16 * oil * smoothstep(0.35, 0.7, cityNoise(vec2(vAbout.z * 0.4, lane)));
          float scar = cityNoise(vec2(vAbout.z * 0.9, across * 7.0)) * cityNoise(vec2(vAbout.z * 0.07, floor(across * 2.0))); worn -= 0.35 * smoothstep(0.62, 0.72, scar);
          tintA *= worn; tintB *= worn; landPuddle = max(landPuddle * 0.8, smoothstep(0.9, 0.2, EDGE - across) * smoothstep(0.35, 0.6, mid)); }
        else if (kind == 6) { A = 7; B = 0; float edge = vAbout.w; w = smoothstep(0.9, 0.0, edge + (mid - 0.5) * 1.8) + 0.55 * smoothstep(0.58, 0.72, wide); tintA = vec3(1.25); tintB = vec3(0.72, 0.80, 0.94); }
        else if (kind == 7) { A = 5; B = 3; w = smoothstep(0.62, 0.70, mid); tintA = mix(vec3(1.0, 0.86, 0.78), vec3(0.95), step(0.5, region)); tintB = vec3(0.95); }
        else { A = 0; B = 5; w = smoothstep(0.44, 0.56, wide); tintA = vec3(0.72, 0.80, 0.94); tintB = vec3(0.88); }
        w = clamp(w + (fine - 0.5) * 0.35 * step(0.001, w) * step(w, 0.999), 0.0, 1.0);
        vec3 da, db, a = cityLayer(A, p, dx, dy, mid, da) * tintA, b = cityLayer(B, p, dx, dy, fine, db) * tintB;
        landDetail = mix(da, db, w); vec3 land = mix(a, b, w);
        if (kind == 5) { float dust = smoothstep(1.1, 0.0, EDGE - abs(vAbout.w) + (mid - 0.5) * 1.4); land = mix(land, vec3(0.36, 0.30, 0.22) * (0.8 + 0.4 * fine), dust * 0.75); }
        if (kind >= 9) { float left = smoothstep(0.30, 0.52, cityCloud(p * 1.3) + 0.16); land = mix(land, kind == 9 ? vec3(0.66, 0.64, 0.58) : vec3(0.055), left * 0.92); }
        // Litter and leaves gather on open ground; from the train they are only specks.
        if (kind == 0 || kind == 8 || kind == 7) { vec2 cell = floor(p * 2.2); float bit = cityHash(cell + 0.3); vec2 q = fract(p * 2.2) - 0.2 - 0.6 * vec2(cityHash(cell + 4.0), cityHash(cell + 9.0));
          float seen = step(0.965, bit) * step(abs(q.x) + abs(q.y) * 1.6, 0.09 + 0.12 * fract(bit * 311.0)) * smoothstep(0.35, 0.1, length(dx) + length(dy)); land = mix(land, vec3(fract(bit * 971.0), fract(bit * 613.0), fract(bit * 277.0)) * 0.55 + 0.2, seen * 0.8); }
        land *= 0.86 + 0.28 * wide;
        diffuseColor.rgb *= land; }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec2 bump = (landDetail.xy * 2.0 - 1.0) * 0.8 * (1.0 - landPuddle * wet); normal = normalize(normal + (viewMatrix * vec4(bump.x, 0.0, -bump.y, 0.0)).xyz * step(0.5, dayUp)); }`)
      .replace('roughnessFactor = mix(roughnessFactor, 0.34, dayWet * 0.8);', `roughnessFactor = mix(clamp(landDetail.z, 0.55, 1.0), 0.34, dayWet * 0.8);
        landPuddle = smoothstep(0.15, 0.6, landPuddle) * dayWet; roughnessFactor = mix(roughnessFactor, 0.08, landPuddle); diffuseColor.rgb *= 1.0 - 0.5 * landPuddle; dayGloss = max(dayGloss, max(landPuddle, dayWet * (abs(vAbout.x - 5.0) < 1.5 ? 0.62 : 0.3)));`);
  };
  m.customProgramCacheKey = () => `city-ground-${sheet}`;
  return m;
}

/** The canal at Haiderpur and the ponds: slow brown-green water. */
export function waterMaterial(time: { value: number }) {
  const m = daylit({ color: '#4a5140', hazeDistance: 1050, roughness: 0.12 }), light = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    light(s, r); s.uniforms.flow = time; Object.assign(s.uniforms, { fogNow: climate.fog });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 about; varying vec2 vLand;').replace('#include <project_vertex>', '#include <project_vertex>\nvLand = uv; gl_Position.z -= about.y * 6e-7 * gl_Position.w;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vLand; uniform float flow;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec2 q = vLand, b = vec2(sin(q.x * 2.1 + q.y * 0.8 + flow * 1.1) + sin(q.x * 0.7 - q.y * 3.3 + flow * 0.8), cos(q.y * 2.6 - q.x * 0.6 + flow) + sin(q.x * 4.1 + q.y * 3.7 - flow * 1.4)) * 0.02; normal = normalize(normal + (viewMatrix * vec4(b.x, 0.0, b.y, 0.0)).xyz); }`)
      .replace('diffuseColor.rgb *= 1.0 - 0.48', 'dayGloss = 0.85; diffuseColor.rgb *= 1.0 - 0.1');
  };
  m.customProgramCacheKey = () => 'city-water';
  return m;
}
