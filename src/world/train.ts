import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { positionAt } from '../route/track';
import { STATIONS, TRAIN } from '../route/yellowLine';
import { GAUGE } from './layout';
import { DOOR_CENTRES, fillSaloon } from './passengers';
import { baked, surface } from './textures';

export interface CoachPose { position: THREE.Vector3; quaternion: THREE.Quaternion }

const PITCH = TRAIN.coachLength;
const FLOOR = 1.1;
const BODY_END = 10.76;
const SIDE_END = 10.05;
const DOOR_HALF = 0.825;
const DOOR_TOP = 3.27;
const WINDOW_LOW = 2.09;
const WINDOW_HIGH = 3.025;
const BAND_LOW = 1.91;
const BAND_HIGH = 2.075;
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
      ...surface('brushed-steel'), color: '#d0d2d1', metalness: 0.72, roughness: 0.64,
      normalScale: new THREE.Vector2(0.32, 0.32),
    }),
    roof: standard('#7c8587', 0.59, 0.57),
    bright: standard('#b6bdbe', 0.72, 0.34),
    edge: standard('#6e7779', 0.57, 0.48),
    yellow: standard('#efb60b', 0.29, 0.38),
    rubber: standard('#222629', 0.13, 0.78),
    machinery: standard('#3d4144', 0.46, 0.62),
    glass: new THREE.MeshStandardMaterial({
      color: '#466069', metalness: 0.22, roughness: 0.2, transparent: true,
      opacity: 0.46, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    }),
    darkGlass: standard('#182125', 0.38, 0.2),
    trim: new THREE.MeshStandardMaterial({
      color: '#ded8ca', roughness: 0.66, emissive: '#c4ad86', emissiveIntensity: 0.13,
    }),
    floor: baked({
      ...surface('train-floor'), color: '#a5a7a8', normalScale: new THREE.Vector2(0.25, 0.25),
      emissive: '#474746', emissiveIntensity: 0.05,
    }),
    warm: lamp('#fff3dc', 1.88),
    white: lamp('#fff7e5', 2.85),
    red: lamp('#ff3027', 2.55),
    diagram: diagram(),
  };
}

type Materials = ReturnType<typeof makeMaterials>;
type XY = readonly [number, number];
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

const roof: XY[] = [
  [-1.55, 3.33], [-1.49, 3.52], [-1.36, 3.69], [-1.15, 3.79], [-0.78, 3.835],
  [0, 3.85], [0.78, 3.835], [1.15, 3.79], [1.36, 3.69], [1.49, 3.52], [1.55, 3.33],
];
const bodyOutline: XY[] = [...roof, [1.6, 2.09], [1.6, FLOOR], [1.47, 0.9], [-1.47, 0.9], [-1.6, FLOOR], [-1.6, 2.09]];
const gangway = rounded(-0.82, FLOOR, 0.82, 3.16, 0.14);

