import alignment from './alignment.json';

export type Side = 'left' | 'right';

export interface Station {
  name: string;
  hindi: string;
  /** Metres from Kashmere Gate. This is where the front of the train stops. */
  chainage: number;
  platform: 'island' | 'side';
  doors: Side;
  /** Rail level below ground, metres. ESTIMATE except Chawri Bazar (about 25 m). */
  depth: number;
  interchange?: string;
  accent: string;
}

const details: Omit<Station, 'name' | 'chainage'>[] = [
  { hindi: 'कश्मीरी गेट', platform: 'island', doors: 'right', depth: 13, interchange: 'Red Line and Violet Line', accent: '#b5533c' },
  { hindi: 'चांदनी चौक', platform: 'island', doors: 'right', depth: 15, accent: '#c98a2b' }, // layout assumed
  { hindi: 'चावड़ी बाज़ार', platform: 'island', doors: 'right', depth: 25, accent: '#8c5a3c' },
  { hindi: 'नई दिल्ली', platform: 'island', doors: 'right', depth: 16, interchange: 'Airport Express', accent: '#3f6f8f' },
  { hindi: 'राजीव चौक', platform: 'island', doors: 'right', depth: 18, interchange: 'Blue Line', accent: '#2f5fa8' },
  { hindi: 'पटेल चौक', platform: 'island', doors: 'right', depth: 13, accent: '#4f7a4a' },
  { hindi: 'केंद्रीय सचिवालय', platform: 'side', doors: 'left', depth: 13, interchange: 'Violet Line', accent: '#7a4f8a' }, // side inferred
];

export const STATIONS: Station[] = alignment.stations.map((s, i) => ({ ...s, ...details[i] }));

export const KMH = 1 / 3.6;

/** ESTIMATES: typical metro values. No reliable published source was found for this fleet. */
export const TRAIN = {
  coaches: 8,
  coachLength: 22,
  width: 3.2,
  length: 8 * 22,
  maxAccel: 0.8, // m/s²
  serviceBrake: 1.0,
  emergencyBrake: 1.3,
  /** Above this speed traction is power-limited, so acceleration falls as 1/v. */
  baseSpeed: 36 * KMH,
  jerk: 0.8, // m/s³
  emergencyJerk: 2.0,
  brakeLag: 0.3, // s
  powerNotches: 4,
  brakeNotches: 7,
};

/** ESTIMATES. */
export const LINE = {
  maxSpeed: 80, // km/h
  platformLength: 185,
  /** Distance from the stop marker to the starting signal. */
  signalOffset: 12,
  dwell: 20, // s
  /** Doors are enabled within this distance of the marker. */
  doorTolerance: 3,
  /** Permissible cant plus cant deficiency (mm), used to turn curve radius into a speed limit. */
  cantTotal: 210,
};
