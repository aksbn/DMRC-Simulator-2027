import type { Obstacle, PlatformPlan } from '../world/platform-plan';

/** Nobody's middle comes nearer than this to a platform edge, which keeps their feet behind the yellow line. */
export const EDGE_LIMIT = 0.52;
/** People choose to stand and stroll at least this far from the edge, behind the raised strip. */
export const EDGE_COMFORT = 1.3;
/** Half the width of a person, for walking round things. */
export const BODY = 0.22;
const END_GATE = 1.15, WALL = 0.3, CELL = 0.3, ROOM = 0.06;
export type Spot = { c: number; a: number };

/** Where feet may go on one platform, and the way round what stands on it. */
export class PlatformMap {
  readonly c0: number; readonly c1: number; readonly a0: number; readonly a1: number;
  private readonly cols: number; private readonly rows: number;
  /** Cost of crossing each cell; 0 where nobody can walk. */
  private readonly cost: Uint8Array;
  private readonly g: Float32Array; private readonly came: Int32Array; private readonly seen: Uint32Array;
  private run = 0;
  /** Obstacles by 8 m stretch of platform. */
  private readonly near: Obstacle[][];

  constructor(readonly plan: PlatformPlan) {
    this.c0 = plan.from + END_GATE; this.c1 = plan.to - END_GATE;
    this.a0 = plan.low + EDGE_LIMIT; this.a1 = plan.high - (plan.edges.some((e) => e.out > 0) ? EDGE_LIMIT : WALL);
    this.near = Array.from({ length: Math.ceil((plan.to - plan.from) / 8) + 1 }, () => []);
    for (const o of plan.obstacles) for (let i = this.stretch(o.c0 - 1); i <= this.stretch(o.c1 + 1); i++) this.near[i].push(o);
    this.cols = Math.floor((this.c1 - this.c0) / CELL) + 1; this.rows = Math.floor((this.a1 - this.a0) / CELL) + 1;
    const n = this.cols * this.rows; this.cost = new Uint8Array(n); this.g = new Float32Array(n); this.came = new Int32Array(n); this.seen = new Uint32Array(n);
    for (let i = 0; i < this.cols; i++) for (let j = 0; j < this.rows; j++) {
      const c = this.c0 + i * CELL, a = this.a0 + j * CELL; if (!this.walkable(c, a, BODY + ROOM)) continue;
      const edge = this.edgeDistance(a); this.cost[i * this.rows + j] = edge < 0.8 ? 9 : edge < EDGE_COMFORT ? 4 : this.walkable(c, a, BODY + 0.35) ? 1 : 2;
    }
  }
  private stretch(c: number) { return Math.max(0, Math.min(this.near.length - 1, Math.floor((c - this.plan.from) / 8))); }

  /** Metres from the nearest platform edge with a track beside it. */
  edgeDistance(a: number) { let d = Infinity; for (const e of this.plan.edges) d = Math.min(d, (a - e.a) * -e.out); return d; }

  walkable(c: number, a: number, room = BODY) {
    if (c < this.c0 || c > this.c1 || a < this.a0 || a > this.a1) return false;
    for (const o of this.near[this.stretch(c)]) if (c > o.c0 - room && c < o.c1 + room && a > o.a0 - room && a < o.a1 + room) return false;
    return true;
  }
  /** Nearest allowed place to a point that is not allowed. */
  hold(c: number, a: number): Spot {
    c = Math.max(this.c0, Math.min(this.c1, c)); a = Math.max(this.a0, Math.min(this.a1, a));
    for (let turn = 0; turn < 4 && !this.walkable(c, a); turn++) for (const o of this.near[this.stretch(c)]) {
      const r = BODY + 1e-4; if (!(c > o.c0 - BODY && c < o.c1 + BODY && a > o.a0 - BODY && a < o.a1 + BODY)) continue;
      const out = [[c - (o.c0 - r), o.c0 - r, a], [o.c1 + r - c, o.c1 + r, a], [a - (o.a0 - r), c, o.a0 - r], [o.a1 + r - a, c, o.a1 + r]].filter(([, x, y]) => x >= this.c0 && x <= this.c1 && y >= this.a0 && y <= this.a1).sort((p, q) => p[0] - q[0])[0];
      if (out) { c = out[1]; a = out[2]; }
    }
    return { c, a };
  }
  /** Whether someone could walk straight from one place to the other. */
  clear(c: number, a: number, d: number, b: number, room = BODY + ROOM) {
    const n = Math.ceil(Math.hypot(d - c, b - a) / 0.15); for (let i = 1; i < n; i++) if (!this.walkable(c + ((d - c) * i) / n, a + ((b - a) * i) / n, room)) return false;
    return true;
  }

