import { STATIONS, TRAIN } from '../route/yellowLine';
import { doorChainage, DOOR_CENTRES, DOORS, isWoman, newPerson, PlatformPeople, TICK, type Person } from './crowd';

/** Metres from the middle of a coach to the middle of its doorway, and to where someone stepping in counts as aboard. */
const DOORWAY = 1.55, ABOARD = 1.12;
/** Nobody starts to board with less than this left before the doors may close. */
export const LAST_CALL = 4;
const PER_BENCH = [-1.25, -0.75, -0.25, 0.25, 0.75, 1.25], STRAPS = [-0.98, 0, 0.98], BENCHES = [-5.25, 0, 5.25];
/** Every place in a coach: seats along both sides first, then standing places under the straps, facing the windows. */
export const PLACES = [...[-1, 1].flatMap((s) => BENCHES.flatMap((b) => PER_BENCH.map((k) => ({ x: s * 0.72, z: b + k, sit: true, face: -s })))), ...[-1, 1].flatMap((s) => BENCHES.flatMap((b) => STRAPS.map((k) => ({ x: s * 0.47, z: b + k, sit: false, face: s }))))];
const wrap = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));

/** Everyone inside one train. `way` is 1 southbound, -1 northbound. */
export class TrainLoad {
  readonly riders: Person[] = [];
  private readonly held: boolean[][] = Array.from({ length: TRAIN.coaches }, () => PLACES.map(() => false));
  constructor(readonly id: number, readonly way: 1 | -1, private readonly random: () => number) {}

  /** Puts people in their places as if the journey were already under way. `next` is the station ahead. */
  fill(perCoach: number, next: number, choose: () => number) {
    for (let coach = 0; coach < TRAIN.coaches; coach++) { const n = Math.min(PLACES.length - 4, Math.round(perCoach * (0.75 + this.random() * 0.5))); for (let k = 0; k < n; k++) { let look = choose(); for (let i = 0; coach === 0 && !isWoman(look) && i < 60; i++) look = choose(); if (coach === 0 && !isWoman(look)) break; this.seat(newPerson(look, this.random), coach, next); } }
  }
  private seat(p: Person, coach: number, next: number) {
    const place = this.free(coach, 0); if (place < 0) return; const at = PLACES[place]; this.held[coach][place] = true; p.state = 'ride'; p.pose = at.sit ? 'sit' : 'hold'; p.speed = 0;
    p.ride = { train: this.id, coach, x: at.x, z: at.z, px: at.x, pz: at.z, into: 1, pinto: 1, place, to: this.destination(next), path: [], ready: false, door: -1, lane: 0, dir: 1 }; p.facing = p.pfacing = (at.face * Math.PI) / 2; if (!at.sit) p.pose = this.idle(); this.riders.push(p);
  }
  private idle() { const r = this.random(); return r < 0.62 ? 'hold' as const : r < 0.86 ? 'phone' as const : 'stand' as const; }
  /** A station further on, more often a near one. */
  destination(next: number) { const left = this.way > 0 ? STATIONS.length - 1 - next : next, on = Math.floor(this.random() ** 1.5 * Math.min(left + 1, 14)); return next + this.way * on; }
  /** A free place, most likely near `z`; seats are taken before straps. */
  private free(coach: number, z: number) {
    const held = this.held[coach]; let best = -1, cost = Infinity; for (let i = 0; i < PLACES.length; i++) if (!held[i]) { const c = Math.abs(PLACES[i].z - z) * 0.5 + (PLACES[i].sit ? 0 : 4) + this.random() * 5; if (c < cost) { cost = c; best = i; } } return best;
  }
  get room() { return this.held.map((h) => h.filter((x) => !x).length); }

