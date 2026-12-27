import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Action } from '../controls';

export type P3 = readonly [x: number, y: number, z: number];

/** Finishes for the cab. Everything is plain colour plus a fine grain drawn in code. */
const finish = (color: string, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
export const F = {
  desk: finish('#9a9d9b', 0.62), wall: finish('#868b8c', 0.7), door: finish('#5d6567', 0.66), ceiling: finish('#9da09c', 0.8),
  black: finish('#1b1d1f', 0.6), rubber: finish('#121314', 0.85), panel: finish('#242628', 0.5), floor: finish('#3a3d3f', 0.9),
  steel: finish('#b9bcbd', 0.3, 0.75), dark: finish('#4d5153', 0.42, 0.5), cloth: finish('#2d333b', 0.95), white: finish('#d9dad4', 0.6),
  red: finish('#c21d18', 0.4), yellow: finish('#e2b21c', 0.45), green: finish('#1d7a48', 0.6), paper: finish('#e9e7de', 0.9),
};
const base = new Map(Object.values(F).map((m) => [m, m.color.clone()] as const));
const dimmed = new Set<THREE.MeshStandardMaterial>(Object.values(F));

/** Cab brightness: the interior is dim in the tunnel and fills with light outside. */
export function setCabLight(level: number) {
  for (const m of dimmed) m.color.copy(base.get(m)!).multiplyScalar(level);
}

let grained = false;
/** Adds a moulded-plastic grain. Needs a document, so it runs when the first cab is built. */
export function addGrain() {
  if (grained) return;
  grained = true;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!, d = g.createImageData(256, 256);
  let seed = 7;
  for (let i = 0; i < d.data.length; i += 4) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    const v = 118 + ((seed >>> 16) & 31); d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255;
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(9, 9);
  for (const m of [F.desk, F.wall, F.door, F.ceiling, F.black, F.floor, F.cloth]) { m.bumpMap = t; m.bumpScale = m === F.cloth ? 1.2 : 0.35; }
}

export const box = (w: number, h: number, d: number, r = 0) => (r ? new RoundedBoxGeometry(w, h, d, 3, r) : new THREE.BoxGeometry(w, h, d));
export const tube = (r1: number, r2: number, h: number, n = 28) => new THREE.CylinderGeometry(r1, r2, h, n);

/** Collects fixed parts and merges them, one mesh per material. */
export class Static {
  private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private readonly m = new THREE.Matrix4();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly q = new THREE.Quaternion();
  private readonly one = new THREE.Vector3(1, 1, 1);

  add(material: THREE.Material, g: THREE.BufferGeometry, [x, y, z]: P3, rx = 0, ry = 0, rz = 0, inside?: THREE.Object3D) {
    const part = g.index ? g.toNonIndexed() : g;
    for (const n of Object.keys(part.attributes)) if (!['position', 'normal', 'uv'].includes(n)) part.deleteAttribute(n);
    part.applyMatrix4(this.m.compose(new THREE.Vector3(x, y, z), this.q.setFromEuler(this.e.set(rx, ry, rz)), this.one));
    if (inside) { inside.updateMatrix(); part.applyMatrix4(inside.matrix); }
    (this.parts.get(material) ?? this.parts.set(material, []).get(material)!).push(part);
  }

  attach(group: THREE.Group) {
    for (const [material, parts] of this.parts) group.add(new THREE.Mesh(mergeGeometries(parts)!, material));
  }
}

export interface ControlInfo { action: Action; label: string }

/** A flat black instrument plate with engraved legends. Local axes: x right, y up the plate, z out of it. */
export class Plate extends THREE.Group {
  private readonly g: CanvasRenderingContext2D;
  private readonly k = 1500; // pixels per metre
  constructor(readonly w: number, readonly h: number, at: P3, rx: number, ry = 0) {
    super();
    this.position.set(...at); this.rotation.set(rx, ry, 0, 'YXZ');
    const c = document.createElement('canvas'); c.width = w * this.k; c.height = h * this.k;
    this.g = c.getContext('2d')!;
    this.g.fillStyle = '#25282a'; this.g.fillRect(0, 0, c.width, c.height);
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const face = new THREE.MeshStandardMaterial({ map, roughness: 0.55 });
    base.set(face, new THREE.Color('#fff')); dimmed.add(face);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), face); plane.position.z = 0.0012; this.add(plane);
  }

  private x(v: number) { return (v + this.w / 2) * this.k; }
  private y(v: number) { return (this.h / 2 - v) * this.k; }

  text(t: string, x: number, y: number, size = 0.0085, color = '#e8eaeb', align: CanvasTextAlign = 'center') {
    const { g, k } = this; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle'; g.font = `600 ${size * k}px "Helvetica Neue", Arial, sans-serif`;
    t.split('\n').forEach((s, i, a) => g.fillText(s, this.x(x), this.y(y) + (i - (a.length - 1) / 2) * size * k * 1.12));
  }
  outline(x: number, y: number, w: number, h: number, r = 0.012) {
    const { g, k } = this; g.strokeStyle = '#cfd3d4'; g.lineWidth = 0.0016 * k; g.beginPath(); g.roundRect(this.x(x - w / 2), this.y(y + h / 2), w * k, h * k, r * k); g.stroke();
  }
  line(x1: number, y1: number, x2: number, y2: number, width = 0.0016, color = '#dfe3e4') {
    const { g, k } = this; g.strokeStyle = color; g.lineWidth = width * k; g.beginPath(); g.moveTo(this.x(x1), this.y(y1)); g.lineTo(this.x(x2), this.y(y2)); g.stroke();
  }
  fill(x: number, y: number, w: number, h: number, color: string) { const { g, k } = this; g.fillStyle = color; g.fillRect(this.x(x - w / 2), this.y(y + h / 2), w * k, h * k); }

  screws(s: Static, inset = 0.013) {
    for (const a of [-1, 1]) for (const b of [-1, 1]) s.add(F.steel, tube(0.0045, 0.0045, 0.003, 10), [a * (this.w / 2 - inset), b * (this.h / 2 - inset), 0.0025], Math.PI / 2, 0, 0, this);
  }
}

