import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { daylit } from '../daylight';
import { SIGNAL_FACE, SIGNAL_HEADS } from './signal';

/*
 * Repeated street and house parts. Every vertex carries a colour and what it is (`cityTrim.a`): fixed colour, the
 * building's own paint, window glass, a shop sign, cloth, or a dim interior. One material then draws them all.
 */
export const TRIM = { fixed: 0, tint: 1, glass: 2, sign: 3, cloth: 4, inside: 5 } as const;
type Trim = (typeof TRIM)[keyof typeof TRIM];

export class Part {
  private readonly pieces: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, colour = '#ffffff', trim: Trim = TRIM.fixed, light = 1) {
    const flat = g.index ? g.toNonIndexed() : g, n = flat.getAttribute('position').count, c = new THREE.Color(colour), t = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) t.set([c.r, c.g, c.b, trim], i * 4);
    if (!flat.getAttribute('uv')) flat.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    flat.setAttribute('cityTrim', new THREE.BufferAttribute(t, 4)); flat.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(light), 3));
    this.pieces.push(flat); return this;
  }
  /** Box by centre. */
  box(w: number, h: number, d: number, x: number, y: number, z: number, colour?: string, trim?: Trim, light?: number) { return this.add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), colour, trim, light); }
  /** Upright sheet facing +z, by centre. */
  sheet(w: number, h: number, x: number, y: number, z: number, colour?: string, trim?: Trim, light?: number) { return this.add(new THREE.PlaneGeometry(w, h).translate(x, y, z), colour, trim, light); }
  tube(r: number, h: number, x: number, y: number, z: number, colour?: string, sides = 7, top = r, trim?: Trim) { return this.add(new THREE.CylinderGeometry(top, r, h, sides).translate(x, y, z), colour, trim); }
  build() { const g = mergeGeometries(this.pieces)!; this.pieces.forEach((p) => p.dispose()); return g; }
}

/** Width of a house bay as modelled; each is stretched to fit its wall. Height of a floor. */
export const BAY = 3.3, FLOOR = 3.1;
const SKIN = 0.2;
const FRAME = '#6a5a48', STEEL = '#5d6260', PALE = '#cfc9bb', DARK = '#17191a';

/** The outer skin of one bay with an opening in it, so that windows and doors are truly set back. */
function skin(p: Part, x0: number, x1: number, y0: number, y1: number, floor = FLOOR) {
  const h = BAY / 2, side = (w: number, hh: number, x: number, y: number, light = 1) => p.sheet(w, hh, x, y, SKIN, '#ffffff', TRIM.tint, light);
  side(x0 + h, floor, (x0 - h) / 2, floor / 2); side(h - x1, floor, (x1 + h) / 2, floor / 2);
  side(x1 - x0, floor - y1, (x0 + x1) / 2, (y1 + floor) / 2); if (y0 > 0.01) side(x1 - x0, y0, (x0 + x1) / 2, y0 / 2);
  const reveal = (g: THREE.PlaneGeometry, light: number) => p.add(g, '#ffffff', TRIM.tint, light), w = x1 - x0, hh = y1 - y0, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  reveal(new THREE.PlaneGeometry(SKIN, hh).rotateY(Math.PI / 2).translate(x0, my, SKIN / 2) as THREE.PlaneGeometry, 0.7);
  reveal(new THREE.PlaneGeometry(SKIN, hh).rotateY(-Math.PI / 2).translate(x1, my, SKIN / 2) as THREE.PlaneGeometry, 0.7);
  reveal(new THREE.PlaneGeometry(w, SKIN).rotateX(Math.PI / 2).translate(mx, y1, SKIN / 2) as THREE.PlaneGeometry, 0.45);
  if (y0 > 0.01) reveal(new THREE.PlaneGeometry(w, SKIN).rotateX(-Math.PI / 2).translate(mx, y0, SKIN / 2) as THREE.PlaneGeometry, 0.9);
  // Ends, seen where a wall stops.
  reveal(new THREE.PlaneGeometry(SKIN, floor).rotateY(-Math.PI / 2).translate(-h, floor / 2, SKIN / 2) as THREE.PlaneGeometry, 0.9);
  reveal(new THREE.PlaneGeometry(SKIN, floor).rotateY(Math.PI / 2).translate(h, floor / 2, SKIN / 2) as THREE.PlaneGeometry, 0.9);
}
/** Glass with a frame, a middle bar and window bars. */
function pane(p: Part, x0: number, x1: number, y0: number, y1: number, bars = true, frame = FRAME) {
  const w = x1 - x0, h = y1 - y0, x = (x0 + x1) / 2, y = (y0 + y1) / 2;
  p.sheet(w, h, x, y, 0.03, '#2c3638', TRIM.glass);
  for (const sx of [x0 + 0.035, x, x1 - 0.035]) p.box(0.07, h, 0.05, sx, y, 0.06, frame);
  for (const sy of [y0 + 0.035, y1 - 0.035]) p.box(w, 0.07, 0.05, x, sy, 0.06, frame);
  if (bars) for (let i = 1; i < 7; i++) p.box(0.018, h, 0.018, x0 + (w * i) / 7, y, 0.15, '#3c3f3e');
}
/** The sloping sunshade over most Delhi windows. */
const shade = (p: Part, x0: number, x1: number, y: number, out = 0.5) => p.box(x1 - x0 + 0.3, 0.07, out, (x0 + x1) / 2, y, SKIN + out / 2 - 0.02, '#ffffff', TRIM.tint, 0.95);
function airConditioner(p: Part, x: number, y: number) {
  p.box(0.86, 0.58, 0.32, x, y, SKIN + 0.24, '#d5d3ca').box(0.9, 0.04, 0.4, x, y - 0.32, SKIN + 0.2, STEEL);
  p.add(new THREE.CircleGeometry(0.21, 12).translate(x - 0.14, y, SKIN + 0.405), '#3b3e3f'); p.box(0.03, 1.3, 0.03, x + 0.38, y - 0.9, SKIN + 0.03, '#d8d6cd');
}

