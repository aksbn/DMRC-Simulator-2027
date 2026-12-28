import { describe, expect, it } from 'vitest';
import city from '../src/route/city.json';
import { BLOCK, emptyFrame, frameAt, MEDIAN, ROAD_HALF, route } from '../src/world/city/frames';
import { areaOf, type Point } from '../src/world/city/buildings';

const blocks = Object.entries(city.blocks as unknown as Record<string, { b?: number[][]; i?: number[][]; j?: number[][] }>);
const outline = (f: number[]) => { const o: Point[] = []; for (let i = 2; i < f.length; i += 2) o.push([f[i] / 10, f[i + 1] / 10]); return o; };

describe('city layout', () => {
  it('covers the open line at both ends', () => {
    const has = new Set(blocks.map(([k]) => +k)), missing = route.blocks.filter((b) => b.road && !has.has(b.index)); expect(missing.length).toBeLessThan(5);
    expect(blocks.reduce((n, [, b]) => n + (b.b?.length ?? 0), 0)).toBeGreaterThan(2000);
  });
  it('keeps every building off the road under the viaduct', () => {
    const f = emptyFrame(); let closest = Infinity;
    for (const [k, b] of blocks) for (const h of [...(b.b ?? []), ...(b.i ?? [])]) {
      const p = outline(h); expect(areaOf(p)).toBeGreaterThan(0.5);
      for (const [x, z] of p) for (let c = (+k - 1) * BLOCK; c < (+k + 2) * BLOCK; c += 4) { frameAt(c, f); const dx = x - f.x, dz = z - f.z; if (Math.abs(dx * f.sin + dz * f.cos) < 2.1) closest = Math.min(closest, Math.abs(-dx * f.cos + dz * f.sin - MEDIAN)); }
    }
    expect(closest).toBeGreaterThan(ROAD_HALF);
  });
  it('puts each side street opening in its own block', () => { for (const [k, b] of blocks) for (const [at, side, w] of b.j ?? []) { expect(Math.floor(at / 10 / BLOCK)).toBe(+k); expect(Math.abs(side)).toBe(1); expect(w).toBeGreaterThan(30); } });
});
