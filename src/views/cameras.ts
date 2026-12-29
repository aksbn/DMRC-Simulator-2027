import * as THREE from 'three';
import { EYE } from '../cab/cab';
import { gradientAt } from '../route/track';
import { TRAIN } from '../route/yellowLine';
import { opennessAt } from '../world/layout';
import { trackToWorld, trackYaw } from '../world/sweep';

export type ViewId = 'cab' | 'outside' | 'front' | 'back';

export const VIEWS: { id: ViewId; name: string }[] = [
  { id: 'cab', name: 'Cabin' },
  { id: 'outside', name: 'Outside' },
  { id: 'front', name: 'Front' },
  { id: 'back', name: 'Back' },
];

const CAB = { fov: 68, pitch: -0.136, yawLimit: 1.9, minPitch: -0.9, maxPitch: 0.5 };
/** Cameras that circle the train. Front and back start on the outer side, clear of trains on the other track: the point they watch (metres behind the front, and up), where they start and how far away. */
const ORBIT = {
  outside: { fov: 55, back: 13, up: 2.3, yaw: 0.55, pitch: 0.24, distance: 24 },
  front:   { fov: 46, back: 1.5, up: 2.15, yaw: Math.PI + 0.3, pitch: 0.06, distance: 11.5 }, // the driver shows through his window from here
  back:    { fov: 46, back: TRAIN.length - 1.5, up: 2.15, yaw: -0.5, pitch: 0.1, distance: 12.5 },
};
const LOWEST = -0.12, HIGHEST = 1.35, CLOSEST = 4.5, FARTHEST = 90;

const clamp = THREE.MathUtils.clamp;
const DRAG = 0.003;
const TAU = 2 * Math.PI;

export class ViewRig {
  current: ViewId = 'cab';
  private yaw = 0;
  /** Circling views: metres from the train, eased towards the distance asked for. */
  private distance = 24;
  private wanted = 24;
  /** Cabin: how far the driver leans in to read the desk, 1 to 2.6. */
  private lean = 1;
  private leaning = 1;
  private heading = NaN;
  private pitch = CAB.pitch;
  private swayPhase = 0;
  private projectionAspect = NaN;
  private readonly angles = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly base = new THREE.Quaternion();
  private readonly drag = new THREE.Quaternion();
  private readonly lookMatrix = new THREE.Matrix4();
  private readonly target = new THREE.Vector3();
  private readonly kept = new THREE.Vector3();

  constructor(private readonly camera: THREE.PerspectiveCamera) {
    camera.rotation.order = 'YXZ';
  }

  set(id: ViewId): void {
    this.current = id;
    this.heading = NaN;
    if (id === 'cab') { this.yaw = 0; this.pitch = CAB.pitch; this.lean = this.leaning = 1; }
    else { const o = ORBIT[id]; this.yaw = o.yaw; this.pitch = o.pitch; this.distance = this.wanted = o.distance; }
  }

  cycle(): void {
    const index = VIEWS.findIndex((view) => view.id === this.current);
    this.set(VIEWS[(index + 1) % VIEWS.length].id);
  }

  /** Positive moves away. In the cabin it leans back from the desk. */
  zoom(amount: number): void {
    if (this.current === 'cab') this.lean = clamp(this.lean * Math.exp(-amount), 1, 2.6);
    else this.wanted = clamp(this.wanted * Math.exp(amount), CLOSEST, FARTHEST);
  }

  look(dx: number, dy: number): void {
    if (this.current === 'cab') {
      this.yaw = clamp(this.yaw + (dx * DRAG) / this.leaning, -CAB.yawLimit, CAB.yawLimit);
      this.pitch = clamp(this.pitch + (dy * DRAG) / this.leaning, CAB.minPitch, CAB.maxPitch);
      return;
    }
    // Drag moves the camera round the train, as if turning the scene by hand.
    this.yaw -= dx * 0.005;
    this.pitch = clamp(this.pitch + dy * 0.004, LOWEST, HIGHEST);
  }

  /** Places the camera for a train with front chainage `front`. Scene position is world minus `origin`. */
  /** Metres behind the front of the train of the point being watched. */
  get watching() { return this.current === 'cab' ? 0 : ORBIT[this.current].back; }

  update(front: number, origin: THREE.Vector3, speed: number, dt: number): void {
    const { camera, base, angles, target } = this;
    let roll = 0;
    if (this.current === 'cab') {
        const motion = Math.min(Math.abs(speed) / 20, 1);
        this.swayPhase = (this.swayPhase + dt * (5 + motion * 4)) % TAU;
        const sway = Math.sin(this.swayPhase) * motion;
        roll = 0.0012 * sway;
        base.setFromEuler(angles.set(Math.atan(gradientAt(front - 4)), trackYaw(front), 0));
        target.copy(EYE);
        target.x += 0.0025 * sway;
        target.y += 0.0012 * Math.sin(this.swayPhase * 2) * motion;
        target.applyQuaternion(base);
        trackToWorld(front, 0, 0, camera.position).add(target);
      this.leaning += (this.lean - this.leaning) * -Math.expm1(-10 * Math.max(dt, 1 / 120));
    } else {
      // Circles a point on the train. The camera turns with the line, a little behind the train.
      const { back, up } = ORBIT[this.current], c = front - back, along = trackYaw(c);
      if (Number.isNaN(this.heading)) this.heading = along;
      const turn = Math.atan2(Math.sin(along - this.heading), Math.cos(along - this.heading));
      this.heading += turn * -Math.expm1(-1.6 * dt);
      this.distance += (this.wanted - this.distance) * -Math.expm1(-7 * dt);
      trackToWorld(c, 0, up, target);
      const yaw = this.heading + this.yaw, flat = Math.cos(this.pitch) * this.distance;
      camera.position.set(target.x + Math.sin(yaw) * flat, target.y + Math.sin(this.pitch) * this.distance, target.z + Math.cos(yaw) * flat);
      // Underground, a camera ahead of or behind the train stays between the walls and follows the bend of the tunnel.
      const at = c - Math.cos(this.yaw) * flat, beyond = Math.max(at - front, front - TRAIN.length - at), inside = (1 - opennessAt(at)) * THREE.MathUtils.smoothstep(beyond, 1, 5);
      if (inside > 0) camera.position.lerp(trackToWorld(at, clamp(Math.sin(this.yaw) * flat, -1.75, 1.75), Math.min(3.1, up + Math.sin(this.pitch) * this.distance), this.kept), inside);
      // Never below the rails, and never under the street.
      camera.position.y = Math.max(camera.position.y, target.y - 1.8);
      base.setFromRotationMatrix(this.lookMatrix.lookAt(camera.position, target, camera.up));
    }

    camera.position.sub(origin);
    if (this.current !== 'cab') this.drag.identity(); else this.drag.setFromEuler(angles.set(this.pitch, this.yaw, roll));
    camera.quaternion.multiplyQuaternions(base, this.drag);

    const wide = (this.current === 'cab' ? CAB.fov : ORBIT[this.current].fov) + (camera.aspect < 1.5 ? 10 : 0);
    const fov = this.current === 'cab' && this.leaning > 1.001 ? 2 * Math.atan(Math.tan(wide * Math.PI / 360) / this.leaning) * 180 / Math.PI : wide;
    if (camera.fov !== fov || this.projectionAspect !== camera.aspect) {
      camera.fov = fov;
      this.projectionAspect = camera.aspect;
      camera.updateProjectionMatrix();
    }
  }
}
