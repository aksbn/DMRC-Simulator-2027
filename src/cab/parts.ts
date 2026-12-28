import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Action } from '../controls';
import { cabMaterial, coverGlass, CRISP, crispCopy, inkMaterial } from './lighting';

export type P3 = readonly [x: number, y: number, z: number];

/** Finishes for the cab. The surface detail and wear are CC0 textures from ambientCG. */
export const F = {
  desk: cabMaterial({ color: '#a2a5a2', roughness: 0.46, detail: 'cab-grain', repeat: 6, depth: 8, dust: 0.22, scratch: 0.22, grime: 0.16, edge: 0.25 }),
  wall: cabMaterial({ color: '#8d9291', roughness: 0.58, detail: 'cab-grain', repeat: 5, depth: 6, dust: 0.3, scratch: 0.15, grime: 0.42, edge: 0.2 }),
  door: cabMaterial({ color: '#69757a', roughness: 0.5, detail: 'cab-coarse', repeat: 5, depth: 0.5, grime: 0.4, scratch: 0.4 }),
  ceiling: cabMaterial({ color: '#a9aca7', roughness: 0.72, detail: 'cab-grain', repeat: 4, depth: 1, grime: 0.25, scratch: 0 }),
  black: cabMaterial({ color: '#1f2224', roughness: 0.48, detail: 'cab-coarse', repeat: 9, depth: 0.55, dust: 0.3, scratch: 0.45, grime: 0.1, edge: 0.3 }),
  blade: cabMaterial({ color: '#141617', roughness: 0.55, dust: 0.1, scratch: 0.1, grime: 0 }),
  rubber: cabMaterial({ color: '#0c0d0e', roughness: 0.78, detail: 'cab-rubber', repeat: 6, depth: 1.2, dust: 0.45, scratch: 0 }),
  panel: cabMaterial({ color: '#1d2022', roughness: 0.46, detail: 'cab-coarse', repeat: 9, depth: 0.6, scratch: 0.4, edge: 0.6 }),
  floor: cabMaterial({ color: '#33373a', roughness: 0.84, detail: 'cab-rubber', repeat: 4, depth: 2, dust: 0.4, scratch: 0.5 }),
  steel: cabMaterial({ color: '#c3c5c5', roughness: 0.26, metalness: 1, dust: 0.1, scratch: 0.5, grime: 0.25 }),
  dark: cabMaterial({ color: '#53585a', roughness: 0.4, metalness: 0.8, scratch: 0.5, edge: 0.4 }),
  cloth: cabMaterial({ color: '#2a3344', roughness: 0.92, detail: 'cab-weave', repeat: 7, depth: 2, dust: 0.05, scratch: 0 }),
  white: cabMaterial({ color: '#d5d6d0', roughness: 0.5 }), red: cabMaterial({ color: '#b81a15', roughness: 0.34, edge: 0.3 }),
  yellow: cabMaterial({ color: '#dba916', roughness: 0.38, edge: 0.3 }), green: cabMaterial({ color: '#1b7345', roughness: 0.42 }),
  paper: cabMaterial({ color: '#e4e2d8', roughness: 0.9, scratch: 0, grime: 0.15 }),
};

