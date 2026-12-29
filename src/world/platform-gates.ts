import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STATIONS } from '../route/yellowLine';
import { doorChainage, DOORS, WOMENS_DOORS } from '../sim/crowd';
import type { OtherTrain } from '../sim/opposite';
import type { Sim } from '../sim/sim';
import { daylit } from './daylight';
import { otherTrackAt, PLATFORM } from './layout';
import { womensSign } from './livery';
import { stopAt } from './platform-plan';
import { trackToWorld } from './sweep';

/*
 * Half-height gates along the platform edge at the six Yellow Line stations that have them, and the pink signs that mark
 * the women's coach at every station. The gates copy the train's doors. Their openings are wider than the doors, so a
 * train that stops a little off its mark still lines up.
 */
export const GATED = new Set(['Kashmere Gate', 'Chandni Chowk', 'Chawri Bazar', 'New Delhi', 'Rajiv Chowk', 'Central Secretariat']);
/** Half the opening, the height above the platform, and how far the gates stand back from the edge, in metres. */
const HALF = 1.25, HIGH = 1.5, BACK = 0.24;
const NEAR = 420, SLIDE = 1.2, POST = 0.24;

const metal = new THREE.MeshStandardMaterial({ color: '#b4babd', metalness: 0.5, roughness: 0.42 }), dark = new THREE.MeshStandardMaterial({ color: '#3a4146', metalness: 0.2, roughness: 0.6 }), glass = new THREE.MeshStandardMaterial({ color: '#b4d0d4', transparent: true, opacity: 0.27, roughness: 0.07, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide });
let signs: { hall: THREE.Material; open: THREE.Material } | undefined;
const signMaterials = () => (signs ??= { hall: new THREE.MeshStandardMaterial({ map: womensSign(), emissiveMap: womensSign(), emissive: '#ffffff', emissiveIntensity: 0.22, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), open: daylit({ map: womensSign(), roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }) });

interface Edge { way: 1 | -1; /** Leaves: chainage of the door and which half. */ leaves: THREE.InstancedMesh[]; places: THREE.Matrix4[]; slides: THREE.Vector3[]; lamp?: THREE.MeshBasicMaterial; shown: number; now: number }
interface Place { group: THREE.Group; edges: Edge[] }

export class PlatformGates {
  readonly group = new THREE.Group();
  private readonly places = new Map<number, Place>();

  private build(i: number): Place {
    const s = STATIONS[i], group = new THREE.Group(), origin = trackToWorld(s.chainage, 0, 0), gated = GATED.has(s.name); group.name = `Platform edge, ${s.name}`; group.position.copy(origin);
    const island = s.platform === 'island', other = otherTrackAt(s), edges: Edge[] = [], signGeometry: THREE.BufferGeometry[] = [];
    for (const way of [1, -1] as const) {
      // Across the line to the edge, and which way the platform lies from it.
      const out = way > 0 ? (s.doors === 'right' ? 1 : -1) : island ? -1 : 1, edge = (way > 0 ? 0 : other) + out * PLATFORM.edge, line = edge + out * BACK, front = stopAt(i, way), doors = Array.from({ length: DOORS }, (_, d) => doorChainage(front, d, way));
      const right = (c: number) => trackToWorld(c, 1, 0).sub(trackToWorld(c, 0, 0)).normalize(), at = (c: number, r: number, y: number) => trackToWorld(c, r, y).sub(origin), up = new THREE.Vector3(0, 1, 0);
      /** Turns a shape measured across, up and along the platform into place. */
      const frame = (c: number, r: number, y: number) => { const x = right(c); return new THREE.Matrix4().makeBasis(x, up, x.clone().cross(up)).setPosition(at(c, r, y)); };
      const edgeOf: Edge = { way, leaves: [], places: [], slides: [], shown: -1, now: 0 }; edges.push(edgeOf);
      // Someone on the platform facing the train reads the signs: `toTrain` is where they look.
      const sign = (c: number, r: number, y: number, w: number, h: number, flat: boolean) => { const toTrain = right(c).multiplyScalar(-out), reader = toTrain.clone().cross(up); const g = new THREE.PlaneGeometry(w, h); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12).fill(0.6), 3)); signGeometry.push(g.applyMatrix4((flat ? new THREE.Matrix4().makeBasis(reader, toTrain, up) : new THREE.Matrix4().makeBasis(reader, up, toTrain.clone().negate())).setPosition(at(c, r, y)))); };
      for (const d of [0, WOMENS_DOORS - 1]) sign(doors[d], edge + out * 1.42, PLATFORM.height + 0.012, 0.8, 0.6, true);
      if (!gated) continue;
      const solid: THREE.BufferGeometry[] = [], base: THREE.BufferGeometry[] = [], panes: THREE.BufferGeometry[] = [], lamps: THREE.BufferGeometry[] = [], put = (list: THREE.BufferGeometry[], along: number, high: number, deep: number, c: number, y: number, r = line) => list.push(new THREE.BoxGeometry(deep, high, along).applyMatrix4(frame(c, r, PLATFORM.height + y)));
      const order = [...doors].sort((a, b) => a - b);
      const run = (from: number, to: number) => { const long = to - from; if (long < 0.2) return; const n = Math.max(1, Math.round(long / 1.3)), w = long / n; for (let q = 0; q < n; q++) { const c = from + (q + 0.5) * w; put(panes, w - 0.05, HIGH - 0.34, 0.02, c, 0.24 + (HIGH - 0.34) / 2); if (q) put(solid, 0.045, HIGH - 0.1, 0.06, c - w / 2, HIGH / 2); } put(solid, long, 0.09, 0.11, (from + to) / 2, HIGH - 0.045); put(base, long, 0.24, 0.1, (from + to) / 2, 0.12); };
      order.forEach((c, n) => {
        for (const k of [-1, 1]) { put(solid, POST, HIGH + 0.06, 0.22, c + k * (HALF + POST / 2), (HIGH + 0.06) / 2); put(lamps, 0.07, 0.05, 0.016, c + k * (HALF + POST / 2), HIGH - 0.03, line + out * 0.116); }
        if (n) run(order[n - 1] + HALF + POST, c - HALF - POST);
        // Two leaves, sliding apart behind the fixed panels on the train's side.
        for (const k of [-1, 1]) { edgeOf.places.push(frame(c + k * (HALF / 2), line - out * 0.055, PLATFORM.height)); edgeOf.slides.push(at(c + k, 0, 0).sub(at(c, 0, 0)).multiplyScalar(SLIDE)); }
      });
      run(order[0] - HALF - POST - 2.4, order[0] - HALF - POST); run(order[order.length - 1] + HALF + POST, order[order.length - 1] + HALF + POST + 2.4);
      edgeOf.lamp = new THREE.MeshBasicMaterial({ color: '#7a4a12' });
      for (const [list, m] of [[solid, metal], [base, dark], [panes, glass], [lamps, edgeOf.lamp]] as const) group.add(new THREE.Mesh(mergeGeometries([...list])!, m));
      const bar = (along: number, high: number, y: number, z = 0) => new THREE.BoxGeometry(0.05, high, along).translate(0, y, z), leafFrame = mergeGeometries([bar(HALF, 0.07, HIGH - 0.07), bar(HALF, 0.16, 0.1), bar(0.055, HIGH - 0.1, HIGH / 2, HALF / 2 - 0.03), bar(0.055, HIGH - 0.1, HIGH / 2, -HALF / 2 + 0.03)])!, leafPane = new THREE.BoxGeometry(0.016, HIGH - 0.3, HALF - 0.1).translate(0, HIGH / 2 + 0.03, 0);
      for (const [g, m] of [[leafFrame, metal], [leafPane, glass]] as const) { const mesh = new THREE.InstancedMesh(g, m, edgeOf.places.length); mesh.frustumCulled = false; edgeOf.leaves.push(mesh); group.add(mesh); }
      { const c = (doors[1] + doors[2]) / 2; sign(c, line + out * 0.03, PLATFORM.height + 0.88, 1, 0.75, false); }
      this.slide(edgeOf, 0);
    }
    if (signGeometry.length) { const mesh = new THREE.Mesh(mergeGeometries(signGeometry)!, s.elevated ? signMaterials().open : signMaterials().hall); mesh.renderOrder = 1; group.add(mesh); }
    this.group.add(group); return { group, edges };
  }

  private readonly moved = new THREE.Matrix4();
  private slide(e: Edge, open: number) {
    if (Math.abs(open - e.shown) < 0.002) return; e.shown = open; const k = open * open * (3 - 2 * open);
    e.places.forEach((m, i) => { const s = e.slides[i]; this.moved.copy(m); const p = this.moved.elements; p[12] += s.x * k; p[13] += s.y * k; p[14] += s.z * k; for (const mesh of e.leaves) mesh.setMatrixAt(i, this.moved); });
    for (const mesh of e.leaves) mesh.instanceMatrix.needsUpdate = true; e.lamp?.color.set(open > 0.02 ? '#2fe07c' : '#7a4a12');
  }

  update(sim: Sim, others: readonly OtherTrain[], player: number, dt: number) {
    STATIONS.forEach((s, i) => {
      const gap = Math.max(s.chainage - 200 - player, player - s.chainage), had = this.places.get(i);
      if (gap < NEAR && !had) this.places.set(i, this.build(i));
      else if (had && gap > NEAR + 80) { this.group.remove(had.group); had.group.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); }); for (const e of had.edges) e.lamp?.dispose(); this.places.delete(i); }
    });
    for (const [i, place] of this.places) for (const e of place.edges) {
      if (!e.leaves.length) continue;
      const other = e.way < 0 ? others.find((o) => o.station === i) : undefined, want = e.way > 0 ? (sim.station === i && sim.serving && sim.doors.side === STATIONS[i].doors ? sim.doors.position : 0) : (other?.doors.position ?? 0);
      // They follow the train's doors a moment later.
      e.now += Math.max(-dt / 1.6, Math.min(dt / 1.6, want - e.now)); if (!dt) e.now = want; this.slide(e, e.now);
    }
  }
}
