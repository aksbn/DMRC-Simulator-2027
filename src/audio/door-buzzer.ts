import { DOOR_TRAVEL } from '../sim/doors';

/*
 * The door warning, measured from a rider's film of a Delhi Metro door opening and closing. The buzzer over each door is
 * a square tone near 513 Hz, five short bursts a second, which carries on after the doors have met. As they open there
 * are also three longer, fainter beeps: two notes together near 5 kHz.
 */
export const BUZZER = { hz: 512.7, /** Loudness of each odd overtone against the note itself. */ overtones: [[3, 0.24], [5, 0.24], [7, 0.04]] as const, beat: 0.2, on: 0.106, /** It starts this long after the doors are released, and lasts this long after they meet. */ late: 0.42, after: 1.2 } as const;
export const BEEP = { notes: [[5060, 1], [4896, 0.42]] as const, every: 0.995, on: 0.47, late: 0.65, count: 3 } as const;

/** Start of every burst, in seconds after the doors begin to move. */
export function bursts(opening: boolean) { const { beat, late, after } = BUZZER, from = opening ? late : 0, to = opening ? DOOR_TRAVEL + 0.35 : DOOR_TRAVEL + after, n = Math.round((to - from) / beat); return Array.from({ length: n }, (_, i) => from + i * beat); }
export const beeps = () => Array.from({ length: BEEP.count }, (_, i) => BEEP.late + i * BEEP.every);
