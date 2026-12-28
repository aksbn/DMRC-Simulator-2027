import { describe, expect, it } from 'vitest';
import { Autopilot, STEP } from '../src/sim/autopilot';
import { TrainPhysics } from '../src/sim/physics';
import { Sim } from '../src/sim/sim';
import { Conditions, WET_LOSS } from '../src/sim/weather';

const run = (c: Conditions, s: number, each?: () => void) => { for (let t = 0; t < s; t += 0.25) { c.step(0.25); each?.(); } };

describe('time of day', () => {
  it('is light in the morning, dark at night, and gets dark during an evening run', () => {
    expect(new Conditions('morning').daylight).toBe(1); expect(new Conditions('night').daylight).toBe(0);
    const c = new Conditions('evening'); const before = c.daylight; expect(before).toBeGreaterThan(0.8);
    run(c, 1800); expect(c.dusk).toBeGreaterThan(0.95);
    run(c, 2000); expect(c.daylight).toBeLessThan(0.02);
  });
  it('has the sun in the east in the morning and low in the west in the evening', () => {
    const [mx, my] = new Conditions('morning').sun, [ex, ey] = new Conditions('evening').sun;
    expect(mx).toBeGreaterThan(0.5); expect(ex).toBeLessThan(-0.8); expect(ey).toBeLessThan(my / 2);
  });
  it('runs peak service early and thinner service at night', () => {
    expect(new Conditions('morning').peakUntil).toBe(3600); expect(new Conditions('evening').peakUntil).toBe(3 * 3600); expect(new Conditions('night').peakUntil).toBeLessThan(0);
  });
});

describe('weather', () => {
  it('starts as chosen, builds and clears gradually, and leaves the ground wet for a while', () => {
    const c = new Conditions('morning', 'clear'); expect([c.fog, c.rain, c.wet]).toEqual([0, 0, 0]);
    c.setWeather('rain'); run(c, 3); expect(c.rain).toBeGreaterThan(0.1); expect(c.rain).toBeLessThan(0.7);
    run(c, 60); expect(c.rain).toBeGreaterThan(0.99); expect(c.wet).toBeGreaterThan(0.95);
    c.setWeather('clear'); run(c, 40); expect(c.rain).toBeLessThan(0.02); expect(c.wet).toBeGreaterThan(0.4);
    run(c, 500); expect(c.wet).toBeLessThan(0.02);
    expect(new Conditions('night', 'fog').fog).toBe(1);
  });
  it('has winter smog that hazes the view without counting as fog or rain', () => {
    const c = new Conditions('morning', 'smog'); expect([c.smog, c.fog, c.rain]).toEqual([1, 0, 0]);
    expect(new Conditions('morning', 'clear').smog).toBeLessThan(0.3); c.setWeather('rain'); run(c, 120); expect(c.smog).toBeLessThan(0.05);
  });
  it('changes by itself when asked to', () => {
    let seed = 1; const c = new Conditions('morning', 'changing', () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; });
    const seen = new Set<string>(); let changes = 0, last = c.weather;
    run(c, 3600, () => { seen.add(c.weather); if (c.weather !== last) { changes++; last = c.weather; } });
    expect(seen.size).toBe(4); expect(changes).toBeGreaterThan(9); expect(changes).toBeLessThan(25);
  });
  it('brings lightning, then thunder, only in rain', () => {
    const count = (w: 'rain' | 'fog') => { const c = new Conditions('night', w); let n = 0, flashes = 0; run(c, 600, () => { n += c.drainThunder().length; if (c.flash > 0.4) flashes++; }); return [n, flashes]; };
    expect(count('rain')[0]).toBeGreaterThan(10); expect(count('rain')[1]).toBeGreaterThan(10); expect(count('fog')).toEqual([0, 0]);
  });
});

describe('wet rails', () => {
  const stop = (grip: number) => { const t = new TrainPhysics(820); t.brake = 0; t.v = 20; t.demand = -1; t.grip = grip; for (let i = 0; i < 6000 && t.v > 0; i++) t.step(STEP); return t.s - 820; };
  it('lengthen braking, but only in the open', () => {
    const c = new Conditions('morning', 'rain'); expect(c.grip(0)).toBe(1); expect(c.grip(1)).toBeCloseTo(1 - WET_LOSS);
    expect(stop(c.grip(1)) / stop(1)).toBeGreaterThan(1.12); expect(stop(c.grip(1)) / stop(1)).toBeLessThan(1.3);
  });
  it('do not stop ATO and the autopilot from halting at the marker', () => {
    const sim = new Sim({ start: 28, end: 33 }), pilot = new Autopilot(sim); sim.train.grip = 1 - WET_LOSS;
    while (!sim.finished && sim.time < 1800) { pilot.step(STEP); sim.step(STEP); }
    expect(sim.finished).toBe(true); expect(sim.atp.interventions).toBe(0);
    for (const r of sim.results) expect(Math.abs(r.record.error)).toBeLessThan(0.5);
  });
});
