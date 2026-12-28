import * as THREE from 'three';
import data from './people.json';
import { daylit } from './daylight';
import { baked, bakedFixed } from './textures';

/*
 * Draws crowds of animated people. Every movement is worked out once for each body and kept in a small picture of joint
 * positions; the graphics chip then bends each person from two moments of it, so a whole crowd costs one draw per body.
 */
export type Clip = 'walk' | 'slow' | 'stroll' | 'fast' | 'stand' | 'breathe' | 'look' | 'phone' | 'talk' | 'listen' | 'sitdown' | 'sit' | 'standup' | 'hold';
interface ClipInfo { name: string; first: number; frames: number; seconds: number; speed: number; once?: boolean }
type Cast = (typeof data.people)[number];
export type Kind = 'student' | 'office' | 'casual' | 'traditional';
export const CAST = data.people as unknown as (Omit<Cast, 'kind'> & { saree?: boolean; tops?: boolean; legs?: boolean; wear?: string; carry?: string[]; kind: Kind; often: number })[];
const JOINTS = data.joints, base = `${import.meta.env.BASE_URL}models/people/`;
export const clipOf = (look: number, name: Clip) => (data.clips as Record<string, { list: ClipInfo[] }>)[CAST[look].sex].list.find((c) => c.name === name)!;

const VERTEX = `
  attribute vec4 bones, load; attribute float part; attribute vec2 cut;
  attribute vec4 spot, moment; attribute vec3 dyeA, dyeB, dyeC; uniform vec2 texting;
  uniform highp sampler2D motion; varying vec2 vCut; varying float vPart, vMix; varying vec3 vDyeA, vDyeB, vDyeC;
  mat4 jointAt(int row, int joint) { ivec2 q = ivec2(joint * 3, row); vec4 a = texelFetch(motion, q, 0), b = texelFetch(motion, q + ivec2(1, 0), 0), c = texelFetch(motion, q + ivec2(2, 0), 0);
    return mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0); }
  mat4 bend(float row) { int r = int(floor(row)); float f = fract(row); mat4 m = mat4(0.0); for (int k = 0; k < 4; k++) { float w = load[k]; if (w < 0.004) continue; int j = int(bones[k] + 0.5); m += w * (jointAt(r, j) * (1.0 - f) + jointAt(r + 1, j) * f); } return m; }
  mat4 personAt() { mat4 m = bend(moment.x); if (moment.z > 0.004) m = m * (1.0 - moment.z) + bend(moment.y) * moment.z; return m; }`;
const PLACE = `mat4 body = personAt(); float turnC = cos(spot.w), turnS = sin(spot.w);
  vec3 stood = (body * vec4(position, 1.0)).xyz * moment.w;
  // The phone is in the hand only while it is being used.
  if (abs(part - 10.0) < 0.5 && (moment.x < texting.x || moment.x > texting.y || moment.z > 0.5)) stood = vec3(0.0, 0.01, 0.0); vec3 transformed = vec3(turnC * stood.x + turnS * stood.z, stood.y, -turnS * stood.x + turnC * stood.z) + spot.xyz;`;

