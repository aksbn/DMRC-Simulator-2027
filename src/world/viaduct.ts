import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { elevationAt, headingAt, positionAt, TUNNEL_BELOW, VIADUCT_FROM } from '../route/track';
import { STATIONS } from '../route/yellowLine';
import { daylit } from './daylight';
import { GAUGE, otherTrackAt, stationSpan, TUNNEL, VIADUCT, CONTACT } from './layout';
import { trackToWorld, type ProfilePoint } from './sweep';
import { surface } from './textures';
import { emblem } from './livery';
import { BORE } from './tunnel';

type Shade = (c: number, p: ProfilePoint) => number;
type Offset = (c: number) => number;
type Profile = readonly ProfilePoint[];
type Range = readonly [from: number, to: number];

const { left: LEFT, slab: SLAB, girder: GIRDER, otherTrack: OTHER, pierSpacing, mastSpacing } = VIADUCT;
const FLOOR = TUNNEL.floor;
export const OPEN_FLOOR = -0.42;
const WALK = 0.07;
const PARAPET = 0.49;
const WALL = 0.24;
const WIRE = CONTACT.open;
const BORE_WIRE = CONTACT.tunnel;
/** The masts were measured for a wire at 4.7 m; they stand this much taller. */
const LIFT = WIRE - 4.7;
const WIRE_RADIUS = 0.008;
const ISLAND_EASE = 120;
const PORTAL_EASE = 25;
const open: Shade = () => 1;
const underside: Shade = () => 0.25;
const firstTrack: Offset = () => 0;
const smooth = (t: number) => {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
const mix = THREE.MathUtils.lerp;
const islandSpans = STATIONS.filter((s) => s.elevated && s.platform === 'island')
  .map((s) => ({ ...stationSpan(s), offset: otherTrackAt(s) }));

function crossing(a: number, b: number, level: number) {
  const goingDown = elevationAt(a) > level;
  for (let i = 0; i < 40; i++) {
    const c = (a + b) / 2;
    if ((elevationAt(c) > level) === goingDown) a = c;
    else b = c;
  }
  return (a + b) / 2;
}

const ramps = STATIONS.slice(1).flatMap((s, i) => {
  const previous = STATIONS[i];
  if (s.elevated === previous.elevated) return [];
  const a = previous.chainage, b = stationSpan(s).from;
  const portal = crossing(a, b, TUNNEL_BELOW), abutment = crossing(a, b, VIADUCT_FROM);
  return [{ portal, abutment, side: Math.sign(abutment - portal) }];
});

/** Second track centre on the open alignment, including the island and the twin-bore approaches. */
export function openTrackOffsetAt(c: number): number {
  for (const island of islandSpans) {
    const distance = Math.max(island.from - c, c - island.to, 0);
    if (distance < ISLAND_EASE) return mix(island.offset, OTHER, smooth(distance / ISLAND_EASE));
  }
  for (const { portal, side } of ramps) {
    const distance = (c - portal) * side;
    if (distance >= -0.01 && distance < PORTAL_EASE) {
      return mix(otherTrackAtBore, OTHER, smooth(distance / PORTAL_EASE));
    }
  }
  return OTHER;
}

const otherTrackAtBore = 6.4;
export const openRightAt = (c: number) => VIADUCT.right + openTrackOffsetAt(c) - OTHER;

export function chainageRepeats(from: number, to: number, pitch: number, phase = 0): number[] {
  const first = Math.ceil((from - phase) / pitch - 1e-9);
  const end = Math.ceil((to - phase) / pitch - 1e-9);
  const chainages: number[] = [];
  for (let i = first; i < end; i++) chainages.push(i * pitch + phase);
  return chainages;
}

function rows(from: number, to: number, pitch: number, breaks: number[] = []): number[] {
  return [from, ...chainageRepeats(from, to, pitch), ...breaks, to]
    .sort((a, b) => a - b)
    .filter((c, i, all) => c >= from && c <= to && (!i || c - all[i - 1] > 1e-8));
}

export const openBox = (w: number, h: number, d: number, x = 0, y = 0, z = 0) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z);

export function openTemplate(...parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = parts.length === 1 ? parts[0] : mergeGeometries(parts)!;
  return g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(1), 3));
}

export function openBeam(a: THREE.Vector3, b: THREE.Vector3, width: number, depth = width) {
  const axis = b.clone().sub(a);
  return openBox(width, axis.length(), depth)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()))
    .translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

export interface OpenPlacement {
  c: number;
  right: number;
  up: number;
  yaw?: number;
  scaleY?: number;
  light?: number;
}

interface Section {
  x: number;
  y: number;
  z: number;
  cos: number;
  sin: number;
}

/** Cross-sections share an absolute row grid and a piece-local origin. */
export class OpenMeshes {
  private readonly sections = new Map<number, Section>();
  private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private readonly matrix = new THREE.Matrix4();
  private readonly color = new THREE.Color();

  constructor(readonly group: THREE.Group, readonly origin: THREE.Vector3) {}

  private section(c: number): Section {
    let s = this.sections.get(c);
    if (!s) {
      const p = positionAt(c), h = headingAt(c);
      s = { x: p.x - this.origin.x, y: p.y - this.origin.y, z: p.z - this.origin.z,
        cos: -Math.cos(h), sin: -Math.sin(h) };
      this.sections.set(c, s);
    }
    return s;
  }

  private placement({ c, right, up, yaw = 0, scaleY = 1 }: OpenPlacement) {
    const { x, y, z, cos, sin } = this.section(c);
    const a = cos * Math.cos(yaw) - sin * Math.sin(yaw);
    const b = sin * Math.cos(yaw) + cos * Math.sin(yaw);
    return this.matrix.set(a, 0, b, x + right * cos, 0, scaleY, 0, y + up,
      -b, 0, a, z - right * sin, 0, 0, 0, 1);
  }

