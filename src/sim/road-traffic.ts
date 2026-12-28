import { KINDS, VEHICLES, type VehicleKind, type VehicleName } from './vehicle-kinds';

/*
 * Drives the vehicles on one road. Each driver keeps a distance from whatever is ahead, stops for signals, changes lane when
 * held up, and comes and goes by the side streets. Nothing is drawn here.
 */
type Way = 1 | -1;
interface Track { x: ArrayLike<number>; z: ArrayLike<number>; hx: ArrayLike<number>; hz: ArrayLike<number>; u: ArrayLike<number>; q: ArrayLike<number>; length: number; hold: number }
interface Signal { stop: number; beat: number }
interface Mouth { u: number; width: number; out: Track; into: Track; signal?: Signal }
/** What the drivers need to know of the road. See world/city/streets.ts. */
export interface Road { from: number; to: number; mouths: Record<Way, Mouth[]>; signals: Record<Way, Signal[]>; stops: Record<Way, number[]> }
export interface RoadPlan { lane: number; lanes: number; /** Distance between samples of a side street's path. */ step: number; /** World place and heading for a spot on the road. */ place(way: Way, u: number, q: number, out: { x: number; z: number; hx: number; hz: number }): void }

export const TICK = 0.1;
export const GREEN = 44, AMBER = 3, CYCLE = 78;
export type Light = 'green' | 'amber' | 'red';
/** Colour shown to the main road at a signal, and seconds until it changes. */
export function lightAt(s: Signal, time: number): { light: Light; left: number } { const t = (time + s.beat * CYCLE) % CYCLE; return t < GREEN ? { light: 'green', left: GREEN - t } : t < GREEN + AMBER ? { light: 'amber', left: GREEN + AMBER - t } : { light: 'red', left: CYCLE - t }; }

export interface Vehicle {
  id: number; name: VehicleName; kind: VehicleKind; way: Way;
  /** `road` along the main road; `out` and `into` on a side street's path, `w` metres along it. */
  on: 'road' | 'out' | 'into'; w: number; mouth?: Mouth;
  /** Middle of the vehicle along and across the road, and its slant to it. */
  u: number; q: number; angle: number;
  v: number; push: number; lane: number; /** Where across the road it is heading. */ want: number; drift: number;
  /** Top speed this driver likes, and patience before looking for another lane. */
  keen: number; wait: number;
  exit?: Mouth; going: boolean; /** Seconds spent at the give-way line. */ asking: number;
  /** Off the middle of a side street's path when turning in, soon made good. */
  shift: number;
  /** Standing at the kerb: where, and for how much longer. */
  halt?: { u: number; left: number; q: number }; served: number;
  /** Look and movement for drawing. */
  seed: number; paint: number; dist: number; steer: number; brake: boolean; blink: -1 | 0 | 1;
  x: number; z: number; yaw: number; px: number; pz: number; pyaw: number;
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), COMFORT = 2, GAP = 1.7, HEADWAY = 0.95;
const half = (v: Vehicle) => v.kind.length / 2;
/** Half the room a slanting vehicle takes along and across the road. */
const reach = (v: Vehicle) => Math.abs(Math.cos(v.angle)) * half(v) + (Math.abs(Math.sin(v.angle)) * v.kind.width) / 2, breadth = (v: Vehicle) => (Math.abs(Math.cos(v.angle)) * v.kind.width) / 2 + Math.abs(Math.sin(v.angle)) * half(v);

