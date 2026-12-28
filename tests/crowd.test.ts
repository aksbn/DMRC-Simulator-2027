import { describe, expect, it } from 'vitest';
import { STATIONS } from '../src/route/yellowLine';
import { PlatformPeople, TICK } from '../src/sim/crowd';
import { BODY, EDGE_COMFORT, EDGE_LIMIT, PlatformMap } from '../src/sim/platform-map';
import { platformPlan, stopAt } from '../src/world/platform-plan';

const seeded = (s: number) => () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0x100000000; };
const all = STATIONS.flatMap((s, i) => (s.platform === 'island' ? [[i, false] as const] : [[i, false] as const, [i, true] as const]));

describe('platform map', () => {
  it('has room to stand at every door, stairs that can be reached, and comfortable places', () => {
    for (const [i, far] of all) {
      const plan = platformPlan(i, far), map = new PlatformMap(plan), r = seeded(i + 1); expect(plan.ways.length).toBeGreaterThan(0);
      for (const w of plan.ways) { const [c, a] = w.points[0]; expect(map.walkable(c, a), `${STATIONS[i].name} stairs`).toBe(true); const path = map.route({ c: map.c0 + 3, a: map.a0 + 1.2 }, { c, a }); expect(path.length).toBeLessThan(9); const end = path[path.length - 1]; expect(Math.hypot(end.c - c, end.a - a)).toBeLessThan(0.01); }
      for (let k = 0; k < 60; k++) { const s = map.spot(r); expect(map.walkable(s.c, s.a)).toBe(true); expect(map.edgeDistance(s.a)).toBeGreaterThan(EDGE_COMFORT - 0.01); }
    }
  });
  it('holds any point inside the limits', () => { const r = seeded(9); for (const [i, far] of all) { const map = new PlatformMap(platformPlan(i, far)); for (let k = 0; k < 400; k++) { const h = map.hold(map.c0 + (r() * 1.2 - 0.1) * 185, map.a0 + (r() * 2 - 0.5) * (map.a1 - map.a0)); expect(map.walkable(h.c, h.a), STATIONS[i].name).toBe(true); } } });
});

describe('people on the platform', () => {
  it('stay inside for half an hour at every station, and leave only by the stairs', () => {
    for (const [i, far] of all) {
      const map = new PlatformMap(platformPlan(i, far)), crowd = new PlatformPeople(map, seeded(77 + i), 45); crowd.populate(); const here = new Map(crowd.people.map((p) => [p.id, p]));
      for (let t = 0; t < 1800; t += TICK) {
        // A train is due every few minutes, so queues form and break up.
        for (const [k, e] of map.plan.edges.entries()) { crowd.trains[k].coming = (t + k * 90) % 180 < 45; crowd.trains[k].front = stopAt(i, e.way); }
        crowd.step();
        for (const p of crowd.people) { if (p.way && !p.path.length) continue; if (!map.walkable(p.c, p.a, BODY - 0.001)) throw new Error(`${STATIONS[i].name}: person ${p.id} (${p.state}) stood outside at ${p.c.toFixed(2)}, ${p.a.toFixed(2)}`); if (Math.hypot(p.c - p.pc, p.a - p.pa) > 0.9) throw new Error(`${STATIONS[i].name}: person ${p.id} (${p.state}) jumped`); }
        const now = new Set(crowd.people.map((p) => p.id)); for (const [id, p] of here) if (!now.has(id)) { if (p.state !== 'leave' || Math.abs(p.y) < 4) throw new Error(`person ${id} vanished while ${p.state}`); here.delete(id); } for (const p of crowd.people) here.set(p.id, p);
      }
      expect(crowd.arrived - crowd.departed).toBe(crowd.people.length); expect(crowd.people.length).toBeGreaterThan(36); expect(crowd.people.length).toBeLessThan(72); expect(crowd.departed).toBeGreaterThan(20);
    }
  }, 240_000);
  it('are held at the edge when pushed, then walk back in', () => {
    const map = new PlatformMap(platformPlan(5)), crowd = new PlatformPeople(map, seeded(3), 30); crowd.populate(); const p = crowd.people.find((q) => q.state === 'stay')!;
    for (let k = 0; k < 200; k++) crowd.push(p, 0, -0.2); expect(map.edgeDistance(p.a)).toBeGreaterThanOrEqual(EDGE_LIMIT - 1e-6); expect(map.edgeDistance(p.a)).toBeLessThan(EDGE_LIMIT + 0.25);
    for (let t = 0; t < 12; t += TICK) crowd.step(); expect(map.edgeDistance(p.a)).toBeGreaterThan(0.85); expect(crowd.people).toContain(p);
  });
  it('line up beside the doors, leaving the middle clear', () => {
    const map = new PlatformMap(platformPlan(6)), crowd = new PlatformPeople(map, seeded(5), 60); crowd.populate(); crowd.trains[0] = { coming: true, front: stopAt(6, 1) }; for (let t = 0; t < 40; t += TICK) crowd.step();
    const waiting = crowd.people.filter((p) => p.state === 'queue' && !p.path.length); expect(waiting.length).toBeGreaterThan(24); const slots = new Set(crowd.people.filter((p) => p.door).map((p) => JSON.stringify(p.door))); expect(slots.size).toBe(crowd.people.filter((p) => p.door).length);
  });
});
