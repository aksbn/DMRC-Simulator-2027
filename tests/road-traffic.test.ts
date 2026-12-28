import { describe, expect, it } from 'vitest';
import { CYCLE, lightAt, RoadTraffic, TICK, touching, type Vehicle } from '../src/sim/road-traffic';
import { LANE, ROAD_HALF, MEDIAN_HALF } from '../src/world/city/frames';
import { crossings, roadPlan, streets } from '../src/world/city/streets';

const seeded = (s: number) => () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0x100000000; };
const KERB = ROAD_HALF - MEDIAN_HALF - 0.25 - LANE / 2;

describe('street plan', () => {
  it('gives every stretch of road side streets, signals and bus stops on both sides', () => {
    expect(streets).toHaveLength(2);
    for (const s of streets) for (const way of [1, -1] as const) { expect(s.mouths[way].length).toBeGreaterThan(30); expect(s.signals[way].length).toBeGreaterThan(3); expect(s.stops[way].length).toBeGreaterThan(5); for (let i = 1; i < s.signals[way].length; i++) expect(s.signals[way][i].stop - s.signals[way][i - 1].stop).toBeGreaterThan(200); }
    expect(crossings.length).toBeGreaterThan(40);
  });
  it('joins every side street to the kerb lane without a kink', () => {
    for (const s of streets) for (const way of [1, -1] as const) for (const m of s.mouths[way]) for (const t of [m.out, m.into]) {
      const i = t === m.out ? 0 : t.q.length - 1; expect(Math.abs(t.q[i] - 2 * LANE)).toBeLessThan(0.3); expect(t.length).toBeGreaterThan(40);
      for (let k = 1; k < t.x.length; k++) { expect(Math.hypot(t.x[k] - t.x[k - 1], t.z[k] - t.z[k - 1])).toBeLessThan(0.9); expect(t.hx[k] * t.hx[k - 1] + t.hz[k] * t.hz[k - 1]).toBeGreaterThan(0.35); }
    }
  });
});

describe('road traffic', () => {
  it.each([[0, 700, 0.9], [0, 5200, 0.6], [1, 34500, 0.9], [1, 46800, 0.3]])('keeps its distance, its lanes and the law on road %i at %i m', (road, at, busy) => {
    const eye = { x: 0, z: 0, hx: 0, hz: 0 }, away = (x: number, z: number) => Math.hypot(x - eye.x, z - eye.z), hidden = (x: number, z: number) => away(x, z) < 150, t = new RoadTraffic(streets[road], roadPlan, seeded(at), hidden); t.busy = busy; let s = at, moved = 0, crowd = 0, n = 0, still = new Map<number, number>(), worst = 0, turned = 0, joined = 0, shifts = 0; const was = new Map<number, Vehicle['on']>(), lane = new Map<number, number>();
    for (let k = 0; k < 420 / TICK; k++) {
      // The train runs, then stands at a station, by turns.
      s += (Math.floor(k / 600) % 2 ? 0 : 14) * TICK; roadPlan.place(1, s, -2, eye); t.look(s, 380, 650); t.step(); crowd += t.vehicles.length; n++;
      const here = new Set(t.vehicles.map((v) => v.id)); for (const id of was.keys()) if (!here.has(id)) { was.delete(id); still.delete(id); lane.delete(id); }
      for (const v of t.vehicles) {
        const on = was.get(v.id); if (!on && k > 0) expect(away(v.x, v.z), `${v.name} appeared in view`).toBeGreaterThan(147); if (on === 'road' && v.on === 'out') turned++; if (on === 'into' && v.on === 'road') joined++; if (lane.has(v.id) && lane.get(v.id) !== v.lane) shifts++; lane.set(v.id, v.lane); was.set(v.id, v.on);
        if (on) expect(Math.hypot(v.x - v.px, v.z - v.pz), `${v.name} jumped`).toBeLessThan(2.2); moved += Math.hypot(v.x - v.px, v.z - v.pz);
        const held = v.v < 0.2 ? (still.get(v.id) ?? 0) + TICK : 0; still.set(v.id, held); if (v.on !== 'out') worst = Math.max(worst, held);
        if (v.on === 'road') { expect(v.q - v.kind.width / 2).toBeGreaterThan(-LANE / 2 - 0.35); expect(v.q + v.kind.width / 2).toBeLessThan(KERB + 0.25); }
      }
      if (k % 5 === 0) for (const way of [1, -1] as const) { const row = t.vehicles.filter((v) => v.way === way && (v.on === 'road' || v.q < KERB)).sort((a, b) => a.u - b.u); for (let i = 0; i < row.length; i++) for (let j = i + 1; j < row.length && row[j].u - row[i].u < 16; j++) if (touching(row[i], row[j], -0.02)) throw new Error(`${row[i].name} (${row[i].on}) and ${row[j].name} (${row[j].on}) overlap at ${row[i].u.toFixed(1)}, second ${(k * TICK).toFixed(1)}`); }
    }
    if (process.env.TELL) console.log(road, at, 'vehicles', (crowd / n).toFixed(0), 'mean speed', (moved / (crowd * TICK)).toFixed(1), 'turned in', joined, 'turned off', turned, 'lane changes', shifts, 'longest wait', worst.toFixed(0));
    expect(t.offences).toBe(0); expect(worst).toBeLessThan(150); expect(turned).toBeGreaterThan(3); expect(joined).toBeGreaterThan(3); expect(shifts).toBeGreaterThan(10); expect(moved / (crowd * TICK)).toBeGreaterThan(2.5);
  }, 120000);
  it('sends buses to their stops and autos to the kerb', () => {
    const t = new RoadTraffic(streets[0], roadPlan, seeded(5), () => false), buses = new Set<number>(), autos = new Set<number>(); t.busy = 0.8; t.look(5200, 380, 650);
    for (let k = 0; k < 3000; k++) { t.step(); for (const v of t.vehicles) if (v.halt && v.v < 0.1 && Math.abs(v.halt.u - v.u) < 1.6) { if (v.name === 'bus') { buses.add(v.id); expect(t.road.stops[v.way].some((u) => Math.abs(u - v.u) < 5)).toBe(true); } else autos.add(v.id); } }
    expect(buses.size).toBeGreaterThan(2); expect(autos.size).toBeGreaterThan(5);
  }, 60000);
  it('runs each signal through green, amber and red', () => { const seen = { green: 0, amber: 0, red: 0 }; for (let t = 0; t < CYCLE; t++) seen[lightAt({ stop: 0, beat: 0.3 }, t).light]++; expect(seen).toEqual({ green: 44, amber: 3, red: 31 }); });
});
