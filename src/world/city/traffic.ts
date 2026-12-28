import * as THREE from 'three';
import { lightAt, RoadTraffic, TICK, type Vehicle } from '../../sim/road-traffic';
import { VEHICLES, type VehicleName } from '../../sim/vehicle-kinds';
import { climate } from '../daylight';
import { GlowPoints, Pools } from '../glows';
import { rush } from '../passengers';
import { emptyFrame, frameAt, KERB_Y, MEDIAN, PAINT_Y, random, ROAD_HALF, ROAD_Y } from './frames';
import { SIGNAL_FACE, SIGNAL_HEADS } from './signal';
import { roadPlan, streets } from './streets';
import { lampOf, vehicle, vehicleMaterials } from './vehicles';

/** Where the camera is and looks, in the plane of the ground, and the time of day in seconds. */
export interface Lookout { x: number; z: number; dx: number; dz: number; clock: number }
/** Metres of road kept alive behind and ahead of the train, and how near a vehicle must be to be drawn in full. */
const BEHIND = 380, AHEAD = 650, FINE = 58, ROOM = 90;
const PAINT = ['#d9dad6', '#d9dad6', '#eceae3', '#a7abab', '#8c9091', '#4a4f52', '#1d1f21', '#6f1f1d', '#8b2a22', '#27405f', '#3f5f7d', '#6d5a42'].map((c) => new THREE.Color(c));
const BUS = ['#a3231d', '#a3231d', '#2f7a3a', '#1f5fa8'].map((c) => new THREE.Color(c)), CART = ['#a3231d', '#1f5fa8', '#2f7a3a', '#c08a1a'].map((c) => new THREE.Color(c));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Many of one model, each with its own place, paint, wheels and lamps. */
class Fleet {
  readonly meshes: THREE.InstancedMesh[]; count = 0; private readonly drive: THREE.InstancedBufferAttribute;
  constructor(name: VehicleName, fine: boolean, readonly room: number) {
    const m = vehicleMaterials(), v = vehicle(name, fine ? 'fine' : 'far'); this.drive = new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4).setUsage(THREE.DynamicDrawUsage); let shared: THREE.InstancedMesh | undefined;
    this.meshes = ([[v.solid, m.solid], [v.clear, m.clear]] as const).flatMap(([g, k]) => { if (!g) return []; g.setAttribute('drive', this.drive); const mesh = new THREE.InstancedMesh(g, k, room); mesh.frustumCulled = false; mesh.visible = false; if (!fine) { mesh.userData.noShadow = true; mesh.receiveShadow = true; } mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); if (shared) { mesh.instanceMatrix = shared.instanceMatrix; mesh.instanceColor = shared.instanceColor; mesh.renderOrder = 1; } else { mesh.setColorAt(0, PAINT[0]); mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage); shared = mesh; } return [mesh]; });
  }
  add(matrix: THREE.Matrix4, paint: THREE.Color, dist: number, steer: number, lamps: number, seed: number) { if (this.count >= this.room) return; const i = this.count++; this.meshes[0].setMatrixAt(i, matrix); this.meshes[0].setColorAt(i, paint); this.drive.setXYZW(i, dist, steer, lamps, seed); }
  end() { for (const m of this.meshes) { m.count = this.count; m.visible = this.count > 0; } if (this.count) { this.meshes[0].instanceMatrix.needsUpdate = true; this.meshes[0].instanceColor!.needsUpdate = true; this.drive.needsUpdate = true; } }
}

/** The vehicles on the road below the line, and its signals. */
export class Traffic {
  private readonly near: Record<string, Fleet> = {}; private readonly far: Record<string, Fleet> = {};
  private readonly shadows: THREE.InstancedMesh; private readonly lamps: THREE.InstancedMesh;
  private readonly glow = new GlowPoints(1400); private readonly beams = new Pools(300, '#ffe6b8', 0.15);
  private readonly roads: (RoadTraffic | undefined)[] = streets.map(() => undefined);
  private readonly o = new THREE.Object3D(); private readonly f = emptyFrame(); private readonly tint = new THREE.Color();
  private eye: Lookout = { x: 0, z: 0, dx: 0, dz: 1, clock: 36000 }; private owed = 0; /** How level the camera looks: 1 along the ground, 0 straight down. */ private level = 1;

