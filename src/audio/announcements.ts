import { STATIONS } from '../route/yellowLine';
import seconds from './clips.json';

/** One recorded clip, and the pause before it. A chime opens an announcement. */
export interface Line { name: string; gap: number; chime?: boolean }
export interface Spoken { delay: number; lines: Line[] }

const LENGTH = seconds as Record<string, number>;
const CHIME = 1.35, PAUSE = 0.45;
/** Public messages, in the order they come round. */
export const MESSAGES = ['ladies', 'tickets', 'alarm', 'conduct', 'card', 'bags', 'alcohol', 'updates', 'seats', 'feeder', 'clean', 'dengue', 'floor'] as const;
/** The arrival announcement starts this far from the stop. */
export const APPROACH = 396;

export const clipId = (station: number) => String(station + 1).padStart(2, '0');
const lines = (names: string[]): Line[] => names.map((name, i) => ({ name, gap: i ? PAUSE : CHIME, chime: i === 0 }));
export const duration = (l: Line[]) => l.reduce((t, x) => t + x.gap + (LENGTH[x.name] ?? 0), 0);

/** Shortest time a train can take from leaving a stop until the arrival announcement for the next. */
export const timeToSpeak = (metres: number) => Math.max(0, metres - APPROACH) / 21 + 9;

/**
 * What is said after leaving for `next`: Hindi then English, each with the same public message if it fits before the
 * arrival announcement. Long runs get a second message on its own.
 */
export function afterLeaving(next: number, metres: number, turn = next): Spoken[] {
  const id = clipId(next), room = timeToSpeak(metres), message = (k: number) => MESSAGES[((k % MESSAGES.length) + MESSAGES.length) % MESSAGES.length];
  const plain = lines([`${id}-next-hi`, `${id}-next-en`]), first = message(turn * 2);
  const full = lines([`${id}-next-hi`, `msg-${first}-hi`, `${id}-next-en`, `msg-${first}-en`]);
  const use = duration(full) + 6 < room ? full : plain, delay = Math.max(2, Math.min(15, room - duration(use) - 3));
  const out: Spoken[] = [{ delay, lines: use }], second = lines([`msg-${message(turn * 2 + 1)}-hi`, `msg-${message(turn * 2 + 1)}-en`]);
  // About a quarter of a minute of quiet between the two.
  if (delay + duration(use) + 15 + duration(second) + 4 < room) out.push({ delay: 15, lines: second });
  return out;
}

/** On arrival: the station, any change of line, the door side and the gap; at the last stop, a request to leave. */
export const arriving = (station: number, last: boolean) => lines([`${clipId(station)}-here-hi`, `${clipId(station)}-here-en`, ...(last ? ['last-hi', 'last-en'] : [])]);
export const destination = (station: number) => lines([`${clipId(station)}-for-hi`, `${clipId(station)}-for-en`]);
export const standClear = () => lines(['doors-hi', 'doors-en']);
/** The name alone, for riders getting on, while the doors stand open. */
export const stationName = (station: number): Line[] => [{ name: `${clipId(station)}-name-hi`, gap: 0 }];

/** Every clip the game can ask for. */
export const allClips = () => [
  ...STATIONS.flatMap((_, i) => ['next-hi', 'next-en', 'here-hi', 'here-en', 'name-hi', 'for-hi', 'for-en'].map((k) => `${clipId(i)}-${k}`)),
  'last-hi', 'last-en', 'doors-hi', 'doors-en', ...MESSAGES.flatMap((m) => [`msg-${m}-hi`, `msg-${m}-en`]),
];
