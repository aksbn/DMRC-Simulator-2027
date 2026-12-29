import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GAUGE } from './layout';
import { texture } from './textures';

/*
 * Wheels, bogies and the equipment under the floor. The Delhi Metro cars run on Bombardier FLEXX Metro 3000 bogies; no
 * drawing of one was found, so this is a metro bogie of that kind: welded box frame, layered rubber springs at the axle
 * boxes, air springs under the floor, disc brakes on the wheels. All of it is one worn-metal material, so each bogie is a
 * single draw. Surfaces: ambientCG Metal021, Rust004 and Metal041B (CC0).
 */
export const WHEEL = 0.43, FLANGE = 0.03;
/** Distance from the bogie's middle to each axle, and from the coach's middle line to the side frames. */
const AXLE = 1.14, SIDE = 1.1;

/** What a part is made of: colour, metal, roughness, how readily it rusts, and how much dust settles on it. */
interface Finish { color: string; metal: number; rough: number; rust: number; dust: number }
const F = {
  frame: { color: '#4b4f51', metal: 0.25, rough: 0.72, rust: 0.3, dust: 1.0 }, cast: { color: '#33363a', metal: 0.45, rough: 0.66, rust: 0.34, dust: 0.95 }, iron: { color: '#3a302a', metal: 0.4, rough: 0.8, rust: 0.6, dust: 0.85 },
  steel: { color: '#9a9ea1', metal: 0.85, rough: 0.42, rust: 0.2, dust: 0.45 }, tread: { color: '#d3d6d8', metal: 1, rough: 0.16, rust: 0, dust: 0 }, rim: { color: '#6f6a66', metal: 0.75, rough: 0.5, rust: 0.32, dust: 0.4 }, disc: { color: '#a9a6a2', metal: 0.95, rough: 0.33, rust: 0.12, dust: 0.05 },
  grease: { color: '#120f0d', metal: 0.2, rough: 0.26, rust: 0, dust: 0.12 }, rubber: { color: '#17191b', metal: 0, rough: 0.85, rust: 0, dust: 0.7 }, cable: { color: '#101214', metal: 0, rough: 0.6, rust: 0, dust: 0.4 }, box: { color: '#5b6164', metal: 0.3, rough: 0.62, rust: 0.14, dust: 0.9 },
  dark: { color: '#0d0f10', metal: 0.1, rough: 0.8, rust: 0, dust: 0.3 }, zinc: { color: '#8b9093', metal: 0.7, rough: 0.5, rust: 0.16, dust: 0.5 }, yellow: { color: '#d8a41a', metal: 0, rough: 0.6, rust: 0.15, dust: 0.4 }, white: { color: '#d9dad6', metal: 0, rough: 0.6, rust: 0.1, dust: 0.35 },
} satisfies Record<string, Finish>;
type P3 = [number, number, number];

