import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { elevationAt, headingAt, positionAt, structureAt, TRACK_END, TRACK_START } from '../route/track';
import { HAZE, SUN, daylit } from './daylight';
import { stationAt, VIADUCT } from './layout';
import { texture } from './textures';

const BLOCK = 120, AHEAD = 700, BEHIND = 300, TRAFFIC_RADIUS = 300;
const FRAME_STEP = 4;
const MEDIAN = VIADUCT.otherTrack / 2;
const MEDIAN_HALF = 2.8, LANE = 3.35, ROAD_HALF = MEDIAN_HALF + 3 * LANE + 0.55;
const WALK = 2.35;
const ROAD_Y = 0.025, PAINT_Y = 0.036, KERB_Y = 0.19;
const TROUGH_LEFT = -4.5, TROUGH_RIGHT = 10.9;
const HORIZON = 1400;
const HAZE_LIGHT = HAZE.clone().multiplyScalar(1.45 * 0.62);

type Span = { from: number; to: number };
type Block = Span & { index: number; road?: Span; ramps: Span[] };
type Frame = { x: number; z: number; sin: number; cos: number };
const clamp = THREE.MathUtils.clamp;
const mod = THREE.MathUtils.euclideanModulo;
const intersects = (a: Span, from: number, to: number) => a.from < to && a.to > from;
const emptyFrame = (): Frame => ({ x: 0, z: 0, sin: 0, cos: 1 });

function hash(n: number): number {
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function random(seed: number) {
  return () => hash(seed++);
}

function sampleAlignment() {
  const frames = new Float64Array(4 * (Math.ceil((TRACK_END - TRACK_START) / FRAME_STEP) + 2));
  for (let i = 0; i < frames.length; i += 4) {
    const c = TRACK_START + i / 4 * FRAME_STEP;
    const p = positionAt(c), h = headingAt(c);
    frames[i] = p.x;
    frames[i + 1] = p.z;
    frames[i + 2] = Math.sin(h);
    frames[i + 3] = Math.cos(h);
  }
  return frames;
}

function findSpans() {
  const spans: Record<ReturnType<typeof structureAt>, Span[]> = { viaduct: [], ramp: [], tunnel: [] };
  let from = TRACK_START, previous = structureAt(from);
  for (let c = from + FRAME_STEP; c <= TRACK_END + FRAME_STEP; c += FRAME_STEP) {
    const next = structureAt(Math.min(c, TRACK_END));
    if (next === previous) continue;
    let lo = c - FRAME_STEP, hi = Math.min(c, TRACK_END);
    for (let i = 0; i < 16; i++) {
      const m = (lo + hi) / 2;
      if (structureAt(m) === previous) lo = m;
      else hi = m;
    }
    spans[previous].push({ from, to: hi });
    from = hi;
    previous = next;
  }
  spans[previous].push({ from, to: TRACK_END });
  return spans;
}

let route: ReturnType<typeof makeRoute> | undefined;
function makeRoute() {
  const frames = sampleAlignment();
  const spans = findSpans();
  const open = [...spans.viaduct, ...spans.ramp].sort((a, b) => a.from - b.from);
  const blocks: Block[] = [];
  for (let index = Math.floor(TRACK_START / BLOCK); index * BLOCK < TRACK_END; index++) {
    const from = Math.max(TRACK_START, index * BLOCK), to = Math.min(TRACK_END, (index + 1) * BLOCK);
    if (!open.some((s) => intersects(s, from, to))) continue;
    blocks.push({
      index, from, to,
      road: spans.viaduct.find((s) => intersects(s, from, to)),
      ramps: spans.ramp.filter((s) => intersects(s, from, to)),
    });
  }
  return { frames, spans, open, blocks };
}

/** Interpolate the road centre and a unit right vector without allocating in the traffic update. */
function frameAt(c: number, out: Frame) {
  const frames = route!.frames;
  const u = clamp((c - TRACK_START) / FRAME_STEP, 0, frames.length / 4 - 2);
  const index = Math.floor(u), i = index * 4, t = u - index;
  const sin = frames[i + 2] + t * (frames[i + 6] - frames[i + 2]);
  const cos = frames[i + 3] + t * (frames[i + 7] - frames[i + 3]);
  const inv = 1 / Math.hypot(sin, cos);
  out.x = frames[i] + t * (frames[i + 4] - frames[i]);
  out.z = frames[i + 1] + t * (frames[i + 5] - frames[i + 1]);
  out.sin = sin * inv;
  out.cos = cos * inv;
}

function lightAttribute(g: THREE.BufferGeometry, value = 1) {
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(value), 3));
  return g;
}

