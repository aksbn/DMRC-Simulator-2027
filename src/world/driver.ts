import * as THREE from 'three';
import { NOTCH_MAX, NOTCH_MIN } from '../controls';
import { DriverMoves, type Duty, type Gesture } from '../sim/driver-moves';
import { type Body, loadOperator, mix, reach, type Reach } from './operator';
import { CAB_PLACE } from './train';

/*
 * The train operator, seen through the front windows from the outside cameras. From the cabin the player is the driver,
 * so he is not drawn there. He faces +z in his own frame, with his left hand towards +x and his feet at zero.
 */
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);
const smooth = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);

interface Pose { L?: Reach; R?: Reach; /** Turn of the head: left, down, and over to his left. */ yaw?: number; pitch?: number; roll?: number; /** Turn of the chest. */ twist?: number }
/** Each gesture, `t` seconds in. `side` is +1 for his left. */
const POSES: Record<Gesture, (t: number, side: number) => Pose> = {
  point: () => ({ R: reach(V(-0.17, 1.47, 0.5), V(-0.5, -0.8, 0), V(0.06, 0.08, 1), V(0.2, -1, 0.1), [0.02, 1.35, 1.45, 1.45], 0.5), yaw: 0.06, pitch: -0.03 }),
  press: (t) => ({ L: reach(V(0.12, 1.1 - 0.035 * smooth(0.6, 0.82, t) * (1 - smooth(0.88, 1.1, t)), 0.36), V(0.8, -0.6, -0.3), V(-0.1, -0.35, 1), V(-0.1, -1, -0.3), [0.05, 0.9, 1.1, 1.1], 0.3), yaw: 0.12, pitch: 0.24 }),
  platform: (t, side) => ({ yaw: side * (0.72 + 0.1 * Math.sin(t * 1.4)), twist: side * 0.16, pitch: 0.04 }),
  look: (t) => ({ yaw: 0.46 * smooth(0, 0.9, t) - 0.92 * smooth(1.7, 2.7, t), pitch: 0.03, twist: 0.05 * smooth(0, 0.9, t) - 0.1 * smooth(1.7, 2.7, t) }),
  mirror: () => ({ yaw: 0.85, pitch: 0.02, twist: 0.12 }),
  stretch: (t) => ({ roll: 0.3 * smooth(0, 0.9, t) - 0.6 * smooth(1.5, 2.6, t), pitch: 0.12 * Math.sin(Math.min(1, t / 3) * Math.PI) }),
  rub: (t) => { const s = 0.026 * Math.sin(t * 9); return { L: reach(V(0.075, 1.31 - s * 0.6, 0.29 - s * 0.7), V(0.8, -0.6, -0.2), V(-0.62, 0.45, 0.62), V(-0.75, -0.1, -0.6), 0.12), R: reach(V(-0.075, 1.29 + s * 0.6, 0.31 + s * 0.7), V(-0.8, -0.6, -0.2), V(0.6, 0.45, 0.62), V(0.75, 0.1, -0.5), 0.16), pitch: 0.16 }; },
  wipe: (t) => { const k = smooth(0.7, 1.5, t) - 0.8 * smooth(1.6, 2.0, t) + 0.8 * smooth(2.05, 2.8, t); return { R: reach(V(-0.14 + 0.02 * k, 1.63 - 0.1 * k, 0.205), V(-0.75, -0.6, 0.2), V(0.93, 0.38 - 0.1 * k, 0.02), V(0.05, 0.1, -1), [0.1, 0.1, 0.12, 0.14]), pitch: 0.14 - 0.1 * k, yaw: -0.04 }; },
  watch: () => ({ L: reach(V(0.09, 1.31, 0.29), V(0.9, -0.5, 0), V(-0.95, 0.12, 0.2), V(-0.1, -0.75, -0.6), 0.45, 0.2), pitch: 0.3, yaw: 0.12 }),
  collar: (t) => ({ R: reach(V(-0.12 + 0.008 * Math.sin(t * 7), 1.4, 0.17), V(-0.75, -0.6, 0.2), V(0.5, 0.8, -0.1), V(0.5, -0.2, -0.8), 0.6, 0.4), pitch: -0.08, roll: 0.07 * Math.sin(t * 3.5) }),
  moustache: (t) => ({ R: reach(V(-0.075 + 0.012 * Math.sin(t * 6), 1.46, 0.185), V(-0.75, -0.7, 0.1), V(0.34, 0.92, -0.16), V(0.25, 0.1, -1), [0.18, 0.5, 0.95, 1.05], 0.45), pitch: 0.04, yaw: 0.05 }),
  yawn: (t) => ({ R: reach(V(-0.125, 1.545, 0.2), V(-0.75, -0.65, 0.2), V(0.9, 0.42, 0), V(0.05, 0.1, -1), 0.2), pitch: -0.14 * Math.sin(Math.min(1, t / 3.2) * Math.PI) }),
};

/** The lever by his right hand: its foot, and how far it swings. */
const LEVER = { foot: V(-0.21, 0.94, 0.44), length: 0.15 }, swing = (notch: number) => THREE.MathUtils.lerp(-0.42, 0.42, (notch - NOTCH_MIN) / (NOTCH_MAX - NOTCH_MIN));
const RESTING = reach(V(0.21, 1.03, 0.3), V(0.8, -0.65, -0.3), V(-0.2, -0.12, 1), V(0, -1, 0), 0.12, 0.05);

