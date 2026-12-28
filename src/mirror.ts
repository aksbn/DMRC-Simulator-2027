import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * Reflections in puddles, wet roads and polished floors. Materials write how shiny a level surface is into the picture's
 * alpha (1 is dull, less is shinier); this follows the mirrored view through the finished picture and mixes in what it meets.
 */
export class MirrorPass extends Pass {
  private readonly material: THREE.ShaderMaterial;
  private readonly quad: FullScreenQuad;

  constructor(private readonly camera: THREE.PerspectiveCamera, private readonly depth: () => THREE.Texture | null, private readonly wet: { value: number }) {
    super();
    this.material = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { t: { value: null }, depth: { value: null }, project: { value: camera.projectionMatrix }, unproject: { value: camera.projectionMatrixInverse }, toWorld: { value: camera.matrixWorld }, up: { value: new THREE.Vector3() }, along: { value: new THREE.Vector3() }, wet: this.wet, time: { value: 0 } },
      vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `varying vec2 v; uniform sampler2D t, depth; uniform mat4 project, unproject, toWorld; uniform vec3 up, along; uniform float wet, time;
        vec3 spot(vec2 q) { vec4 p = unproject * vec4(q * 2.0 - 1.0, texture2D(depth, q).x * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
        float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          vec4 c = texture2D(t, v); gl_FragColor = vec4(c.rgb, 1.0); float shine = clamp((1.0 - c.a) / 0.9, 0.0, 1.0); if (shine < 0.03) return;
          vec3 p = spot(v), eye = normalize(p); if (-p.z > 260.0) return;
          // Slight unevenness, fixed to the ground: rougher where it is only damp.
          vec2 g = (toWorld * vec4(p, 1.0)).xz + along.xz, tilt = (vec2(n(g * 1.7), n(g * 1.7 + 41.0)) - 0.5) * 0.004 + (vec2(n(g * 9.0), n(g * 9.0 + 17.0)) - 0.5) * mix(0.045, 0.004, shine);
          vec3 r = normalize(reflect(eye, normalize(up + (transpose(mat3(toWorld)) * vec3(tilt.x, 0.0, tilt.y))))); if (dot(r, up) < 0.0) return;
          float step = 0.18, gone = step * (0.4 + 0.8 * h(gl_FragCoord.xy + time)), was = 0.0, hit = 0.0; vec2 q = v;
          for (int i = 0; i < 34; i++) {
            vec3 s = p + r * gone; if (s.z > -0.2) break; vec4 k = project * vec4(s, 1.0); q = k.xy / k.w * 0.5 + 0.5; if (q.x < 0.0 || q.x > 1.0 || q.y > 1.0 || q.y < 0.0) break;
            float over = spot(q).z - s.z;
            if (over > 0.0 && over < step * 1.6 + 0.25) { float a = was, b = gone; for (int j = 0; j < 5; j++) { float m = (a + b) * 0.5; s = p + r * m; k = project * vec4(s, 1.0); q = k.xy / k.w * 0.5 + 0.5; if (spot(q).z - s.z > 0.0) b = m; else a = m; } gone = b; hit = 1.0; break; }
            was = gone; gone += step; step *= 1.19;
          }
          if (hit < 0.5) return;
          vec2 edge = smoothstep(vec2(0.0), vec2(0.07), q) * smoothstep(vec2(0.0), vec2(0.07), 1.0 - q); float soft = min(gone * mix(0.0016, 0.0005, shine), 0.012);
          vec3 seen = (texture2D(t, q).rgb * 2.0 + texture2D(t, q + vec2(0.0, soft)).rgb + texture2D(t, q - vec2(0.0, soft)).rgb + texture2D(t, q + vec2(soft * 0.6, soft * 0.5)).rgb + texture2D(t, q - vec2(soft * 0.6, soft * 0.5)).rgb) / 6.0;
          float grazing = pow(1.0 - clamp(dot(-eye, up), 0.0, 1.0), 3.0), much = shine * mix(0.16, 0.92, grazing) * edge.x * edge.y * smoothstep(90.0, 30.0, gone);
          gl_FragColor.rgb = mix(c.rgb, min(seen, vec3(9.0)), much);
        }`,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  /** World point the scene is centred on, so that the unevenness stays put as the train runs. */
  readonly at = new THREE.Vector3();
  render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) {
    const u = this.material.uniforms; u.t.value = read.texture; u.depth.value = this.depth(); u.time.value = (u.time.value + 0.61) % 7;
    u.up.value.set(0, 1, 0).transformDirection(this.camera.matrixWorldInverse); u.along.value.set(this.at.x % 512, 0, this.at.z % 512);
    renderer.setRenderTarget(this.renderToScreen ? null : write); this.quad.render(renderer);
  }
  dispose() { this.material.dispose(); this.quad.dispose(); }
}
