import * as THREE from 'three';
import { climate } from './daylight';
import { PLATFORM } from './layout';
import { trackToWorld } from './sweep';

/** Shafts of sunlight below the glazed strips of a station roof, showing the dust in the air. */
const material = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  uniforms: { sunDirection: climate.sunDirection, sunColour: climate.sunColour, smog: climate.smog, fog: climate.fog, rain: climate.rain, time: { value: 0 } },
  vertexShader: `attribute vec3 shaft; varying vec3 vShaft; varying vec3 vWorld, vView; uniform vec3 sunDirection;
    void main() {
      vec4 p = modelMatrix * vec4(position, 1.0); vec3 fall = sunDirection / max(sunDirection.y, 0.28);
      p.xyz -= fall * shaft.z * shaft.y; vShaft = vec3(shaft.x, shaft.y, shaft.z); vWorld = position - fall * shaft.z * shaft.y; vView = p.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * p; }`,
  fragmentShader: `varying vec3 vShaft; varying vec3 vWorld, vView; uniform vec3 sunDirection, sunColour; uniform float smog, fog, rain, time;
    float h(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
    float n(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y), mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
    void main() {
      float edge = smoothstep(0.0, 0.3, vShaft.x) * smoothstep(1.0, 0.7, vShaft.x), depth = vShaft.y, dust = 0.45 + 0.75 * n(vWorld * 0.9 + vec3(0.0, time * 0.05, time * 0.08)) * (0.6 + 0.8 * n(vWorld * 3.1 - time * 0.06));
      float phase = 0.45 + 1.6 * pow(max(dot(normalize(vView), sunDirection), 0.0), 3.0), near = smoothstep(0.6, 4.0, length(vView));
      gl_FragColor = vec4(sunColour * edge * dust * phase * near * (1.0 - 0.6 * depth) * smoothstep(0.02, 0.2, depth + 0.1) * (0.0055 + 0.0085 * smog) * (1.0 - fog) * (1.0 - rain) * smoothstep(0.12, 0.3, sunDirection.y), 1.0); }`,
});
export const stirDust = (seconds: number) => { material.uniforms.time.value = seconds; };

/** `strips` are the glazed bands, metres right of the track; the arches at `arches` break them into bays. */
export function sunBeams(arches: readonly number[], strips: readonly (readonly [number, number])[], roofY: (r: number) => number, from: number): THREE.Mesh {
  const position: number[] = [], shaft: number[] = [], index: number[] = [], origin = trackToWorld(from, 0, 0), p = new THREE.Vector3();
  const sheet = (a: [number, number], b: [number, number]) => {
    const first = position.length / 3;
    for (const [c, r, u] of [[...a, 0], [...b, 1]] as const) for (const t of [0, 1]) { const y = roofY(r) - 0.1; trackToWorld(c, r, y, p).sub(origin); position.push(p.x, p.y, p.z); shaft.push(u, t, y - PLATFORM.height); }
    index.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
  };
  for (let i = 1; i < arches.length; i++) {
    const a = arches[i - 1] + 0.25, b = arches[i] - 0.25; if (b - a < 1) continue;
    for (const [left, right] of strips) { for (const t of [0.15, 0.5, 0.85]) { const r = left + (right - left) * t; sheet([a, r], [b, r]); } for (const t of [0.2, 0.5, 0.8]) { const c = a + (b - a) * t; sheet([c, left], [c, right]); } }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setAttribute('shaft', new THREE.Float32BufferAttribute(shaft, 3)); g.setIndex(index);
  const mesh = new THREE.Mesh(g, material); mesh.renderOrder = 4; mesh.frustumCulled = false; mesh.userData.noShadow = true; return mesh;
}