/** True if two vehicles, each grown by `spare`, would touch. */
export function touching(a: { u: number; q: number; angle: number; kind: VehicleKind }, b: { u: number; q: number; angle: number; kind: VehicleKind }, spare = 0) {
  const du = b.u - a.u, dq = b.q - a.q; if (Math.hypot(du, dq) > (a.kind.length + b.kind.length + a.kind.width + b.kind.width) / 2 + spare) return false;
  for (const [f, g] of [[a, b], [b, a]]) for (const t of [f.angle, f.angle + Math.PI / 2]) { const c = Math.cos(t), s = Math.sin(t), own = t === f.angle ? f.kind.length / 2 : f.kind.width / 2, d = g.angle - t, other = Math.abs(Math.cos(d)) * (g.kind.length / 2) + Math.abs(Math.sin(d)) * (g.kind.width / 2); if (Math.abs(du * c + dq * s) > own + other + spare) return false; }
  return true;
}

export class RoadTraffic {
  readonly vehicles: Vehicle[] = [];
  /** Seconds since the road was opened, which the signals run by. */
  time = 0;
  /** Vehicles that ran a red light: none, unless something is wrong. */
  offences = 0;
  private ids = 0; private low = 0; private high = 0; private middle = NaN;
  private readonly rows: Record<Way, Vehicle[]> = { 1: [], [-1]: [] };
  private readonly next = new Map<string, number>(); private readonly due = new Map<Mouth, number>();
  private readonly spot = { x: 0, z: 0, hx: 0, hz: 0 };
  /** How busy the road is, 0 at night to 1 at rush hour, and whether lorries are allowed in: they are kept out by day. */
  busy = 0.6; lorries = false;

  constructor(readonly road: Road, private readonly plan: RoadPlan, private readonly random: () => number, /** Could the player see something appear here? */ private readonly seen: (x: number, z: number) => boolean) {}

  /** Slow vehicles keep to the kerb lane, so that lane gets all three lanes' share of them. */
  private choose(width = 99, lane?: number): VehicleName {
    let total = 0; const share = (n: VehicleName) => (n === 'truck' ? (this.lorries ? 6 : 0.25) : n === 'rickshaw' || n === 'erickshaw' ? KINDS[n].share * (0.3 + this.busy) : KINDS[n].share) * (KINDS[n].width > 2.2 && width < 8.5 ? 0 : 1) * (lane === undefined || !KINDS[n].slow ? 1 : lane === this.plan.lanes - 1 ? this.plan.lanes : 0);
    for (const n of VEHICLES) total += share(n); let r = this.random() * total; for (const n of VEHICLES) if ((r -= share(n)) < 0) return n; return 'hatch';
  }
  private make(way: Way, width?: number, lane?: number): Vehicle {
    const name = this.choose(width, lane), kind = KINDS[name]; return { id: ++this.ids, name, kind, way, on: 'road', w: 0, u: 0, q: 0, angle: 0, v: 0, push: 0, lane: 0, want: 0, drift: 0, keen: kind.speed * (0.84 + this.random() * 0.34), wait: this.random() * 4, going: false, asking: 0, shift: 0, served: -Infinity, seed: Math.floor(this.random() * 999) / 1000, paint: this.random(), dist: this.random() * 50, steer: 0, brake: false, blink: 0, x: 0, z: 0, yaw: 0, px: 0, pz: 0, pyaw: 0 };
  }
  private offset(v: Vehicle, lane: number) { return lane * this.plan.lane + (v.kind.width < 1.4 ? (v.seed - 0.5) * 1.1 : (v.seed - 0.5) * 0.3); }
  /** Side streets that can be reached from here; the last on the road is taken by everyone who is left. */
  private destination(v: Vehicle, after = v.u + 160) { const all = this.road.mouths[v.way]; v.exit = undefined; for (const [i, m] of all.entries()) { if (m.u < after) continue; if (i === all.length - 1 || (this.random() < 0.02 + m.width * 0.011 && (v.kind.width < 2.2 || m.width >= 9))) { v.exit = m; return; } } }
  private pose(v: Vehicle, first = false) {
    v.px = v.x; v.pz = v.z; v.pyaw = v.yaw; const p = this.spot;
    if (v.on === 'road') { this.plan.place(v.way, v.u, v.q, p); const c = Math.cos(v.angle), s = Math.sin(v.angle) * 1; v.x = p.x; v.z = p.z; /* outwards is to the left of travel */ const hx = p.hx * c + p.hz * s, hz = p.hz * c - p.hx * s; v.yaw = Math.atan2(-hx, -hz); }
    else { const t = v.on === 'out' ? v.mouth!.out : v.mouth!.into, i = Math.max(0, Math.min(t.x.length - 1.001, v.w / this.plan.step)), a = Math.floor(i), k = i - a, mix = (l: ArrayLike<number>) => l[a] + (l[a + 1] - l[a]) * k; v.x = mix(t.x); v.z = mix(t.z); const hx = mix(t.hx), hz = mix(t.hz), s = v.shift * Math.max(0, 1 - v.w / 9); v.x += hz * s; v.z -= hx * s; v.yaw = Math.atan2(-hx, -hz); }
    if (first) { v.px = v.x; v.pz = v.z; v.pyaw = v.yaw; }
  }
  /** Works out where a vehicle on a side street's path is, as the road measures it. */
  private onPath(v: Vehicle, w = v.w) { const t = v.on === 'out' ? v.mouth!.out : v.mouth!.into, i = Math.max(0, Math.min(t.u.length - 1.001, w / this.plan.step)), a = Math.floor(i), k = i - a, u = t.u[a] + (t.u[a + 1] - t.u[a]) * k, q = t.q[a] + (t.q[a + 1] - t.q[a]) * k, b = Math.min(t.u.length - 1, a + 2), z = Math.max(0, a - 2); return { u, q: q + v.shift * Math.max(0, 1 - w / 9), angle: Math.atan2(t.q[b] - t.q[z], t.u[b] - t.u[z]) }; }