  private cell(c: number, a: number) {
    const i = Math.max(0, Math.min(this.cols - 1, Math.round((c - this.c0) / CELL))), j = Math.max(0, Math.min(this.rows - 1, Math.round((a - this.a0) / CELL)));
    if (this.cost[i * this.rows + j]) return i * this.rows + j;
    let best = -1, d = Infinity; for (let x = Math.max(0, i - 4); x <= Math.min(this.cols - 1, i + 4); x++) for (let y = Math.max(0, j - 4); y <= Math.min(this.rows - 1, j + 4); y++) if (this.cost[x * this.rows + y]) { const e = (x - i) ** 2 + (y - j) ** 2; if (e < d) { d = e; best = x * this.rows + y; } }
    return best;
  }
  /** Way round columns, benches and stairs, as a few straight walks ending at `to`. */
  route(from: Spot, to: Spot): Spot[] {
    if (this.clear(from.c, from.a, to.c, to.a) && Math.min(this.edgeDistance(from.a), this.edgeDistance(to.a)) > 0.8) return [to];
    const start = this.cell(from.c, from.a), goal = this.cell(to.c, to.a); if (start < 0 || goal < 0) return [to];
    const { rows, cols, cost, g, came, seen } = this, run = ++this.run, gi = Math.floor(goal / rows), gj = goal % rows, heap: number[] = [], rank: number[] = [];
    const push = (n: number, f: number) => { let i = heap.length; heap.push(n); rank.push(f); while (i) { const p = (i - 1) >> 1; if (rank[p] <= f) break; heap[i] = heap[p]; rank[i] = rank[p]; i = p; } heap[i] = n; rank[i] = f; };
    const pop = () => { const top = heap[0], n = heap.pop()!, f = rank.pop()!; if (heap.length) { let i = 0; for (;;) { let k = 2 * i + 1; if (k >= heap.length) break; if (k + 1 < heap.length && rank[k + 1] < rank[k]) k++; if (rank[k] >= f) break; heap[i] = heap[k]; rank[i] = rank[k]; i = k; } heap[i] = n; rank[i] = f; } return top; };
    const ahead = (n: number) => { const x = Math.abs(Math.floor(n / rows) - gi), y = Math.abs((n % rows) - gj); return Math.max(x, y) + 0.414 * Math.min(x, y); };
    g[start] = 0; came[start] = -1; seen[start] = run; push(start, ahead(start));
    while (heap.length) {
      const n = pop(); if (n === goal) break; const i = Math.floor(n / rows), j = n % rows, here = g[n];
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const x = i + dx, y = j + dy; if ((!dx && !dy) || x < 0 || y < 0 || x >= cols || y >= rows) continue; const m = x * rows + y; if (!cost[m] || (dx && dy && (!cost[i * rows + y] || !cost[x * rows + j]))) continue;
        const next = here + (dx && dy ? 1.414 : 1) * cost[m]; if (seen[m] === run && g[m] <= next) continue; seen[m] = run; g[m] = next; came[m] = n; push(m, next + ahead(m));
      }
    }
    if (seen[goal] !== run) return [to];
    const cells: Spot[] = [to]; for (let n = goal; n >= 0; n = came[n]) cells.push({ c: this.c0 + Math.floor(n / rows) * CELL, a: this.a0 + (n % rows) * CELL }); cells.push(from); cells.reverse();
    // Keep only the corners. A shortcut may not come nearer the edge than the walk it replaces.
    const path: Spot[] = []; let k = 0;
    while (k < cells.length - 1) {
      let m = Math.min(cells.length - 1, k + 60);
      for (; m > k + 1; m--) { let nearest = Infinity; for (let q = k; q <= m; q++) nearest = Math.min(nearest, this.edgeDistance(cells[q].a)); if (Math.min(this.edgeDistance(cells[k].a), this.edgeDistance(cells[m].a)) >= nearest - 0.05 && this.clear(cells[k].c, cells[k].a, cells[m].c, cells[m].a)) break; }
      path.push(cells[m]); k = m;
    }
    return path;
  }
  /** A comfortable place to stand near `c`, at least `room` clear of everything. */
  spot(random: () => number, c = this.c0 + random() * (this.c1 - this.c0), reach = 6): Spot {
    for (let i = 0; i < 40; i++) {
      const x = c + (random() * 2 - 1) * reach * (1 + i / 10), a = this.a0 + random() * (this.a1 - this.a0);
      if (this.edgeDistance(a) > EDGE_COMFORT && this.walkable(x, a, BODY + 0.2)) return { c: x, a };
    }
    return this.hold(c, (this.a0 + this.a1) / 2);
  }
}
