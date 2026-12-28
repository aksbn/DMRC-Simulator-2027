/** Every kind of vehicle on Delhi's roads here: its size in metres and how it is driven. */
export interface VehicleKind {
  length: number; width: number;
  /** Comfortable top speed on this road, m/s, and pull away, m/s². */
  speed: number; pull: number;
  /** Share of the traffic by day. */
  share: number;
  /** Keeps to the kerbside lane. */
  slow?: boolean;
  /** Has a row of lamps this far either side of the middle, and at this height; 0 is a single lamp. */
  lamp: { x: number; y: number };
}
const kind = (length: number, width: number, speed: number, pull: number, share: number, x: number, y: number, slow = false): VehicleKind => ({ length, width, speed, pull, share, lamp: { x, y }, slow });
export const KINDS = {
  hatch: kind(3.7, 1.68, 13.5, 1.7, 21, 0.58, 0.7),
  saloon: kind(3.99, 1.7, 14, 1.7, 15, 0.6, 0.7),
  suv: kind(4.4, 1.82, 14, 1.8, 16, 0.66, 0.86),
  taxi: kind(3.99, 1.7, 13, 1.6, 7, 0.6, 0.7),
  auto: kind(2.7, 1.32, 10.5, 1.2, 15, 0, 0.74),
  erickshaw: kind(2.8, 1.04, 6, 0.8, 3, 0, 0.8, true),
  bus: kind(12, 2.55, 11.5, 0.9, 5, 0.9, 0.78, true),
  truck: kind(8.4, 2.44, 10, 0.7, 1, 0.86, 0.95, true),
  tempo: kind(3.8, 1.5, 11.5, 1.1, 3.5, 0.54, 0.72),
  motorcycle: kind(2.02, 0.78, 13, 2.2, 11, 0, 0.92),
  pillion: kind(2.02, 0.78, 12, 1.9, 5, 0, 0.92),
  scooter: kind(1.82, 0.7, 11.5, 2, 7, 0, 0.86),
  rickshaw: kind(2.5, 1.06, 3.6, 0.6, 1.2, 0, 0.6, true),
} as const satisfies Record<string, VehicleKind>;
export type VehicleName = keyof typeof KINDS;
export const VEHICLES = Object.keys(KINDS) as VehicleName[];