export type BayName = 'window' | 'cooled' | 'balcony' | 'closedBalcony' | 'stairs' | 'shutter' | 'shop' | 'parking' | 'office';
const BAYS: Record<BayName, () => THREE.BufferGeometry> = {
  window: () => { const p = new Part(); skin(p, -0.75, 0.75, 0.95, 2.3); pane(p, -0.75, 0.75, 0.95, 2.3); shade(p, -0.75, 0.75, 2.42); p.box(1.7, 0.07, 0.3, 0, 0.92, 0.2, PALE); return p.build(); },
  cooled: () => { const p = new Part(); skin(p, -0.95, 0.55, 0.95, 2.3); pane(p, -0.95, 0.55, 0.95, 2.3); shade(p, -0.95, 0.55, 2.42); p.box(1.7, 0.07, 0.3, -0.2, 0.92, 0.2, PALE); airConditioner(p, 0.95, 0.62); p.tube(0.055, FLOOR, 1.52, FLOOR / 2, SKIN + 0.06, '#8a5a45', 6); return p.build(); },
  balcony: () => {
    const p = new Part(); skin(p, -1.1, 0.9, 0.02, 2.35); pane(p, 0.0, 0.9, 0.9, 2.35, false); p.sheet(0.9, 0.9, 0.45, 0.46, 0.05, '#ffffff', TRIM.tint, 0.6); p.box(0.98, 2.3, 0.05, -0.58, 1.17, 0.05, '#5a4031');
    p.box(BAY, 0.14, 1.2, 0, 0.0, SKIN + 0.58, '#ffffff', TRIM.tint, 0.9); p.box(BAY, 0.05, 0.06, 0, 1.02, SKIN + 1.14, STEEL).box(BAY, 0.04, 0.04, 0, 0.2, SKIN + 1.14, STEEL);
    for (let i = 0; i <= 13; i++) p.box(0.022, 0.84, 0.022, -BAY / 2 + (BAY * i) / 13, 0.6, SKIN + 1.14, STEEL);
    // Washing on a line.
    for (const [x, w, h] of [[-0.95, 0.5, 0.75], [-0.36, 0.42, 0.95], [0.2, 0.62, 0.6], [0.92, 0.46, 0.85]] as const) p.sheet(w, h, x, 1.95 - h / 2, SKIN + 0.95, `#${['f0f0f0', 'e0e0e0', 'd0d0d0', 'c0c0c0'][Math.min(3, Math.floor((x + 1) * 2))]}`, TRIM.cloth).add(new THREE.PlaneGeometry(w, h).rotateY(Math.PI).translate(x, 1.95 - h / 2, SKIN + 0.94), '#cccccc', TRIM.cloth);
    return p.build();
  },
  closedBalcony: () => {
    const p = new Part(), z = SKIN + 1.0; p.box(BAY, 0.14, 1.06, 0, 0, SKIN + 0.5, '#ffffff', TRIM.tint, 0.9); p.box(BAY, 0.92, 0.1, 0, 0.5, z, '#ffffff', TRIM.tint);
    p.sheet(BAY, FLOOR - 0.96, 0, 0.96 + (FLOOR - 0.96) / 2, z - 0.05, '#28302f', TRIM.glass); for (let i = 0; i <= 5; i++) p.box(0.06, FLOOR - 0.96, 0.08, -BAY / 2 + (BAY * i) / 5, 2.03, z, '#8b8f8c');
    p.box(BAY, 0.07, 0.08, 0, 1.75, z, '#8b8f8c').box(BAY, 0.22, 0.12, 0, FLOOR - 0.11, z, '#ffffff', TRIM.tint); for (const s of [-1, 1]) p.add(new THREE.PlaneGeometry(1, FLOOR).rotateY((s * Math.PI) / 2).translate((s * BAY) / 2, FLOOR / 2, SKIN + 0.5), '#ffffff', TRIM.tint, 0.85);
    airConditioner(p, 0.85, 0.55); return p.build();
  },
  stairs: () => { const p = new Part(); skin(p, -0.55, 0.55, 0.35, 2.75); p.sheet(1.1, 2.4, 0, 1.55, 0.03, DARK, TRIM.inside); for (let i = 0; i < 9; i++) p.box(1.1, 0.07, 0.12, 0, 0.48 + i * 0.27, 0.12, '#ffffff', TRIM.tint, 0.85); for (let i = 0; i < 4; i++) p.box(0.07, 2.4, 0.12, -0.42 + i * 0.28, 1.55, 0.12, '#ffffff', TRIM.tint, 0.85); p.tube(0.06, FLOOR, 1.2, FLOOR / 2, SKIN + 0.06, '#8a5a45', 6).tube(0.05, FLOOR, 1.36, FLOOR / 2, SKIN + 0.05, '#c9c6bc', 6); return p.build(); },
  shutter: () => {
    const p = new Part(); skin(p, -1.4, 1.4, 0.02, 2.3); for (let i = 0; i < 19; i++) p.add(new THREE.PlaneGeometry(2.8, 0.125).rotateX(i % 2 ? 0.45 : -0.45).translate(0, 0.08 + i * 0.12, 0.08), '#ffffff', TRIM.cloth);
    p.box(2.9, 0.12, 0.16, 0, 2.28, 0.14, STEEL); signboard(p); return p.build();
  },
  shop: () => {
    const p = new Part(); skin(p, -1.42, 1.42, 0.02, 2.35); p.sheet(2.84, 2.33, 0, 1.18, 0.02, '#c9b48a', TRIM.inside);
    p.box(1.7, 0.85, 0.5, -0.45, 0.45, 0.42, '#8a5f3c'); for (let i = 0; i < 9; i++) p.box(0.24, 0.26 + (i % 3) * 0.1, 0.28, -1.2 + i * 0.3, 0.98 + (i % 2) * 0.03, 0.42, ['#b8342c', '#d9a52a', '#2f6fae', '#3f8a4d', '#d9d3c4'][i % 5]);
    p.add(new THREE.PlaneGeometry(3.1, 1.25).rotateX(-1.12).translate(0, 2.42, SKIN + 0.56), '#ffffff', TRIM.cloth).add(new THREE.PlaneGeometry(3.1, 1.25).rotateX(Math.PI - 1.12).translate(0, 2.41, SKIN + 0.56), '#777777', TRIM.cloth); signboard(p); return p.build();
  },
  parking: () => { const p = new Part(); skin(p, -1.4, 1.4, 0.02, 2.55); p.sheet(2.8, 2.5, 0, 1.28, 0.02, '#1c1c1b', TRIM.fixed, 0.5); for (let i = 0; i <= 12; i++) p.box(0.035, 1.7, 0.035, -1.38 + i * 0.23, 0.9, 0.12, '#2f3432'); p.box(2.8, 0.06, 0.05, 0, 1.76, 0.12, '#2f3432').box(2.8, 0.06, 0.05, 0, 0.2, 0.12, '#2f3432'); shade(p, -1.4, 1.4, 2.72, 0.7); return p.build(); },
  office: () => { const p = new Part(); p.sheet(BAY, FLOOR - 0.75, 0, 0.75 + (FLOOR - 0.75) / 2, 0.12, '#35474f', TRIM.glass).box(BAY, 0.75, 0.2, 0, 0.375, 0.1, '#ffffff', TRIM.tint); for (const x of [-BAY / 2, -BAY / 6, BAY / 6]) p.box(0.07, FLOOR, 0.12, x, FLOOR / 2, 0.16, '#8f9698'); p.box(BAY, 0.06, 0.16, 0, 0.78, 0.18, '#8f9698'); return p.build(); },
};
/** A board over the shopfront; the shader picks its lettering. */
function signboard(p: Part) {
  p.box(3.2, 0.72, 0.1, 0, 2.72, SKIN + 0.07, '#3a3c3b');
  const g = new THREE.PlaneGeometry(3.12, 0.64).translate(0, 2.72, SKIN + 0.13); p.add(g, '#ffffff', TRIM.sign);
}
export const BAY_NAMES = Object.keys(BAYS) as BayName[];

