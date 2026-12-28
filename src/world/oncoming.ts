import * as THREE from 'three';
import type { OtherTrain } from '../sim/opposite';
import type { Conditions } from '../sim/weather';
import { outdoorLight } from './daylight';
import { opennessAt } from './layout';
import { otherOffset, tracksShare } from './other-track';
import { trackToWorld } from './sweep';
import { TrainModel } from './train';

/** Northbound: coaches trail towards higher chainage, on the second track. */
const northbound = (front: number, behind: number, out: THREE.Vector3) => { const c = front + behind; trackToWorld(c, otherOffset(c), 0, out); };

let glare: THREE.Texture | undefined;
/** Soft halo with faint rays, drawn in code. */
function glareTexture() {
  if (glare) return glare;
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!;
  const halo = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  halo.addColorStop(0, 'rgb(255 255 255 / 1)'); halo.addColorStop(0.07, 'rgb(255 248 230 / 0.85)'); halo.addColorStop(0.25, 'rgb(255 236 200 / 0.2)'); halo.addColorStop(1, 'rgb(255 230 190 / 0)');
  g.fillStyle = halo; g.fillRect(0, 0, 256, 256);
  g.globalCompositeOperation = 'lighter'; g.translate(128, 128);
  for (let i = 0; i < 6; i++) { g.rotate(Math.PI / 6 + 0.11); const ray = g.createLinearGradient(-120, 0, 120, 0); ray.addColorStop(0, 'rgb(255 240 210 / 0)'); ray.addColorStop(0.5, 'rgb(255 244 220 / 0.28)'); ray.addColorStop(1, 'rgb(255 240 210 / 0)'); g.fillStyle = ray; g.fillRect(-120, -1.1, 240, 2.2); }
  return (glare = new THREE.CanvasTexture(c));
}

interface Unit { model: TrainModel; lamps: THREE.Sprite[]; id: number }

/** Draws the two nearest trains on the other track, with their headlight glare. */
export class Oncoming {
  readonly group = new THREE.Group(); // world coordinates
  /** Beam of the nearest approaching train; add it to the group's parent scene once. */
  readonly beam = new THREE.SpotLight('#fff1d6', 0, 130, 0.5, 1, 1.5);
  private readonly units: Unit[] = [];
  private time = 0;
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly side = new THREE.Vector3();

  constructor() {
    for (let i = 0; i < 2; i++) {
      const model = new TrainModel({ interior: true, northbound: true, along: northbound }); model.setView('outside'); model.group.visible = false;
      const lamps = [0, 1].map(() => new THREE.Sprite(new THREE.SpriteMaterial({ map: glareTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, toneMapped: false, color: new THREE.Color(1.9, 1.8, 1.6) })));
      this.group.add(model.group, ...lamps);
      this.units.push({ model, lamps, id: -1 });
    }
    this.group.add(this.beam, this.beam.target);
  }

  /** The model drawn for a train, if it is close enough to have one. */
  model(id: number) { return this.units.find((u) => u.id === id)?.model; }

  update(near: OtherTrain[], player: number, eye: THREE.Vector3, sky: Conditions, dt = 0) {
    this.time += dt;
    // Keep each train on the same model from frame to frame.
    const wanted = near.filter((o) => o.gap < 760).slice(0, 2);
    for (const u of this.units) if (!wanted.some((o) => o.id === u.id)) u.id = -1;
    for (const o of wanted) if (!this.units.some((u) => u.id === o.id)) { const free = this.units.find((u) => u.id === -1); if (free) free.id = o.id; }

    let lit = false;
    for (const u of this.units) {
      const o = wanted.find((w) => w.id === u.id);
      u.model.group.visible = !!o;
      for (const l of u.lamps) l.visible = false;
      if (!o) continue;
      u.model.wipe = sky.rain * opennessAt(o.front) > 0.08 ? 0.5 - 0.5 * Math.cos(this.time * 2.6 + o.id * 1.7) : 0;
      u.model.update(o.front, o.doors, o.light > 0.5);
      if (o.gap < 0) continue;
      const air = opennessAt(o.front), open = air * outdoorLight, fog = air * sky.fog, distance = Math.max(4, o.gap);
      northbound(o.front, 0, this.a); northbound(o.front, 6, this.b);
      this.b.sub(this.a).normalize(); // points back along the train
      this.side.set(this.b.z, 0, -this.b.x);
      // Glare is strongest head-on and in the dark.
      const facing = Math.max(0, -this.b.dot(this.side.copy(eye).sub(this.a).normalize()));
      this.side.set(this.b.z, 0, -this.b.x);
      const strength = o.light * Math.pow(facing, 6) * (0.95 - 0.45 * open) * Math.exp(-distance * 0.011 * fog);
      u.lamps.forEach((l, i) => {
        l.visible = strength > 0.02 && tracksShare(o.front);
        l.position.copy(this.a).addScaledVector(this.side, (i ? 1 : -1) * 0.8).addScaledVector(this.b, -0.35); l.position.y += 1.83;
        // Roughly constant size on screen far away, so distant trains read as two points of light.
        l.scale.setScalar(Math.min(9, 1.5 + distance * 0.018) * (1 + 1.4 * fog + 0.5 * air * sky.rain));
        (l.material as THREE.SpriteMaterial).opacity = Math.min(1, strength);
      });
      if (!lit && tracksShare(o.front) && tracksShare(player) && o.gap < 420) {
        lit = true;
        this.beam.position.copy(this.a).addScaledVector(this.b, -0.6); this.beam.position.y += 1.6;
        this.beam.target.position.copy(this.a).addScaledVector(this.b, -36); this.beam.target.position.y += 0.4;
        this.beam.intensity = 210 * o.light * (1 - 0.75 * open);
      }
    }
    if (!lit) this.beam.intensity = 0;
  }
}
