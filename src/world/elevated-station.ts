import * as THREE from 'three';
import { STATIONS, type Station } from '../route/yellowLine';
import { daylit } from './daylight';
import { otherTrackAt, PLATFORM, stationSpan, VIADUCT } from './layout';
import { DOWN_STAIR } from './platform-plan';
import { trackToWorld, trackYaw } from './sweep';
import { sunBeams } from './sunbeams';
import { surface } from './textures';
import {
  addOpenGuard, addStationRailway, addViaductDeck, chainageRepeats, OPEN_FLOOR, openBeam, openBox,
  OpenMeshes, openRightAt, openTemplate, type DeckOpening, type OpenPlacement,
} from './viaduct';

const { height: H, edge: E, sideWidth, islandWidth } = PLATFORM;
const EAVE = 5.76, CROWN = 8.14;
const PARAPET = H + 0.99;
const { half: STAIR_HALF, treads: STAIR_TREADS, rise: STAIR_RISE, run: STAIR_RUN, length: STAIR_LENGTH, accessHalf: ACCESS_HALF } = DOWN_STAIR;
const CONCOURSE = H - STAIR_TREADS * STAIR_RISE;
const STAIR_HEADROOM = 2.45;
const STEEL = 0.52;

const granite = surface('platform-granite');
const concrete = surface('tunnel-concrete');
const steel = surface('brushed-steel');
const M = {
  floor: daylit({ ...granite, gloss: 0.55, color: '#aba49a', normalScale: new THREE.Vector2(0.34, 0.34) }),
  edge: daylit({ ...granite, color: '#9b9992', normalScale: new THREE.Vector2(0.27, 0.27) }),
  recess: daylit({ color: '#4b4742', roughness: 0.95 }),
  line: daylit({ color: '#e6ac11', roughness: 0.7 }),
  tactile: daylit({ ...surface('tactile'), color: '#c4a269', normalScale: new THREE.Vector2(0.65, 0.65) }),
  structure: daylit({ ...concrete, color: '#aaa394', normalScale: new THREE.Vector2(0.34, 0.34) }),
  wall: daylit({ ...surface('station-wall'), color: '#a9a598', normalScale: new THREE.Vector2(0.38, 0.38) }),
  steel: daylit({ ...steel, color: '#aeb2b1', normalScale: new THREE.Vector2(0.22, 0.22), metalness: 0.51 }),
  // Elevated Yellow Line stations stand on painted blue arches.
  arch: daylit({ color: '#3b7cc4', roughness: 0.42, metalness: 0.1 }),
  frame: daylit({ color: '#797e7c', roughness: 0.57, metalness: 0.39 }),
  trim: daylit({ color: '#434746', roughness: 0.66, metalness: 0.26 }),
  dark: daylit({ color: '#292d2d', roughness: 0.85 }),
  roof: daylit({ ...surface('slat-ceiling'), color: '#a7a8a0', normalScale: new THREE.Vector2(0.31, 0.31),
    metalness: 0.28, side: THREE.DoubleSide }),
  glass: daylit({ color: '#b2c7c4', transparent: true, opacity: 0.29, depthWrite: false,
    roughness: 0.26, metalness: 0.16, side: THREE.DoubleSide, forceSinglePass: true }),
  glazing: daylit({ color: '#c3d9df', transparent: true, opacity: 0.36, depthWrite: false,
    roughness: 0.26, side: THREE.DoubleSide, forceSinglePass: true }),
  stair: daylit({ color: '#89857a', roughness: 0.9 }),
  lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color('#f4f6ff').multiplyScalar(2.5), toneMapped: false }),
};

function cylinder(r: number, h: number, y: number, sides = 12) {
  return new THREE.CylinderGeometry(r, r, h, sides).translate(0, y, 0);
}

const BASE = openTemplate(cylinder(0.23, 0.21, 0.105), cylinder(0.248, 0.026, 0.024));
const SHAFT = openTemplate(cylinder(0.165, 1, 0.5));
const BAND = openTemplate(cylinder(0.171, 0.118, 1.38));
const MULLION = openTemplate(openBox(0.055, 1.00, 0.05, 0, 0.48));
const GATE_POST = openTemplate(openBox(0.067, 1.15, 0.067, 0, 0.575));
const LAMP_HOUSING = openTemplate(openBox(0.16, 0.085, 2.55, 0, 0.035),
  openBox(0.04, 0.26, 0.05, 0, 0.16, -0.83), openBox(0.04, 0.26, 0.05, 0, 0.16, 0.83));
