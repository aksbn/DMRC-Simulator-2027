import { describe, expect, it } from 'vitest';
import { STATIONS } from '../src/route/yellowLine';
import { STEP } from '../src/sim/autopilot';
import { CabSystems, RM_LIMIT, VIGILANCE } from '../src/sim/cab-systems';
import { Sim } from '../src/sim/sim';

const make = () => { const sim = new Sim({ start: 11, end: 14 }), cab = new CabSystems(sim); return { sim, cab }; };
const run = (o: ReturnType<typeof make>, seconds: number, lever = 0, each?: () => void) => {
  for (let t = 0; t < seconds; t += STEP) { o.cab.step(STEP, lever); o.sim.step(STEP); each?.(); }
};
const depart = (o: ReturnType<typeof make>) => { run(o, 12.1, -1); o.sim.closeDoors(); run(o, 4, -1); };

describe('cab start-up', () => {
  it('will not move until the parking brake is off', () => {
    const o = make(); depart(o);
    run(o, 5, 1); expect(o.sim.train.v).toBe(0);
    expect(o.cab.toggleParking()).toBeNull();
    run(o, 5, 1); expect(o.sim.train.v).toBeGreaterThan(1);
    expect(o.cab.toggleParking()).toMatch(/stopped/);
    expect(o.cab.toggleKey()).toMatch(/stopped/);
  });
  it('is dead with the key off', () => {
    const o = make(); o.cab.toggleParking(); depart(o); o.cab.toggleKey();
    run(o, 5, 1); expect(o.sim.train.v).toBe(0);
    expect(o.cab.nextMode()).toMatch(/key/);
  });
});

describe('driving modes', () => {
  it('RM holds the train near 25 km/h', () => {
    const o = make(); o.cab.toggleParking(); depart(o);
    while (o.cab.mode !== 'RM') o.cab.nextMode();
    let top = 0;
    run(o, 40, 1, () => { top = Math.max(top, o.sim.train.speedKmh); });
    expect(top).toBeGreaterThan(RM_LIMIT); expect(top).toBeLessThan(RM_LIMIT + 9);
  });
  it('ATO waits for the driver, runs to the next marker and leaves the doors to the driver', () => {
    const o = make(); o.cab.toggleParking(); while (o.cab.mode !== 'ATO') o.cab.nextMode();
    expect(o.cab.startAto()).toMatch(/boarding/);
    depart(o); run(o, 5); expect(o.sim.train.v).toBe(0);
    expect(o.cab.startAto()).toBeNull();
    run(o, 130);
    expect(o.sim.train.stopped).toBe(true); expect(Math.abs(o.sim.toMarker)).toBeLessThan(0.5);
    expect(o.sim.doors.closed).toBe(true); expect(o.cab.atoRunning).toBe(false);
    expect(o.cab.startAto()).toMatch(/Open the doors/);
    expect(o.sim.openDoors(STATIONS[12].doors)).toBeNull();
  });
  it('gives the train back when the driver takes the lever', () => {
    const o = make(); o.cab.toggleParking(); while (o.cab.mode !== 'ATO') o.cab.nextMode();
    depart(o); o.cab.startAto(); run(o, 15);
    expect(o.cab.takeOver()).toBe(true); expect(o.cab.mode).toBe('CM');
  });
});

describe('vigilance', () => {
  it('alerts, then stops the train, unless the driver responds', () => {
    const o = make(); o.cab.toggleParking(); depart(o); run(o, 12, 1); o.cab.touch();
    run(o, VIGILANCE.quiet - 1); expect(o.cab.vigilance).toBe('ok');
    run(o, 2); expect(o.cab.vigilance).toBe('alert');
    o.cab.touch(); run(o, 2); expect(o.sim.train.emergency).toBe(false);
    const p = make(); p.cab.toggleParking(); depart(p); run(p, 12, 1); p.cab.touch();
    run(p, VIGILANCE.quiet + VIGILANCE.grace + 0.5); expect(p.sim.train.emergency).toBe(true);
  });
});
