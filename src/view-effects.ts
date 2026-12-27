import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/** Reflections of a lit tunnel: dark surroundings with long strips of light overhead. */
export function tunnelEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(10, 6, 24), new THREE.MeshBasicMaterial({ color: '#565a5c', side: THREE.BackSide }));
  s.add(room);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 24), new THREE.MeshBasicMaterial({ color: '#2c2b29' }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -2.9; s.add(floor);
  const light = new THREE.MeshBasicMaterial({ color: new THREE.Color('#f2f7ff').multiplyScalar(9) });
  for (const x of [-2.4, 2.4]) for (let z = -10; z <= 10; z += 4) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.08, 2.8), light); l.position.set(x, 2.8, z); s.add(l);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const t = pmrem.fromScene(s, 0.03).texture;
  pmrem.dispose();
  return t;
}

/** Renders with a soft glow around lamps. Lowers its resolution if the frame rate drops. */
export class Pipeline {
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private ratio = Math.min(devicePixelRatio, 1.5);
  private slow = 0;
  private last = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 2 }));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.38, 0.55, 1.0);
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  /** Daylight is bright everywhere, so only the very brightest points should glow. */
  setDaylight(d: number) { this.bloom.threshold = 1 + 1.6 * d; this.bloom.strength = 0.38 - 0.2 * d; }

  resize(w: number, h: number) {
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.ratio);
    this.composer.setSize(w, h);
    // The glow is soft, so a quarter of the pixels look the same and cost far less.
    this.bloom.setSize(w * this.ratio / 2, h * this.ratio / 2);
  }

  render(now: number) {
    const ms = now - this.last; this.last = now;
    // Ignore long gaps: those are hidden tabs, not slow frames.
    if (ms > 22 && ms < 120) this.slow++; else this.slow = Math.max(0, this.slow - 0.5);
    if (this.slow > 90 && this.ratio > 0.8) { this.ratio = Math.max(0.8, this.ratio - 0.2); this.slow = 0; this.resize(innerWidth, innerHeight); }
    this.composer.render();
  }
}