  /** Fills the road from `low` to `high` as if traffic had been running all along. */
  private populate() {
    this.vehicles.length = 0; this.next.clear(); this.due.clear();
    for (const way of [1, -1] as const) {
      const mouths = this.road.mouths[way], end = mouths.length ? mouths[mouths.length - 1].u - 40 : way > 0 ? this.high : -this.low, [a, b] = way > 0 ? [this.low, this.high] : [-this.high, -this.low];
      for (let lane = 0; lane < this.plan.lanes; lane++) for (let u = a + this.random() * 30; u < Math.min(b, end); ) { const v = this.make(way, undefined, lane); u += half(v); if (this.road.signals[way].some((s) => s.stop > u - 12 && s.stop < u + 45) || mouths.some((m) => Math.abs(m.u - u) < 9 && lane === this.plan.lanes - 1)) { u += 8; continue; } v.u = u; v.lane = lane; v.q = v.want = this.offset(v, lane); v.v = v.keen * 0.75; this.destination(v); this.pose(v, true); this.vehicles.push(v); u += half(v) + this.spacing(); }
      for (const m of mouths) if (m.u > a && m.u < b && this.random() < 0.5) this.fromStreet(way, m, m.into.hold * (0.2 + this.random() * 0.5));
    }
    for (let t = 0; t < 12; t += TICK) this.step();
  }
  private spacing() { return 7 + -Math.log(1 - this.random() * 0.97) * (62 - 40 * this.busy); }
  private fromStreet(way: Way, m: Mouth, w: number) {
    const v = this.make(way, m.width); v.on = 'into'; v.mouth = m; v.w = w; v.v = 3.5; v.lane = this.plan.lanes - 1; v.want = this.offset(v, v.lane); v.keen = Math.max(v.keen, 3); if (this.vehicles.some((o) => o.mouth === m && o.on === 'into' && Math.abs(o.w - w) < (o.kind.length + v.kind.length) / 2 + 2)) return false;
    Object.assign(v, this.onPath(v)); this.pose(v, true); this.vehicles.push(v); this.destination(v, m.u + 160); return true;
  }

