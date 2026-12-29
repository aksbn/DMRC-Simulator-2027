import { describe, expect, it } from 'vitest';
import { STATIONS } from '../src/route/yellowLine';
import { type Call, Doorways, TrainLoad } from '../src/sim/boarding';
import { isWoman, PlatformPeople, TICK, WOMENS_DOORS } from '../src/sim/crowd';
import { PlatformMap } from '../src/sim/platform-map';
import people from '../src/world/people.json';
import { GATED } from '../src/world/platform-gates';
import { platformPlan, stopAt } from '../src/world/platform-plan';

const chance = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

describe('the first coach', () => {
  it.each([5, 12, 15, 27])('takes only women at station %i, while men still board the rest', (station) => {
    const random = chance(31 + station), choose = () => Math.floor(random() * people.people.length), platform = new PlatformPeople(new PlatformMap(platformPlan(station)), random, 60, choose), load = new TrainLoad(-1, 1, random), doors = new Doorways(); platform.populate(); load.fill(14, station, choose);
    const side = STATIONS[station].doors === 'right' ? 1 : -1, edge = platform.map.plan.edges.findIndex((e) => e.way === 1); let men = 0;
    const check = () => { for (const p of load.riders) if (p.ride!.coach === 0) expect(isWoman(p.look)).toBe(true); else if (!isWoman(p.look)) men++; for (const p of platform.people) if (p.door?.edge === edge && p.door.door < WOMENS_DOORS) expect(isWoman(p.look)).toBe(true); };
    for (let round = 0; round < 3; round++) for (let t = 0; t < 70; t += TICK) {
      const stopped = t > 25 && t < 50, call: Call = { platform, edge, load, station, front: stopAt(station, 1), side, doors: stopped && t > 27 && t < 47 ? 1 : 0, left: Math.max(0, 47 - t), coming: t < 25, near: t > 15, stopped };
      doors.step(call); platform.step(); load.step(); if (Math.round(t / TICK) % 20 === 0) check();
    }
    expect(men).toBeGreaterThan(0); expect(load.riders.some((p) => p.ride!.coach === 0)).toBe(true); expect(platform.boarded).toBeGreaterThan(3);
  });
  it('has gates at the six stations that have them', () => { expect([...GATED].every((n) => STATIONS.some((s) => s.name === n))).toBe(true); expect(GATED.size).toBe(6); });
});
