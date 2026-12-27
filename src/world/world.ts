import * as THREE from 'three';
import { STATIONS } from '../route/yellowLine';
import { TRACK_END, TRACK_START } from '../route/track';
import { buildStation } from './station';
import { buildTunnel } from './tunnel';
import { stationSpan } from './layout';

const AHEAD = 520, BEHIND = 230, CHUNK = 60;

interface Piece { from: number; to: number; build: () => THREE.Group; group?: THREE.Group }

/** Keeps only the tunnel and stations near the train in memory. */
export class World {
  readonly group = new THREE.Group();
  private readonly pieces: Piece[] = [];

  constructor() {
    let c = TRACK_START;
    const tunnelTo = (end: number) => {
      const n = Math.max(1, Math.round((end - c) / CHUNK));
      const start = c;
      for (let i = 0; i < n; i++) {
        const from = start + ((end - start) * i) / n, to = start + ((end - start) * (i + 1)) / n;
        this.pieces.push({ from, to, build: () => buildTunnel(from, to) });
      }
      c = end;
    };
    STATIONS.forEach((s, i) => {
      const { from, to } = stationSpan(s);
      tunnelTo(from);
      this.pieces.push({ from, to, build: () => buildStation(i) });
      c = to;
    });
    tunnelTo(TRACK_END - 20);
  }

  /** Builds at most one new piece per call after the first, to avoid stutter. */
  update(s: number, all = false) {
    let budget = all ? Infinity : 1;
    const near = this.pieces
      .filter((p) => p.to > s - BEHIND && p.from < s + AHEAD)
      .sort((a, b) => Math.abs(a.from - s) - Math.abs(b.from - s));
    for (const p of near) if (!p.group && budget-- > 0) this.group.add((p.group = p.build()));
    for (const p of this.pieces) {
      if (p.group && (p.to < s - BEHIND - 60 || p.from > s + AHEAD + 60)) {
        this.group.remove(p.group);
        p.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
        p.group = undefined;
      }
    }
  }
}