/** Illuminated round push button in a metal bezel. */
export class Push {
  readonly meshes: THREE.Mesh[] = [];
  private readonly cap: THREE.Mesh;
  private readonly glow: THREE.MeshStandardMaterial;
  private readonly rest: number;
  private pressed = 0;
  lit = false;

  constructor(plate: Plate, x: number, y: number, readonly info: ControlInfo, colour: string, o: { r?: number; legend?: string; mushroom?: boolean; lamp?: boolean; gap?: number } = {}) {
    const r = o.r ?? 0.0145;
    this.glow = new THREE.MeshStandardMaterial({ color: new THREE.Color(colour).multiplyScalar(o.mushroom ? 0.85 : 0.6), emissive: colour, emissiveIntensity: 0.06, roughness: 0.35 });
    const bezel = new THREE.Mesh(tube(r * 1.42, r * 1.5, 0.007), F.steel); bezel.rotation.x = Math.PI / 2; bezel.position.set(x, y, 0.0045);
    const depth = o.mushroom ? 0.03 : 0.012;
    this.cap = new THREE.Mesh(o.mushroom ? new THREE.SphereGeometry(r * 1.55, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.62, 1) : tube(r, r * 1.03, depth), this.glow);
    this.rest = o.mushroom ? depth * 0.72 : 0.0105;
    this.cap.rotation.x = Math.PI / 2; this.cap.position.set(x, y, this.rest);
    if (o.mushroom) { const stem = new THREE.Mesh(tube(r * 0.8, r * 0.8, depth), F.dark); stem.rotation.x = Math.PI / 2; stem.position.set(x, y, depth / 2); plate.add(stem); this.meshes.push(stem); }
    plate.add(bezel, this.cap);
    this.meshes.push(bezel, this.cap);
    if (!o.lamp) for (const m of this.meshes) Object.assign(m.userData, info);
    else for (const m of this.meshes) m.userData.label = info.label;
    if (o.legend) plate.text(o.legend, x, y - r * 1.5 - (o.gap ?? 0.0125), 0.0102);
  }

  press() { this.pressed = 1; }
  update(dt: number, held = false) {
    this.pressed = held ? 1 : Math.max(0, this.pressed - dt * 6);
    this.cap.position.z = this.rest - 0.005 * Math.min(1, this.pressed * 1.5);
    this.glow.emissiveIntensity += ((this.lit ? 1.15 : 0.06) - this.glow.emissiveIntensity) * Math.min(1, dt * 14);
  }
}

