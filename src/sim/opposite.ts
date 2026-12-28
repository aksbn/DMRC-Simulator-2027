import { STATIONS, TRAIN, type Side } from '../route/yellowLine';

/*
 * Trains on the other track, running north from Millennium City Centre to Samaypur Badli.
 * They follow a timetable worked out from the clock, so any number can be "running" at no cost and only
 * those near the player need drawing.
 */

/** Interval between trains, seconds: 2 min 18 s to 3 min 52 s, from the DMRC chart dated 1 December 2026. */
export const HEADWAY = { min: 138, max: 232 };
/** How far a train may be off its own timetable at a station, seconds either way. */
const JITTER = 4;
const ACCEL = 0.72, BRAKE = 0.62, CRUISE = 18.6; // m/s², m/s²; m/s. ESTIMATES.
const K = 1 / ACCEL + 1 / BRAKE;
const RUN_IN = 420, RUN_OUT = 700; // metres beyond the end stations

/** Where the front of a northbound train stops: the whole train fits the same platform as ours. */
export const northStop = (i: number) => STATIONS[i].chainage - TRAIN.length - 0.5;
/** Door side for a northbound train: its left at side platforms, its right at islands, as for ours. */
const doorSide = (i: number): Side => STATIONS[i].doors;

const LAST = STATIONS.length - 1;
const dwell = STATIONS.map((s) => (s.interchange ? 30 : 22));
// Long enough to be possible even when the offsets at both ends shorten it.
const runTime = (d: number) => Math.max(d / CRUISE + (K * CRUISE) / 2 + 5, 1.03 * Math.sqrt(2 * d * K) + 2 * JITTER);

/** Seconds after leaving Millennium City Centre that a train is due to arrive at and leave each station. */
const due = (() => {
  const arrive = new Array<number>(STATIONS.length), leave = new Array<number>(STATIONS.length);
  leave[LAST] = 0; arrive[LAST] = -40;
  for (let i = LAST - 1; i >= 0; i--) { arrive[i] = leave[i + 1] + runTime(northStop(i + 1) - northStop(i)); leave[i] = arrive[i] + dwell[i]; }
  return { arrive, leave };
})();
export const JOURNEY = due.leave[0];

const hash = (a: number, b = 0) => { let n = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 1, 0xc2b2ae35); n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d); n = Math.imul(n ^ (n >>> 12), 0x297a2d39); return ((n ^ (n >>> 15)) >>> 0) / 4294967296; };

/** Distance covered after `t` of a run of `d` metres taking `T` seconds: speed up, cruise, brake. */
function progress(d: number, T: number, t: number): { x: number; v: number } {
  const top = (T - Math.sqrt(Math.max(0, T * T - 2 * d * K))) / K, up = top / ACCEL, down = top / BRAKE;
  if (t <= 0) return { x: 0, v: 0 };
  if (t < up) return { x: (ACCEL * t * t) / 2, v: ACCEL * t };
  if (t < T - down) return { x: (top * up) / 2 + top * (t - up), v: top };
  if (t < T) { const r = T - t; return { x: d - (BRAKE * r * r) / 2, v: BRAKE * r }; }
  return { x: d, v: 0 };
}

export interface OtherTrain {
  id: number;
  /** Chainage of its front, which is its northern end. */
  front: number;
  speed: number;
  /** Station it is standing at, or -1. */
  station: number;
  /** Station it is running to or standing at, metres short of its stop there, and seconds until it leaves. */
  next: number; away: number; left: number;
  doors: { position: number; side: Side };
  /** Metres from the player's front to its front: positive while still ahead, below -length once past. */
  gap: number;
  /** Headlight level, 1 normal; drops and returns when the driver flashes ("uses the dipper"). */
  light: number;
}

export type OtherEvent = { type: 'horn'; id: number; gap: number; speed: number; blasts: number[] };

interface Manner { flashAt: number; hornAt: number; flashes: number; blasts: number[]; flashFrom: number; done: { flash: boolean; horn: boolean } }

const SEE = 780;

export class OppositeTraffic {
  readonly events: OtherEvent[] = [];
  /** Trains near enough to matter, nearest first. The array and its objects are reused. */
  near: OtherTrain[] = [];
  private readonly departures: number[] = [];
  private first = 0;
  private readonly manners = new Map<number, Manner>();
  private replies: { at: number; id: number; kind: 'flash' | 'horn' }[] = [];

  /**
   * `peakUntil`: seconds into the run that peak service lasts. `canSee(c)` says whether the two tracks share a space there.
   */
  constructor(private readonly seed = Math.floor(Math.random() * 1e9), private readonly peakUntil = 3600, private readonly canSee: (c: number) => boolean = () => true) {
    this.departures.push(-JOURNEY - 300 - HEADWAY.max * hash(seed, 1));
    this.extend(0);
  }

  /** Interval before train `k`: close to the shortest in the peak, towards the longest after it. */
  private headway(k: number, at: number) {
    const calm = Math.max(0, Math.min(1, (at - this.peakUntil) / 1800 + 0.5));
    const lo = HEADWAY.min + 2 * JITTER, hi = HEADWAY.max - 2 * JITTER;
    const mid = lo + (hi - lo) * (0.16 + 0.64 * calm), spread = (hi - lo) * 0.36;
    return Math.max(lo, Math.min(hi, mid + (hash(this.seed, k + 77) * 2 - 1) * spread));
  }

