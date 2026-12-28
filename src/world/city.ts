import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { elevationAt, TRACK_END, TRACK_START } from '../route/track';
import { StreetBlock, type Batch } from './city/block';
import { wallMaterial } from './city/buildings';
import { BLOCK, emptyFrame, FRAME_STEP, frameAt, hash, intersects, LANE, lightAttribute, MEDIAN, MEDIAN_HALF, mod, PAINT_Y, ROAD_Y, route, TROUGH_LEFT, TROUGH_RIGHT, type Block } from './city/frames';
import { groundMaterial, waterMaterial } from './city/ground';
import { buildParts, partsMaterial } from './city/parts';
import { leafMaterial, shrubModel, SPECIES, treeModel, tuftMaterial, tuftModel } from './city/trees';
import { climate, daylit } from './daylight';
import { GlowPoints, Pools } from './glows';
import { texture } from './textures';

const AHEAD = 700, BEHIND = 300, TRAFFIC_RADIUS = 300;
const HORIZON = 1400;
const WHITE = new THREE.Color('#ffffff');

const ready = (map: THREE.Texture) => ({ get value() { return map.image ? 1 : 0; } });

function groundGeometry() {
  const points: THREE.Vector2[] = [];
  const holes: THREE.Vector2[][] = [];
  const bounds = new THREE.Box2();
  const f = emptyFrame();
  for (let c = TRACK_START; c < TRACK_END + BLOCK; c += BLOCK) {
    frameAt(c, f);
    bounds.expandByPoint(new THREE.Vector2(f.x, f.z));
  }
  bounds.expandByScalar(2600);
  const { min, max } = bounds;
  points.push(min, new THREE.Vector2(max.x, min.y), max, new THREE.Vector2(min.x, max.y));

  for (const ramp of route.spans.ramp) {
    const descending = elevationAt(ramp.from) > elevationAt(ramp.to);
    let lo = ramp.from, hi = ramp.to;
    for (let i = 0; i < 20; i++) {
      const m = (lo + hi) / 2;
      if ((elevationAt(m) > 0.3) === descending) lo = m;
      else hi = m;
    }
    const from = descending ? (lo + hi) / 2 : ramp.from;
    const to = descending ? ramp.to : (lo + hi) / 2;
    const left: THREE.Vector2[] = [], right: THREE.Vector2[] = [];
    // Sample at the same chainages as the bank edges, including the block boundaries.
    for (let c = from; ; c = Math.min(to, (Math.floor(c / FRAME_STEP) + 1) * FRAME_STEP)) {
      frameAt(c, f);
      left.push(new THREE.Vector2(f.x - f.cos * TROUGH_LEFT, f.z + f.sin * TROUGH_LEFT));
      right.push(new THREE.Vector2(f.x - f.cos * TROUGH_RIGHT, f.z + f.sin * TROUGH_RIGHT));
      if (c >= to) break;
    }
    holes.push(left.concat(right.reverse()));
  }

  const indices = THREE.ShapeUtils.triangulateShape(points, holes);
  const vertices = points.concat(...holes);
  const positions: number[] = [], uvs: number[] = [];
  for (const v of vertices) {
    positions.push(v.x, 0, v.y);
    uvs.push(v.x / 18, v.y / 18);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  // Earcut's counter-clockwise x/z faces point down in Three's x/y/z coordinates.
  g.setIndex(indices.flatMap(([a, b, c]) => [a, c, b]));
  g.computeVertexNormals();
  // The one material for all flat land wants world metres and what each part is: here, waste ground.
  const land = g.getAttribute('uv'), at = g.getAttribute('position'); for (let i = 0; i < land.count; i++) land.setXY(i, at.getX(i), at.getZ(i));
  g.setAttribute('about', new THREE.BufferAttribute(new Float32Array(land.count * 4), 4));
  return lightAttribute(g);
}

function treeMaterial(species: string, shape: number) {
  const map = texture(`tree-${species}`, { repeat: false });
  const mat = daylit({ map, hazeDistance: 980, side: THREE.DoubleSide, alphaTest: 0.4 });
  const light = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    light(shader, renderer);
    shader.uniforms.cityTreeReady = ready(map);
    shader.uniforms.cityTreeShape = { value: shape };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `
        #include <common>
        uniform float cityTreeReady, cityTreeShape;
        float crown(vec2 p, vec2 center, vec2 scale) { return 1.0 - length((p - center) / scale); }
      `)
      .replace('#include <map_fragment>', `
        vec2 p = vMapUv;
        float narrow = step(0.5, cityTreeShape) * (1.0 - step(1.5, cityTreeShape));
        float wide = step(1.5, cityTreeShape);
        float y = mix(0.67, 0.59, narrow);
        float d = crown(p, vec2(0.5, y), vec2(0.41, mix(0.30 - wide * 0.065, 0.41, narrow)));
        d = max(d, crown(p, vec2(0.28, y - 0.045), vec2(0.25, 0.23)));
        d = max(d, crown(p, vec2(0.72, y + 0.02), vec2(0.24, 0.22)));
        vec2 cell = floor(p * vec2(68.0, 62.0));
        float noise = fract(sin(dot(cell, vec2(71.37, 57.13))) * 17996.96);
        float leaves = step(0.0, d + (noise - 0.57) * 0.33);
        float trunk = step(abs(p.x - 0.5 - 0.035 * p.y), 0.035 - p.y * 0.036) * step(p.y, y);
        vec3 leaf = mix(vec3(0.065, 0.094, 0.022), vec3(0.21, 0.29, 0.075), clamp(noise * 0.63 + p.y * 0.41, 0.0, 1.0));
        vec4 fallback = vec4(mix(vec3(0.12, 0.086, 0.052), leaf, leaves), max(leaves, trunk));
        diffuseColor *= mix(fallback, texture2D(map, p), cityTreeReady);
      `);
  };
  mat.customProgramCacheKey = () => 'city-tree';
  return mat;
}