  /** Moves the stretch of road that is alive to around `s`. Fills it afresh after a jump. */
  look(s: number, behind: number, ahead: number) { this.low = Math.max(this.road.from, s - behind); this.high = Math.min(this.road.to, s + ahead); if (!(Math.abs(s - this.middle) < 160)) { this.middle = s; this.populate(); } this.middle = s; }

  /** New vehicles at the two ends of the stretch, far off or where the player is not looking. */
  private edges() {
    for (const way of [1, -1] as const) {
      const [a, b] = way > 0 ? [this.low, this.high] : [-this.high, -this.low], start = way > 0 ? this.road.from : -this.road.to, mouths = this.road.mouths[way], finish = mouths.length ? mouths[mouths.length - 1].u - 60 : Infinity;
      for (let lane = 0; lane < this.plan.lanes; lane++) for (const e of [0, 1]) {
        const u = e ? b : Math.max(a, start + 7); if (u > finish || (e && b >= (way > 0 ? this.road.to : -this.road.from) - 1)) continue; const key = `${way}${lane}${e}`; let gap = this.next.get(key); if (gap === undefined) this.next.set(key, (gap = this.spacing()));
        const v = this.make(way, undefined, lane); v.u = u + (e ? half(v) : 0); v.lane = lane; v.q = v.want = this.offset(v, lane); let clear = !this.road.signals[way].some((s) => s.stop > v.u - half(v) - 2 && s.stop < v.u + 60), slow = v.keen; if (clear) for (const o of this.rows[way]) { const d = Math.abs(o.u - v.u) - reach(o) - half(v); if (Math.abs(o.q - v.q) < breadth(o) + v.kind.width / 2 + 0.3 && d < gap) { clear = false; break; } if (d < 60 && o.lane === lane) slow = Math.min(slow, Math.max(1, o.v + d / 12)); }
        if (!clear) continue; this.pose(v, true); if (this.seen(v.x, v.z)) continue; v.v = slow; this.destination(v); this.vehicles.push(v); this.rows[way].push(v); this.next.delete(key);
      }
      for (const m of mouths) { if (m.u < a || m.u > b) continue; let t = this.due.get(m) ?? this.random() * 30; if ((t -= TICK) < 0) { if (this.vehicles.reduce((n, o) => n + (o.mouth === m && o.on === 'into' ? 1 : 0), 0) < 4 && !this.seen(m.into.x[4], m.into.z[4]) && this.fromStreet(way, m, 2)) t = (18 + this.random() * 46) * (6.5 / (3 + m.width * 0.5)) * (1.7 - this.busy); else t = 1; } this.due.set(m, t); }
    }
  }

  /** Push from the engine or brakes for a clear run of `gap` metres to something moving at `other`. */
  private follow(v: Vehicle, top: number, gap = Infinity, other = 0) {
    const pull = v.kind.pull, free = 1 - (v.v / Math.max(0.1, top)) ** 4; if (gap === Infinity) return Math.max(-3, pull * free); const want = GAP + Math.max(0, v.v * HEADWAY + (v.v * (v.v - other)) / (2 * Math.sqrt(pull * COMFORT))); return Math.max(-7.5, pull * (free - (want / Math.max(0.15, gap)) ** 2));
  }
  /** The nearest vehicle ahead in the strip of road between two lines, and the room before it. */
  private ahead(v: Vehicle, row: readonly Vehicle[], q0: number, q1: number, reachU = 90) { let gap = Infinity, who: Vehicle | undefined; for (const o of row) { if (o === v || o.u <= v.u || o.u > v.u + reachU + 8) continue; const b = breadth(o); if (o.q - b > q1 || o.q + b < q0) continue; const g = o.u - v.u - reach(o) - reach(v); if (g < gap) { gap = g; who = o; } } return { gap, who }; }

