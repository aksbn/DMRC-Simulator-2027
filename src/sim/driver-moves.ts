import type { Side } from '../route/yellowLine';

/*
 * What the driver seen from outside does with himself. Duty comes first: his right hand stays on the lever while it is
 * being worked, near a stop and in an emergency, and small human habits fill the quiet stretches. No graphics.
 */
export type Gesture = 'point' | 'press' | 'platform' | 'look' | 'mirror' | 'stretch' | 'rub' | 'wipe' | 'watch' | 'collar' | 'moustache' | 'yawn';
/** Seconds each lasts, which hands it takes off the desk, and how often he does it. Duties have no `often`. */
export const GESTURES: Record<Gesture, { seconds: number; hands: 'none' | 'left' | 'right' | 'both'; often?: number }> = {
  point: { seconds: 2.4, hands: 'right' }, press: { seconds: 1.7, hands: 'left' }, platform: { seconds: 4.5, hands: 'none' },
  look: { seconds: 4.2, hands: 'none', often: 3 }, mirror: { seconds: 2.8, hands: 'none', often: 2 }, stretch: { seconds: 3.6, hands: 'none', often: 1 },
  rub: { seconds: 3.8, hands: 'both', often: 1.6 }, wipe: { seconds: 3.4, hands: 'right', often: 1.4 }, watch: { seconds: 3, hands: 'left', often: 1.4 },
  collar: { seconds: 2.8, hands: 'right', often: 1 }, moustache: { seconds: 3.2, hands: 'right', often: 1.2 }, yawn: { seconds: 3.4, hands: 'right', often: 0.5 },
};
const HABITS = (Object.keys(GESTURES) as Gesture[]).filter((g) => GESTURES[g].often);

/** What he can tell about the train. */
export interface Duty { notch: number; moving: boolean; /** Metres to the next stopping place. */ toStop: number; serving: boolean; doorsOpen: boolean; doorSide: Side; emergency: boolean; horn: boolean }

/** Metres before a stop at which both hands belong on the desk, and seconds after a real move of the lever. */
export const NEAR_STOP = 380, SETTLE = 2;
const EASE = 0.7, DROP = 0.3;

export class DriverMoves {
  gesture: Gesture | null = null;
  /** Seconds into the gesture. */
  time = 0;
  private reach = 0;
  private leaving = false;
  private next: Gesture | null = null;
  private wait = 3;
  private settled = 0;
  private last: Gesture | null = null;
  private was: Duty | null = null;

  constructor(private readonly random: () => number = Math.random) {}

  /** How far he has moved from his working pose into the gesture, 0 to 1. */
  get weight() { return this.reach * this.reach * (3 - 2 * this.reach); }

  /** Whether the right hand must stay on the lever. */
  private busy(d: Duty) { return d.emergency || (d.moving && (d.notch < 0 || this.settled < SETTLE || (!d.serving && d.toStop < NEAR_STOP))) || (!d.moving && !d.serving && !d.doorsOpen); }

  private allowed(g: Gesture, d: Duty) { return GESTURES[g].hands === 'none' ? !d.emergency : !this.busy(d); }

  private pick(d: Duty): Gesture | null {
    const list = HABITS.filter((g) => g !== this.last && this.allowed(g, d)), total = list.reduce((s, g) => s + GESTURES[g].often!, 0);
    let r = this.random() * total; for (const g of list) if ((r -= GESTURES[g].often!) <= 0) return g; return list.at(-1) ?? null;
  }

  step(dt: number, d: Duty) {
    const was = this.was ?? d; this.was = { ...d };
    // The autopilot nudges the lever a notch at a time while cruising; that alone does not call for both hands.
    this.settled = Math.abs(d.notch - was.notch) >= 2 || (d.notch < 0 && d.moving) ? 0 : this.settled + dt;
    // Duties: a button for the doors and the horn, a look along the platform, and pointing at the signal before starting.
    if (d.doorsOpen !== was.doorsOpen || (d.horn && !was.horn)) this.next = 'press';
    else if (was.serving && !d.serving && !d.emergency) this.next = 'point';
    if (this.gesture) {
      const g = GESTURES[this.gesture]; this.time += dt;
      if (this.next || d.emergency || (g.often && !this.allowed(this.gesture, d))) this.leaving = true;
      const out = this.leaving || this.time > g.seconds - EASE; this.reach = Math.max(0, Math.min(1, this.reach + (out ? -dt / (this.leaving ? DROP : EASE) : dt / EASE)));
      if (out && this.reach === 0) { this.last = this.gesture; this.gesture = null; this.wait = 3 + this.random() * 7; }
      return;
    }
    if (d.emergency) { this.next = null; return; }
    if (this.next) { const g = this.next; this.next = null; this.start(g); return; }
    this.wait -= dt; if (this.wait > 0) return;
    // While the doors are open he mostly watches the platform.
    const g = d.serving && d.doorsOpen && this.last !== 'platform' && this.random() < 0.7 ? 'platform' : this.pick(d);
    if (g) this.start(g); else this.wait = 1;
  }

  private start(g: Gesture) { this.gesture = g; this.time = 0; this.reach = 0; this.leaving = false; }
}
