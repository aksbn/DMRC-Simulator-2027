import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Sim } from '../sim/sim';
import { NOTCH_MAX, NOTCH_MIN, type Action } from '../controls';
import { TRAIN } from '../route/yellowLine';
import { baked, surface } from '../world/textures';
import { SpeedScreen, TrainScreen } from './displays';

/** Driver's eye, relative to the cab group (rail level, front of train, facing -z). */
export const EYE = new THREE.Vector3(0, 2.55, 1.85);

type Point = [x: number, y: number, z: number];
type Outline = [x: number, y: number][];
const XY = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);
const HALF_WIDTH = 1.54;
const BACK = 2.90;
const FLOOR = 1.10;
const ROOF = 3.52;
const TEXTURE_REPEAT = 0.19;

const standard = (color: string, roughness = 0.68, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

function textured(name: string, fallback: string, tint: string, roughness: number) {
  const material = baked({ color: fallback, roughness });
  material.normalScale.setScalar(0.22);
  let maps: ReturnType<typeof surface> | undefined;
  // Keep the base finish visible while the shared maps load or are still in production.
  material.onBeforeRender = () => {
    maps ??= surface(name);
    if (!material.map && maps.map.image) {
      material.map = maps.map;
      material.color.set(tint);
      material.needsUpdate = true;
    }
    if (!material.normalMap && maps.normalMap.image) {
      material.normalMap = maps.normalMap;
      material.needsUpdate = true;
    }
    if (!material.roughnessMap && maps.roughnessMap.image) {
      material.roughnessMap = maps.roughnessMap;
      material.roughness = 1;
      material.needsUpdate = true;
    }
  };
  return material;
}

const plastic = textured('cab-plastic', '#42464b', '#f6f8fb', 0.62);
const laminate = textured('cab-laminate', '#65686b', '#777d83', 0.74);
const trim = standard('#25282b', 0.46);
const rubber = standard('#141618', 0.83);
const panel = standard('#33373c', 0.57);
const surround = standard('#1f2226', 0.46);
const steel = standard('#a4a7a8', 0.32, 0.48);
const darkSteel = standard('#5b5e60', 0.31, 0.45);
const engraving = standard('#929598', 0.76);
const upholstery = standard('#32383c', 0.93);
const red = standard('#bc1b17', 0.38);
const yellow = standard('#d9a317', 0.53);
const blankDisplay = standard('#242b2e', 0.36, 0.08);

const glass = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  vertexShader: `
    varying vec2 pane;
    void main() {
      pane = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    varying vec2 pane;
    void main() {
      float streak = exp(-28.0 * abs(pane.y - 0.86 + 0.17 * pane.x));
      float top = smoothstep(0.65, 1.0, pane.y);
      float fade = smoothstep(0.0, 0.3, pane.x) * smoothstep(0.0, 0.25, 1.0 - pane.x);
      gl_FragColor = vec4(0.46, 0.53, 0.61, 0.005 + fade * (0.016 * streak + 0.009 * top));
    }`,
});

const BUTTONS: ReadonlyArray<{ action: Action; colour: THREE.Color; caption: string }> = [
  { action: 'doors-left', colour: new THREE.Color('#39c870'), caption: 'OPEN LEFT' },
  { action: 'doors-right', colour: new THREE.Color('#39c870'), caption: 'OPEN RIGHT' },
  { action: 'doors-close', colour: new THREE.Color('#ef9c24'), caption: 'CLOSE DOORS' },
  { action: 'lights', colour: new THREE.Color('#d7e2ed'), caption: 'HEADLIGHT' },
  { action: 'horn', colour: new THREE.Color('#478dd5'), caption: 'HORN' },
  { action: 'reset', colour: new THREE.Color('#e4483a'), caption: 'BRAKE RESET' },
];

let legends: THREE.MeshBasicMaterial | undefined;

function buttonLegends() {
  if (legends) return legends;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.font = '600 22px Arial, sans-serif';
  ctx.fillStyle = '#d9dde0';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  BUTTONS.forEach(({ caption }, i) => ctx.fillText(caption, (i + 0.5) * canvas.width / BUTTONS.length, 32));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  legends = new THREE.MeshBasicMaterial({ map, alphaTest: 0.3, toneMapped: false });
  return legends;
}

function frame(parent: THREE.Object3D, [x, y, z]: Point, rx = 0, ry = 0, rz = 0) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.rotation.set(rx, ry, rz, 'YXZ');
  parent.add(group);
  return group;
}

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D, [x, y, z]: Point) {
  const part = new THREE.Mesh(geometry, material);
  part.position.set(x, y, z);
  parent.add(part);
  return part;
}

const roundedBox = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 2, r);

function scaleUV(geometry: THREE.BufferGeometry, u: number, v = u) {
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v);
  return geometry;
}