const ready = (map: THREE.Texture) => ({ get value() { return map.image ? 1 : 0; } });

/** Metre-scaled, horizontally projected surfaces, stored relative to the block origin. */
class Surface {
  private readonly positions: number[] = [];
  private readonly uvs: number[] = [];
  private readonly colours: number[] = [];
  private readonly indices: number[] = [];
  private readonly frame = emptyFrame();

  constructor(private readonly origin: Frame, private readonly tile: number) {}

  strip(from: number, to: number, profile: readonly (readonly [number, number])[],
    shade: (right: number) => number = openSky, step = FRAME_STEP) {
    if (to <= from) return;
    const n = profile.length;
    const first = this.positions.length / 3;
    const rows = Math.max(1, Math.ceil((to - from) / step));
    for (let row = 0; row <= rows; row++) {
      frameAt(THREE.MathUtils.lerp(from, to, row / rows), this.frame);
      for (let k = 0; k < n; k++) {
        const [right, y] = profile[k];
        const x = this.frame.x - this.frame.cos * right, z = this.frame.z + this.frame.sin * right;
        this.positions.push(x - this.origin.x, y, z - this.origin.z);
        this.uvs.push(x / this.tile, z / this.tile);
        const light = shade(right);
        this.colours.push(light, light, light);
        if (row === 0 || k === 0) continue;
        const d = first + row * n + k - 1, a = d - n;
        this.indices.push(a, a + 1, d, a + 1, d + 1, d);
      }
    }
  }

  geometry() {
    if (this.indices.length === 0) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    return g;
  }
}

const openSky = () => 1;
const roadShade = (r: number) => THREE.MathUtils.smoothstep(Math.abs(r - MEDIAN), 2.2, 7.5) * 0.64 + 0.32;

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

  for (const ramp of route!.spans.ramp) {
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
  return lightAttribute(g);
}

function tileMaterial(name: string, fallback: string, hazeDistance: number) {
  const map = texture(name);
  const mat = daylit({ map, hazeDistance });
  const light = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    light(shader, renderer);
    shader.uniforms.cityTileReady = ready(map);
    shader.uniforms.cityTileFallback = { value: new THREE.Color(fallback) };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float cityTileReady; uniform vec3 cityTileFallback;')
      .replace('#include <map_fragment>', `
        float grain = fract(sin(dot(floor(vMapUv * 220.0), vec2(12.9898, 78.233))) * 43758.5453);
        vec3 fallback = cityTileFallback * (0.90 + 0.14 * grain);
        diffuseColor.rgb *= mix(fallback, texture2D(map, vMapUv).rgb, cityTileReady);
      `);
  };
  mat.customProgramCacheKey = () => `city-tile-${hazeDistance}`;
  return mat;
}

function facadeMaterial(name: string, fallback: string, glass: boolean) {
  const map = texture(`facade-${name}`);
  const mat = daylit({ map, hazeDistance: 1050, roughness: glass ? 0.31 : 0.9 });
  const light = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    light(shader, renderer);
    shader.uniforms.cityFacadeReady = ready(map);
    shader.uniforms.cityFacadeColour = { value: new THREE.Color(fallback) };
    shader.uniforms.cityGlass = { value: Number(glass) };
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `
      #include <uv_vertex>
      float wallWidth = abs(normal.x) > 0.5 ? length(instanceMatrix[2].xyz) : length(instanceMatrix[0].xyz);
      vMapUv *= vec2(wallWidth / 14.0, length(instanceMatrix[1].xyz) / 12.8);
    `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `
        #include <common>
        uniform float cityFacadeReady, cityGlass;
        uniform vec3 cityFacadeColour;
      `)
      .replace('#include <map_fragment>', `
        vec2 bays = vMapUv * 4.0;
        vec2 cell = fract(bays);
        float grain = fract(sin(dot(floor(bays), vec2(37.17, 19.53))) * 22933.14);
        float pane = step(mix(0.18, 0.04, cityGlass), cell.x) * step(cell.x, mix(0.81, 0.96, cityGlass))
                   * step(mix(0.24, 0.07, cityGlass), cell.y) * step(cell.y, mix(0.83, 0.95, cityGlass));
        float lintel = smoothstep(0.025, 0.07, cell.y);
        vec3 wall = cityFacadeColour * (0.82 + 0.25 * grain) * (0.70 + 0.30 * lintel);
        vec3 windowColour = mix(vec3(0.11, 0.126, 0.133), vec3(0.22, 0.34, 0.40), cityGlass);
        vec3 fallback = mix(wall, windowColour * (0.65 + 0.52 * grain + 0.24 * cell.y), pane);
        diffuseColor.rgb *= mix(fallback, texture2D(map, vMapUv).rgb, cityFacadeReady);
      `);
  };
  mat.customProgramCacheKey = () => 'city-facade';
  return mat;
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

