import { TRAIN } from '../route/yellowLine';
import people from '../world/people.json';
import type { Seat, Way } from '../world/platform-plan';
import { BODY, EDGE_COMFORT, EDGE_LIMIT, PlatformMap, type Spot } from './platform-map';

/** Door centres in coach space, measured from the centre towards the trailing end. */
export const DOOR_CENTRES = [-7.85, -2.65, 2.65, 7.85] as const;
export const DOORS = TRAIN.coaches * DOOR_CENTRES.length;
/** Chainage of a door. `way` is 1 for our southbound trains and -1 for northbound ones. */
export const doorChainage = (front: number, door: number, way: number) => front - way * ((Math.floor(door / DOOR_CENTRES.length) + 0.5) * TRAIN.coachLength + DOOR_CENTRES[door % DOOR_CENTRES.length]);

/** The first coach in the direction of travel is reserved for women. */
export const WOMENS_DOORS = DOOR_CENTRES.length;
const WOMAN = people.people.map((p) => p.sex === 'f');
/** By which body they have been given. */
export const isWoman = (look: number) => WOMAN[look] ?? false;

export const TICK = 0.1;
/** What a person's body is doing, for whoever draws them. */
export type Pose = 'stand' | 'look' | 'phone' | 'talk' | 'listen' | 'sit' | 'walk' | 'hold';
/** `board`: walking to an open door. `cross`: in the doorway. `ride`: inside a train. */
type State = 'arrive' | 'walk' | 'stay' | 'seated' | 'queue' | 'leave' | 'board' | 'cross' | 'ride';

export interface Person {
  id: number;
  /** Fixed for life: which body and clothes to draw. */
  look: number;
  c: number; a: number; y: number;
  /** A step ago, for smooth drawing between steps. */
  pc: number; pa: number; py: number;
  /** Way the body faces: 0 towards higher chainage, turning towards higher `a`. */
  facing: number; pfacing: number;
  /** Ground speed, m/s. */
  speed: number;
  pose: Pose;
  state: State;
  pace: number;
  /** Platform edge whose trains they are waiting for, or -1 for someone only meeting a friend. */
  bound: number;
  path: Spot[];
  /** Seconds left of whatever they are doing. */
  timer: number;
  /** Where they want to face once standing. */
  want: number;
  seat?: Seat; mate?: Person; door?: { edge: number; door: number; side: number; row: number };
  /** On the stairs: which way, how far along it, and the direction of travel. */
  way?: Way; along: number; dir: 1 | -1; lane: number; laneTo: number;
  vc: number; va: number;
  /** Seconds spent unable to move on. */
  stuck: number;
  /** Times this person has been turned back from a limit. */
  turned: number;
  /** The train they are in or stepping between, if any. */
  ride?: Ride;
}

/** Someone's place in a train: metres from the middle of their coach, to its right and towards its rear. */
export interface Ride {
  train: number; coach: number; x: number; z: number; px: number; pz: number;
  /** 0 while judged by the platform, 1 by the coach, between the two in the doorway. */
  into: number; pinto: number;
  /** Seat or standing place held, and the station to get off at. */
  place: number; to: number;
  /** Way still to walk inside. */
  path: { x: number; z: number }[];
  /** At the door, ready to get off. */
  ready: boolean; door: number; lane: number; dir: 1 | -1;
}

/** What the crowd needs to know of the train due at, or standing at, each edge. */
export interface EdgeTrain { coming: boolean; front: number }

const wrap = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));
const wayLength = (w: Way) => { let l = 0; for (let i = 1; i < w.points.length; i++) l += Math.hypot(w.points[i][0] - w.points[i - 1][0], w.points[i][1] - w.points[i - 1][1]); return l; };
let last = 0;
/** Someone new, nowhere yet. */
export function newPerson(look: number, random: () => number): Person {
  return { id: ++last, look, c: 0, a: 0, y: 0, pc: 0, pa: 0, py: 0, facing: 0, pfacing: 0, speed: 0, pose: 'stand', state: 'stay', bound: 0, pace: 0.95 + random() * 0.4, path: [], timer: 0, want: 0, along: 0, dir: 1, lane: 0, laneTo: 0, vc: 0, va: 0, stuck: 0, turned: 0 };
}
const PERSONAL = 0.8, TOUCH = 0.42;

