import { N8AOPass } from 'n8ao';
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { MirrorPass } from './mirror';
import { climate, sunShadow } from './world/daylight';

/*
 * The "Cinematic" graphics setting: a physical sky with clouds, real sun shadows, soft contact shading, smooth edges
 * reflections in wet and polished floors (ours) and a film grade. Sky, shadows and SMAA are Three.js (MIT), contact shading is N8AO (CC0), the grade is our own.
 */

const Grade = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, dark: { value: 0 }, texel: { value: new THREE.Vector2(1, 1) } },
  vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    varying vec2 v; uniform sampler2D tDiffuse; uniform float time, dark; uniform vec2 texel;
    float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = v - 0.5; float r2 = dot(c, c);
      // Sharpened a little against the four neighbours, without going past any of them by much.
      vec3 col = texture2D(tDiffuse, v).rgb, a = texture2D(tDiffuse, v + vec2(texel.x, 0.0)).rgb, b = texture2D(tDiffuse, v - vec2(texel.x, 0.0)).rgb, d = texture2D(tDiffuse, v + vec2(0.0, texel.y)).rgb, e = texture2D(tDiffuse, v - vec2(0.0, texel.y)).rgb;
      vec3 low = min(col, min(min(a, b), min(d, e))), high = max(col, max(max(a, b), max(d, e)));
      col = clamp(col + (col - (a + b + d + e) * 0.25) * 0.55, low * 0.92, high * 1.06);
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // Print-film feel: cool shadows, warm highlights, a little more contrast and colour.
      vec3 graded = mix(vec3(l), col, 1.08);
      graded *= mix(mix(vec3(0.95, 0.99, 1.05), vec3(1.0), dark), vec3(1.05, 1.0, 0.94), smoothstep(0.02, 0.75, l));
      // Dark scenes keep their shadow detail.
      graded = 0.20 * pow(max(graded, 0.0) / 0.20, vec3(mix(1.10, 0.92, dark)));
      graded *= 1.0 - mix(0.55, 0.35, dark) * r2;
      graded += (h(v * 917.0 + fract(time)) - 0.5) * 0.022 * sqrt(max(l, 0.002));
      gl_FragColor = vec4(max(graded, 0.0), 1.0);
    }`,
};

const HALF = 105, MAP = 3072, SKY_SIZE = 1024;

export class Cinematic {
  on = false;
  private readonly sun = new THREE.DirectionalLight('#fff', 0);
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly grade = new ShaderPass(Grade as never);
  private readonly ao: N8AOPass;
  private readonly mirror: MirrorPass;
  // The sky is drawn once into a cube and reused, because its clouds are far too slow to draw for every frame.
  private readonly model = new Sky();
  private readonly skyRoom = new THREE.Scene();
  private readonly cube = new THREE.WebGLCubeRenderTarget(SKY_SIZE, { type: THREE.HalfFloatType });
  private readonly eyes = new THREE.CubeCamera(1, 5000, this.cube);
  private readonly dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly drawnFor = new THREE.Vector3();
  private readonly litFor = new THREE.Vector3();
  private readonly pmrem: THREE.PMREMGenerator;
  private env?: THREE.WebGLRenderTarget;
  private oldDome?: THREE.Object3D;
  private frame = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
    const s = this.sun.shadow; this.sun.castShadow = true; this.sun.visible = false;
    s.mapSize.set(MAP, MAP); s.bias = -0.0006; s.normalBias = 0.09; s.radius = 3;
    Object.assign(s.camera, { left: -HALF, right: HALF, top: HALF, bottom: -HALF, near: 1, far: 420 }); s.camera.updateProjectionMatrix();
    scene.add(this.sun, this.sun.target);

    this.model.scale.setScalar(3000); this.skyRoom.add(this.model, this.eyes);
    const u = (this.model.material as THREE.ShaderMaterial).uniforms;
    u.rayleigh.value = 1.15; u.mieCoefficient.value = 0.0035; u.cloudCoverage.value = 0.42; u.cloudDensity.value = 0.5; u.cloudElevation.value = 0.35;
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: { sky: { value: this.cube.texture }, gain: { value: 0.27 }, clearDay: { value: 0 }, hazeColour: climate.hazeColour, smog: climate.smog, sunDirection: climate.sunDirection, sunColour: climate.sunColour },
      vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position * 100.0, 1.0); gl_Position.z = gl_Position.w; }',
      fragmentShader: `varying vec3 d; uniform samplerCube sky; uniform float gain, clearDay, smog; uniform vec3 hazeColour, sunDirection, sunColour;
        void main() {
          vec3 n = normalize(d), air = min(textureCube(sky, vec3(-n.x, n.yz)).rgb, vec3(60.0)) * gain;
          // Delhi's air is milky: these colours were measured in footage shot from a train.
          vec3 milky = mix(mix(vec3(0.72, 0.74, 0.78), vec3(0.62, 0.77, 1.05), smoothstep(0.0, 0.12, n.y)), vec3(0.47, 0.73, 1.18), smoothstep(0.08, 0.5, n.y));
          air = mix(air, milky + 0.30 * smoothstep(0.55, 1.5, air.r) + 0.5 * max(air - 2.0, 0.0), clearDay);
          vec3 low = mix(air, hazeColour * 0.62, max(exp(-max(n.y, 0.0) * mix(15.0, 3.0, smog)) * 0.85, smoothstep(0.2, 1.0, smog) * 0.88));
          // Through smog the sun is a plain orange disc in a wide glow.
          float toward = max(dot(n, sunDirection), 0.0); low += sunColour * vec3(1.0, 0.72, 0.42) * smog * (0.16 * pow(toward, 14.0) + 1.3 * smoothstep(0.99965, 0.9998, toward));
          gl_FragColor = vec4(low, 1.0); }`,
    }));
    this.dome.frustumCulled = false; this.dome.renderOrder = -999; this.dome.visible = false; scene.add(this.dome);
    this.pmrem = new THREE.PMREMGenerator(renderer);

    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }));
    this.ao = new N8AOPass(scene, camera, 2, 2); this.ao.setQualityMode('Low');
    Object.assign(this.ao.configuration, { gammaCorrection: false, halfRes: true, aoRadius: 1.0, distanceFalloff: 0.9, intensity: 3 });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.3, 0.6, 1.1);
    this.mirror = new MirrorPass(camera, () => (this.ao as unknown as { beautyRenderTarget: THREE.WebGLRenderTarget }).beautyRenderTarget.depthTexture, climate.wet);
    for (const p of [this.ao, this.mirror, this.bloom, this.grade, new OutputPass(), new SMAAPass()]) this.composer.addPass(p as never);
  }

  resize(w: number, h: number, ratio: number) { this.composer.setPixelRatio(ratio); this.composer.setSize(w, h); this.bloom.setSize((w * ratio) / 2, (h * ratio) / 2); this.grade.uniforms.texel.value.set(1 / (w * ratio), 1 / (h * ratio)); }
  /** The finished picture, for raindrops to bend. */
  get buffer() { return this.composer.readBuffer; }

  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly world = new THREE.Vector3();
  private readonly last = new THREE.Vector3();
  private readonly step = new THREE.Vector3();
  private readonly slide = new THREE.Matrix4();

  /**
   * Call once a frame, after the scene has been placed. `day` is how open the line is, `light` how bright the daylight,
   * `at` the world point the scene is centred on. `flat` is the plain reflection map used without the sky.
   * `inside` says the train's own outside is out of sight; `focus` is what the camera watches.
   */
  update(day: number, light: number, at: THREE.Vector3, camera: THREE.Vector3, sky: THREE.Object3D, flat: THREE.Texture, inside: boolean, focus: THREE.Vector3) {
    const strength = this.on ? THREE.MathUtils.smoothstep(day, 0.1, 0.6) * THREE.MathUtils.smoothstep(light, 0.02, 0.14) * (1 - climate.fog.value) * (1 - climate.rain.value) * (1 - 0.35 * climate.smog.value) : 0;
    this.shadows(strength, at, inside, focus);
    this.mirror.at.copy(at);

    const clear = this.on && light > 0.03 && climate.rain.value < 0.5 && climate.fog.value < 0.5, shown = clear && sky.visible;
    this.oldDome ??= sky.children.find((o) => (o as THREE.Mesh).geometry?.type === 'SphereGeometry');
    this.dome.visible = shown; if (this.oldDome) this.oldDome.visible = !shown;
    if (clear) this.paintSky();
    this.dome.position.copy(camera); this.dome.material.uniforms.clearDay.value = 0.82 * Math.min(1, light * 1.1) * (1 - climate.dusk.value) * (1 - 0.7 * climate.smog.value);
    this.dome.material.uniforms.gain.value = 0.27 + 0.85 * climate.dusk.value;
    const outside = shown && day > 0.4 && !!this.env;
    this.scene.environment = outside ? this.env!.texture : flat; if (outside) this.scene.environmentIntensity *= 0.16 + 0.2 * climate.dusk.value;

    const bright = day * light, dark = 1 - Math.min(1, bright * 1.6);
    this.bloom.strength = 0.34 - 0.24 * bright; this.bloom.threshold = 1 + 2.4 * bright;
    this.grade.uniforms.dark.value = dark; this.grade.uniforms.time.value = this.frame * 0.13;
    this.frame++;
  }

  private shadows(strength: number, at: THREE.Vector3, inside: boolean, focus: THREE.Vector3) {
    this.step.subVectors(at, this.last); this.last.copy(at);
    // The lamp stays in the scene underground, at no strength: removing it would rebuild every shader at the portal.
    sunShadow.value = strength; this.sun.visible = this.renderer.shadowMap.enabled = this.on; this.sun.intensity = 1.3 * strength;
    if (!strength) return;
    const dir = climate.sunDirection.value, texel = (2 * HALF) / MAP;
    this.sun.color.copy(climate.sunColour.value);
    // From the cab every other frame reuses the last map, slid along with the world. The train itself would show the slide.
    if (inside && this.frame % 2 && this.step.lengthSq() < 9) { this.sun.shadow.matrix.multiply(this.slide.makeTranslation(this.step.x, this.step.y, this.step.z)); return; }
    if (this.frame % 20 === 0) this.scene.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh || m.userData.noShadow) return;
      const mat = m.material as THREE.Material, solid = !mat.transparent && !(mat as THREE.MeshBasicMaterial).isMeshBasicMaterial && !(mat as THREE.ShaderMaterial).isShaderMaterial;
      m.castShadow = m.receiveShadow = solid;
    });
    // Moving the map in whole texels of the fixed world stops shadow edges from crawling as the train runs.
    this.right.set(0, 1, 0).cross(dir).normalize(); this.up.copy(dir).cross(this.right);
    const target = this.sun.target.position.copy(focus);
    for (const axis of [this.right, this.up]) { const d = this.world.copy(at).add(focus).dot(axis); target.addScaledVector(axis, -(d - Math.floor(d / texel) * texel)); }
    this.sun.position.copy(target).addScaledVector(dir, 220);
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** Redraws the sky when the sun has moved: at once after a jump, otherwise one side of the cube a frame. */
  private side = -1;
  private paintSky() {
    const dir = climate.sunDirection.value, gone = this.drawnFor.distanceTo(dir);
    const u = (this.model.material as THREE.ShaderMaterial).uniforms;
    if (gone > 0.05) { u.sunPosition.value.copy(dir); this.drawnFor.copy(dir); this.eyes.update(this.renderer, this.skyRoom); this.side = -1; }
    else if (this.side < 0 && gone > 0.004) { u.sunPosition.value.copy(dir); this.drawnFor.copy(dir); this.side = 0; }
    else if (this.side >= 0) {
      const target = this.renderer.getRenderTarget(); this.renderer.setRenderTarget(this.cube, this.side); this.renderer.render(this.skyRoom, this.eyes.children[this.side] as THREE.Camera); this.renderer.setRenderTarget(target);
      this.side = this.side === 5 ? -1 : this.side + 1;
    }
    if (this.side < 0 && this.litFor.distanceTo(this.drawnFor) > 0.03) { this.litFor.copy(this.drawnFor); const old = this.env; this.env = this.pmrem.fromCubemap(this.cube.texture); old?.dispose(); }
  }

  render() { this.composer.render(); }
}
