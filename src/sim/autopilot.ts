import { KMH, STATIONS, TRAIN } from '../route/yellowLine';
import { gradientAt, lineLimitAt } from '../route/track';
import running from '../route/timetable.json';
import { Sim, type Leader } from './sim';

export const STEP = 1 / 60;

/** Drives a Sim through the same controls a player has. Used for tests, timetable and the train in front. */
export class Autopilot {
  private stopping = false;
  constructor(private readonly sim: Sim, private readonly extraDwell: (station: number) => number = () => 0,
    /** False when the driver works the doors, as in ATO. */
    private readonly doors = true) {}
  private waited = 0;

  step(dt: number) {
    const { sim } = this, { train } = sim;
    if (sim.serving) {
      this.stopping = false;
      sim.setDemand(-1);
      if (sim.dwell > 0) this.waited = 0;
      else if (this.doors && (this.waited += dt) >= this.extraDwell(sim.station)) sim.closeDoors();
      return;
    }
    const d = sim.toMarker, v = train.v;
    if (train.stopped && Math.abs(d) < 1) {
      sim.setDemand(-1);
      if (this.doors) sim.openDoors(STATIONS[sim.station].doors);
      return;
    }
    // Fastest speed from which every restriction ahead can be met gently.
    let limit = Infinity;
    for (let c = train.s - TRAIN.length; c <= train.s; c += 10) limit = Math.min(limit, lineLimitAt(c));
    limit = limit * KMH - 0.8;
    for (let x = 0; x <= 450; x += 10) {
      const t = lineLimitAt(train.s + x) * KMH - 0.8;
      limit = Math.min(limit, Math.sqrt(t * t + 2 * 0.5 * Math.max(0, x - 10)));
    }
    const room = sim.authority - train.s - 15;
    if (sim.heldByTraffic) limit = Math.min(limit, Math.sqrt(2 * 0.45 * Math.max(0, room)));

    let want = Math.max(-0.9, Math.min(TRAIN.maxAccel, 0.8 * (limit - v)));
    const reach = Math.max(0.05, d - v * 0.35);
    if (v * v / (2 * reach) > 0.55) this.stopping = true;
    if (this.stopping && v > 0.05) want = Math.min(want, -v * v / (2 * reach));
    if (this.stopping && v <= 0.05 && d > 0.4) this.stopping = false;
    // Commit to the stop instead of creeping over the marker.
    if (Math.abs(d) < 0.4 && v < 0.5) { sim.setDemand(-0.35); return; }

    const resist = 0.012 + 0.0003 * v + 0.00004 * v * v;
    const effort = want + resist + 9.81 * gradientAt(train.s - TRAIN.length / 2);
    const fade = v > TRAIN.baseSpeed ? TRAIN.baseSpeed / v : 1;
    sim.setDemand(effort >= 0 ? effort / (TRAIN.maxAccel * fade) : effort / TRAIN.serviceBrake);
  }
}

/** Runs a stretch of line on autopilot and returns the Sim, for timing and tests. */
export function runLine(start = 0, end = STATIONS.length - 1, leader?: Leader, eachStep?: (sim: Sim) => void) {
  const sim = new Sim({ leader, start, end });
  const pilot = new Autopilot(sim);
  const legs: number[] = STATIONS.map(() => 0);
  while (!sim.finished && sim.time < 7200) {
    pilot.step(STEP);
    sim.step(STEP);
    eachStep?.(sim);
    for (const e of sim.drainEvents()) if (e.type === 'arrived') legs[e.station] = sim.legTime;
  }
  return { sim, legs };
}

/** Allowed seconds per leg: a tidy automatic run (saved by `npm run timetable`) plus a margin for a human driver. */
export const timetable = (): number[] => running.map((t) => Math.round(t * 1.12 + 8));

/** The train ahead: an autopilot run that started earlier and may be held at one station. */
export class LeadTrain implements Leader {
  readonly sim: Sim;
  private readonly pilot: Autopilot;
  private gone = 0;
  constructor(start = 0, end = STATIONS.length - 1, headStart = 115, holdAt = -1, holdFor = 0) {
    this.sim = new Sim({ start, end });
    this.pilot = new Autopilot(this.sim, (i) => (i === holdAt ? holdFor : 0));
    for (let t = 0; t < headStart; t += STEP) this.step(STEP);
  }
  step(dt: number) {
    if (this.sim.finished) { this.gone += dt; return; }
    this.pilot.step(dt);
    this.sim.step(dt);
    this.sim.drainEvents();
  }
  /** Once its last stop is done it runs on beyond this run. */
  tail() { return this.gone > 45 ? Infinity : this.sim.train.s - TRAIN.length; }
}