function tintedMaterial() {
  const mat = daylit({ hazeDistance: 1050 });
  const light = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    light(shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= vColor.rgb;')
      .replace('vec3 openSky = vColor.rgb;', 'vec3 openSky = vec3(0.91);');
  };
  mat.customProgramCacheKey = () => 'city-tint';
  return mat;
}

function wallsGeometry() {
  const g = new THREE.BoxGeometry();
  const index = g.getIndex()!;
  // Leave the top to the separate flat roof and omit the unseen bottom.
  const faces = [0, 6, 24, 30];
  g.setIndex(faces.flatMap((face) => Array.from({ length: 6 }, (_, i) => index.getX(face + i))));
  g.clearGroups();
  return lightAttribute(g);
}

function treeGeometry() {
  const a = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const b = a.clone().rotateY(Math.PI / 2);
  const g = mergeGeometries([a, b])!;
  a.dispose();
  b.dispose();
  return lightAttribute(g);
}

type BatchSpec = { geometry: THREE.BufferGeometry; material: THREE.Material; capacity: number };
const FACADES = 5;
const TREE = FACADES, BOX = TREE + 3, CYLINDER = BOX + 1, SHRUB = BOX + 2;
let cityAssets: ReturnType<typeof makeCityAssets> | undefined;
function makeCityAssets() {
  const walls = wallsGeometry(), tree = treeGeometry(), solid = tintedMaterial();
  const facadeNames = ['flats', 'market', 'brick', 'glass', 'tower'];
  const facadeColours = ['#c0ad97', '#a19480', '#a56a52', '#7797a3', '#bcab98'];
  const batches: BatchSpec[] = facadeNames.map((name, i) => ({
    geometry: walls, material: facadeMaterial(name, facadeColours[i], i === 3), capacity: 320,
  }));
  ['neem', 'ashoka', 'gulmohar'].forEach((species, i) => {
    batches.push({ geometry: tree, material: treeMaterial(species, i), capacity: 520 });
  });
  batches.push(
    { geometry: lightAttribute(new THREE.BoxGeometry()), material: solid, capacity: 3000 },
    { geometry: lightAttribute(new THREE.CylinderGeometry(0.5, 0.5, 1, 8)), material: solid, capacity: 440 },
    { geometry: lightAttribute(new THREE.IcosahedronGeometry(0.5, 1)), material: solid, capacity: 600 },
  );

  return {
    batches,
    ground: new THREE.Mesh(groundGeometry(), tileMaterial('ground', '#96866a', 920)),
    asphalt: tileMaterial('asphalt', '#535555', 1100),
    paving: daylit({ color: '#a79d8d', hazeDistance: 1050 }),
    paint: daylit({ color: '#e2ded1', hazeDistance: 1150 }),
    bank: daylit({ color: '#72804d', hazeDistance: 1050 }),
  };
}

const junctionAt = (i: number) => i * 200 + 24 * (2 * hash(i + 1381) - 1);
const junctionOffset = (c: number) => c - junctionAt(Math.round(c / 200));
const QUAY_FROM = MEDIAN - ROAD_HALF - WALK, QUAY_TO = MEDIAN + ROAD_HALF + WALK;

type Placement = {
  x: number; y: number; z: number; yaw: number;
  w: number; h: number; d: number; tint: THREE.Color;
};
const WHITE = new THREE.Color(0xffffff);
const CONCRETE = new THREE.Color('#a49b87'), DARK_KERB = new THREE.Color('#4d4a43');
const STEEL = new THREE.Color('#525b5a'), GALVANISED = new THREE.Color('#818886');
const TANK = new THREE.Color('#282e2d'), BRICK = new THREE.Color('#947455');
const GREENS = ['#4b5f2e', '#647343', '#596839', '#596d45'].map((c) => new THREE.Color(c));
const ROOFS = ['#b8a892', '#9c8d79', '#a79a8b', '#c0ada0', '#898581'].map((c) => new THREE.Color(c));

