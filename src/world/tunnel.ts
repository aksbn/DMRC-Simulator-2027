import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { positionAt, gradientAt } from '../route/track';
import { GAUGE, TUNNEL } from './layout';
import { MAT } from './materials';
import { trackToWorld, trackYaw, type ProfilePoint } from './sweep';

const { radius: R, centre: CY, floor: FLOOR, lampSpacing, lampAngle } = TUNNEL;
const RING = 1.5;
const JOINT_HALF = 0.018;
const GRID = RING / 2;
const WALK_HEIGHT = 0.65;
const KERB = -1.77;
const POST = -1.89;

/** The bore, drawn clockwise from the left floor edge over the crown to the right. */
export const BORE: ProfilePoint[] = (() => {
  const low = Math.asin((FLOOR - CY) / R);
  const from = Math.PI - low, to = low;
  return Array.from({ length: 29 }, (_, i) => {
    const a = from + ((to - from) * i) / 28;
    return [R * Math.cos(a), CY + R * Math.sin(a)] as const;
  });
})();

const lightAngle = lampAngle - 0.17;
const lampAt: ProfilePoint = [-(R - 0.11) * Math.cos(lightAngle), CY + (R - 0.11) * Math.sin(lightAngle)];

/** No two fittings are equally bright: tubes age, a few are nearly gone, and some have been changed for whiter ones. */
export const lampLevel = (i: number) => { const h = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1; return h < 0.05 ? 0.12 : 0.72 + 0.42 * ((h * 7.31) % 1); };
export function lampTint(i: number, out: THREE.Color) { const h = Math.abs(Math.sin(i * 78.233) * 9631.7) % 1, k = lampLevel(i); return out.setRGB(k * (h < 0.3 ? 1.08 : 0.97), k, k * (h < 0.3 ? 0.8 : 1.06)); }

/** Light reaching a point from the two neighbouring fittings. */
export function lampShade(c: number, [right, up]: ProfilePoint): number {
  const along = c - Math.floor(c / lampSpacing) * lampSpacing;
  const across = (right - lampAt[0]) ** 2 + (up - lampAt[1]) ** 2;
  const near = across + along * along, far = across + (lampSpacing - along) ** 2;
  const i = Math.floor(c / lampSpacing);
  return 0.25 + (1.68 * lampLevel(i)) / (1 + 0.51 * near + 0.008 * near * near)
    + (1.68 * lampLevel(i + 1)) / (1 + 0.51 * far + 0.008 * far * far);
}

type Shade = typeof lampShade;

interface Section {
  c: number;
  x: number;
  y: number;
  z: number;
  cos: number;
  sin: number;
  grade: number;
}

function section(c: number, origin: THREE.Vector3): Section {
  const p = positionAt(c), yaw = trackYaw(c);
  return {
    c, x: p.x - origin.x, y: p.y - origin.y, z: p.z - origin.z,
    cos: Math.cos(yaw), sin: Math.sin(yaw), grade: gradientAt(c),
  };
}

/** Repeats belong to half-open intervals, including on the approach before chainage zero. */
function repeats(from: number, to: number, spacing: number, phase = 0): number[] {
  const points: number[] = [];
  const first = Math.ceil((from - phase) / spacing - 1e-10);
  const end = Math.ceil((to - phase) / spacing - 1e-10);
  for (let i = first; i < end; i++) {
    points.push(i * spacing + phase);
  }
  return points;
}

function grid(from: number, to: number, spacing: number, phase = 0): number[] {
  return [from, ...repeats(from, to, spacing, phase).filter((c) => c > from + 1e-9), to];
}

interface ProfileOptions {
  uv?: [number, number];
  smooth?: boolean;
  inward?: boolean;
  lining?: boolean;
}