  private keep(material: THREE.Material, g: THREE.BufferGeometry) {
    const parts = this.parts.get(material);
    if (parts) parts.push(g);
    else this.parts.set(material, [g]);
  }

  place(material: THREE.Material, geometry: THREE.BufferGeometry, at: OpenPlacement) {
    const count = geometry.getAttribute('position').count;
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(at.light ?? 1), 3));
    this.keep(material, geometry.applyMatrix4(this.placement(at)));
  }

  repeat(material: THREE.Material, template: THREE.BufferGeometry, points: OpenPlacement[]) {
    if (!points.length) return;
    // Streamed pieces own their geometry and can be disposed independently of the templates.
    const mesh = new THREE.InstancedMesh(template.clone(), material, points.length);
    for (const [i, at] of points.entries()) {
      mesh.setMatrixAt(i, this.placement(at));
      if (material.vertexColors) {
        const light = at.light ?? 1;
        mesh.setColorAt(i, this.color.setRGB(light, light, light));
      }
    }
    this.group.add(mesh);
  }

  profile(chainages: number[], profile: Profile | ((c: number) => Profile), material: THREE.Material,
    shade: Shade = open, uvScale: ProfilePoint = [1, 1], offset: Offset = firstTrack, rounded = false) {
    if (chainages.length < 2) return;
    const sample = typeof profile === 'function' ? profile : () => profile;
    const faces = sample(chainages[0]).length - 1;
    const columns = rounded ? faces + 1 : faces * 2;
    const count = columns * chainages.length;
    const positions = new Float32Array(count * 3), colors = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2);
    const Index = count > 65535 ? Uint32Array : Uint16Array;
    const indices = new Index((chainages.length - 1) * faces * 6);
    let vertex = 0, face = 0;
    for (const c of chainages) {
      const { x, y, z, cos, sin } = this.section(c);
      const points = sample(c), shift = offset(c);
      let distance = 0;
      for (let i = 0; i <= faces; i++) {
        if (i > 0) distance += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
        const [r, up] = points[i], right = r + shift;
        const light = shade(c, shift === 0 ? points[i] : [right, up]);
        const copies = !rounded && i > 0 && i < faces ? 2 : 1;
        for (let copy = 0; copy < copies; copy++) {
          const j = vertex * 3, t = vertex * 2;
          positions[j] = x + right * cos;
          positions[j + 1] = y + up;
          positions[j + 2] = z - right * sin;
          uv[t] = c / uvScale[0];
          uv[t + 1] = distance / uvScale[1];
          colors[j] = colors[j + 1] = colors[j + 2] = light;
          vertex++;
        }
      }
      if (vertex === count) break;
      for (let i = 0; i < faces; i++) {
        const a = vertex - columns + (rounded ? i : i * 2), b = a + 1, d = a + columns;
        indices[face++] = a;
        indices[face++] = b;
        indices[face++] = d;
        indices[face++] = b;
        indices[face++] = d + 1;
        indices[face++] = d;
      }
    }
    const g = new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(positions, 3))
      .setAttribute('color', new THREE.BufferAttribute(colors, 3))
      .setAttribute('uv', new THREE.BufferAttribute(uv, 2))
      .setIndex(new THREE.BufferAttribute(indices, 1));
    g.computeVertexNormals();
    this.keep(material, g);
  }

  attach() {
    for (const [material, parts] of this.parts) {
      this.group.add(new THREE.Mesh(parts.length === 1 ? parts[0] : mergeGeometries(parts)!, material));
    }
  }
}

const concrete = surface('tunnel-concrete');
const slab = surface('track-slab');
/** Sun-bleached concrete. The strengths bring it to the sandy tones measured in footage shot from a Delhi train. */
const bleached = (hex: string, strength: number) => new THREE.Color(hex).multiplyScalar(strength);
const M = {
  concrete: daylit({ ...concrete, color: bleached('#b8aa8e', 1.3), normalScale: new THREE.Vector2(0.28, 0.28) }),
  retaining: daylit({ ...concrete, color: bleached('#afa58f', 1.65), normalScale: new THREE.Vector2(0.38, 0.38) }),
  plinth: daylit({ ...slab, color: bleached('#aa9d86', 1.8), normalScale: new THREE.Vector2(0.43, 0.43) }),
  strip: daylit({ ...concrete, color: '#d2c4a4', normalScale: new THREE.Vector2(0.3, 0.3) }),
  rail: daylit({ color: '#645b53', metalness: 0.46, roughness: 0.59 }),
  running: daylit({ color: '#bbb9b0', metalness: 0.62, roughness: 0.29 }),
  hardware: daylit({ color: '#52514d', metalness: 0.34, roughness: 0.69 }),
  cable: daylit({ color: '#444440', roughness: 0.92 }),
  trough: daylit({ color: '#59564e', roughness: 0.96 }),
  debris: daylit({ color: '#887b68', roughness: 1 }),
  joint: daylit({ color: '#625b50', roughness: 0.94 }),
  white: daylit({ color: '#d8d9d3', roughness: 0.58, metalness: 0.16 }),
  // Yellow Line railings are painted light blue.
  railing: daylit({ color: '#76a3be', roughness: 0.5, metalness: 0.1 }),
  metal: daylit({ color: '#858b8b', metalness: 0.39, roughness: 0.52 }),
  darkMetal: daylit({ color: '#4c504f', metalness: 0.29, roughness: 0.71 }),
  cabinet: daylit({ color: '#929591', metalness: 0.18, roughness: 0.66 }),
  ceramic: daylit({ color: '#6c5141', roughness: 0.41 }),
  contact: daylit({ color: '#918272', metalness: 0.47, roughness: 0.37 }),
  earth: daylit({ color: '#80725d', roughness: 1 }),
  portal: daylit({ ...concrete, color: '#a7a196', normalScale: new THREE.Vector2(0.45, 0.45), side: THREE.DoubleSide }),
  bore: daylit({ ...concrete, color: '#726f66', normalScale: new THREE.Vector2(0.35, 0.35) }),
  black: daylit({ color: '#161715', roughness: 1, side: THREE.DoubleSide }),
};