class StreetBlock {
  readonly group = new THREE.Group();
  readonly placements: Placement[][] = Array.from({ length: SHRUB + 1 }, () => []);
  private readonly frame = emptyFrame();
  private readonly check = emptyFrame();

  constructor(private readonly block: Block) {
    const assets = cityAssets!;
    const { from, to, road, ramps } = block;
    const origin = emptyFrame();
    frameAt(from, origin);
    this.group.position.set(origin.x, 0, origin.z);
    const asphalt = new Surface(origin, 9), paving = new Surface(origin, 3);
    const paint = new Surface(origin, 2), bank = new Surface(origin, 9);

    if (road) this.road(Math.max(from, road.from), Math.min(to, road.to), asphalt, paving, paint);
    for (const ramp of ramps) {
      const start = Math.max(from, ramp.from), end = Math.min(to, ramp.to);
      bank.strip(start, end, [[TROUGH_LEFT - 5.0, 0.006], [TROUGH_LEFT, 0.53], [TROUGH_LEFT + 0.08, 0.31]]);
      bank.strip(start, end, [[TROUGH_RIGHT - 0.08, 0.31], [TROUGH_RIGHT, 0.53], [TROUGH_RIGHT + 5.0, 0.006]]);
      for (let c = Math.ceil(start / 12) * 12; c + 0.001 < end; c += 12) {
        this.place(BOX, c, TROUGH_LEFT - 5.3, 0.66, 0.23, 1.32, 12.025, BRICK);
        this.place(BOX, c, TROUGH_RIGHT + 5.3, 0.66, 0.23, 1.32, 12.025, BRICK);
      }
    }

    this.buildings();
    this.trees();
    for (const [surface, material] of [[asphalt, assets.asphalt], [paving, assets.paving], [paint, assets.paint], [bank, assets.bank]] as const) {
      const g = surface.geometry();
      if (g) this.group.add(new THREE.Mesh(g, material));
    }
  }

  private place(batch: number, c: number, right: number, y: number, w: number, h: number, d: number,
    tint = WHITE, turn = 0) {
    frameAt(c, this.frame);
    this.placements[batch].push({
      x: this.frame.x - this.frame.cos * right, z: this.frame.z + this.frame.sin * right, y,
      yaw: Math.atan2(this.frame.sin, this.frame.cos) + turn, w, h, d, tint,
    });
  }

