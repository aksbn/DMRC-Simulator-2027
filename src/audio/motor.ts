/*
 * Pitches measured from a recording of Yellow Line Bombardier trains braking to a stand and pulling away. Below about
 * 19 km/h the inverter holds a steady pair of notes near 1.1 kHz while a third climbs with speed. Then the notes lock
 * to the motors and glide up together, dropping back each time the inverter changes pattern, like changing gear.
 * Braking plays the same thing backwards. The gears whine underneath all the way.
 */
export interface MotorTones { main: number; twin: number; side: number; gear: number }
const HOLD = 5.2, FIRST = 8.2, SECOND = 15;

/** Frequencies in Hz at `v` metres a second. */
export function motorTones(v: number): MotorTones {
  const gear = 28.5 * v;
  if (v < HOLD) return { main: 1128, twin: 1035, side: 400 + 95 * v, gear };
  if (v < FIRST) return { main: 217 * v, twin: 200 * v, side: 112 * v, gear };
  if (v < SECOND) return { main: 112 * v, twin: 84 * v, side: 56 * v, gear };
  return { main: 84 * v, twin: 61 * v, side: 42 * v, gear };
}

/** Notes heard from a standing train: supply hum at 148, 295 and 590 Hz, and a faint cluster near 2 kHz. */
export const STANDING: [hz: number, level: number][] = [[148, 0.55], [295, 1], [590, 0.32], [1705, 0.05], [1805, 0.06], [2004, 0.12], [2104, 0.1]];

/** Some lengths of rail have worn into ripples that make the whole cab ring at speed: 350 Hz at 72 km/h. */
export const RIPPLE = 17.5;
export function rippled(chainage: number) {
  const n = Math.floor(chainage / 320), h = Math.abs(Math.sin(n * 127.1 + 3.7) * 43758.5453) % 1;
  if (h > 0.24) return 0;
  const t = chainage / 320 - n; return Math.min(1, t * 8, (1 - t) * 8);
}