const RAIL: Profile = [
  [0.034, -0.002], [0.035, -0.013], [0.031, -0.032], [0.011, -0.042],
  [0.009, -0.100], [0.060, -0.116], [0.062, -0.130], [-0.062, -0.130],
  [-0.060, -0.116], [-0.009, -0.100], [-0.011, -0.042], [-0.031, -0.032],
  [-0.035, -0.013], [-0.034, -0.002],
];
const RUNNING: Profile = [[-0.034, -0.002], [-0.026, 0], [0.026, 0], [0.034, -0.002]];
const BLOCK = openTemplate(openBox(0.32, 0.063, 0.26, 0, -0.1825));
const FASTENER = openTemplate(openBox(0.235, 0.028, 0.17, 0, -0.143),
  openBox(0.064, 0.025, 0.078, -0.089, -0.118), openBox(0.064, 0.025, 0.078, 0.089, -0.118));

// Raised strips along the inner side of each rail, cast in lengths: they would hold a derailed train on the deck.
const STRIP_LENGTH = 4.2, STRIP_AT = 0.52;
const STRIP = (() => {
  const top = 0.03, foot = OPEN_FLOOR - 0.02, w = 0.105, cut = 0.018, l = STRIP_LENGTH - 0.08;
  const outline = new THREE.Shape([[-w, foot], [w, foot], [w, top - cut], [w - cut, top], [-w + cut, top], [-w, top - cut]].map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(outline, { depth: l, bevelEnabled: false }).translate(0, 0, -l / 2);
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) { const side = Math.abs(n.getX(i)) > 0.7; uv.setXY(i, Math.abs(n.getZ(i)) > 0.7 ? p.getX(i) / 3 : p.getZ(i) / 3, (side ? p.getY(i) : p.getX(i)) / 3); }
  return openTemplate(g);
})();

function tracks(meshes: OpenMeshes, from: number, to: number, offsets: Offset[], shade: Shade, floor: Offset = () => OPEN_FLOOR) {
  const grid = rows(from, to, 1.5);
  const fastenings = chainageRepeats(from, to, 0.7);
  const bearings: OpenPlacement[] = [], strips: OpenPlacement[] = [];
  for (const offset of offsets) {
    meshes.profile(grid, (c) => [[-1.33, floor(c)], [-1.26, -0.205], [-0.126, -0.205]], M.plinth, shade, [3, 3], offset);
    meshes.profile(grid, (c) => [[0.126, -0.205], [1.26, -0.205], [1.33, floor(c)]], M.plinth, shade, [3, 3], offset);
    meshes.profile(grid, (c) => [[-0.126, -0.205], [-0.096, floor(c) + 0.007], [0.096, floor(c) + 0.007], [0.126, -0.205]],
      M.trough, shade, [1, 1], offset);
    for (const side of [-1, 1]) {
      const railAt = (c: number) => offset(c) + side * GAUGE / 2;
      meshes.profile(grid, RAIL, M.rail, shade, [1, 1], railAt);
      meshes.profile(grid, RUNNING, M.running, shade, [1, 1], railAt);
      for (const c of chainageRepeats(from, to, STRIP_LENGTH, STRIP_LENGTH / 2)) {
        const right = offset(c) + side * STRIP_AT;
        strips.push({ c, right, up: 0, light: shade(c, [right, 0]) });
      }
      for (const c of fastenings) {
        const right = railAt(c);
        bearings.push({ c, right, up: 0, light: shade(c, [right, -0.13]) });
      }
    }
  }
  meshes.repeat(M.strip, STRIP, strips);
  meshes.repeat(M.plinth, BLOCK, bearings);
  meshes.repeat(M.hardware, FASTENER, bearings);
}

/** Adds an open slab track and its overhead wire, in the caller's local coordinates. */
export function addOpenTrack(g: THREE.Group, from: number, to: number, origin: THREE.Vector3, offset: number, shade: Shade): void {
  const meshes = new OpenMeshes(g, origin);
  const track = () => offset;
  tracks(meshes, from, to, [track], shade);
  overhead(meshes, from, to, [track], shade);
  meshes.attach();
}

const tube = (top: number, bottom: number, height: number, y = 0, sides = 10) =>
  new THREE.CylinderGeometry(top, bottom, height, sides).translate(0, y, 0);
const at = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);

const POST = openTemplate(openBox(0.067, 0.94, 0.067, 0, 0.47), openBox(0.14, 0.016, 0.14, 0, 0.013));
const BAR = openTemplate(openBox(0.021, 0.80, 0.025, 0, 0.43));

function capProfile(r: number, low: number, high: number): Profile {
  return [[r - WALL / 2, low], [r - WALL / 2, high - 0.045], [r - WALL / 2 + 0.039, high],
    [r + WALL / 2 - 0.039, high], [r + WALL / 2, high - 0.045], [r + WALL / 2, low]];
}

