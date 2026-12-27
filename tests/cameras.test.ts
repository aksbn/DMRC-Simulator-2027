import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EYE } from '../src/cab/cab';
import { gradientAt, TRACK_END, TRACK_START } from '../src/route/track';
import { STATIONS, TRAIN } from '../src/route/yellowLine';
import { VIEWS, ViewRig } from '../src/views/cameras';
import { PLATFORM } from '../src/world/layout';
import { trackToWorld, trackYaw } from '../src/world/sweep';
import { coachPose } from '../src/world/train';

const STEP = 1 / 60;
const ORIGIN = new THREE.Vector3();

function setup() {
  const camera = new THREE.PerspectiveCamera(62, 16 / 9);
  return { camera, rig: new ViewRig(camera) };
}

describe('camera views', () => {
  it.each(VIEWS)('keeps $name finite along the whole line', ({ id }) => {
    const { camera, rig } = setup();
    const origin = new THREE.Vector3();
    rig.set(id);
    rig.update(TRACK_START, ORIGIN, 0, STEP);
    const defaultAim = camera.quaternion.clone();
    rig.look(400, -200);
    rig.update(TRACK_START, ORIGIN, 0, STEP);
    expect(camera.quaternion.angleTo(defaultAim)).toBeGreaterThan(0.1);
    for (let front = TRACK_START; front <= TRACK_END; front += 1) {
      rig.update(front, trackToWorld(front, 0, 0, origin), 20, STEP);
      expect(camera.position.toArray().every(Number.isFinite), `position at ${front} m`).toBe(true);
      expect(camera.quaternion.toArray().every(Number.isFinite), `orientation at ${front} m`).toBe(true);
    }
  });

  it('keeps the side-window eye within the lateral and vertical limits along the whole line', () => {
    const { camera, rig } = setup();
    const origin = new THREE.Vector3(), offset = new THREE.Vector3(), right = new THREE.Vector3();
    rig.set('window');
    for (let front = TRACK_START; front <= TRACK_END; front += 1) {
      rig.update(front, trackToWorld(front, 0, 0, origin), 20, STEP);
      const c = front - EYE.z;
      trackToWorld(c, 0, 0, offset).sub(origin);
      offset.subVectors(camera.position, offset);
      expect(Math.hypot(offset.x, offset.z), `offset at ${front} m`).toBeLessThanOrEqual(1.95);
      expect(offset.y, `height at ${front} m`).toBeGreaterThanOrEqual(2.2);
      expect(offset.y, `height at ${front} m`).toBeLessThanOrEqual(2.9);
    }

    for (const station of STATIONS) {
      const front = station.chainage - 50, c = front - EYE.z, yaw = trackYaw(c);
      rig.update(front, ORIGIN, 0, STEP);
      offset.copy(camera.position).sub(trackToWorld(c, 0, 0));
      right.set(Math.cos(yaw), 0, -Math.sin(yaw));
      expect(Math.sign(offset.dot(right)), station.name).toBe(station.doors === 'right' ? 1 : -1);
      expect(camera.getWorldDirection(offset).dot(right.set(-Math.sin(yaw), 0, -Math.cos(yaw)))).toBeLessThan(-0.95);
    }
  });

  it('keeps the chase eye behind the tail and inside the bore clearance along the whole line', () => {
    const { camera, rig } = setup();
    const origin = new THREE.Vector3(), offset = new THREE.Vector3();
    const tail = new THREE.Vector3(), direction = new THREE.Vector3();
    rig.set('chase');
    for (let front = TRACK_START; front <= TRACK_END; front += 1) {
      rig.update(front, trackToWorld(front, 0, 0, origin), 20, STEP);
      const rear = front - TRAIN.length;
      trackToWorld(rear - 8, 0, 1.95, offset).sub(origin);
      expect(camera.position.distanceTo(offset), `bore clearance at ${front} m`).toBeLessThanOrEqual(2.5);

      trackToWorld(rear, 0, 2.7, tail).sub(origin).sub(camera.position).normalize();
      const yaw = trackYaw(rear);
      expect(tail.dot(direction.set(-Math.sin(yaw), 0, -Math.cos(yaw))), `behind the tail at ${front} m`).toBeGreaterThan(0.9);
      expect(tail.dot(camera.getWorldDirection(direction)), `aim at ${front} m`).toBeGreaterThan(0.99);
    }
  });

  it('matches the stopped cab pose, bounds sway and uses the narrow cab FOV', () => {
    const { camera, rig } = setup();
    const front = 420, origin = trackToWorld(front, 0, 0);
    const frame = new THREE.Quaternion().setFromEuler(new THREE.Euler(
      Math.atan(gradientAt(front - 4)), trackYaw(front), 0, 'YXZ',
    ));
    const eye = EYE.clone().applyQuaternion(frame);
    const aim = frame.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.2, 0, 0, 'YXZ')));
    rig.update(front, origin, 0, STEP);
    expect(camera.position.distanceTo(eye)).toBeLessThan(1e-9);
    expect(camera.quaternion.angleTo(aim)).toBeLessThan(1e-6);
    expect(camera.fov).toBe(62);

    camera.aspect = 1.4;
    for (let frame = 0; frame < 60; frame++) {
      rig.update(front, origin, 25, STEP);
      expect(camera.position.distanceTo(eye)).toBeLessThan(0.004);
      expect(camera.quaternion.angleTo(aim)).toBeLessThan(0.0015);
    }
    expect(camera.fov).toBe(72);
    rig.update(front, origin, 0, STEP);
    expect(camera.position.distanceTo(eye)).toBeLessThan(1e-9);
    expect(camera.quaternion.angleTo(aim)).toBeLessThan(1e-6);
  });

  it('cuts to each view in order and resets the drag when it wraps to the cab', () => {
    const { camera, rig } = setup();
    rig.update(0, ORIGIN, 0, STEP);
    const cabAim = camera.quaternion.clone();
    for (const { id } of [...VIEWS.slice(1), VIEWS[0]]) {
      rig.look(5000, -5000);
      rig.cycle();
      rig.update(0, ORIGIN, 0, STEP);
      expect(rig.current).toBe(id);
    }
    expect(camera.quaternion.angleTo(cabAim)).toBeLessThan(1e-6);
  });

  it('places the saloon eye in coach 3 and faces the aisle', () => {
    const { camera, rig } = setup();
    const coach = coachPose(435, 2, { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
    rig.set('saloon');
    rig.update(435, ORIGIN, 8, STEP);
    const eye = new THREE.Vector3(0, 2.75, 0).applyQuaternion(coach.quaternion).add(coach.position);
    expect(camera.position.distanceTo(eye)).toBeLessThan(1e-6);
    expect(camera.quaternion.angleTo(coach.quaternion)).toBeLessThan(1e-6);
  });

  it('stands on the next platform from far away and pans towards the approaching train', () => {
    const { camera, rig } = setup();
    const stop = STATIONS[STATIONS.length - 1];
    const c = stop.chainage - 25;
    const eye = trackToWorld(c, -(PLATFORM.edge + 3), PLATFORM.height + 1.65);
    rig.set('platform');
    rig.update(stop.chainage - 500, ORIGIN, 20, STEP);
    expect(camera.position).toEqual(eye);

    rig.update(c, ORIGIN, 10, 1);
    const before = camera.quaternion.clone();
    rig.update(c + 5, ORIGIN, 10, STEP);
    const panned = before.angleTo(camera.quaternion);
    rig.set('platform');
    rig.update(c + 5, ORIGIN, 10, 0);
    expect(panned).toBeGreaterThan(0);
    expect(panned).toBeLessThan(before.angleTo(camera.quaternion));
    expect(camera.position).toEqual(eye);
  });
});