/** Patches a lit material to bend people and dress them. */
function dressed(m: THREE.MeshStandardMaterial, look: number, motion: THREE.Texture, picture: THREE.Texture, key: string) {
  const c = CAST[look], light = m.onBeforeCompile, skin = new THREE.Color(c.skin); m.side = THREE.DoubleSide;
  m.onBeforeCompile = (s, r) => {
    light.call(m, s, r); Object.assign(s.uniforms, { motion: { value: motion }, picture: { value: picture }, clothMean: { value: new THREE.Vector2(...(c.means as [number, number])) }, skinTone: { value: skin }, dyeLegs: { value: !!c.legs }, contrast: { value: !!c.saree }, texting: { value: texting(look) } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX}`)
      .replace('#include <beginnormal_vertex>', `${PLACE}\n vec3 stoodNormal = mat3(body) * normal; vec3 objectNormal = vec3(turnC * stoodNormal.x + turnS * stoodNormal.z, stoodNormal.y, -turnS * stoodNormal.x + turnC * stoodNormal.z);`)
      // Open platforms are roofed: people there get the roof's lamps and a little less sky.
      .replace('#include <color_vertex>', `#include <color_vertex>${key === 'open' ? '\nvColor.rgb *= 0.66;' : ''}`)
      .replace('#include <begin_vertex>', 'vCut = cut; vPart = part; vDyeA = dyeA; vDyeB = dyeB; vDyeC = dyeC;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec2 vCut; varying float vPart; varying vec3 vDyeA, vDyeB, vDyeC; uniform sampler2D picture; uniform vec2 clothMean; uniform vec3 skinTone; uniform bool dyeLegs, contrast; float clothShine;
        /** Light and shade of the folds. Very dark cloth holds more noise than shape, so it is evened out. */
        float fold(float l, float mean) { return clamp(pow(max(l, 1e-4) / mean, mix(0.5, 1.0, smoothstep(0.01, 0.16, mean))), 0.2, 1.7); }
        float motif(vec2 p, vec2 cell, float size) { vec2 id = floor(p / cell); vec2 q = p - (id + 0.5 + 0.5 * vec2(0.0)) * cell; if (mod(id.y, 2.0) > 0.5) q.x = mod(p.x + cell.x * 0.5, cell.x) - cell.x * 0.5; float a = atan(q.y, q.x), r = length(q); return smoothstep(size, size * 0.7, r * (1.0 + 0.28 * cos(a * 5.0))); }`)
      .replace('#include <map_fragment>', `{ int part = int(vPart + 0.5); clothShine = 0.0; vec4 seen = texture2D(picture, vCut);
        if (part == 2) { if (seen.a < 0.45) discard; diffuseColor.rgb = seen.rgb; clothShine = 0.25; }
        else if (part == 0) { float l = dot(seen.rgb, vec3(0.3, 0.59, 0.11)); vec3 dyed = seen.rgb, blouse = contrast ? mix(vDyeA * 0.55, vDyeB * 0.7, 0.7) : vDyeA;
          if (seen.a > 0.85 && vDyeA.r >= 0.0) dyed = blouse * fold(l, clothMean.x); else if (dyeLegs && seen.a > 0.55 && seen.a < 0.8 && vDyeB.r >= 0.0) dyed = vDyeB * fold(l, clothMean.y); diffuseColor.rgb = dyed; }
        else if (part == 1) diffuseColor.rgb = seen.rgb;
        else if (part == 3) { // saree: fine weave, scattered motifs, and a woven border along the hem and the free end
          vec2 p = vCut; float hem = 1.0 - smoothstep(0.066, 0.070, p.y), line = smoothstep(0.004, 0.002, abs(p.y - 0.084)) + smoothstep(0.004, 0.002, abs(p.y - 0.012)), weave = 0.94 + 0.06 * sin(p.x * 900.0) * sin(p.y * 900.0); vec3 gold = vec3(0.52, 0.33, 0.09);
          vec3 cloth = mix(vDyeA, vDyeB, 0.75 * motif(p, vec2(0.085, 0.085), 0.013)); vec3 border = mix(vDyeB, gold, 0.35 + 0.65 * motif(p, vec2(0.05, 0.062), 0.019)); cloth = mix(cloth, border, hem); cloth = mix(cloth, gold, clamp(line, 0.0, 1.0)); diffuseColor.rgb = cloth * weave; clothShine = 0.35 + 0.3 * hem; }
        else if (part == 13) { // block-printed cotton with a plain hem
          vec2 p = vCut; float hem = smoothstep(0.004, 0.0, abs(p.y - 0.03)) + smoothstep(0.003, 0.0, abs(p.y - 0.045)); diffuseColor.rgb = mix(vDyeA * 1.02, mix(vDyeA * 0.45, vec3(0.75, 0.7, 0.6), step(0.12, dot(vDyeA, vec3(0.33))) * 0.0 + step(dot(vDyeA, vec3(0.33)), 0.12)), clamp(0.65 * motif(p, vec2(0.07, 0.07), 0.011) + hem, 0.0, 1.0)); }
        else if (part == 4) diffuseColor.rgb = vDyeB * (0.94 + 0.06 * sin(vCut.x * 700.0) * sin(vCut.y * 700.0));
        else if (part == 7) { float seam = smoothstep(0.012, 0.004, abs(fract(vCut.y * 1.0) - 0.62)) * 0.5; diffuseColor.rgb = vDyeC * (0.9 + 0.1 * sin(vCut.x * 900.0) * sin(vCut.y * 700.0)) * (1.0 - seam); clothShine = 0.2; }
        else if (part == 8) diffuseColor.rgb = vDyeC * 0.45 + 0.012;
        else if (part == 9) { diffuseColor.rgb = vec3(0.78); if (vCut.y > 0.62) diffuseColor.rgb = vec3(0.05, 0.13, 0.36); else if (vCut.y > 0.3 && vCut.y < 0.56 && fract(vCut.x * 2.0) < 0.35) diffuseColor.rgb = vec3(0.32, 0.2, 0.13); clothShine = 0.8; }
        else if (part == 10) { float lit = step(0.5, vCut.x); diffuseColor.rgb = vec3(0.012); totalEmissiveRadiance += lit * vec3(0.13, 0.17, 0.23); clothShine = 1.0; }
        else if (part == 11) diffuseColor.rgb = vec3(0.06, 0.1, 0.32);
        else if (part == 12) { diffuseColor.rgb = vec3(0.015); clothShine = 0.9; }
        else diffuseColor.rgb = skinTone; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.86, 0.5, clothShine);');
  };
  m.customProgramCacheKey = () => `people-${key}`; return m;
}
const texting = (look: number) => { const c = clipOf(look, 'phone'); return new THREE.Vector2(c.first, c.first + c.frames); };
function shadowed(motion: THREE.Texture, picture: THREE.Texture, look: number) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => { Object.assign(s.uniforms, { motion: { value: motion }, picture: { value: picture }, texting: { value: texting(look) } }); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX}`).replace('#include <begin_vertex>', `${PLACE}\nvCut = cut; vPart = part;`); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vCut; varying float vPart; uniform sampler2D picture;').replace('#include <map_fragment>', 'if (abs(vPart - 2.0) < 0.5 && texture2D(picture, vCut).a < 0.45) discard;'); };
  m.customProgramCacheKey = () => 'people-shadow'; return m;
}

/** Joint places for every moment of every movement, fitted to one body. */
function bake(look: number, turns: Int16Array, hips: Float32Array, frames: number) {
  const c = CAST[look], w = JOINTS * 3, out = new Uint16Array(w * frames * 4), half = THREE.DataUtils.toHalfFloat, world = c.joints.map(() => new THREE.Matrix4()), undo = c.joints.map((j) => new THREE.Matrix4().compose(new THREE.Vector3(...j.world), new THREE.Quaternion(...j.turn), new THREE.Vector3(1, 1, 1)).invert());
  const q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), m = new THREE.Matrix4(), stand = clipOf(look, 'stand').first, leg = c.joints[0].world[1] / hips[stand * 3 + 1];
  for (let f = 0; f < frames; f++) for (let j = 0; j < JOINTS; j++) {
    const k = (f * JOINTS + j) * 4, { parent, local } = c.joints[j]; q.set(turns[k], turns[k + 1], turns[k + 2], turns[k + 3]).normalize(); if (parent < 0) p.set(hips[f * 3], hips[f * 3 + 1], hips[f * 3 + 2]).multiplyScalar(leg); else p.set(local[0], local[1], local[2]);
    world[j].compose(p, q, one); if (parent >= 0) world[j].premultiply(world[parent]); const e = m.multiplyMatrices(world[j], undo[j]).elements, at = (f * w + j * 3) * 4; for (let r = 0; r < 3; r++) for (let n = 0; n < 4; n++) out[at + r * 4 + n] = half(e[n * 4 + r]);
  }
  const t = new THREE.DataTexture(out, w, frames, THREE.RGBAFormat, THREE.HalfFloatType); t.needsUpdate = true; return t;
}

interface Body { levels: THREE.BufferGeometry[]; motion: THREE.Texture; picture: THREE.Texture }
let loading: Promise<Body[]> | undefined;
/** Fetches every body once. */
export const loadPeople = () => (loading ??= (async () => {
  const bytes = async (n: string) => (await fetch(`${base}${n}.bin`)).arrayBuffer(), moves = Object.fromEntries(await Promise.all((['m', 'f'] as const).map(async (s) => { const b = await bytes(s), n = data.clips[s].frames; return [s, { turns: new Int16Array(b, 0, n * JOINTS * 4), hips: new Float32Array(b.slice(n * JOINTS * 8)), n }]; })));
  return Promise.all(CAST.map(async (c, look) => {
    const b = await bytes(c.name), n = c.corners, attribute = (a: THREE.TypedArray, size: number, unit = false) => new THREE.BufferAttribute(a, size, unit), [p, no, uv, bo, we, pa, ...lv] = c.at;
    const shared = { position: attribute(new Float32Array(b, p, n * 3), 3), normal: attribute(new Int8Array(b, no, n * 3), 3, true), cut: attribute(new Float32Array(b, uv, n * 2), 2), bones: attribute(new Uint8Array(b, bo, n * 4), 4), load: attribute(new Uint8Array(b, we, n * 4), 4, true), part: attribute(new Uint8Array(b, pa, n), 1), color: attribute(new Float32Array(n * 3).fill(1), 3) };
    const levels = lv.map((at, i) => { const g = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(shared)) g.setAttribute(k, a); g.setIndex(attribute(new Uint16Array(b, at, c.levels[i]), 1)); return g; });
    const picture = await new THREE.TextureLoader().loadAsync(`${base}${c.name}.webp`); picture.colorSpace = THREE.SRGBColorSpace; picture.flipY = false; picture.anisotropy = 4; picture.premultiplyAlpha = false;
    const m = moves[c.sex]; return { levels, motion: bake(look, m.turns, m.hips, m.n), picture };
  }));
})());

/** One body at one level of detail, for many people. */
class Batch {
  readonly mesh: THREE.Mesh; count = 0;
  private readonly spot: THREE.InstancedBufferAttribute; private readonly moment: THREE.InstancedBufferAttribute; private readonly a: THREE.InstancedBufferAttribute; private readonly b: THREE.InstancedBufferAttribute; private readonly c: THREE.InstancedBufferAttribute;
  constructor(from: THREE.BufferGeometry, material: THREE.Material, depth: THREE.Material, private readonly room: number) {
    const g = new THREE.InstancedBufferGeometry(); g.index = from.index; for (const [k, v] of Object.entries(from.attributes)) g.setAttribute(k, v); const make = (n: string, size: number) => { const t = new THREE.InstancedBufferAttribute(new Float32Array(room * size), size); t.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, t); return t; };
    this.spot = make('spot', 4); this.moment = make('moment', 4); this.a = make('dyeA', 3); this.b = make('dyeB', 3); this.c = make('dyeC', 3); this.mesh = new THREE.Mesh(g, material); this.mesh.customDepthMaterial = depth; this.mesh.frustumCulled = false; this.mesh.visible = false;
  }
  add(x: number, y: number, z: number, yaw: number, row: number, other: number, blend: number, size: number, a: THREE.Color | null, b: THREE.Color | null, c: THREE.Color) {
    if (this.count >= this.room) return; const i = this.count++; this.spot.setXYZW(i, x, y, z, yaw); this.moment.setXYZW(i, row, other, blend, size); if (a) this.a.setXYZ(i, a.r, a.g, a.b); else this.a.setXYZ(i, -1, 0, 0); if (b) this.b.setXYZ(i, b.r, b.g, b.b); else this.b.setXYZ(i, -1, 0, 0); this.c.setXYZ(i, c.r, c.g, c.b);
  }
  end() { (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.count; this.mesh.visible = this.count > 0; if (this.count) this.spot.needsUpdate = this.moment.needsUpdate = this.a.needsUpdate = this.b.needsUpdate = this.c.needsUpdate = true; }
}

/** How a person moves just now, and what they were doing a moment ago. */
export interface Motion { clip: ClipInfo; time: number; old: ClipInfo; oldTime: number; blend: number }
export const motionOf = (look: number, name: Clip = 'stand', time = 0): Motion => { const c = clipOf(look, name); return { clip: c, time, old: c, oldTime: time, blend: 0 }; };
/** Moves on by `dt`; `rate` is how fast to play, which for walks follows the ground. */
export function play(m: Motion, look: number, name: Clip, dt: number, rate = 1, ease = 0.28) {
  if (m.clip.name !== name) { m.old = m.clip; m.oldTime = m.time; const next = clipOf(look, name), walks = m.old.speed > 0.1 && next.speed > 0.1; m.time = walks ? (m.time / m.old.seconds) * next.seconds : next.once ? 0 : (m.oldTime * 1.7) % next.seconds; m.clip = next; m.blend = 1; }
  m.time += dt * rate; m.time = m.clip.once ? Math.min(m.time, m.clip.seconds - 1e-3) : m.time % m.clip.seconds;
  if (m.blend > 0) { m.oldTime = m.old.once ? Math.min(m.oldTime + dt, m.old.seconds - 1e-3) : (m.oldTime + dt * (m.old.speed > 0.1 ? 0.6 : 1)) % m.old.seconds; m.blend = Math.max(0, m.blend - dt / ease); }
}
const row = (c: ClipInfo, t: number) => c.first + Math.min(c.frames - 0.001, (t / c.seconds) * c.frames);

/** Where someone is, which decides the light on them: a station in the open air, an underground one, or a train. */
export type Place = 'open' | 'hall' | 'train';
const PLACES: Place[] = ['open', 'hall', 'train'];
/** Distances at which simpler bodies take over, in metres. */
const NEAR = 16, MIDDLE = 48;

export class PeopleView {
  readonly group = new THREE.Group();
  private readonly sets: Record<Place, Batch[][]> = { open: [], hall: [], train: [] };
  ready = false;

  constructor(room = 60) {
    void loadPeople().then((bodies) => {
      for (const [look, b] of bodies.entries()) { const depth = shadowed(b.motion, b.picture, look), open = dressed(daylit({ hazeDistance: 1500, roughness: 0.85 }), look, b.motion, b.picture, 'open'), hall = dressed(bakedFixed({ roughness: 0.85 }), look, b.motion, b.picture, 'hall'), train = dressed(baked({ roughness: 0.85 }), look, b.motion, b.picture, 'train');
        for (const [k, m] of [['open', open], ['hall', hall], ['train', train]] as const) { const set = b.levels.map((g) => new Batch(g, m, depth, room)); this.sets[k].push(set); this.group.add(...set.map((x) => x.mesh)); } }
      this.ready = true;
    });
  }
  begin() { for (const k of PLACES) for (const set of this.sets[k]) for (const b of set) b.count = 0; }
  /** `y` is under the feet; `yaw` turns someone who faces +z. `place` picks the light. */
  add(look: number, place: Place, away: number, x: number, y: number, z: number, yaw: number, m: Motion, size: number, a: THREE.Color | null, b: THREE.Color | null, c: THREE.Color) {
    if (!this.ready) return; const set = this.sets[place][look], blend = m.blend * m.blend * (3 - 2 * m.blend); set[away < NEAR ? 0 : away < MIDDLE ? 1 : 2].add(x, y, z, yaw, row(m.clip, m.time), row(m.old, m.oldTime), blend, size, a, b, c);
  }
  end() { for (const k of PLACES) for (const set of this.sets[k]) for (const b of set) b.end(); }
}