const FLAT_TOP: Offset = () => PARAPET;
let cast: THREE.Material | undefined;
/** The emblem as a shadowed relief in bare concrete. */
function castEmblem() {
  if (cast) return cast;
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!;
  emblem(g, 125, 124, 118, '#d9cfba'); emblem(g, 129, 130, 118, '#6f6656');
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return (cast = daylit({ map, roughness: 0.95, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
}

export function addOpenGuard(meshes: OpenMeshes, from: number, to: number, edges: Offset[],
  top: Offset = FLAT_TOP, base: Offset = () => SLAB, shade: Shade = open) {
  const grid = rows(from, to, 1.5);
  const posts: OpenPlacement[] = [], bars: OpenPlacement[] = [];
  // The metro's round emblem is cast into the outer face of the parapet beside every pier.
  if (top === FLAT_TOP && edges.length === 2) edges.forEach((edge, i) => {
    const out = i ? 1 : -1;
    for (const c of chainageRepeats(from, to, pierSpacing, 4)) meshes.place(castEmblem(), new THREE.PlaneGeometry(0.62, 0.62).rotateY(out * Math.PI / 2), { c, right: edge(c) + out * (WALL / 2 + 0.004), up: 0.02, light: 0.95 });
  });
  for (const edge of edges) {
    meshes.profile(grid, (c) => capProfile(edge(c), base(c), top(c)), M.retaining, shade, [3, 2]);
    for (const h of [0.053, 0.886]) {
      meshes.profile(grid, (c) => {
        const r = edge(c), y = top(c) + h;
        return [[r - 0.024, y - 0.02], [r - 0.024, y + 0.02], [r + 0.024, y + 0.02],
          [r + 0.024, y - 0.02], [r - 0.024, y - 0.02]];
      }, M.railing, shade);
    }
    for (const c of chainageRepeats(from, to, 1.8)) {
      const right = edge(c), up = top(c);
      posts.push({ c, right, up, light: shade(c, [right, up + 0.45]) });
    }
    for (const c of chainageRepeats(from, to, 0.15, 0.075)) {
      const right = edge(c), up = top(c);
      bars.push({ c, right, up, light: shade(c, [right, up + 0.45]) });
    }
  }
  meshes.repeat(M.railing, POST, posts);
  meshes.repeat(M.railing, BAR, bars);
}

const leftGuard: Offset = () => LEFT + WALL / 2;
const rightGuard: Offset = (c) => openRightAt(c) - WALL / 2;
const RAMP_WALL_TOP = (c: number) => Math.max(PARAPET, 1.1 - elevationAt(c));

const SHAFT = openTemplate(tube(0.73, 0.89, 1, 0.5, 16));
const PIER_HEAD = openTemplate(new THREE.LatheGeometry([
  new THREE.Vector2(0, -1.32), new THREE.Vector2(0.73, -1.32), new THREE.Vector2(0.79, -1.03),
  new THREE.Vector2(0.96, -0.75), new THREE.Vector2(1.29, -0.51), new THREE.Vector2(1.87, -0.31),
  new THREE.Vector2(2.04, -0.22), new THREE.Vector2(2.08, -0.05), new THREE.Vector2(2.04, 0),
  new THREE.Vector2(0, 0),
], 20));
const BEARING = openTemplate(openBox(0.94, 0.16, 0.70, -1.06, -0.08),
  openBox(0.94, 0.16, 0.70, 1.06, -0.08));

export interface DeckOpening { from: number; to: number; left: number; right: number }

function deckUnderside(c: number, groove = 0): Profile {
  const right = openRightAt(c), mid = openTrackOffsetAt(c) / 2;
  const leftKnee = LEFT + (mid - LEFT) * 0.53, rightKnee = right - (right - mid) * 0.53;
  return [
    [LEFT + groove, SLAB + groove], [LEFT + 0.19 + groove, SLAB - 0.18 + groove],
    [leftKnee, SLAB - 1.48 + groove], [leftKnee + 0.30, SLAB - GIRDER + groove],
    [rightKnee - 0.30, SLAB - GIRDER + groove], [rightKnee, SLAB - 1.48 + groove],
    [right - 0.19 - groove, SLAB - 0.18 + groove], [right - groove, SLAB + groove],
  ];
}

function undersideAt(profile: Profile, right: number) {
  const i = profile.findIndex(([r]) => r >= right);
  const [a, low] = profile[i - 1], [b, high] = profile[i];
  return mix(low, high, (right - a) / (b - a));
}

/** Shared continuous box girder beneath the running lines and through elevated stations. */
export function addViaductDeck(meshes: OpenMeshes, from: number, to: number, shade: Shade = open, opening?: DeckOpening) {
  const ranges: Range[] = opening ? [[from, opening.from], [opening.from, opening.to], [opening.to, to]] : [[from, to]];
  for (const [start, end] of ranges) {
    const joints = [0, -0.021, 0.021].flatMap((phase) => chainageRepeats(start, end, pierSpacing, phase));
    const grid = rows(start, end, 1.5, joints);
    const groove = (c: number) => Math.max(0, 1 - Math.abs(c - Math.round(c / pierSpacing) * pierSpacing) / 0.021);
    const bottom = (c: number) => deckUnderside(c, groove(c) * 0.018);
    const soffitShade: Shade = (c, [r, y]) => (1 - 0.46 * groove(c)) *
      (0.25 + 0.48 * smooth((y - SLAB + GIRDER) / GIRDER) * smooth(Math.abs(r - openTrackOffsetAt(c) / 2) / 4));
    const lipShade: Shade = (c, p) => shade(c, p) * (1 - 0.52 * groove(c));
    const shell = (c: number) => {
      const p = bottom(c), a = p[0][0], b = p[p.length - 1][0];
      return [[b, OPEN_FLOOR], ...p.slice().reverse(), [a, OPEN_FLOOR]] as Profile;
    };
    if (opening && start === opening.from) {
      const { left, right } = opening;
      for (const [edge, wing] of [[left, -1], [right, 1]]) {
        meshes.profile(grid, (c) => {
          const p = shell(c);
          const inner: ProfilePoint[] = [[edge, undersideAt(bottom(c), edge)], [edge, OPEN_FLOOR]];
          const side = p.filter(([r]) => (r - edge) * wing > 0);
          return wing < 0 ? [...inner.slice().reverse(), ...side] : [...side, ...inner];
        }, M.concrete, soffitShade, [4.5, 3]);
        meshes.profile(grid, (c) => wing < 0 ? [[LEFT, OPEN_FLOOR], [edge, OPEN_FLOOR]]
          : [[edge, OPEN_FLOOR], [openRightAt(c), OPEN_FLOOR]], M.plinth, lipShade, [3, 3]);
      }
      for (const c of [start, end]) {
        const p = bottom(c);
        const face = [[left, OPEN_FLOOR], [right, OPEN_FLOOR], [right, undersideAt(p, right)],
          ...p.filter(([r]) => r > left && r < right).slice().reverse(), [left, undersideAt(p, left)]];
        meshes.place(M.portal, new THREE.ShapeGeometry(new THREE.Shape(face.map(([r, y]) => new THREE.Vector2(r, y)))),
          { c, right: 0, up: 0, light: 0.26 });
      }
    } else {
      meshes.profile(grid, shell, M.concrete, soffitShade, [4.5, 3]);
      meshes.profile(grid, (c) => [[LEFT, OPEN_FLOOR], [openRightAt(c), OPEN_FLOOR]], M.plinth, lipShade, [3, 3]);
    }
  }
  const shafts: OpenPlacement[] = [], heads: OpenPlacement[] = [], bearings: OpenPlacement[] = [];
  for (const c of chainageRepeats(from, to, pierSpacing)) {
    const right = openTrackOffsetAt(c) / 2, up = SLAB - GIRDER;
    const base = -elevationAt(c) - 0.14;
    const top = up - 0.16 - 1.31;
    if (top > base + 0.05) shafts.push({ c, right, up: base, scaleY: top - base, light: 0.59 });
    heads.push({ c, right, up: up - 0.16, light: 0.37 });
    bearings.push({ c, right, up, light: 0.28 });
  }
  meshes.repeat(M.retaining, SHAFT, shafts);
  meshes.repeat(M.concrete, PIER_HEAD, heads);
  meshes.repeat(M.darkMetal, BEARING, bearings);
}

const wireSection = (y: number, radius: number): Profile => [
  [-radius, y], [-radius * 0.58, y + radius], [radius * 0.58, y + radius],
  [radius, y], [radius * 0.58, y - radius], [-radius * 0.58, y - radius], [-radius, y],
];
const DROPPER = openTemplate(tube(0.0055, 0.0055, 1, 0.5, 4));
const MAST = openTemplate(openBox(0.144, 6.30 + LIFT, 0.14, 0, (6.30 + LIFT) / 2), openBox(0.20, 0.037, 0.198, 0, 6.30 + LIFT),
  openBox(0.33, 0.074, 0.33, 0, 0.037), openBox(0.23, 0.16, 0.24, 0, 0.12));
const ARM = openTemplate(
  openBeam(at(0, 5.89 + LIFT), at(2.49, 5.89 + LIFT, -0.12), 0.052),
  openBeam(at(0, 4.91 + LIFT), at(2.33, 5.89 + LIFT, -0.12), 0.045),
  openBeam(at(1.49, 5.55 + LIFT, -0.08), at(2.49, 4.80 + LIFT, -0.12), 0.027),
  openBeam(at(2.49, 4.80 + LIFT, -0.12), at(2.49, 4.63 + LIFT, 0), 0.023),
  openBox(0.20, 0.081, 0.19, 0, 5.89 + LIFT), openBox(0.20, 0.081, 0.19, 0, 4.91 + LIFT),
);
const INSULATOR = openTemplate(...[0, 1, 2, 3, 4].map((i) => tube(0.053, 0.053, 0.022, 0.25 + i * 0.048, 8))
  .concat(tube(0.022, 0.022, 0.26, 0.345, 8)).map((g) => g.rotateZ(-Math.PI / 2)));
const ROOF_ROD = openTemplate(tube(0.022, 0.022, 1, 0.5, 8));
const ROOF_INSULATOR = openTemplate(tube(0.024, 0.024, 0.28, 0.16, 8),
  ...[0.08, 0.131, 0.182, 0.233].map((y) => tube(0.061, 0.061, 0.025, y, 8)));

const stagger = (c: number) => {
  const span = Math.floor(c / mastSpacing), t = c / mastSpacing - span;
  return (span % 2 ? -1 : 1) * mix(0.11, -0.11, t);
};
const messengerRise = (c: number) => {
  const t = c / mastSpacing - Math.floor(c / mastSpacing);
  return 1.24 - 0.83 * 4 * t * (1 - t);
};

function overhead(meshes: OpenMeshes, from: number, to: number, offsets: Offset[], shade: Shade, daylight: Offset = () => 1) {
  const grid = rows(from, to, 2.1);
  const wireAt = (c: number) => mix(BORE_WIRE + WIRE_RADIUS, WIRE, daylight(c));
  const catenaryAt = (c: number) => wireAt(c) + messengerRise(c) * daylight(c);
  const droppers: OpenPlacement[] = [];
  for (const [i, offset] of offsets.entries()) {
    const shifted = (c: number) => offset(c) + (i === 0 ? 1 : -1) * stagger(c) * daylight(c);
    meshes.profile(grid, (c) => wireSection(wireAt(c), WIRE_RADIUS), M.contact, shade, [1, 1], shifted, true);
    meshes.profile(grid, (c) => {
      const light = daylight(c);
      return wireSection(catenaryAt(c) + 0.012 * (1 - light), 0.007 * (0.25 + 0.75 * light));
    }, M.darkMetal, shade, [1, 1], shifted, true);
    for (const c of chainageRepeats(from, to, 6, 3)) {
      const right = shifted(c), up = wireAt(c), span = catenaryAt(c) - up;
      if (span >= 0.05) droppers.push({ c, right, up, scaleY: span, light: shade(c, [right, up]) });
    }
  }
  meshes.repeat(M.darkMetal, DROPPER, droppers);
}

const LID = openTemplate(openBox(0.42, 0.052, 0.63, 0, 0.026));
const RUBBLE = openTemplate(new THREE.DodecahedronGeometry(0.073, 0).scale(1, 0.33, 0.62).translate(-0.072, 0.028, 0.065),
  new THREE.TetrahedronGeometry(0.052).scale(0.64, 0.57, 1).translate(0.12, 0.027, 0.06),
  new THREE.TetrahedronGeometry(0.039).scale(1, 0.55, 1).translate(0.042, 0.022, -0.087));

function services(meshes: OpenMeshes, from: number, to: number, shade: Shade, floor: Offset) {
  const middle = (c: number) => openTrackOffsetAt(c) / 2;
  const grid = rows(from, to, 1.5);
  meshes.profile(grid, (c) => {
    const y = floor(c), r = middle(c);
    return [[r - 0.32, y], [r - 0.30, y + 0.16], [r - 0.22, y + 0.16], [r - 0.19, y + 0.017],
      [r + 0.19, y + 0.017], [r + 0.22, y + 0.16], [r + 0.30, y + 0.16], [r + 0.32, y]];
  }, M.trough, shade, [3, 1]);
  for (const side of [-1, 1]) {
    meshes.profile(grid, (c) => wireSection(floor(c) + 0.043, 0.014).map(([r, u]) => [r + side * 0.102, u]),
      M.cable, shade, [1, 1], middle, true);
  }
  const lids: OpenPlacement[] = [], rubble: OpenPlacement[] = [];
  for (const c of chainageRepeats(from, to, 3.5, 0.9)) {
    const right = middle(c), up = floor(c) + 0.15;
    lids.push({ c, right, up, light: shade(c, [right, up]) });
  }
  for (const c of chainageRepeats(from, to, 4.9, 2.9)) {
    const n = Math.sin(c * 71.7);
    const right = middle(c) + (n < 0 ? -1 : 1) * 0.345;
    const up = floor(c) + 0.008;
    rubble.push({ c, right, up, yaw: n * Math.PI, light: shade(c, [right, up]) });
  }
  meshes.repeat(M.retaining, LID, lids);
  meshes.repeat(M.debris, RUBBLE, rubble);
}

const CABINET = openTemplate(openBox(0.48, 0.76, 0.53, 0, 0.43), openBox(0.51, 0.038, 0.56, 0, 0.82),
  openBox(0.36, 0.08, 0.43, 0, 0.04));
const CABINET_DETAILS = openTemplate(openBox(0.028, 0.64, 0.435, 0.246, 0.421),
  openBox(0.022, 0.093, 0.023, 0.266, 0.47, 0.133),
  ...[0.21, 0.245, 0.28].map((y) => openBox(0.024, 0.016, 0.151, 0.264, y, -0.061)));
// Blue number plates on the masts, as on DMRC viaducts: the kilometre over the mast's number within it. ------------
const PLATE_W = 0.4, PLATE_H = 0.33, TILES = 12, BLANK = 10, LINE = 11;
let plateSheet: THREE.Material | undefined;
/** One sheet of yellow figures on blue, shared by every plate, so a whole stretch of line is a single draw. */
function plateMaterial() {
  if (plateSheet) return plateSheet;
  const canvas = document.createElement('canvas'); canvas.width = TILES * 64; canvas.height = 96;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#0b2a94'; g.fillRect(0, 0, canvas.width, 96); g.fillStyle = '#f2cf3a'; g.fillRect(LINE * 64, 0, 64, 96);
  g.font = '700 92px "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i < 10; i++) g.fillText(String(i), i * 64 + 32, 52, 54);
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return (plateSheet = daylit({ map, roughness: 0.85 }));
}

let warning: THREE.Material | undefined;
/** Red on white: the live wire above. */
function warningMaterial() {
  if (warning) return warning; const c = document.createElement('canvas'); c.width = 512; c.height = 384; const g = c.getContext('2d')!; g.fillStyle = '#f1efe9'; g.fillRect(0, 0, 512, 384); g.strokeStyle = '#b3241c'; g.lineWidth = 12; g.strokeRect(14, 14, 484, 356); g.fillStyle = '#b3241c'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 88px "Kohinoor Devanagari", "Noto Sans Devanagari", Arial, sans-serif'; g.fillText('सावधान', 256, 92); g.font = '800 82px "Helvetica Neue", Arial, sans-serif'; g.fillText('CAUTION', 256, 200); g.font = '700 58px "Helvetica Neue", Arial, sans-serif'; g.fillText('25000 VOLTS', 256, 300);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; return (warning = daylit({ map, roughness: 0.8 }));
}

function plateGeometry(km: number, mast: number) {
  const parts: THREE.BufferGeometry[] = [];
  const tile = (n: number, w: number, h: number, x: number, y: number, z: number) => {
    const q = new THREE.PlaneGeometry(w, h).translate(x, y, z), uv = q.getAttribute('uv');
    // Stay just inside each tile so its neighbours never bleed in.
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (n + 0.04 + 0.92 * uv.getX(i)) / TILES, 0.03 + 0.94 * uv.getY(i));
    parts.push(q);
  };
  tile(BLANK, PLATE_W, PLATE_H, 0, 0, 0); tile(LINE, PLATE_W * 0.8, 0.013, 0, 0, 0.003);
  [km, mast].forEach((value, row) => { const s = String(value); [...s].forEach((d, i) => tile(+d, 0.092, 0.128, (i - (s.length - 1) / 2) * 0.094, row ? -0.081 : 0.081, 0.003)); });
  return mergeGeometries(parts)!;
}

function walkway(meshes: OpenMeshes, from: number, to: number, shade: Shade, floor: Offset, blend: Offset = () => 1) {
  const grid = rows(from, to, 1.5);
  meshes.profile(grid, (c) => {
    const t = blend(c), y = mix(0.65, WALK, t), inside = mix(-1.77, -1.95, t);
    const outside = mix(-Math.sqrt(TUNNEL.radius ** 2 - (0.65 - TUNNEL.centre) ** 2) - 0.025, LEFT, t);
    return [[outside, y], [inside - 0.023, y], [inside, y - 0.023], [inside, floor(c)]];
  }, M.retaining, shade, [3, 2]);
  meshes.profile(grid, (c) => {
    const inside = openTrackOffsetAt(c) + mix(1.75, 1.95, blend(c));
    return [[inside, floor(c)], [inside, WALK - 0.023], [inside + 0.023, WALK], [openRightAt(c), WALK]];
  }, M.retaining, shade, [3, 2]);
}

function mastDetails(meshes: OpenMeshes, from: number, to: number, shade: Shade, visibility: Offset) {
  const poles: OpenPlacement[] = [], arms: OpenPlacement[] = [], ceramics: OpenPlacement[] = [];
  for (const c of chainageRepeats(from, to, mastSpacing)) {
    if (visibility(c) < 0.99) continue;
    for (const side of [-1, 1]) {
      const track = side < 0 ? 0 : openTrackOffsetAt(c);
      const right = track + side * 2.38;
      const light = shade(c, [right, 3.1]);
      poles.push({ c, right, up: WALK, light });
      // Reflect the cantilever for the opposite track while keeping its registration arm over the next span.
      const yaw = side < 0 ? 0 : Math.PI;
      arms.push({ c, right, up: 0, yaw, light });
      ceramics.push({ c, right, up: 5.89 + LIFT, yaw, light });
      ceramics.push({ c, right, up: 4.99 + LIFT, yaw, light, scaleY: 0.9 });
    }
  }
  meshes.repeat(M.metal, MAST, poles);
  meshes.repeat(M.metal, ARM, arms);
  meshes.repeat(M.ceramic, INSULATOR, ceramics);
  const cabinets: OpenPlacement[] = [];
  for (const c of chainageRepeats(from, to, 84, 8)) {
    if (visibility(c) < 0.99) continue;
    cabinets.push({ c, right: -2.31, up: WALK, light: shade(c, [-2.31, 0.5]) });
  }
  meshes.repeat(M.cabinet, CABINET, cabinets);
  meshes.repeat(M.metal, CABINET_DETAILS, cabinets);
  // Even numbers on our side and odd ones across the line, each facing the trains on its own track.
  for (const { c, right, light } of poles) {
    const ours = right < 0, metre = ((c % 1000) + 1000) % 1000, mast = 2 * Math.floor(metre / mastSpacing) + (ours ? 2 : 1), up = 3.05, yaw = ours ? 0.12 : Math.PI + 0.12;
    meshes.place(M.darkMetal, openBox(PLATE_W + 0.02, PLATE_H + 0.02, 0.012, 0, 0, 0.125), { c, right, up, yaw, light });
    meshes.place(M.darkMetal, openBox(0.44, 0.34, 0.012, 0, 0, 0.125), { c, right, up: 4.05, yaw, light }); meshes.place(warningMaterial(), new THREE.PlaneGeometry(0.42, 0.315).translate(0, 0, 0.133), { c, right, up: 4.05, yaw, light });
    meshes.place(plateMaterial(), plateGeometry(Math.max(0, Math.floor(c / 1000)), mast).translate(0, 0, 0.133), { c, right, up, yaw, light });
  }
}

/** Track geometry and roof-mounted catenary supports for an elevated platform span. */
export function addStationRailway(meshes: OpenMeshes, from: number, to: number, shade: Shade, roofAt: (r: number) => number, island: boolean) {
  walkway(meshes, from, to, shade, () => OPEN_FLOOR);
  if (!island) services(meshes, from, to, shade, () => OPEN_FLOOR);
  const offsets = [firstTrack, openTrackOffsetAt];
  tracks(meshes, from, to, offsets, shade);
  overhead(meshes, from, to, offsets, shade);
  const supports: OpenPlacement[] = [], insulators: OpenPlacement[] = [];
  for (const c of chainageRepeats(from, to, mastSpacing)) {
    for (const [i, offset] of offsets.entries()) {
      const right = offset(c) + (i === 0 ? 1 : -1) * stagger(c);
      const up = WIRE + messengerRise(c);
      const top = roofAt(right);
      const light = shade(c, [right, up]);
      supports.push({ c, right, up: up + 0.22, scaleY: Math.max(0.02, top - up - 0.22), light });
      insulators.push({ c, right, up, light });
    }
  }
  meshes.repeat(M.metal, ROOF_ROD, supports);
  meshes.repeat(M.ceramic, ROOF_INSULATOR, insulators);
}

export function buildViaduct(from: number, to: number): THREE.Group {
  const group = new THREE.Group(), origin = trackToWorld(from, 0, 0);
  group.name = 'Viaduct';
  group.position.copy(origin);
  const meshes = new OpenMeshes(group, origin);
  const offsets = [firstTrack, openTrackOffsetAt];
  addViaductDeck(meshes, from, to);
  tracks(meshes, from, to, offsets, open);
  walkway(meshes, from, to, open, () => OPEN_FLOOR);
  addOpenGuard(meshes, from, to, [leftGuard, rightGuard]);
  services(meshes, from, to, open, () => OPEN_FLOOR);
  overhead(meshes, from, to, offsets, open);
  mastDetails(meshes, from, to, open, () => 1);
  meshes.attach();
  return group;
}

function portalWall(meshes: OpenMeshes, c: number, intoRamp: number) {
  const width = openRightAt(c), height = RAMP_WALL_TOP(c) + 0.37;
  const shape = new THREE.Shape([
    new THREE.Vector2(LEFT - 0.6, FLOOR - 0.24), new THREE.Vector2(width + 0.6, FLOOR - 0.24),
    new THREE.Vector2(width + 0.6, height), new THREE.Vector2(LEFT - 0.6, height),
  ]);
  for (const offset of [0, otherTrackAtBore]) {
    shape.holes.push(new THREE.Path(BORE.map(([r, y]) => new THREE.Vector2(r + offset, y))));
  }
  const concrete = new THREE.ExtrudeGeometry(shape, { depth: 0.58, bevelEnabled: false });
  if (intoRamp > 0) concrete.translate(0, 0, -0.58);
  concrete.setIndex(Array.from({ length: concrete.getAttribute('position').count }, (_, i) => i));
  const uv = concrete.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3, uv.getY(i) / 3);
  meshes.place(M.portal, concrete, { c, right: 0, up: 0, light: 0.72 });

  const far = c - intoRamp * 9, start = Math.min(c, far), end = Math.max(c, far);
  const shade: Shade = (s) => mix(0.21, 0.026, smooth(Math.abs(s - c) / 9));
  const grid = rows(start, end, 1.5);
  meshes.profile(grid, BORE.slice().reverse(), M.bore, shade, [3, 3], () => otherTrackAtBore, true);
  meshes.profile(grid, [[BORE[0][0], FLOOR], [BORE[BORE.length - 1][0], FLOOR]], M.plinth, shade, [3, 3], () => otherTrackAtBore);
  tracks(meshes, start, end, [() => otherTrackAtBore], shade, () => FLOOR);
  meshes.profile(grid, wireSection(BORE_WIRE + WIRE_RADIUS, WIRE_RADIUS), M.contact, shade, [1, 1], () => otherTrackAtBore, true);
  const back = new THREE.Shape(BORE.map(([r, y]) => new THREE.Vector2(r, y)));
  meshes.place(M.black, new THREE.ShapeGeometry(back), { c: far, right: otherTrackAtBore, up: 0, light: 0.02 });
}

function approachFill(meshes: OpenMeshes, from: number, to: number, floor: Offset) {
  const grid = rows(from, to, 1.5);
  for (const side of [-1, 1]) {
    meshes.profile(grid, (c) => {
      const r = side < 0 ? LEFT : openRightAt(c), y = floor(c);
      const bottom = Math.min(y - 0.24, -elevationAt(c) - 0.2);
      const inner = r - side * WALL;
      const p: Profile = [[r, bottom], [r, y], [inner, y]];
      return side < 0 ? p : p.slice().reverse();
    }, M.retaining, (c, [, y]) => mix(0.61, 0.96, smooth((y + elevationAt(c)) / 3)), [3, 3]);
  }
  meshes.profile(grid, (c) => [[openRightAt(c) - 0.15, floor(c) - 0.09], [LEFT + 0.15, floor(c) - 0.09]], M.earth, underside, [3, 3]);
}

function abutment(meshes: OpenMeshes, c: number) {
  const right = openRightAt(c);
  const shape = new THREE.Shape([[LEFT, OPEN_FLOOR - 0.006], [right, OPEN_FLOOR - 0.006],
    [right, -elevationAt(c) - 0.20], [LEFT, -elevationAt(c) - 0.20]].map(([r, y]) => new THREE.Vector2(r, y)));
  const uvGeometry = new THREE.ShapeGeometry(shape);
  const uv = uvGeometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3, uv.getY(i) / 3);
  meshes.place(M.portal, uvGeometry, { c, right: 0, up: 0, light: 0.54 });
}

