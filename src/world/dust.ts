import * as THREE from 'three';

/** Dust hanging in the train's headlight: thin sheets fixed in the tunnel that the train runs through, and nearer specks. */
const STEP = 3, SHEETS = 17, SPECKS = 420, REACH = 26;
const NOISE = 'float h(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); } float n(vec2 p, float k) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(vec3(i, k)), h(vec3(i + vec2(1, 0), k)), f.x), mix(h(vec3(i + vec2(0, 1), k)), h(vec3(i + vec2(1, 1), k)), f.x), f.y); }';

export class HeadlightDust {
  readonly group = new THREE.Group();
  private readonly shared = { strength: { value: 0 }, run: { value: 0 }, time: { value: 0 }, colour: { value: new THREE.Color('#ffe9c4') } };

  constructor() {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('slot', new THREE.InstancedBufferAttribute(new Float32Array(SHEETS).map((_, i) => i), 1)); g.instanceCount = SHEETS;
    const common = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.shared };
    const sheets = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...common,
      vertexShader: `attribute float slot; uniform float run; varying vec3 vP; varying float vK;
        void main() { float gone = fract(run / ${STEP}.0) * ${STEP}.0, z = 1.5 + (slot + 1.0) * ${STEP}.0 - gone, r = 0.7 + z * 0.42; vK = mod(floor(run / ${STEP}.0) + slot, 512.0); vP = vec3(position.xy * r, z); gl_Position = projectionMatrix * modelViewMatrix * vec4(vP.xy + vec2(0.0, 1.5 - z * 0.035), -z - 0.6, 1.0); }`,
      fragmentShader: `varying vec3 vP; varying float vK; uniform float strength, time; uniform vec3 colour; ${NOISE}
        void main() { float z = vP.z, r = length(vP.xy) / (0.25 + z * 0.36); if (r > 1.0) discard; vec2 p = vP.xy + vK * 3.7;
          float puff = n(p * 0.75 + vec2(time * 0.11, time * 0.05), vK) * 0.6 + n(p * 2.3 - time * 0.07, vK + 0.5) * 0.4, ends = smoothstep(1.5, 5.5, z) * (1.0 - smoothstep(${(STEP * SHEETS * 0.6).toFixed(1)}, ${(STEP * (SHEETS + 0.4)).toFixed(1)}, z));
          gl_FragColor = vec4(colour * strength * ends * pow(1.0 - r * r, 2.0) * (0.35 + 1.1 * smoothstep(0.3, 0.75, puff)) * 4.6 / (18.0 + z * z * 0.55), 1.0); }` }));
    const at = new Float32Array(SPECKS * 3); for (let i = 0; i < SPECKS; i++) at.set([(Math.random() - 0.5) * 5, Math.random() * 4 - 0.6, Math.random() * REACH], i * 3);
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.BufferAttribute(at, 3));
    const specks = new THREE.Points(q, new THREE.ShaderMaterial({ ...common,
      vertexShader: `uniform float run, time; varying float vA; void main() { float z = mod(position.z - run, ${REACH}.0) + 1.0; vec3 p = vec3(position.x + 0.25 * sin(time * 0.5 + position.z * 9.0), position.y + 0.2 * sin(time * 0.37 + position.x * 7.0), -z); float r = length(vec2(p.x, p.y - 1.4)) / (0.4 + z * 0.36);
        vA = pow(max(0.0, 1.0 - r * r), 1.5) * smoothstep(1.0, 4.0, z) * (1.0 - smoothstep(${REACH - 8}.0, ${REACH}.0, z)) * 9.0 / (8.0 + z * z); vec4 v = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * v; gl_PointSize = clamp(9.0 / max(0.5, -v.z), 1.0, 3.0); }`,
      fragmentShader: 'varying float vA; uniform float strength; uniform vec3 colour; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(colour * strength * vA * 2.4 * max(0.0, 1.0 - d), 1.0); }' }));
    for (const o of [sheets, specks]) { o.frustumCulled = false; o.renderOrder = 5; o.userData.noShadow = true; this.group.add(o); }
  }

  /** `s` is the train's chainage, `strength` how visible the beam is in this air. */
  update(s: number, dt: number, strength: number) { this.shared.strength.value = strength; this.group.visible = strength > 0.01; this.shared.run.value = s % 1536; this.shared.time.value += dt; }
}