const LAMP_FACE = openTemplate(openBox(0.114, 0.019, 2.43, 0, -0.018));
const BENCH = openTemplate(...[-0.63, 0, 0.63].flatMap((x) => [
  openBox(0.58, 0.06, 0.44, x, 0.46),
  openBox(0.58, 0.35, 0.04).rotateX(-0.19).translate(x, 0.70, -0.226),
]));
const BENCH_FEET = openTemplate(openBox(1.86, 0.059, 0.10, 0, 0.41),
  ...[-0.71, 0.71].flatMap((x) => [openBox(0.047, 0.42, 0.047, x, 0.21), openBox(0.08, 0.04, 0.36, x, 0.028)]));
const BIN = openTemplate(cylinder(0.20, 0.70, 0.35), cylinder(0.219, 0.063, 0.70), cylinder(0.228, 0.037, 0.022));
const BIN_LID = openTemplate(cylinder(0.137, 0.020, 0.741));
const TREADS = openTemplate(...Array.from({ length: STAIR_TREADS }, (_, i) =>
  openBox(1.86, STAIR_RISE + 0.035, STAIR_RUN + 0.002, 0, -(i + 0.5) * STAIR_RISE - 0.0175,
    -(STAIR_LENGTH / 2 - (i + 0.5) * STAIR_RUN))));
const TREAD_NOSINGS = openTemplate(...Array.from({ length: STAIR_TREADS }, (_, i) =>
  openBox(1.86, 0.011, 0.034, 0, -i * STAIR_RISE + 0.006,
    -(STAIR_LENGTH / 2 - (i + 0.88) * STAIR_RUN))));
const stepAngle = Math.atan(STAIR_RISE / STAIR_RUN);
const stairSlope = Math.hypot(STAIR_LENGTH, STAIR_TREADS * STAIR_RISE);
const STAIR_RAIL = openTemplate(...[-0.982, 0.982].flatMap((x) => [
  openBox(0.046, 0.049, stairSlope).rotateX(stepAngle).translate(x, (CONCOURSE - H) / 2 + 0.95, 0),
  openBox(0.091, 0.24, stairSlope).rotateX(stepAngle).translate(x, (CONCOURSE - H) / 2 - 0.13, 0),
  ...Array.from({ length: 10 }, (_, i) => {
    const t = i / 9;
    return openBox(0.043, 0.94, 0.043, x, 0.47 + t * (CONCOURSE - H), STAIR_LENGTH * (t - 0.5));
  }),
]));

const hindiFont = '"Kohinoor Devanagari", "Noto Sans Devanagari", sans-serif';
const englishFont = '"Helvetica Neue", Arial, sans-serif';
const nameBoards = new Map<number, ReturnType<typeof makeNameBoards>>();
const displayBoards = new Map<number, THREE.Material>();
let marker: THREE.Material | undefined;

