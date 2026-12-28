import * as THREE from 'three';
import { headingAt } from '../route/track';
import { LINE, STATIONS } from '../route/yellowLine';
import { Doorways, TrainLoad, type Call } from '../sim/boarding';
import { PlatformPeople, TICK, type Person } from '../sim/crowd';
import type { OtherTrain } from '../sim/opposite';
import type { Sim } from '../sim/sim';
import { PlatformMap } from '../sim/platform-map';
import { otherTrackAt, stationSpan } from './layout';
import { CAST, clipOf, motionOf, PeopleView, play, type Clip, type Kind, type Motion } from './people';
import { FLOOR_HEIGHT, platformPlan, stopAt } from './platform-plan';
import { trackToWorld } from './sweep';

const BUILD = 480, DRAW = 380;
const seeded = (s: number) => () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0x100000000; };
const tones = (list: string[]) => list.map((h) => new THREE.Color(h));
/** Colours of saree and border, chosen as pairs. */
const SAREES = [['#8f3345', '#c9a052'], ['#3a6b5c', '#c4a65c'], ['#bd6a3d', '#7d2f3a'], ['#47567f', '#bf9550'], ['#cfa647', '#97404a'], ['#754a70', '#cda968'], ['#d6cab4', '#a14a42'], ['#437f88', '#cb9552'], ['#b5607a', '#4a6a57'], ['#6f7f5a', '#b0683f']].map(tones);
/** Everyday colours: mostly quiet, a few bright. Shirts for the office are kept light. */
const TOPS = tones(['#e8e6e0', '#d3d6da', '#2b2d33', '#3d4a63', '#7b8794', '#8c3b3f', '#4f6b5a', '#c7a552', '#b86f5c', '#5f7fa6', '#6d5a7c', '#d9c3b0', '#1f2a3a', '#a9b7a2', '#c98a94']);
const SHIRTS = tones(['#f0f0ee', '#dfe6ee', '#c3d3e4', '#e9dfe2', '#d6dccf', '#9fb4cc', '#b9c0c8', '#e6e2d2']), BLAZERS = tones(['#2c3040', '#4a4d55', '#7d6a5b', '#b7a48f', '#6a2f3a', '#8d8f94', '#c4a4a2', '#38473f']), JACKETS = tones(['#33363c', '#4c4a45', '#27324a', '#5d4a3a', '#3e4a40', '#6c6f74']), KURTIS = tones(['#a63d57', '#2f6f78', '#d9a441', '#3d4f86', '#c9c2b2', '#7a3f6d', '#56774f', '#c96b45', '#e2dccb', '#24262d']);
const DRESSES = tones(['#8f3a4a', '#2f4a6b', '#23252b', '#4f6b52', '#b9854f', '#6a4a6f', '#c9b8a2', '#35616a']), HOODIES = tones(['#2b2d33', '#55585e', '#27354e', '#5b2c30', '#3f4d3d', '#8b8d8f', '#7a5b3a', '#c2bfb6']);
const JEANS = tones(['#33465f', '#4a6280', '#6c86a3', '#1f2a3c', '#25262b', '#52565c', '#8ea2b8']), SLACKS = tones(['#1d1f25', '#2b3040', '#3d3f45', '#4e463c', '#6d6353', '#23262b']), SLIM = tones(['#1c1d22', '#e4dfd2', '#2c3550', '#5b2f3c', '#6b6455']);
const BAGS = tones(['#23262b', '#2d3a52', '#4b4f57', '#5c2f33', '#3f4b3c', '#7a5a3c', '#1b1c1f', '#36506b']), PURSES = tones(['#6b4228', '#22201f', '#a5713f', '#7d2b35', '#c2a98a', '#43322b']);
const WRAPS = tones(['#8f2f2a', '#c77f35', '#24407a', '#1e1f24', '#6e1f38', '#d9d4c5', '#2f5a4a', '#3b3d44', '#7f8794']), KURTAS = tones(['#ebe7dc', '#d9d2bf', '#b9c8d6', '#8a9a86', '#3d4a5c', '#c9b18a']), PYJAMAS = tones(['#e6e1d6', '#efece4', '#d6cfbd']);

/** Which colours each outfit comes in: top, then trousers. */
const WARDROBE: Record<string, [THREE.Color[], THREE.Color[]]> = {
  dress: [DRESSES, []], 'long-kurti': [KURTIS, SLIM], 'shirt-f': [SHIRTS.concat(TOPS), JEANS], cardigan: [BLAZERS, SLACKS], hoodie: [HOODIES, JEANS], 'tee-m': [TOPS, JEANS], 'shirt-m': [SHIRTS.concat(TOPS), JEANS], sweater: [JACKETS.concat(BLAZERS), SLACKS],
  'student-f': [TOPS, JEANS], 'student-m': [TOPS, JEANS], 'office-m': [SHIRTS, SLACKS], 'office-f': [BLAZERS, JEANS], 'casual-m': [JACKETS, JEANS], kurti: [KURTIS, SLIM], turban: [SHIRTS, WRAPS], kurta: [KURTAS, PYJAMAS],
};

