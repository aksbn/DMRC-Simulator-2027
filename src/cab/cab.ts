import * as THREE from 'three';
import type { Sim } from '../sim/sim';
import { NOTCH_MAX, NOTCH_MIN, type Action } from '../controls';
import { SpeedScreen, TrainScreen } from './displays';

/** Driver's eye, relative to the cab group (rail level, front of train, facing -z). */
export const EYE = new THREE.Vector3(0, 2.55, 1.85);

const std = (color: string, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...o });

export class Cab {
  readonly group = new THREE.Group();
  /** Meshes that respond to a click; userData.action names the control. */
  readonly pickables: THREE.Object3D[] = [];
  readonly lever = new THREE.Group();
  private readonly speed = new SpeedScreen();
  private readonly info = new TrainScreen();
  private readonly lamps = new Map<Action, THREE.MeshStandardMaterial>();
  private readonly mushroom: THREE.Mesh;
  private drawn = -1;

  constructor() {
    const shell = std('#2b2e32'), trim = std('#16181a'), panel = std('#3a3e43'), pale = std('#83878b');
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, rx = 0, parent: THREE.Object3D = this.group) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      b.position.set(x, y, z); b.rotation.x = rx; parent.add(b); return b;
    };
    // Shell: sides, roof, back, and the frame around the windscreen.
    box(0.08, 2.9, 2.6, -1.52, 2.3, 1.3, pale); box(0.08, 2.9, 2.6, 1.52, 2.3, 1.3, pale);
    box(3.1, 0.08, 2.6, 0, 3.6, 1.3, pale); box(3.1, 2.9, 0.08, 0, 2.3, 2.6, shell);
    box(3.1, 1.15, 0.1, 0, 1.45, 0.05, shell);
    box(3.1, 0.3, 0.14, 0, 3.42, 0.08, trim);
    for (const s of [-1, 1]) { const p = box(0.13, 1.6, 0.16, s * 1.36, 2.7, 0.1, trim); p.rotation.z = s * 0.13; }
    const wiper = box(0.025, 0.95, 0.02, 0.88, 2.5, 0.03, trim); wiper.rotation.z = -0.22;

    // Desk: sloped instrument face and a flatter control shelf.
    box(3.0, 0.06, 0.42, 0, 2.03, 0.26, trim);
    box(3.0, 0.42, 0.06, 0, 1.86, 0.5, shell, -0.42);
    box(3.0, 0.06, 0.5, 0, 1.64, 0.78, shell, 0.16);
    box(3.0, 0.8, 0.06, 0, 1.2, 1.0, shell);

    const face = new THREE.Group(); face.position.set(0, 1.875, 0.535); face.rotation.x = -0.42; this.group.add(face);
    [[-0.29, this.speed], [0.29, this.info]].forEach(([x, s]) => {
      box(0.55, 0.38, 0.03, x as number, 0, 0, trim, 0, face);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.328), new THREE.MeshBasicMaterial({ map: (s as SpeedScreen).texture, toneMapped: false }));
      m.position.set(x as number, 0, 0.017); face.add(m);
    });

    const shelf = new THREE.Group(); shelf.position.set(0, 1.675, 0.8); shelf.rotation.x = 0.16; this.group.add(shelf);
    const button = (x: number, action: Action, color: string, label: string) => {
      const m = std(color, { emissive: color, emissiveIntensity: 0.15 });
      const b = box(0.055, 0.03, 0.055, x, 0.015, -0.05, m, 0, shelf);
      b.userData.action = action; this.pickables.push(b); this.lamps.set(action, m);
      const c = document.createElement('canvas'); c.width = 160; c.height = 80;
      const g = c.getContext('2d')!; g.fillStyle = '#d9dee2'; g.font = '600 25px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
      label.split('\n').forEach((t, i, a) => g.fillText(t, 80, 40 + (i - (a.length - 1) / 2) * 28));
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.05), new THREE.MeshBasicMaterial({ map: t, transparent: true }));
      p.position.set(x, 0.004, 0.022); p.rotation.x = -Math.PI / 2; shelf.add(p);
    };
    box(0.86, 0.006, 0.19, 0, 0, -0.02, panel, 0, shelf);
    button(-0.34, 'doors-left', '#27c265', 'OPEN\nLEFT');
    button(-0.2, 'doors-right', '#27c265', 'OPEN\nRIGHT');
    button(-0.06, 'doors-close', '#f0a020', 'CLOSE\nDOORS');
    button(0.08, 'lights', '#d8e2ea', 'HEAD\nLIGHT');
    button(0.22, 'horn', '#3f8fe0', 'HORN');
    button(0.36, 'reset', '#d8483c', 'RESET\nBRAKE');

    // Combined power/brake lever on the left.
    box(0.2, 0.02, 0.28, -0.72, 0.005, -0.02, panel, 0, shelf);
    this.lever.position.set(-0.72, -0.03, -0.02); shelf.add(this.lever);
    box(0.03, 0.17, 0.03, 0, 0.1, 0, std('#a9adb0', { metalness: 0.7, roughness: 0.35 }), 0, this.lever);
    const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.1, 6, 14), trim); grip.rotation.z = Math.PI / 2; grip.position.y = 0.2; this.lever.add(grip);
    for (const o of this.lever.children) { o.userData.lever = true; this.pickables.push(o); }

    this.mushroom = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.035, 24), std('#d11f1a'));
    this.mushroom.position.set(0.78, 0.055, -0.02); this.mushroom.userData.action = 'emergency' satisfies Action; shelf.add(this.mushroom); this.pickables.push(this.mushroom);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.05, 24), std('#e4b400')); collar.position.set(0.78, 0.02, -0.02); shelf.add(collar);

    const glow = new THREE.PointLight('#dfe9f5', 0.55, 3.2, 1.6); glow.position.set(0, 3.2, 1.5); this.group.add(glow);
  }

  update(sim: Sim, notch: number, lights: boolean) {
    // Forward is power, back is brake.
    const t = (notch - NOTCH_MIN) / (NOTCH_MAX - NOTCH_MIN);
    this.lever.rotation.x += (0.62 - 1.1 * t - this.lever.rotation.x) * 0.35;
    this.mushroom.position.y = sim.train.emergency ? 0.042 : 0.055;
    const glow = (a: Action, on: boolean) => { this.lamps.get(a)!.emissiveIntensity = on ? 1.6 : 0.12; };
    const side = sim.train.stopped && sim.doors.closed ? sim.platformSide : null;
    glow('doors-left', side === 'left'); glow('doors-right', side === 'right');
    glow('doors-close', sim.doors.state === 'open' && sim.dwell === 0 && !sim.finished);
    glow('lights', lights); glow('horn', false); glow('reset', sim.train.emergency);

    const frame = Math.floor(performance.now() / 66);
    if (frame !== this.drawn) { this.drawn = frame; this.speed.render(sim, notch); this.info.render(sim, notch); }
  }
}
