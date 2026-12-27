import * as THREE from 'three';
import { EYE } from '../cab/cab';
import { gradientAt } from '../route/track';
import { LINE, STATIONS, TRAIN } from '../route/yellowLine';
import { PLATFORM, stationSpan } from '../world/layout';
import { trackToWorld, trackYaw } from '../world/sweep';
import { coachPose, type CoachPose } from '../world/train';

export type ViewId = 'cab' | 'window' | 'saloon' | 'platform' | 'chase';

export const VIEWS: { id: ViewId; name: string }[] = [
  { id: 'cab', name: 'Cab' },
  { id: 'window', name: 'Side window' },
  { id: 'saloon', name: 'Saloon' },
  { id: 'platform', name: 'Platform' },
  { id: 'chase', name: 'Chase' },
];

const optics = {
  cab:      { fov: 62, pitch: -0.2,  yawLimit: 1.9,  minPitch: -0.9,  maxPitch: 0.5 },
  window:   { fov: 60, pitch: -0.1,  yawLimit: 1.45, minPitch: -0.7,  maxPitch: 0.55 },
  saloon:   { fov: 66, pitch: 0,     yawLimit: 1.8,  minPitch: -0.75, maxPitch: 0.55 },
  platform: { fov: 60, pitch: 0,     yawLimit: 1.1,  minPitch: -0.6,  maxPitch: 0.55 },
  chase:    { fov: 52, pitch: 0,     yawLimit: 1.15, minPitch: -0.55, maxPitch: 0.55 },
};

const stationViews = STATIONS.map((station) => {
  const side = station.doors === 'right' ? 1 : -1;
  const eye = trackToWorld(station.chainage - 25, side * (PLATFORM.edge + 3), PLATFORM.height + 1.65);
  return { side, eye, marker: station.chainage, ...stationSpan(station) };
});

function stationViewAt(front: number): number {
  // Allow for a train stopped just past the marker while it serves the station.
  const last = stationViews.length - 1;
  for (let i = 0; i < last; i++) {
    if (front <= stationViews[i].marker + LINE.doorTolerance) return i;
  }
  return last;
}

const clamp = THREE.MathUtils.clamp;
const DRAG = 0.003;
const TAU = 2 * Math.PI;

export class ViewRig {
  current: ViewId = 'cab';
  private yaw = 0;
  private pitch = optics.cab.pitch;
  private swayPhase = 0;
  private platformIndex = -1;
  private projectionAspect = NaN;
  private readonly angles = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly base = new THREE.Quaternion();
  private readonly drag = new THREE.Quaternion();
  private readonly platformAim = new THREE.Quaternion();
  private readonly lookMatrix = new THREE.Matrix4();
  private readonly target = new THREE.Vector3();
  private readonly coach: CoachPose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };

  constructor(private readonly camera: THREE.PerspectiveCamera) {
    camera.rotation.order = 'YXZ';
  }

  set(id: ViewId): void {
    this.current = id;
    this.yaw = 0;
    this.pitch = optics[id].pitch;
    this.platformIndex = -1;
  }

  cycle(): void {
    const index = VIEWS.findIndex((view) => view.id === this.current);
    this.set(VIEWS[(index + 1) % VIEWS.length].id);
  }

  look(dx: number, dy: number): void {
    const { yawLimit, minPitch, maxPitch } = optics[this.current];
    this.yaw = clamp(this.yaw + dx * DRAG, -yawLimit, yawLimit);
    this.pitch = clamp(this.pitch + dy * DRAG, minPitch, maxPitch);
  }

  /** Places the camera for a train with front chainage `front`. Scene position is world minus `origin`. */
  update(front: number, origin: THREE.Vector3, speed: number, dt: number): void {
    const { camera, base, angles, target, coach } = this;
    let roll = 0;
    switch (this.current) {
      case 'cab': {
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
        break;
      }
      case 'window': {
        const c = front - EYE.z;
        const { side } = stationViews[stationViewAt(front)];
        // Stay outside the coach skin, with the sightline just outboard of the body.
        trackToWorld(c, side * 1.85, 2.6, camera.position);
        base.setFromEuler(angles.set(0, trackYaw(c) + Math.PI + side * 0.12, 0));
        break;
      }
      case 'saloon':
        coachPose(front, 2, coach);
        camera.position.set(0, 1.1 + 1.65, 0).applyQuaternion(coach.quaternion).add(coach.position);
        base.copy(coach.quaternion);
        break;
      case 'platform': {
        const index = stationViewAt(front);
        const { eye, from, to } = stationViews[index];
        camera.position.copy(eye);
        // When the train is outside the station, frame the portal it will pass through.
        trackToWorld(clamp(front, from, to), 0, 2.2, target);
        base.setFromRotationMatrix(this.lookMatrix.lookAt(eye, target, camera.up));
        if (this.platformIndex === index) this.platformAim.slerp(base, -Math.expm1(-12 * dt));
        else this.platformAim.copy(base);
        this.platformIndex = index;
        base.copy(this.platformAim);
        break;
      }
      case 'chase':
        trackToWorld(front - TRAIN.length - 8, 0, 4.08, camera.position);
        coachPose(front, TRAIN.coaches - 1, coach);
        target.set(0, 2.7, TRAIN.coachLength / 2).applyQuaternion(coach.quaternion).add(coach.position);
        base.setFromRotationMatrix(this.lookMatrix.lookAt(camera.position, target, camera.up));
        break;
    }

    camera.position.sub(origin);
    this.drag.setFromEuler(angles.set(this.pitch, this.yaw, roll));
    camera.quaternion.multiplyQuaternions(base, this.drag);

    const fov = optics[this.current].fov + (camera.aspect < 1.5 ? 10 : 0);
    if (camera.fov !== fov || this.projectionAspect !== camera.aspect) {
      camera.fov = fov;
      this.projectionAspect = camera.aspect;
      camera.updateProjectionMatrix();
    }
  }
}