/** Collects parts of different finishes into one shape. */
class Kit {
  private readonly parts: THREE.BufferGeometry[] = [];
  add(f: Finish, g: THREE.BufferGeometry) {
    const n = g.getAttribute('position').count, c = new THREE.Color(f.color), colour = new Float32Array(n * 3), finish = new Float32Array(n * 4); for (let i = 0; i < n; i++) { colour.set([c.r, c.g, c.b], i * 3); finish.set([f.metal, f.rough, f.rust, f.dust], i * 4); }
    g.deleteAttribute('uv'); g.setAttribute('color', new THREE.BufferAttribute(colour, 3)); g.setAttribute('finish', new THREE.BufferAttribute(finish, 4)); if (!g.index) g.setIndex(Array.from({ length: n }, (_, i) => i)); this.parts.push(g);
  }
  box(f: Finish, w: number, h: number, l: number, x = 0, y = 0, z = 0, rx = 0, rz = 0) { this.add(f, new THREE.BoxGeometry(w, h, l).rotateX(rx).rotateZ(rz).translate(x, y, z)); }
  rod(f: Finish, r: number, a: P3, b: P3, sides = 12, r2 = r) { const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), d = q.clone().sub(p); this.add(f, new THREE.CylinderGeometry(r2, r, d.length(), sides).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2)); }
  tube(f: Finish, r: number, points: P3[], steps = 18, sides = 7) { this.add(f, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), steps, r, sides)); }
  /** Turned about the axle: pairs of radius and distance outwards, on one side of the bogie. */
  lathe(f: Finish, profile: [number, number][], side: number, x: number, y = 0, z = 0, sides = 48) { const pts = profile.map(([r, o]) => new THREE.Vector2(Math.max(r, 1e-4), o)), g = new THREE.LatheGeometry(side > 0 ? pts : pts.map((p) => new THREE.Vector2(p.x, -p.y)).reverse(), sides).rotateZ(-Math.PI / 2); this.add(f, g.translate(x, y, z)); }
  /** A ring of bolt heads round the axle. */
  bolts(f: Finish, n: number, ring: number, r: number, x0: number, x1: number, y: number, z: number, turn = 0) { for (let i = 0; i < n; i++) { const a = turn + (i / n) * Math.PI * 2, c = Math.cos(a) * ring, s = Math.sin(a) * ring; this.rod(f, r, [x0, y + c, z + s], [x1, y + c, z + s], 6); } }
  /** A bevelled plate cut from a side view: points are along the train and up. */
  plate(f: Finish, outline: [number, number][], x: number, thick: number, bevel = 0.012) { const s = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(-z, y))); this.add(f, new THREE.ExtrudeGeometry(s, { depth: thick - 2 * bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 6 }).translate(0, 0, -(thick - 2 * bevel) / 2).rotateY(Math.PI / 2).translate(x, 0, 0)); }
  merge() { return mergeGeometries(this.parts)!; }
}

