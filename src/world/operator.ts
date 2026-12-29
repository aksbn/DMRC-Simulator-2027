import * as THREE from 'three';
import shape from './driver.json';
import people from './people.json';

/*
 * The train operator's body, posed joint by joint. He faces +z in his own
 * frame, with his left hand towards +x and his feet at zero.
 */
const FILES = `${import.meta.env.BASE_URL}models/people/`, WHO = people.people.find((p) => p.name === shape.body)!, CLIPS = people.clips.m;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Z = V(0, 0, 1), NEW = () => new THREE.Quaternion();
export type Hand = 'L' | 'R';
/** Where a wrist goes, where its elbow leans, where the fingers point and the palm faces, and how far each finger bends. */
export interface Reach { to: THREE.Vector3; elbow: THREE.Vector3; turn: THREE.Quaternion; curl: number[]; thumb: number }
export const basis = (x: THREE.Vector3, y: THREE.Vector3) => { const a = x.clone().normalize(), b = y.clone().addScaledVector(a, -y.dot(a)).normalize(); return new THREE.Matrix4().makeBasis(a, b, V().crossVectors(a, b)); };
export const reach = (to: THREE.Vector3, elbow: THREE.Vector3, along: THREE.Vector3, palm: THREE.Vector3, curl: number | number[], thumb = 0.1): Reach => ({ to, elbow, turn: NEW().setFromRotationMatrix(basis(along, palm)), curl: Array.isArray(curl) ? curl : [curl, curl, curl, curl], thumb });
export const mix = (a: Reach, b: Reach, k: number): Reach => ({ to: a.to.clone().lerp(b.to, k), elbow: a.elbow.clone().lerp(b.elbow, k), turn: a.turn.clone().slerp(b.turn, k), curl: a.curl.map((c, i) => c + (b.curl[i] - c) * k), thumb: a.thumb + (b.thumb - a.thumb) * k });