/** Everyone on one platform and its stairs. Runs in steps of TICK and never draws anything. */
export class PlatformPeople {
  readonly people: Person[] = [];
  readonly trains: EdgeTrain[];
  /** Everyone who ever came by the stairs, and everyone who left by them. */
  arrived = 0; departed = 0;
  /** Everyone who came off a train, and everyone who got on one. */
  alighted = 0; boarded = 0;
  private owed = 0;
  private quiet = 0;
  private readonly lengths: number[];
  private readonly buckets = new Map<number, Person[]>();
  private readonly takenSeats = new Set<Seat>();
  private readonly queues = new Set<string>();

  constructor(readonly map: PlatformMap, private readonly random: () => number, /** People wanted on the platform. */ public target: number, /** Picks who comes next. */ private readonly choose: () => number = () => 0) {
    this.trains = map.plan.edges.map(() => ({ coming: false, front: 0 })); this.lengths = map.plan.ways.map(wayLength);
  }

  private person() { const p = newPerson(this.choose(), this.random); p.bound = this.random() < 0.1 ? -1 : Math.floor(this.random() * this.trains.length); return p; }

  /** Fills the platform as if the day had been going on. Only for when nobody can see it. */
  populate() {
    while (this.people.length < this.target) {
      const p = this.person(), s = this.map.spot(this.random); if (this.people.some((q) => Math.hypot(q.c - s.c, q.a - s.a) < 0.9)) { if (this.random() < 0.02) break; continue; }
      p.c = p.pc = s.c; p.a = p.pa = s.a; p.facing = p.pfacing = this.random() * 6.28; this.people.push(p); this.arrived++; this.settle(p, this.random() * 20);
    }
    for (let t = 0; t < 40; t += TICK) this.step();
  }

  /** Sends one new person up or down the stairs onto the platform. */
  private enter() {
    const ways = this.map.plan.ways, k = Math.floor(this.random() * ways.length), p = this.person(); p.state = 'arrive'; p.way = ways[k]; p.along = this.lengths[k]; p.dir = -1; p.lane = p.laneTo = -p.way.half * this.abreast(); p.pose = 'walk';
    if (this.people.some((q) => q.way === p.way && Math.abs(q.along - p.along) < 0.8 && q.dir === -1 && Math.abs(q.laneTo - p.laneTo) < 0.3)) return;
    this.onWay(p); p.pc = p.c; p.pa = p.a; p.py = p.y; p.pfacing = p.facing; this.people.push(p); this.arrived++;
  }

  /** Puts someone at their place on the stairs. */
  private onWay(p: Person) {
    const pts = p.way!.points; let left = p.along, i = 1;
    for (; i < pts.length - 1; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (left <= l) break; left -= l; }
    const [c0, a0, y0] = pts[i - 1], [c1, a1, y1] = pts[i], l = Math.hypot(c1 - c0, a1 - a0) || 1, t = Math.max(0, Math.min(1, left / l)), dc = (c1 - c0) / l, da = (a1 - a0) / l;
    // People keep left, as on every stair in the metro.
    p.c = c0 + (c1 - c0) * t - da * p.lane; p.a = a0 + (a1 - a0) * t + dc * p.lane; p.y = y0 + (y1 - y0) * t; p.facing = Math.atan2(da * p.dir, dc * p.dir);
    return Math.abs(y1 - y0) > 0.01;
  }

  private bucket(c: number) { return Math.floor(c / 1.5); }

