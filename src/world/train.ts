import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { positionAt } from '../route/track';
import { STATIONS, TRAIN } from '../route/yellowLine';
import { contactHeightAt, GAUGE } from './layout';
import { DECALS, decalSheet, LAMP_Y, LAMPS, nosePaint, noseShell, noseZ, ROOF as roof, SIDE_END, YELLOW, type XY } from './livery';
import { DOOR_CENTRES, fillSaloon } from './passengers';
import { baked, surface } from './textures';

export interface CoachPose { position: THREE.Vector3; quaternion: THREE.Quaternion }

const PITCH = TRAIN.coachLength;
const FLOOR = 1.1;
const BODY_END = 10.76;
const DOOR_HALF = 0.825;
const DOOR_TOP = 3.27;
const WAIST = 2.09; // the sides lean in above this
const WINDOW_LOW = 2.2;
const WINDOW_HIGH = 3.06;
const BAND_LOW = 1.76;
const BAND_HIGH = 1.975;
const one = new THREE.Vector3(1, 1, 1);
const vertical = new THREE.Vector3(0, 1, 0);
const frontPoint = new THREE.Vector3(), rearPoint = new THREE.Vector3();
const right = new THREE.Vector3(), up = new THREE.Vector3(), back = new THREE.Vector3();
const basis = new THREE.Matrix4();

function frameFromEnds(front: THREE.Vector3, rear: THREE.Vector3, out: CoachPose) {
  out.position.addVectors(front, rear).multiplyScalar(0.5);
  back.subVectors(rear, front).normalize();
  right.crossVectors(vertical, back).normalize();
  up.crossVectors(back, right);
  out.quaternion.setFromRotationMatrix(basis.makeBasis(right, up, back));
  return out;
}

function spanPose(front: number, rear: number, out: CoachPose) {
  positionAt(front, frontPoint);
  positionAt(rear, rearPoint);
  return frameFromEnds(frontPoint, rearPoint, out);
}

/** The coach follows the chord between its two ends, including the change of elevation. */
export function coachPose(front: number, index: number, out: CoachPose): CoachPose {
  const head = front - index * PITCH;
  return spanPose(head, head - PITCH, out);
}

function standard(color: string, metalness = 0, roughness = 0.55) {
  return new THREE.MeshStandardMaterial({ color, metalness, roughness });
}

function lamp(color: string, brightness: number) {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(brightness), toneMapped: false });
}