  constructor(group: THREE.Group, shadow: { geometry: THREE.BufferGeometry; material: THREE.Material }) {
    for (const n of VEHICLES) { this.near[n] = new Fleet(n, true, 40); this.far[n] = new Fleet(n, false, ROOM); group.add(...this.near[n].meshes, ...this.far[n].meshes); }
    this.shadows = new THREE.InstancedMesh(shadow.geometry, shadow.material, 420); this.shadows.frustumCulled = false; this.shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.lamps = new THREE.InstancedMesh(new THREE.CircleGeometry(0.13, 14), new THREE.MeshBasicMaterial({ toneMapped: false }), 80); this.lamps.frustumCulled = false; this.lamps.setColorAt(0, this.tint);
    group.add(this.shadows, this.lamps, this.glow.points, this.beams.mesh);
  }
  /** Near enough, and in front of the camera, for someone to notice a vehicle come or go. */
  private readonly seen = (x: number, z: number) => { const { eye } = this, dx = x - eye.x, dz = z - eye.z, d = Math.hypot(dx, dz); return d < 70 || (d < 300 && (dx * eye.dx + dz * eye.dz) / d > 0.35); };

  /** `built` says whether the street around a chainage has been put up yet. */
  update(s: number, dt: number, visible: boolean, built: (c: number) => boolean, eye?: Lookout) {
    if (eye) { this.eye = eye; this.level = Math.hypot(eye.dx, eye.dz); } if (!visible) return; this.owed = Math.min(0.3, this.owed + dt); const steps = Math.floor(this.owed / TICK); this.owed -= steps * TICK;
    const night = climate.night.value, after = night > 0.25 || climate.fog.value > 0.4 || climate.rain.value > 0.5, t = this.owed / TICK;
    this.shadows.count = 0; let lit = 0; for (const n of VEHICLES) this.near[n].count = this.far[n].count = 0; this.glow.begin(); this.beams.begin();
    streets.forEach((street, i) => {
      if (s < street.from - AHEAD || s > street.to + BEHIND) { this.roads[i] = undefined; return; }
      const road = (this.roads[i] ??= new RoadTraffic(street, roadPlan, random(8800 + i * 977 + Math.floor(s)), this.seen)), hour = this.eye.clock / 3600; road.busy = Math.max(hour > 23 || hour < 5.5 ? 0.02 : 0.34, rush(this.eye.clock)); road.lorries = hour > 22.5 || hour < 7;
      road.look(s, BEHIND, AHEAD); for (let k = 0; k < steps; k++) road.step();
      for (const v of road.vehicles) if (built(v.way * (v.mouth?.u ?? v.u))) this.vehicle(v, t, after);
      for (const way of [1, -1] as const) for (const x of street.signals[way]) { const c = way * x.stop; if (c < s - BEHIND || c > s + AHEAD || lit > 76 || !built(c)) continue; lit = this.signal(x, way, lightAt(x, road.time).light, lit); }
    });
    for (const n of VEHICLES) { this.near[n].end(); this.far[n].end(); } this.shadows.instanceMatrix.needsUpdate = true; this.lamps.count = lit; this.lamps.visible = lit > 0; if (lit) { this.lamps.instanceMatrix.needsUpdate = true; this.lamps.instanceColor!.needsUpdate = true; }
    this.glow.end(Math.max(0.35, night, 0.6 * climate.fog.value)); this.beams.end(night);
  }