export type PropName = 'tank' | 'tanks' | 'hut' | 'dish' | 'washing' | 'heater' | 'mast' | 'pole' | 'transformer' | 'stall' | 'signal' | 'rubble' | 'bricks' | 'lamp' | 'shelter' | 'hoarding' | 'board' | 'bin' | 'boxTint' | 'cable';
const PROPS: Record<PropName, () => THREE.BufferGeometry> = {
  tank: () => { const p = new Part(); p.box(1.5, 0.5, 1.5, 0, 0.25, 0, '#a59b88').tube(0.62, 1.15, 0, 1.08, 0, '#1e2222', 14).tube(0.62, 0.22, 0, 1.76, 0, '#1e2222', 14, 0.28).tube(0.2, 0.1, 0, 1.9, 0, '#2c3131', 10); for (const y of [0.75, 1.05, 1.35]) p.tube(0.645, 0.05, 0, y, 0, '#272c2c', 14); p.tube(0.03, 1.6, 0.66, 0.9, 0, '#c9c6bc', 5); return p.build(); },
  tanks: () => { const p = new Part(); p.box(3.4, 0.12, 1.5, 0, 0.95, 0, '#9d9482'); for (const x of [-1.5, 1.5]) for (const z of [-0.6, 0.6]) p.box(0.14, 0.95, 0.14, x, 0.47, z, '#8d8576'); for (const [x, c] of [[-0.85, '#1f2323'], [0.8, '#e0ddd2']] as const) p.tube(0.6, 1.1, x, 1.56, 0, c, 14).tube(0.6, 0.2, x, 2.2, 0, c, 14, 0.25); return p.build(); },
  hut: () => { const p = new Part(); p.box(2.7, 2.4, 3.1, 0, 1.2, 0, '#ffffff', TRIM.tint).box(3.1, 0.14, 3.5, 0, 2.47, 0, '#a89e8c').box(0.9, 1.95, 0.06, 0, 1.0, 1.57, '#54412f').box(0.06, 0.6, 0.8, 1.36, 1.6, 0, '#2c3638'); return p.build(); },
  dish: () => { const p = new Part(); p.tube(0.025, 0.7, 0, 0.35, 0, '#8d9190', 5); p.add(new THREE.SphereGeometry(0.5, 10, 4, 0, Math.PI * 2, 0, 0.75).rotateX(1.0).translate(0, 0.55, -0.32), '#d4d3cd'); p.add(new THREE.SphereGeometry(0.49, 10, 4, 0, Math.PI * 2, 0, 0.75).scale(1, 1, 1).rotateX(1.0 + Math.PI).translate(0, 1.0, 0.45), '#b9b8b2'); return p.build(); },
  washing: () => { const p = new Part(); for (const x of [-2.4, 2.4]) p.tube(0.03, 1.9, x, 0.95, 0, '#7d7568', 5); p.box(4.8, 0.012, 0.012, 0, 1.82, 0, '#555555'); let x = -2.1; for (const [w, h, c] of [[0.7, 1.1, '#f0f0f0'], [0.5, 0.6, '#e2e2e2'], [1.1, 0.9, '#d4d4d4'], [0.45, 0.7, '#c6c6c6'], [0.9, 1.3, '#b8b8b8']] as const) { p.sheet(w, h, x + w / 2, 1.8 - h / 2, 0.01, c, TRIM.cloth).add(new THREE.PlaneGeometry(w, h).rotateY(Math.PI).translate(x + w / 2, 1.8 - h / 2, -0.01), c, TRIM.cloth); x += w + 0.14; } return p.build(); },
  heater: () => { const p = new Part(); p.add(new THREE.BoxGeometry(1.8, 0.06, 1.7).rotateX(0.55).translate(0, 0.75, 0.2), '#1d2733').add(new THREE.CylinderGeometry(0.22, 0.22, 2, 10).rotateZ(Math.PI / 2).translate(0, 1.32, -0.6), '#d0d3d2'); for (const s of [-0.8, 0.8]) p.box(0.05, 1.2, 0.05, s, 0.6, -0.6, STEEL).box(0.05, 0.35, 0.05, s, 0.17, 0.85, STEEL); return p.build(); },
  mast: () => { const p = new Part(); for (const [x, z] of [[-0.5, -0.4], [0.5, -0.4], [0, 0.5]]) p.add(new THREE.CylinderGeometry(0.04, 0.05, 13, 5).translate(x * 0.7, 6.5, z * 0.7), '#b5413a'); for (let i = 0; i < 13; i++) p.box(0.8, 0.04, 0.04, 0, i + 0.5, -0.28, i % 4 < 2 ? '#c9c7c0' : '#b5413a').add(new THREE.BoxGeometry(0.04, 1.25, 0.04).rotateZ(i % 2 ? 0.66 : -0.66).translate(0, i + 1, -0.28), '#c9c7c0').add(new THREE.BoxGeometry(0.04, 1.2, 0.04).rotateX(i % 2 ? 0.55 : -0.55).translate(0.18, i + 1, 0.05), '#c9c7c0'); for (const a of [0, 2.1, 4.2]) for (const y of [11.4, 9.2]) p.add(new THREE.BoxGeometry(0.28, 1.7, 0.13).translate(0, y, 0.75).rotateY(a), '#d9d8d1'); return p.build(); },
  pole: () => { const p = new Part(); p.tube(0.13, 8.6, 0, 4.3, 0, '#8e8b83', 8, 0.09).box(1.9, 0.09, 0.09, 0, 8.1, 0, '#6b6f6d').box(1.3, 0.08, 0.08, 0, 7.4, 0, '#6b6f6d'); for (const x of [-0.85, -0.3, 0.3, 0.85]) p.tube(0.05, 0.16, x, 8.22, 0, '#5d3a2c', 6); p.box(0.4, 0.55, 0.25, 0, 5.2, 0.2, '#77807c').box(0.26, 0.36, 0.18, 0.05, 2.0, 0.17, '#8a8f8a'); return p.build(); },
  transformer: () => { const p = new Part(); for (const x of [-1.2, 1.2]) p.box(0.16, 8.4, 0.16, x, 4.2, 0, '#8c8a82'); p.box(2.7, 0.14, 0.9, 0, 3.0, 0, '#5f6462').box(1.3, 1.3, 0.8, 0, 3.75, 0, '#6d7f86').tube(0.16, 1.1, 0, 4.75, 0.2, '#6d7f86', 8); for (let i = 0; i < 6; i++) p.box(0.05, 1.05, 1.05, -0.5 + i * 0.2, 3.72, 0, '#61727a'); for (const y of [6.4, 8.1]) p.box(2.8, 0.1, 0.1, 0, y, 0, '#6b6f6d'); for (const x of [-0.8, 0, 0.8]) p.tube(0.05, 0.3, x, 4.55, -0.2, '#6b3f2d', 6).box(0.02, 2.0, 0.02, x, 5.5, -0.2, '#222'); return p.build(); },
  stall: () => { const p = new Part(); p.box(1.9, 0.09, 1.1, 0, 0.86, 0, '#7b5836').box(1.8, 0.28, 0.05, 0, 0.7, 0.54, '#5f7f4a'); for (const [x, z] of [[-0.75, 0.52], [0.75, 0.52], [-0.75, -0.52], [0.75, -0.52]]) p.add(new THREE.CylinderGeometry(0.3, 0.3, 0.06, 12).rotateX(Math.PI / 2).translate(x, 0.3, z), '#33302b'); for (const [x, z] of [[-0.85, -0.45], [0.85, -0.45], [-0.85, 0.45], [0.85, 0.45]]) p.box(0.04, 1.3, 0.04, x, 1.5, z, '#6d6250'); p.add(new THREE.BoxGeometry(2.3, 0.03, 1.6).rotateX(0.1).translate(0, 2.17, 0), '#ffffff', TRIM.cloth); const F = ['#d98a24', '#c23b2e', '#7fa33a', '#e0c23c', '#6f9a3d', '#b0442f']; for (let i = 0; i < 18; i++) p.add(new THREE.IcosahedronGeometry(0.15, 0).translate(-0.75 + (i % 6) * 0.3, 0.98 + (i % 2) * 0.03, -0.32 + Math.floor(i / 6) * 0.32), F[i % 6]); return p.build(); },
  /** Traffic signal: a post at the kerb with a lamp head, and a second head over the road. The lit lamp is added by the traffic. */
  signal: () => {
    const p = new Part(), post = '#3d4240'; p.tube(0.09, 6.3, 0, 3.15, 0, '#d2a81c', 9, 0.075).box(0.45, 0.08, 0.45, 0, 0.04, 0, '#77736a').add(new THREE.CylinderGeometry(0.045, 0.06, 5.3, 7).rotateZ(Math.PI / 2).translate(2.65, 6.25, 0), post);
    for (const [x, y] of SIGNAL_HEADS) { p.box(0.4, 1.12, 0.26, x, y - 0.32, 0.02, '#121414').box(0.52, 1.26, 0.03, x, y - 0.32, -0.02, '#1b1e1d'); for (const [k, c] of ['#3a0f0c', '#3d2a08', '#0c3320'].entries()) { p.add(new THREE.CircleGeometry(0.13, 14).translate(x, y - k * 0.32, SIGNAL_FACE), c); p.add(new THREE.CylinderGeometry(0.15, 0.15, 0.2, 10, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(x, y - k * 0.32, SIGNAL_FACE + 0.09), '#0c0d0d'); } }
    return p.build();
  },
  rubble: () => { const p = new Part(); let k = 5; const r = () => { k = (k * 16807) % 2147483647; return k / 2147483647; }; for (let i = 0; i < 26; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * 1.7, s = 0.1 + r() * 0.24; p.add(new THREE.DodecahedronGeometry(s, 0).scale(1 + r(), 0.7, 1 + r() * 0.6).rotateY(r() * 6).translate(Math.cos(a) * d, 0.08 + Math.max(0, 0.75 - d * 0.42) * r() * 1.4, Math.sin(a) * d), ['#8b8377', '#9a6148', '#a39a8b', '#7d776c'][i % 4]); } p.add(new THREE.ConeGeometry(1.7, 0.6, 11).translate(0, 0.28, 0), '#8d8069'); return p.build(); },
  bricks: () => { const p = new Part(); for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) p.box(0.225, 0.075, 1.1 - (y === 4 ? 0.5 : 0), -0.62 + x * 0.245 + (y % 2) * 0.03, 0.04 + y * 0.085, 0, (x * 7 + y * 3) % 4 ? '#94503a' : '#a4614a'); return p.build(); },
  lamp: () => { const p = new Part(); p.tube(0.1, 8.0, 0, 4.0, 0, '#8a908e', 8, 0.055).box(0.42, 0.06, 0.42, 0, 0.03, 0, '#77736a').add(new THREE.CylinderGeometry(0.035, 0.045, 1.55, 6).rotateZ(Math.PI / 2 - 0.12).translate(0.74, 8.05, 0), '#8a908e').box(0.6, 0.1, 0.24, 1.55, 8.12, 0, '#9da3a1').box(0.5, 0.02, 0.18, 1.55, 8.06, 0, '#e9ebe2'); return p.build(); },
  shelter: () => { const p = new Part(); p.box(1.6, 0.1, 6.4, 0, 2.7, 0, '#8d9492').box(0.05, 0.34, 6.4, 0.8, 2.75, 0, '#2f6b4a'); for (const z of [-2.9, 2.9]) p.box(0.09, 2.7, 0.09, -0.62, 1.35, z, STEEL); p.box(0.04, 1.8, 5.8, -0.66, 1.4, 0, '#7e918f').box(0.42, 0.07, 3.4, -0.35, 0.5, 0, '#9da3a1'); for (const z of [-1.4, 1.4]) p.box(0.3, 0.48, 0.07, -0.35, 0.24, z, STEEL); p.add(new THREE.PlaneGeometry(5.8, 0.34).rotateY(Math.PI / 2).translate(0.83, 2.75, 0), '#ffffff', TRIM.sign); return p.build(); },
  hoarding: () => { const p = new Part(); for (const x of [-2.4, 2.4]) p.box(0.2, 9.5, 0.2, x, 4.75, -0.2, '#5e6462'); for (const y of [6.4, 8.4]) p.box(6.2, 0.1, 0.1, 0, y, -0.1, '#5e6462'); p.box(6.6, 3.4, 0.08, 0, 7.6, 0, '#4a4d4c').sheet(6.4, 3.2, 0, 7.6, 0.05, '#ffffff', TRIM.sign); return p.build(); },
  // Direction signs over the road: blank green with white arrows, never real wording.
  board: () => { const p = new Part(); p.tube(0.14, 6.6, 0, 3.3, 0, '#8a908e', 8).box(4.9, 0.14, 0.14, 2.4, 6.3, 0, '#8a908e').box(3.6, 1.5, 0.05, 2.9, 6.2, 0.12, '#1e6b46').box(3.44, 0.04, 0.02, 2.9, 6.88, 0.155, '#e8ebe4').box(3.44, 0.04, 0.02, 2.9, 5.52, 0.155, '#e8ebe4'); for (const x of [1.9, 3.1]) p.box(0.1, 0.62, 0.02, x, 6.12, 0.155, '#e8ebe4').add(new THREE.CircleGeometry(0.2, 3).rotateZ(Math.PI / 2).translate(x, 6.5, 0.16), '#e8ebe4'); return p.build(); },
  bin: () => { const p = new Part(); p.add(new THREE.BoxGeometry(2.2, 1.3, 1.4).translate(0, 0.85, 0), '#4d6b52').box(2.3, 0.08, 1.5, 0, 1.52, 0, '#40594a'); for (let i = 0; i < 7; i++) p.add(new THREE.DodecahedronGeometry(0.28, 0).translate(-1.3 + (i % 4) * 0.8, 0.18, 0.95 + (i % 3) * 0.2), ['#26282b', '#6d6a62', '#8c5b3f'][i % 3]); return p.build(); },
  boxTint: () => { const p = new Part(); p.box(1, 1, 1, 0, 0, 0, '#ffffff', TRIM.tint); return p.build(); },
  // A cable hanging between two poles: one metre long along z and one metre of sag, stretched to fit.
  cable: () => { const p = new Part(), at = (i: number) => [4 * (i / 7) * (i / 7 - 1), i / 7 - 0.5] as const; for (const [x, k] of [[-0.85, 1], [-0.3, 0.9], [0.3, 1.1], [0.85, 0.95], [-0.5, 1.7]] as const) for (let i = 0; i < 7; i++) { const [y0, z0] = at(i), [y1, z1] = at(i + 1), g = new THREE.BufferGeometry(), r = 0.022, a = [x, y0 * k + r, z0], b = [x, y1 * k + r, z1], c = [x, y1 * k - r, z1], d = [x, y0 * k - r, z0], e = [x - r, y0 * k, z0], f = [x - r, y1 * k, z1], h = [x + r, y1 * k, z1], j = [x + r, y0 * k, z0]; g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...c, ...b, ...a, ...d, ...c, ...a, ...b, ...c, ...a, ...c, ...d, ...e, ...f, ...h, ...e, ...h, ...j, ...e, ...h, ...f, ...e, ...j, ...h], 3)); g.computeVertexNormals(); p.add(g, '#1c1d1d'); } return p.build(); },
};
export const PROP_NAMES = Object.keys(PROPS) as PropName[];