function diagram() {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const inset = 64, lineY = canvas.height / 2;
  const step = (canvas.width - 2 * inset) / (STATIONS.length - 1);
  const ink = '#272728';
  ctx.fillStyle = '#f4f0e6';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#e9b41b';
  ctx.fillRect(inset, lineY - 5, canvas.width - 2 * inset, 10);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let labelAbove = true;
  STATIONS.forEach((station, i) => {
    const x = inset + i * step;
    ctx.fillStyle = ink;
    ctx.fillRect(x - 2.5, lineY - 12, 5, 24);
    if (!station.interchange) return;

    const stem = labelAbove ? lineY - 36 : lineY + 36;
    ctx.fillStyle = station.accent;
    ctx.fillRect(x - 1.5, Math.min(lineY, stem), 3, Math.abs(stem - lineY));
    ctx.beginPath();
    ctx.arc(x, lineY, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fdfbf1';
    ctx.beginPath();
    ctx.arc(x, lineY, 8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#1c2327';
    ctx.font = '600 34px "Kohinoor Devanagari", "Noto Sans Devanagari", sans-serif';
    ctx.fillText(station.hindi, x, labelAbove ? 29 : 188, 2.8 * step);
    ctx.font = '600 31px Arial, sans-serif';
    ctx.fillText(station.name, x, labelAbove ? 66 : 225, 2.8 * step);
    labelAbove = !labelAbove;
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshBasicMaterial({ map });
}

function makeMaterials() {
  return {
    steel: baked({
      ...surface('brushed-steel'), color: '#c3c1ba', metalness: 0.78, roughness: 0.56,
      normalScale: new THREE.Vector2(0.24, 0.24), envMapIntensity: 1.9,
    }),
    roof: standard('#a2a4a2', 0.5, 0.5),
    pale: standard('#9b9d98', 0.25, 0.6),
    grille: standard('#4c5052', 0.4, 0.7),
    crimson: standard('#3a1c1b', 0.25, 0.6),
    // Running gear: rust-brown frames, and wheels polished bright only where they meet the rail.
    rust: standard('#463d36', 0.15, 0.85),
    wheel: standard('#8f8a83', 0.7, 0.42),
    tread: standard('#c9cbca', 0.95, 0.16),
    ceramic: standard('#d8d4c8', 0, 0.3),
    nose: new THREE.MeshStandardMaterial({ ...nosePaint(), color: '#cdd0d2', roughness: 1, alphaTest: 0.5, envMapIntensity: 1.3 }),
    decal: new THREE.MeshStandardMaterial({ map: decalSheet(), roughness: 0.4, transparent: true, alphaTest: 0.02, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    bright: standard('#b6bdbe', 0.72, 0.34),
    edge: standard('#6e7779', 0.57, 0.48),
    yellow: standard(YELLOW, 0.05, 0.42),
    rubber: standard('#222629', 0.13, 0.78),
    machinery: standard('#3d4144', 0.46, 0.62),
    glass: new THREE.MeshStandardMaterial({
      color: '#10181c', metalness: 0.2, roughness: 0.08, transparent: true,
      opacity: 0.74, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    }),
    darkGlass: standard('#0f1518', 0.3, 0.12),
    trim: new THREE.MeshStandardMaterial({
      color: '#c2bcae', roughness: 0.66, emissive: '#c4ad86', emissiveIntensity: 0.13,
    }),
    floor: baked({
      ...surface('train-floor'), color: '#a5a7a8', normalScale: new THREE.Vector2(0.25, 0.25),
      emissive: '#474746', emissiveIntensity: 0.05,
    }),
    warm: lamp('#fff3dc', 1.88),
    white: lamp('#fff7e5', 2.85),
    red: lamp('#ff1c14', 1.7),
    diagram: diagram(),
  };
}

type Materials = ReturnType<typeof makeMaterials>;
type XYZ = readonly [number, number, number];
type GeometryByMaterial = Map<THREE.Material, THREE.BufferGeometry>;

class Parts {
  private readonly materials = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(material: THREE.Material, geometry: THREE.BufferGeometry) {
    if (material === materials?.steel || material === materials?.floor) {
      const position = geometry.getAttribute('position');
      const colors = new Float32Array(position.count * 3);
      for (let i = 0; i < position.count; i++) {
        const shade = material === materials.steel
          ? 0.52 + 0.47 * THREE.MathUtils.smoothstep(position.getY(i), 0.9, 3.34)
          : 0.84 - 0.41 * THREE.MathUtils.smoothstep(Math.abs(position.getX(i)), 0.67, 1.47);
        colors.fill(shade, i * 3, i * 3 + 3);
      }
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    // Merging needs every part to have an index.
    if (!geometry.index) geometry.setIndex(Array.from({ length: geometry.getAttribute('position').count }, (_, i) => i));
    const parts = this.materials.get(material);
    if (parts) parts.push(geometry);
    else this.materials.set(material, [geometry]);
  }

  box(material: THREE.Material, w: number, h: number, l: number, x = 0, y = 0, z = 0) {
    this.add(material, new THREE.BoxGeometry(w, h, l).translate(x, y, z));
  }

  rod(material: THREE.Material, radius: number, start: XYZ, end: XYZ, sides = 10) {
    const a = new THREE.Vector3(...start), b = new THREE.Vector3(...end);
    const axis = b.clone().sub(a);
    const q = new THREE.Quaternion().setFromUnitVectors(vertical, axis.clone().normalize());
    const centre = a.lerp(b, 0.5);
    this.add(material, new THREE.CylinderGeometry(radius, radius, axis.length(), sides)
      .applyQuaternion(q).translate(centre.x, centre.y, centre.z));
  }

  merge(): GeometryByMaterial {
    const result: GeometryByMaterial = new Map();
    for (const [material, geometries] of this.materials) {
      const combined = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries)!;
      result.set(material, combined);
      if (geometries.length > 1) for (const geometry of geometries) geometry.dispose();
    }
    return result;
  }
}

function rounded(x0: number, y0: number, x1: number, y1: number, r = 0): XY[] {
  if (!r) return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const centres: XY[] = [[x1 - r, y0 + r], [x1 - r, y1 - r], [x0 + r, y1 - r], [x0 + r, y0 + r]];
  return centres.flatMap(([x, y], i) => Array.from({ length: 5 }, (_, j): XY => {
    const angle = (i - 1 + j / 4) * Math.PI / 2;
    return [x + r * Math.cos(angle), y + r * Math.sin(angle)];
  }));
}

function panel(outline: XY[], hole?: XY[]) {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  if (hole) shape.holes.push(new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y))));
  return new THREE.ShapeGeometry(shape);
}

function remap(geometry: THREE.BufferGeometry, point: (x: number, y: number) => XYZ) {
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) position.setXYZ(i, ...point(position.getX(i), position.getY(i)));
  geometry.computeVertexNormals();
  return geometry;
}

function profileSweep(
  profile: readonly XY[], z0: (x: number, y: number) => number, z1: (x: number, y: number) => number,
  endProfile = profile,
) {
  const positions: number[] = [], uvs: number[] = [], triangles: number[] = [];
  let distance = 0;
  for (let i = 0; i < profile.length; i++) {
    const [x, y] = profile[i], [endX, endY] = endProfile[i];
    const start = z0(x, y), end = z1(endX, endY);
    if (i > 0) distance += Math.hypot(x - profile[i - 1][0], y - profile[i - 1][1]);
    positions.push(x, y, start, endX, endY, end);
    uvs.push(start / 2.5, distance, end / 2.5, distance);
    if (i > 0) {
      const k = 2 * i;
      triangles.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}

const bodyOutline: XY[] = [...roof, [1.6, 2.09], [1.6, FLOOR], [1.47, 0.9], [-1.47, 0.9], [-1.6, FLOOR], [-1.6, 2.09]];
const gangway = rounded(-0.82, FLOOR, 0.82, 3.16, 0.14);

function sideWidth(y: number) {
  if (y < FLOOR) return THREE.MathUtils.lerp(1.47, TRAIN.width / 2, (y - 0.9) / (FLOOR - 0.9));
  return TRAIN.width / 2 - Math.max(0, y - WAIST) * 0.05 / (3.33 - WAIST);
}

/** Map a side panel from longitudinal/height coordinates to the coach skin. */
function sidePanel(outline: XY[], side: number, offset: number, inward = false, hole?: XY[]) {
  const direction = inward ? side : -side;
  const oriented = (points: XY[]) => points.map(([z, y]): XY => [direction * z, y]);
  const geometry = panel(oriented(outline), hole && oriented(hole));
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2.25, uv.getY(i) / 1.3);
  return remap(geometry, (z, y) => [side * (sideWidth(y) + offset), y, direction * z]);
}

/** A marking laid on the side of the coach, `z` along it and `y` up. */
function decal(parts: Parts, m: Materials, which: keyof typeof DECALS, side: number, z: number, y: number, offset: number) {
  const { u, v, w, h } = DECALS[which], g = sidePanel(rounded(z - w / 2, y - h / 2, z + w / 2, y + h / 2), side, offset), uv = g.getAttribute('uv'), p = g.getAttribute('position');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u[0] + (u[1] - u[0]) * (0.5 - (side * (p.getZ(i) - z)) / w), v[0] + (v[1] - v[0]) * (0.5 + (p.getY(i) - y) / h));
  parts.add(m.decal, g);
}

function wall(parts: Parts, m: Materials, side: number, lo: number, hi: number, hasWindow: boolean, interior: boolean, marked = false) {
  const centre = (lo + hi) / 2, wide = hi - lo > 3;
  const face = (mat: THREE.Material, a: number, b: number, offset = 0, from = lo, to = hi) =>
    parts.add(mat, sidePanel(rounded(from, a, to, b), side, offset));
  face(m.steel, 0.9, FLOOR);
  face(m.steel, FLOOR, BAND_LOW);
  if (marked) {
    // The band stops for the emblem and its chevrons.
    face(m.yellow, BAND_LOW, BAND_HIGH, 0, lo, centre - 0.7); face(m.yellow, BAND_LOW, BAND_HIGH, 0, centre + 0.7, hi);
    face(m.steel, BAND_LOW, BAND_HIGH, 0, centre - 0.7, centre + 0.7);
    decal(parts, m, 'emblem', side, centre, (BAND_LOW + BAND_HIGH) / 2 - 0.02, 0.004);
  } else face(m.yellow, BAND_LOW, BAND_HIGH);
  face(m.steel, BAND_HIGH, WINDOW_LOW);

  const bounds = rounded(lo, WINDOW_LOW, hi, WINDOW_HIGH);
  // One wide window between doors, a narrow one at the ends.
  const half = wide ? 1.02 : Math.min(0.235, (hi - lo) / 2 - 0.1);
  const opening = rounded(centre - half, WINDOW_LOW + 0.02, centre + half, WINDOW_HIGH - 0.02, 0.11);
  const pane = rounded(centre - half + 0.04, WINDOW_LOW + 0.06, centre + half - 0.04, WINDOW_HIGH - 0.06, 0.075);
  parts.add(m.steel, sidePanel(bounds, side, 0, false, hasWindow ? opening : undefined));
  if (hasWindow) {
    parts.add(m.rubber, sidePanel(opening, side, 0.009, false, pane));
    parts.add(m.glass, sidePanel(pane, side, -0.012));
    if (marked) decal(parts, m, 'eight', side, centre - side * 0.62, (WINDOW_LOW + WINDOW_HIGH) / 2, 0.002);
  }
  face(m.steel, WINDOW_HIGH, 3.33);
  // Sheets of the skin meet in fine upright joints; a gutter runs above the doors.
  for (const z of wide ? [lo + 0.36, hi - 0.36] : []) parts.add(m.edge, sidePanel(rounded(z - 0.004, FLOOR, z + 0.004, 3.33), side, 0.002));

  if (interior) {
    parts.add(m.trim, sidePanel(rounded(lo, FLOOR, hi, 3.33), side, -0.13, true, hasWindow ? opening : undefined));
    if (hasWindow) parts.add(m.rubber, sidePanel(opening, side, -0.139, true, pane));
  }
}

function buildShell(m: Materials, interior: boolean) {
  const body = new Parts();
  body.add(m.roof, profileSweep(roof, () => -SIDE_END, () => SIDE_END));
  body.box(m.machinery, 2.97, 0.17, 2 * SIDE_END, 0, 0.985);
  for (const side of [-1, 1]) {
    let begin = -SIDE_END;
    for (const [i, door] of DOOR_CENTRES.entries()) {
      const jamb = door - DOOR_HALF;
      wall(body, m, side, begin, jamb, true, interior, i === 1 || i === 3);
      body.add(m.steel, sidePanel(rounded(jamb, DOOR_TOP, door + DOOR_HALF, 3.33), side, 0));
      body.box(m.bright, 0.23, 0.064, 2 * DOOR_HALF, side * 1.491, FLOOR - 0.041, door);
      body.box(m.rubber, 0.014, 0.102, 2 * DOOR_HALF, side * 1.61, FLOOR - 0.082, door);
      for (const direction of [-1, 1]) {
        body.box(m.rubber, 0.15, DOOR_TOP - FLOOR, 0.036, side * 1.51,
          (DOOR_TOP + FLOOR) / 2, door + direction * (DOOR_HALF + 0.003));
      }
      body.box(m.edge, 0.15, 0.034, 2 * DOOR_HALF, side * 1.51, DOOR_TOP - 0.017, door);
      begin = door + DOOR_HALF;
    }
    wall(body, m, side, begin, SIDE_END, true, interior);
    body.box(m.edge, 0.045, 0.066, 2 * SIDE_END, side * 1.48, 0.954);
    body.box(m.bright, 0.03, 0.035, 2 * SIDE_END, side * 1.558, 3.352); // gutter
  }

  for (const [x, y, z, w, h, l] of [
    [0, 0.66, 0, 1.8, 0.52, 4.2], [-0.78, 0.61, 3.44, 0.78, 0.54, 2.1],
    [0.78, 0.67, -3.58, 0.88, 0.43, 2.35], [0.77, 0.67, 3.65, 0.78, 0.43, 1.78],
    [-0.67, 0.67, -3.63, 0.85, 0.43, 2.25],
  ]) {
    body.box(m.machinery, w, h, l, x, y, z);
    body.box(m.edge, 0.029, h * 0.72, l * 0.87, x + Math.sign(x || 1) * (w / 2 + 0.014), y, z);
  }
  for (const side of [-1, 1]) body.rod(m.rubber, 0.032, [side * 1.22, 0.83, -9.8], [side * 1.22, 0.83, 9.8]);
  // Ribs along the roof sheets.
  for (let i = -11; i <= 11; i++) { const x = i * 0.118, y = roofHeight(x); body.box(m.roof, 0.022, 0.018, 2 * SIDE_END, x, y + 0.006); }
  for (const z of [-5.6, 5.6]) airConditioner(body, m, z);
  for (const z of [-1.6, 0.4, 1.9]) body.box(m.pale, 0.62, 0.05, 0.9, z > 0 ? 0.55 : -0.5, 3.87, z);
  return body.merge();
}

function roofHeight(x: number) {
  const i = Math.max(1, roof.findIndex(([rx]) => rx >= x)), [x0, y0] = roof[i - 1], [x1, y1] = roof[i];
  return THREE.MathUtils.lerp(y0, y1, (x - x0) / (x1 - x0));
}

/** Large roof unit: sloping sides with louvres, grilles at the ends and two fans on top. */
function airConditioner(body: Parts, m: Materials, z: number) {
  const foot: XY[] = [[-1.2, 3.72], [-1.16, 3.9], [-0.88, 4.13], [0.88, 4.13], [1.16, 3.9], [1.2, 3.72]], L = 1.95, slope = 0.34;
  const side = (y: number) => slope * THREE.MathUtils.smoothstep(y, 3.72, 4.13);
  body.add(m.pale, profileSweep(foot, (_, y) => z - L + side(y), (_, y) => z + L - side(y)));
  for (const k of [-1, 1]) {
    const end = panel(k > 0 ? foot : foot.map(([x, y]): XY => [-x, y])); if (k < 0) end.rotateY(Math.PI);
    const p = end.getAttribute('position'); for (let i = 0; i < p.count; i++) p.setZ(i, z + k * (L - side(p.getY(i)))); end.computeVertexNormals(); body.add(m.pale, end);
    body.box(m.grille, 1.5, 0.2, 0.03, 0, 3.93, z + k * (L - side(3.93) + 0.004));
    // Louvres along the sloping sides.
    for (const at of [-1.12, -0.38, 0.38, 1.12]) {
      const g = new THREE.BoxGeometry(0.26, 0.02, 0.62).rotateZ(-k * 0.69).translate(k * 1.03, 4.012, z + at); body.add(m.grille, g);
      for (let i = -2; i <= 2; i++) body.add(m.pale, new THREE.BoxGeometry(0.016, 0.03, 0.62).rotateZ(-k * 0.69).translate(k * (1.03 + i * 0.045), 4.018 - i * 0.037, z + at));
    }
    // Fan under a round guard.
    const fan = z + k * 0.72;
    body.rod(m.pale, 0.47, [0, 4.12, fan], [0, 4.155, fan], 28); body.rod(m.grille, 0.42, [0, 4.13, fan], [0, 4.158, fan], 28);
    for (const r of [0.14, 0.27, 0.4]) body.add(m.edge, new THREE.TorusGeometry(r, 0.008, 5, 26).rotateX(Math.PI / 2).translate(0, 4.163, fan));
    for (let i = 0; i < 4; i++) body.add(m.edge, new THREE.BoxGeometry(0.84, 0.01, 0.014).rotateY((i * Math.PI) / 4).translate(0, 4.163, fan));
  }
  body.box(m.edge, 1.7, 0.012, 0.02, 0, 4.133, z);
}

function floorPanel(width: number, length: number, z = 0, height = FLOOR) {
  const floor = new THREE.PlaneGeometry(width, length, 6).rotateX(-Math.PI / 2).translate(0, height, z);
  const uv = floor.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * width, uv.getY(i) * length);
  return floor;
}

function buildSaloon(m: Materials) {
  const interior = new Parts();
  interior.add(m.floor, floorPanel(2.955, 2 * SIDE_END));
  interior.box(m.trim, 2.35, 0.062, 2 * SIDE_END, 0, 3.49);
  const liner: XY[] = [[1.47, 3.32], [1.38, 3.45], [1.16, 3.49], [-1.16, 3.49], [-1.38, 3.45], [-1.47, 3.32]];
  interior.add(m.trim, profileSweep(liner, () => -SIDE_END, () => SIDE_END));
  interior.box(m.edge, 0.43, 0.03, 2 * SIDE_END - 0.03, 0, 3.443);
  for (let i = -24; i <= 24; i++) {
    interior.box(m.rubber, 0.345, 0.009, 0.034, 0, 3.425, i * 0.4);
  }

  for (const side of [-1, 1]) {
    interior.box(m.warm, 0.133, 0.023, 2 * SIDE_END - 0.06, side * 0.91, 3.447);
    interior.box(m.edge, 0.105, 0.017, 2 * SIDE_END, side * 0.59, 3.45);
    interior.rod(m.bright, 0.021, [side * 1.04, 3.265, -9.55], [side * 1.04, 3.265, 9.55]);

    for (const door of DOOR_CENTRES) {
      interior.box(m.trim, 0.09, 0.17, 1.73, side * 1.43, 3.35, door);
      const sign = new THREE.PlaneGeometry(1.58, 0.166).rotateY(-side * Math.PI / 2)
        .translate(side * 1.383, 3.35, door);
      interior.add(m.diagram, sign);
      for (const direction of [-1, 1]) {
        const z = door + direction * 1.02;
        interior.rod(m.yellow, 0.023, [side * 0.91, FLOOR, z], [side * 0.91, 3.42, z]);
        interior.rod(m.edge, 0.033, [side * 0.91, FLOOR + 0.005, z], [side * 0.91, FLOOR + 0.048, z]);
      }
    }

    for (let i = 0; i < DOOR_CENTRES.length - 1; i++) {
      const z = (DOOR_CENTRES[i] + DOOR_CENTRES[i + 1]) / 2;
      const length = DOOR_CENTRES[i + 1] - DOOR_CENTRES[i] - 2.14;
      const bench: XY[] = [
        [0.972, 1.551], [0.992, 1.593], [1.115, 1.58], [1.31, 1.57], [1.375, 1.625],
        [1.426, 1.971], [1.452, 1.986], [1.472, 1.963], [1.422, 1.592], [1.378, 1.52], [1.008, 1.524],
      ].map(([x, y]): XY => [side * x, y]);
      if (side < 0) bench.reverse();
      interior.add(m.bright, profileSweep([...bench, bench[0]], () => z - length / 2, () => z + length / 2));
      interior.add(m.bright, panel(bench).translate(0, 0, z + length / 2));
      interior.add(m.bright, panel(bench.map(([x, y]): XY => [-x, y])).rotateY(Math.PI).translate(0, 0, z - length / 2));
      for (const k of [-1, 1]) {
        interior.box(m.edge, 0.32, 0.29, 0.085, side * 1.29, 1.37, z + k * (length / 2 - 0.2));
        interior.rod(m.bright, 0.021, [side * 1.05, 1.57, z + k * (length / 2 + 0.025)],
          [side * 1.05, 2.21, z + k * (length / 2 + 0.025)]);
      }
      for (let k = -2; k <= 2; k++) {
        const at = z + k * 0.49;
        interior.rod(m.rubber, 0.011, [side * 1.04, 3.265, at], [side * 1.04, 3.096, at], 6);
        const handle = new THREE.TorusGeometry(0.087, 0.012, 6, 14)
          .rotateY(Math.PI / 2).translate(side * 1.04, 3.015, at);
        interior.add(m.yellow, handle);
      }
    }
  }
  return interior.merge();
}

function buildDoor(m: Materials, interior: boolean) {
  const leaf = new Parts(), width = DOOR_HALF - 0.012;
  const h = width / 2;
  // The leaves hang outside the body and slide along it.
  const OUT = 0.024;
  const opening = rounded(-0.215, 2.24, 0.215, 3.08, 0.1);
  const pane = rounded(-0.178, 2.277, 0.178, 3.043, 0.07);
  const skin = rounded(-h, FLOOR + 0.019, h, DOOR_TOP - 0.027);
  leaf.add(m.steel, sidePanel(rounded(-h, FLOOR + 0.019, h, BAND_LOW), 1, OUT));
  leaf.add(m.yellow, sidePanel(rounded(-h, BAND_LOW, h, BAND_HIGH), 1, OUT));
  leaf.add(m.steel, sidePanel(rounded(-h, BAND_HIGH, h, DOOR_TOP - 0.027), 1, OUT, false, opening));
  leaf.add(m.rubber, sidePanel(opening, 1, OUT + 0.008, false, pane));
  leaf.add(m.glass, sidePanel(pane, 1, OUT - 0.01));
  // Dark seals along both edges, and the thickness of the leaf.
  for (const k of [-1, 1]) { leaf.add(m.rubber, sidePanel(rounded(k * h - 0.013, FLOOR + 0.019, k * h + 0.013, DOOR_TOP - 0.027), 1, OUT + 0.003)); leaf.box(m.edge, 0.07, DOOR_TOP - FLOOR - 0.05, 0.012, 1.553, (DOOR_TOP + FLOOR) / 2, k * (h - 0.004)); }
  leaf.box(m.edge, 0.05, 0.05, width - 0.02, 1.6, FLOOR + 0.03);
  if (interior) {
    leaf.add(m.trim, sidePanel(skin, 1, -0.108, true, opening));
    leaf.add(m.rubber, sidePanel(opening, 1, -0.116, true, pane));
  }
  return leaf.merge();
}

const WHEEL = 0.43, FLANGE = 0.03;

/**
 * Two solid steel wheels pressed on an axle, turning together: there is no rubber tyre. Each has a coned tread, a flange
 * on its inner side that guides it, a dished web, and a hub. Lightening holes and paint marks show the turning.
 */
function buildWheelset(m: Materials) {
  const w = new Parts();
  // Profile as [radius, distance outwards]; turned about the axle.
  const lathe = (profile: [number, number][], material: THREE.Material, side: number) => {
    const points = profile.map(([r, x]) => new THREE.Vector2(r, x)), g = new THREE.LatheGeometry(side > 0 ? points : points.map((p) => new THREE.Vector2(p.x, -p.y)).reverse(), 40).rotateZ(-Math.PI / 2);
    w.add(material, g.translate(side * GAUGE / 2, 0, 0));
  };
  for (const side of [-1, 1]) {
    lathe([[WHEEL + FLANGE - 0.012, -0.036], [WHEEL + FLANGE, -0.026], [WHEEL + FLANGE - 0.004, -0.012], [WHEEL + 0.006, 0.002], [WHEEL, 0.02], [WHEEL - 0.003, 0.085], [WHEEL - 0.012, 0.094]], m.tread, side);
    lathe([[WHEEL - 0.012, 0.094], [WHEEL - 0.06, 0.094], [WHEEL - 0.066, 0.06], [0.3, 0.036], [0.2, 0.04], [0.15, 0.09], [0.145, 0.115], [0, 0.115]], m.wheel, side);
    lathe([[0, -0.05], [0.15, -0.05], [0.16, -0.012], [0.3, -0.004], [WHEEL - 0.066, -0.03], [WHEEL + FLANGE - 0.012, -0.036]], m.wheel, side);
    // Brake disc faces bolted to the web, holes, and a painted line across rim and hub.
    for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; w.rod(m.rubber, 0.026, [side * (GAUGE / 2 + 0.03), Math.cos(a) * 0.255, Math.sin(a) * 0.255], [side * (GAUGE / 2 + 0.05), Math.cos(a) * 0.255, Math.sin(a) * 0.255], 12); }
    w.box(m.pale, 0.006, 0.05, 0.016, side * (GAUGE / 2 + 0.096), WHEEL - 0.036, 0);
  }
  w.rod(m.wheel, 0.085, [-GAUGE / 2, 0, 0], [GAUGE / 2, 0, 0], 18);
  // Gear case on the axle.
  w.rod(m.rust, 0.19, [-0.34, 0, 0], [-0.16, 0, 0], 20);
  return w.merge();
}