  private roadway(v: Vehicle, row: readonly Vehicle[]) {
    const w = v.kind.width / 2 + 0.22, lane = this.plan.lane, kerb = this.plan.lanes - 1; let top = v.keen; const { gap, who } = this.ahead(v, row, Math.min(v.q, v.want) - w, Math.max(v.q, v.want) + w); let push = this.follow(v, top, gap, who?.v); const held = push;
    const stopAt = (u: number) => { const g = u - v.u - half(v); if (g > -0.5 && g < 110) push = Math.min(push, this.follow(v, top, Math.max(0.15, g + GAP - 0.4), 0)); };
    for (const s of this.road.signals[v.way]) { const g = s.stop - v.u - half(v); if (g < -0.3 || g > 100) continue; const { light, left } = lightAt(s, this.time); if (light === 'red' || (light === 'amber' && g > v.v * left * 0.75)) stopAt(s.stop); }
    // Leaving: over to the kerb lane in good time, then slowly round the corner.
    v.blink = 0; const m = v.exit; if (m) {
      const d = m.u - 10 - v.u; if (d < 220 && v.lane !== kerb && !v.halt) this.change(v, row, v.lane + 1, true); if (d < 45) v.blink = 1; if (d < 90) { const turn = v.kind.length > 8 ? 2.6 : 4.4; top = Math.min(top, Math.sqrt(turn * turn + 2 * 1.5 * Math.max(0, d))); push = Math.min(push, this.follow(v, top)); }
      const full = this.vehicles.reduce((n, o) => n + (o.mouth === m && o.on === 'out' ? o.kind.length + 3 : 0), 0) > m.out.length * 0.55, last = m === this.road.mouths[v.way][this.road.mouths[v.way].length - 1];
      if (d < 30 && (full || Math.abs(v.q - kerb * lane) > 0.8)) { if (last) stopAt(m.u - 10); else if (d < 12) this.destination(v, v.u + 60); }
      else if (d <= 0 && d > -3) { v.on = 'out'; v.mouth = m; v.w = -d; v.shift = v.q - kerb * lane; v.halt = undefined; v.lane = kerb; }
    }
    // Buses call at shelters; autos pull in wherever someone waves.
    if (v.name === 'bus' && !v.halt) for (const u of this.road.stops[v.way]) if (u - v.u > 12 && u - v.u < 70 && u !== v.served) { v.halt = { u: u - 2.6, left: 9 + this.random() * 8, q: kerb * lane + 0.32 }; v.served = u; }
    if (v.name === 'auto' && !v.halt && v.lane === kerb && this.random() < TICK / 70 && !this.road.signals[v.way].some((s) => s.stop > v.u - 25 && s.stop < v.u + 70) && !this.road.mouths[v.way].some((x) => Math.abs(x.u - v.u - 28) < 16)) v.halt = { u: v.u + 28, left: 7 + this.random() * 9, q: kerb * lane + 1.35 };
    if (v.halt) {
      const h = v.halt; if (v.lane !== kerb) { this.change(v, row, v.lane + 1, true); if (h.u - v.u < 4) v.halt = undefined; } else { v.want = h.q; v.blink = 1; stopAt(h.u + half(v)); if (Math.abs(h.u - v.u) < 1.6 && v.v < 0.3 && (h.left -= TICK) < 0) { v.halt = undefined; v.want = this.offset(v, v.lane); v.wait = 3; } else if (v.u > h.u + 4) { v.halt = undefined; v.want = this.offset(v, v.lane); } }
    } else if ((v.wait -= TICK) < 0) {
      v.wait = 0.6 + this.random(); const slowed = who && gap < 28 && who.v < v.keen * 0.75 && held < 0.25, near = m && m.u - v.u < 240;
      if (slowed && !near && v.v > 1.2) { if (!this.change(v, row, v.lane - 1)) this.change(v, row, v.lane + 1); } else if (v.kind.slow && v.lane < kerb && this.random() < 0.5) this.change(v, row, v.lane + 1);
    }
    if (Math.abs(v.want - v.q) > 0.7) v.blink = v.want > v.q ? 1 : -1; v.push = push;
  }
  /** Moves over a lane if there is room beside, ahead and behind. */
  private change(v: Vehicle, row: readonly Vehicle[], lane: number, must = false) {
    if (lane < 0 || lane >= this.plan.lanes || Math.abs(v.want - v.q) > 0.4) return false; const q = this.offset(v, lane), w = v.kind.width / 2 + 0.25; let own = Infinity, room = Infinity;
    for (const o of row) { if (o === v) continue; const b = breadth(o), d = o.u - v.u, g = Math.abs(d) - reach(o) - reach(v), inNew = o.q + b > q - w && o.q - b < q + w, wants = o.want + b > q - w && o.want - b < q + w; if (d > 0 && Math.abs(o.q - v.q) < b + w) own = Math.min(own, g); if (!inNew && !wants) continue; if (d > 0) { if (g < (must ? 1.2 : 2) + Math.max(0, v.v - o.v) * 1.6) return false; room = Math.min(room, g + o.v * 2); } else if (g < (must ? 1 : 2) + Math.max(0, o.v - v.v) * (must ? 1.6 : 2.4) + o.v * (must ? 0.15 : 0.3)) return false; }
    if (!must && room < own + 9) return false; v.lane = lane; v.want = q; v.wait = 4 + this.random() * 4; return true;
  }