/** The train as he feels it. */
export interface Ride extends Duty { /** Metres a second, each second. */ pull: number }

export class Driver {
  readonly group = new THREE.Group();
  readonly moves = new DriverMoves();
  private body?: Body;
  private readonly lever = new THREE.Group();
  private readonly skin: THREE.MeshStandardMaterial[] = [];
  private clock = 0;
  private angle = swing(NOTCH_MIN);
  private lean = 0;

  constructor() {
    this.group.name = 'Train operator'; this.group.visible = false;
    const knob = new THREE.MeshStandardMaterial({ color: '#0c0d0e', roughness: 0.4 }), steel = new THREE.MeshStandardMaterial({ color: '#c5c9cc', metalness: 0.8, roughness: 0.3 });
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.009, LEVER.length, 12).translate(0, LEVER.length / 2, 0), steel), ball = new THREE.Mesh(new THREE.SphereGeometry(0.022, 20, 14).translate(0, LEVER.length, 0), knob); this.lever.add(rod, ball); this.lever.position.copy(LEVER.foot); this.group.add(this.lever);
    void this.load();
  }

  private async load() {
    const { parts, lists, picture, body } = await loadOperator(); this.body = body();
    const looks = [new THREE.MeshStandardMaterial({ map: picture, roughness: 0.84, side: THREE.DoubleSide }), new THREE.MeshStandardMaterial({ map: picture, metalness: 0.9, roughness: 0.28, side: THREE.DoubleSide })];
    lists.forEach((list, i) => {
      const g = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(parts)) g.setAttribute(k, a); g.setIndex(new THREE.BufferAttribute(list, 1));
      looks[i].emissiveMap = picture; looks[i].emissive.set('#ffffff'); looks[i].emissiveIntensity = 0; this.skin.push(looks[i]);
      // The bones stay in his own frame; the group carries him along with the train.
      const mesh = new THREE.SkinnedMesh(g, looks[i]); mesh.bindMode = THREE.DetachedBindMode; mesh.bind(this.body!.skeleton, new THREE.Matrix4()); mesh.frustumCulled = false; this.group.add(mesh);
    });
  }

  /** Stands him in the first coach. `shown` is false from the cabin, or when nobody could make him out. */
  update(coach: { position: THREE.Vector3; quaternion: THREE.Quaternion }, ride: Ride, shown: boolean, glow: number, dt: number) {
    this.moves.step(dt, ride); this.clock += dt; this.angle += (swing(ride.notch) - this.angle) * -Math.expm1(-dt / 0.16); this.lean += (THREE.MathUtils.clamp(ride.pull, -1.3, 1.3) - this.lean) * -Math.expm1(-dt / 0.5);
    this.group.visible = shown && !!this.body; if (!this.group.visible) return;
    this.group.position.set(CAB_PLACE.x, CAB_PLACE.floor, CAB_PLACE.z).applyQuaternion(coach.quaternion).add(coach.position); this.group.quaternion.setFromAxisAngle(Y, Math.PI).premultiply(coach.quaternion);
    this.skin.forEach((m) => { m.emissiveIntensity = glow; }); this.lever.rotation.x = this.angle; this.pose(ride.moving, ride.doorSide === 'left' ? 1 : -1);
  }

  private pose(moving: boolean, side: number) {
    const body = this.body!, { gesture, time, weight: k } = this.moves, p: Pose = gesture ? POSES[gesture](time, side) : {}, t = this.clock, sway = moving ? 1 : 0.25;
    body.play('breathe', t);
    // He gives a little with the train, and is never quite still.
    const spin = (n: string, axis: THREE.Vector3, a: number) => body.turn(n, new THREE.Quaternion().setFromAxisAngle(axis, a));
    spin('Spine', X, 0.035 - this.lean * 0.035 + 0.006 * sway * Math.sin(t * 1.9)); spin('Spine1', Z, 0.012 * sway * Math.sin(t * 1.3) + 0.006 * Math.sin(t * 0.37)); spin('Spine1', Y, (p.twist ?? 0) * k);
    const yaw = (p.yaw ?? 0) * k + 0.035 * Math.sin(t * 0.43) + 0.02 * Math.sin(t * 1.07), pitch = 0.05 + (p.pitch ?? 0) * k + 0.012 * Math.sin(t * 0.71), roll = (p.roll ?? 0) * k;
    for (const [n, share] of [['Neck', 0.35], ['Head', 0.65]] as const) { spin(n, Y, yaw * share); spin(n, X, pitch * share); spin(n, Z, -roll * share); }
    const knob = V(0, Math.cos(this.angle), Math.sin(this.angle)).multiplyScalar(LEVER.length).add(LEVER.foot), grip = reach(knob.add(V(-0.005, 0.045, -0.092)), V(-0.75, -0.7, -0.3), V(0.08, -0.22, 1), V(0.2, -1, -0.1), 0.95, 0.4);
    body.arm('R', p.R ? mix(grip, p.R, k) : grip); body.arm('L', p.L ? mix(RESTING, p.L, k) : RESTING);
  }
}