/** Bogie frame with axle boxes, rubber springs, air bags, motors and brake units. */
function buildBogie(m: Materials) {
  const bogie = new Parts();
  for (const side of [-1, 1]) {
    // Side frame: dropped in the middle, rising over each axle box.
    const sole = new THREE.Shape([[-1.62, 0.5], [-1.62, 0.7], [-1.36, 0.79], [-0.82, 0.76], [-0.5, 0.6], [0.5, 0.6], [0.82, 0.76], [1.36, 0.79], [1.62, 0.7], [1.62, 0.5], [1.44, 0.6], [0.86, 0.58], [0.56, 0.4], [-0.56, 0.4], [-0.86, 0.58], [-1.44, 0.6]].map(([z, y]) => new THREE.Vector2(z, y)));
    bogie.add(m.rust, new THREE.ExtrudeGeometry(sole, { depth: 0.17, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(side * 1.1 + 0.085, 0, 0));
    for (const z of [-1.14, 1.14]) {
      // Axle box with a bolted end cap, between two pairs of layered springs.
      bogie.box(m.rust, 0.26, 0.27, 0.3, side * 1.1, WHEEL, z);
      bogie.rod(m.machinery, 0.115, [side * 1.23, WHEEL, z], [side * 1.265, WHEEL, z], 20); bogie.rod(m.edge, 0.05, [side * 1.262, WHEEL, z], [side * 1.28, WHEEL, z], 14);
      for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; bogie.rod(m.edge, 0.012, [side * 1.263, WHEEL + Math.cos(a) * 0.088, z + Math.sin(a) * 0.088], [side * 1.275, WHEEL + Math.cos(a) * 0.088, z + Math.sin(a) * 0.088], 6); }
      for (const k of [-1, 1]) for (let i = 0; i < 4; i++) bogie.add(i % 2 ? m.edge : m.rubber, new THREE.BoxGeometry(0.2, 0.27, 0.021).rotateX(k * 0.16).translate(side * 1.1, 0.5, z + k * (0.17 + i * 0.024)));
      // Brake unit hugging the inner side of the wheel.
      bogie.box(m.machinery, 0.16, 0.2, 0.2, side * 0.68, 0.6, z - Math.sign(z) * 0.5); bogie.box(m.rubber, 0.08, 0.22, 0.045, side * 0.84, 0.45, z - Math.sign(z) * 0.475);
    }
    // Air bag under the coach floor, a damper beside it and the lifting bracket.
    for (let i = 0; i < 3; i++) bogie.add(m.rubber, new THREE.TorusGeometry(0.2, 0.05, 10, 24).rotateX(Math.PI / 2).translate(side * 0.95, 0.7 + i * 0.06, 0));
    bogie.box(m.edge, 0.42, 0.03, 0.5, side * 0.95, 0.87, 0); bogie.rod(m.edge, 0.028, [side * 1.27, 0.5, -0.3], [side * 1.27, 0.82, 0.18], 10); bogie.rod(m.pale, 0.04, [side * 1.27, 0.5, -0.3], [side * 1.27, 0.66, -0.06], 10);
    // Air pipe along the frame.
    bogie.rod(m.rubber, 0.014, [side * 1.22, 0.83, -1.3], [side * 1.22, 0.83, 1.3], 6);
  }
  bogie.box(m.rust, 2.1, 0.2, 0.5, 0, 0.6);
  for (const z of [-0.62, 0.62]) { bogie.rod(m.machinery, 0.2, [-0.12, 0.5, z], [0.5, 0.5, z], 18); for (let i = 0; i < 5; i++) bogie.rod(m.edge, 0.207, [i * 0.1 - 0.04, 0.5, z], [i * 0.1 - 0.025, 0.5, z], 18); }
  return bogie.merge();
}

// Single-arm pantograph. The two arms fold and rise so that the head follows the wire: high in the open, low in tunnels.
const PANTO = { z: 9.05, pivot: 4.03, foot: 0.62, lower: 1.12, upper: 0.98, head: 0.06, coupling: 1.32 };

/** Fixed part: maroon base on ribbed insulators, the big supply insulator beside it and the cable to the next coach. */
function buildPantographBase(m: Materials) {
  const p = new Parts();
  p.box(m.roof, 1.7, 0.04, 2.3, 0, 3.862, 0.1);
  for (const x of [-0.42, 0.42]) for (const z of [-0.55, 0.7]) { p.rod(m.rubber, 0.045, [x, 3.87, z], [x, 3.99, z], 12); for (const y of [3.885, 3.915, 3.945, 3.975]) p.rod(m.rubber, 0.074, [x, y, z], [x, y + 0.012, z], 16); }
  for (const x of [-0.42, 0.42]) p.box(m.crimson, 0.075, 0.055, 1.42, x, 4.012, 0.08);
  for (const z of [-0.58, 0.05, 0.72]) p.box(m.crimson, 0.92, 0.05, 0.075, 0, 4.012, z);
  // Raising springs and the air cylinder, then the bearing the lower arm turns on.
  for (const x of [-0.13, 0.13]) { p.rod(m.crimson, 0.034, [x, 4.03, -0.35], [x, 4.03, 0.4], 12); p.rod(m.edge, 0.012, [x, 4.03, -0.5], [x, 4.03, 0.6], 6); }
  p.rod(m.crimson, 0.05, [-0.36, PANTO.pivot, PANTO.foot], [0.36, PANTO.pivot, PANTO.foot], 14); for (const x of [-0.3, 0.3]) p.box(m.crimson, 0.05, 0.12, 0.16, x, 4.04, PANTO.foot);
  for (let i = 0; i < 9; i++) p.rod(m.rubber, i % 2 ? 0.14 : 0.105, [0.55, 3.87 + i * 0.024, -1.0], [0.55, 3.894 + i * 0.024, -1.0], 20);
  p.rod(m.machinery, 0.13, [0.55, 4.085, -1.0], [0.55, 4.105, -1.0], 20);
  p.rod(m.rubber, 0.02, [0.55, 4.1, -1.0], [0.4, 4.03, -0.55], 8); p.rod(m.rubber, 0.024, [0.55, 4.09, -1.0], [0.55, 4.02, 1.5], 8);
  return p.merge();
}
/** Arms are built along +z from their hinge. */
function buildLowerArm(m: Materials) {
  const p = new Parts(), L = PANTO.lower;
  p.rod(m.machinery, 0.04, [0, 0, 0], [0, 0, L], 14); p.rod(m.edge, 0.011, [0.1, -0.035, 0.12], [0.07, -0.045, L - 0.02], 6);
  p.rod(m.machinery, 0.05, [-0.14, 0, L], [0.14, 0, L], 14); p.rod(m.crimson, 0.058, [-0.05, 0, 0], [0.05, 0, 0], 14);
  return p.merge();
}
function buildUpperArm(m: Materials) {
  const p = new Parts(), L = PANTO.upper;
  p.rod(m.machinery, 0.031, [0, 0, 0], [0, 0, L], 12); p.rod(m.edge, 0.009, [-0.08, -0.03, 0.05], [-0.06, -0.03, L - 0.04], 6); p.rod(m.machinery, 0.026, [-0.32, 0, L], [0.32, 0, L], 10);
  return p.merge();
}
/** Collector head: two carbon strips with horns curving down at the ends. The origin is the top of the carbon. */
function buildPantographHead(m: Materials) {
  const p = new Parts();
  for (const z of [-0.15, 0.15]) {
    p.box(m.rubber, 1.06, 0.022, 0.05, 0, -0.011, z); p.box(m.edge, 1.1, 0.02, 0.036, 0, -0.032, z);
    for (const s of [-1, 1]) { p.rod(m.machinery, 0.013, [s * 0.54, -0.024, z], [s * 0.72, -0.07, z], 8); p.rod(m.machinery, 0.013, [s * 0.72, -0.07, z], [s * 0.83, -0.17, z], 8); p.rod(m.machinery, 0.011, [s * 0.83, -0.17, z], [s * 0.85, -0.25, z], 8); }
  }
  for (const s of [-1, 1]) { p.box(m.machinery, 0.03, 0.02, 0.34, s * 0.32, -0.05, 0); p.rod(m.edge, 0.014, [s * 0.32, -0.05, 0], [s * 0.32, -PANTO.head, 0], 8); }
  return p.merge();
}

function buildGangwayEnd(m: Materials, interior: boolean) {
  const end = new Parts();
  end.add(m.roof, profileSweep(roof, () => SIDE_END, () => BODY_END));
  for (const side of [-1, 1]) wall(end, m, side, SIDE_END, BODY_END, false, interior);
  end.add(m.steel, panel(bodyOutline, gangway).translate(0, 0, BODY_END));
  end.add(m.rubber, panel(rounded(-1, 1.01, 1, 3.35, 0.18), gangway).translate(0, 0, BODY_END + 0.018));
  if (interior) {
    end.add(m.trim, panel(bodyOutline.map(([x, y]): XY => [-x, y]), gangway)
      .rotateY(Math.PI).translate(0, 0, BODY_END - 0.035));
    end.add(m.floor, floorPanel(2.94, BODY_END - SIDE_END, (SIDE_END + BODY_END) / 2));
  }
  return end.merge();
}

const BRIDGE_CLEARANCE = 0.075;

function buildBellows(m: Materials) {
  // Built at unit length so the collars can follow the gap between adjacent coaches.
  const bellows = new Parts();
  const outer = rounded(-0.966, 1.027, 0.966, 3.313, 0.16).reverse();
  outer.push(outer[0]);
  const inner = gangway.slice();
  inner.push(inner[0]);
  const recess = outer.map(([x, y]): XY => [x * 0.955, 2.17 + (y - 2.17) * 0.958]);
  const folds = 8;
  for (let i = 0; i < folds; i++) {
    const z = -0.5 + i / folds, half = 0.5 / folds;
    bellows.add(m.rubber, profileSweep(outer, () => z, () => z + half, recess));
    bellows.add(m.machinery, profileSweep(recess, () => z + half, () => z + 2 * half, outer));
  }
  bellows.add(m.rubber, profileSweep(inner, () => -0.5, () => 0.5));
  bellows.box(m.edge, 1.56, 0.047, 1, 0, FLOOR - 0.009);
  bellows.box(m.machinery, 0.435, 0.28, 1.1, 0, 0.57);
  return bellows.merge();
}

/** A flat shape laid on the moulded nose, `offset` in front of it. */
function nosePanel(outline: XY[], offset = 0) {
  // Subdivide wide parts so they follow the curve without sinking through it.
  const pieces: THREE.BufferGeometry[] = [];
  const min = Math.min(...outline.map(([x]) => x)), max = Math.max(...outline.map(([x]) => x));
  const columns = Math.max(1, Math.ceil((max - min) / 0.16));
  for (let i = 0; i < columns; i++) {
    const lo = THREE.MathUtils.lerp(min, max, i / columns);
    const hi = THREE.MathUtils.lerp(min, max, (i + 1) / columns);
    const patch = clipFascia(clipFascia(outline, lo, 1), hi, -1);
    if (patch.length >= 3) pieces.push(panel(patch.map(([x, y]): XY => [-x, y])));
  }
  const geometry = pieces.length === 1 ? pieces[0] : mergeGeometries(pieces)!;
  if (pieces.length > 1) for (const piece of pieces) piece.dispose();
  return remap(geometry, (x, y) => [-x, y, noseZ(-x, y) - offset]);
}

function clipFascia(outline: XY[], x: number, side: number) {
  const output: XY[] = [];
  let a = outline[outline.length - 1];
  for (const b of outline) {
    const before = side * (a[0] - x) >= 0, after = side * (b[0] - x) >= 0;
    if (before !== after) output.push([x, THREE.MathUtils.lerp(a[1], b[1], (x - a[0]) / (b[0] - a[0]))]);
    if (after) output.push(b);
    a = b;
  }
  return output;
}

function buildCabEnd(m: Materials, interior: boolean) {
  const nose = new Parts();
  nose.add(m.nose, noseShell());
  // Behind the opening in the skirt: the coupler in its dark recess.
  nose.box(m.rubber, 1.3, 0.75, 0.05, 0, 0.8, -10.35); nose.box(m.rubber, 1.3, 0.05, 0.7, 0, 1.1, -10.6);
  nose.rod(m.machinery, 0.1, [0, 0.76, -10.3], [0, 0.76, -10.95], 16); nose.box(m.machinery, 0.34, 0.26, 0.24, 0, 0.76, -10.96);
  nose.rod(m.bright, 0.155, [0, 0.76, -11.05], [0, 0.76, -11.13], 26); nose.rod(m.machinery, 0.095, [0, 0.76, -11.12], [0, 0.76, -11.145], 22);
  nose.rod(m.edge, 0.045, [0.21, 0.83, -10.9], [0.21, 0.83, -11.12], 12); nose.rod(m.edge, 0.028, [-0.2, 0.87, -10.9], [-0.2, 0.87, -11.1], 10);
  for (const x of [-0.3, 0.32]) nose.rod(m.rubber, 0.022, [x, 0.98, -10.5], [x * 0.6, 0.62, -10.98], 8);
  for (const side of [-1, 1]) {
    // Ribbed blocks that would lock together in a collision.
    const x = side * 0.965, z = noseZ(x, 0.94);
    nose.box(m.rubber, 0.52, 0.38, 0.42, x, 0.94, z + 0.1);
    for (let i = 0; i < 5; i++) nose.box(m.machinery, 0.55, 0.044, 0.44, x, 0.785 + i * 0.078, z + 0.075);
    // Cab side door: joints, sill and an upright grab rail beside it.
    for (const at of [-9.77, -8.86]) nose.add(m.rubber, sidePanel(rounded(at - 0.009, FLOOR - 0.02, at + 0.009, 3.29), side, 0.004));
    nose.add(m.rubber, sidePanel(rounded(-9.77, 3.27, -8.86, 3.288), side, 0.004)); nose.box(m.edge, 0.09, 0.03, 0.92, side * 1.62, FLOOR - 0.03, -9.315);
    nose.rod(m.bright, 0.017, [side * 1.668, 1.3, -9.9], [side * 1.655, 2.55, -9.9], 12);
    for (const y of [1.3, 2.55]) nose.rod(m.bright, 0.017, [side * 1.58, y, -9.9], [side * 1.668, y, -9.9], 10);
    nose.box(m.edge, 0.02, 0.09, 0.03, side * 1.61, 1.62, -8.99);
    // Step below the cab door, and a small mirror housing at the shoulder.
    nose.box(m.machinery, 0.1, 0.03, 0.5, side * 1.5, 0.62, -9.3);
    nose.add(m.bright, new THREE.SphereGeometry(0.062, 16, 12).scale(1, 0.75, 1.3).translate(side * 1.575, 3.24, -10.0));
  }
  // The trailing edge of the moulding stands slightly proud of the steel.
  const lip = [...roof].map(([x, y]): XY => [x * 1.006, y + 0.012]);
  nose.add(m.pale, profileSweep(lip, () => -SIDE_END - 0.01, () => -SIDE_END + 0.05));
  if (interior) {
    nose.box(m.trim, 2.94, 2.34, 0.087, 0, 2.27, -8.75);
    nose.box(m.edge, 0.83, 2.06, 0.024, 0, 2.13, -8.69);
    nose.box(m.darkGlass, 0.48, 0.69, 0.02, 0, 2.62, -8.66);
  }
  return nose.merge();
}

const disc = (x: number, y: number, r: number) => Array.from({ length: 20 }, (_, i): XY => [x + Math.cos(i * Math.PI / 10) * r, y + Math.sin(i * Math.PI / 10) * r]);
function buildCabLights(m: Materials, trailing: boolean) {
  const lights = new Parts();
  for (const side of [-1, 1]) for (const x of LAMPS) lights.add(trailing ? m.red : m.white, nosePanel(disc(side * x, LAMP_Y, trailing ? 0.05 : 0.058), 0.012));
  return lights.merge();
}

// Windscreen wipers: each turns on a pivot at the foot of its glass and rests against the middle door. --------------
const PIVOT: XY = [0.86, 2.02], REST = 0.29, OUTER = -0.26;
function buildWiper(m: Materials) {
  const w = new Parts();
  w.rod(m.machinery, 0.03, [0, 0, 0.03], [0, 0, -0.04], 14); w.box(m.edge, 0.034, 0.1, 0.02, 0, 0.03, -0.03);
  w.rod(m.edge, 0.012, [0, 0.03, -0.036], [0, 0.72, -0.03], 8); w.rod(m.rubber, 0.0055, [0.022, 0.05, -0.032], [0.006, 0.7, -0.03], 6);
  w.box(m.edge, 0.02, 0.98, 0.012, 0, 0.72, -0.018); w.box(m.rubber, 0.007, 1.0, 0.026, 0, 0.72, -0.004); w.box(m.edge, 0.028, 0.06, 0.022, 0, 0.72, -0.028);
  return w.merge();
}
/** Frame of each wiper on the nose: y up the glass, z into it. */
const wiperFrames = [-1, 1].map((side) => {
  const at = (x: number, y: number) => new THREE.Vector3(side * x, y, noseZ(side * x, y)), foot = at(...PIVOT);
  const upward = at(PIVOT[0], 3.1).sub(foot).normalize(), across = at(1.1, 2.5).sub(at(0.6, 2.5)).multiplyScalar(side).normalize(), inward = new THREE.Vector3().crossVectors(across, upward).normalize();
  across.crossVectors(upward, inward);
  return { side, frame: new THREE.Matrix4().makeBasis(across, upward, inward).setPosition(foot.addScaledVector(inward, -0.03)) };
});

let materials: Materials | undefined;
/** After dark the lit saloon shows through the windows; by day they look almost black. */
export function setTrainGlass(dark: number) {
  if (!materials) return;
  materials.glass.opacity = THREE.MathUtils.lerp(0.76, 0.26, dark); materials.trim.emissiveIntensity = THREE.MathUtils.lerp(0.13, 0.42, dark);
}
let common: ReturnType<typeof commonTemplates> | undefined;
const templates = new Map<boolean, ReturnType<typeof coachTemplates>>();

function commonTemplates(m: Materials) {
  return {
    bogie: buildBogie(m), wheelset: buildWheelset(m), pantograph: buildPantographBase(m), lowerArm: buildLowerArm(m), upperArm: buildUpperArm(m), collector: buildPantographHead(m), bellows: buildBellows(m),
    wiper: buildWiper(m), headlight: buildCabLights(m, false), tailLight: buildCabLights(m, true),
  };
}

function coachTemplates(m: Materials, interior: boolean) {
  return {
    shell: buildShell(m, interior), end: buildGangwayEnd(m, interior),
    nose: buildCabEnd(m, interior), door: buildDoor(m, interior),
    saloon: interior ? buildSaloon(m) : undefined,
  };
}

class Instances {
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly matrices: THREE.InstancedBufferAttribute;

  constructor(group: THREE.Group, name: string, template: GeometryByMaterial, capacity: number, darkGlazing = false) {
    this.matrices = new THREE.InstancedBufferAttribute(new Float32Array(16 * capacity), 16).setUsage(THREE.DynamicDrawUsage);
    for (const [material, geometry] of template) {
      const mesh = new THREE.InstancedMesh(geometry, darkGlazing && material === materials!.glass ? materials!.darkGlass : material, capacity);
      mesh.name = name;
      mesh.instanceMatrix = this.matrices;
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.meshes.push(mesh);
      group.add(mesh);
    }
  }

  set(index: number, matrix: THREE.Matrix4) {
    matrix.toArray(this.matrices.array, index * 16);
  }

  finish(count: number) {
    for (const mesh of this.meshes) mesh.count = count;
    this.matrices.needsUpdate = true;
  }
}

type View = 'cab' | 'outside';

export class TrainModel {
  readonly group = new THREE.Group();
  private readonly shells: Instances;
  private readonly ends: Instances;
  private readonly noses: Instances;
  private readonly doors: Instances;
  private readonly saloons?: Instances;
  private readonly bogies: Instances;
  private readonly wheelsets: Instances;
  private readonly pantographs: Instances;
  private readonly lowerArms: Instances;
  private readonly upperArms: Instances;
  private readonly collectors: Instances;
  private readonly bellows: Instances;
  private readonly headlights: Instances;
  private readonly tailLights: Instances;
  private readonly wipers: Instances;
  /** Where the wipers are: 0 at rest, 1 at the far side of the glass. */
  wipe = 0;
  private readonly passengers: THREE.Object3D[] = [];
  private readonly poses: CoachPose[] = Array.from({ length: TRAIN.coaches }, () => ({
    position: new THREE.Vector3(), quaternion: new THREE.Quaternion(),
  }));
  private readonly auxiliary: CoachPose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  private readonly firstCollar = new THREE.Vector3();
  private readonly secondCollar = new THREE.Vector3();
  private readonly bridgeScale = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();
  private readonly offset = new THREE.Matrix4();
  private readonly swing = new THREE.Matrix4();
  private readonly flip = new THREE.Matrix4().makeRotationY(Math.PI);
  private view: View = 'outside';
  private front = 0;
  private doorState: { position: number; side: 'left' | 'right' } = { position: 0, side: 'right' };
  private lights = true;

  /** Chainage `behind` metres back from the front, for the wire above. */
  private readonly contact: (front: number, behind: number) => number;
  /** World point on the train's track, `behind` metres back from its front. */
  private readonly along: (front: number, behind: number, out: THREE.Vector3) => void;

  /** `along` puts the train on another track or facing the other way; by default it runs south on ours. */
  constructor(options?: { interior?: boolean; northbound?: boolean; along?: (front: number, behind: number, out: THREE.Vector3) => void }) {
    this.along = options?.along ?? ((front, behind, out) => { positionAt(front - behind, out); });
    this.contact = options?.northbound ? (front, behind) => front + behind : (front, behind) => front - behind;
    const interior = options?.interior ?? true;
    const m = materials ??= makeMaterials();
    const shared = common ??= commonTemplates(m);
    let coach = templates.get(interior);
    if (!coach) {
      coach = coachTemplates(m, interior);
      templates.set(interior, coach);
    }

    const group = this.group, count = TRAIN.coaches;
    this.shells = new Instances(group, 'Coach body', coach.shell, count, !interior);
    this.ends = new Instances(group, 'Gangway ends', coach.end, 2 * (count - 1));
    this.noses = new Instances(group, 'Cab ends', coach.nose, 2);
    this.doors = new Instances(group, 'Sliding door leaves', coach.door, count * DOOR_CENTRES.length * 4, !interior);
    this.bogies = new Instances(group, 'Bogie assemblies', shared.bogie, count * 2);
    this.wheelsets = new Instances(group, 'Wheelsets', shared.wheelset, count * 4);
    this.pantographs = new Instances(group, 'Pantographs', shared.pantograph, 2);
    this.lowerArms = new Instances(group, 'Pantograph lower arms', shared.lowerArm, 2);
    this.upperArms = new Instances(group, 'Pantograph upper arms', shared.upperArm, 2);
    this.collectors = new Instances(group, 'Collector heads', shared.collector, 2);
    this.bellows = new Instances(group, 'Gangway bellows', shared.bellows, count - 1);
    this.headlights = new Instances(group, 'Headlights', shared.headlight, 1);
    this.wipers = new Instances(group, 'Wipers', shared.wiper, 4);
    this.tailLights = new Instances(group, 'Tail lights', shared.tailLight, 1);
    if (coach.saloon) {
      this.saloons = new Instances(group, 'Saloon fit-out', coach.saloon, count);
      for (let i = 0; i < count; i++) this.passengers.push(fillSaloon(group, 7523 + 983 * i));
    }
    this.update(0, this.doorState, true);
  }

  update(front: number, doors: { position: number; side: 'left' | 'right' }, lights: boolean): void {
    this.front = front;
    this.doorState.position = doors.position;
    this.doorState.side = doors.side;
    this.lights = lights;
    const travel = THREE.MathUtils.clamp(doors.position, 0, 1) * DOOR_HALF;
    const openSide = doors.side === 'right' ? 1 : -1;
    const first = this.view === 'cab' ? 1 : 0;
    const last = TRAIN.coaches - 1;
    let wiperCount = 0, wheelCount = 0;
    const wipers = (end: THREE.Matrix4) => {
      for (const { side, frame } of wiperFrames) this.wipers.set(wiperCount++, this.swing.makeRotationZ(side * THREE.MathUtils.lerp(REST, OUTER, this.wipe)).premultiply(frame).premultiply(end));
    };
    let endCount = 0, doorCount = 0, noseCount = 0, bogieCount = 0, pantoCount = 0, bridgeCount = 0;

    for (let i = 0; i < this.poses.length; i++) {
      const pose = this.span(front, i * PITCH, (i + 1) * PITCH, this.poses[i]);
      const people = this.passengers[i];
      if (people) {
        people.visible = i >= first;
        people.position.copy(pose.position);
        people.quaternion.copy(pose.quaternion);
      }
      if (i < first) continue;

      const base = this.matrix.compose(pose.position, pose.quaternion, one);
      this.shells.set(i - first, base);
      this.saloons?.set(i - first, base);
      if (i === 2 || i === last - 1) this.pantograph(pantoCount++, base, i * PITCH + PITCH / 2 + PANTO.z);
      if (i < last) this.ends.set(endCount++, base);
      if (i === 0) {
        this.noses.set(noseCount++, base);
        this.headlights.set(0, base); wipers(base);
      }
      if (i > 0) {
        this.offset.multiplyMatrices(base, this.flip);
        this.ends.set(endCount++, this.offset);
        if (i === last) {
          this.noses.set(noseCount++, this.offset);
          this.tailLights.set(0, this.offset); wipers(this.offset);
        }
      }

      for (let side = -1; side <= 1; side += 2) {
        for (const centre of DOOR_CENTRES) {
          for (let leaf = -1; leaf <= 1; leaf += 2) {
            const z = centre + leaf * (DOOR_HALF / 2 + (side === openSide ? travel : 0));
            this.offset.makeTranslation(0, 0, z);
            if (side === -1) this.offset.multiply(this.flip);
            this.offset.premultiply(base);
            this.doors.set(doorCount++, this.offset);
          }
        }
      }

      for (let z = -7.03; z < 8; z += 14.06) {
        const centre = (i + 0.5) * PITCH + z;
        const bogie = this.span(front, centre - 1.14, centre + 1.14, this.auxiliary);
        const frame = this.offset.compose(bogie.position, bogie.quaternion, one);
        // Wheels roll without slipping, so their angle is simply the distance travelled.
        for (const axle of [-1.14, 1.14]) this.wheelsets.set(wheelCount++, this.swing.makeRotationX(-(front / WHEEL) % (2 * Math.PI)).setPosition(0, WHEEL, axle).premultiply(frame));
        this.bogies.set(bogieCount++, frame);
      }
      if (i > first) {
        const leading = this.poses[i - 1];
        this.firstCollar.set(0, 0, BODY_END).applyQuaternion(leading.quaternion).add(leading.position);
        this.secondCollar.set(0, 0, -BODY_END).applyQuaternion(pose.quaternion).add(pose.position);
        const gap = this.firstCollar.distanceTo(this.secondCollar);
        const bridge = frameFromEnds(this.firstCollar, this.secondCollar, this.auxiliary);
        this.bridgeScale.set(1, 1, gap + 2 * BRIDGE_CLEARANCE);
        this.bellows.set(bridgeCount++, this.offset.compose(bridge.position, bridge.quaternion, this.bridgeScale));
      }
    }
    this.shells.finish(TRAIN.coaches - first);
    this.saloons?.finish(TRAIN.coaches - first);
    this.ends.finish(endCount);
    this.noses.finish(noseCount);
    this.doors.finish(doorCount);
    this.bogies.finish(bogieCount);
    this.wheelsets.finish(wheelCount);
    for (const p of [this.pantographs, this.lowerArms, this.upperArms, this.collectors]) p.finish(pantoCount);
    this.bellows.finish(bridgeCount);
    this.headlights.finish(first === 0 && lights ? 1 : 0);
    this.tailLights.finish(1); this.wipers.finish(wiperCount);
  }

  /** Folds one pantograph so that its carbon strips touch the wire above them. */
  private pantograph(index: number, coach: THREE.Matrix4, behind: number) {
    const { pivot, foot, lower, upper, head, z } = PANTO, c = this.contact(this.front, behind);
    // The head rides the wire with a slight tremble at speed.
    const rise = contactHeightAt(c) + 0.0035 * Math.sin(c * 1.9) * Math.sin(c * 0.37) - pivot - head;
    // Both arms rise together; find the angle that brings the head to the wire.
    let a = 0.02, b = 1.1; for (let i = 0; i < 16; i++) { const m = (a + b) / 2; if (lower * Math.sin(m) + upper * Math.sin(m * PANTO.coupling) < rise) a = m; else b = m; }
    const low = (a + b) / 2, up = low * PANTO.coupling, kneeY = pivot + lower * Math.sin(low), kneeZ = foot - lower * Math.cos(low), topY = kneeY + upper * Math.sin(up), topZ = kneeZ + upper * Math.cos(up);
    const part = (list: Instances, y: number, along: number, turn: number) => list.set(index, this.offset.makeRotationX(turn).setPosition(0, y, z + along).premultiply(coach));
    part(this.pantographs, 0, 0, 0); part(this.lowerArms, pivot, foot, Math.PI + low); part(this.upperArms, kneeY, kneeZ, -up); part(this.collectors, topY + head, topZ, 0);
  }

  private span(front: number, near: number, far: number, out: CoachPose) {
    this.along(front, near, frontPoint);
    this.along(front, far, rearPoint);
    return frameFromEnds(frontPoint, rearPoint, out);
  }

  /** The separate driving cab replaces the lead coach wherever the driver can clip it. */
  setView(view: View): void {
    if (this.view === view) return;
    this.view = view;
    this.update(this.front, this.doorState, this.lights);
  }
}