function shadeInterior(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const colours = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const upward = Math.max(0, normal.getY(i));
    const side = (Math.abs(position.getX(i)) / HALF_WIDTH) ** 2;
    const height = THREE.MathUtils.smoothstep(position.getY(i), FLOOR, ROOF);
    const light = 0.68 + 0.27 * upward + 0.22 * height - 0.11 * side;
    colours.fill(light, i * 3, i * 3 + 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
}

/** Bake static parts to the cab origin and draw each material in one batch. */
class Structure {
  private readonly parts: THREE.Mesh[] = [];
  private readonly fasteners: { parent: THREE.Object3D; point: Point }[] = [];

  constructor(private readonly root: THREE.Group) {}

  add(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, at: Point = [0, 0, 0]) {
    const part = mesh(geometry, material, parent, at);
    this.parts.push(part);
    return part;
  }

  box(parent: THREE.Object3D, material: THREE.Material, at: Point, [w, h, d]: Point, radius = 0) {
    const geometry = radius ? roundedBox(w, h, d, radius) : new THREE.BoxGeometry(w, h, d);
    if (material === plastic || material === laminate) scaleUV(geometry, Math.max(w, h, d) / TEXTURE_REPEAT);
    return this.add(parent, geometry, material, at);
  }

  screws(parent: THREE.Object3D, x: number, y: number, z: number, halfW: number, halfH: number) {
    for (const dx of [-halfW, halfW]) for (const dy of [-halfH, halfH]) {
      this.fasteners.push({ parent, point: [x + dx, y + dy, z] });
    }
  }

  finish() {
    this.root.updateMatrixWorld(true);
    const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
    for (const part of this.parts) {
      const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
      g.applyMatrix4(part.matrixWorld);
      const material = part.material as THREE.Material;
      if (material === plastic || material === laminate) shadeInterior(g);
      if (!batches.has(material)) batches.set(material, []);
      batches.get(material)!.push(g);
      part.removeFromParent();
      if (part.geometry !== g) part.geometry.dispose();
    }
    for (const [material, geometries] of batches) {
      this.root.add(new THREE.Mesh(mergeGeometries(geometries)!, material));
      for (const geometry of geometries) geometry.dispose();
    }

    const screw = new THREE.CylinderGeometry(0.0057, 0.0066, 0.0038, 12).rotateX(Math.PI / 2);
    const slot = new THREE.BoxGeometry(0.0070, 0.0013, 0.0008).translate(0, 0, 0.0021);
    const heads = new THREE.InstancedMesh(screw, steel, this.fasteners.length);
    const slots = new THREE.InstancedMesh(slot, rubber, this.fasteners.length);
    const transform = new THREE.Matrix4();
    const local = new THREE.Matrix4();
    for (const [i, { parent, point: [x, y, z] }] of this.fasteners.entries()) {
      local.makeRotationZ(i * 1.9).setPosition(x, y, z);
      transform.multiplyMatrices(parent.matrixWorld, local);
      heads.setMatrixAt(i, transform);
      slots.setMatrixAt(i, transform);
    }
    this.root.add(heads, slots);
  }
}

function outline<T extends THREE.Path>(path: T, corners: Outline, radius: number): T {
  const points = corners.map(([x, y]) => new THREE.Vector2(x, y));
  points.forEach((corner, i) => {
    const before = points[(i + points.length - 1) % points.length].clone().sub(corner).setLength(radius).add(corner);
    const after = points[(i + 1) % points.length].clone().sub(corner).setLength(radius).add(corner);
    if (i === 0) path.moveTo(before.x, before.y);
    else path.lineTo(before.x, before.y);
    path.quadraticCurveTo(corner.x, corner.y, after.x, after.y);
  });
  path.closePath();
  return path;
}

const rectangle = (left: number, right: number, bottom: number, top: number): Outline =>
  [[left, bottom], [right, bottom], [right, top], [left, top]];

function ring(outer: Outline, outerRadius: number, opening: Outline, innerRadius: number, depth: number, bevel = 0) {
  const shape = outline(new THREE.Shape(), outer, outerRadius);
  shape.holes.push(outline(new THREE.Path(), opening, innerRadius));
  return new THREE.ExtrudeGeometry(shape, {
    depth, steps: 1, curveSegments: 8,
    bevelEnabled: bevel > 0, bevelSegments: 3, bevelSize: bevel, bevelThickness: bevel,
  });
}

function seal(points: Outline, cornerRadius: number, width: number, depth: number) {
  const path = outline(new THREE.Path(), points, cornerRadius);
  const edge = new THREE.CurvePath<THREE.Vector3>();
  for (const curve of path.curves) {
    if (curve instanceof THREE.LineCurve) {
      edge.add(new THREE.LineCurve3(new THREE.Vector3(curve.v1.x, curve.v1.y, depth), new THREE.Vector3(curve.v2.x, curve.v2.y, depth)));
    } else if (curve instanceof THREE.QuadraticBezierCurve) {
      edge.add(new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(curve.v0.x, curve.v0.y, depth),
        new THREE.Vector3(curve.v1.x, curve.v1.y, depth),
        new THREE.Vector3(curve.v2.x, curve.v2.y, depth),
      ));
    }
  }
  return new THREE.TubeGeometry(edge, 160, width, 8, true);
}

