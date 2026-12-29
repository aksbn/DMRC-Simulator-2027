import { LINE, STATIONS, type Station } from '../route/yellowLine';
import { elevationAt, TUNNEL_BELOW, VIADUCT_FROM } from '../route/track';

/** Shared dimensions in metres. Tunnel and station sizes are ESTIMATES. */
export const TUNNEL = { radius: 2.8, centre: 1.95, floor: -0.25, lampSpacing: 12, lampAngle: 0.92 };
export const GAUGE = 1.676;
export const PLATFORM = { height: 1.08, edge: 1.72, islandWidth: 10, sideWidth: 6.5, ceiling: 4.7, trackBay: 6.4 };

/** Chainages covered by a station's box. The front of the train stops at station.chainage. */
export const stationSpan = (s: Station) => ({ from: s.chainage + 6 - LINE.platformLength, to: s.chainage + 6 });

/** Above ground both tracks share one deck, so the second track sits closer than in twin tunnels. */
export const VIADUCT = {
  /** Centre of the opposite track, metres right of ours. */
  otherTrack: 4.1,
  /** Deck edges, metres right of our track. */
  left: -2.75, right: 6.85,
  /** Deck slab underside and girder depth below rail level. */
  slab: -0.55, girder: 2.2,
  pierSpacing: 28, mastSpacing: 42,
};

/** Second track at a station: beyond an island, or opposite the platform. Signed, metres right of our track. */
export function otherTrackAt(s: Station): number {
  if (s.platform === 'island') return PLATFORM.islandWidth + 2 * PLATFORM.edge;
  return s.elevated ? VIADUCT.otherTrack : PLATFORM.trackBay;
}

const spans = STATIONS.map(stationSpan);
/** Index of the station whose box covers this chainage, or -1. */
export function stationAt(c: number): number {
  let lo = 0, hi = spans.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (spans[m].to <= c) lo = m + 1; else hi = m; }
  return c >= spans[lo].from && c < spans[lo].to ? lo : -1;
}

/** 0 deep in the tunnel, 1 in the open. */
export const opennessAt = (c: number) => Math.max(0, Math.min(1, (elevationAt(c) + 7) / 2.5));

/** Height of the contact wire above the rail: high in the open, judged from photographs of the line, and low in the tunnels. */
export const CONTACT = { open: 5.2, tunnel: 4.279, ease: 25 };
/** Metres from the portal at which each ramp's wire has come down fully, found once. */
const portals: { at: number; side: number }[] = [];
for (let c = STATIONS[0].chainage, was = elevationAt(c) <= TUNNEL_BELOW; c < STATIONS[STATIONS.length - 1].chainage; c++) {
  const now = elevationAt(c) <= TUNNEL_BELOW; if (now !== was) portals.push({ at: c, side: now ? -1 : 1 }); was = now;
}
export function contactHeightAt(c: number): number {
  const e = elevationAt(c);
  if (e <= TUNNEL_BELOW) return CONTACT.tunnel;
  if (e >= VIADUCT_FROM) return CONTACT.open;
  for (const { at, side } of portals) {
    const d = (c - at) * side; if (d < 0 || d > CONTACT.ease * 4) continue;
    const t = Math.min(1, d / CONTACT.ease); return CONTACT.tunnel + (CONTACT.open - CONTACT.tunnel) * t * t * (3 - 2 * t);
  }
  return CONTACT.open;
}
