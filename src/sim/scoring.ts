import { LINE } from '../route/yellowLine';

export interface StopRecord {
  station: string;
  /** Metres past the marker; negative is short. */
  error: number;
  /** Seconds later than allowed; zero or less is on time. */
  late: number;
  /** Deceleration at the instant of stopping, m/s². */
  stopDecel: number;
  emergencyUses: number;
  /** Seconds spent above the permitted speed. */
  overspeed: number;
  interventions: number;
}

export interface StopScore { stopping: number; punctuality: number; comfort: number; speed: number; total: number }

export const MAX = { stopping: 40, punctuality: 20, comfort: 20, speed: 20 };
const ramp = (x: number, best: number, worst: number) => Math.max(0, Math.min(1, (worst - x) / (worst - best)));

export function scoreStop(r: StopRecord): StopScore {
  const stopping = Math.round(MAX.stopping * ramp(Math.abs(r.error), 0.5, LINE.doorTolerance));
  const punctuality = Math.round(MAX.punctuality * ramp(r.late, 0, 45));
  const comfort = Math.max(0, Math.round(MAX.comfort * ramp(r.stopDecel, 0.45, 1.1)) - 10 * r.emergencyUses);
  const speed = Math.max(0, Math.round(MAX.speed * ramp(r.overspeed, 0, 15)) - 8 * r.interventions);
  return { stopping, punctuality, comfort, speed, total: stopping + punctuality + comfort + speed };
}

export function grade(average: number): string {
  if (average >= 92) return 'A+';
  if (average >= 82) return 'A';
  if (average >= 70) return 'B';
  if (average >= 55) return 'C';
  return 'D';
}
