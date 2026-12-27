import { describe, expect, it } from 'vitest';
import { LINE, STATIONS, TRAIN } from '../src/route/yellowLine';
import { curvatureAt, gradientAt, lineLimitAt, positionAt } from '../src/route/track';
import { Atp, supervise } from '../src/sim/atp';
import { LeadTrain, runLine, STEP, timetable } from '../src/sim/autopilot';
import { TrainPhysics } from '../src/sim/physics';
import { scoreStop, type StopRecord } from '../src/sim/scoring';
import { Sim } from '../src/sim/sim';
import { PLATFORM, TUNNEL } from '../src/world/layout';

const run = (seconds: number, f: () => void) => { for (let t = 0; t < seconds; t += STEP) f(); };

describe('route', () => {
  it('matches the measured station distances', () => {
    const plan = [0, 1040, 2135, 2874, 4098, 5332, 6155];
    STATIONS.forEach((s, i) => expect(Math.abs(s.chainage - plan[i])).toBeLessThan(2));
  });
  it('is continuous and true to scale', () => {
    let a = positionAt(-250);
    for (let c = -249; c < 6340; c++) {
      const b = positionAt(c);
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      expect(d).toBeGreaterThan(0.9);
      expect(d).toBeLessThan(1.05);
      a = b;
    }
  });
  it('has drivable curves, gradients and limits', () => {
    for (let c = -200; c < 6300; c += 5) {
      expect(Math.abs(curvatureAt(c))).toBeLessThan(1 / 170);
      expect(Math.abs(gradientAt(c))).toBeLessThan(0.035);
      expect(lineLimitAt(c)).toBeGreaterThanOrEqual(40);
      expect(lineLimitAt(c)).toBeLessThanOrEqual(LINE.maxSpeed);
    }
  });
});

describe('physics', () => {
  it('reaches 36 km/h in a believable time', () => {
    const t = new TrainPhysics(0); // level through the platform
    t.brake = 0; t.demand = 1;
    let n = 0;
    while (t.v < 10 && n < 60 * 60) { t.step(STEP); n++; }
    expect(n / 60).toBeGreaterThan(12);
    expect(n / 60).toBeLessThan(16);
  });
  it.each([[-1, false, 200, 235], [0, true, 150, 185]])('stops from 72 km/h (demand %s, emergency %s)', (demand, emergency, min, max) => {
    const t = new TrainPhysics(3300);
    t.brake = 0; t.v = 20; t.demand = demand; t.emergency = emergency;
    const from = t.s;
    run(60, () => t.step(STEP));
    expect(t.v).toBe(0);
    expect(t.s - from).toBeGreaterThan(min);
    expect(t.s - from).toBeLessThan(max);
  });
  it('holds still on the brake', () => {
    const t = new TrainPhysics(1500);
    run(20, () => t.step(STEP));
    expect(t.s).toBe(1500);
  });
});

describe('speed supervision', () => {
  it('brakes the train when it is driven too fast, then lets go', () => {
    const atp = new Atp();
    expect(atp.step(700, 40, 5000)).toBe(TRAIN.serviceBrake);
    expect(atp.state).toBe('intervention');
    expect(atp.step(700, 5, 5000)).toBe(0);
    expect(atp.state).toBe('ok');
  });
  it('allows less speed as the end of authority nears', () => {
    expect(supervise(800, 850).permitted).toBeLessThan(supervise(700, 850).permitted);
    expect(supervise(860, 850).permitted).toBe(0);
  });
  it('stops a driver who never brakes before the starting signal is far behind', () => {
    const sim = new Sim();
    run(12.1, () => sim.step(STEP));
    sim.closeDoors();
    run(200, () => { sim.setDemand(1); sim.step(STEP); });
    expect(sim.station).toBe(1);
    expect(sim.train.s).toBeLessThan(STATIONS[1].chainage + LINE.signalOffset + 6);
  });
});

