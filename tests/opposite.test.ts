import { describe, expect, it } from 'vitest';
import { STATIONS, TRAIN } from '../src/route/yellowLine';
import { HEADWAY, northStop, OppositeTraffic, type OtherTrain } from '../src/sim/opposite';

const blank = (): OtherTrain => ({ id: 0, front: 0, speed: 0, next: -1, away: 0, left: 0, station: -1, doors: { position: 0, side: 'left' }, gap: 0, light: 1 });

/** Times at which trains start from a station, watched from the platform. */
function departuresAt(station: number, seed: number, from = 0, until = 7200, peak = 3600) {
  const traffic = new OppositeTraffic(seed, peak), times: number[] = [], standing = new Set<number>();
  for (let t = from; t < until; t += 0.5) {
    traffic.update(t, STATIONS[station].chainage);
    for (const o of traffic.near) { if (o.station === station) standing.add(o.id); else if (standing.delete(o.id)) times.push(t); }
  }
  return times;
}

describe('trains the other way', () => {
  it('run at 2 min 18 s to 3 min 52 s, with variety, at every kind of station', () => {
    for (const station of [2, 6, 11, 20, 33]) for (const seed of [1, 22, 333]) {
      const t = departuresAt(station, seed), gaps = t.slice(1).map((x, i) => x - t[i]);
      expect(gaps.length).toBeGreaterThan(28);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(HEADWAY.min - 1);
      expect(Math.max(...gaps)).toBeLessThanOrEqual(HEADWAY.max + 1);
      expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(25);
    }
  });
  it('run closer together in the peak than after it', () => {
    const mean = (a: number[]) => (a[a.length - 1] - a[0]) / (a.length - 1);
    expect(mean(departuresAt(15, 5, 0, 5000, 9000))).toBeLessThan(mean(departuresAt(15, 5, 0, 5000, -5000)) - 25);
  });
  it('move smoothly north, stop inside every platform and open the correct doors', () => {
    const traffic = new OppositeTraffic(9), o = blank(), k = 0;
    const served = new Set<number>(); let last = NaN, lastV = 0;
    for (let t = -9000; t < 1000; t += 0.25) {
      if (!traffic.at(k, t, o)) continue;
      if (!Number.isNaN(last)) { expect(last - o.front).toBeGreaterThanOrEqual(-1e-6); expect(last - o.front).toBeLessThan(6.3); expect(Math.abs(o.speed - lastV)).toBeLessThan(0.45); }
      last = o.front; lastV = o.speed; expect(o.speed).toBeLessThan(23);
      if (o.station >= 0) { expect(o.front).toBeCloseTo(northStop(o.station), 3); expect(o.speed).toBe(0); expect(o.doors.side).toBe(STATIONS[o.station].doors); if (o.doors.position === 1) served.add(o.station); }
      else expect(o.doors.position).toBe(0);
    }
    expect(served.size).toBe(STATIONS.length);
    for (let i = 0; i < STATIONS.length; i++) { expect(northStop(i)).toBeGreaterThan(STATIONS[i].chainage - 179); expect(northStop(i) + TRAIN.length).toBeLessThan(STATIONS[i].chainage + 6); }
  });
  it('sometimes flash or sound the horn, never when a wall is between the tracks, and answer a greeting', () => {
    const meet = (canSee: boolean, greet = false) => {
      let flashes = 0, horns = 0, met = 0, replies = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const traffic = new OppositeTraffic(seed, 3600, () => canSee), seen = new Set<number>(), lit = new Set<number>();
        for (let t = 0; t < 1500; t += 0.1) {
          traffic.update(t, 5000 + t * 14);
          for (const o of traffic.near) { if (o.gap < 0) seen.add(o.id); if (o.light < 1) lit.add(o.id); }
          if (greet && Math.abs(t % 40) < 0.05) traffic.greet('horn', t);
          const h = traffic.drain(); horns += h.length; replies += h.filter((e) => e.blasts.length === 2 && e.blasts[0] === 0.3).length;
        }
        met += seen.size; flashes += lit.size;
      }
      return { flashes, horns, met, replies };
    };
    const open = meet(true), walled = meet(false);
    expect(open.met).toBeGreaterThan(100);
    expect(open.flashes / open.met).toBeGreaterThan(0.2); expect(open.flashes / open.met).toBeLessThan(0.62);
    expect(open.horns / open.met).toBeGreaterThan(0.12); expect(open.horns / open.met).toBeLessThan(0.45);
    expect(walled.flashes + walled.horns).toBe(0);
    expect(meet(true, true).replies).toBeGreaterThan(5);
  });
});