  /** Chooses something to do next. */
  private decide(p: Person) {
    const r = this.random(); this.release(p);
    if (this.people.length > this.target * 1.15 && r < 0.3) { this.goHome(p); return; }
    if (this.trains[p.bound]?.coming && this.queue(p, p.bound)) return;
    if (r < 0.22) { const seat = this.freeSeat(p); if (seat) { p.seat = seat; this.takenSeats.add(seat); this.walkTo(p, this.map.hold(seat.c, seat.a + seat.face * 0.5)); return; } }
    if (r < 0.40) { const q = this.people.find((o) => o !== p && o.state === 'stay' && !o.mate && !o.seat && Math.abs(o.c - p.c) < 14); if (q && this.meet(p, q)) return; }
    this.walkTo(p, this.map.spot(this.random, p.c, r < 0.8 ? 7 : 28));
  }
  private meet(p: Person, q: Person) {
    for (let i = 0; i < 6; i++) { const t = this.random() * 6.28, c = q.c + Math.cos(t) * 0.95, a = q.a + Math.sin(t) * 0.95; if (this.map.edgeDistance(a) > EDGE_COMFORT && this.map.walkable(c, a, BODY + 0.1)) { p.mate = q; q.mate = p; q.timer = Math.max(q.timer, 25); this.walkTo(p, { c, a }); return true; } }
    return false;
  }
  private freeSeat(p: Person) { let best: Seat | undefined, d = 22; for (const s of this.map.plan.seats) { const e = Math.abs(s.c - p.c); if (e < d && !this.takenSeats.has(s)) { d = e; best = s; } } return best; }

  /** Lines up beside the nearest door of a train that is on its way in, leaving the middle clear for those getting off. */
  private queue(p: Person, edge: number) {
    const { a, out, way } = this.map.plan.edges[edge], { front } = this.trains[edge], coach = TRAIN.coachLength, guess = Math.floor(((front - p.c) * way) / coach) * DOOR_CENTRES.length; const men = !isWoman(p.look); let best: Person['door'], cost = men && guess < WOMENS_DOORS ? 36 : 16, at = 0;
    for (let door = Math.max(men ? WOMENS_DOORS : 0, guess - 4); door < Math.min(DOORS, guess + 8); door++) { const c = doorChainage(front, door, way); for (const side of [-1, 1]) for (let row = 0; row < 3; row++) {
      if (this.queues.has(`${edge}/${door}/${side}/${row}`)) continue; const e = Math.abs(c + side * 1.15 - p.c) + row * 2.2; if (e < cost && this.map.walkable(c + side * 1.15, a - out * (EDGE_COMFORT + 0.05 + row * 0.75))) { cost = e; best = { edge, door, side, row }; at = c + side * 1.15; } break; } }
    if (!best) return false;
    p.door = best; this.queues.add(this.slot(best)); p.timer = 4 + this.random() * 14; this.walkTo(p, { c: at + (this.random() - 0.5) * 0.16, a: a - out * (EDGE_COMFORT + 0.05 + best.row * 0.75) }); p.state = 'queue'; return true;
  }
  /** Sends the next person in line beside a door towards it. Returns them, or nothing if nobody there is ready. */
  callForward(edge: number, door: number, side: number): Person | undefined {
    let best: Person | undefined; for (const p of this.people) if (p.state === 'queue' && p.door!.edge === edge && p.door!.door === door && p.door!.side === side && (!p.path.length || Math.hypot(p.path[0].c - p.c, p.path[0].a - p.a) < 2.5) && (!best || p.door!.row < best.door!.row)) best = p;
    if (!best) return; const { a, out, way } = this.map.plan.edges[edge], c = doorChainage(this.trains[edge].front, door, way) + side * 0.34; this.queues.delete(this.slot(best.door!)); best.state = 'board'; best.pose = 'walk'; best.stuck = 0; best.path = [{ c, a: a - out * (EDGE_LIMIT + 0.05) }]; best.lane = side; return best;
  }
  /** Someone has stepped into a train and is no longer the platform's to look after. */
  hand(p: Person) { const i = this.people.indexOf(p); if (i >= 0) { this.people.splice(i, 1); this.boarded++; } this.release(p); }
  /** Someone has stepped off a train and makes for the stairs. */
  receive(p: Person) { const h = this.map.hold(p.c, p.a); p.c = h.c; p.a = h.a; p.y = 0; p.vc = p.va = 0; p.ride = undefined; this.people.push(p); this.alighted++; this.goHome(p); }
  /** Whoever was about to board and may not any more walks back in. */
  callBack(p: Person) { p.ride = undefined; this.release(p); this.walkTo(p, this.map.spot(this.random, p.c, 5)); }
  private slot(d: NonNullable<Person['door']>) { return `${d.edge}/${d.door}/${d.side}/${d.row}`; }

