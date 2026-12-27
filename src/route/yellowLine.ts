import alignment from './alignment.json';

export type Side = 'left' | 'right';

export interface Station {
  name: string;
  hindi: string;
  /** Metres from Samaypur Badli. This is where the front of the train stops. */
  chainage: number;
  platform: 'island' | 'side';
  /** Side the doors open on, southbound: left at side platforms, right at islands. */
  doors: Side;
  elevated: boolean;
  /** Rail level below ground, metres; negative is above ground. ESTIMATE except Chawri Bazar (about 25 m). */
  depth: number;
  interchange?: string;
  accent: string;
}

/*
 * Order and Hindi names follow the DMRC network map (delhimetrorail.com/map). Platform types and levels follow
 * the station table on Wikipedia's Yellow Line page. The two disagree on one name: DMRC's map still shows
 * Udyog Bhawan, which has been reported renamed Seva Teerth.
 */
type Row = [hindi: string, platform: 'I' | 'S', depth: number, accent: string, interchange?: string];
const rows: Row[] = [
  ['समयपुर बादली', 'S', -12, '#3f7f7a'],
  ['रोहिणी सेक्टर 18, 19', 'S', -12, '#8a5a9c'],
  ['हैदरपुर बादली मोड़', 'I', -12, '#c2476f', 'Magenta Line'],
  ['जहांगीरपुरी', 'S', -12, '#3c78b4'],
  ['आदर्श नगर', 'S', -12, '#b8693a'],
  ['आजादपुर', 'S', -12, '#cf6f92', 'Pink Line'],
  ['मॉडल टाउन', 'S', -11, '#4d8a55'],
  ['गुरु तेग बहादुर नगर', 'S', 12, '#c4702f'],
  ['विश्वविद्यालय', 'S', 13, '#a24a3a'],
  ['विधान सभा', 'S', 13, '#6f8f6a'],
  ['सिविल लाइंस', 'S', 13, '#b0568c'],
  ['कश्मीरी गेट', 'I', 13, '#b5533c', 'Red Line and the Violet Line'],
  ['चांदनी चौक', 'I', 15, '#c98a2b'],
  ['चावड़ी बाज़ार', 'I', 25, '#8c5a3c'],
  ['नई दिल्ली', 'I', 16, '#3f6f8f', 'Airport Express Line'],
  ['राजीव चौक', 'I', 18, '#2f5fa8', 'Blue Line'],
  ['पटेल चौक', 'I', 13, '#4f7a4a'],
  ['केन्द्रीय सचिवालय', 'S', 13, '#7a4f8a', 'Violet Line'],
  ['उद्योग भवन', 'I', 13, '#c8662a'],
  ['लोक कल्याण मार्ग', 'I', 14, '#2f8577'],
  ['जोर बाग़', 'I', 14, '#a8894a'],
  ['दिल्ली हाट-आईएनए', 'I', 16, '#c0453f', 'Pink Line'],
  ['एम्स', 'I', 15, '#2d8c96'],
  ['ग्रीन पार्क', 'I', 14, '#5b8f3e'],
  ['हौज़ खास', 'I', 16, '#2f6f9f', 'Magenta Line'],
  ['मालवीय नगर', 'I', 14, '#c77b3b'],
  ['साकेत', 'I', 13, '#8e4fa3'],
  ['क़ुतुब मीनार', 'S', -11, '#b4532f'],
  ['छतरपुर', 'S', -12, '#c9973a'],
  ['सुल्तानपुर', 'S', -12, '#5a7fa0'],
  ['घिटोरनी', 'S', -12, '#7d9a4a'],
  ['अर्जन गढ़', 'S', -12, '#4f8a6a'],
  ['गुरु द्रोणाचार्य', 'S', -12, '#b06a3a'],
  ['सिकंदरपुर', 'S', -12, '#3a78a8', 'Rapid Metro'],
  ['एम.जी. रोड', 'S', -12, '#a34a5e'],
  ['इफको चौक', 'S', -12, '#4a7d8c'],
  ['मिलेनियम सिटी सेंटर गुरुग्राम', 'S', -12, '#6a5aa0'],
];

export const STATIONS: Station[] = alignment.stations.map((s, i) => {
  const [hindi, type, depth, accent, interchange] = rows[i];
  const platform = type === 'I' ? 'island' : 'side';
  return { ...s, hindi, platform, doors: platform === 'island' ? 'right' : 'left', elevated: depth < 0, depth, accent, interchange };
});

/** For screens and labels with little room, as used on DMRC's own displays. */
export const shortName = (s: Station) => ({
  'Guru Tegh Bahadur Nagar': 'GTB Nagar', 'Millennium City Centre Gurugram': 'Millennium City Centre',
} as Record<string, string>)[s.name] ?? s.name;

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