function pane(parent: THREE.Object3D, points: Outline, radius: number, depth: number, reverse = false) {
  const geometry = new THREE.ShapeGeometry(outline(new THREE.Shape(), points, radius), 12);
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (uv.getX(i) - min.x) / (max.x - min.x), (uv.getY(i) - min.y) / (max.y - min.y));
  }
  const part = mesh(geometry, glass, parent, [0, 0, depth]);
  if (reverse) {
    geometry.translate(-(min.x + max.x), 0, 0);
    part.rotation.y = Math.PI;
  }
}

function rod(from: Point, to: Point, width: number, depth: number) {
  const a = new THREE.Vector3(...from);
  const direction = new THREE.Vector3(...to).sub(a);
  const length = direction.length();
  const turn = new THREE.Quaternion().setFromUnitVectors(UP, direction.normalize());
  const transform = new THREE.Matrix4().makeRotationFromQuaternion(turn);
  transform.setPosition(a.addScaledVector(direction, length / 2));
  return roundedBox(width, length, depth, 0.003).applyMatrix4(transform);
}

function buildShell(group: THREE.Group, structure: Structure) {
  const windscreen = frame(group, [0, 0, 0.075]);
  const opening: Outline = [[-1.20, 2.221], [1.20, 2.221], [1.422, 3.37], [-1.422, 3.37]];
  const surroundOuter: Outline = [[-1.38, 2.14], [1.38, 2.14], [1.537, 3.47], [-1.537, 3.47]];
  const wallOpening: Outline = [[-1.28, 2.177], [1.28, 2.177], [1.475, 3.416], [-1.475, 3.416]];
  const front = ring(rectangle(-HALF_WIDTH - 0.02, HALF_WIDTH + 0.02, FLOOR, ROOF), 0.015, wallOpening, 0.08, 0.060);
  structure.add(windscreen, scaleUV(front, 1 / TEXTURE_REPEAT), laminate);
  structure.add(windscreen, ring(surroundOuter, 0.12, opening, 0.105, 0.046, 0.012), surround, [0, 0, 0.025]);
  structure.add(windscreen, seal(opening, 0.105, 0.013, 0.079), rubber);
  pane(windscreen, opening, 0.105, 0.022);

  structure.box(windscreen, trim, [0, 3.414, 0.116], [2.90, 0.150, 0.179], 0.046);
  structure.box(windscreen, panel, [0, 3.38, 0.222], [2.25, 0.081, 0.046], 0.020);
  structure.box(windscreen, rubber, [0, 3.328, 0.215], [2.19, 0.052, 0.017], 0.006);
  structure.box(windscreen, trim, [0, 3.299, 0.221], [2.21, 0.015, 0.021], 0.006);
  structure.box(windscreen, darkSteel, [0, 3.274, 0.221], [0.115, 0.015, 0.018], 0.005);

  // The wiper sits outside the glass, with its pivot under the sill.
  structure.add(windscreen, rod([0.788, 2.208, 0.006], [1.043, 2.768, 0.006], 0.022, 0.019), trim);
  structure.add(windscreen, rod([0.888, 2.216, 0.009], [1.150, 3.215, 0.009], 0.026, 0.019), surround);
  structure.add(windscreen, rod([0.908, 2.223, 0.019], [1.165, 3.204, 0.019], 0.012, 0.014), rubber);
  structure.box(windscreen, darkSteel, [1.032, 2.772, 0.018], [0.036, 0.035, 0.022], 0.007).rotation.z = -0.26;

  const sideOpening = rectangle(0.45, 2.57, 2.02, 3.24);
  const sideFrame = rectangle(0.382, 2.638, 1.952, 3.308);
  for (const side of [-1, 1]) {
    const wall = frame(group, [side * HALF_WIDTH, 0, 0], 0, -Math.PI / 2);
    const inward = side * 0.038;
    const wallGeometry = ring(rectangle(0.108, BACK, FLOOR, ROOF), 0.011, sideOpening, 0.123, 0.044);
    structure.add(wall, scaleUV(wallGeometry, 1 / TEXTURE_REPEAT), laminate, [0, 0, inward - 0.022]);
    structure.add(wall, ring(sideFrame, 0.162, sideOpening, 0.123, 0.025), trim, [0, 0, inward - 0.012]);
    structure.add(wall, seal(sideOpening, 0.123, 0.009, inward + side * 0.015), rubber);
    pane(wall, sideOpening, 0.123, inward - side * 0.015, side < 0);
    structure.box(wall, plastic, [1.51, 1.95, inward + side * 0.025], [2.23, 0.074, 0.101], 0.026);
    structure.box(wall, trim, [1.50, 1.24, inward + side * 0.025], [2.79, 0.254, 0.051], 0.019);

    const latch = frame(wall, [2.38, 1.963, inward + side * 0.059]);
    // The latch is expressed in the same wall coordinates on both sides.
    structure.box(wall, darkSteel, [2.38, 1.983, inward + side * 0.044], [0.130, 0.037, 0.030], 0.009);
    structure.box(latch, trim, [0, 0.020, 0], [0.081, 0.018, 0.030], 0.007);
  }

  structure.box(group, laminate, [0, ROOF, 1.49], [3.10, 0.096, 2.83], 0.042);
  structure.box(group, trim, [0, FLOOR - 0.04, 1.49], [3.10, 0.094, 2.83], 0.022);
  structure.box(group, laminate, [0, 2.31, BACK], [3.11, 2.43, 0.083], 0.034);

  const rear = frame(group, [0.43, 2.27, BACK - 0.050], 0, Math.PI);
  structure.box(rear, rubber, [0, 0, 0], [0.853, 2.30, 0.047], 0.021);
  structure.box(rear, darkSteel, [0, 0, 0.018], [0.796, 2.254, 0.044], 0.014);
  structure.box(rear, laminate, [0, 0, 0.043], [0.746, 2.195, 0.026], 0.009);
  structure.box(rear, trim, [0, 0.41, 0.064], [0.351, 0.507, 0.027], 0.013);
  structure.box(rear, panel, [0, 0.41, 0.081], [0.310, 0.466, 0.018], 0.009);
  structure.box(rear, trim, [-0.285, -0.100, 0.067], [0.071, 0.170, 0.028], 0.012);
  structure.box(rear, steel, [-0.230, -0.076, 0.099], [0.149, 0.022, 0.022], 0.009);
  structure.box(rear, steel, [0.367, 0.704, 0.070], [0.040, 0.097, 0.027], 0.008);
  structure.box(rear, steel, [0.367, -0.737, 0.070], [0.040, 0.097, 0.027], 0.008);

  const overhead = frame(group, [0.06, 3.388, 0.84], 0.99);
  structure.box(overhead, plastic, [0, 0, -0.040], [0.85, 0.26, 0.155], 0.041);
  structure.box(overhead, panel, [0, 0, 0.044], [0.78, 0.204, 0.025], 0.011);
  structure.screws(overhead, 0, 0, 0.058, 0.365, 0.075);
  const breakers = new THREE.InstancedMesh(roundedBox(0.064, 0.105, 0.025, 0.007), trim, 8);
  const toggles = new THREE.InstancedMesh(roundedBox(0.029, 0.040, 0.020, 0.006), engraving, 8);
  const at = new THREE.Matrix4();
  for (let i = 0; i < breakers.count; i++) {
    const x = (i - (breakers.count - 1) / 2) * 0.085;
    breakers.setMatrixAt(i, at.makeTranslation(x, 0, 0.065));
    toggles.setMatrixAt(i, at.makeRotationX(-0.23).setPosition(x, -0.011, 0.082));
  }
  overhead.add(breakers, toggles);

  const seat = frame(group, [-0.03, 1.53, 1.93]);
  structure.box(seat, darkSteel, [0, -0.19, 0.06], [0.254, 0.338, 0.332], 0.026);
  structure.box(seat, surround, [0, -0.045, 0], [0.584, 0.126, 0.600], 0.048);
  structure.box(seat, upholstery, [0, 0.022, -0.025], [0.542, 0.143, 0.577], 0.062);
  structure.box(seat, upholstery, [0, 0.424, 0.29], [0.537, 0.746, 0.172], 0.084).rotation.x = 0.14;
  for (const side of [-1, 1]) {
    structure.box(seat, darkSteel, [side * 0.30, 0.145, 0.126], [0.035, 0.256, 0.049], 0.016);
    structure.box(seat, rubber, [side * 0.30, 0.276, -0.015], [0.067, 0.057, 0.337], 0.024);
  }

  const light = new THREE.PointLight('#e2eaf1', 0.63, 2.65, 2);
  light.position.set(-0.32, 3.06, 1.44);
  group.add(light);
}