describe('doors', () => {
  it('start open, cut power, and hold the train until the dwell is over', () => {
    const sim = new Sim();
    sim.setDemand(1);
    run(5, () => sim.step(STEP));
    expect(sim.train.s).toBe(0);
    sim.closeDoors();
    run(5, () => sim.step(STEP));
    expect(sim.doors.closed).toBe(true);
    expect(sim.train.s).toBe(0);
    run(10, () => sim.step(STEP));
    expect(sim.station).toBe(1);
    expect(sim.train.v).toBeGreaterThan(1);
    expect(sim.openDoors('right')).toBe('moving');
  });
  it('refuse the wrong side and positions away from the marker', () => {
    const sim = new Sim();
    run(12.1, () => sim.step(STEP));
    sim.closeDoors();
    run(4, () => sim.step(STEP));
    sim.train.s = STATIONS[1].chainage - 10;
    expect(sim.openDoors('right')).toBe('not-at-platform');
    sim.train.s = STATIONS[1].chainage - 1;
    expect(sim.openDoors('left')).toBe('wrong-side');
    expect(sim.openDoors('right')).toBeNull();
    expect(sim.results).toHaveLength(1);
  });
});

describe('setting back', () => {
  it('lets the driver ease back to the marker after an overrun', () => {
    const sim = new Sim();
    run(12.1, () => sim.step(STEP));
    sim.closeDoors();
    run(4, () => sim.step(STEP));
    sim.train.s = STATIONS[1].chainage + LINE.signalOffset + 1;
    expect(sim.setReverser('R')).toBe(true);
    for (let i = 0; i < 6000 && sim.toMarker < -1; i++) { sim.setDemand(sim.train.v < -0.8 ? 0 : 0.25); sim.step(STEP); }
    run(5, () => { sim.setDemand(-0.5); sim.step(STEP); });
    expect(sim.platformSide).toBe('right');
    expect(sim.openDoors('right')).toBeNull();
  });
});

describe('reverse speed', () => {
  it('is capped by the supervision', () => {
    const atp = new Atp();
    expect(atp.step(1050, -1, 1052)).toBe(0);
    expect(atp.step(1050, -3, 1052)).toBe(TRAIN.serviceBrake);
  });
});

describe('station layout', () => {
  it('keeps neighbouring bores apart so the portals stay open', () => {
    expect(PLATFORM.trackBay).toBeGreaterThan(2 * TUNNEL.radius);
    expect(PLATFORM.islandWidth + 2 * PLATFORM.edge).toBeGreaterThan(2 * TUNNEL.radius);
  });
});

describe('scoring', () => {
  const clean: StopRecord = { station: 'x', error: 0, late: 0, stopDecel: 0.2, emergencyUses: 0, overspeed: 0, interventions: 0 };
  it('gives full marks for a clean stop and falls at the edges', () => {
    expect(scoreStop(clean).total).toBe(100);
    expect(scoreStop({ ...clean, error: -0.5 }).stopping).toBe(40);
    expect(scoreStop({ ...clean, error: 3 }).stopping).toBe(0);
    expect(scoreStop({ ...clean, late: 45 }).punctuality).toBe(0);
    expect(scoreStop({ ...clean, emergencyUses: 2 }).comfort).toBe(0);
    expect(scoreStop({ ...clean, interventions: 1 }).speed).toBe(12);
  });
});

describe('full route', () => {
  it('autopilot serves every station within 0.5 m and without intervention', () => {
    const { sim, legs } = runLine();
    console.log('legs (s)', legs.map((t) => t.toFixed(0)).join(' '), 'total', sim.time.toFixed(0));
    console.log('errors (m)', sim.results.map((r) => r.record.error.toFixed(2)).join(' '), 'decel', sim.results.map((r) => r.record.stopDecel.toFixed(2)).join(' '));
    expect(sim.finished).toBe(true);
    expect(sim.results.map((r) => r.record.station)).toEqual(STATIONS.slice(1).map((s) => s.name));
    expect(sim.atp.interventions).toBe(0);
    for (const r of sim.results) expect(Math.abs(r.record.error)).toBeLessThan(0.5);
    expect(timetable()).toHaveLength(STATIONS.length);
  });
  it('keeps its distance from a delayed train in front', () => {
    const lead = new LeadTrain(110, 3, 90);
    let closest = Infinity;
    const { sim } = runLine(1800, lead, (s) => {
      lead.step(STEP);
      closest = Math.min(closest, lead.tail() - s.train.s);
    });
    console.log('closest', closest.toFixed(0), 'held', sim.time.toFixed(0));
    expect(sim.finished).toBe(true);
    expect(closest).toBeGreaterThan(30);
    expect(sim.atp.interventions).toBe(0);
  });
});
