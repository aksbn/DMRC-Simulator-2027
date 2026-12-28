import * as THREE from 'three';
import { STATIONS } from '../route/yellowLine';
import { stationSpan } from './layout';
import { trackToWorld } from './sweep';

const BOX = new THREE.Vector3(36, 17, 36), COUNT = 7000;
const FALL = new THREE.Vector3(0.9, -9.2, 0.5); // m/s, with a little wind
const roofs = STATIONS.filter((s) => s.elevated).map(stationSpan);

/** Falling rain around the camera. Drops stay put in the world, so they stream past as the train moves. */
export class Rain {
  readonly mesh: THREE.LineSegments;
  private readonly u;
  private readonly shift = new THREE.Vector3();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly last = new THREE.Vector3();
  private time = 0;
  private readonly inverse = new THREE.Matrix4();

  constructor() {
    const seed = new Float32Array(COUNT * 6), end = new Float32Array(COUNT * 2);
    for (let i = 0; i < COUNT; i++) { const s = [Math.random(), Math.random(), Math.random()]; seed.set([...s, ...s], i * 6); end[i * 2 + 1] = 1; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(seed, 3)); g.setAttribute('end', new THREE.BufferAttribute(end, 1));
    this.u = {
      box: { value: BOX }, shift: { value: this.shift }, eye: { value: new THREE.Vector3() }, streak: { value: new THREE.Vector3() }, amount: { value: 0 }, light: { value: 0 }, beam: { value: 0 },
      rig: { value: this.inverse }, inside: { value: 0 }, roofFrom: { value: new THREE.Vector3() }, roofAlong: { value: new THREE.Vector3() }, roofLength: { value: 0 },
    };
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.u,
      vertexShader: `
        attribute float end; uniform vec3 box, shift, eye, streak, roofFrom, roofAlong; uniform float amount, light, beam, inside, roofLength; uniform mat4 rig;
        varying float vA; varying float vL;
        void main() {
          vec3 p = mod(position * box - shift, box) - 0.5 * box;
          float away = length(p.xz); vec3 at = eye + p + streak * end;
          vA = smoothstep(18.0, 9.0, away) * step(fract(position.x * 91.7 + position.z * 37.3), amount) * (1.0 - 0.75 * end);
          vec3 r = (rig * vec4(eye + p, 1.0)).xyz;
          // None inside the train, and none under a station roof.
          if (abs(r.x) < 1.75 && r.z > -0.25 && r.z < 178.0 && r.y < 4.1) vA = 0.0;
          vec3 q = eye + p - roofFrom; float t = dot(q, roofAlong);
          if (roofLength > 0.0 && t > 0.0 && t < roofLength && length(q - roofAlong * t) < 16.0) vA = 0.0;
          float ahead = -r.z, cone = ahead > 0.0 ? smoothstep(0.55, 0.12, length(vec2(r.x, r.y - 1.4)) / max(ahead, 0.5)) * exp(-ahead * 0.07) : 0.0;
          vL = light + beam * cone;
          gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
        }`,
      fragmentShader: 'varying float vA; varying float vL; void main() { if (vA < 0.01) discard; gl_FragColor = vec4(vec3(0.80, 0.87, 0.95) * vL, vA * 0.55); }',
    });
    this.mesh = new THREE.LineSegments(g, m); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 4;
  }

  /**
   * `eye` is the camera in the scene and `origin` the world position of the scene's zero. `amount` should already
   * allow for being underground. `rig` is the front of the train.
   */
  update(dt: number, amount: number, chainage: number, eye: THREE.Vector3, origin: THREE.Vector3, rig: THREE.Object3D, daylight: number, beam: number) {
    this.mesh.visible = amount > 0.01;
    const world = this.a.copy(eye).add(origin);
    // Streak length follows how fast the drops cross the view: fall speed against the camera's own movement.
    const v = this.b.copy(world).sub(this.last).divideScalar(Math.max(dt, 1e-3)); this.last.copy(world);
    if (!this.mesh.visible) return;
    if (dt === 0 || v.lengthSq() > 40 * 40) v.set(0, 0, 0);
    this.time += dt;
    this.u.streak.value.copy(FALL).sub(v).multiplyScalar(0.024);
    for (const k of ['x', 'y', 'z'] as const) this.shift[k] = THREE.MathUtils.euclideanModulo(world[k] - FALL[k] * this.time, BOX[k]);
    this.u.eye.value.copy(eye); this.u.amount.value = amount; this.u.light.value = 0.2 + 0.95 * daylight; this.u.beam.value = beam * (1 - 0.7 * daylight) * 1.7;
    rig.updateMatrixWorld(); this.inverse.copy(rig.matrixWorld).invert();
    const roof = roofs.find((r) => chainage > r.from - 60 && chainage < r.to + 240);
    this.u.roofLength.value = 0;
    if (roof) {
      trackToWorld(roof.from, 2, 1, this.u.roofFrom.value).sub(origin); trackToWorld(roof.to, 2, 1, this.b).sub(origin);
      this.u.roofAlong.value.copy(this.b).sub(this.u.roofFrom.value); this.u.roofLength.value = this.u.roofAlong.value.length(); this.u.roofAlong.value.normalize();
    }
  }
}
