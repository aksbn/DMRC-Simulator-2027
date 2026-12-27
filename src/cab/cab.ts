import * as THREE from 'three';
import { NOTCH_MAX, NOTCH_MIN, type Action } from '../controls';
import { TRAIN } from '../route/yellowLine';
import { MODES, type CabSystems } from '../sim/cab-systems';
import type { Sim } from '../sim/sim';
import { SpeedScreen, TrainScreen } from './displays';
import { addGrain, box, F, Gauge, Plate, Push, Rotary, setCabLight, Static, tube, type P3 } from './parts';

/*
 * Driver's cab modelled on the Delhi Metro cab in DMRC's film "Know your metro train operator": light grey moulded
 * desk, black console with two screens and twin gauges, a strip of round buttons, the master controller with reverser
 * and key at the right hand, a radio keypad beyond it, and door panels on both pillars. Built entirely in code.
 * Legends that cannot be read in the film have been filled with the function that fits best.
 */

/** Driver's eye, relative to the cab group (rail level, front of train, facing -z). */
export const EYE = new THREE.Vector3(-0.12, 2.56, 1.9);

const WIDE = 1.54, BACK = 2.95, FLOOR = 1.1, ROOF = 3.55;
const lerp = THREE.MathUtils.lerp;

function shape(points: [number, number][], r: number): THREE.Shape {
  const s = new THREE.Shape(), n = points.length;
  points.forEach((p, i) => {
    const a = points[(i + n - 1) % n], b = points[(i + 1) % n];
    const toward = (q: [number, number]) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]), t = Math.min(0.5, r / l); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t] as const; };
    const u = toward(a), v = toward(b);
    if (i === 0) s.moveTo(...u); else s.lineTo(...u);
    s.quadraticCurveTo(p[0], p[1], ...v);
  });
  s.closePath();
  return s;
}

export class Cab {
  readonly group = new THREE.Group();
  /** Meshes that respond to a click or hover; userData has action or lever, and a label. */
  readonly pickables: THREE.Object3D[] = [];
  readonly lever = new THREE.Group();
  private readonly speed = new SpeedScreen();
  private readonly info = new TrainScreen();
  private readonly pushes = new Map<string, Push>();
  private readonly headlight: Rotary;
  private readonly mode: Rotary;
  private readonly reverser: Rotary;
  private readonly key: Rotary;
  private readonly cylinder: Gauge;
  private readonly reservoir: Gauge;
  private readonly wiper = new THREE.Group();
  private readonly ceilingLamp = new THREE.MeshStandardMaterial({ color: '#d5d8d6', emissive: '#f3f6ff', emissiveIntensity: 0, roughness: 0.5 });
  private readonly dome = new THREE.PointLight('#eef3ff', 0, 4.2, 1.5);
  private readonly deskLamp = new THREE.PointLight('#fff1d8', 0, 1.5, 1.7);
  private readonly radio: { g: CanvasRenderingContext2D; map: THREE.CanvasTexture };
  private radioText = '';
  private wipe = 0;
  private drawn = -1;
  private last = performance.now();