export const buildParts = () => ({ ...Object.fromEntries(BAY_NAMES.map((n) => [n, BAYS[n]()])), ...Object.fromEntries(PROP_NAMES.map((n) => [n, PROPS[n]()])) }) as Record<BayName | PropName, THREE.BufferGeometry>;

/* Shop boards. Trades only, in Hindi and English: no real business is named. */
const SIGNS: [string, string, string, string][] = [
  ['किराना स्टोर', 'KIRANA STORE', '#c8201f', '#fff3c4'], ['मिठाई भंडार', 'SWEETS', '#f2b51d', '#8a1410'], ['दवाइयां', 'MEDICAL STORE', '#f4f6f2', '#127a3c'], ['मोबाइल रिपेयर', 'MOBILE REPAIR', '#1457a8', '#ffffff'],
  ['दर्जी', 'TAILORS', '#5b2a6e', '#ffe08a'], ['हार्डवेयर', 'HARDWARE & PAINTS', '#e2571c', '#ffffff'], ['ढाबा', 'DHABA', '#a31515', '#ffd23e'], ['कोचिंग क्लासेस', 'COACHING CLASSES', '#ffffff', '#b81d24'],
  ['चाय', 'TEA STALL', '#2b5d34', '#fff6d8'], ['बिजली का सामान', 'ELECTRICALS', '#fbe04a', '#1d3f8f'], ['जूते', 'FOOTWEAR', '#1c1c1c', '#f5c542'], ['डेयरी', 'MILK & DAIRY', '#2674c9', '#ffffff'],
  ['सैलून', 'SALON', '#d61f69', '#ffffff'], ['स्टेशनरी', 'BOOKS & STATIONERY', '#f7f3e3', '#143d8c'], ['ऑटो पार्ट्स', 'AUTO PARTS', '#d42a1e', '#ffffff'], ['ज्वैलर्स', 'JEWELLERS', '#6b0f1a', '#f3cf73'],
  ['दंत चिकित्सक', 'DENTAL CLINIC', '#e9f5f7', '#0c6b86'], ['फर्नीचर', 'FURNITURE', '#7a4a21', '#fff0d0'], ['साड़ी', 'SAREES & SUITS', '#c2185b', '#ffe9a8'], ['प्रॉपर्टी', 'PROPERTY DEALER', '#fdfdf6', '#c4211c'],
  ['फल सब्जी', 'FRUIT & VEG', '#3c8d2f', '#ffffff'], ['बेकरी', 'BAKERY', '#f5d9a4', '#7b2d14'], ['जिम', 'GYM & FITNESS', '#111111', '#e53935'], ['टायर पंचर', 'TYRES & PUNCTURE', '#ffd400', '#111111'],
  ['लॉन्ड्री', 'DRY CLEANERS', '#4aa3df', '#ffffff'], ['चश्मे', 'OPTICIANS', '#ffffff', '#1a237e'], ['सीमेंट', 'CEMENT & SAND', '#5d6d7e', '#ffffff'], ['इंटरनेट कैफे', 'PRINT & PHOTOCOPY', '#0d8a6a', '#ffffff'],
];
function signMap() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 896; const g = c.getContext('2d')!; g.textBaseline = 'middle'; g.textAlign = 'center';
  SIGNS.forEach(([hindi, english, back, ink], i) => {
    const x = (i % 4) * 512, y = Math.floor(i / 4) * 128; g.fillStyle = back; g.fillRect(x, y, 512, 128); g.fillStyle = ink; g.globalAlpha = 0.9; g.fillRect(x, y + 118, 512, 10); g.globalAlpha = 1;
    g.font = '700 60px "Kohinoor Devanagari", "Noto Sans Devanagari", sans-serif'; g.fillText(hindi, x + 256, y + 40, 470); g.font = '700 38px "Helvetica Neue", Arial, sans-serif'; g.fillText(english, x + 256, y + 92, 480);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

/** Draws every part above, and the parked vehicles. */
export function partsMaterial() {
  const signs = signMap(), m = daylit({ hazeDistance: 1050, roughness: 0.82 }), light = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    light(s, r); s.uniforms.citySigns = { value: signs };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 cityTrim; varying vec4 vTrim; varying vec3 vOwn; varying vec2 vSign; varying float vSeed;')
      .replace('#include <color_vertex>', `#include <color_vertex>
        vTrim = cityTrim; vColor.rgb = color.rgb; vOwn = vec3(1.0);
        #ifdef USE_INSTANCING_COLOR
          vOwn = instanceColor.rgb;
        #endif
        vSeed = 0.5;
        #ifdef USE_INSTANCING
          vSeed = fract(sin(dot(floor(instanceMatrix[3].xyz * 3.0), vec3(0.1313, 0.7171, 0.4171))) * 4375.85);
        #endif
        { float pick = floor(fract(vSeed * 91.7) * ${SIGNS.length}.0); vSign = vec2((mod(pick, 4.0) + uv.x) / 4.0, 1.0 - (floor(pick / 4.0) + 1.0 - uv.y) / 7.0); }`);
    // Washing differs from house to house: some pieces are simply not there.
    s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nif (cityTrim.a > 3.5 && cityTrim.a < 4.5 && cityTrim.r < 0.98 && fract(vSeed * 19.0 + cityTrim.r * 5.3) < 0.5) transformed = vec3(0.0, 0.5, 0.0);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vTrim; varying vec3 vOwn; varying vec2 vSign; varying float vSeed; uniform sampler2D citySigns;\nvec3 partCloth(float n) { float k = fract(n * 13.7); vec3 c = k < 0.22 ? vec3(0.62, 0.6, 0.55) : k < 0.38 ? vec3(0.30, 0.36, 0.42) : k < 0.52 ? vec3(0.16, 0.24, 0.36) : k < 0.64 ? vec3(0.42, 0.13, 0.10) : k < 0.76 ? vec3(0.48, 0.38, 0.20) : k < 0.88 ? vec3(0.17, 0.30, 0.22) : vec3(0.44, 0.27, 0.30); return c * (0.75 + 0.5 * fract(n * 51.3)); }')
      .replace('#include <map_fragment>', `{ int kind = int(vTrim.a + 0.5); vec3 own = vTrim.rgb;
        vec3 board = texture2D(citySigns, vSign).rgb;
        if (kind == 1) own *= vOwn;
        else if (kind == 2) { float curtain = step(0.55, fract(vSeed * 37.0)) * step(vTrim.b, 0.06); own = mix(own * (0.6 + 0.9 * fract(vSeed * 13.0)), partCloth(vSeed) * 0.35, curtain * 0.7);
          float lit = step(0.6, fract(vSeed * 57.0)) * smoothstep(0.35, 0.9, night); totalEmissiveRadiance += lit * mix(vec3(1.0, 0.64, 0.3), vec3(0.78, 0.9, 1.0), step(0.6, fract(vSeed * 23.0))) * (0.35 + 0.5 * fract(vSeed * 77.0)); }
        else if (kind == 3) { own = board * 0.85; totalEmissiveRadiance += board * smoothstep(0.35, 0.9, night) * step(0.3, fract(vSeed * 5.0)) * 0.8; }
        else if (kind == 4) own = partCloth(fract(vSeed * 3.0 + vTrim.r * 1.7)) * (0.6 + 0.4 * vTrim.r);
        else if (kind == 5) { own *= 0.25 + 0.35 * fract(vSeed * 9.0); totalEmissiveRadiance += vTrim.rgb * smoothstep(0.3, 0.9, night) * step(0.05, vTrim.r) * 1.1; }
        diffuseColor.rgb *= own; }`)
      .replace('float dayUp', 'if (vTrim.a > 1.5 && vTrim.a < 2.5) roughnessFactor = 0.16;\n        float dayUp');
  };
  m.customProgramCacheKey = () => 'city-parts';
  return m;
}