export function buildRamp(from: number, to: number): THREE.Group {
  const group = new THREE.Group(), origin = trackToWorld(from, 0, 0);
  group.name = 'Open ramp';
  group.position.copy(origin);
  const meshes = new OpenMeshes(group, origin);
  const ramp = ramps.find(({ portal, abutment }) => to >= Math.min(portal, abutment) - 0.05 && from <= Math.max(portal, abutment) + 0.05);
  const portal = ramp?.portal;
  const daylight = (c: number) => portal === undefined ? 1 : smooth(Math.abs(c - portal) / PORTAL_EASE);
  const floor: Offset = (c) => mix(FLOOR, OPEN_FLOOR, daylight(c));
  const shade: Shade = (c) => mix(0.26, 1, daylight(c));
  const grid = rows(from, to, 1.5);
  meshes.profile(grid, (c) => [[LEFT, floor(c)], [openRightAt(c), floor(c)]], M.plinth, shade, [3, 3]);
  approachFill(meshes, from, to, floor);
  walkway(meshes, from, to, shade, floor, daylight);
  addOpenGuard(meshes, from, to, [leftGuard, rightGuard], RAMP_WALL_TOP, floor, shade);
  tracks(meshes, from, to, [firstTrack, openTrackOffsetAt], shade, floor);
  const serviceFrom = ramp?.side === 1 ? Math.max(from, ramp.portal + 1) : from;
  const serviceTo = ramp?.side === -1 ? Math.min(to, ramp.portal - 1) : to;
  if (serviceFrom < serviceTo) services(meshes, serviceFrom, serviceTo, shade, floor);
  overhead(meshes, from, to, [firstTrack, openTrackOffsetAt], shade, daylight);
  mastDetails(meshes, from, to, shade, daylight);

  if (ramp) {
    const portalEnd = ramp.side > 0 ? from : to;
    const abutmentEnd = ramp.side > 0 ? to : from;
    if (Math.abs(portalEnd - ramp.portal) < 0.05) portalWall(meshes, portalEnd, ramp.side);
    if (Math.abs(abutmentEnd - ramp.abutment) < 0.05) abutment(meshes, abutmentEnd);
  }
  meshes.attach();
  return group;
}