/** Rotary selector with a pointer. Angles are in radians, clockwise from straight up. */
export class Rotary {
  readonly knob = new THREE.Group();
  readonly meshes: THREE.Mesh[] = [];
  constructor(plate: Plate, x: number, y: number, info: ControlInfo, private readonly angles: number[], legends: string[], r = 0.019, style: 'knob' | 'handle' | 'key' = 'knob') {
    const collar = new THREE.Mesh(tube(r * 1.12, r * 1.2, 0.006), F.steel); collar.rotation.x = Math.PI / 2; collar.position.set(x, y, 0.004); plate.add(collar);
    this.knob.position.set(x, y, 0.006); plate.add(this.knob);
    const part = (g: THREE.BufferGeometry, m: THREE.Material, p: P3) => { const o = new THREE.Mesh(g, m); o.position.set(...p); this.knob.add(o); this.meshes.push(o); return o; };
    if (style === 'knob') {
      part(tube(r, r * 1.05, 0.014), F.black, [0, 0, 0.008]).rotation.x = Math.PI / 2;
      part(box(r * 0.62, r * 2.1, 0.016, 0.003), F.black, [0, 0, 0.02]); part(box(0.0025, r * 0.9, 0.001), F.white, [0, r * 0.55, 0.0286]);
    } else if (style === 'handle') {
      part(tube(r * 0.5, r * 0.6, 0.03), F.steel, [0, 0, 0.015]).rotation.x = Math.PI / 2;
      part(box(r * 0.55, r * 2.7, 0.012, 0.004), F.steel, [0, 0, 0.034]); part(tube(0.004, 0.004, 0.003, 12), F.red, [0, r * 1.05, 0.041]).rotation.x = Math.PI / 2;
    } else {
      part(box(0.004, r * 1.5, 0.026, 0.0015), F.steel, [0, 0, 0.016]); part(box(0.005, r * 2.1, 0.022, 0.002), F.black, [0, 0, 0.038]);
      const ring = part(new THREE.TorusGeometry(0.012, 0.0014, 8, 24), F.steel, [0, -r * 0.9, 0.052]); ring.rotation.y = 0.9;
      part(box(0.024, 0.04, 0.002, 0.001), F.yellow, [0.006, -r * 0.9 - 0.03, 0.05]);
    }
    this.meshes.push(collar);
    for (const m of this.meshes) Object.assign(m.userData, info);
    angles.forEach((a, i) => { plate.line(x + Math.sin(a) * r * 1.35, y + Math.cos(a) * r * 1.35, x + Math.sin(a) * r * 1.65, y + Math.cos(a) * r * 1.65); plate.text(legends[i], x + Math.sin(a) * r * 2.25, y + Math.cos(a) * r * 2.1, 0.0102); });
  }
  update(dt: number, position: number) { this.knob.rotation.z += (-this.angles[position] - this.knob.rotation.z) * Math.min(1, dt * 14); }
}

/** Round pressure gauge, 0 to `max` bar. */
export class Gauge {
  private readonly needle = new THREE.Group();
  private value = 0;
  constructor(plate: Plate, x: number, y: number, r: number, private readonly max: number, label: string, zones: [from: number, to: number, colour: string][]) {
    const c = document.createElement('canvas'); c.width = c.height = 320; const g = c.getContext('2d')!;
    g.fillStyle = '#eef0ec'; g.fillRect(0, 0, 320, 320);
    const at = (v: number) => (-225 + (270 * v) / max) * (Math.PI / 180);
    for (const [a, b, col] of zones) { g.strokeStyle = col; g.lineWidth = 34; g.beginPath(); g.arc(160, 160, 112, at(a), at(b)); g.stroke(); }
    g.strokeStyle = g.fillStyle = '#16181a'; g.font = '700 30px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let v = 0; v <= max; v++) { const a = at(v); g.lineWidth = 5; g.beginPath(); g.moveTo(160 + Math.cos(a) * 132, 160 + Math.sin(a) * 132); g.lineTo(160 + Math.cos(a) * 108, 160 + Math.sin(a) * 108); g.stroke(); if (v % 2 === 0) g.fillText(String(v), 160 + Math.cos(a) * 82, 160 + Math.sin(a) * 82); }
    g.font = '600 25px Arial'; g.fillText('bar', 160, 214); g.fillText(label, 160, 252);
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const m = new THREE.MeshStandardMaterial({ map, roughness: 0.5 }); base.set(m, new THREE.Color('#fff')); dimmed.add(m);
    const dial = new THREE.Mesh(new THREE.CircleGeometry(r, 48), m); dial.position.set(x, y, 0.004);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.09, 12, 48), F.black); rim.position.set(x, y, 0.005);
    const hand = new THREE.Mesh(box(r * 0.055, r * 0.95, 0.0015).translate(0, r * 0.32, 0), F.black); this.needle.add(hand);
    const hub = new THREE.Mesh(tube(r * 0.1, r * 0.1, 0.004, 16), F.black); hub.rotation.x = Math.PI / 2; this.needle.add(hub);
    this.needle.position.set(x, y, 0.0075); plate.add(dial, rim, this.needle);
  }
  update(dt: number, v: number) { this.value += (v - this.value) * Math.min(1, dt * 3.5); this.needle.rotation.z = (135 - (270 * Math.min(this.max, this.value)) / this.max) * (Math.PI / 180); }
}