/** Stationary sweeps share a world-aligned row grid and analytic normals at piece boundaries. */
class Sweeps {
  private readonly meshes = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(profile: readonly ProfilePoint[], rows: Section[], material: THREE.Material, shade: Shade, options: ProfileOptions = {}) {
    const { uv: [u, v] = [1, 1], smooth = false, inward = false, lining = false } = options;
    const edges = profile.length - 1, width = smooth ? edges + 1 : edges * 2;
    const vertexCount = rows.length * width;
    const position = new Float32Array(vertexCount * 3), normal = new Float32Array(position.length);
    const colour = new Float32Array(position.length), uv = new Float32Array(vertexCount * 2);
    const indexCount = (rows.length - 1) * edges * 6;
    const index = vertexCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
    const faces: ProfilePoint[] = [], distance = [0];
    for (let e = 0; e < edges; e++) {
      const dx = profile[e + 1][0] - profile[e][0], dy = profile[e + 1][1] - profile[e][1];
      const length = Math.hypot(dx, dy), sign = inward ? -1 : 1;
      faces.push([-dy * sign / length, dx * sign / length]);
      distance.push(distance[e] + length);
    }
    const columns = Array.from({ length: width }, (_, i) => {
      const edge = smooth ? Math.min(i, edges - 1) : i >> 1;
      const point = smooth ? i : edge + (i & 1);
      let [nx, ny] = faces[edge];
      if (smooth && (point > 0 && point < edges || profile[0] === profile[edges])) {
        const [px, py] = faces[(point + edges - 1) % edges];
        const [qx, qy] = faces[point % edges];
        const length = Math.hypot(px + qx, py + qy);
        nx = (px + qx) / length;
        ny = (py + qy) / length;
      }
      return { point: profile[point], v: distance[point] / v, nx, ny };
    });

    let vertex = 0, k = 0;
    for (const row of rows) {
      const { c, x, y, z, cos, sin, grade } = row;
      const ring = Math.round(c / RING), jointDistance = Math.abs(c - ring * RING);
      const groove = lining ? Math.max(0, 1 - jointDistance / JOINT_HALF) : 0;
      const expansion = groove * 0.010 / R;
      const tone = lining ? 0.95 + 0.095 * ((Math.floor(c / RING) * 97 % 53 + 53) % 53) / 52 : 1;
      for (const col of columns) {
        const [right, up] = col.point;
        const rx = right * (1 + expansion), ry = up + (up - CY) * expansion;
        const i = vertex * 3, j = vertex * 2;
        position[i] = x + rx * cos;
        position[i + 1] = y + ry;
        position[i + 2] = z - rx * sin;
        const along = col.ny * grade;
        normal[i] = col.nx * cos + along * sin;
        normal[i + 1] = col.ny;
        normal[i + 2] = -col.nx * sin + along * cos;
        uv[j] = c / u;
        uv[j + 1] = col.v;
        const light = shade(c, col.point) * (tone * (1 - groove) + 0.57 * groove);
        colour[i] = light;
        colour[i + 1] = light;
        colour[i + 2] = light;
        vertex++;
      }
      if (vertex === vertexCount) continue;
      const start = vertex - width;
      for (let e = 0; e < edges; e++) {
        const a = start + (smooth ? e : e * 2), b = a + 1, d = a + width, f = d + 1;
        index[k++] = a;
        index[k++] = inward ? d : b;
        index[k++] = inward ? b : d;
        index[k++] = b;
        index[k++] = inward ? d : f;
        index[k++] = inward ? f : d;
      }
    }
    this.keep(material, geometry(position, normal, colour, uv, index));
  }

  keep(material: THREE.Material, part: THREE.BufferGeometry) {
    const parts = this.meshes.get(material);
    if (parts) parts.push(part);
    else this.meshes.set(material, [part]);
  }

  attach(group: THREE.Group) {
    for (const [material, parts] of this.meshes) {
      const combined = parts.length === 1 ? parts[0] : mergeGeometries(parts)!;
      group.add(new THREE.Mesh(combined, material));
    }
  }
}

function geometry(position: Float32Array, normal: Float32Array, colour: Float32Array, uv: Float32Array, index: Uint16Array | Uint32Array) {
  return new THREE.BufferGeometry()
    .setAttribute('position', new THREE.BufferAttribute(position, 3))
    .setAttribute('normal', new THREE.BufferAttribute(normal, 3))
    .setAttribute('color', new THREE.BufferAttribute(colour, 3))
    .setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    .setIndex(new THREE.BufferAttribute(index, 1));
}

function tube(right: number, up: number, radius: number, sides = 8): ProfilePoint[] {
  const profile: ProfilePoint[] = Array.from({ length: sides }, (_, i) => {
    const a = -2 * Math.PI * i / sides;
    return [right + Math.cos(a) * radius, up + Math.sin(a) * radius];
  });
  return [...profile, profile[0]];
}

