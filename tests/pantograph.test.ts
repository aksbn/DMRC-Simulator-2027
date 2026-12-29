import { describe, expect, it } from 'vitest';
import { STATIONS } from '../src/route/yellowLine';
import { CabSystems, PANTOGRAPH_TIME } from '../src/sim/cab-systems';
import { Sim } from '../src/sim/sim';

const DT = 1 / 60;

describe('pantographs', () => {
  it('fold when the key is off, and give power only once back on the wire', () => {
    const sim = new Sim({ start: 5, end: STATIONS.length - 1 }), sys = new CabSystems(sim), said: string[] = [], run = (s: number) => { for (let t = 0; t < s; t += DT) { const w = sys.power(DT); if (w) said.push(w); } };
    sys.prepare(); run(1); expect(said).toEqual([]); expect(sim.interlock).toBe(false);
    sys.toggleKey(); run(PANTOGRAPH_TIME + 0.2); expect(sys.pantograph).toBe(0); expect(sim.interlock).toBe(true);
    sys.prepare(); run(1); expect(sim.interlock).toBe(true); run(PANTOGRAPH_TIME); expect(sys.pantograph).toBe(1); expect(sim.interlock).toBe(false);
    expect(said).toEqual(['folding', 'down', 'rising', 'up']);
  });
});
