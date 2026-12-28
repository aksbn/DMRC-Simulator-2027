import * as THREE from 'three';

/** Two upright blades on linked arms, as on many metro trains. Each sweeps half the glass from edge to centre. Cab metres. */
export const WIPERS = { bottom: 1.95, top: 3.4, left: -1.45, middle: -0.09, right: 1.27 };
const BINS = 256;

/** Raindrops on the glass. They bend the view behind them, run down, and are cleared where the wiper has just passed. */
export class Windscreen {
  readonly mesh: THREE.Mesh;
  private readonly wiped = new Float32Array(BINS).fill(-1e3);
  private readonly map = new THREE.DataTexture(this.wiped, BINS, 1, THREE.RedFormat, THREE.FloatType);
  private readonly u;
  private time = 0;
  private readonly was = [WIPERS.left, WIPERS.right];

  constructor(glass: THREE.Shape) {
    this.map.needsUpdate = true;
    this.u = {
      view: { value: null as THREE.Texture | null }, size: { value: new THREE.Vector2(1, 1) }, time: { value: 0 }, water: { value: 0 }, speed: { value: 0 }, wiped: { value: this.map },
      span: { value: new THREE.Vector2(WIPERS.left, WIPERS.right) },
    };
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.u,
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        varying vec2 vP; uniform sampler2D view, wiped; uniform vec2 size, span; uniform float time, water, speed;
        float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        vec2 h2(vec2 p) { return fract(sin(vec2(dot(p, vec2(269.5, 183.3)), dot(p, vec2(113.5, 271.9)))) * 43758.5453); }
        // Beads sitting on the glass: xy is the slope of the surface, z how much of the pixel is water.
        vec3 beads(vec2 p, float cell, float wet) {
          vec2 id = floor(p / cell), f = p / cell - id; vec2 c = 0.25 + 0.5 * h2(id); float n = h1(id + 7.3);
          float born = fract(n * 13.7 + time * (0.035 + 0.05 * n)); // each one grows, sits, and is replaced
          float r = (0.13 + 0.20 * n * n) * smoothstep(0.0, 0.25, born) * step(n, wet * 0.95);
          vec2 d = f - c; d.y *= 0.86; float l = length(d); if (l > r) return vec3(0.0);
          return vec3(d / max(r, 1e-3), smoothstep(r, r * 0.78, l));
        }
        // Drops that run, leaving a broken trail. Air pushes them up and sideways at speed.
        vec3 runs(vec2 p, float wet) {
          p.x += (vP.x + 0.1) * speed * 0.10 * (p.y - 2.1);
          float col = floor(p.x / 0.062), n = h1(vec2(col, 3.1)); float fx = p.x / 0.062 - col - 0.5;
          fx += 0.18 * sin(p.y * 31.0 + n * 40.0) * 0.6;
          float y = p.y / 0.42 + n * 9.0 + time * (0.16 + 0.42 * n) * (1.0 - 1.25 * speed), row = floor(y), fy = y - row; float k = h1(vec2(col, row));
          if (k > wet * 0.62) return vec3(0.0);
          vec2 d = vec2(fx * 0.062, (fy - 0.22) * 0.42); float r = 0.0085 + 0.007 * h1(vec2(row, col)); float l = length(d * vec2(1.0, 0.72));
          vec3 o = l < r ? vec3(d / r, smoothstep(r, r * 0.75, l)) : vec3(0.0);
          float trail = step(0.22, fy) * smoothstep(0.95, 0.25, fy) * smoothstep(0.0042, 0.0018, abs(d.x)) * step(0.35, h1(floor(vec2(col, p.y * 95.0))));
          return trail > o.z ? vec3(d.x / 0.0042, 0.0, trail * 0.8) : o;
        }
        void main() {
          float across = clamp((vP.x - span.x) / (span.y - span.x), 0.0, 1.0);
          float dry = time - texture2D(wiped, vec2(across * ${((BINS - 1) / BINS).toFixed(5)} + ${(0.5 / BINS).toFixed(5)}, 0.5)).r;
          float wet = water * smoothstep(0.05, 5.5, dry);
          vec3 d = beads(vP, 0.034, wet), e = beads(vP + 3.7, 0.019, wet * 0.9), r = runs(vP, wet); if (e.z > d.z) d = e; if (r.z > d.z) d = r;
          vec2 uv = gl_FragCoord.xy / size;
          // A thin film softens everything the wiper has not reached lately.
          vec3 film = texture2D(view, uv + 0.004 * vec2(sin(vP.y * 190.0), cos(vP.x * 170.0))).rgb;
          // A drop acts as a tiny lens: the scene appears upside down inside it.
          vec3 lens = texture2D(view, clamp(uv - d.xy * vec2(0.075, 0.115), 0.004, 0.996)).rgb;
          float rim = smoothstep(0.55, 1.0, length(d.xy)), shine = smoothstep(0.42, 0.0, length(d.xy - vec2(-0.32, 0.42)));
          float bright = dot(film, vec3(0.33));
          vec3 col = mix(film, lens * (1.08 - 0.5 * rim) + shine * (0.10 + 0.55 * bright), d.z);
          gl_FragColor = vec4(col, max(d.z * 0.96, 0.42 * wet * water));
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.ShapeGeometry(glass, 12), m); this.mesh.position.z = 0.075; this.mesh.visible = false; this.mesh.renderOrder = 6; this.mesh.userData.noSun = true; this.mesh.frustumCulled = false;
  }

  /** `blades` are the two blades' positions across the glass; `view` is the last frame, used as what lies behind each drop. */
  update(dt: number, water: number, speed: number, blades: readonly [number, number], view: THREE.Texture | null, width: number, height: number) {
    this.time += dt;
    const bin = (x: number) => Math.max(0, Math.min(BINS - 1, Math.round(((x - WIPERS.left) / (WIPERS.right - WIPERS.left)) * (BINS - 1))));
    blades.forEach((x, k) => {
      if (Math.abs(x - this.was[k]) < 1e-4) return;
      const [i, j] = [bin(this.was[k]), bin(x)].sort((m, n) => m - n);
      this.wiped.fill(this.time, i, j + 1); this.map.needsUpdate = true; this.was[k] = x;
    });
    this.mesh.visible = water > 0.01 && !!view;
    this.u.time.value = this.time; this.u.water.value = water; this.u.speed.value = Math.min(1, speed / 24); this.u.view.value = view; this.u.size.value.set(width, height);
  }
}