function treeGeometry() {
  const a = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const b = a.clone().rotateY(Math.PI / 2);
  const g = mergeGeometries([a, b])!;
  a.dispose();
  b.dispose();
  return lightAttribute(g);
}

/** Seconds of wind and water movement. */
const breeze = { value: 0 };
/** Trees are modelled up to this many metres from the train, and flat pictures beyond it. */
const TREE_RANGE = 330, SMALL_RANGE = 420;
const SMALL = new Set(['tuft', 'shrub', 'rubble', 'bricks', 'scooter', 'stall', 'dish', 'washing', 'cable', 'bin']);

type Kit = { geometry: THREE.BufferGeometry; material: THREE.Material };
let cityAssets: ReturnType<typeof makeCityAssets> | undefined;
function makeCityAssets() {
  const kits = new Map<string, Kit>(), parts = partsMaterial(), leaves = leafMaterial(breeze), flat = treeGeometry();
  for (const [name, geometry] of Object.entries(buildParts())) kits.set(name, { geometry, material: parts });
  for (const [i, name] of ['car', 'suv', 'auto'].entries()) kits.set(name, { geometry: vehicleGeometry(i), material: parts });
  SPECIES.forEach((name, k) => { for (const v of [0, 1]) kits.set(`${name}${v}`, { geometry: treeModel(k, 100 + k * 40 + v * 13), material: leaves }); });
  kits.set('shrub', { geometry: shrubModel(), material: leaves }); kits.set('tuft', { geometry: tuftModel(), material: tuftMaterial(breeze) });
  ['neem', 'ashoka', 'gulmohar'].forEach((name, i) => kits.set(`far-${name}`, { geometry: flat, material: treeMaterial(name, i) }));
  kits.set('yon', kits.get('far-neem')!); // trees beyond the mapped strip, always flat
  return { kits, ground: new THREE.Mesh(groundGeometry(), groundMaterial(true)), land: groundMaterial(), water: waterMaterial(breeze), walls: wallMaterial() };
}

/** One kind of repeated thing over all the blocks in view. Grows as needed. */
class Crowded {
  readonly mesh: THREE.InstancedMesh;
  constructor(readonly name: string, kit: Kit) { this.mesh = instances(kit.geometry, kit.material, 64); this.mesh.visible = false; }
  fill(batches: readonly Batch[], also?: (m: Float32Array, c: Float32Array, from: number) => number, extra = 0) {
    const total = batches.reduce((n, b) => n + b.count, 0) + extra;
    if (total > this.mesh.instanceMatrix.count) {
      const room = Math.ceil(total * 1.4); this.mesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(room * 16), 16); this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(room * 3), 3);
      this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    const m = this.mesh.instanceMatrix.array as Float32Array, c = this.mesh.instanceColor!.array as Float32Array; let n = 0;
    for (const b of batches) { m.set(b.matrices, n * 16); c.set(b.colours, n * 3); n += b.count; }
    if (also) n = also(m, c, n);
    this.mesh.count = n; this.mesh.visible = n > 0; if (n) { this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor!.needsUpdate = true; }
  }
}

type VehiclePart = { geometry: THREE.BufferGeometry; colour?: string };
type Ring = readonly [height: number, width: number, length: number, centre: number, bevel: number];