  private goHome(p: Person) {
    const ways = this.map.plan.ways, way = ways[Math.floor(this.random() * ways.length)], [c, a] = way.points[0]; p.state = 'leave'; p.pose = 'walk'; p.way = way; p.laneTo = way.half * this.abreast(); p.stuck = 0; p.path = this.map.route(p, this.map.hold(c, a));
  }
  /** Two can walk side by side on each half of the stairs. */
  private abreast() { return this.random() < 0.5 ? 0.28 : 0.98; }
  private walkTo(p: Person, to: Spot) { p.state = 'walk'; p.pose = 'walk'; p.stuck = 0; p.path = this.map.route(p, to); }
  private release(p: Person) {
    if (p.seat) this.takenSeats.delete(p.seat); if (p.door) this.queues.delete(this.slot(p.door)); p.seat = undefined; p.door = undefined;
    if (p.mate) { p.mate.mate = undefined; p.mate.timer = Math.min(p.mate.timer, 2); p.mate = undefined; }
  }
  /** Stands still for a while, doing what people do. */
  private settle(p: Person, seconds: number) {
    p.state = 'stay'; p.path = []; p.timer = seconds; const r = this.random(), e = this.map.plan.edges[Math.floor(this.random() * this.map.plan.edges.length)];
    p.pose = p.mate ? 'talk' : r < 0.34 ? 'phone' : r < 0.6 ? 'look' : 'stand'; p.want = p.mate ? Math.atan2(p.mate.a - p.a, p.mate.c - p.c) : (e.out * Math.PI) / 2 + (this.random() - 0.5) * 1.4;
    if (p.mate) { p.mate.pose = 'listen'; p.mate.want = wrap(p.want + Math.PI); p.mate.timer = Math.max(p.mate.timer, seconds); }
  }
  /** Turned round at a limit: picks somewhere further in and walks there. */
  private turnBack(p: Person) {
    p.turned++; p.stuck = 0; if (p.state === 'board') { this.callBack(p); return; } if (p.state === 'leave') { this.goHome(p); return; }
    if (p.door) { this.walkBack(p); return; } this.release(p); this.walkTo(p, this.map.spot(this.random, p.c, 5));
  }
  private walkBack(p: Person) { const d = p.door!, { a, out, way } = this.map.plan.edges[d.edge]; this.walkTo(p, { c: doorChainage(this.trains[d.edge].front, d.door, way) + d.side * 1.15, a: a - out * (EDGE_COMFORT + 0.05 + d.row * 0.75) }); p.state = 'queue'; }

  /** Shoves someone, as a crowd might. The platform's limits still hold. */
  push(p: Person, dc: number, da: number) { this.move(p, dc, da); }

  /** Moves someone as far as the limits allow. This is the only way anyone on the platform ever changes place. */
  private move(p: Person, dc: number, da: number) {
    const c = p.c + dc, a = p.a + da; if (this.map.walkable(c, a)) { p.c = c; p.a = a; return true; }
    // Held at the limit: slide along it if that is allowed.
    if (this.map.walkable(c, p.a)) { p.c = c; return false; } if (this.map.walkable(p.c, a)) { p.a = a; return false; }
    const h = this.map.hold(c, a); if (this.map.walkable(h.c, h.a) && Math.hypot(h.c - p.c, h.a - p.a) < Math.hypot(dc, da) + 0.02) { p.c = h.c; p.a = h.a; }
    return false;
  }

