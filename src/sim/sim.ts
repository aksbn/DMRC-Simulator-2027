import { LINE, STATIONS, TRAIN, type Side } from '../route/yellowLine';
import { Atp } from './atp';
import { Doors, type DoorRefusal } from './doors';
import { TrainPhysics, type Reverser } from './physics';
import { scoreStop, type StopRecord, type StopScore } from './scoring';

export type SimEvent =
  | { type: 'doors-opening' | 'doors-closing' | 'doors-closed'; station: number }
  | { type: 'door-refused'; reason: DoorRefusal }
  | { type: 'clear-to-depart'; station: number }
  | { type: 'departed'; station: number; next: number }
  | { type: 'approaching'; station: number }
  | { type: 'arrived'; station: number; record: StopRecord; score: StopScore }
  | { type: 'intervention' }
  | { type: 'emergency' }
  | { type: 'finished' };

/** Another train that this one must stay behind. */
export interface Leader { tail(): number }

export interface SimOptions {
  /** Expected seconds for each leg, by destination station index. */
  allowed?: number[];
  leader?: Leader;
  firstDwell?: number;
  /** Station indices to run between; the whole line by default. */
  start?: number;
  end?: number;
}

const LEADER_GAP = 60; // m kept behind the train in front

export class Sim {
  readonly train: TrainPhysics;
  readonly start: number;
  readonly end: number;
  readonly doors = new Doors();
  readonly atp = new Atp();
  time = 0;
  /** Station being served, or the next one to reach. */
  station: number;
  /** True from the doors opening at `station` until the train is released. */
  serving = true;
  finished = false;
  /** Seconds left before the doors may be closed for departure. */
  dwell: number;
  /** Counts up from the moment departure was allowed. */
  legTime = 0;
  /** Seconds lost to the train in front; not held against the driver. */
  held = 0;
  authority = 0;
  heldByTraffic = false;
  /** Set by the cab: no traction while the key is off or the parking brake is on. */
  interlock = false;
  /** Set by the cab: highest speed the driving mode allows, m/s. */
  speedCap = Infinity;
  readonly results: { record: StopRecord; score: StopScore }[] = [];
  readonly events: SimEvent[] = [];
  private emergencyUses = 0;
  private overspeed = 0;
  private legInterventions = 0;
  private stopDecel = 0;
  private announced = false;

  constructor(private readonly opts: SimOptions = {}) {
    this.start = opts.start ?? 0;
    this.end = opts.end ?? STATIONS.length - 1;
    if (this.end <= this.start) throw new Error('A run needs at least two stations');
    this.station = this.start;
    this.train = new TrainPhysics(STATIONS[this.start].chainage);
    this.doors.state = 'open';
    this.doors.position = 1;
    this.doors.side = STATIONS[this.start].doors;
    this.dwell = opts.firstDwell ?? 12;
    this.updateAuthority();
  }

  get last() { return this.station === this.end; }
  /** Metres still to run to the stop marker; negative once past it. */
  get toMarker() { return STATIONS[this.station].chainage - this.train.s; }
  get allowedTime() { return this.opts.allowed?.[this.station] ?? Infinity; }
  /** Seconds behind (+) or in hand (−) on this leg. */
  get lateness() { return this.legTime - this.held - this.allowedTime; }

  /** Side with a platform the doors can use here, or null. */
  get platformSide(): Side | null {
    return Math.abs(this.toMarker) <= LINE.doorTolerance ? STATIONS[this.station].doors : null;
  }

  // Controls -----------------------------------------------------------------

  setDemand(d: number) { this.train.demand = Math.max(-1, Math.min(1, d)); }

  setReverser(r: Reverser): boolean {
    if (!this.train.stopped) return false;
    this.train.reverser = r;
    return true;
  }

  emergencyBrake() {
    if (this.train.emergency) return;
    this.train.emergency = true;
    if (!this.train.stopped) { this.emergencyUses++; this.events.push({ type: 'emergency' }); }
  }

  /** The emergency brake only comes off at a stand with the lever out of power. */
  resetEmergency(): boolean {
    if (!this.train.stopped || this.train.demand > 0) return false;
    this.train.emergency = false;
    return true;
  }

  openDoors(side: Side): DoorRefusal | null {
    const refusal = this.doors.open(side, { stopped: this.train.stopped, platform: this.platformSide });
    if (refusal) { this.events.push({ type: 'door-refused', reason: refusal }); return refusal; }
    this.events.push({ type: 'doors-opening', station: this.station });
    if (!this.serving) this.arrive();
    return null;
  }

  closeDoors() {
    if (this.doors.state !== 'open' && this.doors.state !== 'opening') return;
    this.doors.close();
    this.events.push({ type: 'doors-closing', station: this.station });
  }

  // Progress -----------------------------------------------------------------

  private arrive() {
    const record: StopRecord = {
      station: STATIONS[this.station].name,
      error: -this.toMarker,
      late: Number.isFinite(this.allowedTime) ? this.lateness : 0,
      stopDecel: this.stopDecel,
      emergencyUses: this.emergencyUses,
      overspeed: this.overspeed,
      interventions: this.legInterventions,
    };
    const score = scoreStop(record);
    this.results.push({ record, score });
    this.serving = true;
    this.dwell = LINE.dwell;
    this.events.push({ type: 'arrived', station: this.station, record, score });
    if (this.last) { this.finished = true; this.events.push({ type: 'finished' }); }
  }

  private release() {
    const from = this.station++;
    this.serving = false;
    this.announced = false;
    this.emergencyUses = this.overspeed = this.legInterventions = 0;
    this.events.push({ type: 'departed', station: from, next: this.station });
  }

  private updateAuthority() {
    const signal = STATIONS[this.station].chainage + LINE.signalOffset;
    const traffic = (this.opts.leader?.tail() ?? Infinity) - LEADER_GAP;
    this.authority = Math.min(signal, Math.max(traffic, this.train.s));
    // Only count traffic as a delay when it is actually close enough to slow this train.
    this.heldByTraffic = !this.serving && traffic < signal && traffic - this.train.s < 350;
  }

  step(dt: number) {
    this.time += dt;
    this.doors.step(dt);
    if (this.serving) {
      const before = this.dwell;
      this.dwell = Math.max(0, this.dwell - dt);
      if (this.dwell === 0) {
        if (before > 0) {
          this.legTime = this.held = 0;
          if (!this.finished) this.events.push({ type: 'clear-to-depart', station: this.station });
        } else this.legTime += dt;
        if (this.doors.closed && !this.finished) this.release();
      }
    } else this.legTime += dt;

    this.updateAuthority();
    if (this.heldByTraffic) this.held += dt;
    this.train.tractionCut = !this.doors.closed || this.serving || this.interlock;

    const was = this.atp.state;
    const forced = this.atp.step(this.train.s, this.train.v, this.authority, this.speedCap);
    if (this.atp.state === 'intervention' && was !== 'intervention') {
      this.legInterventions++;
      this.events.push({ type: 'intervention' });
    }
    if (this.atp.state !== 'ok') this.overspeed += dt;

    const moving = !this.train.stopped, a = this.train.a;
    this.train.step(dt, forced);
    if (moving && this.train.stopped) this.stopDecel = Math.abs(a);

    if (!this.serving && !this.announced && this.toMarker < TRAIN.length + 220) {
      this.announced = true;
      this.events.push({ type: 'approaching', station: this.station });
    }
  }

  drainEvents(): SimEvent[] { return this.events.splice(0); }
}