  private sidestreet(v: Vehicle, row: readonly Vehicle[]) {
    const m = v.mouth!, out = v.on === 'out', t = out ? m.out : m.into, turning = out ? v.w < 16 : v.w > t.hold - 6, top = Math.min(v.keen, turning ? (v.kind.length > 8 ? 2.8 : 4.4) : 5.5); let gap = Infinity, other = 0;
    for (const o of this.vehicles) if (o.mouth === m && o.on === v.on && o.w > v.w) { const g = o.w - v.w - half(o) - half(v); if (g < gap) { gap = g; other = o.v; } } let push = this.follow(v, top, gap, other); v.blink = turning ? 1 : 0;
    if (out) { if (v.w > t.length - 12) push = Math.min(push, this.follow(v, top, Math.max(0.15, t.length - v.w - half(v) + GAP), 0)); }
    else if (!v.going) {
      const g = t.hold - v.w - half(v); if (g < 40) push = Math.min(push, this.follow(v, top, Math.max(0.15, g + GAP - 0.2), 0));
      if (g < 1.2 && v.v < 0.8) { v.asking += TICK; const bold = Math.max(0.45, 1 - v.asking * 0.012), lane = (this.plan.lanes - 1) * this.plan.lane, long = v.kind.length; let clear = !this.vehicles.some((o) => o.mouth === m && o.on === 'out' && o.w < 9 + half(o)); if (m.signal) { const { light, left } = lightAt(m.signal, this.time); clear &&= light === 'red' && left > 5 && left < CYCLE - GREEN - AMBER - 1.5; }
        for (const o of row) { if (!clear) break; if (o.on === 'into' && !o.going) continue; if (o.q + breadth(o) < lane - 1.6 && o.want + breadth(o) < lane - 1.6) continue; const d = o.u - m.u; if (d > -4 - reach(o) && d < 12 + long + reach(o)) clear = false; else if (d < 0 && (o.v > 0.5 || !m.signal)) { const far = -d - reach(o); if (far < (6 + o.v * (3.4 + long * 0.22)) * bold) clear = false; } }
        if (clear) v.going = true; }
    } else { const { gap: g, who } = this.ahead(v, row, v.q - v.kind.width / 2 - 0.2, v.q + 0.4, 40); if (who && who.on !== 'out') push = Math.min(push, this.follow(v, top, g, who.v)); }
    v.push = push;
  }