export const box = (w: number, h: number, d: number, r = 0) => (r ? new RoundedBoxGeometry(w, h, d, 3, r) : new THREE.BoxGeometry(w, h, d));
export const tube = (r1: number, r2: number, h: number, n = 28) => new THREE.CylinderGeometry(r1, r2, h, n);
/** A turned part standing on a plate: profile points are [radius, height], from the outer foot up and in to the centre. */
export const turned = (profile: [number, number][], n = 40) => new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), n).rotateX(Math.PI / 2);
/** A pan-head screw with its cross-shaped recess. */
export function screw(s: Static, x: number, y: number, z: number, r: number, inside?: THREE.Object3D, turn = 0.4) {
  s.add(F.steel, turned([[r, 0], [r, r * 0.25], [r * 0.82, r * 0.5], [r * 0.4, r * 0.62], [0, r * 0.64]], 14), [x, y, z], 0, 0, 0, inside);
  for (const a of [0, Math.PI / 2]) s.add(F.rubber, box(r * 1.15, r * 0.24, r * 0.08), [x, y, z + r * 0.63], 0, 0, a + turn, inside);
}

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
  /** The panel's own colours, and the lettering on top of it. */
  private readonly base: CanvasRenderingContext2D;
  private readonly g: CanvasRenderingContext2D;
  private readonly k: number; // pixels per metre
  constructor(readonly w: number, readonly h: number, at: P3, rx: number, ry = 0) {
    super();
    this.position.set(...at); this.rotation.set(rx, ry, 0, 'YXZ');
    this.k = Math.min(3200, 4090 / w);
    const sheet = (k: number, paint: string) => {
      const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
      const g = c.getContext('2d')!; g.fillStyle = paint; g.fillRect(0, 0, c.width, c.height);
      const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 16; return { g, map };
    };
    const { g: base, map } = sheet(this.k / 4, '#23272a'); this.base = base; base.scale(0.25, 0.25);
    // The all but clear white coat stops dark fringes forming round pale letters.
    const ink = sheet(this.k, 'rgb(255 255 255 / 0.004)'); this.g = ink.g;
    const print = new THREE.Mesh(new THREE.PlaneGeometry(w, h), inkMaterial(ink.map)); print.position.z = 0.0018; print.layers.set(CRISP); this.add(print);
    const face = cabMaterial({ color: '#ffffff', roughness: 0.44, detail: 'cab-coarse', repeat: 10, depth: 0.4, dust: 0.08, scratch: 0.5, grime: 0.08 }, { map });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.004, h - 0.004), face); plane.position.z = 0.0012; this.add(plane);
    // The plate itself: 5 mm thick with a rounded, slightly rubbed edge.
    const body = new THREE.Mesh(new RoundedBoxGeometry(w, h, 0.0078, 2, 0.0022), F.black); body.position.z = -0.0028; this.add(body);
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
  fill(x: number, y: number, w: number, h: number, color: string) { const { base: g, k } = this; g.fillStyle = color; g.fillRect(this.x(x - w / 2), this.y(y + h / 2), w * k, h * k); }

  screws(s: Static, inset = 0.013) {
    for (const a of [-1, 1]) for (const b of [-1, 1]) screw(s, a * (this.w / 2 - inset), b * (this.h / 2 - inset), 0.0012, 0.0046, this, a * 1.3 + b * 0.7);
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

  constructor(plate: Plate, x: number, y: number, readonly info: ControlInfo, colour: string, o: { r?: number; legend?: string; mushroom?: boolean; lamp?: boolean; gap?: number; size?: number } = {}) {
    const r = o.r ?? 0.0145;
    this.glow = cabMaterial({ color: `#${new THREE.Color(colour).multiplyScalar(o.mushroom ? 0.8 : 0.55).getHexString()}`, roughness: o.mushroom ? 0.3 : 0.24, dust: 0.12, scratch: 0.35, grime: 0.1, edge: o.mushroom ? 0.35 : 0 }, { emissive: colour, emissiveIntensity: 0.03 });
    const bezel = new THREE.Mesh(turned([[r * 1.5, 0], [r * 1.47, 0.0045], [r * 1.36, 0.0074], [r * 1.18, 0.0078], [r * 1.07, 0.006], [r * 1.05, 0.001]]), F.steel); bezel.position.set(x, y, 0.001);
    const depth = o.mushroom ? 0.03 : 0.012, R = r * 1.55;
    this.cap = new THREE.Mesh(o.mushroom
      ? turned([[R * 0.72, 0], [R * 0.95, 0.0006], [R, R * 0.12], [R * 0.985, R * 0.24], [R * 0.9, R * 0.4], [R * 0.7, R * 0.53], [R * 0.4, R * 0.61], [0, R * 0.635]], 56)
      : turned([[r, 0], [r, depth - 0.0024], [r * 0.955, depth - 0.0009], [r * 0.86, depth - 0.0001], [r * 0.5, depth + 0.0008], [0, depth + 0.0011]], 48), this.glow);
    this.rest = o.mushroom ? depth * 0.72 : 0.0025;
    this.cap.position.set(x, y, this.rest);
    if (o.mushroom) { const stem = new THREE.Mesh(tube(r * 0.8, r * 0.8, depth), F.dark); stem.rotation.x = Math.PI / 2; stem.position.set(x, y, depth / 2); plate.add(stem); this.meshes.push(stem); }
    plate.add(bezel, this.cap);
    this.meshes.push(bezel, this.cap);
    if (!o.lamp) for (const m of this.meshes) Object.assign(m.userData, info);
    else for (const m of this.meshes) m.userData.label = info.label;
    if (o.legend) plate.text(o.legend, x, y - r * 1.5 - (o.gap ?? 0.0125), o.size ?? 0.0138);
  }

  press() { this.pressed = 1; }
  update(dt: number, held = false) {
    this.pressed = held ? 1 : Math.max(0, this.pressed - dt * 6);
    this.cap.position.z = this.rest - 0.005 * Math.min(1, this.pressed * 1.5);
    this.glow.emissiveIntensity += ((this.lit ? 1.5 : 0.03) - this.glow.emissiveIntensity) * Math.min(1, dt * 14);
  }
}