  constructor() {
    addGrain();
    const s = new Static();
    this.shell(s);
    this.desk(s);

    // Console: small auxiliary screen, train screen, cab-signal screen, then gauges and the mode selector. ---------
    const console_ = new Plate(1.5, 0.43, [-0.12, 1.901, 0.538], -0.606);
    this.group.add(console_); console_.screws(s);
    const screen = (x: number, map: THREE.Texture) => {
      s.add(F.black, box(0.545, 0.385, 0.02, 0.008), [x, 0, 0.008], 0, 0, 0, console_);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.328), new THREE.MeshBasicMaterial({ map, toneMapped: false })); m.position.set(x, 0, 0.0195); console_.add(m);
      for (const a of [-1, 1]) for (const b of [-1, 1]) s.add(F.steel, tube(0.005, 0.005, 0.003, 10), [x + a * 0.259, b * 0.179, 0.019], Math.PI / 2, 0, 0, console_);
    };
    screen(-0.29, this.info.texture); screen(0.27, this.speed.texture);
    s.add(F.black, box(0.145, 0.2, 0.016, 0.006), [-0.66, 0.06, 0.006], 0, 0, 0, console_);
    s.add(F.rubber, box(0.115, 0.15, 0.004), [-0.66, 0.06, 0.0145], 0, 0, 0, console_);
    this.cylinder = new Gauge(console_, 0.603, 0.108, 0.047, 6, 'BRAKE', [[0, 0.4, '#54a868'], [3.8, 6, '#d8382c']]);
    this.reservoir = new Gauge(console_, 0.603, -0.018, 0.047, 12, 'MAIN', [[0, 6.5, '#d8382c'], [8, 10, '#e8c22e']]);
    console_.fill(0.692, -0.118, 0.098, 0.112, '#d8dad6');
    this.mode = new Rotary(console_, 0.692, -0.128, { action: 'mode', label: 'Driving mode: RM, CM or ATO (O)' }, [-0.75, 0, 0.75], ['', '', ''], 0.017);
    ['RM', 'CM', 'ATO'].forEach((t, i) => console_.text(t, 0.692 + (i - 1) * 0.031, -0.086, 0.0115, '#16181a'));
    this.add(this.mode.meshes);

    // Button strip in front of the screens. ----------------------------------------------------------------------
    const strip = new Plate(0.86, 0.15, [-0.23, 1.697, 0.775], -1.17);
    this.group.add(strip); strip.screws(s);
    this.headlight = new Rotary(strip, -0.352, 0.008, { action: 'lights', label: 'Headlight: off, dim, bright (L)' }, [-0.8, 0, 0.8], ['OFF', 'DIM', 'BRT'], 0.018);
    this.add(this.headlight.meshes); strip.text('HEADLIGHT', -0.352, -0.0335, 0.0102);
    this.push(strip, -0.232, 0.012, 'vigilance', 'Vigilance: press when the alarm sounds (B)', '#f0b91d', { legend: 'VIGILANCE', mushroom: true, r: 0.0165 });
    this.push(strip, -0.118, 0.012, 'ato', 'ATO start (G)', '#21b39a', { legend: 'ATO\nSTART', gap: 0.017 });
    this.push(strip, -0.012, 0.012, 'parking', 'Parking brake (J)', '#e2362b', { legend: 'PARKING\nBRAKE', gap: 0.017 });
    this.push(strip, 0.094, 0.012, 'radio', 'Call the control centre (U)', '#e6e9e6', { legend: 'RADIO\nCALL', gap: 0.017 });
    this.push(strip, 0.2, 0.012, 'wiper', 'Wiper (I)', '#e6e9e6', { legend: 'WIPER' });
    this.push(strip, 0.306, 0.012, 'cab-light', 'Cab light (,)', '#e6e9e6', { legend: 'CAB\nLIGHT', gap: 0.017 });

    // Master controller, reverser and key at the right hand. -----------------------------------------------------
    const control = new Plate(0.36, 0.27, [0.44, 1.712, 0.8], -1.17, -0.1);
    this.group.add(control); control.screws(s);
    this.key = new Rotary(control, -0.118, -0.062, { action: 'key', label: 'Master key (K)' }, [0, Math.PI / 2], ['OFF', 'ON'], 0.0145, 'key');
    this.reverser = new Rotary(control, -0.095, 0.052, { action: 'reverser', label: 'Reverser: forward, neutral, reverse (F)' }, [-0.75, 0, 0.75], ['F', 'N', 'R'], 0.019, 'handle');
    this.add(this.key.meshes, this.reverser.meshes);
    this.controller(s, control);

    // Pillar panels, turned towards the driver. ------------------------------------------------------------------
    const upper = new Plate(0.34, 0.26, [1.1, 2.655, 0.46], 0.03, -0.66), lower = new Plate(0.34, 0.26, [1.1, 2.375, 0.46], -0.06, -0.66);
    const left = new Plate(0.34, 0.26, [-1.27, 2.05, 0.6], -0.16, 0.68);
    for (const p of [upper, lower, left]) { this.group.add(p); p.screws(s); p.outline(0, 0, p.w - 0.034, p.h - 0.034); s.add(F.wall, box(p.w + 0.05, p.h + 0.03, 0.05, 0.016), [0, 0, -0.026], 0, 0, 0, p); }
    // The housing behind the right-hand panels runs from desk to roof.
    s.add(F.wall, box(0.42, 1.55, 0.3, 0.05), [1.19, 2.78, 0.31], 0, -0.66); s.add(F.wall, box(0.4, 0.5, 0.3, 0.05), [-1.37, 1.98, 0.43], -0.1, 0.68);
    s.add(F.panel, box(0.3, 0.2, 0.012, 0.006), [1.085, 2.93, 0.445], 0.05, -0.66);
    for (let i = 0; i < 7; i++) s.add(F.rubber, box(0.16, 0.006, 0.004), [1.08, 2.88 + i * 0.016, 0.452], 0.05, -0.66);
    this.push(upper, -0.085, 0.052, 'emergency', 'Emergency brake (Space)', '#d3201a', { mushroom: true, r: 0.024 });
    s.add(F.steel, new THREE.TorusGeometry(0.047, 0.004, 10, 36, Math.PI * 1.45), [-0.085, 0.052, 0.014], 0, 0, -2.3, upper);
    upper.text('EMERGENCY', -0.085, -0.004, 0.0105);
    this.push(upper, 0.078, 0.052, 'horn', 'Horn: hold to sound (H)', '#f0b91d', { mushroom: true, r: 0.022 });
    upper.text('HORN', 0.078, 0.002, 0.0105);
    this.push(upper, -0.092, -0.05, 'reset', 'Reset the emergency brake (R)', '#e2362b', { legend: 'BRAKE\nRESET', gap: 0.016 });
    this.push(upper, 0, -0.05, 'flasher', 'Flasher light (Z)', '#f2a21b', { legend: 'FLASHER\nLIGHT', gap: 0.016 });
    this.push(upper, 0.092, -0.05, 'console-light', 'Console light (.)', '#e6e9e6', { legend: 'CONSOLE\nLIGHT', gap: 0.016 });
    const doors = (p: Plate, side: 'left' | 'right', k: 1 | -1) => {
      const S = side.toUpperCase(), key = side === 'left' ? 'Q' : 'E';
      this.push(p, 0.09 * k, -0.045, `doors-${side}`, `Open the ${side} doors (${key})`, '#f2a21b', { legend: `DOOR OPEN\n${S}`, gap: 0.016 }, `open-${side}`);
      this.push(p, 0, -0.045, 'doors-close', `Close the ${side} doors (C)`, '#e6e9e6', { legend: `DOOR CLOSE\n${S}`, gap: 0.016 }, `close-${side}`);
      this.push(p, 0.09 * k, 0.062, 'doors-close', 'Lamp: all doors closed', '#2563ff', { legend: 'ALL DOORS\nCLOSED', gap: 0.016, lamp: true }, `closed-${side}`);
      this.push(p, 0, 0.062, 'announce', 'Door closing announcement (Y)', '#e6e9e6', { legend: 'DOOR CLOSE\nANNOUNCE', gap: 0.016 }, `announce-${side}`);
    };
    doors(lower, 'right', 1); doors(left, 'left', -1);
    this.push(lower, -0.1, 0.01, 'dim', 'Dim the headlight', '#e6e9e6', { legend: 'DIM LIGHT', r: 0.011 });

    this.radio = this.radioSet(s);
    this.furniture(s);
    s.attach(this.group);
    this.dome.position.set(0, 3.25, 1.5); this.deskLamp.position.set(-0.1, 2.18, 1.02); this.group.add(this.dome, this.deskLamp);
  }

  private add(...lists: THREE.Object3D[][]) { for (const l of lists) this.pickables.push(...l); }

  private push(plate: Plate, x: number, y: number, action: Action, label: string, colour: string, o: ConstructorParameters<typeof Push>[5] = {}, name: string = action) {
    const p = new Push(plate, x, y, { action, label }, colour, o);
    this.pushes.set(name, p); this.add(p.meshes);
  }

  /** Walls, roof, windscreen and pillars. */
  private shell(s: Static) {
    const depth = BACK - 0.1, mid = (BACK + 0.1) / 2, tall = ROOF - FLOOR, high = (ROOF + FLOOR) / 2;
    // Front: moulded surround with a wide windscreen, narrower at the top.
    const front = shape([[-WIDE, FLOOR], [WIDE, FLOOR], [WIDE, ROOF], [-WIDE, ROOF]], 0.02);
    const glass: [number, number][] = [[-1.4, 2.1], [1.26, 2.1], [1.17, 3.24], [-1.26, 3.24]];
    front.holes.push(shape(glass, 0.09));
    s.add(F.wall, new THREE.ExtrudeGeometry(front, { depth: 0.13, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 3, curveSegments: 10 }), [0, 0, 0.05]);
    const grow = (d: number) => glass.map(([x, y]) => [x + Math.sign(x) * d, y + (y > 2.6 ? d : -d)] as [number, number]);
    const seal = shape(grow(0.006), 0.095); seal.holes.push(shape(grow(-0.022), 0.08));
    s.add(F.rubber, new THREE.ExtrudeGeometry(seal, { depth: 0.05, bevelEnabled: false, curveSegments: 10 }), [0, 0, 0.02]);
    // Sun visor and header.
    s.add(F.ceiling, box(2.5, 0.24, 0.3, 0.05), [0, 3.4, 0.3], 0.2); s.add(F.black, box(1.05, 0.012, 0.2, 0.005), [-0.35, 3.245, 0.36], 0.3);
    // Side walls with a window in the cab door.
    for (const side of [-1, 1]) {
      const w = shape([[0.1, FLOOR], [BACK, FLOOR], [BACK, ROOF], [0.1, ROOF]], 0.01);
      w.holes.push(shape([[1.02, 2.18], [1.72, 2.18], [1.72, 3.06], [1.02, 3.06]], 0.09));
      s.add(F.door, new THREE.ExtrudeGeometry(w, { depth: 0.05, bevelEnabled: false }), [side * WIDE + 0.025, 0, 0], 0, -Math.PI / 2);
      const trim = shape([[1.0, 2.16], [1.74, 2.16], [1.74, 3.08], [1.0, 3.08]], 0.1); trim.holes.push(shape([[1.035, 2.195], [1.705, 2.195], [1.705, 3.045], [1.035, 3.045]], 0.08));
      s.add(F.rubber, new THREE.ExtrudeGeometry(trim, { depth: 0.075, bevelEnabled: false }), [side * WIDE + 0.0375, 0, 0], 0, -Math.PI / 2);
      s.add(F.steel, box(0.03, 0.15, 0.022, 0.009), [side * (WIDE - 0.055), 1.98, 1.66]);
      for (const z of [0.93, 1.81]) s.add(F.dark, box(0.012, tall - 0.2, 0.012), [side * (WIDE - 0.028), high, z]);
      // Moulded pillar beside the windscreen.
      s.add(F.wall, new THREE.ExtrudeGeometry(shape([[0, 0], [0.2, 0], [0.17, 0.3], [0.08, 0.5], [0, 0.5]], 0.05), { depth: ROOF - 1.7, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.01, bevelSegments: 3 }),
        side > 0 ? [WIDE, 1.7, 0.12] : [-WIDE, ROOF, 0.12], side > 0 ? -Math.PI / 2 : Math.PI / 2, side > 0 ? 0 : 0, side > 0 ? Math.PI : 0);
    }
    s.add(F.ceiling, box(WIDE * 2, 0.05, depth), [0, ROOF, mid]); s.add(F.floor, box(WIDE * 2, 0.05, depth), [0, FLOOR, mid]);
    s.add(F.wall, box(WIDE * 2, tall, 0.05), [0, high, BACK]);
    s.add(F.door, box(0.74, 1.98, 0.03, 0.02), [0.42, FLOOR + 1.0, BACK - 0.035]); s.add(F.rubber, box(0.42, 0.62, 0.012, 0.03), [0.42, 2.6, BACK - 0.055]); s.add(F.steel, box(0.02, 0.13, 0.04, 0.008), [0.14, 2.06, BACK - 0.07]);
    const lamp = new THREE.Mesh(box(0.9, 0.025, 0.16, 0.01), this.ceilingLamp); lamp.position.set(0, ROOF - 0.035, 1.35); this.group.add(lamp);

    // Wiper parked upright at the right of the screen, as in the film.
    const arm = (m: THREE.Material, g: THREE.BufferGeometry, p: P3, rz = 0) => { const o = new THREE.Mesh(g, m); o.position.set(...p); o.rotation.z = rz; this.wiper.add(o); };
    arm(F.black, box(0.018, 0.62, 0.012, 0.004), [0.012, 0.3, 0]); arm(F.rubber, box(0.012, 0.82, 0.02, 0.004), [0, 0.56, -0.016]); arm(F.black, tube(0.03, 0.034, 0.04), [0, 0, 0]);
    this.wiper.children[2].rotation.x = Math.PI / 2; this.wiper.position.set(0.8, 2.11, 0.015); this.group.add(this.wiper);
  }

  /** One-piece desk: a wraparound top, a sloped console hood and kick panels. */
  private desk(s: Static) {
    const top = shape([[-1.5, 0.14], [1.5, 0.14], [1.5, 1.62], [1.12, 1.56], [0.8, 1.12], [0.66, 0.965], [-0.7, 0.93], [-0.98, 1.06], [-1.18, 1.32], [-1.5, 1.36]], 0.16);
    s.add(F.desk, new THREE.ExtrudeGeometry(top, { depth: 0.055, bevelEnabled: true, bevelSize: 0.028, bevelThickness: 0.026, bevelSegments: 5, curveSegments: 14 }), [0, 1.655, 0], Math.PI / 2);
    // Hood: side profile (depth, height) carried across the cab.
    const hood = shape([[0.12, 1.62], [0.66, 1.62], [0.645, 1.688], [0.375, 2.078], [0.32, 2.1], [0.12, 2.085]], 0.022);
    s.add(F.desk, new THREE.ExtrudeGeometry(hood, { depth: 1.92, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.05, bevelSegments: 5 }), [0.92, 0, 0], 0, -Math.PI / 2);
    // Lower shoulders either side of it, sweeping down to the pillars.
    for (const [x, w] of [[1.22, 0.62], [-1.24, 0.6]]) s.add(F.desk, new THREE.ExtrudeGeometry(shape([[0.12, 1.62], [0.78, 1.62], [0.72, 1.72], [0.42, 1.98], [0.12, 2.07]], 0.06), { depth: w, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.03, bevelSegments: 4 }), [x + w / 2, 0, 0], 0, -Math.PI / 2);
    s.add(F.desk, box(0.94, 0.05, 0.2, 0.022), [-0.23, 1.66, 0.78], 0.4); s.add(F.desk, box(0.42, 0.05, 0.32, 0.024), [0.44, 1.668, 0.81], 0.4, -0.1);
    s.add(F.wall, box(2.9, 0.52, 0.05), [0, 1.37, 0.62]); s.add(F.wall, box(0.05, 0.5, 0.75), [-1.0, 1.37, 0.98]); s.add(F.wall, box(0.05, 0.5, 1.0), [0.95, 1.37, 1.1]);
    s.add(F.black, box(0.6, 0.02, 0.34, 0.006), [-0.1, 1.24, 0.86], 0.5); // foot rest
  }

  private controller(s: Static, plate: Plate) {
    const x = 0.075, reach = 0.135;
    // Slot and engraved notches, placed where the lever really points.
    plate.fill(x, 0, 0.018, 0.2, '#050606');
    for (let n = NOTCH_MIN; n <= NOTCH_MAX; n++) {
      const y = -Math.sin(this.leverAngle(n)) * reach * 0.8; plate.line(x + 0.016, y, x + (n === 0 ? 0.034 : 0.026), y);
      if (n === 0 || n === NOTCH_MAX || n === NOTCH_MIN) plate.text(n === 0 ? 'N' : n > 0 ? 'P4' : 'B7', x + 0.047, y, 0.0105);
    }
    plate.text('POWER', x + 0.0, 0.112, 0.0085); plate.text('BRAKE', x, -0.112, 0.0085);
    this.lever.position.set(x, 0, -0.03); plate.add(this.lever);
    const part = (g: THREE.BufferGeometry, m: THREE.Material, z: number) => { const o = new THREE.Mesh(g, m); o.position.z = z; this.lever.add(o); o.userData = { lever: true, label: 'Master controller: drag, or W and S' }; this.pickables.push(o); return o; };
    part(tube(0.0068, 0.0085, reach), F.steel, reach / 2 + 0.012).rotation.x = Math.PI / 2;
    part(new THREE.SphereGeometry(0.0225, 28, 18), F.black, reach + 0.026);
    // A generous invisible handle, so the lever is easy to grab.
    const grab = part(box(0.075, 0.075, 0.16), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }), reach * 0.75); grab.renderOrder = 5;
    s.add(F.rubber, box(0.026, 0.205, 0.006, 0.002), [x, 0, -0.004], 0, 0, 0, plate);
  }

  /** Power pushes the knob away from the driver. */
  private leverAngle(n: number) { return lerp(0.72, -0.6, (n - NOTCH_MIN) / (NOTCH_MAX - NOTCH_MIN)); }

  private radioSet(s: Static) {
    // Keypad beside the console, with the coloured keys seen in the film.
    const pad = new Plate(0.2, 0.25, [1.07, 1.874, 0.598], -0.857, 0); this.group.add(pad); pad.screws(s); pad.text('TRAIN RADIO', -0.02, 0.098, 0.011);
    const colours = [F.red, F.green, F.yellow, F.yellow];
    const keys: THREE.Mesh[] = [];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { const k = new THREE.Mesh(box(0.028, 0.028, 0.01, 0.004), colours[r]); k.position.set(-0.054 + c * 0.036, 0.062 - r * 0.038, 0.006); pad.add(k); keys.push(k); }
    // Radio head on the sill with a live display, and the microphone on its coiled lead.
    const head = new THREE.Group(); head.position.set(0.7, 2.145, 0.36); head.rotation.set(-0.35, -0.3, 0, 'YXZ'); this.group.add(head);
    s.add(F.black, box(0.27, 0.085, 0.06, 0.012), [0, 0, 0], 0, 0, 0, head);
    const c = document.createElement('canvas'); c.width = 512; c.height = 176; const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const lcd = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.0585), new THREE.MeshBasicMaterial({ map, toneMapped: false })); lcd.position.set(-0.038, 0, 0.0315); head.add(lcd); keys.push(lcd);
    for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) s.add(F.dark, box(0.015, 0.013, 0.006, 0.003), [0.072 + k * 0.02, 0.022 - r * 0.021, 0.031], 0, 0, 0, head);
    for (const k of keys) { k.userData = { action: 'radio', label: 'Call the control centre (U)' }; this.pickables.push(k); }
    const coil: THREE.Vector3[] = [], a = new THREE.Vector3(0.84, 2.12, 0.38), b = new THREE.Vector3(0.84, 1.74, 0.74);
    for (let i = 0; i <= 260; i++) { const t = i / 260, w = t * Math.PI * 2 * 24, p = a.clone().lerp(b, t); p.x -= Math.sin(Math.PI * t) * 0.045; coil.push(new THREE.Vector3(p.x + Math.cos(w) * 0.0095, p.y + Math.sin(w) * 0.0075, p.z + Math.sin(w) * 0.006)); }
    s.add(F.black, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coil), 520, 0.0026, 5), [0, 0, 0]);
    // Passenger-address handset and hand radio at the left.
    const phone = new THREE.Group(); phone.position.set(-1.12, 1.72, 0.86); phone.rotation.set(0, 0.5, 0); this.group.add(phone);
    const piece = (m: THREE.Material, g: THREE.BufferGeometry, p: P3, rx = 0) => { const o = new THREE.Mesh(g, m); o.position.set(...p); o.rotation.x = rx; o.userData = { action: 'announce', label: 'Handset: door closing announcement (Y)' }; phone.add(o); this.pickables.push(o); };
    piece(F.black, box(0.085, 0.03, 0.2, 0.01), [0, 0, 0]); piece(F.dark, box(0.036, 0.026, 0.19, 0.012), [0, 0.045, 0]); piece(F.dark, box(0.046, 0.034, 0.045, 0.012), [0, 0.032, 0.08]); piece(F.dark, box(0.046, 0.034, 0.045, 0.012), [0, 0.032, -0.08]);
    s.add(F.black, box(0.055, 0.13, 0.034, 0.008), [-0.97, 1.79, 0.7], -0.15, 0.3); s.add(F.black, tube(0.005, 0.007, 0.13, 10), [-0.985, 1.915, 0.68], -0.15); s.add(F.dark, box(0.034, 0.03, 0.003), [-0.963, 1.8, 0.722], -0.15, 0.3);
    return { g: c.getContext('2d')!, map };
  }

  private furniture(s: Static) {
    // Clipboard on the left pillar.
    s.add(F.paper, box(0.23, 0.32, 0.006), [-1.4, 2.74, 0.75], 0, 1.1); s.add(F.steel, box(0.09, 0.022, 0.014, 0.004), [-1.39, 2.892, 0.755], 0, 1.1);
    // Driver's seat, behind and below the eye.
    s.add(F.cloth, box(0.5, 0.11, 0.48, 0.05), [-0.12, 1.62, 1.98]); s.add(F.cloth, box(0.48, 0.66, 0.12, 0.05), [-0.12, 2.02, 2.27], 0.12); s.add(F.dark, tube(0.05, 0.07, 0.42), [-0.12, 1.36, 2.0]);
    for (const x of [-0.4, 0.16]) s.add(F.black, box(0.055, 0.04, 0.34, 0.016), [x, 1.86, 1.98]);
    // Fire extinguisher and first-aid box on the back wall.
    s.add(F.red, tube(0.07, 0.07, 0.4), [-1.2, 1.5, BACK - 0.13]); s.add(F.red, new THREE.SphereGeometry(0.07, 20, 10, 0, 7, 0, Math.PI / 2), [-1.2, 1.7, BACK - 0.13]); s.add(F.black, box(0.05, 0.06, 0.05, 0.01), [-1.2, 1.79, BACK - 0.13]);
    s.add(F.green, box(0.32, 0.24, 0.13, 0.014), [-0.75, 2.2, BACK - 0.09]); s.add(F.white, box(0.028, 0.11, 0.004), [-0.75, 2.2, BACK - 0.157]); s.add(F.white, box(0.11, 0.028, 0.004), [-0.75, 2.2, BACK - 0.157]);
  }

  /** Shows a control being used, for clicks and key presses alike. */
  press(action: Action) { for (const p of this.pushes.values()) if (p.info.action === action) p.press(); }

  setRadio(text: string) {
    if (text === this.radioText) return;
    this.radioText = text;
    const { g, map } = this.radio;
    g.fillStyle = '#a9c46a'; g.fillRect(0, 0, 512, 176); g.fillStyle = '#17210d'; g.textBaseline = 'top'; g.font = '600 40px "Helvetica Neue", Arial, sans-serif';
    let line = '', y = 14;
    for (const word of text.split(' ')) { const next = line ? `${line} ${word}` : word; if (g.measureText(next).width > 482) { g.fillText(line, 15, y); y += 48; line = word; } else line = next; }
    g.fillText(line, 15, y); map.needsUpdate = true;
  }

  /** `day` is 0 in the tunnel and 1 in the open; `held` names a control being held down. */
  update(sim: Sim, notch: number, sys: CabSystems, day: number, held: Action | null = null) {
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
    const on = sys.key, blink = now % 700 < 350;
    const light = (name: string, lit: boolean) => { this.pushes.get(name)!.lit = on && lit; };
    const ready = sim.train.stopped && sim.doors.closed ? sim.platformSide : null, canClose = sim.doors.state === 'open' && sim.dwell === 0 && !sim.finished;
    for (const side of ['left', 'right'] as const) {
      light(`open-${side}`, ready === side); light(`close-${side}`, canClose && sim.doors.side === side && blink); light(`closed-${side}`, sim.doors.closed);
      light(`announce-${side}`, false);
    }
    light('ato', sys.atoRunning || (sys.atoBlocked === null && blink)); light('parking', sys.parking); light('vigilance', sys.vigilance === 'alert' && now % 300 < 170);
    light('wiper', sys.wiper); light('cab-light', sys.cabLight); light('console-light', sys.consoleLight); light('flasher', sys.flasher && blink); light('dim', sys.headlight === 1);
    light('reset', sim.train.emergency && blink); light('emergency', sim.train.emergency); light('horn', false); light('radio', false);
    for (const p of this.pushes.values()) p.update(dt, held === p.info.action || (p.info.action === 'emergency' && sim.train.emergency));

    this.headlight.update(dt, sys.headlight); this.mode.update(dt, MODES.indexOf(sys.mode)); this.reverser.update(dt, ['F', 'N', 'R'].indexOf(sim.train.reverser)); this.key.update(dt, on ? 1 : 0);
    this.lever.rotation.x += (this.leverAngle(notch) - this.lever.rotation.x) * Math.min(1, dt * 16);
    this.cylinder.update(dt, (3.6 * Math.max(sim.train.brake, sys.parking ? 0.9 : 0)) / TRAIN.emergencyBrake * 1.25); this.reservoir.update(dt, 8.7 + 0.5 * Math.sin(now / 21000));

    this.wipe = sys.wiper && on ? this.wipe + dt * 2.6 : this.wipe % (Math.PI * 2) > 0.05 ? Math.min(Math.ceil(this.wipe / (Math.PI * 2)) * Math.PI * 2, this.wipe + dt * 2.6) : 0;
    this.wiper.rotation.z = (0.5 - 0.5 * Math.cos(this.wipe)) * 1.38;

    // Interior light: daylight through the glass, the ceiling lamp and the console lamp.
    const ceiling = sys.cabLight && on ? 1 : 0;
    this.ceilingLamp.emissiveIntensity += (ceiling * 1.6 - this.ceilingLamp.emissiveIntensity) * Math.min(1, dt * 12);
    this.dome.intensity = this.ceilingLamp.emissiveIntensity * 1.5;
    this.deskLamp.intensity = sys.consoleLight && on ? 0.16 + 0.1 * day : 0;
    setCabLight(lerp(0.3, 0.66, day));

    const frame = Math.floor(now / 66);
    if (frame !== this.drawn) { this.drawn = frame; this.speed.render(sim, notch, sys); this.info.render(sim, notch, sys); }
  }
}