// The console wings rise and come back toward the driver at the side walls.
function wing(x: number) {
  return (Math.max(0, Math.abs(x) - 0.63) / (HALF_WIDTH - 0.63)) ** 2;
}

type DeskProfile = readonly (readonly [y: number, z: number])[];

function deskSurface(profile: DeskProfile, rise: number, wrap: number) {
  const position: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  const lengths = [0];
  for (let i = 1; i < profile.length; i++) {
    lengths.push(lengths[i - 1] + Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]));
  }
  const columns = 48;
  for (let i = 0; i <= columns; i++) {
    const x = HALF_WIDTH * (2 * i / columns - 1);
    const w = wing(x);
    profile.forEach(([y, z], j) => {
      position.push(x, y + w * rise, z + w * wrap * THREE.MathUtils.smoothstep(z, 0.115, 0.48));
      uv.push(x / TEXTURE_REPEAT, lengths[j] / TEXTURE_REPEAT);
      if (i === 0 || j === 0) return;
      const d = i * profile.length + j;
      const c = d - 1;
      const b = d - profile.length;
      const a = b - 1;
      indices.push(a, b, c, b, d, c);
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function buildDesk(group: THREE.Group, structure: Structure) {
  structure.add(group, deskSurface([
    [2.186, 0.115], [2.186, 0.260], [2.171, 0.335], [2.154, 0.39], [2.133, 0.421],
    [1.785, 0.599], [1.765, 0.623], [1.759, 0.645], [1.724, 0.992],
    [1.718, 1.019], [1.705, 1.043], [1.682, 1.057], [1.652, 1.056],
    [1.629, 1.041], [1.604, 1.022], [1.492, 1.011],
  ], 0.060, 0.143), plastic);
  structure.add(group, deskSurface([
    [1.527, 1.003], [1.474, 0.997], [1.296, 0.938], [1.114, 0.899],
  ], 0.060, 0.143), trim);
  structure.add(group, deskSurface([
    [2.174, 0.270], [2.193, 0.279], [2.208, 0.297], [2.211, 0.319],
    [2.204, 0.342], [2.190, 0.361], [2.160, 0.379],
  ], 0.058, 0.123), trim);
}

function buildWingPanel(group: THREE.Group, structure: Structure, side: number) {
  const wingPanel = frame(group, [side * 1.085, 1.975, 0.577], -0.47, -side * 0.16, side * 0.046);
  structure.box(wingPanel, surround, [0, 0, -0.013], [0.405, 0.299, 0.040], 0.017);
  structure.box(wingPanel, panel, [0, 0, 0.010], [0.381, 0.274, 0.015], 0.007);
  structure.screws(wingPanel, 0, 0, 0.019, 0.166, 0.110);
  return wingPanel;
}

const gaugeSweep = 1.5 * Math.PI;
const gaugeAngle = (pressure: number, max: number) =>
  (0.5 - THREE.MathUtils.clamp(pressure / max, 0, 1)) * gaugeSweep;

function gaugeDial(label: string, max: number, divisions: number,
  amber: readonly [number, number], warning: readonly [number, number]) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const centre = canvas.width / 2;
  ctx.fillStyle = '#f6f5ed';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(centre, centre);
  const arc = (start: number, end: number, color: string) => {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 8;
    ctx.arc(0, 0, 111, -gaugeAngle(start, max) - Math.PI / 2, -gaugeAngle(end, max) - Math.PI / 2);
    ctx.stroke();
  };
  arc(...amber, '#d79b21');
  arc(...warning, '#b93230');

  ctx.strokeStyle = ctx.fillStyle = '#232427';
  ctx.font = '600 22px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= divisions * 2; i++) {
    const value = i * max / (divisions * 2);
    const angle = -gaugeAngle(value, max);
    const x = Math.sin(angle), y = -Math.cos(angle);
    const major = i % 2 === 0;
    const inner = major ? 88 : 97;
    ctx.beginPath();
    ctx.lineWidth = major ? 3 : 1.6;
    ctx.moveTo(x * inner, y * inner);
    ctx.lineTo(x * 106, y * 106);
    ctx.stroke();
    if (major) ctx.fillText(String(value), x * 73, y * 73);
  }
  ctx.font = '600 15px Arial, sans-serif';
  ctx.fillText(label, 0, 35);
  ctx.fillText('bar', 0, 62);
  ctx.restore();

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, color: '#dfdfda', roughness: 0.77 });
}

