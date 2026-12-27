import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LINE, STATIONS } from '../route/yellowLine';
import type { Sim } from '../sim/sim';
import { trackToWorld, trackYaw } from './sweep';

const housingMaterial = new THREE.MeshStandardMaterial({ color: '#222628', metalness: 0.24, roughness: 0.62, side: THREE.DoubleSide });
const redOff = new THREE.MeshBasicMaterial({ color: '#321617' });
const greenOff = new THREE.MeshBasicMaterial({ color: '#122c21' });
const redOn = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2525').multiplyScalar(2.75), toneMapped: false });
const greenOn = new THREE.MeshBasicMaterial({ color: new THREE.Color('#23ff86').multiplyScalar(2.4), toneMapped: false });

const box = (w: number, h: number, d: number, y: number, z = 0) =>
  new THREE.BoxGeometry(w, h, d).translate(0, y, z);

const lensHeights = [0.162, -0.162];
const housing = mergeGeometries([
  box(0.31, 0.65, 0.16, 0),
  box(0.084, 1.76, 0.084, -1.03, -0.05),
  box(0.24, 0.055, 0.24, -1.922, -0.05),
  ...lensHeights.flatMap((y) => [
    new THREE.CylinderGeometry(0.111, 0.111, 0.035, 24).rotateX(Math.PI / 2).translate(0, y, 0.094),
    // Open sunshield over the top half of each lens, facing down the approach.
    new THREE.CylinderGeometry(0.114, 0.109, 0.17, 20, 1, true, -Math.PI / 2, Math.PI)
      .rotateX(-Math.PI / 2).translate(0, y, 0.178),
  ]),
])!;
const lens = new THREE.SphereGeometry(0.105, 24, 10).scale(0.94, 0.94, 0.29);

export class Signals {
  readonly group = new THREE.Group();
  private readonly heads: { red: THREE.Mesh; green: THREE.Mesh }[] = [];
  private station = -1;
  private serving = false;

  constructor() {
    this.group.name = 'Starting signals';
    for (const s of STATIONS) {
      const chainage = s.chainage + LINE.signalOffset + 1.5;
      const head = new THREE.Group();
      head.name = s.name;
      trackToWorld(chainage, -2.22, 2.6, head.position);
      head.rotation.y = trackYaw(chainage);
      const red = new THREE.Mesh(lens, redOn), green = new THREE.Mesh(lens, greenOff);
      red.name = 'Red aspect';
      green.name = 'Green aspect';
      red.position.set(0, lensHeights[0], 0.111);
      green.position.set(0, lensHeights[1], 0.111);
      head.add(new THREE.Mesh(housing, housingMaterial), red, green);
      this.group.add(head);
      this.heads.push({ red, green });
    }
  }

  update(sim: Sim): void {
    const { station, serving } = sim;
    if (station === this.station && serving === this.serving) return;
    this.station = station;
    this.serving = serving;
    for (let i = 0; i < this.heads.length; i++) {
      // Sim advances its station index on release. During an approach it already points at the next red signal.
      const released = i < station;
      const { red, green } = this.heads[i];
      red.material = released ? redOff : redOn;
      green.material = released ? greenOn : greenOff;
    }
  }
}
