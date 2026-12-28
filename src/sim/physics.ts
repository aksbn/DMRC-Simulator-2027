import { TRAIN } from '../route/yellowLine';
import { gradientAt } from '../route/track';

export type Reverser = 'F' | 'N' | 'R';

export class TrainPhysics {
  /** Chainage of the front of the train, m. */
  s: number;
  /** Signed speed, m/s. */
  v = 0;
  /** Signed acceleration, m/s². */
  a = 0;
  /** Lever demand: +1 full power, -1 full service brake. */
  demand = -1;
  reverser: Reverser = 'F';
  emergency = false;
  /** Set by interlocks. */
  tractionCut = false;
  /** Share of full force the rail can carry; below 1 when wet. */
  grip = 1;
  /** Spring-applied brake for a standing train. */
  parking = false;
  /** Effort now reaching the wheels. */
  traction = 0;
  brake = TRAIN.serviceBrake;

  constructor(s: number) { this.s = s; }

  get speedKmh() { return Math.abs(this.v) * 3.6; }
  get stopped() { return this.v === 0; }

  private grade() {
    let g = 0;
    for (let i = 0; i < 4; i++) g += gradientAt(this.s - TRAIN.length * (i + 0.5) / 4);
    return 9.81 * g / 4;
  }

  step(dt: number, forcedBrake = 0) {
    const speed = Math.abs(this.v);
    const canPull = !this.tractionCut && !this.emergency && this.reverser !== 'N' && forcedBrake === 0;
    const fade = speed > TRAIN.baseSpeed ? TRAIN.baseSpeed / speed : 1;
    const wantTraction = canPull ? Math.max(0, this.demand) * TRAIN.maxAccel * fade : 0;
    const wantBrake = this.emergency
      ? TRAIN.emergencyBrake
      : Math.max(forcedBrake, this.parking ? 0.6 : 0, Math.max(0, -this.demand) * TRAIN.serviceBrake);

    const jerk = (this.emergency ? TRAIN.emergencyJerk : TRAIN.jerk) * dt;
    const slew = (x: number, to: number, lag: number) =>
      x + Math.max(-jerk, Math.min(jerk, (to - x) * Math.min(1, dt / lag)));
    // Cutting power is immediate in an emergency; otherwise both ramp.
    this.traction = this.emergency ? 0 : slew(this.traction, wantTraction, 0.1);
    this.brake = slew(this.brake, wantBrake, TRAIN.brakeLag);

    const dir = this.reverser === 'R' ? -1 : 1;
    const drive = this.traction * Math.min(1, this.grip + 0.06) * dir - this.grade();
    const resist = 0.012 + 0.0003 * speed + 0.00004 * speed * speed;
    const hold = this.brake * this.grip + resist;

    if (this.v === 0) {
      if (Math.abs(drive) <= hold) { this.a = 0; return; }
      this.a = drive - Math.sign(drive) * hold;
      this.v = this.a * dt;
    } else {
      const sign = Math.sign(this.v);
      this.a = drive - sign * hold;
      const next = this.v + this.a * dt;
      this.v = Math.sign(next) !== sign ? 0 : next;
    }
    this.s += this.v * dt;
  }
}