  /** Someone has just stepped in: finds them a place and the way to it, down the middle of the coach. */
  welcome(p: Person, next: number) {
    const r = p.ride!, place = this.free(r.coach, r.z); p.state = 'ride'; p.pose = 'walk'; r.into = 1; r.dir = 1; r.ready = false; r.to = this.destination(next); this.riders.push(p); if (place < 0) { r.place = -1; r.path = [{ x: 0, z: r.z }]; return; }
    r.place = place; this.held[r.coach][place] = true; const at = PLACES[place], mid = (this.random() - 0.5) * 0.2; r.path = [{ x: Math.sign(r.x) * 0.55, z: r.z }, { x: mid, z: r.z + (at.z - r.z) * 0.25 }, { x: mid, z: at.z }, { x: at.x, z: at.z }];
  }
  /** Those getting off at `station` rise and make for doors on the side it is on. */
  prepare(station: number, side: number, soon: boolean) {
    const waiting = new Map<number, number>(); for (const p of this.riders) if (p.ride!.door >= 0) waiting.set(p.ride!.door, (waiting.get(p.ride!.door) ?? 0) + 1);
    for (const p of this.riders) { const r = p.ride!; if (r.door >= 0 || (r.to - station) * this.way > 0 || r.path.length || (!soon && this.random() > 0.04)) continue;
      let door = -1, cost = Infinity; DOOR_CENTRES.forEach((z, i) => { const d = r.coach * DOOR_CENTRES.length + i, n = waiting.get(d) ?? 0, c = Math.abs(z - r.z) + n * 3; if (n < 4 && c < cost) { cost = c; door = d; } }); if (door < 0) continue;
      const n = waiting.get(door) ?? 0; waiting.set(door, n + 1); if (r.place >= 0) this.held[r.coach][r.place] = false; r.place = -1; r.door = door; r.lane = n % 2 ? 1 : -1; const z = DOOR_CENTRES[door % DOOR_CENTRES.length], mid = (this.random() - 0.5) * 0.2; p.pose = 'walk'; r.path = [{ x: mid, z: r.z }, { x: mid, z: z + r.lane * 0.3 }, { x: side * (n < 2 ? 0.92 : 0.36), z: z + r.lane * 0.33 }]; p.timer = PLACES_RISE;
    }
  }
  /** Takes someone out of the count as they step off. */
  part(p: Person) { const i = this.riders.indexOf(p); if (i >= 0) this.riders.splice(i, 1); }

  step() {
    for (const p of this.riders) {
      const r = p.ride!; r.px = r.x; r.pz = r.z; r.pinto = r.into; p.pfacing = p.facing; if (p.state === 'cross') continue;
      const next = r.path[0], seated = r.place >= 0 && PLACES[r.place].sit; let want = p.facing;
      if (next) {
        // Rising takes a moment before the first step.
        if (p.timer > 0) { p.timer -= TICK; p.speed = 0; continue; }
        const dx = next.x - r.x, dz = next.z - r.z, d = Math.hypot(dx, dz), v = Math.min(p.pace * 0.85, 0.35 + d * 1.6) * TICK; if (d <= v + 0.02) { r.x = next.x; r.z = next.z; r.path.shift(); } else { r.x += (dx / d) * v; r.z += (dz / d) * v; } p.speed = Math.min(d, v) / TICK; if (d > 0.05) want = Math.atan2(dx, dz);
        if (!r.path.length) { p.speed = 0; if (r.door >= 0) { r.ready = true; p.pose = 'stand'; } else p.pose = seated ? 'sit' : r.place >= 0 ? this.idle() : 'stand'; }
      } else { p.speed = 0; if (r.place >= 0) want = (PLACES[r.place].face * Math.PI) / 2; else if (r.door >= 0) want = (Math.sign(r.x) || 1) * (Math.PI / 2); }
      p.facing = wrap(p.facing + Math.max(-0.42, Math.min(0.42, wrap(want - p.facing))));
    }
  }
}
/** Seconds to get up from a seat or let go of a strap. */
const PLACES_RISE = 1.9;

/** A train standing at, or running in to, one edge of a platform. */
export interface Call { platform: PlatformPeople; edge: number; load: TrainLoad; station: number; front: number; /** 1 if its doors open on the train's right. */ side: 1 | -1; doors: number; /** Seconds before the doors may close. */ left: number; /** On its way in, near enough for a queue to form, and near enough for those getting off to rise. */ coming: boolean; near: boolean; stopped: boolean }

/** A coach's way of facing as the platform measures it: `out` is 1 where the coach's right side is towards higher `a`. */
const turned = (f: number, way: number, out: number) => Math.atan2(Math.sin(f) * out, -way * Math.cos(f));
interface Doorway { busy: (Person | undefined)[]; since: number }

/** Everything that happens at the doors: getting off first, then getting on, and nobody left in the way. */
export class Doorways {
  private readonly ways = new Map<string, Doorway[]>();

