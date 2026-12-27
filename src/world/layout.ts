import { LINE, STATIONS, type Station } from '../route/yellowLine';

/** Shared dimensions in metres. Tunnel and station sizes are ESTIMATES. */
export const TUNNEL = { radius: 2.8, centre: 1.95, floor: -0.25, lampSpacing: 12, lampAngle: 0.92 };
export const GAUGE = 1.676;
export const PLATFORM = { height: 1.08, edge: 1.72, islandWidth: 10, sideWidth: 6.5, ceiling: 4.7, trackBay: 6.4 };

/** Chainages covered by a station's box. The front of the train stops at station.chainage. */
export const stationSpan = (s: Station) => ({ from: s.chainage + 6 - LINE.platformLength, to: s.chainage + 6 });

export function stationAt(c: number): number {
  return STATIONS.findIndex((s) => { const { from, to } = stationSpan(s); return c >= from && c < to; });
}
