import { describe, expect, it } from 'vitest';
import { LINE, STATIONS, TRAIN } from '../src/route/yellowLine';
import { curvatureAt, elevationAt, gradientAt, lineLimitAt, positionAt, structureAt, TRACK_END, TRACK_START } from '../src/route/track';
import { Atp, supervise } from '../src/sim/atp';
import { LeadTrain, runLine, STEP } from '../src/sim/autopilot';
import { TrainPhysics } from '../src/sim/physics';
import { scoreStop, type StopRecord } from '../src/sim/scoring';
import { Sim } from '../src/sim/sim';
import { PLATFORM, stationAt, TUNNEL } from '../src/world/layout';

const run = (seconds: number, f: () => void) => { for (let t = 0; t < seconds; t += STEP) f(); };

describe('route', () => {
  it('has all 37 stations, in order, with the published mix of levels and platforms', () => {
    expect(STATIONS).toHaveLength(37);
    expect(STATIONS[0].name).toBe('Samaypur Badli');
    expect(STATIONS[36].name).toBe('Millennium City Centre Gurugram');
    expect(STATIONS.map((s) => (s.elevated ? 'E' : 'U')).join('')).toBe('E'.repeat(7) + 'U'.repeat(20) + 'E'.repeat(10));
    expect(STATIONS.filter((s) => s.platform === 'island').map((s) => STATIONS.indexOf(s) + 1)).toEqual([3, 12, 13, 14, 15, 16, 17, 19, 20, 21, 22, 23, 24, 25, 26, 27]);
    STATIONS.slice(1).forEach((s, i) => expect(s.chainage - STATIONS[i].chainage).toBeGreaterThan(600));
    expect(STATIONS[36].chainage).toBeGreaterThan(46500);
    expect(STATIONS[36].chainage).toBeLessThan(49500);
  });
  it('is continuous and true to scale', () => {
    let a = positionAt(TRACK_START + 10);
    for (let c = TRACK_START + 11; c < TRACK_END - 10; c++) {
      const b = positionAt(c), d = Math.hypot(b.x - a.x, b.z - a.z);
      if (d < 0.88 || d > 1.05) throw new Error(`step of ${d.toFixed(2)} m at ${c}`);
      a = b;
    }
  });
  it('has drivable curves, gradients and limits, and level platforms', () => {
    for (let c = TRACK_START + 40; c < TRACK_END - 40; c += 5) {
      if (Math.abs(curvatureAt(c)) > 1 / 120) throw new Error(`radius ${(1 / curvatureAt(c)).toFixed(0)} at ${c}`);
      if (Math.abs(gradientAt(c)) > 0.042) throw new Error(`gradient ${gradientAt(c)} at ${c}`);
      if (lineLimitAt(c) < 35 || lineLimitAt(c) > LINE.maxSpeed) throw new Error(`limit ${lineLimitAt(c)} at ${c}`);
    }
    for (const s of STATIONS) for (let d = -180; d <= 8; d += 4) expect(elevationAt(s.chainage + d)).toBeCloseTo(-s.depth, 3);
  });
  it('surfaces exactly twice', () => {
    const kinds: string[] = [];
    for (let c = TRACK_START; c < TRACK_END; c += 5) if (structureAt(c) !== kinds.at(-1)) kinds.push(structureAt(c));
    expect(kinds).toEqual(['viaduct', 'ramp', 'tunnel', 'ramp', 'viaduct']);
  });
  it('finds stations by chainage', () => {
    STATIONS.forEach((s, i) => { expect(stationAt(s.chainage)).toBe(i); expect(stationAt(s.chainage - 178)).toBe(i); expect(stationAt(s.chainage + 60)).toBe(-1); });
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
    const t = new TrainPhysics(STATIONS[1].chainage);
    t.brake = 0; t.v = 20; t.demand = demand; t.emergency = emergency;
    const from = t.s;
    run(60, () => t.step(STEP));
    expect(t.v).toBe(0);
    expect(t.s - from).toBeGreaterThan(min);
    expect(t.s - from).toBeLessThan(max);
  });
  it('holds still on the brake', () => {
    const t = new TrainPhysics(9300);
    run(20, () => t.step(STEP));
    expect(t.s).toBe(9300);
  });
});

describe('speed supervision', () => {
  it('brakes the train when it is driven too fast, then lets go', () => {
    const atp = new Atp();
    expect(atp.step(3500, 40, 9000)).toBe(TRAIN.serviceBrake);
    expect(atp.state).toBe('intervention');
    expect(atp.step(3500, 5, 9000)).toBe(0);
    expect(atp.state).toBe('ok');
  });
  it('allows less speed as the end of authority nears', () => {
    expect(supervise(3600, 3650).permitted).toBeLessThan(supervise(3500, 3650).permitted);
    expect(supervise(3660, 3650).permitted).toBe(0);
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
    expect(sim.openDoors('left')).toBe('not-at-platform');
    sim.train.s = STATIONS[1].chainage - 1;
    expect(sim.openDoors('right')).toBe('wrong-side');
    expect(sim.openDoors('left')).toBeNull();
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
    expect(sim.platformSide).toBe('left');
    expect(sim.openDoors('left')).toBeNull();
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
  it('autopilot serves all 37 stations within 0.5 m and without intervention', () => {
    const { sim } = runLine();
    expect(sim.finished).toBe(true);
    expect(sim.results.map((r) => r.record.station)).toEqual(STATIONS.slice(1).map((s) => s.name));
    expect(sim.atp.interventions).toBe(0);
    for (const r of sim.results) expect(Math.abs(r.record.error)).toBeLessThan(0.5);
  });
  it('can run any part of the line', () => {
    const { sim } = runLine(5, 8);
    expect(sim.results.map((r) => r.record.station)).toEqual(['Model Town', 'Guru Tegh Bahadur Nagar', 'Vishwavidyalaya']);
    expect(() => new Sim({ start: 4, end: 4 })).toThrow();
  });
  it('keeps its distance from a delayed train in front', () => {
    const lead = new LeadTrain(11, 17, 110, 14, 90);
    let closest = Infinity;
    const { sim } = runLine(11, 17, lead, (s) => {
      lead.step(STEP);
      closest = Math.min(closest, lead.tail() - s.train.s);
    });
    expect(sim.finished).toBe(true);
    expect(closest).toBeGreaterThan(30);
    expect(sim.atp.interventions).toBe(0);
  });
});