let reservoirDial: THREE.MeshStandardMaterial | undefined;
let cylinderDial: THREE.MeshStandardMaterial | undefined;

function buildGauge(panel: THREE.Group, structure: Structure, y: number, dial: THREE.Material) {
  const gauge = frame(panel, [0, y, 0]);
  structure.add(gauge, new THREE.CylinderGeometry(0.050, 0.054, 0.020, 32).rotateX(Math.PI / 2),
    rubber, [0, 0, 0.027]);
  structure.add(gauge, new THREE.CircleGeometry(0.044, 32), dial, [0, 0, 0.041]);
  structure.add(gauge, new THREE.CircleGeometry(0.0045, 12), trim, [0, 0, 0.053]);
  const shape = new THREE.Shape().moveTo(-0.002, -0.009).lineTo(0.002, -0.009)
    .lineTo(0.0007, 0.035).lineTo(-0.0007, 0.035).closePath();
  return mesh(new THREE.ShapeGeometry(shape), red, gauge, [0, 0, 0.047]);
}

let radioScreen: THREE.MeshBasicMaterial | undefined;

function radioLCD() {
  if (radioScreen) return radioScreen;
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#739c61';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#1f3521';
  ctx.font = 'bold 27px monospace';
  ctx.fillText('RADIO', 16, 37);
  ctx.fillText('CH 01', 16, 72);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  radioScreen = new THREE.MeshBasicMaterial({ map, color: new THREE.Color().setScalar(1.5), toneMapped: false });
  return radioScreen;
}