const box = (w: number, h: number, l: number, x = 0, y = 0, z = 0) =>
  new THREE.BoxGeometry(w, h, l).translate(x, y, z);
const cylinder = (r: number, h: number, y = 0) =>
  new THREE.CylinderGeometry(r, r, h, 8).translate(0, y, 0);

function assembly(...parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const result = parts.length === 1 ? parts[0] : mergeGeometries(parts)!;
  const rgb = new Float32Array(result.getAttribute('position').count * 3).fill(1);
  result.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  return result;
}

interface Placement { row: Section; point: ProfilePoint; angle?: number }

function placements(rows: Section[], point: ProfilePoint, angle = 0): Placement[] {
  return rows.map((row) => ({ row, point, angle }));
}

/** Geometry belongs to the piece. The templates survive streaming and disposal. */
function instances(group: THREE.Group, template: THREE.BufferGeometry, material: THREE.Material, points: Placement[], shade: Shade) {
  if (points.length === 0) return;
  const mesh = new THREE.InstancedMesh(template.clone(), material, points.length);
  const matrix = new THREE.Matrix4(), colour = new THREE.Color();
  const lit = material instanceof THREE.MeshStandardMaterial && material.vertexColors;
  points.forEach(({ row, point, angle = 0 }, i) => {
    const [right, up] = point;
    const { x, y, z, cos, sin, c } = row;
    const a = Math.cos(angle), b = Math.sin(angle);
    matrix.set(
      cos * a, -cos * b, sin, x + right * cos,
      b, a, 0, y + up,
      -sin * a, sin * b, cos, z - right * sin,
      0, 0, 0, 1,
    );
    mesh.setMatrixAt(i, matrix);
    if (lit) {
      const k = shade(c, point);
      mesh.setColorAt(i, colour.setRGB(k, k, k));
    }
  });
  group.add(mesh);
}

const BED_TOP = -0.205, BED_EDGE = 1.33;
const RAIL: ProfilePoint[] = [
  [0.034, -0.002], [0.035, -0.013], [0.031, -0.032], [0.011, -0.042],
  [0.009, -0.100], [0.060, -0.116], [0.062, -0.130], [-0.062, -0.130],
  [-0.060, -0.116], [-0.009, -0.100], [-0.011, -0.042], [-0.031, -0.032],
  [-0.035, -0.013], [-0.034, -0.002],
];
const RUNNING: ProfilePoint[] = [[-0.034, -0.002], [-0.026, 0], [0.026, 0], [0.034, -0.002]];
const BLOCK = assembly(box(0.31, 0.063, 0.26, 0, -0.1825));
const BASEPLATE = assembly(box(0.238, 0.028, 0.17, 0, -0.143));
const CLIPS = assembly(...[-1, 1].map((side) => {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * 0.092, -0.128, 0.057),
    new THREE.Vector3(side * 0.108, -0.112, 0.027),
    new THREE.Vector3(side * 0.104, -0.105, -0.034),
    new THREE.Vector3(side * 0.073, -0.104, -0.051),
    new THREE.Vector3(side * 0.053, -0.116, -0.025),
  ]);
  return new THREE.TubeGeometry(curve, 6, 0.009, 6);
}));
const CONDUCTOR_SUPPORT = assembly(
  box(0.32, 0.065, 0.12, 0, 4.736),
  box(0.26, 0.034, 0.095, 0, 4.465),
  box(0.032, 0.075, 0.09, 0.108, 4.43),
  box(0.032, 0.075, 0.09, -0.108, 4.43),
);
const INSULATOR = assembly(cylinder(0.038, 0.22, 4.59), ...[4.52, 4.56, 4.60, 4.64, 4.68].map((y) => cylinder(0.064, 0.015, y)));