/** Rotary selector with a pointer. Angles are in radians, clockwise from straight up. */
export class Rotary {
  readonly knob = new THREE.Group();
  readonly meshes: THREE.Mesh[] = [];
  constructor(plate: Plate, x: number, y: number, info: ControlInfo, private readonly angles: number[], legends: string[], r = 0.019, style: 'knob' | 'handle' | 'key' = 'knob') {
    const collar = new THREE.Mesh(turned([[r * 1.27, 0], [r * 1.24, 0.004], [r * 1.16, 0.0062], [0, 0.0064]]), F.steel); collar.position.set(x, y, 0.001); plate.add(collar);
    this.knob.position.set(x, y, 0.006); plate.add(this.knob);
    const part = (g: THREE.BufferGeometry, m: THREE.Material, p: P3) => { const o = new THREE.Mesh(g, m); o.position.set(...p); this.knob.add(o); this.meshes.push(o); return o; };
    if (style === 'knob') {
      part(turned([[r * 1.08, 0], [r * 1.05, 0.011], [r * 0.99, 0.0142], [r * 0.9, 0.015], [0, 0.015]], 48), F.black, [0, 0, 0.001]);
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
    angles.forEach((a, i) => { plate.line(x + Math.sin(a) * r * 1.35, y + Math.cos(a) * r * 1.35, x + Math.sin(a) * r * 1.65, y + Math.cos(a) * r * 1.65); plate.text(legends[i], x + Math.sin(a) * r * (style === 'key' ? 2.5 : 2.75), y + Math.cos(a) * r * (style === 'key' ? 3.3 : 2.35), 0.0128); });
  }
  update(dt: number, position: number) { this.knob.rotation.z += (-this.angles[position] - this.knob.rotation.z) * Math.min(1, dt * 14); }
}

/** Round pressure gauge, 0 to `max` bar. */
export class Gauge {
  private readonly needle = new THREE.Group();
  private value = 0;
  constructor(plate: Plate, x: number, y: number, r: number, private readonly max: number, label: string, zones: [from: number, to: number, colour: string][]) {
    const c = document.createElement('canvas'); c.width = c.height = 960; const g = c.getContext('2d')!; g.scale(3, 3);
    g.fillStyle = '#eef0ec'; g.fillRect(0, 0, 320, 320);
    const at = (v: number) => (-225 + (270 * v) / max) * (Math.PI / 180);
    for (const [a, b, col] of zones) { g.strokeStyle = col; g.lineWidth = 34; g.beginPath(); g.arc(160, 160, 112, at(a), at(b)); g.stroke(); }
    g.strokeStyle = g.fillStyle = '#16181a'; g.font = '700 36px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let v = 0; v <= max; v++) { const a = at(v); g.lineWidth = 5; g.beginPath(); g.moveTo(160 + Math.cos(a) * 132, 160 + Math.sin(a) * 132); g.lineTo(160 + Math.cos(a) * 108, 160 + Math.sin(a) * 108); g.stroke(); if (v % 2 === 0) g.fillText(String(v), 160 + Math.cos(a) * 82, 160 + Math.sin(a) * 82); }
    g.font = '700 28px Arial'; g.fillText('bar', 160, 212); g.fillText(label, 160, 254);
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const m = cabMaterial({ color: '#ffffff', roughness: 0.6, dust: 0, scratch: 0, grime: 0.15 }, { map });
    const dial = new THREE.Mesh(new THREE.CircleGeometry(r, 48), m); dial.position.set(x, y, 0.0025); plate.add(crispCopy(dial));
    const rim = new THREE.Mesh(turned([[r * 1.2, 0], [r * 1.18, 0.008], [r * 1.1, 0.0118], [r * 1.02, 0.0112], [r * 0.985, 0.003]], 64), F.steel); rim.position.set(x, y, 0);
    const lens = new THREE.Mesh(turned([[r * 1.02, 0], [r * 0.8, 0.0018], [r * 0.4, 0.003], [0, 0.0034]], 48), coverGlass(0.35)); lens.position.set(x, y, 0.0085); lens.userData.noSun = true; lens.renderOrder = 3; plate.add(lens);
    const hand = new THREE.Mesh(box(r * 0.055, r * 0.95, 0.0015).translate(0, r * 0.32, 0), F.black); this.needle.add(hand);
    const hub = new THREE.Mesh(tube(r * 0.1, r * 0.1, 0.004, 16), F.black); hub.rotation.x = Math.PI / 2; this.needle.add(hub);
    this.needle.position.set(x, y, 0.006); plate.add(dial, rim, this.needle);
  }
  update(dt: number, v: number) { this.value += (v - this.value) * Math.min(1, dt * 3.5); this.needle.rotation.z = (135 - (270 * Math.min(this.max, this.value)) / this.max) * (Math.PI / 180); }
}
