import * as THREE from 'three';
import { daylit } from '../daylight';
import { texture } from '../textures';
import { random } from './frames';

export const SPECIES = ['neem', 'ashoka', 'gulmohar', 'peepal'] as const;
/** Height of each model as built; placements scale from this. */
export const TREE_HEIGHT = 10;

/**
 * One tree: a forked trunk, and sprigs of leaves set over the ends of the boughs. Leaves carry the direction from the
 * middle of the crown, so that light falls across the tree as a whole. `sway` is how far each part moves in the wind.
 */
export function treeModel(kind: number, seed: number): THREE.BufferGeometry {
  const rng = random(seed), pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], sway: number[] = [], idx: number[] = [];
  const v = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, w: number, light: number, move: number) => { pos.push(x, y, z); nor.push(nx, ny, nz); uv.push(u, w); col.push(light, light, light); sway.push(move); return pos.length / 3 - 1; };
  const limb = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, sides: number) => {
    const d = b.clone().sub(a).normalize(), side = new THREE.Vector3(0.3, 0.1, 1).cross(d).normalize(), up = d.clone().cross(side), base = pos.length / 3;
    for (const [p, r, w] of [[a, r0, 0], [b, r1, 1]] as const) for (let i = 0; i <= sides; i++) { const t = (i / sides) * Math.PI * 2, n = side.clone().multiplyScalar(Math.cos(t)).addScaledVector(up, Math.sin(t)); v(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r, n.x, n.y, n.z, -1 - i / sides, p.y * 0.4 + w * 0.01, 0.55 + 0.25 * Math.min(1, 2 / Math.max(1, p.y)), p.y * p.y * 0.0012); }
    for (let i = 0; i < sides; i++) { const q = base + i, w = q + sides + 1; idx.push(q, q + 1, w, q + 1, w + 1, w); }
  };
  const crown = new THREE.Vector3(0, [6.6, 5.6, 7.4, 6.2][kind], 0), size = new THREE.Vector3(...([[3.9, 3.2, 3.9], [1.35, 4.6, 1.35], [5.2, 2.0, 5.2], [4.6, 3.7, 4.6]][kind] as [number, number, number]));
  const ends: THREE.Vector3[] = [], fork = [3.0, 1.2, 3.6, 2.6][kind], lean = new THREE.Vector3((rng() - 0.5) * 0.7, fork, (rng() - 0.5) * 0.7), thick = [0.24, 0.13, 0.22, 0.38][kind];
  limb(new THREE.Vector3(0, -0.2, 0), new THREE.Vector3(lean.x * 0.4, 0.5, lean.z * 0.4), thick * 1.5, thick, 7); limb(new THREE.Vector3(lean.x * 0.4, 0.5, lean.z * 0.4), lean, thick, thick * 0.8, 7);
  if (kind === 1) limb(lean, new THREE.Vector3(0, 9.6, 0), 0.1, 0.02, 5);
  const boughs = kind === 1 ? 0 : kind === 2 ? 7 : 6;
  for (let i = 0; i < boughs; i++) {
    const a = ((i + rng() * 0.6) / boughs) * Math.PI * 2, out = 0.45 + rng() * 0.25, mid = new THREE.Vector3(crown.x + Math.cos(a) * size.x * out, crown.y + (rng() - 0.35) * size.y * 0.55, crown.z + Math.sin(a) * size.z * out); limb(lean, mid, thick * 0.5, thick * 0.24, 5);
    for (let j = 0; j < 3; j++) { const t = a + (j - 1) * 0.7 + rng() * 0.3, e = new THREE.Vector3(crown.x + Math.cos(t) * size.x * 0.82, crown.y + (rng() - 0.25) * size.y * 0.9, crown.z + Math.sin(t) * size.z * 0.82); limb(mid, e, thick * 0.22, 0.02, 4); ends.push(e); }
  }
  const cards = [215, 190, 200, 230][kind], card = [1.75, 1.35, 1.95, 1.8][kind], cell = [kind % 2, kind >> 1], q = new THREE.Quaternion(), e = new THREE.Euler(), n = new THREE.Vector3(), c = new THREE.Vector3(), p = new THREE.Vector3();
  const lumps = Array.from({ length: 11 }, () => new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize());
  for (let i = 0; i < cards; i++) {
    // Mostly near the skin of the crown, which bulges in lumps like real foliage.
    const y = 1 - (2 * (i + 0.5)) / cards, a = i * 2.39996 + rng() * 0.5, ring = Math.sqrt(1 - y * y); n.set(Math.cos(a) * ring, y, Math.sin(a) * ring);
    let lump = 0; for (const l of lumps) lump = Math.max(lump, Math.pow(Math.max(0, n.dot(l)), 5)); const r = (0.62 + 0.42 * lump) * (rng() < 0.25 ? 0.55 : 0.88 + rng() * 0.16);
    c.set(n.x * size.x * r, n.y * size.y * r * (n.y < 0 && kind !== 1 ? 0.72 : 1), n.z * size.z * r); if (kind === 1) { const t = (c.y + size.y) / (2 * size.y); c.x *= 1.25 - t; c.z *= 1.25 - t; }
    const depth = c.length() / size.length() * 1.6, shade = Math.min(1, 0.42 + 0.38 * depth + 0.24 * Math.max(0, n.y) + 0.05 * rng()), h = card * (0.8 + rng() * 0.45);
    // Sprigs point outwards and droop; ashoka leaves hang straight down.
    e.set(kind === 1 ? 2.6 + rng() * 0.4 : 0.55 + rng() * 0.9 - n.y * 0.5, Math.atan2(n.x, n.z) + (rng() - 0.5) * 1.5, (rng() - 0.5) * 0.9, 'YXZ'); q.setFromEuler(e);
    const base = pos.length / 3, move = 0.05 + 0.02 * c.length();
    for (const [x, w] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]] as const) { p.set(x * h, (w - 0.35) * h, w * w * -0.16 * h).applyQuaternion(q); v(crown.x + c.x + p.x, crown.y + c.y + p.y, crown.z + c.z + p.z, n.x * 0.8 + p.x * 0.2, n.y * 0.8 + 0.25, n.z * 0.8 + p.z * 0.2, (cell[0] + x + 0.5) / 2, 1 - (cell[1] + 1 - w) / 2, shade, move * (0.6 + w)); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('sway', new THREE.Float32BufferAttribute(sway, 1)); g.setIndex(idx);
  return g;
}

