import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EYE } from '../src/cab/cab';
import { gradientAt, TRACK_END, TRACK_START } from '../src/route/track';
import { TRAIN } from '../src/route/yellowLine';
import { VIEWS, ViewRig } from '../src/views/cameras';
import { opennessAt } from '../src/world/layout';
import { trackToWorld, trackYaw } from '../src/world/sweep';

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

  it('offers exactly the cabin, outside, front and back cameras', () => {
    expect(VIEWS.map((v) => v.id)).toEqual(['cab', 'outside', 'front', 'back']);
  });

  it('starts ahead of the nose looking back, and behind the tail looking forward', () => {
    const { camera, rig } = setup();
    const ahead = new THREE.Vector3(), aim = new THREE.Vector3(), nose = new THREE.Vector3();
    for (let front = TRACK_START + 200; front <= TRACK_END - 20; front += 37) {
      for (const [id, end, sign] of [['front', front, 1], ['back', front - TRAIN.length, -1]] as const) {
        rig.set(id); rig.update(front, ORIGIN, 0, STEP);
        const yaw = trackYaw(end); ahead.set(-Math.sin(yaw), 0, -Math.cos(yaw)); trackToWorld(end, 0, 2, nose);
        expect(aim.copy(camera.position).sub(nose).dot(ahead) * sign, `${id} at ${front} m`).toBeGreaterThan(5);
        expect(camera.getWorldDirection(aim).dot(ahead) * sign, `${id} at ${front} m`).toBeLessThan(-0.7);
      }
    }
  });

  it('keeps the front and back cameras between the tunnel walls', () => {
    const { camera, rig } = setup();
    const rail = new THREE.Vector3();
    for (const id of ['front', 'back'] as const) for (let front = TRACK_START + 250; front <= TRACK_END - 60; front += 23) {
      rig.set(id); rig.update(front, ORIGIN, 0, STEP);
      const c = front + (id === 'front' ? 9 : -TRAIN.length - 9.5);
      if (opennessAt(c) > 0) continue;
      trackToWorld(c, 0, 0, rail);
      expect(Math.hypot(camera.position.x - rail.x, camera.position.z - rail.z), `${id} at ${front} m`).toBeLessThan(3.2);
      expect(camera.position.y - rail.y, `${id} height at ${front} m`).toBeLessThan(3.6);
    }
  });

  it('leans in to the desk when scrolled in the cabin, and back out again', () => {
    const { camera, rig } = setup();
    for (let i = 0; i < 12; i++) rig.zoom(-0.3);
    for (let i = 0; i < 120; i++) rig.update(420, ORIGIN, 0, STEP);
    expect(camera.fov).toBeLessThan(32);
    for (let i = 0; i < 12; i++) rig.zoom(0.3);
    for (let i = 0; i < 240; i++) rig.update(420, ORIGIN, 0, STEP);
    expect(camera.fov).toBe(68);
  });

  it('matches the stopped cab pose, bounds sway and uses the narrow cab FOV', () => {
    const { camera, rig } = setup();
    const front = 420, origin = trackToWorld(front, 0, 0);
    const frame = new THREE.Quaternion().setFromEuler(new THREE.Euler(
      Math.atan(gradientAt(front - 4)), trackYaw(front), 0, 'YXZ',
    ));
    const eye = EYE.clone().applyQuaternion(frame);
    const aim = frame.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.136, 0, 0, 'YXZ')));
    rig.update(front, origin, 0, STEP);
    expect(camera.position.distanceTo(eye)).toBeLessThan(1e-9);
    expect(camera.quaternion.angleTo(aim)).toBeLessThan(1e-6);
    expect(camera.fov).toBe(68);

    camera.aspect = 1.4;
    for (let frame = 0; frame < 60; frame++) {
      rig.update(front, origin, 25, STEP);
      expect(camera.position.distanceTo(eye)).toBeLessThan(0.004);
      expect(camera.quaternion.angleTo(aim)).toBeLessThan(0.0015);
    }
    expect(camera.fov).toBe(78);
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
});