function bodyShell(rings: readonly Ring[]) {
  const vertices: number[] = [];
  for (const [y, width, length, centre, bevel] of rings) {
    const x = width / 2, z = length / 2, b = Math.min(x, z) * bevel;
    vertices.push(-x + b, y, centre - z, x - b, y, centre - z,
      x, y, centre - z + b, x, y, centre + z - b,
      x - b, y, centre + z, -x + b, y, centre + z,
      -x, y, centre + z - b, -x, y, centre - z + b);
  }
  const indices: number[] = [];
  for (let r = 1; r < rings.length; r++) for (let i = 0; i < 8; i++) {
    const a = (r - 1) * 8 + i, b = (r - 1) * 8 + (i + 1) % 8;
    indices.push(a, a + 8, b, b, a + 8, b + 8);
  }
  const top = (rings.length - 1) * 8;
  for (let i = 1; i < 7; i++) indices.push(0, i, i + 1, top, top + i + 1, top + i);
  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  indexed.setIndex(indices);
  const g = indexed.toNonIndexed();
  indexed.dispose();
  g.computeVertexNormals();
  return g;
}

function vehicleGeometry(kind: number) {
  const parts: VehiclePart[] = [];
  const add = (geometry: THREE.BufferGeometry, colour?: string) => parts.push({ geometry, colour });
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, colour?: string) =>
    add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), colour);
  const wheel = (x: number, y: number, z: number, radius: number, width: number) => {
    add(new THREE.CylinderGeometry(radius, radius, width, 9).rotateZ(Math.PI / 2).translate(x, y, z), '#262827');
    add(new THREE.CylinderGeometry(radius * 0.49, radius * 0.49, width + 0.017, 7)
      .rotateZ(Math.PI / 2).translate(x, y, z), '#8e9494');
  };
  const lamps = (half: number, height: number, front: number, back: number, width: number) => {
    for (const sign of [-1, 1]) {
      box(width, 0.115, 0.035, sign * half, height, front, '#daddd7');
      box(width * 0.74, 0.135, 0.035, sign * half, height + 0.025, back, '#a43328');
    }
  };
  if (kind <= 1) {
    const suv = kind === 1;
    const w = suv ? 1.93 : 1.69, d = suv ? 4.62 : 3.68;
    const belt = suv ? 1.12 : 0.91, roof = suv ? 1.73 : 1.47;
    add(bodyShell([[0.31, w * 0.94, d * 0.91, 0, 0.25], [0.52, w, d, 0, 0.25],
      [belt, w * 0.96, d * 0.92, 0, 0.23]]));
    add(bodyShell([[belt - 0.01, w * 0.90, d * 0.65, d * 0.085, 0.19],
      [roof - 0.08, w * 0.77, d * (suv ? 0.51 : 0.45), d * 0.125, 0.23]]), '#34444b');
    add(bodyShell([[roof - 0.08, w * 0.77, d * (suv ? 0.51 : 0.45), d * 0.125, 0.23],
      [roof, w * 0.73, d * 0.43, d * 0.13, 0.27]]));
    for (const sign of [-1, 1]) {
      box(0.07, roof - belt - 0.02, 0.085, sign * w * 0.419, (belt + roof - 0.08) / 2, d * 0.13, '#333738');
      box(0.16, 0.10, 0.16, sign * w * 0.49, belt + 0.105, -d * 0.215);
      for (const z of [-d * 0.29, d * 0.29]) wheel(sign * w * 0.46, suv ? 0.37 : 0.31, z, suv ? 0.37 : 0.31, 0.22);
    }
    box(w * 0.5, 0.135, 0.045, 0, 0.59, -d * 0.504, '#303638');
    lamps(w * 0.32, 0.66, -d * 0.499, d * 0.499, 0.28);
  } else if (kind === 2) {
    const green = '#167044', yellow = '#e7b72e';
    add(bodyShell([[0.28, 1.08, 2.43, 0.05, 0.48], [0.56, 1.34, 2.60, 0.05, 0.50],
      [1.00, 1.31, 2.29, 0.09, 0.53]]), green);
    add(bodyShell([[0.99, 1.23, 1.84, 0.10, 0.48], [1.66, 1.19, 1.54, 0.20, 0.40]]), '#3a4b48');
    add(bodyShell([[1.65, 1.29, 1.84, 0.16, 0.39], [1.91, 1.17, 1.55, 0.20, 0.44]]), yellow);
    box(0.035, 0.59, 1.09, 0.613, 1.30, 0.29, '#252e2a');
    box(0.035, 0.59, 1.09, -0.613, 1.30, 0.29, '#252e2a');
    for (const sign of [-1, 1]) wheel(sign * 0.54, 0.25, 0.74, 0.25, 0.17);
    wheel(0, 0.25, -0.88, 0.25, 0.15);
    box(0.26, 0.17, 0.045, 0, 0.69, -1.265, '#e4e4d7');
    box(0.50, 0.11, 0.04, 0, 0.63, 1.36, '#9e322c');
  } else if (kind === 3) {
    add(bodyShell([[0.44, 2.40, 10.55, 0, 0.15], [0.74, 2.51, 10.75, 0, 0.20],
      [1.75, 2.49, 10.75, 0, 0.19]]));
    add(bodyShell([[1.75, 2.49, 10.75, 0, 0.19], [2.87, 2.45, 10.68, 0.035, 0.20]]), '#33454a');
    add(bodyShell([[2.87, 2.46, 10.68, 0.035, 0.20], [3.18, 2.30, 10.43, 0.06, 0.23]]));
    box(1.55, 0.16, 2.22, 0, 3.26, 0.76, '#c6c6ba');
    for (const sign of [-1, 1]) {
      for (let z = -4.45; z < 5; z += 1.26) box(0.025, 1.12, 0.065, sign * 1.247, 2.308, z, '#2c3537');
      box(0.04, 0.065, 9.92, sign * 1.249, 1.79, 0, '#c2c5b9');
      for (const z of [-3.36, 2.98]) wheel(sign * 1.10, 0.52, z, 0.52, 0.37);
    }
    lamps(0.86, 1.14, -5.39, 5.39, 0.38);
  } else {
    for (const z of [-0.67, 0.65]) wheel(0, 0.29, z, 0.29, 0.13);
    add(bodyShell([[0.37, 0.19, 1.04, 0.11, 0.38], [0.68, 0.36, 1.30, 0.07, 0.49],
      [0.91, 0.29, 0.72, 0.24, 0.44]]));
    box(0.23, 0.11, 0.64, 0, 0.90, 0.31, '#292829');
    box(0.62, 0.054, 0.055, 0, 1.02, -0.51, '#303539');
    box(0.18, 0.12, 0.08, 0, 0.91, -0.59, '#daddd7');
    add(new THREE.CapsuleGeometry(0.19, 0.35, 3, 6).rotateX(-0.27).translate(0, 1.18, 0.21), '#646c65');
    add(new THREE.SphereGeometry(0.143, 8, 5).translate(0, 1.64, 0.06), '#252d31');
    for (const sign of [-1, 1]) {
      box(0.12, 0.40, 0.17, sign * 0.15, 0.75, 0.22, '#303b46');
      add(new THREE.CylinderGeometry(0.054, 0.063, 0.51, 6)
        .rotateX(-1.17).translate(sign * 0.18, 1.12, -0.20), '#646c65');
    }
  }

  const geometries = parts.map(({ geometry, colour }) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.deleteAttribute('uv');
    const tint = new THREE.Color(colour ?? '#ffffff');
    const attributes = new Float32Array(g.getAttribute('position').count * 4);
    for (let i = 0; i < attributes.length; i += 4) {
      attributes[i] = tint.r;
      attributes[i + 1] = tint.g;
      attributes[i + 2] = tint.b;
      attributes[i + 3] = colour ? 0 : 1;
    }
    g.setAttribute('cityTrim', new THREE.BufferAttribute(attributes, 4));
    if (g !== geometry) geometry.dispose();
    return g;
  });
  const g = lightAttribute(mergeGeometries(geometries)!);
  geometries.forEach((geometry) => geometry.dispose());
  return g;
}