  private road(from: number, to: number, asphalt: Surface, paving: Surface, paint: Surface) {
    if (to <= from) return;
    for (const side of [-1, 1]) {
      const median = MEDIAN + side * MEDIAN_HALF, edge = MEDIAN + side * ROAD_HALF;
      asphalt.strip(from, to, [[Math.min(median, edge), ROAD_Y], [Math.max(median, edge), ROAD_Y]], roadShade);
      for (const r of [median + side * 0.25, edge - side * 0.20]) {
        paint.strip(from, to, [[r - 0.055, PAINT_Y], [r + 0.055, PAINT_Y]], roadShade);
      }
      for (let lane = 1; lane <= 2; lane++) {
        const r = median + side * (0.25 + lane * LANE);
        for (let c = Math.floor(from / 10) * 10; c < to; c += 10) {
          paint.strip(Math.max(from, c), Math.min(to, c + 3.45), [[r - 0.06, PAINT_Y], [r + 0.06, PAINT_Y]], roadShade);
        }
      }

      const outside = edge + side * WALK;
      const profile = (side < 0
        ? [[outside, 0.008], [outside, KERB_Y], [edge, KERB_Y], [edge, ROAD_Y]]
        : [[edge, ROAD_Y], [edge, KERB_Y], [outside, KERB_Y], [outside, 0.008]]) as [number, number][];
      let walkFrom = from;
      for (let j = Math.floor((from - 35) / 200); j * 200 < to + 35; j++) {
        const at = junctionAt(j);
        const a = Math.max(from, at - 4), b = Math.min(to, at + 4);
        if (a >= b) continue;
        paving.strip(walkFrom, a, profile);
        walkFrom = b;
        const end = MEDIAN + side * (this.block.from > 42000 ? 108 : 92);
        asphalt.strip(a, b, [[Math.min(edge, end), ROAD_Y], [Math.max(edge, end), ROAD_Y]]);
        paint.strip(Math.max(a, at - 0.05), Math.min(b, at + 0.05),
          [[Math.min(outside, end), PAINT_Y], [Math.max(outside, end), PAINT_Y]]);
      }
      paving.strip(walkFrom, to, profile);

      for (let c = Math.ceil(from / 36) * 36; c < to; c += 36) {
        const at = c + side * 0.001;
        if (Math.abs(junctionOffset(at)) < 7) continue;
        const r = edge + side * 0.65;
        this.place(CYLINDER, at, r, 4.1, 0.15, 7.85, 0.15, GALVANISED);
        this.place(BOX, at, r - side * 0.7, 8.01, 1.52, 0.10, 0.13, STEEL);
        this.place(BOX, at, r - side * 1.39, 7.985, 0.54, 0.14, 0.27, GALVANISED);
      }
      for (let c = Math.ceil((from - 52) / 360) * 360 + 52; c < to; c += 360) {
        if (c - 4 < this.block.road!.from || c + 4 > this.block.road!.to || Math.abs(junctionOffset(c)) < 11 || stationAt(c) >= 0) continue;
        const r = edge + side * 1.43;
        this.place(BOX, c, r, 2.82, 1.52, 0.16, 6.5, GALVANISED);
        for (const at of [c - 2.82, c + 2.82]) this.place(BOX, at, r + side * 0.54, 1.47, 0.09, 2.6, 0.10, STEEL);
        this.place(BOX, c, r + side * 0.58, 1.60, 0.065, 1.9, 5.85, new THREE.Color('#809392'));
        this.place(BOX, c, r + side * 0.36, 0.65, 0.44, 0.11, 3.45, STEEL);
        for (const at of [c - 1.24, c + 1.24]) this.place(BOX, at, r + side * 0.36, 0.40, 0.33, 0.45, 0.12, STEEL);
      }
    }
    const lo = MEDIAN - MEDIAN_HALF, hi = MEDIAN + MEDIAN_HALF;
    paving.strip(from, to, [[lo, ROAD_Y], [lo, ROAD_Y + 0.025], [hi, ROAD_Y + 0.025], [hi, ROAD_Y]], roadShade);

    for (let c = Math.ceil(from / 2.25) * 2.25; c < to; c += 2.25) {
      for (const side of [-1, 1]) {
        this.place(BOX, c, MEDIAN + side * (MEDIAN_HALF - 0.11), 0.13, 0.21, 0.23, 2.15,
          mod(Math.round(c / 2.25), 2) ? CONCRETE : DARK_KERB);
      }
    }
    for (let c = Math.ceil(from / 5.3) * 5.3; c < to; c += 5.3) {
      for (const side of [-1, 1]) {
        const n = Math.round(c / 5.3);
        this.place(SHRUB, c, MEDIAN + side * 1.83, 0.32, 1.45, 0.72 + hash(n) * 0.36, 5.1, GREENS[mod(n, 4)]);
      }
    }
    // A cap and stop lines terminate the carriageways at the approach embankment.
    const limits = this.block.road!;
    for (const end of [limits.from, limits.to]) {
      if (end < from || end > to || end === TRACK_START || end === TRACK_END) continue;
      const inward = end === limits.from ? 1 : -1;
      const a = Math.min(end, end + inward * 0.20), b = Math.max(end, end + inward * 0.20);
      paving.strip(a, b, [[MEDIAN - ROAD_HALF, KERB_Y], [MEDIAN + ROAD_HALF, KERB_Y]]);
      for (const side of [-1, 1]) {
        const center = MEDIAN + side * (MEDIAN_HALF + 3 * LANE / 2 + 0.25);
        const stop = end + inward * 2.6;
        paint.strip(stop - 0.14, stop + 0.14, [[center - 4.9, PAINT_Y], [center + 4.9, PAINT_Y]]);
      }
    }
  }

  private readonly lots: { x: number; z: number; yaw: number; w: number; d: number }[] = [];