interface Shown { motion: Motion; a: THREE.Color | null; b: THREE.Color | null; bag: THREE.Color; size: number; /** When last drawn. */ at: number }
interface Platform { crowd: PlatformPeople; station: number; far: boolean; from: number; to: number; sign: number; across: number; open: boolean }
/** Where one coach is, and how it is turned. */
export interface CoachPlace { position: THREE.Vector3; quaternion: THREE.Quaternion }
/** What the passengers need to know of the world this frame. */
export interface Scene { sim: Sim; others: readonly OtherTrain[]; /** Camera, in world coordinates. */ eye: THREE.Vector3; /** Seconds after midnight. */ clock: number; inCab: boolean; own: (coach: number) => CoachPlace; other: (id: number, coach: number) => CoachPlace | undefined; /** The game is short of time to draw. */ strained: boolean; /** Whether the camera can see something here. */ sees: (x: number, y: number, z: number) => boolean }

const pick2 = <T>(l: T[], r: () => number) => l[Math.floor(r() * l.length)];
/** Stations where one sort of traveller is more common than elsewhere. */
const CAMPUS = new Set(['Vishwavidyalaya', 'Guru Tegh Bahadur Nagar', 'Hauz Khas', 'Saket', 'Malviya Nagar', 'Model Town']), OFFICES = new Set(['Rajiv Chowk', 'Patel Chowk', 'Central Secretariat', 'Udyog Bhawan', 'Sikanderpur', 'MG Road', 'IFFCO Chowk', 'Millennium City Centre Gurugram', 'Guru Dronacharya', 'Jor Bagh', 'Lok Kalyan Marg']);
const LOCAL: Partial<Record<Kind, number>>[] = STATIONS.map((s) => (CAMPUS.has(s.name) ? { student: 1.7 } : OFFICES.has(s.name) ? { office: 1.7 } : {}));
/** Picks who turns up at a station, by how common each person is there. */
function chooser(station: number, random: () => number) {
  const weight = CAST.map((c) => c.often * (LOCAL[station][c.kind] ?? 1)), total = weight.reduce((a, b) => a + b, 0), last: number[] = [];
  // The same body does not turn up again until three others have.
  return () => { let i = 0; for (let t = 0; t < 12; t++) { let r = random() * total; i = 0; while (i < weight.length - 1 && (r -= weight[i]) > 0) i++; if (!last.includes(i)) break; } last.push(i); if (last.length > 3) last.shift(); return i; };
}
const wrap = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));

/** Rush hour, 0 to 1, by the clock: Delhi's peaks are about half past nine and half past six. */
export function rush(clock: number) { const h = clock / 3600, near = (at: number, wide: number) => Math.exp(-(((h - at) / wide) ** 2)); return Math.max(near(9.4, 1.5), near(18.4, 1.9)) * (h > 22 || h < 6 ? 0.3 : 1); }
/** People wanted on a platform: about 25 when quiet, up to 70 at a busy interchange. */
export const crowdSize = (station: number, clock: number) => Math.round((23 + 23 * rush(clock)) * (STATIONS[station].interchange ? 1.52 : 1));
const OWN = -1;

/** Everyone who travels: on the platforms, at the doors and in the trains. */
export class Passengers {
  readonly view = new PeopleView();
  private readonly platforms = new Map<string, Platform>();
  private readonly loads = new Map<number, TrainLoad>();
  private readonly doorways = new Doorways();
  private readonly shown = new Map<number, Shown>();
  /** The platform each train is at, for those in its doorways. */
  private readonly at = new Map<number, Platform>();
  private sim?: Sim;
  private owed = 0; private time = 0; private ease = 1;
  private readonly here = new THREE.Vector3(); private readonly there = new THREE.Vector3(); private readonly face = new THREE.Vector3();

  private key(station: number, far: boolean) { return `${station}${far && STATIONS[station].platform !== 'island'}`; }
  private build(station: number, far: boolean, clock: number): Platform {
    const s = STATIONS[station], span = stationSpan(s), island = s.platform === 'island', crowd = new PlatformPeople(new PlatformMap(platformPlan(station, far)), seeded(913 + station * 9397 + (far ? 40503 : 0)), Math.round(crowdSize(station, clock) * this.ease), chooser(station, seeded(station * 131 + (far ? 7 : 3)))); crowd.populate();
    return { crowd, station, far, ...span, sign: s.doors === 'right' ? 1 : -1, across: otherTrackAt(s) * (island ? 1 : -1), open: s.elevated };
  }
  private load(id: number, way: 1 | -1, next: number, clock: number) {
    let l = this.loads.get(id); if (!l) { const random = seeded(id * 7717 + 99); this.loads.set(id, (l = new TrainLoad(id, way, random))); l.fill((9 + 21 * rush(clock)) * this.ease, next, chooser(Math.max(0, Math.min(STATIONS.length - 1, next)), random)); } return l;
  }

