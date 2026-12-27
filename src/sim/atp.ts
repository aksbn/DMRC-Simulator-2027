import { KMH, TRAIN } from '../route/yellowLine';
import { lineLimitAt } from '../route/track';

/** Deceleration assumed when working out the permitted speed; gentler than full service braking. */
const CURVE_DECEL = 0.7;
const RELEASE_SPEED = 8 * KMH;
export const WARN_MARGIN = 2 * KMH;
export const TRIP_MARGIN = 5 * KMH;

export interface Supervision {
  /** m/s */
  permitted: number;
  /** Next lower speed ahead, or null. */
  target: { speed: number; distance: number } | null;
}

/** Permitted speed for a train whose front is at `s`, allowed to run as far as `authority`. */
export function supervise(s: number, authority: number): Supervision {
  let limit = Infinity;
  for (let c = s - TRAIN.length; c <= s; c += 10) limit = Math.min(limit, lineLimitAt(c));
  limit = Math.min(limit, lineLimitAt(s)) * KMH;

  let permitted = limit;
  let target: Supervision['target'] = null;
  const consider = (speed: number, distance: number, floor = 0) => {
    const v = Math.max(floor, Math.sqrt(speed * speed + 2 * CURVE_DECEL * Math.max(0, distance)));
    if (v < permitted) permitted = v;
    // Announce a target once braking for it is about to matter.
    if (speed < limit && v < limit * 1.35 && (!target || speed < target.speed)) target = { speed, distance };
  };
  let seen = limit;
  for (let d = 10; d <= 500; d += 10) {
    if (s + d > authority) break;
    const v = lineLimitAt(s + d) * KMH;
    if (v < seen) { consider(v, d - 10); seen = v; }
  }
  const room = authority - s;
  if (room <= 0) return { permitted: 0, target: { speed: 0, distance: 0 } };
  consider(0, room, RELEASE_SPEED);
  return { permitted, target };
}

export type AtpState = 'ok' | 'warning' | 'intervention';

export class Atp {
  state: AtpState = 'ok';
  interventions = 0;
  view: Supervision = { permitted: 0, target: null };

  /** Returns the brake rate the supervision is demanding. */
  step(s: number, v: number, authority: number, cap = Infinity): number {
    this.view = supervise(s, authority);
    this.view.permitted = Math.min(this.view.permitted, cap);
    const speed = Math.abs(v);
    // Setting back to a marker is allowed, but only at walking pace.
    const permitted = v < 0 ? 5 * KMH : this.view.permitted;
    if (this.state === 'intervention') {
      if (speed <= Math.max(0, permitted - WARN_MARGIN) || speed === 0) this.state = 'ok';
    } else if (speed > permitted + TRIP_MARGIN || (permitted === 0 && speed > 0)) {
      this.state = 'intervention';
      this.interventions++;
    } else this.state = speed > permitted + WARN_MARGIN ? 'warning' : 'ok';
    if (this.state !== 'intervention') return 0;
    // Past the end of authority, brake as hard as the train can.
    return this.view.permitted === 0 && v > 0 ? TRAIN.emergencyBrake : TRAIN.serviceBrake;
  }
}