function track(g: THREE.Group, sweeps: Sweeps, rows: Section[], from: number, to: number, origin: THREE.Vector3, offset: number, shade: Shade) {
  const add = (profile: ProfilePoint[], material: THREE.Material, uv?: [number, number]) =>
    sweeps.add(profile.map(([r, y]) => [r + offset, y]), rows, material, shade, { uv });

  add([[-BED_EDGE, FLOOR], [-1.26, BED_TOP], [-0.126, BED_TOP]], MAT.slab, [3, 3]);
  add([[0.126, BED_TOP], [1.26, BED_TOP], [BED_EDGE, FLOOR]], MAT.slab, [3, 3]);
  add([[-0.126, BED_TOP], [-0.096, -0.243], [0.096, -0.243], [0.126, BED_TOP]], MAT.drain);
  for (const side of [-1, 1]) {
    const x = side * GAUGE / 2;
    add(RAIL.map(([r, y]) => [x + r, y]), MAT.rail);
    add(RUNNING.map(([r, y]) => [x + r, y]), MAT.running);
  }

  add([[-0.046, 4.304], [-0.046, 4.335], [-0.021, 4.335], [-0.021, 4.42],
    [-0.063, 4.42], [-0.063, 4.441], [0.063, 4.441], [0.063, 4.42],
    [0.021, 4.42], [0.021, 4.335], [0.046, 4.335], [0.046, 4.304]], MAT.steel);
  add([[0.046, 4.304], [0.038, 4.279], [-0.038, 4.279], [-0.046, 4.304]], MAT.contact);

  const fastenings = repeats(from, to, 0.7).map((c) => section(c, origin));
  const shoes = [-1, 1].flatMap((side) => placements(fastenings, [offset + side * GAUGE / 2, 0]));
  instances(g, BLOCK, MAT.block, shoes, shade);
  instances(g, BASEPLATE, MAT.hardware, shoes, shade);
  instances(g, CLIPS, MAT.clip, shoes, shade);
  const hangers = placements(repeats(from, to, 8).map((c) => section(c, origin)), [offset, 0]);
  instances(g, CONDUCTOR_SUPPORT, MAT.hardware, hangers, (c, [r]) => shade(c, [r, 4.58]));
  instances(g, INSULATOR, MAT.insulator, hangers, (c, [r]) => shade(c, [r, 4.58]));
}

/** Slab, rails, fastenings and overhead conductor, shared by tunnels and stations. */
export function addTrack(g: THREE.Group, from: number, to: number, origin: THREE.Vector3, offset = 0, shade = lampShade) {
  const sweeps = new Sweeps();
  track(g, sweeps, grid(from, to, GRID).map((c) => section(c, origin)), from, to, origin, offset, shade);
  sweeps.attach(g);
}

const LAMP_HOUSING = assembly(box(0.165, 0.083, 1.31),
  box(0.078, 0.096, 0.115, 0, 0.085, -0.45), box(0.078, 0.096, 0.115, 0, 0.085, 0.45));
const LAMP_TUBE = assembly(cylinder(0.039, 1.18).rotateX(Math.PI / 2).translate(0, -0.049, 0));
const POSTS = assembly(cylinder(0.021, 0.94, 0.47), box(0.112, 0.018, 0.12, 0, 0.009));
const CABLES: ProfilePoint[] = Array.from({ length: 5 }, (_, i) => {
  const up = 2.96 + i * 0.067;
  return [-Math.sqrt(R * R - (up - CY) ** 2) + 0.127, up];
});
const CABLE_BRACKET = assembly(box(0.039, 0.35, 0.038, -0.128), box(0.188, 0.027, 0.046, -0.035, -0.177),
  ...CABLES.map(([r, y]) => box(0.051, 0.038, 0.047, r - CABLES[2][0], y - CABLES[2][1])));
const PIPE: ProfilePoint = [2.13, 0.41];
const PIPE_BRACKET = assembly(box(0.23, 0.045, 0.055, 0.14), cylinder(0.083, 0.05).rotateX(Math.PI / 2));
const POCKET_RIM = assembly(new THREE.LatheGeometry([
  new THREE.Vector2(0.031, 0.005), new THREE.Vector2(0.023, 0.011), new THREE.Vector2(0.017, 0.006),
], 10).scale(1.35, 1, 1).rotateZ(-Math.PI / 2));
const POCKET = assembly(new THREE.CircleGeometry(0.018, 10).scale(1, 1.35, 1).rotateY(Math.PI / 2).translate(0.006, 0, 0));
const SEGMENT_JOINTS = [3, 7, 11, 16, 21, 25];