/** A skeleton that can be posed; places are in the driver's own frame. */
export class Body {
  readonly skeleton: THREE.Skeleton;
  private readonly bones: THREE.Bone[];
  private readonly by = new Map<string, THREE.Bone>();
  private readonly leg: number;
  constructor(private readonly turns: Int16Array, private readonly hips: Float32Array) {
    this.bones = WHO.joints.map((_, i) => { const b = new THREE.Bone(); b.name = shape.joints[i]; this.by.set(b.name, b); return b; });
    WHO.joints.forEach((j, i) => { if (j.parent >= 0) this.bones[j.parent].add(this.bones[i]); });
    this.skeleton = new THREE.Skeleton(this.bones, WHO.joints.map((j) => new THREE.Matrix4().compose(V(...(j.world as [number, number, number])), NEW().set(...(j.turn as [number, number, number, number])), V(1, 1, 1)).invert()));
    this.leg = WHO.joints[0].world[1] / hips[CLIPS.list.find((c) => c.name === 'stand')!.first * 3 + 1];
  }
  /** Where a joint is, in the driver's frame. */
  at(name: string) { return V().setFromMatrixPosition(this.by.get(name)!.matrixWorld); }
  /** A moment of one recorded movement. */
  play(name: string, time: number) {
    const c = CLIPS.list.find((x) => x.name === name)!, f = c.first + ((time / c.seconds) % 1) * c.frames, a = Math.floor(f), k = f - a, J = people.joints, q = NEW(), { turns, hips } = this;
    WHO.joints.forEach((j, i) => {
      const u = (a * J + i) * 4, w = u + J * 4, b = this.bones[i]; b.quaternion.set(turns[u], turns[u + 1], turns[u + 2], turns[u + 3]).normalize().slerp(q.set(turns[w], turns[w + 1], turns[w + 2], turns[w + 3]).normalize(), k);
      if (j.parent < 0) b.position.set(...([0, 1, 2].map((n) => (hips[a * 3 + n] * (1 - k) + hips[(a + 1) * 3 + n] * k) * this.leg) as [number, number, number])); else b.position.set(...(j.local as [number, number, number]));
    });
    this.bones[0].updateMatrixWorld(true);
  }
  /** Turns a joint, and all it carries, in the driver's frame. */
  turn(name: string, by: THREE.Quaternion) { const b = this.by.get(name)!, up = NEW().setFromRotationMatrix(b.parent!.matrixWorld), now = NEW().setFromRotationMatrix(b.matrixWorld); b.quaternion.copy(up.invert().multiply(by.clone().multiply(now))); b.updateMatrixWorld(true); }
  private palm(s: Hand) { const along = this.at(`${s}_Finger2`).sub(this.at(`${s}_Hand`)), across = this.at(`${s}_Finger1`).sub(this.at(`${s}_Finger4`)); return basis(along, V().crossVectors(along, across).multiplyScalar(s === 'R' ? -1 : 1)); }
  /** Bends an arm so that the wrist gets where it should. */
  arm(s: Hand, r: Reach) {
    const shoulder = this.at(`${s}_UpperArm`), upper = this.at(`${s}_Forearm`).distanceTo(shoulder), lower = this.at(`${s}_Hand`).distanceTo(this.at(`${s}_Forearm`)), way = r.to.clone().sub(shoulder), far = Math.min(way.length(), (upper + lower) * 0.99); way.normalize();
    const along = (upper * upper - lower * lower + far * far) / (2 * far), off = Math.sqrt(Math.max(0, upper * upper - along * along)), lean = r.elbow.clone(); lean.addScaledVector(way, -lean.dot(way)).normalize();
    const elbow = shoulder.clone().addScaledVector(way, along).addScaledVector(lean, off), wrist = shoulder.clone().addScaledVector(way, far);
    const aim = (n: string, child: string, to: THREE.Vector3) => { const o = this.at(n); this.turn(n, NEW().setFromUnitVectors(this.at(child).sub(o).normalize(), to.clone().sub(o).normalize())); }; aim(`${s}_UpperArm`, `${s}_Forearm`, elbow); aim(`${s}_Forearm`, `${s}_Hand`, wrist);
    // The forearm shares half of the wrist's twist, as real ones do.
    const missing = () => r.turn.clone().multiply(NEW().setFromRotationMatrix(this.palm(s)).invert()), q = missing(), axis = wrist.clone().sub(elbow).normalize(), twist = 2 * Math.atan2(q.x * axis.x + q.y * axis.y + q.z * axis.z, q.w), wrapped = Math.atan2(Math.sin(twist), Math.cos(twist));
    this.turn(`${s}_Forearm`, NEW().setFromAxisAngle(axis, wrapped * 0.55)); this.turn(`${s}_Hand`, missing());
    const bend = (n: string, a: number) => { const b = this.by.get(`${s}_Finger${n}`)!; b.quaternion.multiply(NEW().setFromAxisAngle(Z, a)); b.updateMatrixWorld(true); };
    r.curl.forEach((c, i) => { bend(`${i + 1}`, c * 0.9); bend(`${i + 1}1`, c * 1.2); }); bend('01', r.thumb);
  }
}

/** His files, fetched once: corners, triangles, picture and movements. */
let fetched: Promise<Operator> | undefined;
export interface Operator { parts: Record<'position' | 'normal' | 'uv' | 'skinIndex' | 'skinWeight', THREE.BufferAttribute>; /** Triangles of cloth and skin, then of metal. */ lists: Uint16Array[]; picture: THREE.Texture; body: () => Body }
export const loadOperator = () => (fetched ??= (async () => {
  const bytes = async (n: string) => (await fetch(`${FILES}${n}`)).arrayBuffer(), [b, m, picture] = await Promise.all([bytes('driver.bin'), bytes('m.bin'), new THREE.TextureLoader().loadAsync(`${FILES}driver.webp`)]);
  picture.colorSpace = THREE.SRGBColorSpace; picture.flipY = false; picture.anisotropy = 8;
  const count = CLIPS.frames * people.joints * 4, turns = new Int16Array(m, 0, count), hips = new Float32Array(m.slice(count * 2)), n = shape.corners, [p, no, uv, bo, we, ...from] = shape.at;
  return {
    parts: { position: new THREE.BufferAttribute(new Float32Array(b, p, n * 3), 3), normal: new THREE.BufferAttribute(new Int8Array(b, no, n * 4), 4, true), uv: new THREE.BufferAttribute(new Uint16Array(b, uv, n * 2), 2, true), skinIndex: new THREE.BufferAttribute(new Uint8Array(b, bo, n * 4), 4), skinWeight: new THREE.BufferAttribute(new Uint8Array(b, we, n * 4), 4, true) },
    lists: from.map((at, i) => new Uint16Array(b, at, shape.lists[i])), picture, body: () => new Body(turns, hips),
  };
})());
