import { KMH } from '../route/yellowLine';
import { Autopilot } from './autopilot';
import type { Sim } from './sim';

/**
 * ATO: the train drives itself between stations once the driver presses ATO start; the driver works the doors.
 * CM (coded manual): the driver drives, supervised by the cab signals.
 * RM (restricted manual): the driver drives, held to 25 km/h.
 */
export type DriveMode = 'ATO' | 'CM' | 'RM';
export const MODES: DriveMode[] = ['RM', 'CM', 'ATO'];
export type Headlight = 0 | 1 | 2; // off, dim, bright

export const RM_LIMIT = 25; // km/h
/** Seconds without touching a control before the alert, and then before the emergency brake. ESTIMATES. */
export const VIGILANCE = { quiet: 45, grace: 6 };

/** Everything the driver's switches control besides the lever, reverser and doors. No graphics, so it can be tested. */
export class CabSystems {
  key = true;
  mode: DriveMode = 'CM';
  parking = true;
  headlight: Headlight = 2;
  flasher = false;
  wiper = false;
  cabLight = false;
  consoleLight = true;
  /** ATO is driving at the moment. */
  atoRunning = false;
  vigilance: 'ok' | 'alert' = 'ok';
  private idle = 0;
  private readonly pilot: Autopilot;

  constructor(private readonly sim: Sim) {
    this.pilot = new Autopilot(sim, () => 0, false);
    this.apply();
  }

  /** Any use of a control shows the driver is alert. */
  touch() { this.idle = 0; this.vigilance = 'ok'; }

  // Each control returns why it was refused, or null.

  toggleKey(): string | null {
    if (!this.sim.train.stopped) return 'The key only turns when the train is stopped.';
    this.key = !this.key;
    if (!this.key) { this.atoRunning = false; this.parking = true; }
    this.apply();
    return null;
  }

  toggleParking(): string | null {
    if (!this.key) return 'Turn the master key on first.';
    if (!this.sim.train.stopped) return 'The parking brake is only for a stopped train.';
    this.parking = !this.parking;
    this.apply();
    return null;
  }

  nextMode(): string | null {
    if (!this.key) return 'Turn the master key on first.';
    if (!this.sim.train.stopped) return 'Stop the train before changing mode.';
    this.mode = MODES[(MODES.indexOf(this.mode) + 1) % MODES.length];
    this.atoRunning = false;
    this.apply();
    return null;
  }

  /** Why ATO cannot start now, or null when it is ready. */
  get atoBlocked(): string | null {
    const { sim } = this;
    if (!this.key) return 'Turn the master key on first.';
    if (this.mode !== 'ATO') return 'Turn the mode selector to ATO first.';
    if (sim.serving) return sim.dwell > 0 ? 'Passengers are still boarding.' : 'Close the doors first.';
    if (this.parking) return 'Release the parking brake first.';
    if (sim.train.emergency) return 'Reset the emergency brake first.';
    if (sim.train.reverser !== 'F') return 'Set the reverser to F first.';
    if (sim.platformSide) return 'Open the doors first.';
    return null;
  }

  startAto(): string | null {
    const why = this.atoBlocked;
    if (!why) { this.atoRunning = true; this.touch(); }
    return why;
  }

  /** Taking the lever while ATO is driving hands the train back to the driver. */
  takeOver() {
    if (!this.atoRunning) return false;
    this.atoRunning = false; this.mode = 'CM'; this.apply();
    return true;
  }

  private apply() {
    this.sim.interlock = !this.key || this.parking;
    this.sim.train.parking = this.parking;
    this.sim.speedCap = this.mode === 'RM' ? RM_LIMIT * KMH : Infinity;
  }

  /** Lets the demonstration autopilot get going without the driver. */
  prepare() { this.key = true; this.parking = false; this.mode = 'CM'; this.atoRunning = false; this.sim.train.reverser = 'F'; this.touch(); this.apply(); }

  /** Call before Sim.step. `lever` is the demand from the master controller. */
  step(dt: number, lever: number) {
    const { sim } = this, { train } = sim;
    if (this.atoRunning && (train.emergency || sim.serving)) this.atoRunning = false;
    if (this.mode === 'ATO') {
      if (this.atoRunning) {
        this.pilot.step(dt);
        if (train.stopped && sim.platformSide) this.atoRunning = false;
      } else sim.setDemand(-1);
    } else sim.setDemand(this.key ? lever : -1);

    // The vigilance device watches a driver who is driving; not ATO, and not a standing train.
    if (this.mode === 'ATO' || !this.key || Math.abs(train.v) < 1 || train.emergency) { this.touch(); return; }
    this.idle += dt;
    if (this.idle > VIGILANCE.quiet) this.vigilance = 'alert';
    if (this.idle > VIGILANCE.quiet + VIGILANCE.grace) { sim.emergencyBrake(); this.touch(); }
  }
}