function buildRadio(group: THREE.Group, structure: Structure) {
  const radio = frame(group, [-0.465, 1.735, 0.902], 0.10 - Math.PI / 2);
  radio.scale.y = 0.72;
  structure.box(radio, rubber, [0, 0, 0.019], [0.306, 0.140, 0.048], 0.010);
  structure.box(radio, surround, [0.034, 0, 0.044], [0.224, 0.123, 0.020], 0.008);
  structure.box(radio, trim, [-0.012, 0.008, 0.055], [0.107, 0.062, 0.008], 0.004);
  structure.add(radio, new THREE.PlaneGeometry(0.091, 0.047), radioLCD(), [-0.012, 0.008, 0.064]);

  const keys = new THREE.InstancedMesh(roundedBox(0.014, 0.014, 0.009, 0.002), panel, 12);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < keys.count; i++) {
    keys.setMatrixAt(i, matrix.makeTranslation(0.072 + (i % 3) * 0.021, 0.036 - Math.floor(i / 3) * 0.023, 0.058));
  }
  radio.add(keys);

  structure.box(radio, darkSteel, [-0.114, 0, 0.044], [0.054, 0.112, 0.014], 0.006);
  structure.box(radio, trim, [-0.114, 0, 0.058], [0.030, 0.099, 0.022], 0.010);
  for (const y of [-0.043, 0.043]) {
    structure.box(radio, rubber, [-0.114, y, 0.063], [0.048, 0.032, 0.030], 0.012);
  }
  const coils = [];
  for (let i = 0; i <= 112; i++) {
    const t = i / 112, turn = 16 * Math.PI * t;
    const radius = 0.006 * THREE.MathUtils.smoothstep(Math.min(t, 1 - t), 0, 0.12);
    coils.push(new THREE.Vector3(-0.114 + 0.080 * t, -0.057 - 0.040 * Math.sin(Math.PI * t) + radius * Math.cos(turn),
      THREE.MathUtils.lerp(0.058, 0.030, t) + radius * Math.sin(turn)));
  }
  structure.add(radio, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coils), 112, 0.0018, 6), rubber);
}

function buildKeySwitch(group: THREE.Group, structure: Structure) {
  const key = frame(group, [-1.034, 1.759, 0.853], 0.10 - Math.PI / 2);
  structure.add(key, new THREE.CylinderGeometry(0.027, 0.029, 0.016, 24).rotateX(Math.PI / 2),
    surround, [0, 0, 0.005]);
  structure.add(key, new THREE.CylinderGeometry(0.019, 0.019, 0.012, 24).rotateX(Math.PI / 2),
    darkSteel, [0, 0, 0.015]);
  structure.box(key, steel, [0, 0, 0.032], [0.022, 0.008, 0.032], 0.002).rotation.z = -0.35;
  structure.box(key, trim, [0, 0, 0.049], [0.039, 0.014, 0.024], 0.005).rotation.z = -0.35;
  structure.add(key, new THREE.TorusGeometry(0.012, 0.002, 6, 16).rotateX(0.5),
    steel, [-0.023, 0.007, 0.046]);
  structure.box(key, yellow, [-0.049, 0.019, 0.032], [0.049, 0.024, 0.006], 0.003).rotation.set(0, -0.48, -0.37);
}

function leverAngle(notch: number) {
  return 0.62 - 1.1 * (notch - NOTCH_MIN) / (NOTCH_MAX - NOTCH_MIN);
}

function buildQuadrant(structure: Structure, quadrant: THREE.Group) {
  structure.box(quadrant, surround, [0, 0.011, 0], [0.290, 0.037, 0.330], 0.016);
  structure.box(quadrant, panel, [0, 0.038, 0], [0.272, 0.044, 0.306], 0.014);
  const plate = frame(quadrant, [0, 0.060, 0], -Math.PI / 2);
  structure.screws(plate, 0, 0, 0.001, 0.106, 0.124);

  const radius = 0.113;
  // Two parallel metal cheeks leave the slot open for the travelling arm.
  const cheek = new THREE.CylinderGeometry(radius, radius, 0.023, 30, 1, false, -0.97, 1.94);
  cheek.rotateY(Math.PI / 2);
  cheek.rotateZ(Math.PI / 2);
  structure.add(quadrant, cheek, darkSteel, [-0.032, -0.004, 0]);
  structure.add(quadrant, cheek.clone(), darkSteel, [0.032, -0.004, 0]);
  structure.box(quadrant, rubber, [0, 0.061, 0], [0.041, 0.014, 0.222], 0.007);

  const ticks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.012, 0.0034, 0.0027), engraving, NOTCH_MAX - NOTCH_MIN + 1);
  const at = new THREE.Matrix4();
  for (let notch = NOTCH_MIN; notch <= NOTCH_MAX; notch++) {
    const a = leverAngle(notch);
    ticks.setMatrixAt(notch - NOTCH_MIN, at.makeRotationX(a).setPosition(
      -0.040, -0.004 + Math.cos(a) * 0.114, Math.sin(a) * 0.114,
    ));
  }
  quadrant.add(ticks);
}

