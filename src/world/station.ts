import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STATIONS } from '../route/yellowLine';
import { PLATFORM, stationSpan, TUNNEL } from './layout';
import { platformPlan, UP_STAIR } from './platform-plan';
import { MAT } from './materials';
import { sweep, trackToWorld, trackYaw, type ProfilePoint } from './sweep';
import { bakedFixed as baked, surface, texture } from './textures';
import { addTrack } from './tunnel';

const { height: H, edge: E, ceiling: C, trackBay } = PLATFORM;
const FLOOR = TUNNEL.floor;
const TILE = 1.2;

const lit = (color: string, strength: number, map?: THREE.Texture) =>
  new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), map, toneMapped: false });

const floor = baked({
  ...surface('platform-granite'), gloss: 0.62, color: '#a9a194', normalScale: new THREE.Vector2(0.35, 0.35),
});
const compileFloor = floor.onBeforeCompile;
floor.onBeforeCompile = (shader, renderer) => {
  compileFloor.call(floor, shader, renderer);
  // The granite maps cover one tile. Filter the 9 mm grout lines at a distance.
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
    #include <map_fragment>
    vec2 jointDistance = abs(fract(vMapUv + 0.5) - 0.5);
    vec2 jointWidth = max(fwidth(vMapUv), vec2(0.0005));
    vec2 jointCoverage = clamp(0.5 + (vec2(0.00375) - jointDistance) / jointWidth, 0.0, 1.0)
      - clamp(0.5 - (vec2(0.00375) + jointDistance) / jointWidth, 0.0, 1.0);
    jointCoverage = mix(jointCoverage, vec2(0.0075), smoothstep(vec2(0.5), vec2(1.0), jointWidth));
    diffuseColor.rgb *= mix(1.0, 0.53, max(jointCoverage.x, jointCoverage.y));
  `).replace('#include <roughnessmap_fragment>', `
    #include <roughnessmap_fragment>
    roughnessFactor = max(roughnessFactor, 0.38);
  `).replace('#include <lights_fragment_end>', `
    #if defined( RE_IndirectSpecular )
      radiance *= 0.3;
    #endif
    #include <lights_fragment_end>
  `);
};
floor.customProgramCacheKey = () => 'baked-station-granite';

const M = {
  floor,
  nosing: baked({ ...surface('platform-granite'), color: '#a6a19a', normalScale: new THREE.Vector2(0.3, 0.3) }),
  plinth: baked({ ...surface('platform-granite'), color: '#656361', normalScale: new THREE.Vector2(0.45, 0.45) }),
  recess: baked({ color: '#333332', roughness: 0.94 }),
  tactile: baked({ ...surface('tactile'), color: '#c0a992', normalScale: new THREE.Vector2(0.7, 0.7) }),
  yellow: baked({ color: '#e7a300', roughness: 0.63 }),
  wall: baked({ ...surface('station-wall'), color: '#c6c0b6', normalScale: new THREE.Vector2(0.65, 0.65) }),
  ceiling: baked({ ...surface('slat-ceiling'), color: '#777268', normalScale: new THREE.Vector2(0.9, 0.9) }),
  services: baked({ ...surface('tunnel-concrete'), color: '#88847d', normalScale: new THREE.Vector2(0.45, 0.45) }),
  steel: baked({
    ...surface('brushed-steel'), color: '#cdd0d2', metalness: 0.64, roughness: 1,
    normalScale: new THREE.Vector2(0.25, 0.25),
  }),
  trim: baked({ color: '#5b5d5b', metalness: 0.32, roughness: 0.46 }),
  black: baked({ color: '#303336', roughness: 0.72 }),
  white: baked({ color: '#d7d8d6', roughness: 0.57 }),
  steps: baked({ color: '#6a6762', roughness: 0.65 }),
  treads: baked({ color: '#404244', metalness: 0.42, roughness: 0.59 }),
  rubber: baked({ color: '#1d2021', roughness: 0.84 }),
  glass: new THREE.MeshStandardMaterial({
    color: '#a9c8c5', transparent: true, opacity: 0.23, depthWrite: false, side: THREE.DoubleSide,
    forceSinglePass: true, roughness: 0.23, metalness: 0.12,
  }),
  end: baked({ ...surface('tunnel-concrete'), color: '#535250', side: THREE.DoubleSide }),
  lamp: lit('#f3f6ff', 2.55),
  frameLight: lit('#fff2da', 1.65),
};

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const tube = (r: number, h: number, y = 0, sides = 16) =>
  new THREE.CylinderGeometry(r, r, h, sides).translate(0, y, 0);

function template(...parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geometry = parts.length === 1 ? parts[0] : mergeGeometries(parts)!;
  const color = new Float32Array(geometry.getAttribute('position').count * 3).fill(1);
  return geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
}

type Shade = (c: number, point: ProfilePoint) => number;
type Placement = { c: number; right: number; up: number; yaw?: number };

class StationMeshes {
  private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private readonly position = new THREE.Vector3();
  private readonly rotation = new THREE.Matrix4();
  private readonly color = new THREE.Color();

  constructor(private readonly group: THREE.Group, private readonly origin: THREE.Vector3, private readonly shade: Shade) {}

  keep(material: THREE.Material, geometry: THREE.BufferGeometry) {
    const parts = this.parts.get(material);
    if (parts) parts.push(geometry);
    else this.parts.set(material, [geometry]);
  }

  private transform({ c, right, up, yaw = 0 }: Placement) {
    trackToWorld(c, right, up, this.position).sub(this.origin);
    return this.rotation.makeRotationY(trackYaw(c) + yaw).setPosition(this.position);
  }

  place(material: THREE.Material, geometry: THREE.BufferGeometry, at: Placement, light = this.shade(at.c, [at.right, at.up])) {
    const count = geometry.getAttribute('position').count;
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(light), 3));
    this.keep(material, geometry.applyMatrix4(this.transform(at)));
  }

  repeat(material: THREE.Material, geometry: THREE.BufferGeometry, at: Placement[]) {
    if (!at.length) return;
    // The world disposes each streamed piece's geometry. Keep the reusable templates intact.
    const mesh = new THREE.InstancedMesh(geometry.clone(), material, at.length);
    at.forEach((p, i) => {
      mesh.setMatrixAt(i, this.transform(p));
      if (material.vertexColors) {
        const light = this.shade(p.c, [p.right, p.up]);
        mesh.setColorAt(i, this.color.setRGB(light, light, light));
      }
    });
    this.group.add(mesh);
  }

  attach() {
    for (const [material, parts] of this.parts) {
      this.group.add(new THREE.Mesh(parts.length === 1 ? parts[0] : mergeGeometries(parts)!, material));
    }
  }
}

const COLUMN = {
  shaft: template(tube(0.409, C - H - 0.14, (C - H + 0.14) / 2, 28)),
  base: template(tube(0.435, 0.14, 0.07, 28)),
  rings: template(tube(0.413, 0.016, 1.13, 28), tube(0.413, 0.014, 2.70, 28), tube(0.423, 0.038, C - H - 0.019, 28)),
  band: template(tube(0.416, 0.11, 2.11, 28)),
};

const BENCH = {
  seats: template(...[-0.58, 0, 0.58].flatMap((x) => [
    box(0.55, 0.045, 0.44, x, 0.46),
    box(0.55, 0.39, 0.036).rotateX(-0.18).translate(x, 0.695, -0.21),
  ])),
  frame: template(box(1.68, 0.075, 0.05, 0, 0.408, -0.15), ...[-0.66, 0.66].flatMap((x) => [
    box(0.046, 0.42, 0.046, x, 0.215, -0.15),
    box(0.07, 0.035, 0.41, x, 0.023, -0.016),
    box(0.039, 0.033, 0.35, x * 1.34, 0.67, -0.017),
    box(0.039, 0.229, 0.033, x * 1.34, 0.544, 0.147),
  ])),
};
const BIN = {
  shell: template(tube(0.225, 0.79, 0.405, 20)),
  top: template(tube(0.232, 0.075, 0.805, 20), tube(0.157, 0.018, 0.85, 20)),
  opening: template(tube(0.11, 0.006, 0.861, 20)),
};
const CEILING_FIXTURES = {
  speaker: template(tube(0.185, 0.056, -0.027)),
  grille: template(tube(0.154, 0.012, -0.056)),
  cameraMount: template(tube(0.024, 0.18, -0.09), tube(0.14, 0.082, -0.205)),
  dome: template(new THREE.SphereGeometry(0.125, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).translate(0, -0.245, 0)),
};

function canvasTexture(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

const hindiFont = '"Kohinoor Devanagari", "Noto Sans Devanagari", sans-serif';
const englishFont = '"Helvetica Neue", Arial, sans-serif';

function nameSign(index: number) {
  const { name, hindi, accent } = STATIONS[index];
  return lit('#fff', 1.5, canvasTexture(1024, 256, (g) => {
    g.fillStyle = '#15191c';
    g.fillRect(0, 0, 1024, 256);
    g.fillStyle = accent;
    g.fillRect(0, 234, 1024, 22);
    g.fillStyle = '#faf8f2';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `600 91px ${hindiFont}`;
    g.fillText(hindi, 512, 76, 908);
    g.font = `600 77px ${englishFont}`;
    g.fillText(name, 512, 173, 908);
  }));
}

const terminal = STATIONS[STATIONS.length - 1];
const destination = lit('#fff', 1.65, canvasTexture(1024, 256, (g) => {
  g.fillStyle = '#101413';
  g.fillRect(0, 0, 1024, 256);
  g.fillStyle = '#ffc75b';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `600 77px ${englishFont}`;
  g.fillText(terminal.name, 512, 74, 924);
  g.font = `600 83px ${hindiFont}`;
  g.fillText(terminal.hindi, 512, 179, 924);
}));
const stopMarker = lit('#fff', 1.5, canvasTexture(128, 128, (g) => {
  g.fillStyle = '#f2b705';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#24211a';
  g.lineWidth = 3;
  g.strokeRect(5, 5, 118, 118);
  g.fillStyle = '#171713';
  g.font = '700 92px Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('8', 64, 69);
}));

const posters = ['a', 'b', 'c'].map((id) => lit('#fff', 1.5, texture(`poster-${id}`, { repeat: false })));
const stationStyle = STATIONS.map(({ name, accent }, index) => ({
  accent: baked({ color: accent, roughness: 0.53, metalness: 0.18 }),
  sign: nameSign(index),
  slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  muralHeight: 3, // the pipeline crops every mural to 2:1
  mural: undefined as THREE.MeshBasicMaterial | undefined,
}));

function frame(w: number, h: number, depth: number) {
  return box(w + 0.10, h + 0.10, depth, 0, 0, -depth / 2 - 0.006);
}

function cabinet(width: number, height: number, up: number) {
  const hanger = C - up - height / 2;
  return template(box(width + 0.105, height + 0.105, 0.13),
    ...[-0.34, 0.34].map((x) => box(0.035, hanger, 0.035, width * x, (hanger + height) / 2)));
}

const NAME_CASE = cabinet(3.3, 0.825, 3.58);
const DISPLAY_CASE = cabinet(2.95, 0.7375, 3.64);
const NAME_FACE = template(new THREE.PlaneGeometry(3.3, 0.825));
const DISPLAY_FACE = template(new THREE.PlaneGeometry(2.95, 0.7375));
const WALL_NAME_CASE = template(frame(3.38, 0.845, 0.042));
const WALL_NAME_FACE = template(new THREE.PlaneGeometry(3.38, 0.845));

// The cutout follows the track. Leave clearance around the straight stair assembly.
const { halfLength: ACCESS_HALF_LENGTH, halfWidth: ACCESS_HALF_WIDTH, steps: ACCESS_STEPS, rise: ACCESS_RISE } = UP_STAIR;
const LANDING_HEIGHT = H + ACCESS_STEPS * ACCESS_RISE;

function accessBlock(meshes: StationMeshes, at: Placement) {
  const steps: THREE.BufferGeometry[] = [];
  const escalator: THREE.BufferGeometry[] = [];
  const edges: THREE.BufferGeometry[] = [];
  const cladding: THREE.BufferGeometry[] = [];
  const rails: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  const treads = ACCESS_STEPS, rise = ACCESS_RISE, run = UP_STAIR.run;
  const start = UP_STAIR.foot, upper = treads * rise, end = start - treads * run;
  const { x: stairX, width: stairWidth } = UP_STAIR.stairs, { x: escalatorX, width: escalatorWidth } = UP_STAIR.escalator;

  for (let i = 0; i < treads; i++) {
    const z = start - (i + 0.5) * run;
    const y = (i + 1) * rise;
    steps.push(box(stairWidth, rise + 0.045, run, stairX, y - (rise + 0.045) / 2, z));
    escalator.push(box(escalatorWidth, rise + 0.045, run - 0.004, escalatorX, y - (rise + 0.045) / 2, z));
    edges.push(box(stairWidth, 0.006, 0.031, stairX, y + 0.008, z + 0.13),
      box(escalatorWidth, 0.006, 0.018, escalatorX, y + 0.008, z + 0.157));
  }
  steps.push(box(2.94, 0.18, 7.3, -0.06, upper - 0.09, end - 3.65));

  const slope = Math.atan2(upper, start - end);
  const slopeLength = Math.hypot(start - end, upper);
  const slopeZ = (start + end) / 2;
  const slopeBox = (w: number, h: number, x: number, y: number, inset = 0) =>
    box(w, h, slopeLength - inset).rotateX(slope).translate(x, y, slopeZ);
  const handrails: THREE.BufferGeometry[] = [];
  for (const x of [-1.58, -0.01, 0.202, 1.37]) {
    const apron = x === -1.58 ? 0.24 : 0.32;
    const escalatorSide = x > 0;
    const handrail = escalatorSide ? handrails : rails;
    cladding.push(slopeBox(0.115, apron, x, upper / 2 - 0.085), box(0.115, 0.18, 1.23, x, 0.09, start + 0.62));
    if (!escalatorSide) {
      for (let i = 0; i < 9; i++) {
        const t = i / 8, z = start - t * (start - end);
        rails.push(box(0.035, 0.90, 0.05, x, upper * t + 0.46, z));
      }
    }
    glass.push(slopeBox(0.025, 0.77, x, upper / 2 + 0.485, 0.08));
    handrail.push(slopeBox(0.065, 0.058, x, upper / 2 + 0.935));
    handrail.push(box(0.065, 0.058, 0.86, x, 0.935, start + 0.44));
    rails.push(box(0.045, 0.93, 0.045, x, 0.465, start + 0.85));
    glass.push(box(0.025, 0.77, 0.80, x, 0.49, start + 0.43));
    cladding.push(box(0.115, 0.18, 3.24, x, upper + 0.08, end - 1.62));
    glass.push(box(0.025, 0.77, 3.18, x, upper + 0.49, end - 1.62));
    handrail.push(box(0.065, 0.058, 3.24, x, upper + 0.935, end - 1.62));
  }
  edges.push(box(1.04, 0.006, 0.15, escalatorX, 0.008, start + 0.10),
    box(1.04, 0.006, 0.15, escalatorX, upper + 0.008, end - 0.10));
  meshes.place(M.steps, template(...steps), at, 1.25);
  meshes.place(M.treads, template(...escalator), at, 1.25);
  meshes.place(M.yellow, template(...edges), at, 1.25);
  meshes.place(M.steel, template(...cladding), at, 1.28);
  meshes.place(M.trim, template(...rails), at, 1.24);
  meshes.place(M.rubber, template(...handrails), at, 1.24);
  meshes.place(M.glass, template(...glass), at);
}

function endGate(meshes: StationMeshes, at: Placement, width: number) {
  const length = width - 0.42, half = length / 2;
  const posts = [-half, -0.53, 0.53, half];
  const parts = posts.map((p) => box(0.052, 1.19, 0.055, p, 0.595));
  for (const [left, right] of [[-half, -0.545], [-0.515, 0.515], [0.545, half]]) {
    const span = right - left;
    for (const y of [0.20, 1.15]) parts.push(box(span, 0.036, 0.052, (left + right) / 2, y));
    const bars = Math.ceil(span / 0.19);
    for (let i = 1; i < bars; i++) parts.push(box(0.022, 0.94, 0.024, left + span * i / bars, 0.676));
  }
  parts.push(box(0.19, 0.075, 0.072, 0.42, 0.82));
  meshes.place(M.trim, template(...parts), at, 0.78);
}

export function buildStation(index: number): THREE.Group {
  const s = STATIONS[index], style = stationStyle[index], { from, to } = stationSpan(s);
  const group = new THREE.Group(), origin = trackToWorld(from, 0, 0);
  group.position.copy(origin);
  group.name = s.name;
  const dir = s.doors === 'right' ? 1 : -1;
  const island = s.platform === 'island';
  const width = island ? PLATFORM.islandWidth : PLATFORM.sideWidth;
  const far = E + width;
  const mid = (E + far) / 2;
  // Plan dimensions are measured toward the platform, and mirrored at a left-hand station.
  // Side stations have a second, mirrored platform for the other track: `mirror` switches every part to that side.
  let mirror = false;
  const right = (v: number) => dir * (mirror ? other - v : v);
  const hand = () => (mirror ? -dir : dir);
  const other = island ? far + E : -trackBay;
  const nearWall = island ? -2.35 : other - far, farWall = island ? other + 2.35 : far;
  const rows = [E + 1.12, far - 1.12];
  const accessAt = (from + to) / 2;
  const accessStart = accessAt - ACCESS_HALF_LENGTH, accessEnd = accessAt + ACCESS_HALF_LENGTH;
  const cutLeft = mid - ACCESS_HALF_WIDTH, cutRight = mid + ACCESS_HALF_WIDTH;
  const clamp = (n: number) => Math.min(1, Math.max(0, n));

  const shade: Shade = (c, [r, up]) => {
    const own = dir * r, a = island ? own : Math.max(own, other - own);
    const platform = clamp((a - E + 0.75) / 1.15) * (island ? clamp((far - a + 0.75) / 1.15) : 1);
    const lightDistance = Math.min(Math.abs(a - rows[0]), Math.abs(a - rows[1]));
    const pools = 0.55 / (1 + 0.42 * lightDistance ** 2);
    const height = clamp((up - H + 0.06) / 0.36);
    const endShade = 0.71 + 0.29 * clamp(Math.min(c - from, to - c) / 8);
    const wallShade = 0.80 + 0.20 * clamp(Math.min(a - nearWall, farWall - a) / 1.8);
    return (0.45 + height * 0.34 + platform * (0.55 + pools) * (0.82 + 0.18 * height)) * endShade * wallShade;
  };
  const trackShade: Shade = (c, [r, up]) => {
    const floorLight = 0.36 + 0.09 * clamp(Math.min(c - from, to - c) / 8);
    return floorLight + 0.20 * clamp(up / C) * clamp(1 - Math.abs(r) / (farWall - nearWall));
  };
  const meshes = new StationMeshes(group, origin, shade);
  const at = (c: number, a: number, up: number, yaw?: number): Placement => ({ c, right: right(a), up, yaw });
  const profile = (points: ProfilePoint[], material: THREE.Material, flip: boolean,
    uv: [number, number] = [1, 1], start = from, end = to, lighting = shade) => {
    meshes.keep(material, sweep(points.map(([a, y]) => [right(a), y]), start, end, origin, {
      step: 1.2, shade: lighting, uv, flip: flip === (hand() > 0),
    }));
  };
  const flat = (a: number, b: number, y: number, m: THREE.Material, up: boolean,
    uv?: [number, number], start = from, end = to, lighting = shade) => {
    const divisions = Math.max(1, Math.ceil((b - a) / 0.62));
    const points: ProfilePoint[] = Array.from({ length: divisions + 1 }, (_, i) => [a + (b - a) * i / divisions, y]);
    profile(points, m, up, uv, start, end, lighting);
  };
  const wall = (a: number, lo: number, hi: number, m: THREE.Material, towardPlatform: boolean,
    uv?: [number, number], start = from, end = to) => {
    const divisions = Math.max(1, Math.ceil((hi - lo) / 0.6));
    const points: ProfilePoint[] = Array.from({ length: divisions + 1 }, (_, i) => [a, lo + (hi - lo) * i / divisions]);
    profile(points, m, !towardPlatform, uv, start, end);
  };
  const stationsAlong = (offset: number, spacing: number, endMargin = 5) => {
    const points: number[] = [];
    for (let c = from + offset; c < to - endMargin; c += spacing) points.push(c);
    return points;
  };
  const outsideAccess = (c: number, padding = 0) => c < accessStart - padding || c > accessEnd + padding;

  const platformFloor = () => {
  flat(E, far, H, M.floor, true, [TILE, TILE]);
  const platformEdges = island ? [[E, 1], [far, -1]] : [[E, 1]];
  for (const [edge, facing] of platformEdges) {
    const strip = (lo: number, hi: number, y: number, m: THREE.Material, uv?: [number, number], up = true) => {
      const a = edge + lo * facing, b = edge + hi * facing;
      flat(Math.min(a, b), Math.max(a, b), y, m, up, uv);
    };
    strip(-0.014, 0.16, H + 0.007, M.nosing, [1.2, 0.32]);
    strip(-0.014, 0.27, H - 0.145, M.recess, undefined, false);
    wall(edge - 0.014 * facing, H - 0.145, H + 0.007, M.nosing, facing < 0, [1.2, 0.32]);
    wall(edge + 0.27 * facing, FLOOR, H - 0.14, M.recess, facing < 0);
    strip(0.29, 0.395, H + 0.007, M.yellow);
    strip(0.49, 1.09, H + 0.008, M.tactile, [0.6, 0.6]);
  }
  };
  const bothSides = (build: () => void) => { build(); if (!island) { mirror = true; build(); mirror = false; } };
  bothSides(platformFloor);

  for (const track of [0, other]) addTrack(group, from, to, origin, right(track), trackShade);
  // Fill the space alongside the track slabs and under the platform overhang.
  flat(nearWall, farWall, FLOOR - 0.007, MAT.slab, true, [3, 3], from, to, trackShade);
  for (const [a, inward] of [[nearWall, 1], [farWall, -1]]) {
    wall(a, FLOOR, C + 0.10, M.wall, inward > 0, [2.4, 1.95]);
    wall(a + inward * 0.012, 1.92, 2.28, M.yellow, inward > 0);
    const base = !island && a === farWall ? H : FLOOR;
    wall(a + inward * 0.018, base, base + 0.15, M.plinth, inward > 0, [1.2, 0.36]);
  }

  // The cable trays and conductor sit under the concrete services ceiling over each track bay.
  flat(island ? nearWall : other - E, E, C + 0.015, M.services, false, [3, 3]);
  if (island) flat(far, farWall, C + 0.015, M.services, false, [3, 3]);
  for (const track of [0, other]) {
    const rack = track - 1.03;
    flat(rack - 0.28, rack + 0.28, C - 0.115, M.trim, false);
    for (const side of [-1, 1]) {
      const a = rack + side * 0.28;
      wall(a, C - 0.115, C + 0.025, M.trim, side > 0);
    }
    for (const dx of [-0.15, 0, 0.15]) {
      flat(rack + dx - 0.025, rack + dx + 0.025, C - 0.135, M.black, false);
    }
    meshes.repeat(M.services, template(box(0.79, 0.15, 0.095)),
      stationsAlong(1.5, 3.6, 0.5).map((c) => at(c, rack, C - 0.053)));
  }

  const platformFittings = () => {
  // Use the same chainage samples on either side of the opening so its curved seams meet.
  for (const [start, end] of [[from, accessStart], [accessStart, accessEnd], [accessEnd, to]]) {
    flat(E, cutLeft, C, M.ceiling, false, [1.26, 2.4], start, end);
    flat(cutRight, far, C, M.ceiling, false, [1.26, 2.4], start, end);
  }
  flat(cutLeft, cutRight, C, M.ceiling, false, [1.26, 2.4], from, accessStart);
  flat(cutLeft, cutRight, C, M.ceiling, false, [1.26, 2.4], accessEnd, to);
  // Box the opening up to the upper landing, with solid end returns.
  const shaftTop = H + 7.5;
  for (const [a, inward] of [[cutLeft, 1], [cutRight, -1]]) {
    wall(a, C, shaftTop, M.wall, inward > 0, [2.4, 1.95], accessStart, accessEnd);
    wall(a + inward * 0.009, C, C + 0.19, M.trim, inward > 0, undefined, accessStart, accessEnd);
  }
  meshes.place(M.wall, box(cutRight - cutLeft, shaftTop - C, 0.10),
    at(accessStart, mid, (C + shaftTop) / 2), 0.92);
  const exitWidth = 2.75, exitHeight = 2.15;
  const returnWidth = ACCESS_HALF_WIDTH - exitWidth / 2;
  meshes.place(M.wall, template(
    box(exitWidth, LANDING_HEIGHT - C, 0.10, 0, (C + LANDING_HEIGHT) / 2),
    box(exitWidth, shaftTop - LANDING_HEIGHT - exitHeight, 0.10, 0, (shaftTop + LANDING_HEIGHT + exitHeight) / 2),
    ...[-1, 1].map((side) => box(returnWidth, shaftTop - C, 0.10,
      side * (exitWidth + returnWidth) / 2, (C + shaftTop) / 2)),
  ), at(accessEnd, mid, 0), 0.92);
  const passageEnd = accessEnd + 3.75;
  wall(mid - exitWidth / 2, LANDING_HEIGHT, shaftTop, M.services, true, [3, 3], accessEnd, passageEnd);
  wall(mid + exitWidth / 2, LANDING_HEIGHT, shaftTop, M.services, false, [3, 3], accessEnd, passageEnd);
  meshes.place(M.end, box(exitWidth, shaftTop - LANDING_HEIGHT, 0.12),
    at(passageEnd, mid, (shaftTop + LANDING_HEIGHT) / 2), 0.43);
  flat(mid - exitWidth / 2, mid + exitWidth / 2, shaftTop, M.services, false, [3, 3], accessEnd, passageEnd);
  flat(cutLeft, cutRight, shaftTop, M.services, false, [3, 3], accessStart, accessEnd);

  for (const row of rows) {
    flat(row - 0.10, row + 0.10, C - 0.043, M.trim, false);
    for (const side of [-1, 1]) wall(row + side * 0.10, C - 0.043, C + 0.012, M.trim, side > 0);
    flat(row - 0.066, row + 0.066, C - 0.052, M.lamp, false);
  }

  const plan = platformPlan(index), columns = plan.columns.map((c) => at(c, mid, H));
  meshes.repeat(M.steel, COLUMN.shaft, columns);
  meshes.repeat(M.plinth, COLUMN.base, columns);
  meshes.repeat(M.trim, COLUMN.rings, columns);
  meshes.repeat(style.accent, COLUMN.band, columns);
  const furniture = plan.benches;
  const benches = furniture.flatMap((c) => {
    const points = [at(c, mid + 0.32, H, (island ? hand() : -hand()) * Math.PI / 2)];
    if (island) points.push(at(c, mid - 0.32, H, -hand() * Math.PI / 2));
    return points;
  });
  meshes.repeat(M.steel, BENCH.seats, benches);
  meshes.repeat(M.trim, BENCH.frame, benches);
  const bins = furniture.map((c) => at(c + 2.25, mid, H));
  meshes.repeat(M.steel, BIN.shell, bins);
  meshes.repeat(M.trim, BIN.top, bins);
  meshes.repeat(M.black, BIN.opening, bins);
  const speakers = stationsAlong(18, 29).filter((c) => outsideAccess(c, 0.5)).map((c) => at(c, E + 1.57, C));
  meshes.repeat(M.white, CEILING_FIXTURES.speaker, speakers);
  meshes.repeat(M.trim, CEILING_FIXTURES.grille, speakers);
  const cameras = stationsAlong(12, 54).filter((c) => outsideAccess(c, 0.5)).map((c) => at(c, far - 1.58, C));
  meshes.repeat(M.white, CEILING_FIXTURES.cameraMount, cameras);
  meshes.repeat(M.black, CEILING_FIXTURES.dome, cameras);
  accessBlock(meshes, at(accessAt, mid, H));

  const hang = (chainages: number[], a: number, up: number, body: THREE.BufferGeometry,
    plane: THREE.BufferGeometry, material: THREE.Material) => {
    meshes.repeat(M.trim, body, chainages.map((c) => at(c, a, up)));
    meshes.repeat(material, plane, chainages.flatMap((c) => [at(c - 0.071, a, up), at(c + 0.071, a, up, Math.PI)]));
  };
  hang(stationsAlong(23, 36).filter((c) => outsideAccess(c, 1)), E + 2.06, 3.58, NAME_CASE, NAME_FACE, style.sign);
  hang(stationsAlong(43, 55).filter((c) => outsideAccess(c, 1)), far - 2.1, 3.64, DISPLAY_CASE, DISPLAY_FACE, destination);
  };
  bothSides(platformFittings);

  // On a side station's far platform these hang on its back wall, clear of the seats.
  const oppositeWalls = island ? [[nearWall, 1], [farWall, -1]] : [[nearWall, 1]];
  const mural = style.mural ??= new THREE.MeshBasicMaterial({ map: texture(`mural-${style.slug}`, { repeat: false }), color: '#dfdbd2' });
  for (const [a, inward] of oppositeWalls) {
    const yaw = dir * inward * Math.PI / 2;
    const names = stationsAlong(14, 24).map((c) => at(c, a + inward * 0.13, island ? 2.83 : 3.3, yaw));
    meshes.repeat(M.trim, WALL_NAME_CASE, names);
    meshes.repeat(style.sign, WALL_NAME_FACE, names);
    for (const c of stationsAlong(26, 48)) {
      const location = at(c, a + inward * 0.24, island ? 2.53 : 2.85, yaw);
      meshes.place(M.trim, frame(6, style.muralHeight, 0.13), location);
      meshes.place(mural, new THREE.PlaneGeometry(6, style.muralHeight), location);
    }
  }
  const posterLocations = stationsAlong(45, 48);
  posters.forEach((poster, i) => {
    for (let n = i; n < posterLocations.length; n += posters.length) {
      for (const [a, inward] of island ? oppositeWalls : [[farWall, -1]]) {
        const location = at(posterLocations[n], a + inward * 0.14, 2.47, dir * inward * Math.PI / 2);
        meshes.place(M.trim, frame(0.95, 1.425, 0.06), location);
        meshes.place(poster, new THREE.PlaneGeometry(0.95, 1.425), location);
        meshes.place(M.frameLight, box(0.91, 0.018, 0.025, 0, 0.748, -0.012), location);
      }
    }
  });

  const marker = at(s.chainage + 3.5, -1.95, 2.2, trackYaw(s.chainage) - trackYaw(s.chainage + 3.5));
  meshes.place(M.black, frame(0.55, 0.55, 0.045), marker);
  meshes.place(stopMarker, new THREE.PlaneGeometry(0.55, 0.55), marker);

  // The end walls cut cleanly around both track bores.
  const lo = Math.min(right(nearWall), right(farWall)), hi = Math.max(right(nearWall), right(farWall));
  const shape = new THREE.Shape([
    new THREE.Vector2(lo - 0.5, FLOOR - 0.3), new THREE.Vector2(hi + 0.5, FLOOR - 0.3),
    new THREE.Vector2(hi + 0.5, C + 1), new THREE.Vector2(lo - 0.5, C + 1),
  ]);
  // The track bays run straight on into the twin-track halls either side of the station.
  for (const [a, b] of island ? [[nearWall + 0.01, E], [far, farWall - 0.01]] : [[other - E, E]]) {
    const [x1, x2] = [right(a), right(b)].sort((m, n) => m - n);
    shape.holes.push(new THREE.Path([[x1, FLOOR], [x2, FLOOR], [x2, C + 0.04], [x1, C + 0.04]].map(([x, y]) => new THREE.Vector2(x, y))));
  }
  for (const c of [from, to]) {
    const end = new THREE.ShapeGeometry(shape);
    const uv = end.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3, uv.getY(i) / 3);
    meshes.place(M.end, end, at(c, 0, 0), 0.45);
  }
  bothSides(() => { endGate(meshes, at(from + 0.72, mid, H), width); endGate(meshes, at(to - 0.72, mid, H), width); });
  meshes.attach();
  return group;
}