  step() {
    const dt = TICK, { people } = this;
    let staying = 0; for (const p of people) if (p.state !== 'leave') staying++;
    // New arrivals come one at a time, as many as are missing.
    this.owed += dt * Math.min(1.1, Math.max(0, (this.target - staying) * 0.09)); if (this.owed > 1) { this.owed--; this.enter(); }
    // Even a full platform sees people come and go.
    if ((this.quiet += dt) > 16) { const p = people[Math.floor(this.random() * people.length)]; if (p?.state === 'stay' && !p.mate) { this.quiet = 0; this.release(p); this.goHome(p); } }
    this.buckets.clear(); for (const p of people) if (p.state !== 'arrive' && !(p.state === 'leave' && !p.path.length)) { const b = this.bucket(p.c), l = this.buckets.get(b); if (l) l.push(p); else this.buckets.set(b, [p]); }

    for (let i = people.length - 1; i >= 0; i--) {
      const p = people[i]; p.pc = p.c; p.pa = p.a; p.py = p.y; p.pfacing = p.facing;
      if (p.state === 'cross') continue; // in a doorway: the train's doors look after them
      if (p.way && (p.state === 'arrive' || (p.state === 'leave' && !p.path.length))) {
        const stairs = this.onWay(p), want = stairs ? 0.62 : p.pace; let v = want;
        for (const q of people) if (q !== p && q.way === p.way && q.dir === p.dir && (q.state === 'arrive' || (q.state === 'leave' && !q.path.length))) { const gap = (q.along - p.along) * p.dir; if (gap > 0 && gap < 1 && Math.abs(q.lane - p.lane) < 0.34) v = Math.min(v, Math.max(0, gap - 0.52) * 2); }
        p.speed += (v - p.speed) * 0.4; p.along += p.dir * p.speed * dt; p.lane += Math.max(-0.05, Math.min(0.05, p.laneTo - p.lane)); const f = p.pfacing; this.onWay(p); p.facing = f + wrap(p.facing - f) * 0.35; p.pose = 'walk';
        if (p.dir > 0 && p.along >= this.lengths[this.map.plan.ways.indexOf(p.way)]) { this.release(p); people.splice(i, 1); this.departed++; continue; }
        if (p.dir < 0 && p.along <= 0) { p.y = 0; const h = this.map.hold(p.c, p.a); p.c = h.c; p.a = h.a; p.way = undefined; this.decide(p); }
        continue;
      }
      this.walk(p, dt);
    }
  }