function lining(sweeps: Sweeps, g: THREE.Group, from: number, to: number, origin: THREE.Vector3) {
  const chainages = [...grid(from, to, GRID), ...repeats(from, to, RING, JOINT_HALF), ...repeats(from, to, RING, -JOINT_HALF)];
  const ordered = chainages.sort((a, b) => a - b).filter((c, i, all) => i === 0 || c - all[i - 1] > 1e-9);
  const rows = ordered.map((c) => section(c, origin));
  sweeps.add(BORE, rows, MAT.lining, lampShade, { uv: [3, 3], smooth: true, inward: true, lining: true });

  // Thin staggered seams lie on individual lining facets and stop at each ring groove.
  const joints: { profile: ProfilePoint[]; rows: Section[] }[] = [];
  const pockets: Placement[] = [];
  for (let start = Math.floor(from / RING) * RING; start < to; start += RING) {
    const stagger = Math.abs(Math.round(start / RING) % 2);
    const seamRows = rows.filter(({ c }) => c >= start + JOINT_HALF - 1e-9 && c <= start + RING - JOINT_HALF + 1e-9);
    const centre = start + RING / 2;
    const pocketRow = centre >= from && centre < to ? section(centre, origin) : undefined;
    for (const j of SEGMENT_JOINTS) {
      const a = BORE[j + stagger], b = BORE[j + stagger + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
      const nx = dy / length, ny = -dx / length;
      if (seamRows.length > 1) {
        const joint = (t: number): ProfilePoint => [a[0] + dx * t + nx * 0.006, a[1] + dy * t + ny * 0.006];
        joints.push({ profile: [joint(0.48 - 0.005 / length), joint(0.48 + 0.005 / length)], rows: seamRows });
      }
      if (pocketRow) pockets.push({
        row: pocketRow, point: [a[0] + dx * 0.82, a[1] + dy * 0.82], angle: Math.atan2(ny, nx),
      });
    }
  }
  if (joints.length) {
    const vertices = joints.reduce((n, joint) => n + joint.rows.length * 2, 0);
    const position = new Float32Array(vertices * 3), normal = new Float32Array(position.length);
    const colour = new Float32Array(position.length), uv = new Float32Array(vertices * 2);
    const index = new Uint16Array((vertices - joints.length * 2) * 3);
    let vertex = 0, k = 0;
    for (const { profile: [a, b], rows } of joints) {
      const right = b[1] - a[1], up = a[0] - b[0], length = Math.hypot(right, up);
      for (let i = 0; i < rows.length; i++) {
        const { c, x, y, z, cos, sin } = rows[i];
        if (i < rows.length - 1) {
          index.set([vertex, vertex + 2, vertex + 1, vertex + 1, vertex + 2, vertex + 3], k);
          k += 6;
        }
        for (const point of [a, b]) {
          const p = vertex++ * 3;
          position.set([x + point[0] * cos, y + point[1], z - point[0] * sin], p);
          normal.set([right * cos / length, up / length, -right * sin / length], p);
          colour.fill(lampShade(c, point), p, p + 3);
        }
      }
    }
    sweeps.keep(MAT.joint, geometry(position, normal, colour, uv, index));
  }
  instances(g, POCKET_RIM, MAT.pocketRim, pockets, lampShade);
  instances(g, POCKET, MAT.pocket, pockets, lampShade);
}

const DOOR_FRAME = assembly(box(0.53, 2.19, 1.28, -0.245, 1.095), box(0.11, 0.037, 1.20, 0.026, 0.019));
const DOOR_LEAF = assembly(box(0.044, 2.04, 1.09, 0.031, 1.07));
const DOOR_FITTINGS = assembly(box(0.085, 0.048, 0.18, 0.083, 1.08, -0.39),
  box(0.077, 0.13, 0.034, 0.066, 0.38, 0.51), box(0.077, 0.13, 0.034, 0.066, 1.83, 0.51));
const PHONE = assembly(box(0.155, 0.39, 0.28), box(0.21, 0.044, 0.317, 0.018, 0.206));
const HANDSET = assembly(box(0.047, 0.295, 0.047, 0.09, 0, 0.062),
  box(0.062, 0.064, 0.079, 0.102, 0.114, 0.062), box(0.062, 0.064, 0.079, 0.102, -0.114, 0.062));

function board(draw: (ctx: CanvasRenderingContext2D) => void, lit = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  draw(canvas.getContext('2d')!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshBasicMaterial({
    map, color: new THREE.Color().multiplyScalar(lit ? 1.5 : 0.75), toneMapped: !lit,
  });
}

const exitBoards = [1, -1].map((direction) => board((ctx) => {
  ctx.fillStyle = '#116342';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#bed8c7';
  ctx.lineWidth = 4;
  ctx.strokeRect(5, 5, 246, 118);
  ctx.translate(128, 64);
  ctx.scale(direction, 1);
  ctx.strokeStyle = '#f3fff8';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(-51, 0);
  ctx.lineTo(51, 0);
  ctx.lineTo(25, -25);
  ctx.moveTo(51, 0);
  ctx.lineTo(25, 25);
  ctx.stroke();
}, true));

const markers = new Map<number, THREE.MeshBasicMaterial>();
function marker(hm: number) {
  let material = markers.get(hm);
  if (!material) {
    material = board((ctx) => {
      ctx.fillStyle = '#ded8c6';
      ctx.fillRect(0, 0, 256, 128);
      ctx.strokeStyle = '#383a35';
      ctx.lineWidth = 5;
      ctx.strokeRect(5, 5, 246, 118);
      ctx.fillStyle = '#1c211f';
      ctx.font = 'bold 76px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(hm), 128, 67);
    });
    markers.set(hm, material);
  }
  return material;
}

// Equipment on the walls: junction boxes with their conduits, relay cases, a dry riser with hose cabinets, and reflectors.
const JUNCTION = assembly(box(0.13, 0.30, 0.24), box(0.035, 1.55, 0.03, -0.03, 0.88, 0.05), box(0.035, 1.55, 0.03, -0.03, 0.88, -0.05), box(0.012, 0.24, 0.18, 0.07));
const CASE = assembly(box(0.30, 0.95, 0.72), box(0.014, 0.86, 0.32, 0.155, 0, 0.17), box(0.014, 0.86, 0.32, 0.155, 0, -0.17), box(0.03, 0.12, 0.025, 0.17, 0, 0.03), box(0.36, 0.04, 0.80, 0.01, 0.49));
const CASE_LABEL = assembly(box(0.012, 0.13, 0.13, 0.17, 0.27, 0.17), box(0.012, 0.05, 0.22, 0.17, -0.3, -0.17));
const CABINET = assembly(box(0.24, 0.72, 0.62), box(0.012, 0.6, 0.5, 0.125));
const REFLECTOR = assembly(box(0.012, 0.075, 0.055));
const COIL = assembly(new THREE.TorusGeometry(0.2, 0.022, 6, 18).rotateY(Math.PI / 2), new THREE.TorusGeometry(0.17, 0.02, 6, 18).rotateY(Math.PI / 2).translate(0.035, 0.01, 0));

const DOOR_INTERVAL = 250, DOOR_PHASE = 36;

function details(g: THREE.Group, from: number, to: number, origin: THREE.Vector3) {
  const place = (spacing: number, phase: number, point: ProfilePoint) =>
    placements(repeats(from, to, spacing, phase).map((c) => section(c, origin)), point);
  const doors = place(DOOR_INTERVAL, DOOR_PHASE, [-2.39, WALK_HEIGHT]);
  const doorShade: Shade = (c, [r, y]) => lampShade(c, [r, y + 1.08]);
  instances(g, DOOR_FRAME, MAT.hardware, doors, doorShade);
  instances(g, DOOR_LEAF, MAT.door, doors, doorShade);
  instances(g, DOOR_FITTINGS, MAT.steel, doors, doorShade);
  const phones = place(DOOR_INTERVAL, DOOR_PHASE + 1.85, [-2.66, 1.94]);
  instances(g, PHONE, MAT.phone, phones, lampShade);
  instances(g, HANDSET, MAT.cable, phones, lampShade);

  instances(g, JUNCTION, MAT.equipment, place(24, 7.4, [-2.63, 1.35]), lampShade);
  instances(g, COIL, MAT.cable, place(72, 31, [-2.52, 2.62]), lampShade);
  const cases = place(120, 58, [2.42, 1.35]).map((p) => ({ ...p, angle: Math.PI })); instances(g, CASE, MAT.equipment, cases, lampShade); instances(g, CASE_LABEL, MAT.warning, cases, lampShade);
  instances(g, CABINET, MAT.hose, place(90, 17, [2.50, 1.28]).map((p) => ({ ...p, angle: Math.PI })), lampShade);
  instances(g, REFLECTOR, MAT.reflector, place(10, 3, [KERB + 0.008, 0.42]), () => 1.6);

  const sign = (c: number, right: number, up: number, w: number, h: number, material: THREE.Material, yaw: number, reach: number) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    mesh.position.copy(trackToWorld(c, right, up)).sub(origin);
    mesh.rotation.y = trackYaw(c) + yaw;
    const mount = mergeGeometries([box(w + 0.02, h + 0.02, 0.024, 0, 0, -0.018),
      box(0.09, 0.064, reach, 0, 0, -reach / 2 - 0.028)])!;
    mesh.add(new THREE.Mesh(mount, MAT.dark));
    g.add(mesh);
  };
  for (const c of repeats(from, to, 100)) sign(c, 2.56, 2.23, 0.40, 0.20, marker(Math.round(c / 100)), -1.28, 0.235);
  for (const [i, distance] of [-42, 42].entries()) {
    for (const c of repeats(from, to, DOOR_INTERVAL, DOOR_PHASE + distance)) {
      sign(c, -2.68, 2.41, 0.54, 0.27, exitBoards[i], Math.PI / 2, 0.11);
    }
  }
}

export function buildTunnel(from: number, to: number): THREE.Group {
  const group = new THREE.Group(), origin = trackToWorld(from, 0, 0);
  group.position.copy(origin);
  const sweeps = new Sweeps(), rows = grid(from, to, GRID).map((c) => section(c, origin));
  lining(sweeps, group, from, to, origin);

  const half = BORE[BORE.length - 1][0];
  const atWalk = Math.sqrt(R * R - (WALK_HEIGHT - CY) ** 2);
  sweeps.add([[-half - 0.028, FLOOR], [-BED_EDGE, FLOOR]], rows, MAT.slab, lampShade, { uv: [3, 3] });
  sweeps.add([[BED_EDGE, FLOOR], [half + 0.028, FLOOR]], rows, MAT.slab, lampShade, { uv: [3, 3] });
  sweeps.add([[-atWalk - 0.025, WALK_HEIGHT], [KERB - 0.023, WALK_HEIGHT],
    [KERB, WALK_HEIGHT - 0.023], [KERB, FLOOR]], rows, MAT.slab, lampShade, { uv: [3, 3] });

  for (const [height, radius] of [[0.94, 0.026], [0.49, 0.020]]) {
    sweeps.add(tube(POST, WALK_HEIGHT + height, radius), rows, MAT.steel, lampShade, { smooth: true });
  }
  for (const [i, [r, y]] of CABLES.entries()) {
    sweeps.add(tube(r, y, i === 2 ? 0.023 : 0.017, 6), rows, MAT.cable, lampShade, { smooth: true });
  }
  sweeps.add(tube(...PIPE, 0.071), rows, MAT.steel, lampShade, { smooth: true });

  const repeatRows = (spacing: number, phase = 0) => repeats(from, to, spacing, phase).map((c) => section(c, origin));
  const lamps = placements(repeatRows(lampSpacing), lampAt, Math.PI / 2 - lightAngle);
  instances(group, LAMP_HOUSING, MAT.hardware, lamps, lampShade);
  instances(group, LAMP_TUBE, MAT.lamp, lamps, lampShade);
  const tubes = group.children[group.children.length - 1] as THREE.InstancedMesh, tint = new THREE.Color();
  if (tubes.isInstancedMesh && tubes.material === MAT.lamp) lamps.forEach(({ row }, i) => tubes.setColorAt(i, lampTint(Math.round(row.c / lampSpacing), tint)));
  instances(group, POSTS, MAT.steel, placements(repeatRows(1.8), [POST, WALK_HEIGHT]), (c, [r, y]) => lampShade(c, [r, y + 0.5]));
  instances(group, CABLE_BRACKET, MAT.hardware, placements(repeatRows(3, 0.35), CABLES[2]), lampShade);
  instances(group, PIPE_BRACKET, MAT.hardware, placements(repeatRows(6, 0.9), PIPE), lampShade);

  track(group, sweeps, rows, from, to, origin, 0, lampShade);
  details(group, from, to, origin);
  sweeps.attach(group);
  return group;
}
