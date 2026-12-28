import * as THREE from 'three';
import { STATIONS } from '../route/yellowLine';
import { structureAt, TRACK_END, TRACK_START, type Structure } from '../route/track';
import { buildElevatedStation } from './elevated-station';
import { buildBox } from './box-tunnel';
import { boxAt } from './other-track';
import { buildStation } from './station';
import { buildTunnel } from './tunnel';
import { buildRamp, buildViaduct } from './viaduct';
import { stationSpan } from './layout';

const AHEAD = 560, AHEAD_OPEN = 720, BEHIND = 240, CHUNK = 60;
/** Repeated parts smaller than this (metres) are only drawn close to the train. */
const SMALL = 0.45, SMALL_RANGE = 130, MEDIUM = 1.3, MEDIUM_RANGE = 330;
type Kind = Structure | 'box';
const BUILD: Record<Kind, (from: number, to: number) => THREE.Group> = { tunnel: buildTunnel, viaduct: buildViaduct, ramp: buildRamp, box: buildBox };
const kindAt = (c: number): Kind => (boxAt(c) ? 'box' : structureAt(c));

interface Piece { from: number; to: number; open: boolean; build: () => THREE.Group; group?: THREE.Group; fine?: { mesh: THREE.Object3D; range: number }[] }

/** Keeps only the tunnel, viaduct and stations near the train in memory. */
export class World {
  readonly group = new THREE.Group();
  /** Metres of line kept behind the train; more is needed when the camera can look back. */
  behind = BEHIND;
  /** Metres behind the front of the train that the camera watches: small parts are drawn there too. */
  watching = 0;
  private readonly pieces: Piece[] = [];
  private checked = NaN;
  private pending = false;

  constructor() {
    let c = TRACK_START;
    const lineTo = (end: number) => {
      while (c < end - 0.01) {
        // Split where the line changes from viaduct to ramp to tunnel, then into even chunks.
        const kind = kindAt(c + 0.5);
        let stop = c + 1;
        while (stop < end && kindAt(stop + 0.5) === kind) stop++;
        if (stop >= end) stop = end;
        else {
          // Find the change to the millimetre: portal and abutment walls sit exactly on it.
          let lo = stop - 0.5, hi = stop + 0.5;
          for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (kindAt(m) === kind) lo = m; else hi = m; }
          stop = hi;
        }
        const start = c, n = Math.max(1, Math.round((stop - c) / CHUNK));
        for (let i = 0; i < n; i++) {
          const from = start + ((stop - start) * i) / n, to = start + ((stop - start) * (i + 1)) / n;
          this.pieces.push({ from, to, open: kind === 'viaduct' || kind === 'ramp', build: () => BUILD[kind](from, to) });
        }
        c = stop;
      }
      c = end;
    };
    STATIONS.forEach((s, i) => {
      const { from, to } = stationSpan(s);
      lineTo(from);
      this.pieces.push({ from, to, open: s.elevated, build: () => (s.elevated ? buildElevatedStation(i) : buildStation(i)) });
      c = to;
    });
    lineTo(TRACK_END - 20);
  }

  /** Builds at most one new piece per call after the first, to avoid stutter. */
  update(s: number, all = false) {
    if (!all && !this.pending && Math.abs(s - this.checked) < 4) return;
    this.checked = s;
    let budget = all ? Infinity : 1;
    this.pending = false;
    const wanted = (p: Piece, slack = 0) => p.to > s - this.behind - slack && p.from < s + (p.open ? AHEAD_OPEN : AHEAD) + slack;
    const missing = this.pieces.filter((p) => !p.group && wanted(p)).sort((a, b) => Math.abs(a.from - s) - Math.abs(b.from - s));
    for (const p of missing) {
      if (budget-- <= 0) { this.pending = true; break; }
      this.group.add((p.group = p.build()));
      p.fine = [];
      p.group.traverse((o) => {
        if (!(o instanceof THREE.InstancedMesh)) return;
        o.geometry.computeBoundingSphere();
        const r = o.geometry.boundingSphere!.radius;
        if (r < MEDIUM) p.fine!.push({ mesh: o, range: r < SMALL ? SMALL_RANGE : MEDIUM_RANGE });
      });
    }
    for (const p of this.pieces) if (p.group && !wanted(p, 60)) {
      this.group.remove(p.group);
      p.group.traverse((o) => { if (o instanceof THREE.InstancedMesh) o.dispose(); if (o instanceof THREE.Mesh) o.geometry.dispose(); });
      p.group = undefined;
    }
    for (const p of this.pieces) if (p.group) {
      const c = s - this.watching, away = Math.min(Math.max(p.from - s, s - p.to, 0), Math.max(p.from - c, c - p.to, 0));
      for (const f of p.fine!) f.mesh.visible = away < f.range;
    }
  }
}