  update(w: Scene, dt: number) {
    const { sim, others, clock } = w, player = sim.train.s;
    if (sim !== this.sim) { this.sim = sim; this.platforms.clear(); this.loads.clear(); this.at.clear(); this.shown.clear(); this.doorways.clear(); }
    // Fewer people join in when the game is short of time; nobody already here is taken away.
    this.ease = Math.max(0.55, Math.min(1, this.ease + (w.strained ? -0.03 : 0.004) * dt));
    STATIONS.forEach((s, i) => { const { from, to } = stationSpan(s), near = player > from - BUILD && player < to + BUILD; for (const far of s.platform === 'island' ? [false] : [false, true]) { const key = this.key(i, far), had = this.platforms.get(key); if (near && !had) this.platforms.set(key, this.build(i, far, clock)); else if (!near && had && (player < from - BUILD - 60 || player > to + BUILD + 60)) this.platforms.delete(key); else if (had) had.crowd.target = Math.round(crowdSize(i, clock) * this.ease); } });
    this.load(OWN, 1, sim.station, clock); const alive = new Set([OWN]); for (const o of others) if (o.next >= 0) { alive.add(o.id); this.load(o.id, -1, o.next, clock); } for (const id of this.loads.keys()) if (!alive.has(id)) { this.loads.delete(id); this.doorways.forget(id); this.at.delete(id); }
    this.owed = Math.min(this.owed + dt, 0.5); const steps = Math.floor(this.owed / TICK); this.owed -= steps * TICK; this.time += dt; for (let k = 0; k < steps; k++) this.step(w);
    this.draw(w, this.owed / TICK, dt);
  }

  /** One tenth of a second for everyone. */
  step({ sim, others }: Pick<Scene, 'sim' | 'others'>) {
    for (const p of this.platforms.values()) { for (const t of p.crowd.trains) t.coming = false; }
    const calls: Call[] = [], call = (id: number, way: 1 | -1, station: number, front: number, away: number, stopped: boolean, doors: number, left: number) => {
      const p = this.platforms.get(this.key(station, way < 0)), load = this.loads.get(id); if (!p || !load) return; const edge = p.crowd.map.plan.edges.findIndex((e) => e.way === way); if (edge < 0) return; if (stopped) this.at.set(id, p);
      if (stopped || away < 420) calls.push({ platform: p.crowd, edge, load, station, front: stopped ? front : stopAt(station, way), side: STATIONS[station].doors === 'right' ? 1 : -1, doors, left, coming: !stopped, near: away < 170, stopped });
    };
    if (sim.toMarker > -LINE.doorTolerance - 1) call(OWN, 1, sim.station, sim.train.s, Math.max(0, sim.toMarker), sim.serving, sim.serving && sim.doors.side === STATIONS[sim.station].doors ? sim.doors.position : 0, sim.dwell);
    // The doors of the other trains start to close a little before they leave.
    for (const o of others) if (o.next >= 0) call(o.id, -1, o.next, o.front, o.away, o.station === o.next, o.station === o.next ? o.doors.position : 0, o.left - 3.8);
    for (const c of calls) this.doorways.step(c); for (const p of this.platforms.values()) p.crowd.step(); for (const l of this.loads.values()) l.step();
  }
  private dress(p: Person): Shown {
    const r = seeded(p.id * 7919 + 13), c = CAST[p.look], pick = (l: THREE.Color[]) => l[Math.floor(r() * l.length)], pair = pick2(SAREES, r), [tops, legs] = WARDROBE[c.name] ?? [TOPS, JEANS], a = c.saree ? pair[0] : pick(tops);
    // A dress is one colour from top to hem.
    return { motion: this.midway(p), a, b: c.saree ? pair[1] : legs.length ? pick(legs) : a, bag: pick(c.carry?.some((x) => x === 'handbag' || x === 'purse') ? PURSES : BAGS), size: (c.sex === 'f' ? 0.915 : 0.93) + r() * 0.06, at: this.time };
  }