function canvasMap(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

const litBoard = (map: THREE.Texture, brightness: number) => new THREE.MeshBasicMaterial({
  map, color: new THREE.Color('#fff').multiplyScalar(brightness), toneMapped: false,
});

function makeNameBoards(s: Station) {
  const map = canvasMap(1024, 256, (g) => {
    g.fillStyle = '#202526';
    g.fillRect(0, 0, 1024, 256);
    g.fillStyle = s.accent;
    g.fillRect(0, 234, 1024, 22);
    g.fillStyle = '#f8f7f2';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `600 91px ${hindiFont}`;
    g.fillText(s.hindi, 512, 76, 924);
    g.font = `600 77px ${englishFont}`;
    g.fillText(s.name, 512, 173, 924);
  });
  return { hanging: litBoard(map, 1.5), wall: daylit({ map, roughness: 0.79 }) };
}

function displayBoard(destination: number) {
  let material = displayBoards.get(destination);
  if (!material) {
    const s = STATIONS[destination];
    material = litBoard(canvasMap(1024, 256, (g) => {
      g.fillStyle = '#131a19';
      g.fillRect(0, 0, 1024, 256);
      g.fillStyle = '#e6b566';
      g.font = `600 76px ${hindiFont}`;
      g.fillText(s.hindi, 54, 100, 747);
      g.font = `600 67px ${englishFont}`;
      g.fillText(s.name, 54, 207, 747);
      g.fillStyle = '#8ba59b';
      g.fillRect(822, 47, 4, 162);
      g.font = '600 84px monospace';
      g.fillText(destination === 0 ? '2' : '1', 884, 156);
    }), 1.7);
    displayBoards.set(destination, material);
  }
  return material;
}

function stopMarker() {
  return marker ??= litBoard(canvasMap(128, 128, (g) => {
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
  }), 1.5);
}

interface Platform {
  left: number;
  right: number;
  edges: readonly { r: number; inward: number }[];
  stairs: number;
}

function extent(from: number, to: number, pitch = 1.5) {
  return [from, ...chainageRepeats(from, to, pitch).filter((c) => c > from + 1e-8), to];
}

function endGate(meshes: OpenMeshes, left: number, right: number, c: number) {
  const posts: OpenPlacement[] = [];
  const span = right - left;
  const gaps = Math.ceil(span / 0.2);
  for (let i = 0; i <= gaps; i++) {
    const r = left + span * i / gaps;
    posts.push({ c, right: r, up: H, scaleY: i % 5 === 0 ? 1 : 0.9, light: 0.86 });
  }
  meshes.repeat(M.frame, GATE_POST, posts);
  for (const up of [H + 0.21, H + 1.05]) {
    meshes.place(M.frame, openBox(span + 0.066, 0.052, 0.073), { c, right: (left + right) / 2, up, light: 0.85 });
  }
}

function sectionFace(meshes: OpenMeshes, material: THREE.Material, c: number, right: number, w: number, low: number, high: number, yaw: number, light: number) {
  meshes.place(material, new THREE.PlaneGeometry(w, high - low), { c, right, up: (low + high) / 2, yaw, light });
}

/** Roof panels are hidden while the camera looks down from above, leaving the frame. */
export const showRoofs = (v: boolean) => { M.roof.visible = v; M.glazing.visible = v; };

export function buildElevatedStation(index: number): THREE.Group {
  const s = STATIONS[index], { from, to } = stationSpan(s);
  const group = new THREE.Group(), origin = trackToWorld(from, 0, 0);
  group.name = s.name;
  group.position.copy(origin);
  const meshes = new OpenMeshes(group, origin);
  const island = s.platform === 'island', other = otherTrackAt(s), mid = other / 2;
  const outerLeft = island ? VIADUCT.left : -E - sideWidth;
  const outerRight = island ? openRightAt(s.chainage) : other + E + sideWidth;
  const platforms: Platform[] = island
    ? [{ left: E, right: E + islandWidth, edges: [{ r: E, inward: 1 }, { r: E + islandWidth, inward: -1 }], stairs: mid }]
    : [{ left: outerLeft, right: -E, edges: [{ r: -E, inward: -1 }], stairs: outerLeft + DOWN_STAIR.inset },
      { left: other + E, right: outerRight, edges: [{ r: other + E, inward: 1 }], stairs: outerRight - DOWN_STAIR.inset }];

  const accessAt = (Math.floor(((from + to) / 2) / VIADUCT.pierSpacing) + 0.5) * VIADUCT.pierSpacing;
  const accessFrom = accessAt - ACCESS_HALF, accessTo = accessAt + ACCESS_HALF;
  const cut = (p: Platform): DeckOpening => ({ from: accessFrom, to: accessTo, left: p.stairs - STAIR_HALF, right: p.stairs + STAIR_HALF });
  const sites = extent(from, to);
  const roofLeft = outerLeft - 0.52, roofRight = outerRight + 0.52, breadth = roofRight - roofLeft;
  const roofY = (r: number) => {
    const x = (2 * r - roofRight - roofLeft) / breadth;
    return EAVE + (CROWN - EAVE) * (1 - x * x);
  };
  const shade = (c: number) => {
    const t = THREE.MathUtils.clamp(Math.min(c - from, to - c) / 12, 0, 1);
    return THREE.MathUtils.lerp(1, 0.55, t * t * (3 - 2 * t));
  };
  const exterior = () => 0.82;
  const accent = styleAccent(s.accent);
  const clearAccess = (c: number, margin = 0) => c < accessFrom - margin || c > accessTo + margin;

  addViaductDeck(meshes, from, to, shade, island ? cut(platforms[0]) : undefined);
  addStationRailway(meshes, from, to, shade, roofY, island);
  if (island) addOpenGuard(meshes, from, to, [() => outerLeft + 0.12, openRightAtGuard], undefined, undefined, shade);
  for (const p of platforms) {
    const { left, right } = p;
    const well = cut(p);
    const intervals = [[from, accessFrom], [accessFrom, accessTo], [accessTo, to]];
    for (const [a, b] of intervals) {
      const grid = extent(a, b);
      const strips = a === accessFrom ? [[left, well.left], [well.right, right]] : [[left, right]];
      for (const [lo, hi] of strips) {
        meshes.profile(grid, [[lo, H], [hi, H]], M.floor, shade, [1.2, 1.2]);
        if (!island) {
          const inboard = lo === left && p.edges[0].inward === -1 ? Math.min(hi, VIADUCT.left + 0.014) : lo;
          const outboard = hi === right && p.edges[0].inward === 1 ? Math.max(lo, VIADUCT.right - 0.014) : hi;
          if (lo < inboard || outboard < hi) {
            // Wing soffits overlap the edge of the central beam and carry the outer platforms.
            const start = lo < inboard ? lo : outboard;
            const end = lo < inboard ? inboard : hi;
            meshes.profile(grid, [[end, VIADUCT.slab - 0.22], [start, VIADUCT.slab - 0.22]], M.structure, () => 0.28, [3, 3]);
          } else if (a === accessFrom && (hi - lo) > 0.01) {
            const start = Math.max(lo, VIADUCT.right - 0.014);
            const end = Math.min(hi, VIADUCT.left + 0.014);
            if (start < hi) meshes.profile(grid, [[hi, VIADUCT.slab - 0.22], [start, VIADUCT.slab - 0.22]], M.structure, () => 0.28, [3, 3]);
            if (lo < end) meshes.profile(grid, [[end, VIADUCT.slab - 0.22], [lo, VIADUCT.slab - 0.22]], M.structure, () => 0.28, [3, 3]);
          }
        }
      }
    }
    for (const { r, inward } of p.edges) {
      const strip = (a: number, b: number, y: number, m: THREE.Material, tile = 1, down = false) => {
        const lo = Math.min(r + a * inward, r + b * inward), hi = Math.max(r + a * inward, r + b * inward);
        meshes.profile(sites, down ? [[hi, y], [lo, y]] : [[lo, y], [hi, y]], m, shade, [tile, tile]);
      };
      const lip = r - 0.014 * inward, riser = r + 0.27 * inward;
      const face = (x: number, lo: number, hi: number, m: THREE.Material) => meshes.profile(sites,
        inward > 0 ? [[x, lo], [x, hi]] : [[x, hi], [x, lo]], m, shade, [1.2, 1.2]);
      strip(-0.014, 0.16, H + 0.007, M.edge, 1.2);
      strip(-0.014, 0.27, H - 0.145, M.recess, 1, true);
      face(lip, H - 0.145, H + 0.007, M.edge);
      face(riser, OPEN_FLOOR, H - 0.14, M.recess);
      strip(0.29, 0.395, H + 0.007, M.line);
      strip(0.49, 1.09, H + 0.008, M.tactile, 0.6);
    }
    for (const [c, yaw] of [[from, 0], [to, Math.PI]]) {
      sectionFace(meshes, M.structure, c, (left + right) / 2, right - left, island ? OPEN_FLOOR : VIADUCT.slab - 0.22,
        H, yaw, 0.78);
      endGate(meshes, left + 0.1, right - 0.1, c + (c === from ? 0.68 : -0.68));
    }
    stairs(meshes, p, accessAt, shade(accessAt));
  }

  if (!island) for (const [edge, side] of [[outerLeft, -1], [outerRight, 1]]) {
    sideWall(meshes, sites, edge, side, accent, exterior);
  }

  canopy(meshes, from, to, roofLeft, roofRight, roofY, platforms, island, accent, shade, clearAccess);
  furnishings(meshes, from, to, platforms, island, roofY, shade, clearAccess);
  signs(meshes, index, from, to, platforms, outerLeft, outerRight, roofY, shade, clearAccess);
  concourse(meshes, accessAt, platforms, outerLeft, outerRight, accent);

  const markerC = s.chainage + 3.5, markerR = s.doors === 'right' ? -1.95 : 1.95;
  const markerAt = { c: markerC, right: markerR, up: 2.2, yaw: trackYaw(s.chainage) - trackYaw(markerC), light: shade(markerC) };
  meshes.place(M.dark, openBox(0.65, 0.65, 0.045, 0, 0, -0.0285), markerAt);
  meshes.place(stopMarker(), new THREE.PlaneGeometry(0.55, 0.55), markerAt);
  meshes.place(M.frame, openBox(0.069, 1.96, 0.07, 0, -1.13, -0.059), markerAt);
  meshes.attach();
  return group;
}

const openRightAtGuard = (c: number) => openRightAt(c) - 0.12;
const accentMaterials = new Map<string, THREE.Material>();
function styleAccent(color: string) {
  let material = accentMaterials.get(color);
  if (!material) {
    material = daylit({ color, roughness: 0.57, metalness: 0.18 });
    accentMaterials.set(color, material);
  }
  return material;
}

function sideWall(meshes: OpenMeshes, sites: number[], edge: number, side: number, accent: THREE.Material, shade: () => number) {
  const inward = edge - side * 0.21;
  const out = [[edge, VIADUCT.slab - 0.22], [edge, PARAPET - 0.065], [edge - side * 0.055, PARAPET],
    [inward, PARAPET], [inward, H]] as const;
  meshes.profile(sites, side < 0 ? out : out.slice().reverse(), M.wall, shade, [2.4, 1.9]);
  for (const [low, high] of [[H + 0.64, H + 0.81], [0.03, 0.21]]) {
    const r = edge + side * 0.009;
    meshes.profile(sites, side < 0 ? [[r, low], [r, high]] : [[r, high], [r, low]], accent, shade);
  }
  const glassR = edge - side * 0.076;
  const panel = [[glassR, PARAPET + 0.07], [glassR, PARAPET + 0.91]] as const;
  meshes.profile(sites, panel, M.glass, shade);
  for (const y of [PARAPET + 0.055, PARAPET + 0.93]) {
    meshes.profile(sites, [[glassR - 0.034, y - 0.017], [glassR - 0.034, y + 0.017], [glassR + 0.034, y + 0.017],
      [glassR + 0.034, y - 0.017], [glassR - 0.034, y - 0.017]], M.frame, shade);
  }
  meshes.repeat(M.frame, MULLION, sites.map((c) => ({ c, right: glassR, up: PARAPET, light: 0.8 })));
}

const archLocationsOf = (from: number, to: number) => [from + 0.11, ...chainageRepeats(from + 1, to - 1, 6), to - 0.11];

function canopy(meshes: OpenMeshes, from: number, to: number, left: number, right: number,
  roofY: (r: number) => number, platforms: Platform[], island: boolean, accent: THREE.Material,
  shade: (c: number) => number, clearAccess: (c: number, margin?: number) => boolean) {
  const p = (t: number) => THREE.MathUtils.lerp(left, right, t);
  const grid = extent(from, to);
  const bands = [0, 0.226, 0.283, 0.469, 0.531, 0.717, 0.774, 1];
  const ridge: number[] = [];
  for (let i = 0; i < bands.length - 1; i++) {
    const a = bands[i], b = bands[i + 1];
    const n = Math.ceil((p(b) - p(a)) / 0.81);
    const r = Array.from({ length: n + 1 }, (_, j) => p(THREE.MathUtils.lerp(a, b, j / n)));
    ridge.push(...r.slice(0, -1));
    meshes.profile(grid, r.map((x) => [x, roofY(x)]), i % 2 === 0 ? M.roof : M.glazing, () => 0.83,
      [2.35, 1.35], () => 0, true);
  }
  ridge.push(right);
  const ribs = ridge.slice(1).map((r, i) => {
    const x = ridge[i];
    return openBeam(new THREE.Vector3(x, roofY(x) - 0.142, 0), new THREE.Vector3(r, roofY(r) - 0.142, 0), 0.208, 0.13);
  });
  // Sunlight falls through the three glazed strips.
  meshes.group.add(sunBeams(archLocationsOf(from, to), [1, 3, 5].map((i) => [p(bands[i]), p(bands[i + 1])] as const), roofY, from));
  const headers = openTemplate(...ribs);
  const archLocations = archLocationsOf(from, to);
  meshes.repeat(M.arch, headers, archLocations.map((c) => ({ c, right: 0, up: 0, light: 0.69 })));
  const endRib = openTemplate(...ridge.slice(1).map((r, i) => {
    const x = ridge[i];
    return openBeam(new THREE.Vector3(x, roofY(x) - 0.035, 0), new THREE.Vector3(r, roofY(r) - 0.035, 0), 0.23, 0.20);
  }));
  meshes.repeat(M.arch, endRib, [from + 0.073, to - 0.073].map((c) => ({ c, right: 0, up: 0, light: 0.82 })));

  for (const r of [...bands.map(p), ...[0.1, 0.365, 0.635, 0.90].map(p)]) {
    const y = roofY(r), h = r === left || r === right ? 0.24 : 0.092;
    meshes.profile(grid, [[r - 0.055, y - h], [r - 0.055, y + 0.025], [r + 0.055, y + 0.025],
      [r + 0.055, y - h], [r - 0.055, y - h]], M.arch, () => 0.72);
  }

  const locations = island ? [
    { r: (platforms[0].left + platforms[0].right) / 2, y: H },
    { r: left + 0.91, y: 0.07 }, { r: right - 0.91, y: 0.07 },
  ] : [{ r: platforms[0].left + 1.0, y: H }, { r: platforms[1].right - 1.0, y: H }];
  const base: OpenPlacement[] = [], shaft: OpenPlacement[] = [];
  for (const { r, y } of locations) {
    const fork = roofY(r) - 1.37;
    const chainages = chainageRepeats(from + 4, to - 3, 12).filter((c) => clearAccess(c, 1.35));
    for (const c of chainages) {
      base.push({ c, right: r, up: y, light: shade(c) });
      shaft.push({ c, right: r, up: y + 0.18, light: shade(c), scaleY: fork - y - 0.11 });
    }
    const forkTemplate = openTemplate(...[-1, 1].map((side) => {
      const x = r + side * (island && y < H ? 0.44 : 1.08);
      return openBeam(new THREE.Vector3(0, 0, 0), new THREE.Vector3(x - r, roofY(x) - fork - 0.15, 0), 0.132, 0.135);
    }));
    meshes.repeat(M.arch, forkTemplate, chainages.map((c) => ({ c, right: r, up: fork, light: shade(c) })));
  }
  meshes.repeat(M.frame, BASE, base);
  meshes.repeat(M.arch, SHAFT, shaft);
  meshes.repeat(accent, BAND, base);

  if (island) {
    for (const r of [left + 0.67, right - 0.67]) {
      for (const c of chainageRepeats(from + 8, to - 7, 12, 2)) {
        const panel = extent(c, c + 5.85);
        meshes.profile(panel, [[r, 0.55], [r, 1.43]], M.glass, () => 0.82);
      }
    }
  }
}

function stairs(meshes: OpenMeshes, p: Platform, center: number, light: number) {
  const left = p.stairs - STAIR_HALF, right = p.stairs + STAIR_HALF;
  const from = center - ACCESS_HALF, to = center + ACCESS_HALF;
  const grid = extent(from, to);
  const at = { c: center, right: p.stairs, up: H, light };
  meshes.repeat(M.stair, TREADS, [at]);
  meshes.repeat(M.trim, TREAD_NOSINGS, [at]);
  meshes.repeat(M.steel, STAIR_RAIL, [at]);
  for (const [r, side] of [[left, 1], [right, -1]]) {
    const low = H + 0.06, high = H + 1.043;
    meshes.profile(grid, side > 0 ? [[r, H - 0.125], [r, low]] : [[r, low], [r, H - 0.125]], M.edge, () => light);
    meshes.profile(grid, [[r, low + 0.014], [r, high - 0.04]], M.glass, () => 0.54);
    meshes.profile(grid, [[r - 0.031, high - 0.032], [r - 0.031, high + 0.016], [r + 0.031, high + 0.016],
      [r + 0.031, high - 0.032], [r - 0.031, high - 0.032]], M.frame, () => light);
    const posts = chainageRepeats(from, to, 1.8).map((c) => ({ c, right: r, up: H, light }));
    meshes.repeat(M.frame, MULLION, posts);
  }
  endGate(meshes, left, right, from + 0.06);
  const upperLanding = center + STAIR_LENGTH / 2;
  meshes.profile(extent(upperLanding, to), [[left, H - 0.006], [right, H - 0.006]], M.floor, () => light, [1.2, 1.2]);
  const lowerLanding = center - STAIR_LENGTH / 2;
  meshes.profile(extent(from - 1.8, lowerLanding), [[left, CONCOURSE + 0.006], [right, CONCOURSE + 0.006]],
    M.stair, () => light * 0.7, [1.2, 1.2]);
  sectionFace(meshes, M.structure, to, p.stairs, 2 * STAIR_HALF, H - 0.125, H, Math.PI, light);
}

function furnishings(meshes: OpenMeshes, from: number, to: number, platforms: Platform[], island: boolean,
  roofY: (r: number) => number, shade: (c: number) => number, clearAccess: (c: number, margin?: number) => boolean) {
  const seats: OpenPlacement[] = [], bins: OpenPlacement[] = [], lights: OpenPlacement[] = [];
  for (const p of platforms) {
    for (const { r, inward } of p.edges) {
      const seat = island ? r + inward * (islandWidth / 2 - 0.41) : r + inward * (sideWidth - 1.0);
      const lamp = r + inward * 1.65;
      for (const c of chainageRepeats(from + 8, to - 7, 24, 5)) {
        if (!clearAccess(c, 2.5)) continue;
        seats.push({ c, right: seat, up: H, yaw: inward * Math.PI / 2, light: shade(c) });
      }
      for (const c of chainageRepeats(from + 8, to - 7, 24, 8)) {
        if (!clearAccess(c, 1.2)) continue;
        bins.push({ c, right: seat + inward * 0.16, up: H, light: shade(c) });
      }
      for (const c of chainageRepeats(from + 4, to - 4, 6, 3)) {
        lights.push({ c, right: lamp, up: roofY(lamp) - 0.30, light: STEEL });
      }
    }
  }
  meshes.repeat(M.steel, BENCH, seats);
  meshes.repeat(M.frame, BENCH_FEET, seats);
  meshes.repeat(M.steel, BIN, bins);
  meshes.repeat(M.dark, BIN_LID, bins);
  meshes.repeat(M.frame, LAMP_HOUSING, lights);
  meshes.repeat(M.lamp, LAMP_FACE, lights);
}

function signs(meshes: OpenMeshes, index: number, from: number, to: number, platforms: Platform[],
  outerLeft: number, outerRight: number, roofY: (r: number) => number, shade: (c: number) => number,
  clearAccess: (c: number, margin?: number) => boolean) {
  const s = STATIONS[index];
  let board = nameBoards.get(index);
  if (!board) {
    board = makeNameBoards(s);
    nameBoards.set(index, board);
  }
  const hang = (locations: number[], r: number, y: number, w: number, h: number, material: THREE.Material) => {
    const reach = roofY(r) - y - h / 2 - 0.10;
    const caseTemplate = openTemplate(openBox(w + 0.09, h + 0.083, 0.126),
      ...[-0.34, 0.34].map((x) => openBox(0.037, reach, 0.04, w * x, (reach + h) / 2)));
    meshes.repeat(M.trim, caseTemplate, locations.map((c) => ({ c, right: r, up: y, light: shade(c) })));
    const face = openTemplate(new THREE.PlaneGeometry(w, h));
    meshes.repeat(material, face, locations.flatMap((c) => [
      { c: c - 0.071, right: r, up: y }, { c: c + 0.071, right: r, up: y, yaw: Math.PI },
    ]));
  };

  for (const p of platforms) for (const { r, inward } of p.edges) {
    const names = chainageRepeats(from + 9, to - 9, 36, 8).filter((c) => clearAccess(c, 0.9));
    const trains = chainageRepeats(from + 9, to - 9, 47, 19).filter((c) => clearAccess(c, 0.9));
    const destination = r < otherTrackAt(s) / 2 ? STATIONS.length - 1 : 0;
    hang(names, r + inward * 2.85, 3.63, 3.3, 0.825, board.hanging);
    hang(trains, r + inward * 2.48, 3.55, 2.95, 0.7375, displayBoard(destination));
  }
  const island = s.platform === 'island';
  const width = 3.6, height = 0.9;
  const fascia = openTemplate(openBox(width + 0.13, height + 0.085, 0.065, 0, 0, -0.034));
  const plane = openTemplate(new THREE.PlaneGeometry(width, height));
  const locations = chainageRepeats(from + 9, to - 9, 48, 10).flatMap((c) => [
    { c, right: outerLeft - 0.077, up: island ? 0.00 : H + 0.35, yaw: -Math.PI / 2, light: 0.84 },
    { c, right: outerRight + 0.077, up: island ? 0.00 : H + 0.35, yaw: Math.PI / 2, light: 0.84 },
  ]);
  meshes.repeat(M.frame, fascia, locations);
  meshes.repeat(board.wall, plane, locations);
}

function concourse(meshes: OpenMeshes, center: number, platforms: Platform[], left: number, right: number, accent: THREE.Material) {
  const from = center - DOWN_STAIR.hallHalf, to = center + DOWN_STAIR.hallHalf;
  const top = VIADUCT.slab - 0.25;
  const low = CONCOURSE - 0.29;
  const glazedTop = -1.55, glazedBase = -4.24;
  const l = left + 0.36, r = right - 0.36;
  const grid = extent(from, to);
  const exterior = () => 0.64;
  meshes.profile(grid, [[l, CONCOURSE], [r, CONCOURSE]], M.stair, () => 0.39, [3, 3]);
  meshes.profile(grid, [[r, low], [l, low]], M.structure, () => 0.27, [3, 3]);
  for (const [x, direction] of [[l, -1], [r, 1]]) {
    const wall = (lo: number, hi: number, material: THREE.Material, shift = 0) =>
      meshes.profile(grid, direction < 0 ? [[x + shift, lo], [x + shift, hi]] : [[x + shift, hi], [x + shift, lo]],
        material, exterior, [2.4, 2.4]);
    wall(low, glazedBase, M.structure);
    wall(glazedBase, glazedTop, M.glass);
    wall(glazedTop, top, M.wall);
    wall(glazedTop + 0.26, glazedTop + 0.46, accent, direction * 0.012);
    const frames = chainageRepeats(from + 1, to, 2.4).map((c) => ({
      c, right: x, up: glazedBase, light: 0.60, scaleY: glazedTop - glazedBase,
    }));
    meshes.repeat(M.frame, MULLION, frames);
  }
  for (const [c, yaw] of [[from, 0], [to, Math.PI]]) {
    sectionFace(meshes, M.wall, c, (l + r) / 2, r - l, low, top, yaw, 0.66);
    sectionFace(meshes, M.trim, c + (c === from ? -0.009 : 0.009), (l + r) / 2, r - l - 1.28,
      glazedBase, glazedTop, yaw, 0.63);
  }
  const openings = platforms.map((p) => p.stairs).sort((a, b) => a - b);
  // A closed lobby at the far end, with a doorway in line with each stair: the way out to the street.
  const lobby = from + DOWN_STAIR.lobby, door = 1.05, head = CONCOURSE + 2.5; let side = l;
  const panel = (a: number, b: number, lo: number, hi: number, material: THREE.Material, c = lobby, light = 0.5) => sectionFace(meshes, material, c, (a + b) / 2, b - a, lo, hi, Math.PI, light);
  for (const o of openings) { panel(side, o - door, CONCOURSE, top, M.wall); panel(o - door, o + door, head, top, M.wall); panel(o - door - 0.12, o + door + 0.12, head, head + 0.42, accent, lobby + 0.02); side = o + door; }
  panel(side, r, CONCOURSE, top, M.wall); panel(l, r, CONCOURSE, top, M.recess, from + 0.05, 0.3);
  for (const [x, d] of [[l, -1], [r, 1]]) for (const k of [-1, 1]) meshes.profile(extent(from, lobby), d * k < 0 ? [[x + k * d * 0.02, low], [x + k * d * 0.02, top]] : [[x + k * d * 0.02, top], [x + k * d * 0.02, low]], k > 0 ? M.trim : M.recess, () => 0.4, [2.4, 2.4]);
  const stairEnd = center + STAIR_LENGTH / 2;
  const stairRoofStart = center - STAIR_LENGTH / 2 + (STAIR_HEADROOM + top - CONCOURSE) / (STAIR_RISE / STAIR_RUN);
  const ceilingRows = extent(stairRoofStart, stairEnd);
  const ceiling = (a: number, b: number, rows: number[]) =>
    meshes.profile(rows, [[b, top], [a, top]], M.structure, () => 0.32, [3, 3]);
  ceiling(l, r, extent(from, stairRoofStart));
  ceiling(l, r, extent(stairEnd, to));
  let last = l;
  for (const opening of openings) {
    ceiling(last, opening - STAIR_HALF, ceilingRows);
    last = opening + STAIR_HALF;
  }
  ceiling(last, r, ceilingRows);
  meshes.repeat(M.frame, LAMP_HOUSING, chainageRepeats(from + 1, to, 5, 0.5)
    .map((c) => ({ c, right: l + 2.5, up: top - 0.26, light: 0.34 })));
}