  private buildings() {
    const { from, to, index } = this.block;
    for (const side of [-1, 1]) for (let row = 0; row < 3; row++) {
      const suburb = from >= 9200 && from < 40500;
      const towers = from >= 42000;
      if (row === 2 && suburb) continue;
      const spacing = towers ? 49 : suburb ? 36 : 28;
      const phase = row * spacing / 3 + (side > 0 ? 7 : 0);
      for (let c = Math.ceil((from - phase) / spacing) * spacing + phase; c < to; c += spacing) {
        const rng = random(Math.round(c * 13) + side * 193 + row * 5375);
        if (Math.abs(junctionOffset(c)) < (towers ? 23 : 18)) continue;
        if (rng() < (suburb ? 0.65 : towers ? 0.26 + 0.08 * row : 0.07 + 0.11 * row)) continue;

        const station = stationAt(c - 18) >= 0 || stationAt(c) >= 0 || stationAt(c + 18) >= 0;
        const w = (towers ? 17 : suburb ? 10 : 11) + rng() * (towers ? 10 : 7);
        const r = side * ((towers ? 30 : suburb ? 27 : 24.5) + row * (towers ? 41 : 25) + w / 2 + rng() * 2.4);
        frameAt(c - 14, this.frame);
        frameAt(c + 14, this.check);
        const bend = (this.check.sin * this.frame.cos - this.check.cos * this.frame.sin) / 28;
        const allowance = (spacing - 4) * (1 + r * bend);
        if (allowance < 9.5) continue;
        const d = Math.min(allowance, (towers ? 22 : 13) + rng() * (towers ? 12 : 8));
        if (Math.abs(junctionOffset(c)) < d / 2 + 5.2) continue;

        const clearance = Math.max(station ? 24 : 16, side > 0 ? QUAY_TO : -QUAY_FROM);
        if (!this.clearOfRoad(c, r, clearance + w / 2, d)) continue;
        const floors = towers ? (row === 0 && rng() < 0.28 ? 8 : 8 + Math.floor(rng() * 23))
          : suburb ? 1 + Math.floor(rng() * 2) : 3 + Math.floor(rng() * 3);
        const facade = towers ? (rng() < 0.47 ? 3 : 4) : Math.floor(rng() * 3);
        const h = floors * 3.2, roof = ROOFS[Math.floor(rng() * ROOFS.length)];
        const at = Math.round(c);
        this.place(facade, c, r, h / 2, w, h, d, WHITE.clone().multiplyScalar(0.85 + rng() * 0.15));
        this.lots.push({ x: this.frame.x - this.frame.cos * r, z: this.frame.z + this.frame.sin * r,
          yaw: Math.atan2(this.frame.sin, this.frame.cos), w, d });

        this.place(BOX, c, r, h + 0.10, w + 0.22, 0.22, d + 0.22, roof);
        const lip = towers ? 0.88 : 0.68;
        for (const edge of [-1, 1]) {
          this.place(BOX, c, r + edge * (w / 2 - 0.075), h + 0.21 + lip / 2, 0.16, lip, d, roof);
          this.place(BOX, c + edge * (d / 2 - 0.08), r, h + 0.21 + lip / 2, w - 0.32, lip, 0.16, roof);
        }
        const back = r + side * w * 0.24, cr = c + d * 0.23;
        this.place(BOX, cr, back, h + 1.41, 2.4, 2.4, 2.8, roof);
        this.place(CYLINDER, c - d * 0.23, back, h + 0.87, 1.37, 1.32, 1.37, TANK);
        this.place(CYLINDER, c - d * 0.23, back, h + 1.565, 1.45, 0.07, 1.45, TANK);
        if (rng() < 0.30) {
          this.place(BOX, c, r - side * w * 0.31, h + 0.36, 0.85, 0.31, 2.25, BRICK);
          this.place(SHRUB, c, r - side * w * 0.31, h + 0.77, 0.85, 0.75, 2.15, GREENS[mod(at, 4)]);
        }
        if (suburb && row === 0 && Math.abs(r) - w / 2 > 25) {
          const wall = r - side * (w / 2 + 1.6);
          this.place(BOX, c - d * 0.12, wall, 0.68, 0.25, 1.36, d * 0.77, BRICK);
          this.place(BOX, c - d * 0.12, wall, 1.39, 0.36, 0.07, d * 0.79, CONCRETE);
        }
      }
    }
    // Lots are anchored to chainage, with a second line of taller trees behind the fronts.
    const rng = random(index * 877 + 2361);
    for (const side of [-1, 1]) {
      if (from >= 9200 && from < 40500) {
        const r = side * (48 + rng() * 10);
        const c = from + (to - from) / 2;
        if (Math.abs(junctionOffset(c)) > 23 && this.clearOfRoad(c, r, 25, 24)) {
          this.place(BOX, c, r, 0.76, 0.23, 1.51, 24, BRICK);
          this.place(BOX, c, r, 1.55, 0.36, 0.08, 24.1, CONCRETE);
        }
      }
    }
  }