const WIND_GLSL = `
  #ifdef USE_INSTANCING
    { vec3 root = instanceMatrix[3].xyz; float gust = sin(breeze * 0.55 + root.x * 0.021 + root.z * 0.017) * 0.5 + 0.5, beat = sin(breeze * 1.7 + root.x + position.y * 0.35) + 0.6 * sin(breeze * 3.9 + position.x * 1.9 + root.z);
      transformed += vec3(0.75, -0.12, 0.6) * sway * (0.5 + 1.7 * gust) * beat; }
  #endif`;

/** Leaves and bark. Leaves glow when the sun is behind them, and move with `breeze` (seconds). */
export function leafMaterial(breeze: { value: number }) {
  const map = texture('city-leaves', { repeat: false }), m = daylit({ map, hazeDistance: 980, side: THREE.DoubleSide, alphaTest: 0.42, roughness: 0.75 }), light = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    light(s, r); s.uniforms.breeze = breeze; s.uniforms.leavesReady = { get value() { return map.image ? 1 : 0; } };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float sway; uniform float breeze; varying vec2 vLeaf; varying vec3 vHue;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvLeaf = uv;${WIND_GLSL}`)
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = color.rgb; vHue = vec3(1.0);\n#ifdef USE_INSTANCING_COLOR\n vHue = instanceColor.rgb;\n#endif');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vLeaf; varying vec3 vHue; uniform float leavesReady; float isBark;')
      .replace('#include <map_fragment>', `isBark = step(vLeaf.x, -0.5);
        if (isBark > 0.5) { float grain = fract(sin(dot(floor(vec2(vLeaf.x * 40.0, vLeaf.y * 9.0)), vec2(12.98, 78.2))) * 43758.5); diffuseColor.rgb = vec3(0.19, 0.155, 0.12) * (0.65 + 0.6 * grain); }
        else { vec4 leaf = mix(vec4(0.16, 0.22, 0.05, 1.0), texture2D(map, vLeaf), leavesReady);
          // Distant leaves shrink to nothing in smaller copies of the picture: give the edge back.
          vec2 texel = fwidth(vLeaf) * 1024.0; leaf.a *= 1.0 + 0.32 * max(0.0, log2(max(max(texel.x, texel.y), 1.0))); diffuseColor = vec4(mix(vec3(dot(leaf.rgb, vec3(0.3, 0.6, 0.1))), leaf.rgb, 0.72) * vHue * vec3(0.60, 0.60, 0.56), leaf.a); }`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nif (isBark < 0.5) { normal = normalize(vNormal); nonPerturbedNormal = normal; }')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nif (isBark < 0.5) reflectedLight.directSpecular *= 0.15;')
      .replace('float dayWet', 'dayUp *= isBark; float dayWet')
      .replace('irradiance *= PI * 0.42;', 'if (isBark < 0.5) irradiance += sunColour * vec3(0.8, 0.95, 0.4) * pow(max(dot(normalize((vec4(-geometryViewDir, 0.0) * viewMatrix).xyz), sunDirection), 0.0), 2.0) * 0.4 * openSky;\n          irradiance *= PI * 0.42;');
  };
  m.customProgramCacheKey = () => 'city-leaves';
  return m;
}

/** A clipped, dusty bush for the middle of the road, about a metre high. */
export function shrubModel() {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], sway: number[] = [], idx: number[] = [], rng = random(501);
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4, y = 0.1 + 0.75 * (i / 26), d = 0.62 * Math.sqrt(1 - Math.pow((i / 26) * 0.8, 2)), x = Math.cos(a) * d, z = Math.sin(a) * d, h = 0.62 + rng() * 0.3, t = a + Math.PI / 2 + rng(), base = pos.length / 3;
    for (const [u, w] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]] as const) { pos.push(x + Math.cos(t) * u * h + Math.cos(a) * w * 0.16, y - 0.15 + w * h * 0.7, z + Math.sin(t) * u * h + Math.sin(a) * w * 0.16); nor.push(Math.cos(a) * 0.7, 0.7, Math.sin(a) * 0.7); uv.push((u + 0.5) / 2, w === 0 ? 0.0 : 0.5); const l = 0.45 + 0.5 * (y + w * 0.2); col.push(l, l, l); sway.push(0.015 * w); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('sway', new THREE.Float32BufferAttribute(sway, 1)); g.setIndex(idx); return g;
}

/** Weeds and long dry grass: three crossed blades of a drawn tuft. */
export function tuftModel() {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], sway: number[] = [], uv: number[] = [], rng = random(77);
  for (let i = 0; i < 26; i++) { const a = rng() * 6.283, d = rng() * 0.45, h = 0.25 + rng() * 0.5, lean = 0.15 + rng() * 0.3, x = Math.cos(a) * d, z = Math.sin(a) * d, t = a + rng(), w = 0.022, sx = -Math.sin(t) * w, sz = Math.cos(t) * w; pos.push(x - sx, 0, z - sz, x + sx, 0, z + sz, x + Math.cos(t) * lean, h, z + Math.sin(t) * lean); nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0); col.push(0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1, 1, 1); sway.push(0, 0, 0.05); uv.push(0, 0, 0, 0, 0, 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('sway', new THREE.Float32BufferAttribute(sway, 1)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); return g;
}
export function tuftMaterial(breeze: { value: number }) {
  const m = daylit({ hazeDistance: 900, side: THREE.DoubleSide, roughness: 0.9 }), light = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    light(s, r); s.uniforms.breeze = breeze;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float sway; uniform float breeze; varying vec3 vHue;').replace('#include <begin_vertex>', `#include <begin_vertex>${WIND_GLSL}`).replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = color.rgb; vHue = vec3(1.0);\n#ifdef USE_INSTANCING_COLOR\n vHue = instanceColor.rgb;\n#endif');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vHue;').replace('#include <map_fragment>', 'diffuseColor.rgb *= vHue;').replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
  };
  m.customProgramCacheKey = () => 'city-tufts';
  return m;
}
