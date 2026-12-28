import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { CRISP } from './cab/lighting';
import { Cinematic } from './cinematic';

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

/** Renders with a soft glow around lamps. Lowers the scene's resolution if the frame rate drops, never the lettering's. */
export class Pipeline {
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private ratio = Math.min(devicePixelRatio, 1.5);
  /** A small copy of the last frame, for raindrops to bend. Made only when asked for. */
  readonly behind = new THREE.WebGLRenderTarget(640, 360, { type: THREE.HalfFloatType, depthBuffer: false });
  wantBehind = false;
  private readonly copy = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { t: { value: null } }, vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'varying vec2 v; uniform sampler2D t; void main() { gl_FragColor = vec4(min(texture2D(t, v).rgb, vec3(6.0)), 1.0); }', depthTest: false, depthWrite: false }));
  /** The richer look, used instead of the plain one while `cinematic.on`. */
  readonly cinematic: Cinematic;
  private slow = 0;
  /** True while frames are late even at the lowest sharpness. */
  get strained() { return this.ratio <= 0.91 && this.slow > 0.05; }
  private last = 0;
  /** Draw the cab's lettering and screens on top, at the display's own resolution. */
  crisp = false;
  /** Size of the scene picture in pixels, before it is fitted to the display. */
  readonly size = new THREE.Vector2(1, 1);

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, private readonly camera: THREE.PerspectiveCamera) {
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 2 }));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.38, 0.55, 1.0);
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.cinematic = new Cinematic(renderer, scene, camera);
  }

  /** Daylight is bright everywhere, so only the very brightest points should glow. */
  setDaylight(d: number) { this.bloom.threshold = 1 + 1.6 * d; this.bloom.strength = 0.38 - 0.2 * d; }

  resize(w: number, h: number) {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); this.size.set(w, h).multiplyScalar(this.ratio).floor();
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.ratio);
    this.composer.setSize(w, h);
    // The glow is soft, so a quarter of the pixels look the same and cost far less.
    this.bloom.setSize(w * this.ratio / 2, h * this.ratio / 2);
    this.cinematic.resize(w, h, this.ratio);
  }

  render(now: number) {
    const ms = now - this.last; this.last = now;
    // `slow` is the recent share of frames that missed the display. Long gaps are hidden tabs or loading, not slow frames.
    if (ms < 120) this.slow += ((ms > 22 ? 1 : 0) - this.slow) * 0.012;
    if (this.slow > 0.07 && this.ratio > 0.9) { this.ratio = Math.max(0.9, this.ratio - 0.12); this.slow = 0; this.resize(innerWidth, innerHeight); }
    const look = this.cinematic.on ? this.cinematic : this.composer; look.render();
    if (this.crisp) this.lettering();
    if (this.wantBehind) {
      (this.copy.material as THREE.ShaderMaterial).uniforms.t.value = (this.cinematic.on ? this.cinematic.buffer : this.composer.readBuffer).texture;
      this.renderer.setRenderTarget(this.behind); this.copy.render(this.renderer); this.renderer.setRenderTarget(null);
    }
  }

  /** Solid parts of the cab mark their depth first, so that knobs and levers still cover the lettering behind them. */
  private lettering() {
    const { renderer, scene, camera } = this, background = scene.background, clear = renderer.autoClear, seen = camera.layers.mask;
    scene.background = null; renderer.autoClear = false; scene.matrixWorldAutoUpdate = false; camera.layers.set(CRISP);
    renderer.setRenderTarget(null); renderer.clearDepth(); renderer.render(scene, camera);
    camera.layers.mask = seen; scene.background = background; renderer.autoClear = clear; scene.matrixWorldAutoUpdate = true;
  }
}