function buildAccessories(group: THREE.Group, structure: Structure) {
  const mic = frame(group, [0.689, 1.767, 0.751], 0.10);
  structure.box(mic, panel, [0, 0.012, 0], [0.109, 0.025, 0.115], 0.010);
  const micPlate = frame(mic, [0, 0.025, 0], -Math.PI / 2);
  structure.screws(micPlate, 0, 0, 0.001, 0.036, 0.035);
  structure.add(mic, new THREE.CylinderGeometry(0.017, 0.024, 0.061, 16), trim, [0, 0.049, 0]);

  const neck = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.064, 0), new THREE.Vector3(-0.007, 0.151, -0.012),
    new THREE.Vector3(-0.026, 0.215, -0.027), new THREE.Vector3(-0.063, 0.269, -0.052),
  ]);
  structure.add(mic, new THREE.TubeGeometry(neck, 20, 0.009, 10), rubber);
  const coils = new THREE.InstancedMesh(new THREE.TorusGeometry(0.009, 0.0011, 4, 10), trim, 22);
  const at = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  for (let i = 0; i < coils.count; i++) {
    const t = (i + 1) / (coils.count + 1);
    rotation.setFromUnitVectors(XY, neck.getTangentAt(t));
    coils.setMatrixAt(i, at.makeRotationFromQuaternion(rotation).setPosition(neck.getPointAt(t)));
  }
  mic.add(coils);
  const capsule = frame(mic, [-0.071, 0.279, -0.058], -0.27, 0.03, 0.51);
  structure.box(capsule, trim, [0, 0, 0], [0.054, 0.071, 0.038], 0.018);
  structure.box(capsule, darkSteel, [0, 0, 0.016], [0.042, 0.055, 0.014], 0.006);
  const grille = new THREE.InstancedMesh(new THREE.CircleGeometry(0.0020, 8), rubber, 24);
  for (let i = 0; i < grille.count; i++) {
    grille.setMatrixAt(i, at.makeTranslation((i % 4 - 1.5) * 0.008, (Math.floor(i / 4) - 2.5) * 0.007, 0.0235));
  }
  capsule.add(grille);

  const clip = frame(group, [0.838, 1.891, 0.574], -0.47, -0.08);
  structure.box(clip, trim, [0, 0, -0.013], [0.121, 0.104, 0.021], 0.009);
  structure.box(clip, darkSteel, [0, 0.023, 0.004], [0.090, 0.022, 0.022], 0.006);
  structure.box(clip, steel, [0, 0.001, 0.008], [0.075, 0.036, 0.010], 0.004).rotation.x = -0.22;
  structure.box(clip, rubber, [0, -0.015, 0.012], [0.074, 0.011, 0.010], 0.004);
}

export class Cab {
  readonly group = new THREE.Group();
  /** Meshes that respond to a click or start a lever drag. */
  readonly pickables: THREE.Object3D[] = [];
  readonly lever = new THREE.Group();
  private readonly speed = new SpeedScreen();
  private readonly info = new TrainScreen();
  private readonly lamps = new Map<Action, THREE.MeshBasicMaterial>();
  private readonly mushroom: THREE.Mesh;
  private readonly reservoirNeedle: THREE.Mesh;
  private readonly cylinderNeedle: THREE.Mesh;
  private lastGaugeUpdate = performance.now();
  private drawn = -1;