  private vehicle(v: Vehicle, t: number, after: boolean) {
    const { o, eye } = this, x = v.px + (v.x - v.px) * t, z = v.pz + (v.z - v.pz) * t, yaw = v.pyaw + wrap(v.yaw - v.pyaw) * t, away = Math.hypot(x - eye.x, z - eye.z); if (away > 32 && this.level > 0.6 && ((x - eye.x) * eye.dx + (z - eye.z) * eye.dz) / away < 0.42 * this.level) return; const { length, width } = v.kind, blinking = v.blink && (performance.now() + v.seed * 700) % 740 < 390;
    const lamps = (after ? 1 : 0) + (v.brake && v.name !== 'rickshaw' ? 2 : 0) + (blinking ? (v.blink > 0 ? 4 : 8) : 0), paint = v.name === 'bus' ? BUS[Math.floor(v.paint * 4)] : v.name === 'erickshaw' ? CART[Math.floor(v.paint * 4)] : PAINT[Math.floor(v.paint * PAINT.length)];
    o.position.set(x, ROAD_Y + 0.009, z); o.rotation.y = yaw; o.scale.setScalar(1); o.updateMatrix(); (away < FINE ? this.near : this.far)[v.name].add(o.matrix, paint, v.dist, -v.steer, lamps, v.seed);
    if (this.shadows.count < 420) { o.position.y = PAINT_Y + 0.006; o.scale.set(width * 1.12, 1, length * 1.04); o.updateMatrix(); this.shadows.setMatrixAt(this.shadows.count++, o.matrix); }
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), half = length / 2, lamp = lampOf(v.name), at = (along: number, side: number, y: number, r: number, g: number, b: number, size: number) => this.glow.add(x + fx * along - fz * side, y, z + fz * along + fx * side, r, g, b, size);
    if (after && v.name !== 'rickshaw') for (const w of lamp.x ? [-lamp.x, lamp.x] : [0]) { at(half, w, lamp.y, 1, 0.93, 0.78, 0.62); at(-half - 0.05, w, lamp.y + 0.05, 1, 0.1, 0.05, v.brake ? 0.62 : 0.36); }
    else if (v.brake && away < 220 && v.name !== 'rickshaw') for (const w of lamp.x ? [-lamp.x, lamp.x] : [0]) at(-half - 0.05, w, lamp.y + 0.05, 1, 0.08, 0.04, 0.24);
    if (blinking && away < 220) for (const e of [half, -half - 0.05]) at(e, (v.blink > 0 ? -1 : 1) * (lamp.x || 0.2), lamp.y, 1, 0.5, 0.05, 0.3);
    if (after) this.beams.add(x + fx * (half + 4.2), 0.05, z + fz * (half + 4.2), yaw, v.kind.width < 1 ? 1.7 : 3.1, 9);
  }

  /** The lit lamp on both heads of one signal. */
  private signal(x: { stop: number }, way: 1 | -1, light: 'green' | 'amber' | 'red', n: number) {
    const { o, f, tint } = this, side = -way, c = way * x.stop + way * 1.2, r = MEDIAN + side * (ROAD_HALF + 0.5); frameAt(c, f); const yaw = Math.atan2(-f.sin, -f.cos) + (side < 0 ? 0 : Math.PI), k = Math.cos(yaw), w = Math.sin(yaw), drop = light === 'red' ? 0 : light === 'amber' ? 0.32 : 0.64;
    if (light === 'red') tint.setRGB(2.6, 0.1, 0.06); else if (light === 'amber') tint.setRGB(2.5, 1.0, 0.06); else tint.setRGB(0.1, 2.3, 0.75);
    for (const [ax, y] of SIGNAL_HEADS) { const lx = ax, lz = SIGNAL_FACE + 0.012; o.position.set(f.x - f.cos * r + lx * k + lz * w, KERB_Y + y - drop, f.z + f.sin * r - lx * w + lz * k); o.rotation.y = yaw; o.scale.setScalar(1); o.updateMatrix(); this.lamps.setMatrixAt(n, o.matrix); this.lamps.setColorAt(n++, tint); this.glow.add(o.position.x + 0.05 * w, o.position.y, o.position.z + 0.05 * k, Math.min(1, tint.r), Math.min(1, tint.g), Math.min(1, tint.b), 0.75); }
    return n;
  }
}