  private clearOfRoad(c: number, right: number, clearance: number, length: number) {
    frameAt(c, this.frame);
    const x = this.frame.x - right * this.frame.cos;
    const z = this.frame.z + right * this.frame.sin;
    const sin = this.frame.sin, cos = this.frame.cos;
    const near = Math.max(46, Math.min(95, Math.abs(right) + 15));
    // Check the whole straight frontage against the alignment through a bend.
    for (let offset = -near; offset <= near; offset += 5) {
      frameAt(c + offset, this.check);
      const dx = this.check.x - x, dz = this.check.z - z;
      if ((dx * cos - dz * sin) ** 2 + Math.max(0, Math.abs(dx * sin + dz * cos) - length / 2) ** 2 < clearance ** 2) return false;
    }
    return true;
  }

  private trees() {
    const { from, to, index } = this.block;
    const green = from >= 9200 && from < 40500;
    const rng = random(index * 1879 + 1967);
    const spacing = green ? 9 : 12;
    for (const side of [-1, 1]) for (let row = 0; row < 3; row++) {
      for (let at = Math.ceil(from / spacing) * spacing; at < to; at += spacing) {
        const c = at + rng() * 3;
        if (c >= to || Math.abs(junctionOffset(c)) < 6.8) continue;
        const station = stationAt(c) >= 0;
        const first = station ? 26.2 : side < 0 ? -QUAY_FROM + 1.1 : QUAY_TO + 1.1;
        const r = side * (first + row * (green ? 17 : 22) + rng() * (row ? 12 : 2.1));
        if (!this.clearOfRoad(c, r, station ? 24.6 : side > 0 ? QUAY_TO + 0.2 : -QUAY_FROM + 0.2, 0)) continue;
        const x = this.frame.x - this.frame.cos * r, z = this.frame.z + this.frame.sin * r;
        if (this.lots.some((lot) => {
          const dx = x - lot.x, dz = z - lot.z;
          const sin = Math.sin(lot.yaw), cos = Math.cos(lot.yaw);
          return Math.abs(dx * cos - dz * sin) < lot.w / 2 + 1.8 && Math.abs(dx * sin + dz * cos) < lot.d / 2 + 1.8;
        })) continue;
        const species = Math.floor(rng() * 3), h = 6 + 7 * rng();
        const w = h * (species === 0 ? 0.86 : species === 1 ? 0.43 : 1.12);
        const tint = WHITE.clone().multiplyScalar(0.72 + rng() * 0.28);
        tint.b *= 0.82 + rng() * 0.15;
        this.place(TREE + species, c, r, 0, w, h, w, tint, rng() * Math.PI);
      }
    }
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

  constructor(group: THREE.Group) {
    const assets = trafficAssets ??= makeTrafficAssets();
    this.batches = assets.geometries.map((g) => instances(g, assets.material, CAPACITY));
    this.shadows = instances(assets.shadowGeometry, assets.shadow, CAPACITY, false);
    group.add(...this.batches, this.shadows);
  }

  update(s: number, dt: number, visible: boolean, active: ReadonlyMap<number, StreetBlock>) {
    this.elapsed += dt;
    if (!visible) return;
    for (const mesh of this.batches) mesh.count = 0;
    this.shadows.count = 0;
    const object = this.transform;
    for (const road of route!.spans.viaduct) {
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
        }
      }
    }
    for (const mesh of this.batches) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
    this.shadows.instanceMatrix.needsUpdate = true;
  }
}

export class City {
  readonly group = new THREE.Group();
  private readonly active = new Map<number, StreetBlock>();
  private readonly residents: { index: number; piece: StreetBlock }[] = [];
  private readonly preloaded = new Map<number, StreetBlock>();
  private readonly blocks: ReadonlyMap<number, Block>;
  private readonly batches: THREE.InstancedMesh[];
  private readonly traffic: Traffic;
  private readonly transform = new THREE.Object3D();
  private started = false;

  constructor() {
    route ??= makeRoute();
    cityAssets ??= makeCityAssets();
    this.group.visible = false;
    this.blocks = new Map(route.blocks.map((block) => [block.index, block]));
    this.batches = cityAssets.batches.map(({ geometry, material, capacity }) => instances(geometry, material, capacity));
    this.group.add(new THREE.Mesh(cityAssets.ground.geometry, cityAssets.ground.material), ...this.batches);
    this.traffic = new Traffic(this.group);
  }