  private walk(p: Person, dt: number) {
    const still = !p.path.length; let vc = 0, va = 0;
    if (!still) {
      const next = p.path[0], dc = next.c - p.c, da = next.a - p.a, d = Math.hypot(dc, da), last = p.path.length === 1;
      if (d < (last ? (p.state === 'leave' ? 0.7 : 0.12) : 0.35)) { p.path.shift(); if (last) { this.reached(p); return; } }
      else { const v = Math.min(p.pace, last ? Math.max(0.3, d * 1.6) : p.pace); vc = (dc / d) * v; va = (da / d) * v; }
    }
    // Keep out of each other's way, stepping to the left of anyone met head on.
    if (p.state !== 'seated') for (let b = this.bucket(p.c) - 1, k = 0; k < 3; k++, b++) for (const q of this.buckets.get(b) ?? []) {
      if (q === p) continue; const dc = p.c - q.c, da = p.a - q.a, d = Math.hypot(dc, da) || 0.01; if (d > PERSONAL || (p.mate === q && d > 0.6)) continue;
      const f = ((PERSONAL - d) / PERSONAL) * (still ? 0.25 : 1.15) * (d < TOUCH ? 1.8 : 1) * (p.stuck > 1.6 ? 0.35 : 1); vc += (dc / d) * f; va += (da / d) * f; if (!still) { vc += (-da / d) * f * 0.7; va += (dc / d) * f * 0.7; }
    }
    // Slow down and lean inwards near an edge.
    if (p.state !== 'seated') { const { edges } = this.map.plan; for (const e of edges) { const d = (p.a - e.a) * -e.out; if (d < 1.0 && p.state !== 'board') va -= e.out * (1.0 - d) * 0.45; } }
    if (still && Math.hypot(vc, va) < 0.12) vc = va = 0;
    const l = Math.hypot(vc, va), cap = still ? 0.3 : p.pace * 1.1; if (l > cap) { vc *= cap / l; va *= cap / l; }
    const ease = 1 - Math.exp(-dt * 6); p.vc += (vc - p.vc) * ease; p.va += (va - p.va) * ease; const fromC = p.c, fromA = p.a; let free = true;
    if (Math.hypot(p.vc, p.va) > 0.02) free = this.move(p, p.vc * dt, p.va * dt); else p.vc = p.va = 0;
    const went = Math.hypot(p.c - fromC, p.a - fromA) / dt; p.speed += (went - p.speed) * 0.5; if (p.speed < 0.03) p.speed = 0;
    if (!still) { p.stuck = went < 0.18 ? p.stuck + dt : Math.max(0, p.stuck - dt * 2); if ((!free && p.stuck > 0.7) || p.stuck > 4) { this.turnBack(p); return; } }

    const aim = p.state === 'seated' && p.seat ? (p.seat.face * Math.PI) / 2 : went > 0.25 && !still ? Math.atan2(p.a - fromA, p.c - fromC) : still ? p.want : p.facing, turn = wrap(aim - p.facing), most = (still ? 2.2 : 4.5) * dt;
    p.facing = wrap(p.facing + Math.max(-most, Math.min(most, turn))); if (still) this.wait(p, dt);
  }

  private reached(p: Person) {
    p.vc = p.va = 0;
    if (p.state === 'board') { p.state = 'cross'; return; }
    if (p.state === 'leave') { p.along = 0; p.dir = 1; this.join(p); return; }
    if (p.state === 'queue') { const e = this.map.plan.edges[p.door!.edge]; p.want = (e.out * Math.PI) / 2; p.pose = this.random() < 0.3 ? 'phone' : 'stand'; return; }
    if (p.seat) { p.state = 'seated'; p.pose = 'sit'; p.timer = 25 + this.random() * 60; return; }
    this.settle(p, p.mate ? 14 + this.random() * 30 : 5 + this.random() * 26);
  }
  /** Steps onto the stairs from wherever the walk there ended, keeping to that side. */
  private join(p: Person) { const [c0, a0] = p.way!.points[0], [c1, a1] = p.way!.points[1], l = Math.hypot(c1 - c0, a1 - a0) || 1, dc = (c1 - c0) / l, da = (a1 - a0) / l; p.along = Math.max(0, (p.c - c0) * dc + (p.a - a0) * da); p.lane = (p.a - a0) * dc - (p.c - c0) * da; }

  private wait(p: Person, dt: number) {
    const coming = !!this.trains[p.bound]?.coming;
    if (p.state === 'queue') { if (!this.trains[p.door!.edge].coming && (p.timer -= dt) < 0) { this.release(p); this.decide(p); } return; }
    if (p.state === 'seated') { if ((p.timer -= dt) < 0 || (coming && this.random() < 0.02)) { const s = p.seat!, h = this.map.hold(s.c, s.a + s.face * 0.5); p.c = h.c; p.a = h.a; p.state = 'stay'; this.decide(p); } return; }
    // Finding themselves too near the edge, people walk back in.
    if (this.map.edgeDistance(p.a) < EDGE_COMFORT - 0.25) { this.turnBack(p); return; }
    if ((p.timer -= dt) < 0 || (coming && !p.mate && this.random() < 0.03)) this.decide(p);
  }
}