let gear: { still: THREE.Material; turning: THREE.Material } | undefined;
/** Paint, bare metal, rust, dust and grease, told apart by what each corner carries. The wheels add grease thrown outwards. */
function worn(turning: boolean) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, envMapIntensity: 1.1 });
  m.onBeforeCompile = (s) => {
    s.uniforms.wearMap = { value: texture('gear-wear', { colour: false }) }; s.uniforms.rustMap = { value: texture('gear-rust') };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 finish; varying vec4 vFinish; varying vec3 vAt, vFace;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = finish; vAt = position; vFace = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec4 vFinish; varying vec3 vAt, vFace; uniform sampler2D wearMap, rustMap; vec3 wear; float dusty, rusty;
        vec3 threeWays(sampler2D t, vec3 p, vec3 w) { return texture2D(t, p.zy).rgb * w.x + texture2D(t, p.xz).rgb * w.y + texture2D(t, p.xy).rgb * w.z; }
        float grain(float x) { return fract(sin(x * 91.7) * 4373.13); }`)
      .replace('#include <color_fragment>', `{
        vec3 side = pow(abs(normalize(vFace)), vec3(4.0)); side /= side.x + side.y + side.z; wear = threeWays(wearMap, vAt * 1.35, side); vec3 rust = threeWays(rustMap, vAt * 1.7, side); rust = mix(rust * 1.1, vec3(0.085, 0.052, 0.034), 0.55); // the dull brown of parts in daily use
        vec3 paint = vColor.rgb * (0.72 + 0.56 * wear.g);
        ${turning ? `// Round the wheel: brake dust everywhere, and grease flung out from the hub in streaks.
        float r = length(vAt.yz), turn = atan(vAt.z, vAt.y) * 26.0, streak = mix(grain(floor(turn)), grain(floor(turn) + 1.0), smoothstep(0.0, 1.0, fract(turn))); float flung = smoothstep(0.36, 0.13, r - 0.07 * streak) * step(0.05, vFinish.z); paint = mix(paint, vec3(0.016, 0.013, 0.011), 0.7 * flung);` : 'float flung = 0.0;'}
        rusty = smoothstep(0.25, 0.95, 0.62 * wear.r + 0.5 * wear.g + 0.85 * (vFinish.z - 0.5)) * smoothstep(0.02, 0.3, vFinish.z) * (1.0 - 0.8 * flung);
        vec3 c = mix(paint, rust, rusty * 0.9);
        // Dust lies on what faces up, and thinly on everything.
        dusty = clamp(vFinish.w * (0.3 + 0.55 * smoothstep(0.1, 0.9, ${turning ? '0.0' : 'normalize(vFace).y'}) + 0.4 * (wear.g - 0.45)), 0.0, 0.85) * (1.0 - 0.7 * flung);
        diffuseColor.rgb = mix(c, vec3(0.135, 0.108, 0.083) * (0.7 + 0.6 * wear.b), dusty); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(mix(vFinish.y + 0.24 * (wear.g - 0.45), 0.93, max(rusty * 0.85, dusty)), 0.08, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.x * (1.0 - max(rusty * 0.8, dusty * 0.85));')
      // Fine relief from the same picture, strongest on rust.
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float high = wear.b * (0.0012 + 0.0022 * rusty) * smoothstep(0.02, 0.2, vFinish.z + vFinish.w); vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1); vec3 slope = sign(det) * (dFdx(high) * r1 + dFdy(high) * r2); normal = normalize(abs(det) * normal - slope); }`);
  };
  m.customProgramCacheKey = () => `worn-${turning}`; return m;
}
const materials = () => (gear ??= { still: worn(false), turning: worn(true) });
type Template = Map<THREE.Material, THREE.BufferGeometry>;

/**
 * Two solid steel wheels pressed on an axle, turning together: there is no rubber tyre. Each has a coned tread polished by
 * the rail, a flange on its inner side that guides it, a dished web carrying a brake disc, and a greasy hub.
 */
export function buildWheelset(fine: boolean): Template {
  const w = new Kit(), R = WHEEL, sides = fine ? 80 : 30;
  for (const side of [-1, 1]) {
    const x = (side * GAUGE) / 2, turn = (f: Finish, p: [number, number][]) => w.lathe(f, p, side, x, 0, 0, sides);
    turn(F.tread, [[R + FLANGE - 0.012, -0.036], [R + FLANGE - 0.003, -0.031], [R + FLANGE, -0.023], [R + FLANGE - 0.005, -0.012], [R + 0.012, -0.002], [R + 0.004, 0.008], [R, 0.022], [R - 0.0035, 0.086]]);
    turn(F.rim, [[R - 0.0035, 0.086], [R - 0.012, 0.095], [R - 0.06, 0.095], [R - 0.068, 0.089], [R - 0.078, 0.062]]); // outer face of the rim
    turn(F.iron, [[R - 0.078, 0.062], [0.315, 0.04], [0.24, 0.03], [0.185, 0.036], [0.158, 0.056], [0.15, 0.088]]); turn(F.grease, [[0.15, 0.088], [0.146, 0.108], [0.118, 0.115], [0, 0.115]]);
    turn(F.rim, [[R - 0.078, -0.03], [R - 0.066, -0.036], [R + FLANGE - 0.012, -0.036]]); turn(F.iron, [[0, -0.062], [0.13, -0.062], [0.152, -0.05], [0.17, -0.022], [0.25, -0.008], [0.32, -0.012], [R - 0.078, -0.03]]);
    // Brake disc bolted to the outer face, with cooling slots between its two halves.
    turn(F.disc, [[0.205, 0.05], [0.205, 0.071], [0.21, 0.074], [0.325, 0.074], [0.33, 0.071], [0.33, 0.052]]);
    w.bolts(F.cast, fine ? 12 : 6, 0.222, 0.011, x + side * 0.072, x + side * 0.084, 0, 0); if (fine) for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; w.add(F.dark, new THREE.BoxGeometry(0.012, 0.05, 0.007).translate(0, 0.302, 0).rotateX(a).translate(x + side * 0.0695, 0, 0)); }
    // A painted line across rim and wheel shows if a wheel has shifted on its axle; the turning shows by it too.
    for (const a of fine ? [0, Math.PI] : [0]) w.add(F.white, new THREE.BoxGeometry(0.003, 0.05, 0.016).translate(0, R - 0.034, 0).rotateX(a).translate(x + side * 0.0965, 0, 0));
    if (fine) w.bolts(F.steel, 3, 0.09, 0.012, x + side * 0.112, x + side * 0.122, 0, 0);
  }
  const half = GAUGE / 2; w.rod(F.iron, 0.083, [-half, 0, 0], [half, 0, 0], fine ? 28 : 14); for (const s of [-1, 1]) { w.rod(F.grease, 0.104, [s * (half - 0.13), 0, 0], [s * (half - 0.04), 0, 0], fine ? 28 : 14); w.rod(F.steel, 0.068, [s * half, 0, 0], [s * (half + 0.24), 0, 0], 16); }
  // Gear wheel case hub and its seals.
  w.rod(F.cast, 0.15, [-0.42, 0, 0], [-0.12, 0, 0], fine ? 30 : 14); for (const x of [-0.425, -0.115]) w.rod(F.grease, 0.118, [x - 0.012, 0, 0], [x + 0.012, 0, 0], 24);
  return new Map([[materials().turning, w.merge()]]);
}

const FRAME: [number, number][] = [[-1.66, 0.52], [-1.66, 0.69], [-1.5, 0.765], [-1.3, 0.79], [-0.92, 0.785], [-0.74, 0.735], [-0.52, 0.605], [-0.4, 0.58], [0.4, 0.58], [0.52, 0.605], [0.74, 0.735], [0.92, 0.785], [1.3, 0.79], [1.5, 0.765], [1.66, 0.69], [1.66, 0.52], [1.52, 0.575], [1.44, 0.63], [0.9, 0.635], [0.76, 0.575], [0.56, 0.42], [0.42, 0.385], [-0.42, 0.385], [-0.56, 0.42], [-0.76, 0.575], [-0.9, 0.635], [-1.44, 0.63], [-1.52, 0.575]];

/** The bogie without its wheels. `fine` is the full one for close by; the plain one keeps its outline. */
export function buildBogie(fine: boolean): Template {
  const b = new Kit(), Y = WHEEL, round = fine ? 28 : 12;
  for (const s of [-1, 1]) {
    const x = s * SIDE;
    // Side frame: a welded box with plates standing proud along its top and bottom edges.
    b.plate(F.frame, FRAME, x, 0.15, fine ? 0.01 : 0);
    if (fine) {
      const strip = (from: number, to: number) => { for (let i = from; i < to; i++) { const [z0, y0] = FRAME[i], [z1, y1] = FRAME[i + 1], l = Math.hypot(z1 - z0, y1 - y0); b.box(F.frame, 0.19, 0.014, l + 0.012, x, (y0 + y1) / 2, (z0 + z1) / 2, -Math.atan2(y1 - y0, z1 - z0)); } }; strip(1, 14); strip(16, 27);
      // Stiffeners, access holes, lifting eyes and a builder's plate.
      for (const z of [-0.62, 0.62]) b.box(F.frame, 0.168, 0.17, 0.014, x, 0.6, z, z > 0 ? 0.5 : -0.5); for (const z of [-0.24, 0.24]) { b.rod(F.dark, 0.045, [x + s * 0.066, 0.482, z], [x + s * 0.0765, 0.482, z], 20); b.add(F.frame, new THREE.TorusGeometry(0.048, 0.007, 6, 22).rotateY(Math.PI / 2).translate(x + s * 0.077, 0.482, z)); }
      b.box(F.zinc, 0.004, 0.06, 0.12, x + s * 0.078, 0.485, 0); for (const z of [-1.6, 1.6]) { b.add(F.frame, new THREE.TorusGeometry(0.038, 0.014, 8, 18).rotateY(Math.PI / 2).translate(x, 0.752, z)); }
    }
    for (const at of [-1, 1]) {
      const z = at * AXLE;
      // Axle box: a cast housing with arms reaching to the springs, and a bolted cover.
      b.plate(F.cast, [[z - 0.245, Y + 0.07], [z - 0.215, Y + 0.125], [z - 0.13, Y + 0.165], [z + 0.13, Y + 0.165], [z + 0.215, Y + 0.125], [z + 0.245, Y + 0.07], [z + 0.2, Y - 0.05], [z + 0.12, Y - 0.15], [z - 0.12, Y - 0.15], [z - 0.2, Y - 0.05]], x, 0.2, fine ? 0.016 : 0);
      b.lathe(F.cast, [[0.152, 0.09], [0.152, 0.118], [0.14, 0.13], [0.118, 0.132], [0.112, 0.146], [0.085, 0.15], [0.08, 0.158], [0, 0.158]], s, x, Y, z, round);
      if (fine) {
        b.bolts(F.zinc, 8, 0.132, 0.0105, x + s * 0.126, x + s * 0.144, Y, z, 0.39); b.rod(F.steel, 0.034, [x + s * 0.157, Y, z], [x + s * 0.176, Y, z], 18); b.bolts(F.zinc, 4, 0.058, 0.007, x + s * 0.155, x + s * 0.165, Y, z);
        for (const k of [-1, 1]) b.box(F.cast, 0.18, 0.022, 0.03, x, Y - 0.15, z + k * 0.06); b.rod(F.grease, 0.012, [x + s * 0.1, Y - 0.12, z + 0.05], [x + s * 0.118, Y - 0.12, z + 0.05], 10);
        // Speed sensor and earth return: one thin and one thick lead looping up to the frame.
        const j = x + s * 0.175; b.tube(F.cable, 0.0065, [[j - s * 0.01, Y, z], [j + s * 0.014, Y + 0.03, z - at * 0.025], [j - s * 0.005, Y + 0.17, z - at * 0.09], [x + s * 0.085, 0.71, z - at * 0.17], [x + s * 0.085, 0.725, z - at * 0.3]], 22); b.tube(F.rubber, 0.011, [[x + s * 0.13, Y - 0.07, z + at * 0.08], [x + s * 0.155, Y - 0.02, z + at * 0.16], [x + s * 0.145, Y + 0.14, z + at * 0.24], [x + s * 0.09, 0.69, z + at * 0.29]], 20);
      }
      // Springs on both sides of the axle box: rubber and steel in layers, leaning in towards the top.
      for (const k of [-1, 1]) { const layers = fine ? 9 : 5; for (let i = 0; i < layers; i++) { const f = i / (layers - 1), rubber = i % 2 === 1; b.add(rubber ? F.rubber : F.steel, new THREE.BoxGeometry(rubber ? 0.17 : 0.196, 0.2 - 0.02 * f, (0.105 / layers) * (rubber ? 1.25 : 0.62)).rotateX(k * 0.2).translate(x, 0.515 + 0.008 * i / layers, z + k * (0.225 + 0.085 * f))); } b.box(F.frame, 0.17, 0.25, 0.022, x, 0.535, z + k * 0.335, k * 0.2); }
      if (fine) b.box(F.rubber, 0.09, 0.03, 0.09, x, 0.618, z); // bump stop
      // Brake: a caliper from the frame reaching over the disc.
      const cz = z - at * 0.33, wx = s * (GAUGE / 2 + 0.083); b.box(F.cast, 0.05, 0.17, 0.13, wx + s * 0.035, Y + 0.05, cz + at * 0.03, at * 0.25); b.box(F.rubber, 0.014, 0.16, 0.1, wx + s * 0.004, Y + 0.05, cz + at * 0.055, at * 0.25); b.rod(F.cast, 0.058, [wx + s * 0.02, Y + 0.2, cz - at * 0.05], [wx - s * 0.24, Y + 0.2, cz - at * 0.05], fine ? 18 : 10);
      b.box(F.cast, 0.26, 0.05, 0.06, wx - s * 0.1, Y + 0.13, cz - at * 0.01); b.box(F.cast, 0.05, 0.17, 0.13, wx - s * 0.2, Y + 0.05, cz + at * 0.03, at * 0.25);
      if (fine) { b.rod(F.zinc, 0.02, [wx + s * 0.02, Y + 0.2, cz - at * 0.05], [wx + s * 0.05, Y + 0.2, cz - at * 0.05], 6); b.tube(F.rubber, 0.012, [[wx - s * 0.1, Y + 0.25, cz - at * 0.05], [wx - s * 0.02, 0.76, cz - at * 0.12], [x - s * 0.06, 0.8, cz - at * 0.05], [x - s * 0.02, 0.79, cz + at * 0.12]], 16); }
      // Rail guard ahead of the outer wheel, and the sand pipe behind it.
      if (fine) { b.box(F.frame, 0.09, 0.3, 0.016, s * 0.86, 0.36, at * 1.7, -at * 0.08); b.box(F.frame, 0.3, 0.05, 0.03, s * 0.98, 0.53, at * 1.675); b.box(F.yellow, 0.092, 0.03, 0.018, s * 0.86, 0.235, at * 1.71, -at * 0.08); b.tube(F.zinc, 0.016, [[s * 0.99, 0.6, at * 1.62], [s * 0.93, 0.44, at * 1.63], [s * 0.86, 0.22, at * 1.6], [s * 0.845, 0.1, at * 1.55]], 14, 9); b.rod(F.rubber, 0.022, [s * 0.846, 0.12, at * 1.56], [s * 0.842, 0.075, at * 1.54], 10); }
    }
    // Air spring: a rolled rubber bellows between two plates, on its emergency cone.
    const air = (f: Finish, p: [number, number][]) => b.add(f, new THREE.LatheGeometry(p.map(([r, y]) => new THREE.Vector2(r, y)), fine ? 40 : 16).translate(s * 0.96, 0, 0)); air(F.rubber, [[0.17, 0.6], [0.2, 0.64], [0.235, 0.655], [0.268, 0.685], [0.275, 0.72], [0.262, 0.752], [0.235, 0.768], [0.268, 0.786], [0.276, 0.812], [0.262, 0.84], [0.225, 0.856]]); air(F.zinc, [[0.232, 0.762], [0.246, 0.768], [0.232, 0.774]]); air(F.box, [[0, 0.855], [0.27, 0.855], [0.27, 0.878], [0, 0.878]]); air(F.frame, [[0, 0.575], [0.23, 0.575], [0.23, 0.6], [0.17, 0.602], [0, 0.602]]);
    // Upright damper beside it, with rubber-bushed eyes.
    const dx = x + s * 0.135, low: P3 = [dx, 0.5, 0.34], mid: P3 = [dx, 0.665, 0.34], high: P3 = [dx, 0.85, 0.34]; b.rod(F.box, 0.04, low, mid, round / 2 + 4); b.rod(F.dark, 0.048, mid, [dx, 0.83, 0.34], round / 2 + 4); b.rod(F.steel, 0.012, mid, high, 8); b.box(F.frame, 0.12, 0.05, 0.07, x + s * 0.1, 0.47, 0.34); b.box(F.box, 0.12, 0.05, 0.07, x + s * 0.1, 0.87, 0.34); if (fine) for (const y of [0.475, 0.865]) b.rod(F.rubber, 0.026, [dx - 0.035, y, 0.34], [dx + 0.035, y, 0.34], 14);
    if (fine) {
      // Pipes and wiring clipped along the top of the frame, and the hoses up to the coach.
      for (const [off, r, f] of [[0.05, 0.0125, F.zinc], [0.078, 0.0125, F.zinc], [0.1, 0.017, F.cable]] as const) b.tube(f, r, [[x - s * off, 0.72, -1.42], [x - s * off, 0.815, -1.25], [x - s * off, 0.81, -0.92], [x - s * off, 0.63, -0.5], [x - s * off, 0.612, 0], [x - s * off, 0.63, 0.5], [x - s * off, 0.81, 0.92], [x - s * off, 0.815, 1.25], [x - s * off, 0.72, 1.42]], 44); for (const z of [-1.1, -0.7, -0.3, 0.05, 0.7, 1.1]) b.box(F.zinc, 0.09, 0.03, 0.022, x - s * 0.075, Math.abs(z) > 0.9 ? 0.818 : Math.abs(z) > 0.5 ? 0.745 : 0.63, z);
      for (const z of [-0.42, -0.5]) b.tube(F.rubber, 0.019, [[x - s * 0.02, 0.63, z], [x + s * 0.07, 0.7, z - 0.03], [x + s * 0.06, 0.83, z - 0.08], [x - s * 0.04, 0.93, z - 0.05]], 14, 9);
      // Height valve and its link rod.
      b.box(F.zinc, 0.05, 0.07, 0.08, x + s * 0.1, 0.8, -0.3); b.rod(F.steel, 0.008, [x + s * 0.13, 0.5, -0.24], [x + s * 0.13, 0.79, -0.24], 8); b.box(F.cast, 0.02, 0.02, 0.09, x + s * 0.13, 0.79, -0.27);
    }
  }
  // Across the bogie: two round transoms, the centre pivot, and a motor with its gearbox on each axle.
  for (const z of [-0.3, 0.3]) b.rod(F.frame, 0.09, [-SIDE + 0.06, 0.5, z], [SIDE - 0.06, 0.5, z], round); b.box(F.frame, 0.5, 0.2, 0.62, 0, 0.56, 0); b.rod(F.cast, 0.13, [0, 0.6, 0], [0, 0.88, 0], round);
  for (const at of [-1, 1]) {
    const z = at * 0.68; b.rod(F.cast, 0.185, [-0.02, 0.45, z], [0.56, 0.45, z], fine ? 26 : 12); b.box(F.cast, 0.3, 0.12, 0.2, 0.27, 0.62, z); if (fine) for (let i = 0; i < 12; i++) b.add(F.cast, new THREE.TorusGeometry(0.189, 0.007, 5, 26).rotateY(Math.PI / 2).translate(0.03 + i * 0.043, 0.45, z)); b.rod(F.grease, 0.1, [-0.12, 0.45, z], [-0.02, 0.45, z], 18);
    b.plate(F.cast, [[at * 0.52, 0.32], [at * 0.52, 0.6], [at * 0.8, 0.63], [at * 1.2, 0.6], [at * 1.34, 0.46], [at * 1.28, 0.3], [at * 1.08, 0.23], [at * 0.8, 0.27]], -0.25, 0.2, fine ? 0.014 : 0); if (fine) { b.rod(F.zinc, 0.018, [-0.25, 0.24, at * 1.1], [-0.25, 0.212, at * 1.1], 6); b.tube(F.cable, 0.024, [[0.3, 0.68, z], [0.34, 0.78, z - at * 0.08], [0.28, 0.88, z - at * 0.2], [0.26, 0.95, z - at * 0.2]], 14, 8); b.tube(F.cable, 0.024, [[0.22, 0.68, z], [0.24, 0.79, z - at * 0.1], [0.2, 0.89, z - at * 0.22], [0.19, 0.95, z - at * 0.2]], 14, 8); }
  }
  return new Map([[materials().still, b.merge()]]);
}

/** Equipment hung under the floor: cases with doors, louvres and handles, air tanks in straps, and pipe runs. */
export function buildUnderfloor(): Template {
  const u = new Kit();
  const cabinet = (x: number, y: number, z: number, w: number, h: number, l: number, louvres: boolean) => {
    u.add(F.box, new THREE.BoxGeometry(w, h, l).translate(x, y, z)); const out = Math.sign(x || 1), sides = x ? [out] : [-1, 1];
    for (const s of sides) {
      const face = x + s * (w / 2), doors = Math.max(1, Math.round(l / 0.85)), d = l / doors;
      for (let i = 0; i < doors; i++) {
        const c = z - l / 2 + (i + 0.5) * d; u.box(F.box, 0.014, h - 0.07, d - 0.05, face + s * 0.007, y, c); for (const k of [-1, 1]) { u.box(F.zinc, 0.012, 0.035, 0.05, face + s * 0.018, y + h / 2 - 0.07, c + k * d * 0.3); u.rod(F.zinc, 0.011, [face + s * 0.012, y - h / 2 + 0.075, c + k * d * 0.32], [face + s * 0.026, y - h / 2 + 0.075, c + k * d * 0.32], 8); }
        if (louvres && i % 2 === 0) for (let j = 0; j < 7; j++) u.box(F.dark, 0.016, 0.012, d * 0.62, face + s * 0.016, y - h * 0.22 + j * h * 0.072, c); else { u.box(F.cast, 0.02, 0.022, 0.11, face + s * 0.022, y - 0.02, c); if (i % 3 === 1) u.box(F.yellow, 0.002, 0.07, 0.08, face + s * 0.0152, y + h * 0.17, c); }
      }
      u.box(F.frame, 0.03, 0.03, l + 0.02, face - s * 0.01, y - h / 2 + 0.01, z); u.box(F.frame, 0.03, 0.03, l + 0.02, face - s * 0.01, y + h / 2 - 0.01, z);
    }
    for (const k of [-1, 1]) for (const s of [-1, 1]) u.box(F.frame, 0.05, 0.98 - (y + h / 2), 0.05, x + s * (w / 2 - 0.05), (0.98 + y + h / 2) / 2, z + k * (l / 2 - 0.12));
  };
  cabinet(0, 0.64, 0, 2.5, 0.52, 3.5, true); cabinet(-0.86, 0.66, 3.35, 0.8, 0.44, 2.1, false); cabinet(0.86, 0.67, -3.4, 0.8, 0.43, 2.2, true); cabinet(0.86, 0.68, 2.85, 0.78, 0.4, 1.0, false);
  // Air tanks across the frame ends, held in straps.
  for (const [x, z, r, l] of [[-0.86, -2.75, 0.17, 1.25], [-0.86, -4.1, 0.15, 1.0], [0.88, 4.05, 0.16, 1.1]] as const) { u.rod(F.box, r, [x, 0.68, z - l / 2], [x, 0.68, z + l / 2], 26); for (const k of [-1, 1]) { u.add(F.box, new THREE.SphereGeometry(r, 26, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.35, 1).rotateX((k * Math.PI) / 2).translate(x, 0.68, z + (k * l) / 2)); u.add(F.zinc, new THREE.TorusGeometry(r + 0.004, 0.012, 5, 30).translate(x, 0.68, z + k * l * 0.28)); u.box(F.frame, 0.05, 0.98 - 0.68 - r, 0.04, x, (0.98 + 0.68 + r) / 2, z + k * l * 0.28); } u.rod(F.zinc, 0.014, [x, 0.68 - r, z], [x, 0.68 - r - 0.05, z], 8); }
  for (const s of [-1, 1]) {
    for (const [off, y, r, f] of [[1.33, 0.87, 0.018, F.zinc], [1.33, 0.915, 0.018, F.zinc], [1.28, 0.89, 0.028, F.cable], [1.38, 0.9, 0.012, F.cable]] as const) u.rod(f, r, [s * off, y, -5.3], [s * off, y, 5.3], 9); for (let z = -5; z <= 5; z += 1) u.box(F.zinc, 0.15, 0.012, 0.03, s * 1.33, 0.852, z);
    // Hoses and leads drooping to the bogies.
    for (const k of [-1, 1]) for (const i of [0, 1, 2]) u.tube(F.rubber, 0.017, [[s * (1.2 - i * 0.07), 0.93, k * 5.3], [s * (1.18 - i * 0.07), 0.8, k * 5.42], [s * (1.12 - i * 0.05), 0.76, k * 5.6], [s * (1.08 - i * 0.05), 0.82, k * 5.72]], 14, 8);
  }
  return new Map([[materials().still, u.merge()]]);
}

/** The same cases as plain shapes, for trains further off. */
export function buildUnderfloorPlain(): Template {
  const u = new Kit(); for (const [x, y, z, w, h, l] of [[0, 0.64, 0, 2.5, 0.52, 3.5], [-0.86, 0.66, 3.35, 0.8, 0.44, 2.1], [0.86, 0.67, -3.4, 0.8, 0.43, 2.2], [0.86, 0.68, 2.85, 0.78, 0.4, 1], [-0.86, 0.68, -3.3, 0.32, 0.32, 2.4]]) u.box(F.box, w, h, l, x, y, z); for (const s of [-1, 1]) u.rod(F.cable, 0.03, [s * 1.33, 0.89, -5.3], [s * 1.33, 0.89, 5.3], 6);
  return new Map([[materials().still, u.merge()]]);
}

/**
 * Dust thrown up from the track on the lower part of the coach's outer skin, thinning out below the windows, with faint
 * streaks where rain has run down. Leaves everything else about the material as it was.
 */
export function dusted(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r); s.uniforms.wearMap = { value: texture('gear-wear', { colour: false }) };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt; uniform sampler2D wearMap; float dirt;').replace('#include <map_fragment>', `#include <map_fragment>
      { vec3 patchy = texture2D(wearMap, vAt.zy * vec2(0.37, 0.55)).rgb; float runs = texture2D(wearMap, vec2(vAt.z * 1.9, vAt.y * 0.09)).r; dirt = smoothstep(1.5, 0.9, vAt.y) * (0.1 + 0.62 * patchy.g) + smoothstep(2.2, 1.2, vAt.y) * 0.1 * runs; dirt = clamp(dirt, 0.0, 0.5); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.21, 0.175), dirt); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.92, dirt);').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - 0.8 * dirt;');
  };
  m.customProgramCacheKey = () => `${key()}-dusted`; return m;
}