  private draw(w: Scene, t: number, dt: number) {
    const player = w.sim.train.s, seen = new Set<number>(); this.view.begin();
    for (const p of this.platforms.values()) if (player > p.from - DRAW && player < p.to + DRAW) for (const q of p.crowd.people) { seen.add(q.id); this.person(q, w, t, dt, p); }
    for (const l of this.loads.values()) for (const q of l.riders) { if (q.state === 'ride' && l.id === OWN && w.inCab) continue; seen.add(q.id); this.person(q, w, t, dt, this.at.get(l.id)); }
    for (const id of this.shown.keys()) if (!seen.has(id)) this.shown.delete(id); this.view.end();
  }

  private person(q: Person, w: Scene, t: number, dt: number, p?: Platform) {
    const r = q.ride, into = r ? r.pinto + (r.into - r.pinto) * t : 0, coach = r && into > 0 ? (r.train === OWN ? w.own(r.coach) : w.other(r.train, r.coach)) : undefined, f = q.pfacing + wrap(q.facing - q.pfacing) * t; let yaw = 0;
    if (r && into >= 1 && !coach) return;
    if (into < 1 || q.state === 'cross') {
      if (!p) return; const c = q.pc + (q.c - q.pc) * t, a = q.pa + (q.a - q.pa) * t, y = q.py + (q.y - q.py) * t; trackToWorld(c, p.sign * (p.far ? p.across - a : a), FLOOR_HEIGHT + y, this.here);
      const h = headingAt(c), side = p.sign * (p.far ? -1 : 1), dc = Math.cos(f), da = Math.sin(f) * side; yaw = Math.atan2(Math.sin(h) * dc - Math.cos(h) * da, Math.cos(h) * dc + Math.sin(h) * da);
    }
    if (coach) {
      const sway = q.state === 'ride' && q.pose !== 'walk' && r!.train === OWN ? 0.012 * Math.min(1, Math.abs(w.sim.train.v) / 12) * Math.sin(this.time * 1.9 + q.id) : 0; this.there.set(r!.px + (r!.x - r!.px) * t + sway, 1.1, r!.pz + (r!.z - r!.pz) * t).applyQuaternion(coach.quaternion).add(coach.position);
      if (q.state === 'cross') this.here.lerp(this.there, into); else { this.here.copy(this.there); this.face.set(Math.sin(f), 0, Math.cos(f)).applyQuaternion(coach.quaternion); yaw = Math.atan2(this.face.x, this.face.z); }
    }
    const away = this.here.distanceTo(w.eye); if ((coach && away > 150) || (away > 9 && !w.sees(this.here.x, this.here.y + 0.9, this.here.z))) return; let s = this.shown.get(q.id); if (!s) this.shown.set(q.id, (s = this.dress(q))); else if (this.time - s.at > 0.5) s.motion = this.midway(q); s.at = this.time; this.pose(q, s, dt);
    this.view.add(q.look, into > 0.5 ? 'train' : p!.open ? 'open' : 'hall', away, this.here.x, this.here.y, this.here.z, yaw, s.motion, s.size, s.a, s.b, s.bag);
  }

  /** The movement someone is in the middle of when first seen. */
  private midway(q: Person) { const v = q.speed / 0.95, c: Clip = q.state === 'seated' || (q.state === 'ride' && q.pose === 'sit') ? 'sit' : v > 0.18 ? (v < 0.8 ? 'stroll' : v < 1.02 ? 'slow' : v < 1.4 ? 'walk' : 'fast') : q.pose === 'hold' ? 'hold' : 'stand'; return motionOf(q.look, c, (q.id * 1.7) % 6 % clipOf(q.look, c).seconds); }
  /** Matches the body to what the person is doing. Steps always cover the ground actually walked. */
  private pose(q: Person, s: Shown, dt: number) {
    const m = s.motion, now = m.clip.name as Clip, ending = m.time >= m.clip.seconds - 0.05;
    if (q.state === 'seated' || (q.state === 'ride' && q.pose === 'sit')) { play(m, q.look, now === 'sitdown' && !ending ? 'sitdown' : now === 'sit' || now === 'sitdown' ? 'sit' : 'sitdown', dt); return; }
    if (now === 'sit' || now === 'sitdown') { play(m, q.look, 'standup', dt); return; }
    if (now === 'standup' && !ending && q.speed < 0.2) { play(m, q.look, 'standup', dt, 1.25); return; }
    if (q.speed > 0.18) { const v = q.speed / s.size, clip: Clip = v < 0.8 ? 'stroll' : v < 1.02 ? 'slow' : v < 1.4 ? 'walk' : 'fast', had = clipOf(q.look, now).speed, use = had > 0.1 && v > had * 0.72 && v < had * 1.3 ? now : clip; play(m, q.look, use, dt, v / clipOf(q.look, use).speed); return; }
    play(m, q.look, q.pose === 'walk' || q.pose === 'sit' ? 'stand' : q.pose, dt, 1, 0.4);
  }
}