  /** Streams scenery near chainage s. All prebuilds the route while displaying the local window. */
  update(s: number, dt: number, all = false): void {
    if (all) {
      for (const block of route!.blocks) {
        if (!this.preloaded.has(block.index)) {
          this.preloaded.set(block.index, this.active.get(block.index) ?? new StreetBlock(block));
        }
      }
    }

    const from = s - BEHIND, to = s + AHEAD;
    const first = Math.floor(from / BLOCK), last = Math.ceil(to / BLOCK) - 1;
    this.group.visible = false;
    for (const span of route!.open) {
      if (span.to >= s - AHEAD && span.from <= to) {
        this.group.visible = true;
        break;
      }
    }

    let changed = false;
    for (let i = this.residents.length - 1; i >= 0; i--) {
      const { index, piece } = this.residents[i];
      if (index >= first && index <= last && this.group.visible) continue;
      this.group.remove(piece.group);
      if (!this.preloaded.has(index)) {
        for (const child of piece.group.children) (child as THREE.Mesh).geometry.dispose();
      }
      this.active.delete(index);
      this.residents.splice(i, 1);
      changed = true;
    }

    if (this.group.visible) {
      let budget = !this.started || all ? Infinity : 1;
      const centre = Math.floor(s / BLOCK);
      // Build outwards from the camera, with a slight preference for the view ahead.
      for (let distance = 0; budget > 0 && distance <= Math.max(last - centre, centre - first); distance++) {
        for (let sign = 1; sign >= -1 && budget > 0; sign -= 2) {
          const index = centre + distance * sign;
          if (index < first || index > last || this.active.has(index)) continue;
          const block = this.blocks.get(index);
          if (!block || !intersects(block, from, to)) continue;
          const cached = this.preloaded.get(index);
          const piece = cached ?? new StreetBlock(block);
          this.active.set(index, piece);
          this.residents.push({ index, piece });
          this.group.add(piece.group);
          if (!cached) budget--;
          changed = this.started = true;
        }
      }
    }

    if (changed) this.refreshBatches();
    this.traffic.update(s, dt, this.group.visible, this.active);
  }

  private refreshBatches() {
    const transform = this.transform;
    for (let i = 0; i < this.batches.length; i++) {
      const mesh = this.batches[i];
      let count = 0;
      for (const { piece } of this.residents) {
        for (const put of piece.placements[i]) {
          transform.position.set(put.x, put.y, put.z);
          transform.rotation.y = put.yaw;
          transform.scale.set(put.w, put.h, put.d);
          transform.updateMatrix();
          mesh.setMatrixAt(count, transform.matrix);
          mesh.setColorAt(count++, put.tint);
        }
      }
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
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
    shader.uniforms.cityHaze = { value: HAZE_LIGHT };
    shader.uniforms.cityBlue = { value: new THREE.Color('#86b2dc').multiplyScalar(1.45) };
    shader.uniforms.citySun = { value: SUN };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n varying vec3 vSkyDirection;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vSkyDirection = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `
        #include <common>
        varying vec3 vSkyDirection;
        uniform float citySkyReady;
        uniform vec3 cityHaze, cityBlue, citySun;
      `)
      .replace('#include <map_fragment>', `
        vec3 ray = normalize(vSkyDirection);
        float rise = smoothstep(0.0, 0.42, ray.y);
        vec3 sky = mix(cityHaze, cityBlue, rise);
        vec3 morning = normalize(vec3(citySun.x, 0.14, citySun.z));
        sky += vec3(0.34, 0.19, 0.065) * pow(max(dot(ray, morning), 0.0), 12.0)
             * smoothstep(0.0, 0.055, ray.y);
        // The view is mostly near the horizon, so climb the picture quickly into its blue.
        vec2 skyUv = vec2(vMapUv.x, clamp(sqrt(max(ray.y, 0.0)) * 1.05, 0.02, 0.98));
        diffuseColor.rgb = mix(sky, texture2D(map, skyUv).rgb * 1.38,
          citySkyReady * 0.9 * smoothstep(0.0, 0.10, ray.y));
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
    shader.uniforms.cityHaze = { value: HAZE_LIGHT };
    shader.uniforms.citySkylineBlend = blend;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `
        #include <common>
        uniform sampler2D cityGurugram;
        uniform vec3 cityHaze;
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
        diffuseColor.rgb = mix(cityHaze, silhouette * 1.13, smoothstep(0.0, 0.54, tile.y) * 0.53 + 0.21);
        diffuseColor.a = alpha * smoothstep(0.015, 0.24, tile.y) * 0.82;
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