  step() {
    this.time += TICK; const { rows, vehicles } = this, wide = this.plan.lanes * this.plan.lane + 1.5; for (const way of [1, -1] as const) rows[way] = vehicles.filter((v) => v.way === way && (v.on === 'road' || (v.on === 'out' ? v.q - breadth(v) < wide : v.going || v.q - breadth(v) < wide))).sort((a, b) => b.u - a.u);
    this.edges(); for (const v of vehicles) { const row = rows[v.way]; if (v.on === 'road') this.roadway(v, row); else this.sidestreet(v, row); }
    // Those in front move first, and nobody moves to where they would touch another.
    for (const way of [1, -1] as const) for (const v of rows[way]) this.move(v, rows[way]); for (const v of vehicles) if (!rows[v.way].includes(v)) this.move(v, []);
    for (let i = vehicles.length - 1; i >= 0; i--) {
      const v = vehicles[i], c = v.way * v.u; if (v.on === 'into' && v.w >= v.mouth!.into.length) { v.on = 'road'; v.mouth = undefined; v.going = false; v.angle = 0; v.wait = 4; }
      const gone = v.on === 'road' ? (c < this.low - 34 || c > this.high + 34 || v.u > (v.way > 0 ? this.road.to : -this.road.from) - 8) && !this.seen(v.x, v.z) : v.on === 'out' ? v.w > v.mouth!.out.length - half(v) - 4 && !this.seen(v.x, v.z) : v.mouth!.u < Math.min(v.way * this.low, v.way * this.high) - 60 || v.mouth!.u > Math.max(v.way * this.low, v.way * this.high) + 60; if (gone && !(v.on === 'into' && this.seen(v.x, v.z))) vehicles.splice(i, 1);
    }
  }

  private move(v: Vehicle, row: readonly Vehicle[]) {
    const was = v.v; v.v = Math.max(0, v.v + v.push * TICK); if (v.v < 0.05 && v.push < 0.05) v.v = 0; const go = ((was + v.v) / 2) * TICK, near = row.filter((o) => o !== v && Math.abs(o.u - v.u) < 20), next = { u: v.u, q: v.q, angle: v.angle, kind: v.kind }, before = v.u; let moved = go;
    const blocked = () => near.some((o) => touching(next, o, 0.1) && !touching(v, o, 0.099));
    if (v.on === 'road') {
      // Sideways only while rolling, and never into someone alongside.
      const need = v.want - v.q, most = Math.min(0.95, v.v * 0.22), aim = Math.max(-most, Math.min(most, need * 0.9)); v.drift += Math.max(-0.09, Math.min(0.09, aim - v.drift)); if (v.v < 0.1) v.drift = 0;
      const slant = Math.atan2(v.drift, Math.max(1.2, v.v)); next.u = v.u + go; next.q = v.q + v.drift * TICK; next.angle = slant; if (blocked()) { next.q = v.q; next.angle = v.angle * 0.8; v.drift = 0; if (blocked()) { next.angle = v.angle; if (blocked()) { next.u = v.u; next.q = v.q; v.v = 0; moved = 0; } } }
      for (const s of this.road.signals[v.way]) if (before + half(v) <= s.stop && next.u + half(v) > s.stop + 0.6 && lightAt(s, this.time).light === 'red') this.offences++;
      v.u = next.u; v.q = next.q; v.angle = next.angle;
    } else { const w = v.w + go; Object.assign(next, this.onPath(v, w)); if (row.length && blocked()) { v.v = 0; moved = 0; } else { v.w = w; v.u = next.u; v.q = next.q; v.angle = next.angle; } }
    this.pose(v); v.dist += moved; v.brake = v.push < -0.55 || v.v < 0.15; const turn = moved > 0.02 ? Math.max(-0.55, Math.min(0.55, (wrap(v.yaw - v.pyaw) / moved) * v.kind.length * 0.62)) : v.steer; v.steer += (turn - v.steer) * 0.3;
  }
}
