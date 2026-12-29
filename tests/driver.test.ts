import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STATIONS } from '../src/route/yellowLine';
import { Autopilot, STEP, timetable } from '../src/sim/autopilot';
import { DriverMoves, GESTURES, NEAR_STOP, type Duty, type Gesture } from '../src/sim/driver-moves';
import { Sim } from '../src/sim/sim';
import shape from '../src/world/driver.json';

/** Repeatable chance. */
const chance = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const cruising: Duty = { notch: 1, moving: true, toStop: 5000, serving: false, doorsOpen: false, doorSide: 'left', emergency: false, horn: false };
const needsRight = (g: Gesture | null) => !!g && /right|both/.test(GESTURES[g].hands);
/** Runs until a habit that needs the right hand is fully under way. */
function busyHand(m: DriverMoves) { for (let t = 0; t < 600; t += STEP) { m.step(STEP, cruising); if (needsRight(m.gesture) && m.weight > 0.99) return; } throw new Error('He never moved'); }

describe('the driver seen from outside', () => {
  it('shows every habit on a long quiet run, never the same one twice running, and rests in between', () => {
    const m = new DriverMoves(chance(5)), seen: Gesture[] = []; let still = 0, was: Gesture | null = null, steps = 0;
    for (let t = 0; t < 1800; t += STEP, steps++) { m.step(STEP, cruising); if (m.gesture && m.gesture !== was) seen.push(m.gesture); if (!m.gesture) still++; was = m.gesture; }
    expect(new Set(seen).size).toBe(Object.values(GESTURES).filter((g) => g.often).length);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1]);
    expect(still / steps).toBeGreaterThan(0.45); expect(still / steps).toBeLessThan(0.85);
  });

  it.each<[string, Partial<Duty>]>([['braking', { notch: -3 }], ['a stop comes near', { toStop: NEAR_STOP - 1 }], ['the lever is worked', { notch: 4 }], ['an emergency', { emergency: true }]])('puts his hand back on the lever at once for %s', (_, change) => {
    const m = new DriverMoves(chance(9)); busyHand(m); for (let t = 0; t < 0.4; t += STEP) m.step(STEP, { ...cruising, ...change }); expect(m.weight).toBe(0);
  });

  it('never jumps: he eases into and out of everything', () => {
    const m = new DriverMoves(chance(3)); let was = 0; for (let t = 0; t < 900; t += STEP) { m.step(STEP, { ...cruising, notch: Math.floor(t / 13) % 5 === 4 ? -2 : 1 }); expect(Math.abs(m.weight - was)).toBeLessThan(0.1); was = m.weight; }
  });

  it('keeps to his duties over a real run', () => {
    const sim = new Sim({ allowed: timetable(), start: 5, end: 11 }), pilot = new Autopilot(sim), m = new DriverMoves(chance(11)), seen = new Set<Gesture>(); let points = 0, was: Gesture | null = null, late = 0;
    for (let i = 0; i < 3600 / STEP && !sim.finished; i++) {
      pilot.step(STEP); sim.step(STEP); const d = sim.train.demand, notch = Math.round(d > 0 ? d * 4 : d * 7);
      const duty: Duty = { notch, moving: !sim.train.stopped, toStop: sim.toMarker, serving: sim.serving, doorsOpen: sim.doors.state === 'open' || sim.doors.state === 'opening', doorSide: sim.doors.side, emergency: sim.train.emergency, horn: false };
      m.step(STEP, duty); if (m.gesture) seen.add(m.gesture); if (m.gesture === 'point' && was !== 'point') points++; was = m.gesture;
      // Coming into a station his right hand is on the lever.
      const settling = duty.moving && !duty.serving && duty.toStop < NEAR_STOP - 20 && duty.toStop > 0; if (settling && needsRight(m.gesture) && m.gesture !== 'point') { late += STEP; expect(late).toBeLessThan(0.5); } else late = 0;
    }
    expect(sim.finished).toBe(true); expect(points).toBe(11 - 5); for (const g of ['press', 'platform', 'point'] as const) expect(seen).toContain(g); expect(seen.size).toBeGreaterThan(6);
    expect(STATIONS[sim.station].name).toBe(STATIONS[11].name);
  });

  it('has his files, with every list inside them', () => {
    const size = fs.statSync('public/models/people/driver.bin').size, end = shape.at.at(-1)! + shape.lists.at(-1)! * 2;
    expect(end).toBeLessThanOrEqual(size); expect(size - end).toBeLessThan(4); expect(shape.at.every((x) => x % 4 === 0)).toBe(true); expect(fs.existsSync('public/models/people/driver.webp')).toBe(true);
  });
});