  constructor() {
    const structure = new Structure(this.group);
    buildShell(this.group, structure);
    buildDesk(this.group, structure);
    const leftPanel = buildWingPanel(this.group, structure, -1);
    structure.box(leftPanel, rubber, [0, 0, 0.034], [0.294, 0.191, 0.027], 0.010);
    structure.box(leftPanel, blankDisplay, [0, 0.008, 0.046], [0.255, 0.144, 0.014], 0.007);
    structure.screws(leftPanel, 0, 0, 0.048, 0.134, 0.080);

    const rightPanel = buildWingPanel(this.group, structure, 1);
    reservoirDial ??= gaugeDial('MAIN RES', 12, 6, [7.2, 8], [6.4, 7.2]);
    cylinderDial ??= gaugeDial('BRAKE CYL', 4, 4, [3.1, 3.6], [3.6, 4]);
    this.reservoirNeedle = buildGauge(rightPanel, structure, 0.062, reservoirDial);
    this.cylinderNeedle = buildGauge(rightPanel, structure, -0.062, cylinderDial);
    this.reservoirNeedle.rotation.z = gaugeAngle(8.75, 12);
    this.cylinderNeedle.rotation.z = gaugeAngle(3.6 * TRAIN.serviceBrake / TRAIN.emergencyBrake, 4);
    buildRadio(this.group, structure);
    buildKeySwitch(this.group, structure);

    const face = frame(this.group, [0, 1.949, 0.528], -0.47);
    structure.box(face, plastic, [0, 0, -0.016], [1.244, 0.421, 0.077], 0.026);
    for (const [x, display] of [[-0.294, this.speed], [0.294, this.info]] as const) {
      structure.box(face, surround, [x, 0, 0.026], [0.562, 0.380, 0.031], 0.013);
      structure.box(face, rubber, [x, 0, 0.041], [0.518, 0.345, 0.011], 0.005);
      mesh(new THREE.PlaneGeometry(0.500, 0.328), new THREE.MeshBasicMaterial({
        map: display.texture, toneMapped: false,
      }), face, [x, 0, 0.052]);
      structure.screws(face, x, 0, 0.043, 0.261, 0.169);
    }

    const buttons = frame(this.group, [0, 1.770, 0.754], 0.10 - Math.PI / 2);
    structure.box(buttons, surround, [0, 0, -0.002], [0.997, 0.181, 0.027], 0.012);
    structure.box(buttons, panel, [0, 0, 0.012], [0.974, 0.160, 0.012], 0.005);
    structure.screws(buttons, 0, 0, 0.020, 0.466, 0.062);
    mesh(new THREE.PlaneGeometry(0.912, 0.053), buttonLegends(), buttons, [0, -0.040, 0.024]);
    BUTTONS.forEach(({ action, colour }, i) => {
      const x = (i - (BUTTONS.length - 1) / 2) * 0.152;
      structure.box(buttons, rubber, [x, 0.025, 0.021], [0.081, 0.072, 0.019], 0.007);
      structure.box(buttons, darkSteel, [x, 0.025, 0.029], [0.069, 0.062, 0.012], 0.005);
      const lamp = new THREE.MeshBasicMaterial({ color: colour.clone().multiplyScalar(0.45), toneMapped: false });
      const cap = mesh(roundedBox(0.055, 0.053, 0.014, 0.004), lamp, buttons, [x, 0.025, 0.038]);
      cap.userData.action = action;
      this.pickables.push(cap);
      this.lamps.set(action, lamp);
    });

    const quadrant = frame(this.group, [-0.790, 1.764, 0.755], 0.10);
    buildQuadrant(structure, quadrant);
    quadrant.add(this.lever);
    this.lever.position.y = -0.004;
    this.lever.rotation.x = leverAngle(NOTCH_MIN);
    const arm = new THREE.Mesh(roundedBox(0.027, 0.196, 0.026, 0.006).translate(0, 0.111, 0), steel);
    const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.110, 6, 16), trim);
    grip.rotation.z = Math.PI / 2;
    grip.position.y = 0.218;
    this.lever.add(arm, grip);
    for (const part of [arm, grip]) {
      part.userData.lever = true;
      this.pickables.push(part);
    }

    const emergency = frame(this.group, [1.003, 1.780, 0.788], 0.10);
    structure.box(emergency, surround, [0, 0.009, 0], [0.164, 0.019, 0.141], 0.009);
    const collar = new THREE.LatheGeometry([
      new THREE.Vector2(0, 0), new THREE.Vector2(0.047, 0), new THREE.Vector2(0.050, 0.007),
      new THREE.Vector2(0.048, 0.013), new THREE.Vector2(0.032, 0.014),
      new THREE.Vector2(0.030, 0.027), new THREE.Vector2(0, 0.027),
    ], 32);
    structure.add(emergency, collar, yellow, [0, 0.018, 0]);
    const emergencyPlate = frame(emergency, [0, 0.020, 0], -Math.PI / 2);
    structure.screws(emergencyPlate, 0, 0, 0.001, 0.063, 0.051);
    const cap = new THREE.LatheGeometry([
      new THREE.Vector2(0, 0), new THREE.Vector2(0.024, 0), new THREE.Vector2(0.025, 0.025),
      new THREE.Vector2(0.039, 0.025), new THREE.Vector2(0.051, 0.035), new THREE.Vector2(0.053, 0.045),
      new THREE.Vector2(0.050, 0.053), new THREE.Vector2(0.041, 0.057), new THREE.Vector2(0, 0.059),
    ], 36);
    this.mushroom = mesh(cap, red, emergency, [0, 0.037, 0]);
    this.mushroom.userData.action = 'emergency' satisfies Action;
    this.pickables.push(this.mushroom);

    buildAccessories(this.group, structure);
    structure.finish();
  }

  update(sim: Sim, notch: number, lights: boolean) {
    // Forward is power, back is brake.
    this.lever.rotation.x += (leverAngle(notch) - this.lever.rotation.x) * 0.35;
    this.mushroom.position.y = sim.train.emergency ? 0.024 : 0.037;
    const side = sim.train.stopped && sim.doors.closed ? sim.platformSide : null;
    this.setLamp(0, side === 'left');
    this.setLamp(1, side === 'right');
    this.setLamp(2, sim.doors.state === 'open' && sim.dwell === 0 && !sim.finished);
    this.setLamp(3, lights);
    this.setLamp(4, false);
    this.setLamp(5, sim.train.emergency);

    const now = performance.now();
    const ease = 1 - Math.exp(-Math.min(0.2, (now - this.lastGaugeUpdate) / 1000) * 8);
    this.lastGaugeUpdate = now;
    const reservoir = 8.75 + 0.75 * Math.sin(sim.time * 0.085);
    const cylinder = 3.6 * sim.train.brake / TRAIN.emergencyBrake;
    this.reservoirNeedle.rotation.z += (gaugeAngle(reservoir, 12) - this.reservoirNeedle.rotation.z) * ease;
    this.cylinderNeedle.rotation.z += (gaugeAngle(cylinder, 4) - this.cylinderNeedle.rotation.z) * ease;

    const frame = Math.floor(now / 66);
    if (frame !== this.drawn) {
      this.drawn = frame;
      this.speed.render(sim, notch);
      this.info.render(sim, notch);
    }
  }

  private setLamp(index: number, on: boolean) {
    const { action, colour } = BUTTONS[index];
    this.lamps.get(action)!.color.copy(colour).multiplyScalar(on ? (action === 'lights' ? 0.95 : 1.5) : 0.4);
  }
}
