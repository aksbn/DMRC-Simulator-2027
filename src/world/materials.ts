import * as THREE from 'three';
import { bakedFixed as baked, surface } from './textures';

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const floor = canvasTexture(256, 256, (g) => {
  g.fillStyle = '#b3aa9b'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#968d7f'; g.lineWidth = 3; g.strokeRect(0, 0, 256, 256);
});

/**
 * Tunnel lining after twenty years: seepage from the joints, white lime, rust below the bolts and soot over the track.
 * The map runs along the tunnel in x and round it in y, one unit to 3 m.
 */
const NOISE = `float wornHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13); }
  float wornNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wornHash(i), wornHash(i + vec2(1, 0)), f.x), mix(wornHash(i + vec2(0, 1)), wornHash(i + vec2(1, 1)), f.x), f.y); }`;
export function weathered(m: THREE.MeshStandardMaterial, key: string, streaks = 1) {
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${NOISE}\nfloat wornDamp;`).replace('#include <map_fragment>', `#include <map_fragment>
      { vec2 p = vMapUv * 3.0; float stretch = wornNoise(vec2(p.x / 19.0, 4.0)), ring = floor(p.x / 1.5), seep = wornHash(vec2(ring, 7.0));
        // Water finds some joints and not others, and runs down the wall from there.
        float line = exp(-pow((fract(p.x / 1.5 + 0.5) - 0.5) * 1.5 / (0.10 + 0.25 * wornNoise(vec2(ring, p.y * 1.4))), 2.0)), run = line * step(0.62 - 0.25 * stretch, seep) * smoothstep(0.25, 0.7, wornNoise(vec2(ring * 3.1, p.y * 0.55))) * ${streaks.toFixed(1)};
        float fine = wornNoise(vec2(p.x * 9.0, p.y * 0.9)) * wornNoise(vec2(p.x * 3.0 + 9.0, p.y * 0.4)), patchy = wornNoise(p * 0.45 + 3.0) * 0.6 + wornNoise(p * 1.6) * 0.4;
        wornDamp = clamp(run * 0.9 + smoothstep(0.60, 0.74, patchy) * 0.8 * smoothstep(0.35, 0.65, stretch), 0.0, 1.0);
        diffuseColor.rgb *= 1.0 - 0.55 * wornDamp; diffuseColor.rgb *= 0.80 + 0.34 * patchy; diffuseColor.rgb *= 1.0 - 0.35 * smoothstep(0.3, 0.6, fine) * ${streaks.toFixed(1)};
        float lime = run * smoothstep(0.55, 0.8, wornNoise(vec2(p.x * 11.0, p.y * 2.2))) * step(0.8, fract(seep * 13.0)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.53, 0.48), lime * 0.75);
        float rust = run * step(0.72, fract(seep * 29.0)); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.35, 0.72, 0.42), rust * 0.8); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.28, wornDamp * 0.75);');
  };
  m.customProgramCacheKey = () => `worn-${key}`; return m;
}

const lit = (o: THREE.MeshLambertMaterialParameters) => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, ...o });
export const MAT = {
  lining: weathered(baked({ ...surface('tunnel-concrete'), normalScale: new THREE.Vector2(0.55, 0.55) }), 'lining'),
  slab: weathered(baked({ ...surface('track-slab'), normalScale: new THREE.Vector2(0.45, 0.45), side: THREE.DoubleSide }), 'slab', 0.4),
  rail: baked({ color: '#69615b', metalness: 0.48, roughness: 0.62 }),
  running: baked({ color: '#d2d2cd', metalness: 0.56, roughness: 0.22 }),
  steel: baked({ color: '#8b969c', metalness: 0.38, roughness: 0.42 }),
  joint: baked({ color: '#655f55', roughness: 0.96 }),
  pocket: baked({ color: '#393733', roughness: 0.94 }),
  pocketRim: baked({ color: '#929089', roughness: 0.9 }),
  drain: baked({ color: '#53504a', roughness: 0.94 }),
  block: baked({ color: '#969289', roughness: 0.93 }),
  hardware: baked({ color: '#51534e', metalness: 0.32, roughness: 0.73 }),
  clip: baked({ color: '#625147', metalness: 0.3, roughness: 0.58 }),
  cable: baked({ color: '#363d3e', roughness: 0.74 }),
  insulator: baked({ color: '#665b50', roughness: 0.5 }),
  contact: baked({ color: '#cbb48b', metalness: 0.5, roughness: 0.26 }),
  door: baked({ color: '#75817b', metalness: 0.12, roughness: 0.61 }),
  equipment: baked({ color: '#8d938e', metalness: 0.2, roughness: 0.55 }),
  warning: baked({ color: '#c99a1c', roughness: 0.6 }),
  reflector: baked({ color: '#f4f4ee', roughness: 0.25, emissive: '#2a2a26' }),
  hose: baked({ color: '#a3281f', roughness: 0.5 }),
  phone: baked({ color: '#b07836', roughness: 0.66 }),
  platform: lit({ map: floor }),
  yellow: lit({ color: '#f2b705' }),
  wall: lit({ color: '#c5c0b5' }),
  ceiling: lit({ color: '#8b8d8c' }),
  column: new THREE.MeshLambertMaterial({ color: '#b7babb' }),
  sleeper: new THREE.MeshLambertMaterial({ color: '#5d5b57' }),
  lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color('#eef6ff').multiplyScalar(2.25), toneMapped: false }),
  dark: new THREE.MeshLambertMaterial({ color: '#4b4b49', side: THREE.DoubleSide }),
};