function sideWidth(y: number) {
  if (y < FLOOR) return THREE.MathUtils.lerp(1.47, TRAIN.width / 2, (y - 0.9) / (FLOOR - 0.9));
  return TRAIN.width / 2 - Math.max(0, y - WINDOW_LOW) * 0.05 / (3.33 - WINDOW_LOW);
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

function wall(parts: Parts, m: Materials, side: number, lo: number, hi: number, hasWindow: boolean, interior: boolean) {
  const face = (mat: THREE.Material, a: number, b: number, offset = 0) =>
    parts.add(mat, sidePanel(rounded(lo, a, hi, b), side, offset));
  face(m.steel, 0.9, FLOOR);
  face(m.steel, FLOOR, BAND_LOW);
  face(m.yellow, BAND_LOW, BAND_HIGH);
  face(m.steel, BAND_HIGH, WINDOW_LOW);

  const bounds = rounded(lo, WINDOW_LOW, hi, WINDOW_HIGH);
  const inset = hi - lo > 3 ? 0.76 : 0.17;
  const opening = rounded(lo + inset, WINDOW_LOW + 0.025, hi - inset, WINDOW_HIGH - 0.025, 0.145);
  const pane = rounded(lo + inset + 0.048, WINDOW_LOW + 0.073, hi - inset - 0.048, WINDOW_HIGH - 0.073, 0.1);
  parts.add(m.steel, sidePanel(bounds, side, 0, false, hasWindow ? opening : undefined));
  if (hasWindow) {
    parts.add(m.rubber, sidePanel(opening, side, 0.009, false, pane));
    parts.add(m.glass, sidePanel(pane, side, -0.026));
    if (hi - lo > 3) {
      const centre = (lo + hi) / 2;
      parts.add(m.rubber, sidePanel(rounded(centre - 0.018, WINDOW_LOW + 0.058, centre + 0.018, WINDOW_HIGH - 0.058), side, -0.012));
    }
  }
  face(m.steel, WINDOW_HIGH, 3.33);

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
    for (const door of DOOR_CENTRES) {
      const jamb = door - DOOR_HALF;
      wall(body, m, side, begin, jamb, true, interior);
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
  for (const z of [-5.25, 5.25]) {
    body.box(m.roof, 1.63, 0.18, 3.36, 0, 3.87, z);
    body.box(m.edge, 1.5, 0.035, 3.19, 0, 3.97, z);
    for (let i = -6; i <= 6; i++) {
      body.box(m.rubber, 1.24, 0.014, 0.044, 0, 3.993, z + i * 0.19);
    }
  }
  return body.merge();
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
      interior.box(m.trim, 0.11, 0.181, 1.73, side * 1.48, 3.366, door);
      const sign = new THREE.PlaneGeometry(1.58, 0.166).rotateY(-side * Math.PI / 2)
        .translate(side * 1.414, 3.365, door);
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
  const opening = rounded(-0.249, 2.116, 0.249, 2.997, 0.105);
  const pane = rounded(-0.209, 2.156, 0.209, 2.957, 0.074);
  const skin = rounded(-h, FLOOR + 0.019, h, DOOR_TOP - 0.027, 0.024);
  leaf.add(m.steel, sidePanel(skin, 1, -0.042, false, opening));
  leaf.add(m.rubber, sidePanel(opening, 1, -0.033, false, pane));
  leaf.add(m.glass, sidePanel(pane, 1, -0.056));
  leaf.box(m.edge, 0.027, 0.06, width - 0.035, 1.547, FLOOR + 0.048);
  if (interior) {
    leaf.add(m.trim, sidePanel(skin, 1, -0.108, true, opening));
    leaf.add(m.rubber, sidePanel(opening, 1, -0.116, true, pane));
  }
  return leaf.merge();
}

function buildBogie(m: Materials) {
  const bogie = new Parts();
  const radius = 0.385;
  for (const z of [-1.14, 1.14]) {
    bogie.rod(m.machinery, 0.092, [-1.04, radius, z], [1.04, radius, z]);
    for (const side of [-1, 1]) {
      const x = side * GAUGE / 2;
      bogie.rod(m.machinery, radius, [x - 0.066, radius, z], [x + 0.066, radius, z], 22);
      bogie.rod(m.edge, radius + 0.003, [x - 0.041, radius, z], [x + 0.041, radius, z], 22);
      bogie.rod(m.rubber, radius + 0.026, [x - side * 0.073, radius, z], [x - side * 0.061, radius, z], 22);
      bogie.rod(m.edge, 0.153, [side * 0.927, radius, z], [side * 1.115, radius, z], 12);
      bogie.box(m.machinery, 0.24, 0.24, 0.39, side * 1.015, 0.59, z);
    }
  }
  bogie.box(m.machinery, 1.68, 0.2, 0.55, 0, 0.68);
  for (const side of [-1, 1]) {
    bogie.box(m.machinery, 0.24, 0.242, 2.84, side * 0.984, 0.57);
    bogie.rod(m.rubber, 0.198, [side * 0.77, 0.685, 0], [side * 0.77, 0.875, 0], 16);
    bogie.box(m.edge, 0.325, 0.054, 0.61, side * 0.83, 0.815);
  }
  return bogie.merge();
}

function buildPantograph(m: Materials) {
  const p = new Parts();
  p.box(m.roof, 1.2, 0.07, 1.65, 0, 3.864, 0.35);
  for (const x of [-0.38, 0.38]) {
    for (const z of [-0.17, 0.85]) {
      p.rod(m.rubber, 0.076, [x, 3.895, z], [x, 4.035, z], 10);
      for (const y of [3.92, 3.958, 3.996]) p.rod(m.edge, 0.082, [x, y, z], [x, y + 0.012, z]);
    }
    p.rod(m.machinery, 0.038, [x, 3.99, 0.88], [x * 0.82, 4.119, -0.61]);
    p.rod(m.edge, 0.026, [x * 0.82, 4.119, -0.61], [x * 0.79, 4.22, 0.26]);
    p.rod(m.edge, 0.016, [x, 4.014, -0.18], [x * 0.79, 4.22, 0.26]);
  }
  p.rod(m.machinery, 0.025, [-0.43, 4.118, -0.61], [0.43, 4.118, -0.61]);
  p.box(m.edge, 1.23, 0.045, 0.24, 0, 4.227, 0.26);
  p.box(m.rubber, 1.46, 0.027, 0.093, 0, 4.2665, 0.2);
  p.box(m.rubber, 1.46, 0.027, 0.093, 0, 4.2665, 0.33);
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

function noseZ(x: number, y: number) {
  return -10.965 + Math.max(0, y - 1.93) * 0.267 + 0.19 * (x / 1.6) ** 6;
}

function nosePanel(outline: XY[], offset = 0) {
  // Subdivide wide parts so the glazing follows the curved fascia without sinking through it.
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
  const positions = geometry.getAttribute('position'), normals = geometry.getAttribute('normal');
  const n = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    const x = -positions.getX(i), y = positions.getY(i);
    positions.setXYZ(i, x, y, noseZ(x, y) - offset);
    n.set(0.19 * 6 / 1.6 * (x / 1.6) ** 5, y > 1.93 ? 0.267 : 0, -1).normalize();
    normals.setXYZ(i, n.x, n.y, n.z);
  }
  return geometry;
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
  const levels = [0.86, 1.02, 1.34, 1.91, 1.93, 2.075, 2.44, 3.04, 3.33, 3.52, 3.69, 3.79, 3.835, 3.85];
  const widths = [1.29, 1.46, 1.53, 1.55, 1.55, 1.55, 1.54, 1.49, 1.45, 1.38, 1.27, 1.08, 0.73, 0.015];
  const materialAt = (y: number) => y < 1.02 ? m.machinery : y >= 1.91 && y < 2.075 ? m.yellow : m.steel;
  const shoulderWidth = (y: number) => {
    if (y <= 3.33) return sideWidth(Math.max(0.9, y));
    const half = roof.slice(5).reverse();
    const hi = half.findIndex(([, h]) => h >= y);
    const [x0, h0] = half[hi - 1], [x1, h1] = half[hi];
    return THREE.MathUtils.lerp(x0, x1, (y - h0) / (h1 - h0));
  };
  for (let i = 1; i < levels.length; i++) {
    const y0 = levels[i - 1], y1 = levels[i], w0 = widths[i - 1], w1 = widths[i];
    for (let k = -4; k < 4; k++) {
      nose.add(materialAt(y0), nosePanel([
        [w0 * k / 4, y0], [w0 * (k + 1) / 4, y0],
        [w1 * (k + 1) / 4, y1], [w1 * k / 4, y1],
      ]));
    }
  }
  // A tapered shoulder joins each side and the roof to the raked cab face.
  for (const side of [-1, 1]) {
    for (let i = 1; i < levels.length; i++) {
      const y0 = levels[i - 1], y1 = levels[i], w0 = widths[i - 1], w1 = widths[i];
      const mat = y0 >= 3.33 ? m.roof : materialAt(y0);
      const g = new THREE.PlaneGeometry(1, 1);
      nose.add(mat, remap(g, (x, y) => {
        const t = y + 0.5;
        const a = side * x + 0.5;
        const h = THREE.MathUtils.lerp(y0, y1, t);
        const w = THREE.MathUtils.lerp(w0, w1, t);
        return [side * THREE.MathUtils.lerp(shoulderWidth(h), w, a), h, THREE.MathUtils.lerp(-SIDE_END, noseZ(w, h), a)];
      }));
    }
  }

  nose.add(m.rubber, nosePanel(rounded(-1.398, 2.144, 1.398, 3.568, 0.24), 0.031));
  nose.add(m.darkGlass, nosePanel(rounded(-1.29, 2.26, 1.29, 3.32, 0.18), 0.079));
  nose.add(m.machinery, nosePanel(rounded(-0.72, 3.375, 0.72, 3.553, 0.046), 0.049));
  nose.add(m.darkGlass, nosePanel(rounded(-0.663, 3.408, 0.663, 3.523, 0.025), 0.064));
  nose.add(m.rubber, nosePanel(rounded(-0.54, 0.893, 0.54, 1.235, 0.078), 0.045));
  nose.box(m.edge, 0.38, 0.22, 0.265, 0, 1.027, -10.956);
  nose.box(m.machinery, 0.17, 0.118, 0.034, 0, 1.027, -11.102);
  for (const side of [-1, 1]) {
    const x = side * 1.015;
    nose.add(m.rubber, nosePanel(rounded(x - 0.299, 1.47, x + 0.299, 1.797, 0.074), 0.044));
    for (const cx of [x - 0.124, x + 0.124]) {
      nose.add(m.darkGlass, nosePanel(rounded(cx - 0.087, 1.544, cx + 0.087, 1.718, 0.083), 0.065));
    }
    const armX = side * 0.42, tipX = side * 0.99;
    nose.rod(m.rubber, 0.022, [armX, 2.285, noseZ(armX, 2.285) - 0.134], [tipX, 2.824, noseZ(tipX, 2.824) - 0.146], 8);
    nose.rod(m.rubber, 0.023, [tipX - side * 0.22, 2.647, noseZ(tipX, 2.647) - 0.147],
      [tipX + side * 0.13, 2.99, noseZ(tipX, 2.99) - 0.144], 8);
  }
  if (interior) {
    nose.box(m.trim, 2.94, 2.34, 0.087, 0, 2.27, -9.68);
    nose.box(m.edge, 0.83, 2.06, 0.024, 0, 2.13, -9.619);
    nose.box(m.darkGlass, 0.48, 0.69, 0.02, 0, 2.62, -9.592);
  }
  return nose.merge();
}

function buildCabLights(m: Materials, trailing: boolean) {
  const lights = new Parts();
  for (const side of [-1, 1]) {
    for (const x of trailing ? [side * 1.14] : [side * 1.14, side * 0.89]) {
      lights.add(trailing ? m.red : m.white,
        nosePanel(rounded(x - 0.063, 1.566, x + 0.063, 1.696, 0.061), 0.087));
    }
  }
  return lights.merge();
}

let materials: Materials | undefined;
let common: ReturnType<typeof commonTemplates> | undefined;
const templates = new Map<boolean, ReturnType<typeof coachTemplates>>();

function commonTemplates(m: Materials) {
  return {
    bogie: buildBogie(m), pantograph: buildPantograph(m), bellows: buildBellows(m),
    headlight: buildCabLights(m, false), tailLight: buildCabLights(m, true),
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

type View = 'cab' | 'window' | 'saloon' | 'outside';

export class TrainModel {
  readonly group = new THREE.Group();
  private readonly shells: Instances;
  private readonly ends: Instances;
  private readonly noses: Instances;
  private readonly doors: Instances;
  private readonly saloons?: Instances;
  private readonly bogies: Instances;
  private readonly pantographs: Instances;
  private readonly bellows: Instances;
  private readonly headlights: Instances;
  private readonly tailLights: Instances;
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
  private readonly flip = new THREE.Matrix4().makeRotationY(Math.PI);
  private view: View = 'outside';
  private front = 0;
  private doorState: { position: number; side: 'left' | 'right' } = { position: 0, side: 'right' };
  private lights = true;

  constructor(options?: { interior?: boolean }) {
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
    this.pantographs = new Instances(group, 'Pantographs', shared.pantograph, 2);
    this.bellows = new Instances(group, 'Gangway bellows', shared.bellows, count - 1);
    this.headlights = new Instances(group, 'Headlights', shared.headlight, 1);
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
    let endCount = 0, doorCount = 0, noseCount = 0, bogieCount = 0, pantoCount = 0, bridgeCount = 0;

    for (let i = 0; i < this.poses.length; i++) {
      const pose = coachPose(front, i, this.poses[i]);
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
      if (i === 2 || i === last) this.pantographs.set(pantoCount++, base);
      if (i < last) this.ends.set(endCount++, base);
      if (i === 0) {
        this.noses.set(noseCount++, base);
        this.headlights.set(0, base);
      }
      if (i > 0) {
        this.offset.multiplyMatrices(base, this.flip);
        this.ends.set(endCount++, this.offset);
        if (i === last) {
          this.noses.set(noseCount++, this.offset);
          this.tailLights.set(0, this.offset);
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

      const coachCentre = front - (i + 0.5) * PITCH;
      for (let z = -7.03; z < 8; z += 14.06) {
        const centre = coachCentre - z;
        const bogie = spanPose(centre + 1.14, centre - 1.14, this.auxiliary);
        this.bogies.set(bogieCount++, this.offset.compose(bogie.position, bogie.quaternion, one));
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
    this.pantographs.finish(pantoCount);
    this.bellows.finish(bridgeCount);
    this.headlights.finish(first === 0 && lights ? 1 : 0);
    this.tailLights.finish(1);
  }

  /** The separate driving cab replaces the lead coach wherever the driver can clip it. */
  setView(view: View): void {
    if (this.view === view) return;
    this.view = view;
    this.update(this.front, this.doorState, this.lights);
  }
}