let trafficAssets: ReturnType<typeof makeTrafficAssets> | undefined;
function makeTrafficAssets() {
  const material = daylit({ hazeDistance: 1080, metalness: 0.10, roughness: 0.56 });
  const light = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    light(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n attribute vec4 cityTrim; varying vec4 vCityTrim;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vCityTrim = cityTrim;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n varying vec4 vCityTrim;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= mix(vCityTrim.rgb, vColor.rgb, vCityTrim.a);')
      .replace('vec3 openSky = vColor.rgb;', 'vec3 openSky = vec3(0.86);');
  };
  material.customProgramCacheKey = () => 'city-traffic';

  const shadow = daylit({ color: '#28271f', hazeDistance: 1020, transparent: true, opacity: 0.42, depthWrite: false });
  const shade = shadow.onBeforeCompile;
  shadow.onBeforeCompile = (shader, renderer) => {
    shade(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n varying vec2 vShadowUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vShadowUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n varying vec2 vShadowUv;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 p = abs(vShadowUv * 2.0 - 1.0);
        diffuseColor.a *= 1.0 - smoothstep(0.55, 1.0, pow(p.x, 2.2) + pow(p.y, 3.8));
      `);
  };
  shadow.customProgramCacheKey = () => 'city-road-shadow';
  return {
    material, geometries: Array.from({ length: 5 }, (_, i) => vehicleGeometry(i)),
    shadow, shadowGeometry: lightAttribute(new THREE.PlaneGeometry().rotateX(-Math.PI / 2)),
  };
}

const PAINT = ['#c8c9c3', '#a4aaac', '#535b60', '#ddd4bf', '#607288',
  '#842d2a', '#33373a', '#a59f8a', '#f0eae0', '#9a9b88'].map((c) => new THREE.Color(c));
const BUS_PAINT = ['#d57c36', '#4d7991', '#729355'].map((c) => new THREE.Color(c));
const VEHICLE_WIDTHS = [1.85, 2.13, 1.55, 2.85, 0.91];
const VEHICLE_LENGTHS = [3.85, 4.84, 2.85, 11.02, 1.8];
const CAPACITY = 156;

function instances(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number, tint = true) {
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (tint) {
    mesh.setColorAt(0, WHITE);
    mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
  }
  return mesh;
}

class Traffic {
  private readonly batches: THREE.InstancedMesh[];
  private readonly shadows: THREE.InstancedMesh;
  private readonly frame = emptyFrame();
  private readonly transform = new THREE.Object3D();
  private elapsed = 0;
  private readonly lights = new GlowPoints(CAPACITY * 5 * 4);
  private readonly beams = new Pools(CAPACITY * 5, '#ffe6b8', 0.15);

  constructor(group: THREE.Group) {
    const assets = trafficAssets ??= makeTrafficAssets();
    this.batches = assets.geometries.map((g) => instances(g, assets.material, CAPACITY));
    this.shadows = instances(assets.shadowGeometry, assets.shadow, CAPACITY, false);
    group.add(...this.batches, this.shadows, this.lights.points, this.beams.mesh);
  }

  update(s: number, dt: number, visible: boolean, active: ReadonlyMap<number, unknown>) {
    this.elapsed += dt;
    if (!visible) return;
    for (const mesh of this.batches) mesh.count = 0;
    this.shadows.count = 0;
    const after = climate.night.value > 0.25 || climate.fog.value > 0.4;
    this.lights.begin(); this.beams.begin();
    const object = this.transform;
    for (const road of route.spans.viaduct) {
      const from = Math.max(road.from + 7, s - TRAFFIC_RADIUS);
      const to = Math.min(road.to - 7, s + TRAFFIC_RADIUS);
      if (from >= to) continue;
      const length = road.to - road.from - 14;
      const count = Math.max(1, Math.round(length / 30));
      const gap = length / count;
      for (let k = 0; k < 6; k++) {
        // Negative right offsets are on the driver's left when heading towards +z.
        const direction = k < 3 ? 1 : -1;
        const lane = k % 3;
        const right = MEDIAN - direction * (MEDIAN_HALF + 0.25 + (lane + 0.5) * LANE);
        const speed = (direction === 1 ? 32 + 10 * lane : 30 + 12 * lane) / 3.6;
        const seed = k * 2411 + Math.round(road.from);
        const phase = mod(this.elapsed * speed * direction + gap * hash(seed), length);
        const base = road.from + 7 + phase;
        // One phase per lane preserves spacing through wrapping and after streaming.
        const first = Math.floor((from - base) / gap);
        for (let i = first; base + i * gap - 4 <= to; i++) {
          const id = mod(i, count) + seed * 139;
          const c = base + i * gap + (hash(id + 86) - 0.5) * 7;
          if (c < from || c > to || !active.has(Math.floor(c / BLOCK))) continue;
          const n = hash(id);
          const kind = n < 0.43 ? 0 : n < 0.66 ? 1 : n < 0.84 ? 2 : n < 0.92 ? 3 : 4;
          const tint = kind === 3 ? BUS_PAINT[Math.floor(hash(id + 23) * BUS_PAINT.length)] :
            PAINT[Math.floor(hash(id + 23) * PAINT.length)];
          const mesh = this.batches[kind];
          frameAt(c, this.frame);
          const r = right + 0.23 * (hash(id + 765) - 0.5);
          const yaw = Math.atan2(this.frame.sin, this.frame.cos) + (direction > 0 ? Math.PI : 0);
          object.position.set(this.frame.x - this.frame.cos * r, ROAD_Y + 0.009, this.frame.z + this.frame.sin * r);
          object.rotation.y = yaw;
          object.scale.setScalar(1);
          object.updateMatrix();
          mesh.setMatrixAt(mesh.count, object.matrix);
          mesh.setColorAt(mesh.count++, tint);
          object.position.y = PAINT_Y + 0.006;
          object.scale.set(VEHICLE_WIDTHS[kind], 1, VEHICLE_LENGTHS[kind]);
          object.updateMatrix();
          this.shadows.setMatrixAt(this.shadows.count++, object.matrix);
          if (after) {
            // Forward along the road for this vehicle, then its left.
            const fx = -Math.sin(yaw), fz = -Math.cos(yaw), half = VEHICLE_LENGTHS[kind] / 2, wide = kind === 4 ? 0 : VEHICLE_WIDTHS[kind] * 0.33, x = object.position.x, z = object.position.z;
            for (const w of kind === 4 || kind === 2 ? [0] : [-wide, wide]) {
              this.lights.add(x + fx * half + fz * w, 0.72, z + fz * half - fx * w, 1, 0.93, 0.78, 0.62);
              this.lights.add(x - fx * half + fz * w, 0.78, z - fz * half - fx * w, 1, 0.1, 0.05, 0.42);
            }
            this.beams.add(x + fx * (half + 4.2), 0.05, z + fz * (half + 4.2), yaw, 3.1, 9);
          }
        }
      }
    }
    for (const mesh of this.batches) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
    this.shadows.instanceMatrix.needsUpdate = true;
    this.lights.end(Math.max(climate.night.value, 0.5 * climate.fog.value)); this.beams.end(climate.night.value);
  }
}

interface Resident { index: number; piece: StreetBlock; meshes: THREE.Mesh[] }

export class City {
  readonly group = new THREE.Group();
  /** Metres kept behind the front of the train: less is needed when only the driver is looking. */
  behind = BEHIND;
  private readonly active = new Map<number, Resident>();
  private readonly blocks: ReadonlyMap<number, Block>;
  private readonly batches = new Map<string, Crowded>();
  private readonly traffic: Traffic;
  private started = false;
  private centre = NaN;
  private readonly lampGlow = new GlowPoints(520);
  private readonly lampPools = new Pools(520, '#ffa552', 0.24);

  constructor() {
    cityAssets ??= makeCityAssets();
    this.group.visible = false;
    this.blocks = new Map(route.blocks.map((block) => [block.index, block]));
    this.group.add(cityAssets.ground);
    for (const [name, kit] of cityAssets.kits) { const batch = new Crowded(name, kit); this.batches.set(name, batch); this.group.add(batch.mesh); }
    this.traffic = new Traffic(this.group);
    this.group.add(this.lampGlow.points, this.lampPools.mesh);
  }

  /** Streams scenery near chainage s; `all` builds everything in reach at once. */
  update(s: number, dt: number, all = false): void {
    breeze.value += dt;
    const from = s - this.behind, to = s + AHEAD, first = Math.floor(from / BLOCK), last = Math.ceil(to / BLOCK) - 1;
    this.group.visible = route.open.some((span) => span.to >= s - AHEAD && span.from <= to);
    let changed = false;
    for (const [index, { piece, meshes }] of this.active) {
      if (index >= first && index <= last && this.group.visible) continue;
      this.group.remove(piece.group); for (const m of meshes) m.geometry.dispose(); this.active.delete(index); changed = true;
    }
    const centre = Math.floor(s / BLOCK);
    if (this.group.visible) {
      let budget = !this.started || all ? Infinity : 1;
      // Build outwards from the camera, with a slight preference for the view ahead.
      for (let distance = 0; budget > 0 && distance <= Math.max(last - centre, centre - first); distance++) for (let sign = 1; sign >= -1 && budget > 0; sign -= 2) {
        const index = centre + distance * sign, block = this.blocks.get(index); if (index < first || index > last || this.active.has(index) || !block || !intersects(block, from, to)) continue;
        const piece = new StreetBlock(block), meshes: THREE.Mesh[] = [], assets = cityAssets!;
        for (const [g, m] of [[piece.ground.geometry(), assets.land], [piece.water.geometry(), assets.water], [piece.walls.geometry(), assets.walls]] as const) if (g) { const mesh = new THREE.Mesh(g, m); meshes.push(mesh); piece.group.add(mesh); }
        this.active.set(index, { index, piece, meshes }); this.group.add(piece.group); budget--; changed = this.started = true;
      }
    }
    if (changed || centre !== this.centre) { this.centre = centre; this.refresh(s); }
    this.lampGlow.end(climate.night.value); this.lampPools.end(climate.night.value);
    this.traffic.update(s, dt, this.group.visible, this.active);
  }

  private refresh(s: number) {
    this.lampGlow.begin(); this.lampPools.begin();
    const residents = [...this.active.values()], away = (r: Resident) => Math.abs((r.index + 0.5) * BLOCK - s);
    for (const { piece } of residents) for (const l of piece.lamps) { this.lampGlow.add(l.x, 8.22, l.z, 1, 0.68, 0.32, 1.25); this.lampPools.add(l.x, 0.235, l.z, 0, 13, 13); }
    for (const [name, batch] of this.batches) {
      if (name.startsWith('far-')) { this.farTrees(batch, residents.filter((r) => away(r) > TREE_RANGE)); continue; }
      const range = SPECIES.some((k) => name.startsWith(k)) ? TREE_RANGE : SMALL.has(name) ? SMALL_RANGE : Infinity;
      batch.fill(residents.filter((r) => away(r) <= range).flatMap((r) => r.piece.batches.get(name) ?? []));
    }
  }

  /** The same trees as crossed pictures, for blocks too far off to tell. */
  private farTrees(batch: Crowded, residents: readonly Resident[]) {
    const kind = ['neem', 'ashoka', 'gulmohar'].indexOf(batch.name.slice(4)), wide = [0.86, 0.36, 1.12][kind];
    const from = residents.flatMap((r) => SPECIES.flatMap((name, k) => (k === kind || (k === 3 && kind === 0) ? [0, 1].flatMap((v) => r.piece.batches.get(`${name}${v}`) ?? []) : [])));
    batch.fill([], (m, c, n) => {
      for (const b of from) for (let i = 0; i < b.count; i++, n++) {
        const s = i * 16, d = n * 16, h = 10 * b.matrices[s + 5], w = (h * wide) / Math.hypot(b.matrices[s], b.matrices[s + 2]);
        for (let k = 0; k < 16; k++) m[d + k] = b.matrices[s + k] * (k < 3 || (k > 7 && k < 11) ? w : k === 5 ? 10 : 1);
        for (let k = 0; k < 3; k++) c[n * 3 + k] = b.colours[i * 3 + k] * 0.85;
      }
      return n;
    }, from.reduce((n, b) => n + b.count, 0));
  }
}

const SKY_PARAMETERS = {
  fog: false, toneMapped: true, depthWrite: false, depthTest: false, side: THREE.BackSide,
};

let skyAssets: ReturnType<typeof makeSkyAssets> | undefined;
function makeSkyAssets() {
  const map = texture('sky', { repeat: false });
  const delhi = texture('skyline-delhi', { repeat: false });
  const gurugram = texture('skyline-gurugram', { repeat: false });
  const dome = new THREE.MeshBasicMaterial({ ...SKY_PARAMETERS, map });
  dome.onBeforeCompile = (shader) => {
    shader.uniforms.citySkyReady = ready(map);
    Object.assign(shader.uniforms, climate);
    shader.uniforms.cityBlue = { value: new THREE.Color('#86b2dc').multiplyScalar(1.45) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n varying vec3 vSkyDirection;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vSkyDirection = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `
        #include <common>
        varying vec3 vSkyDirection;
        uniform float citySkyReady, night, dusk, fog, rain, smog;
        uniform vec3 hazeColour, cityBlue, sunDirection, skyColour;
      `)
      .replace('#include <map_fragment>', `
        vec3 ray = normalize(vSkyDirection);
        vec3 cityHaze = vec3(0.603, 0.633, 0.640), citySun = sunDirection;
        float rise = smoothstep(0.0, 0.42, ray.y);
        vec3 sky = mix(cityHaze, cityBlue, rise);
        vec3 morning = normalize(vec3(citySun.x, 0.14, citySun.z));
        sky += vec3(0.34, 0.19, 0.065) * pow(max(dot(ray, morning), 0.0), 12.0)
             * smoothstep(0.0, 0.055, ray.y);
        // The view is mostly near the horizon, so climb the picture quickly into its blue.
        vec2 skyUv = vec2(vMapUv.x, clamp(sqrt(max(ray.y, 0.0)) * 1.05, 0.02, 0.98));
        diffuseColor.rgb = mix(sky, texture2D(map, skyUv).rgb * 1.38,
          citySkyReady * 0.9 * smoothstep(0.0, 0.10, ray.y));
        // Sunset: orange low down around the sun, violet overhead.
        float toward = max(dot(normalize(ray.xz), normalize(sunDirection.xz)), 0.0);
        vec3 glow = mix(vec3(0.95, 0.42, 0.17), vec3(0.36, 0.30, 0.45), smoothstep(0.0, 0.42, ray.y));
        glow = mix(glow * vec3(0.62, 0.66, 0.85), glow, toward) + vec3(1.0, 0.52, 0.2) * pow(max(dot(ray, sunDirection), 0.0), 90.0) * 1.6;
        diffuseColor.rgb = mix(diffuseColor.rgb, glow, dusk * 0.92);
        // Night: a dull city glow at the horizon, a few stars overhead.
        vec3 dark = mix(vec3(0.011, 0.014, 0.026), vec3(0.075, 0.052, 0.036), exp(-max(ray.y, 0.0) * 7.0));
        vec3 cell = floor(ray * 170.0), inCell = fract(ray * 170.0) - 0.5; float star = fract(sin(dot(cell, vec3(12.99, 78.23, 37.72))) * 43758.55);
        dark += step(0.996, star) * smoothstep(0.22, 0.05, length(inCell)) * smoothstep(0.12, 0.5, ray.y) * (0.25 + 0.6 * fract(star * 7919.0)) * (1.0 - rain) * (1.0 - fog);
        diffuseColor.rgb = mix(diffuseColor.rgb, dark, smoothstep(0.2, 1.0, night));
        diffuseColor.rgb = mix(diffuseColor.rgb, hazeColour * 0.62, smog * (0.35 + 0.6 * exp(-max(ray.y, 0.0) * 4.0)));
        // Cloud and fog close the sky in.
        float grain = fract(sin(dot(floor(ray.xz / (ray.y + 0.12) * 3.0), vec2(41.3, 289.1))) * 9973.0);
        vec3 cloud = mix(hazeColour * 0.62, skyColour * 0.36, smoothstep(0.02, 0.5, ray.y)) * (0.96 + 0.05 * grain);
        diffuseColor.rgb = mix(diffuseColor.rgb, cloud, rain);
        diffuseColor.rgb = mix(diffuseColor.rgb, hazeColour * 0.62, fog * mix(1.0, 0.72, smoothstep(0.1, 0.9, ray.y)));
      `);
  };

  const horizon = new THREE.MeshBasicMaterial({
    ...SKY_PARAMETERS, map: delhi,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const blend = { value: 0 };
  horizon.onBeforeCompile = (shader) => {
    shader.uniforms.cityGurugram = { value: gurugram };
    shader.uniforms.cityDelhiReady = ready(delhi);
    shader.uniforms.cityGurugramReady = ready(gurugram);
    Object.assign(shader.uniforms, climate);
    shader.uniforms.citySkylineBlend = blend;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `
        #include <common>
        uniform sampler2D cityGurugram;
        uniform vec3 hazeColour;
        uniform float night, fog, rain, smog;
        uniform float cityDelhiReady, cityGurugramReady, citySkylineBlend;
        float skylineHash(float n) { return fract(sin(n * 17.61) * 43758.5453); }
        vec4 skylineFallback(vec2 p, float towers) {
          float n = floor(p.x * 38.0);
          float height = mix(0.13 + 0.17 * skylineHash(n + 3.0), 0.21 + 0.66 * skylineHash(n + 6.0), towers);
          float occupied = step(p.y, height) * step(fract(p.x * 38.0), 0.71 + 0.26 * skylineHash(n));
          float low = step(p.y, 0.145 + 0.014 * sin(p.x * 214.0));
          vec3 grey = mix(vec3(0.46, 0.43, 0.38), vec3(0.38, 0.44, 0.48), towers);
          return vec4(grey * (0.85 + 0.24 * skylineHash(n + 5.0)), max(low, occupied) * 0.72);
        }
      `)
      .replace('#include <map_fragment>', `
        vec2 tile = vec2(fract(vMapUv.x * 12.0), vMapUv.y);
        // The Delhi strip is twice as wide for its height as the Gurugram one.
        vec2 lowTile = vec2(tile.x, tile.y * 2.2);
        vec4 north = mix(skylineFallback(tile, 0.0), texture2D(map, min(lowTile, vec2(1.0, 0.995))), cityDelhiReady);
        north.a *= mix(1.0, step(lowTile.y, 0.99), cityDelhiReady);
        vec4 south = mix(skylineFallback(tile, 1.0), texture2D(cityGurugram, tile), cityGurugramReady);
        float alpha = mix(north.a, south.a, citySkylineBlend);
        vec3 silhouette = mix(north.rgb * north.a, south.rgb * south.a, citySkylineBlend) / max(alpha, 0.001);
        vec3 cityHaze = hazeColour * 0.62;
        diffuseColor.rgb = mix(cityHaze, silhouette * 1.13 * mix(1.0, 0.05, night), smoothstep(0.0, 0.54, tile.y) * 0.53 + 0.21);
        // Distant windows after dark.
        vec2 pin = floor(tile * vec2(260.0, 46.0)); float spark = fract(sin(dot(pin, vec2(127.1, 311.7))) * 43758.5);
        diffuseColor.rgb += step(0.9, spark) * step(0.12, tile.y) * smoothstep(0.4, 1.0, night) * vec3(0.85, 0.6, 0.33) * (0.25 + 0.6 * fract(spark * 91.0));
        diffuseColor.a = alpha * smoothstep(0.015, 0.24, tile.y) * 0.82 * (1.0 - fog) * (1.0 - 0.75 * rain) * (1.0 - 0.8 * smog);
      `);
  };

  return {
    dome, horizon,
    sphere: new THREE.SphereGeometry(1720, 64, 24),
    ring: new THREE.CylinderGeometry(HORIZON, HORIZON, 164, 144, 1, true).translate(0, 53, 0),
    blend,
  };
}

export class Sky {
  readonly group = new THREE.Group();
  private readonly blend = { value: 0 };

  constructor() {
    const assets = skyAssets ??= makeSkyAssets();
    // Each camera can hold its own blend even when the textures and geometry are shared.
    const horizon = assets.horizon.clone();
    horizon.customProgramCacheKey = () => 'city-horizon';
    horizon.onBeforeCompile = (shader, renderer) => {
      assets.horizon.onBeforeCompile(shader, renderer);
      shader.uniforms.citySkylineBlend = this.blend;
    };
    const dome = new THREE.Mesh(assets.sphere, assets.dome);
    const ring = new THREE.Mesh(assets.ring, horizon);
    this.group.renderOrder = -1000;
    ring.renderOrder = 1;
    this.group.add(dome, ring);
  }

  setChainage(c: number): void {
    this.blend.value = THREE.MathUtils.smoothstep(c, 40000, 42000);
  }
}