  step(call: Call) {
    const { platform, edge, load, station, front, side, doors, left, coming, near, stopped } = call, e = platform.map.plan.edges[edge], train = platform.trains[edge]; train.front = front;
    // The queue forms as the train runs in and while it may still be boarded.
    train.coming = coming || (stopped && left > LAST_CALL + 1); if (near || stopped) load.prepare(station, side, stopped);
    const key = `${load.id}`, open = stopped && doors > 0.72; let ways = this.ways.get(key); if (!ways) this.ways.set(key, (ways = Array.from({ length: DOORS }, () => ({ busy: [undefined, undefined], since: 0 }))));
    for (let door = 0; door < DOORS; door++) {
      const w = ways[door], at = doorChainage(front, door, e.way), offs = load.riders.filter((p) => p.ride!.door === door); w.since = open ? w.since + TICK : 0; if (at < platform.map.c0 + 0.5 || at > platform.map.c1 - 0.5) { continue; }
      for (const lane of [0, 1]) {
        const s = lane ? 1 : -1, p = w.busy[lane]; if (p) { if (p.state === 'cross') { if (!this.cross(p, call, at, door)) continue; } else if (p.state === 'board' && p.path.length) { if (left < 1.2 || !open) { platform.callBack(p); } else continue; } w.busy[lane] = undefined; }
        if (!open) continue;
        // First those getting off, through either half of the door.
        const off = offs.find((q) => q.state === 'ride' && q.ride?.ready && q.ride.lane === s) ?? (w.since > 1.5 ? offs.find((q) => q.state === 'ride' && q.ride?.ready) : undefined);
        if (off) { off.facing = off.pfacing = turned(off.facing, e.way, -e.out * side); off.state = 'cross'; off.pose = 'walk'; off.ride!.dir = -1; off.ride!.lane = s; w.busy[lane] = off; continue; }
        if ((offs.length && w.since < 9) || left < LAST_CALL || load.room[Math.floor(door / DOOR_CENTRES.length)] < 1) continue;
        const on = platform.callForward(edge, door, s) ?? platform.callForward(edge, door, -s); if (on) { on.lane = s; on.path[0].c = at + s * 0.34; w.busy[lane] = on; }
      }
    }
  }

  /** One step through a doorway. True once through. */
  private cross(p: Person, call: Call, at: number, door: number) {
    const { platform, edge, load, station, side, front } = call, e = platform.map.plan.edges[edge], coach = Math.floor(door / DOOR_CENTRES.length), rail = e.a + e.out * 1.72, middle = -e.out;
    if (!p.ride) p.ride = { train: load.id, coach, x: 0, z: 0, px: 0, pz: 0, into: 0, pinto: 0, place: -1, to: 0, path: [], ready: false, door: -1, lane: p.lane, dir: 1 };
    const r = p.ride, centre = (coach + 0.5) * TRAIN.coachLength; let out: number; // metres from the middle of the track
    if (r.dir < 0 && r.into === 1) { out = Math.abs(r.x); p.c = front - e.way * (centre + r.z); p.a = rail + middle * out; p.pc = p.c; p.pa = p.a; }
    p.pc = p.c; p.pa = p.a; r.px = r.x; r.pz = r.z; r.pinto = r.into; p.pfacing = p.facing;
    // Quicker when the doors are about to go.
    const v = (call.left < 2 ? 1.9 : 1.15) * TICK, line = at + r.lane * 0.33, dc = Math.max(-v * 0.5, Math.min(v * 0.5, line - p.c)); p.c += dc; p.a += -middle * v * r.dir; p.speed = v / TICK; p.pose = 'walk';
    out = (p.a - rail) * middle; const t = Math.max(0, Math.min(1, (DOORWAY + 0.3 - out) / 0.55)); r.into = t * t * (3 - 2 * t); p.y = 0; r.x = side * out; r.z = (front - p.c) * e.way - centre;
    // `facing` is judged by the platform here; the coach's own is worked out on handing over.
    const want = Math.atan2(-middle * r.dir, 0.0001); p.facing = wrap(p.facing + Math.max(-0.5, Math.min(0.5, wrap(want - p.facing))));
    if (r.dir > 0 && out <= ABOARD) { platform.hand(p); r.coach = coach; p.facing = p.pfacing = -side * (Math.PI / 2); load.welcome(p, station + load.way); return true; }
    if (r.dir < 0 && out >= 1.72 + 0.95) { load.part(p); platform.receive(p); return true; }
    return false;
  }
  /** Stops anyone still in a doorway from being forgotten when a train has gone. */
  forget(id: number) { this.ways.delete(`${id}`); }
  clear() { this.ways.clear(); }
}