  private extend(t: number) {
    while (this.departures[this.departures.length - 1] < t + 300) { const last = this.departures[this.departures.length - 1]; this.departures.push(last + this.headway(this.departures.length, last)); }
    while (this.departures[this.first] + JOURNEY + 120 < t) this.first++;
  }

  private leaves(k: number, i: number) { return this.departures[k] + due.leave[i] + (hash(this.seed + k, i) * 2 - 1) * JITTER; }

  /** Where train `k` is at time `t`, or null when it is off the line. */
  at(k: number, t: number, out: OtherTrain): OtherTrain | null {
    const age = t - this.departures[k];
    if (age < -90 || age > JOURNEY + 70) return null;
    let i = LAST;
    while (i >= 0 && t >= this.leaves(k, i)) i--;
    // `i` is the station it is at or heading for; -1 once it has left the northern terminus.
    const to = i >= 0 ? northStop(i) : northStop(0) - RUN_OUT, from = i === LAST ? northStop(LAST) + RUN_IN : northStop(i + 1);
    const leftAt = i === LAST ? this.leaves(k, LAST) - 90 : this.leaves(k, i + 1);
    const T = i >= 0 ? this.leaves(k, i) - dwell[i] - leftAt : runTime(RUN_OUT);
    const p = progress(from - to, T, t - leftAt);
    out.id = k; out.front = from - p.x; out.speed = p.v; out.station = -1; out.doors.position = 0; out.next = i; out.away = from - to - p.x; out.left = 0;
    if (i >= 0 && t - leftAt >= T) {
      const stood = t - leftAt - T, left = this.leaves(k, i) - t;
      out.station = i; out.away = 0; out.left = left; out.doors.side = doorSide(i);
      out.doors.position = Math.max(0, Math.min(1, (stood - 1) / 2.6, (left - 1.2) / 2.6));
    }
    return out;
  }

  private manner(id: number): Manner {
    let m = this.manners.get(id);
    if (!m) {
      const r = (n: number) => hash(this.seed ^ 0x5f3759, id * 16 + n);
      // Drivers differ: some greet with lights, some with the horn, some with both, most with neither.
      const flash = r(1) < 0.5, horn = r(2) < 0.32;
      const blasts = r(3) < 0.55 ? [0.35 + r(4) * 0.35] : r(3) < 0.85 ? [0.22 + r(4) * 0.15, 0.4 + r(5) * 0.4] : [0.9 + r(4) * 0.7];
      m = { flashAt: flash ? 130 + r(6) * 260 : -1, hornAt: horn ? 60 + r(7) * 230 : -1, flashes: 1 + Math.floor(r(8) * 3), blasts, flashFrom: -1e9, done: { flash: false, horn: false } };
      this.manners.set(id, m);
      if (this.manners.size > 60) this.manners.delete(this.manners.keys().next().value!);
    }
    return m;
  }

  /** The player flashed or sounded the horn: an approaching driver often answers. */
  greet(kind: 'flash' | 'horn', t: number) {
    const o = this.near.find((n) => n.gap > 20 && n.gap < 480 && this.canSee(n.front));
    if (!o || this.replies.some((r) => r.id === o.id) || hash(this.seed + 31, Math.floor(t * 10)) > 0.75) return;
    this.replies.push({ at: t + 0.5 + hash(this.seed + 32, Math.floor(t * 10)) * 0.9, id: o.id, kind });
  }

  update(t: number, player: number) {
    this.extend(t);
    let n = 0;
    for (let k = this.first; k < this.departures.length; k++) {
      const slot = (this.near[n] ??= { id: 0, front: 0, speed: 0, station: -1, next: -1, away: 0, left: 0, doors: { position: 0, side: 'left' }, gap: 0, light: 1 });
      const o = this.at(k, t, slot);
      if (!o) continue;
      o.gap = o.front - player;
      if (o.gap > SEE || o.gap < -TRAIN.length - SEE / 2) continue;
      n++;
      const m = this.manner(k), shared = this.canSee(o.front) && this.canSee(player);
      if (o.gap > 0 && o.speed > 3 && shared) {
        if (!m.done.flash && o.gap < m.flashAt) { m.done.flash = true; m.flashFrom = t; }
        if (!m.done.horn && o.gap < m.hornAt) { m.done.horn = true; this.events.push({ type: 'horn', id: k, gap: o.gap, speed: o.speed, blasts: m.blasts }); }
      }
      for (const r of this.replies) if (r.id === k && t >= r.at) {
        if (r.kind === 'flash') { m.flashes = 2; m.flashFrom = t; } else this.events.push({ type: 'horn', id: k, gap: o.gap, speed: o.speed, blasts: [0.3, 0.3] });
        r.id = -1;
      }
      const since = t - m.flashFrom;
      o.light = since < m.flashes * 0.44 && since % 0.44 < 0.22 ? 0.12 : 1;
    }
    this.near.length = n;
    this.replies = this.replies.filter((r) => r.id >= 0 && t < r.at + 5);
    this.near.sort((a, b) => Math.abs(a.gap) - Math.abs(b.gap));
  }

  drain() { return this.events.splice(0); }
}
