import { describe, expect, it } from 'vitest';
import { STATIONS } from '../src/route/yellowLine';
import { Doorways, PLACES, TrainLoad, type Call } from '../src/sim/boarding';
import { PlatformPeople, TICK } from '../src/sim/crowd';
import { BODY, PlatformMap } from '../src/sim/platform-map';
import { platformPlan, stopAt } from '../src/world/platform-plan';

const seeded = (s: number) => () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0x100000000; };

/** Runs trains through a station, one every `every` seconds at each edge, and watches everyone. */
function service(station: number, far: boolean, seconds: number, dwell: number, target = 45) {
  const map = new PlatformMap(platformPlan(station, far)), crowd = new PlatformPeople(map, seeded(5 + station), target), doorways = new Doorways(), every = 150, run = 34, travel = 2.8; crowd.populate();
  const loads: (TrainLoad | undefined)[] = map.plan.edges.map(() => undefined), s = STATIONS[station], stats = { on: 0, off: 0, trains: 0, late: 0 }; let id = 1;
  for (let t = 0; t < seconds; t += TICK) {
    crowd.step(); for (const l of loads) l?.step();
    map.plan.edges.forEach((e, k) => {
      const u = (t + k * 70) % every, stood = u - run, shut = stood - dwell; if (u < TICK && !loads[k]) { loads[k] = new TrainLoad(id++, e.way, seeded(id * 7)); loads[k]!.fill(20, station, () => 0); stats.trains++; } const load = loads[k]; if (!load) return;
      if (u > run + dwell + travel + 3) { // it leaves with whoever is aboard
        for (const p of load.riders) if (p.state !== 'ride') throw new Error(`${s.name}: someone was still in the doorway as the train left`); crowd.trains[k].coming = false; doorways.forget(load.id); loads[k] = undefined; return; }
      const doors = Math.max(0, Math.min(1, (stood - 0.8) / travel, 1 - shut / travel)), stopped = stood >= 0, call: Call = { platform: crowd, edge: k, load, station, front: stopAt(station, e.way), side: s.doors === 'right' ? 1 : -1, doors, left: Math.max(0, dwell - stood), coming: !stopped, near: stood > -14, stopped };
      doorways.step(call);
      if (shut > 0 && doors < 0.45) { const all = [...crowd.people, ...load.riders].filter((p) => p.state === 'cross' && p.ride?.train === load.id); if (all.length) throw new Error(`${s.name}: ${all.length} in a doorway with the doors ${(doors * 100).toFixed(0)}% open`); }
      const taken = load.riders.filter((p) => p.ride!.place >= 0).map((p) => `${p.ride!.coach}/${p.ride!.place}`); if (new Set(taken).size !== taken.length) throw new Error('two people in one place');
    });
    for (const p of crowd.people) if (p.state !== 'cross' && !(p.way && !p.path.length) && !map.walkable(p.c, p.a, BODY - 0.001)) throw new Error(`${s.name}: ${p.state} outside`);
    if (crowd.people.length !== crowd.arrived + crowd.alighted - crowd.departed - crowd.boarded) throw new Error(`${s.name}: someone is missing`);
  }
  stats.on = crowd.boarded; stats.off = crowd.alighted; return { stats, crowd };
}

describe('boarding', () => {
  it('gets people off, then on, with every doorway clear before the doors shut, at every kind of station', () => {
    for (const [i, far] of [[0, false], [2, false], [5, true], [6, false], [9, false], [9, true], [15, false], [22, false], [36, true]] as const) {
      const { stats } = service(i, far, 1800, 20); expect(stats.trains).toBeGreaterThan(10); expect(stats.on / stats.trains, `${STATIONS[i].name} on`).toBeGreaterThan(10); expect(stats.off / stats.trains, `${STATIONS[i].name} off`).toBeGreaterThan(6);
    }
  }, 120_000);
  it('copes with a rush-hour crowd', () => { const { stats, crowd } = service(15, false, 1800, 26, 70); expect(stats.on / stats.trains).toBeGreaterThan(20); expect(crowd.people.length).toBeLessThan(130); }, 60_000);
  it('has places nobody else can take', () => { const l = new TrainLoad(1, 1, seeded(3)); l.fill(60, 4, () => 0); for (let c = 0; c < 8; c++) { const here = l.riders.filter((p) => p.ride!.coach === c); expect(new Set(here.map((p) => p.ride!.place)).size).toBe(here.length); expect(here.length).toBeLessThanOrEqual(PLACES.length); } expect(l.riders.every((p) => p.ride!.to >= 4 && p.ride!.to < STATIONS.length)).toBe(true); });
});
