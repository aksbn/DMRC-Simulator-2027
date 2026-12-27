import { describe, expect, it } from 'vitest';
import { STEP } from '../src/sim/autopilot';
import { CabSystems, VIGILANCE } from '../src/sim/cab-systems';
import { Sim } from '../src/sim/sim';
import { hint } from '../src/ui/hints';

describe('hints', () => {
  const sim = new Sim({ start: 5, end: 8 }), cab = new CabSystems(sim);
  const run = (s: number, lever = 0) => { for (let t = 0; t < s; t += STEP) { cab.step(STEP, lever); sim.step(STEP); } };
  it('lead the driver through a departure, an alarm and an arrival', () => {
    expect(hint(sim, -7, cab)).toMatch(/boarding/);
    run(12.1, -1); expect(hint(sim, -7, cab)).toMatch(/Close the doors with C/);
    sim.closeDoors(); run(4, -1); expect(hint(sim, -7, cab)).toMatch(/parking brake with J/);
    cab.toggleParking(); expect(hint(sim, -7, cab)).toMatch(/Add power/);
    cab.toggleKey(); expect(hint(sim, -7, cab)).toMatch(/master key/); cab.toggleKey(); cab.toggleParking();
    run(14, 1); cab.touch(); run(VIGILANCE.quiet + 1); expect(hint(sim, 0, cab)).toMatch(/press B/); cab.touch();
    run(60, -1);
    cab.nextMode(); expect(cab.mode).toBe('ATO'); expect(hint(sim, 0, cab)).toMatch(/Press G/);
    expect(cab.startAto()).toBeNull(); run(130);
    expect(hint(sim, 0, cab)).toMatch(/Open the left doors with Q/);
  });
});
