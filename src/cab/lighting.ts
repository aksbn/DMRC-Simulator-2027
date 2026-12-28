import * as THREE from 'three';
import { texture } from '../world/textures';

/*
 * The cab has its own light. Its windows are treated as glowing panels, so the desk under the windscreen is bright, the
 * wall around it is dark, and glossy parts mirror the view outside. The sun shines through the openings with real
 * shadows. All positions are cab metres: x right, y up from the rail, z back from the windscreen.
 */

const GLASS = { left: -1.47, right: 1.29, bottom: 1.92, top: 3.43, z: 0.1 };
const SIDE = { x: 1.53, front: 1.02, back: 1.72, bottom: 2.18, top: 3.06 };
const MAP = 1024, REACH = 2.1;

export const cabLight = {
  viewToCab: { value: new THREE.Matrix4() },
  /** Light arriving from above and below the horizon, and what the interior itself scatters. */
  skyIn: { value: new THREE.Color() }, groundIn: { value: new THREE.Color() }, bounce: { value: new THREE.Color() },
  /** Glow of the two screens on the desk around them. */
  screens: { value: new THREE.Color() },
  sunIn: { value: new THREE.Color() }, sunFrom: { value: new THREE.Vector3(0, 1, 0) },
  cabToSun: { value: new THREE.Matrix4() }, sunMap: { value: null as THREE.Texture | null },
  wear: { value: null as THREE.Texture | null },
};

export interface Finish {
  color: string; roughness: number; metalness?: number;
  /** Surface detail texture, how many times it repeats in a metre, and how deep it looks. */
  detail?: 'cab-grain' | 'cab-coarse' | 'cab-rubber' | 'cab-weave'; repeat?: number; depth?: number;
  /** Signs of use, 0 to 1: settled dust, fine scratches, streaks of grime, rubbed edges. */
  dust?: number; scratch?: number; grime?: number; edge?: number;
  /** Fingerprints, for screens and gauge glass. */
  prints?: number;
}
/** Average roughness stored in each detail texture, so a finish keeps the roughness it asks for. */
const MEAN = { 'cab-grain': 0.4, 'cab-coarse': 0.28, 'cab-rubber': 0.59, 'cab-weave': 0.84 };

/** The space the light table covers, and its size in cells. Depth is spaced closer near the windscreen. */
const ROOM = { x: 1.54, y0: 1.1, y1: 3.55, z0: 0.12, z1: 2.95 }, CELLS = [48, 40, 40] as const;
const vec = (f: (n: number) => number) => `vec3(${CELLS.map((n) => f(n).toFixed(6)).join(', ')})`, toUnit = vec((n) => (n - 1) / n), halfCell = vec((n) => 0.5 / n);

/**
 * Works out, once, how much light each opening can send to every point of the cab, above and below the horizon there.
 * Uses the exact edge integral for a glowing rectangle, without the shadows of the fittings.
 */
function windowField() {
  const [nx, ny, nz] = CELLS, data = [0, 1, 2].map(() => new Uint16Array(nx * ny * nz * 4)), half = THREE.DataUtils.toHalfFloat;
  type V = [number, number, number];
  const unit = (a: V, p: V): V => { const x = a[0] - p[0], y = a[1] - p[1], z = a[2] - p[2], l = Math.hypot(x, y, z) || 1e-6; return [x / l, y / l, z / l]; };
  const add = (f: V, a: V, b: V) => {
    const c: V = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...c); if (l < 1e-7) return;
    const k = Math.atan2(l, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / l / (2 * Math.PI); f[0] += c[0] * k; f[1] += c[1] * k; f[2] += c[2] * k;
  };
  const panel = (p: V, a: V, b: V, y0: number, y1: number): V => {
    const f: V = [0, 0, 0]; if (y1 - y0 < 1e-5) return f;
    const q = ([[a[0], y0, a[2]], [b[0], y0, b[2]], [b[0], y1, b[2]], [a[0], y1, a[2]]] as V[]).map((v) => unit(v, p)); q.forEach((v, i) => add(f, v, q[(i + 1) % 4]));
    const to: V = [(a[0] + b[0]) / 2 - p[0], (y0 + y1) / 2 - p[1], (a[2] + b[2]) / 2 - p[2]]; return f[0] * to[0] + f[1] * to[1] + f[2] * to[2] < 0 ? [-f[0], -f[1], -f[2]] : f;
  };
  let i = 0;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i += 4) {
    const p: V = [Math.max(-1.5, Math.min(1.5, -ROOM.x + (2 * ROOM.x * x) / (nx - 1))), ROOM.y0 + ((ROOM.y1 - ROOM.y0) * y) / (ny - 1), ROOM.z0 + (ROOM.z1 - ROOM.z0) * (z / (nz - 1)) ** 2];
    const eye = (lo: number, hi: number) => Math.max(lo, Math.min(hi, p[1])), h = eye(GLASS.bottom, GLASS.top), l: V = [GLASS.left, 0, GLASS.z], r: V = [GLASS.right, 0, GLASS.z];
    const s = eye(SIDE.bottom, SIDE.top), near: V = [-SIDE.x, 0, SIDE.front], far: V = [-SIDE.x, 0, SIDE.back], up = panel(p, near, far, s, SIDE.top), down = panel(p, near, far, SIDE.bottom, s), u = Math.hypot(...up), d = Math.hypot(...down);
    [[...panel(p, l, r, h, GLASS.top), 0], [...panel(p, l, r, GLASS.bottom, h), 0], [up[0] + down[0], up[1] + down[1], up[2] + down[2], u / Math.max(u + d, 1e-6)]].forEach((v, k) => v.forEach((e, j) => { data[k][i + j] = half(e); }));
  }
  return data.map((d) => { const t = new THREE.Data3DTexture(d, nx, ny, nz); t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; });
}
const field = { skyField: { value: null as THREE.Data3DTexture | null }, groundField: { value: null as THREE.Data3DTexture | null }, sideField: { value: null as THREE.Data3DTexture | null } };

const PARS = /* glsl */`
uniform highp sampler3D skyField, groundField, sideField;
uniform mat4 viewToCab, cabToSun; uniform vec3 skyIn, groundIn, bounce, screens, sunIn, sunFrom; uniform highp sampler2DShadow sunMap;
uniform sampler2D wear; uniform vec4 use; uniform vec3 detailOf;
#ifdef DETAIL
  uniform sampler2D detail;
#endif
#ifdef PRINTS
  uniform sampler2D prints; uniform float touched;
#endif
vec3 cabP, cabN;
vec3 threeWay(sampler2D t, vec3 p, vec3 w) { return texture2D(t, p.zy).rgb * w.x + texture2D(t, p.xz).rgb * w.y + texture2D(t, p.xy).rgb * w.z; }

// Window light, looked up from the table made by windowField: a direction whose length says how much of the view it fills.
float gather(vec3 f, vec3 n) { float l = length(f); return max((l * l + dot(f, n)) / (l + 1.0), 0.0); }
vec3 windows(vec3 p, vec3 n) {
  vec3 q = vec3((p.x + ${ROOM.x.toFixed(2)}) / ${(2 * ROOM.x).toFixed(2)}, (p.y - ${ROOM.y0.toFixed(2)}) / ${(ROOM.y1 - ROOM.y0).toFixed(2)}, sqrt(max(p.z - ${ROOM.z0.toFixed(2)}, 0.0) / ${(ROOM.z1 - ROOM.z0).toFixed(2)}));
  q = clamp(q, 0.0, 1.0) * ${toUnit} + ${halfCell};
  vec4 l = texture(sideField, q), r = texture(sideField, vec3(1.0 - q.x, q.yz)); r.x = -r.x;
  return skyIn * gather(texture(skyField, q).xyz, n) + groundIn * gather(texture(groundField, q).xyz, n)
    + mix(groundIn, skyIn, l.w) * gather(l.xyz, n) + mix(groundIn, skyIn, r.w) * gather(r.xyz, n);
}
float within(vec2 q, vec2 lo, vec2 hi, float s) { vec2 a = smoothstep(lo - s, lo + s, q) * smoothstep(hi + s, hi - s, q); return a.x * a.y; }
/** What a reflection sees: the view through a window, or the dim interior. */
vec3 mirrored(vec3 p, vec3 r, float rough) {
  float seen = 0.0, soft = 0.006 + rough * rough * 0.9;
  if (r.z < -0.001) { float t = (${GLASS.z} - p.z) / r.z; if (t > 0.0) seen = within(p.xy + r.xy * t, vec2(${GLASS.left}, ${GLASS.bottom}), vec2(${GLASS.right}, ${GLASS.top}), soft * (0.3 + t)); }
  if (abs(r.x) > 0.001) { float t = (sign(r.x) * ${SIDE.x} - p.x) / r.x; if (t > 0.0) seen = max(seen, within(p.zy + r.zy * t, vec2(${SIDE.front}, ${SIDE.bottom}), vec2(${SIDE.back}, ${SIDE.top}), soft * (0.3 + t))); }
  vec3 out_ = mix(groundIn, skyIn, smoothstep(-0.04 - rough * 0.5, 0.04 + rough * 0.5, r.y));
  return mix(bounce * mix(0.35, 0.9, 0.5 + 0.5 * r.y), out_, seen);
}
float sunny(vec3 p, vec3 n) {
  vec3 q = (cabToSun * vec4(p + n * 0.006, 1.0)).xyz * 0.5 + 0.5; if (any(lessThan(q, vec3(0.0))) || any(greaterThan(q, vec3(1.0)))) return 0.0;
  float a = 6.2831 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), s = 0.0;
  for (int i = 0; i < 5; i++) { float r = sqrt((float(i) + 0.5) / 5.0) * 0.0021, k = a + float(i) * 2.39996; s += texture(sunMap, vec3(q.xy + r * vec2(cos(k), sin(k)), q.z - 0.0012)); }
  return s / 5.0;
}
`;

const SURFACE = /* glsl */`
mat3 toCab = mat3(viewToCab);
cabP = (viewToCab * vec4(-vViewPosition, 1.0)).xyz; cabN = toCab * normal;
vec3 smoothN = cabN, face = pow(abs(cabN), vec3(5.0)); face /= face.x + face.y + face.z;
#ifdef DETAIL
  vec3 dp = cabP * detailOf.x, dx = texture2D(detail, dp.zy).rgb, dy = texture2D(detail, dp.xz).rgb, dz = texture2D(detail, dp.xy).rgb;
  float far = 1.0 / (1.0 + pow(length(vViewPosition) * 0.45, 2.0));
  roughnessFactor += (dx.b * face.x + dy.b * face.y + dz.b * face.z - detailOf.z) * 0.9;
  dx.rg = dx.rg * 2.0 - 1.0; dy.rg = dy.rg * 2.0 - 1.0; dz.rg = dz.rg * 2.0 - 1.0;
  cabN = normalize(cabN + detailOf.y * far * (vec3(0.0, dx.g, dx.r) * face.x + vec3(dy.r, 0.0, dy.g) * face.y + vec3(dz.r, dz.g, 0.0) * face.z));
#endif
// Signs of use. Dust settles on ledges, grime runs down walls, scratches catch the light.
vec3 used = threeWay(wear, cabP * 1.9 + 0.37, face); float patchy = used.b;
float settled = use.x * smoothstep(0.45, 0.95, smoothN.y) * (0.35 + 1.5 * used.b), line = use.y * smoothstep(0.06, 0.35, used.r);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.285, 0.26), min(0.6, settled * 0.42));
diffuseColor.rgb *= 1.0 - use.z * (1.0 - abs(smoothN.y)) * (used.g * 0.9 + patchy * 0.25);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.45), line * 0.55);
roughnessFactor = mix(roughnessFactor, 0.92, min(1.0, settled)) + (patchy - 0.3) * 0.35 * max(use.x, use.z) + line * 0.15;
if (use.w > 0.0) {
  float curve = length(fwidth(vNormal)) / max(length(fwidth(cabP)), 1e-5), rub = use.w * smoothstep(45.0, 190.0, curve) * smoothstep(0.22, 0.42, used.b + used.g * 0.3);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.42, 0.41), rub * 0.6); roughnessFactor = mix(roughnessFactor, 0.4, rub);
}
#ifdef PRINTS
  float finger = smoothstep(0.12, 0.6, threeWay(prints, cabP * 2.6, face).r) * touched;
  roughnessFactor += finger * 0.45; diffuseColor.rgb += finger * 0.012;
#endif
roughnessFactor = clamp(roughnessFactor, 0.06, 1.0);
normal = normalize(cabN * toCab);
`;

const LIGHT = /* glsl */`
{
  vec3 bent = reflect(toCab * -geometryViewDir, cabN);
  irradiance = PI * windows(cabP, cabN) + bounce * PI * (0.72 - 0.28 * cabN.y) * (0.55 + 0.65 * exp(-max(cabP.z - 0.2, 0.0) * 0.55));
  // Two screens at the console face the driver.
  for (float s = -1.0; s < 2.0; s += 2.0) { vec3 d = vec3(-0.0375 + s * 0.2375, 1.84, 0.56) - cabP; float q = dot(d, d); irradiance += screens * max(dot(cabN, d) * inversesqrt(q) + 0.15, 0.0) * smoothstep(0.02, 0.35, dot(-d, vec3(0.0, 0.63, 0.78)) * inversesqrt(q)) / (q * 9.0 + 0.25); }
  radiance = mirrored(cabP, bent, material.roughness);
  if (max(sunIn.r, sunIn.g) > 0.0 && dot(smoothN, sunFrom) > 0.0) {
    IncidentLight beam; beam.direction = normalize(sunFrom * toCab); beam.visible = true; beam.color = sunIn * sunny(cabP, smoothN);
    RE_Direct(beam, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  }
}
`;

/** Gives a standard material the cab's light and wear. Painted artwork keeps its `map`. */
export function cabMaterial(f: Finish, more: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: f.color, roughness: f.roughness, metalness: f.metalness ?? 0, fog: false, ...more });
  m.onBeforeCompile = (s) => {
    cabLight.wear.value ??= texture('cab-wear', { colour: false });
    if (!field.skyField.value) [field.skyField.value, field.groundField.value, field.sideField.value] = windowField();
    Object.assign(s.uniforms, cabLight, field, { use: { value: new THREE.Vector4(f.dust ?? 0.25, f.scratch ?? 0.2, f.grime ?? 0.2, f.edge ?? 0) }, detailOf: { value: new THREE.Vector3(f.repeat ?? 4, f.depth ?? 1, f.detail ? MEAN[f.detail] : 0) } });
    if (f.detail) s.uniforms.detail = { value: texture(f.detail, { colour: false }) };
    if (f.prints) { s.uniforms.prints = { value: texture('cab-prints', { colour: false }) }; s.uniforms.touched = { value: f.prints }; }
    s.fragmentShader = (f.detail ? '#define DETAIL\n' : '') + (f.prints ? '#define PRINTS\n' : '') + s.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${PARS}`)
      .replace('#include <clearcoat_normal_fragment_begin>', `${SURFACE}\n#include <clearcoat_normal_fragment_begin>`)
      // Only the cab's own lamps reach in here: not the sun lamp or headlight that light the world.
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('( NUM_DIR_LIGHTS > 0 ) &&', '0 &&').replace('( NUM_SPOT_LIGHTS > 0 ) &&', '0 &&') + LIGHT)
      .replace('#include <lights_fragment_maps>', '');
  };
  m.customProgramCacheKey = () => `cab-${f.detail ? 'detail' : 'plain'}${f.prints ? '-prints' : ''}`;
  return m;
}

/**
 * Lettering and screens are drawn last, at the display's own resolution, so they stay sharp however the scene is scaled.
 */
export const CRISP = 1;
const mask = new THREE.MeshBasicMaterial({ colorWrite: false });
/** Lets a solid part stand in front of the lettering: an invisible twin that only marks its depth, drawn first. */
export function standInFront(mesh: THREE.Mesh) {
  const twin = new THREE.Mesh(mesh.geometry, mask); twin.layers.set(CRISP); twin.renderOrder = -10; twin.userData.noShadow = twin.userData.noSun = true; mesh.add(twin);
}

/** Ink printed on a panel: takes the cab's light, and its map's alpha is where there is ink. */
export function inkMaterial(map: THREE.Texture) {
  const m = cabMaterial({ color: '#ffffff', roughness: 0.6, dust: 0.05, scratch: 0.15, grime: 0.05 }, { map, transparent: true, depthWrite: false });
  const light = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    light(s, r);
    // A sharper mip level than usual; the faint base coat that keeps edges clean is removed.
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'vec4 ink = texture2D(map, vMapUv, -0.7); diffuseColor = vec4(ink.rgb, clamp((ink.a - 0.012) * 1.06, 0.0, 1.0));')
      // Legends are faintly lit from behind, so they can be read in the dark.
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * 0.13;');
  };
  m.customProgramCacheKey = () => 'cab-ink';
  return m;
}

/** A second copy of a printed thing for the sharp layer, a hair in front of the first. */
export function crispCopy(mesh: THREE.Mesh, material: THREE.Material | THREE.Material[] = mesh.material) {
  const copy = new THREE.Mesh(mesh.geometry, material); copy.position.copy(mesh.position); copy.quaternion.copy(mesh.quaternion); copy.scale.copy(mesh.scale);
  copy.translateZ(0.0005); copy.layers.set(CRISP); copy.userData.noSun = true; return copy;
}

/** Clear cover glass: adds only its reflections and fingerprints to what is behind it. */
export const coverGlass = (prints = 0.6) => cabMaterial({ color: '#000000', roughness: 0.07, dust: 0, scratch: 0.02, grime: 0, prints }, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });

/** Fine dust and wiped smears on the windscreen, seen when light strikes them. */
export function windscreenDust(shape: THREE.Shape): THREE.Mesh {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { ...cabLight, prints: { value: texture('cab-prints', { colour: false }) }, wear: { value: texture('cab-wear', { colour: false }) } },
    vertexShader: 'varying vec3 p, v; void main() { p = position; vec4 q = modelViewMatrix * vec4(position, 1.0); v = q.xyz; gl_Position = projectionMatrix * q; }',
    fragmentShader: `varying vec3 p, v; uniform sampler2D prints, wear; uniform mat4 viewToCab; uniform vec3 skyIn, sunIn, sunFrom;
      void main() {
        vec3 w = texture2D(wear, p.xy * 0.9).rgb; float smear = texture2D(prints, p.xy * vec2(0.34, 0.9)).r;
        // More dirt outside the arc the blades keep clean, near the rubber seal.
        vec2 e = min(p.xy - vec2(-1.5, 1.92), vec2(1.32, 3.43) - p.xy); float rim = exp(-max(min(e.x, e.y), 0.0) * 16.0);
        float dirt = 0.004 + 0.014 * w.b * w.b + 0.016 * smear * smear + 0.03 * smoothstep(0.08, 0.3, w.r) + 0.05 * rim * w.g;
        // Looking towards the sun the dust glows.
        float toSun = max(dot(normalize(mat3(viewToCab) * v), sunFrom), 0.0);
        gl_FragColor = vec4(dirt * (skyIn * 0.9 + sunIn * (0.05 + 0.9 * pow(toSun, 6.0))), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape, 12), m); mesh.position.z = 0.085; mesh.userData.noSun = true; mesh.renderOrder = 7; return mesh;
}

/** Draws which parts of the cab the sun reaches. */
export class CabSun {
  private readonly camera = new THREE.OrthographicCamera(-REACH, REACH, REACH, -REACH, 0.1, 8);
  private readonly target = new THREE.WebGLRenderTarget(MAP, MAP, { depthTexture: new THREE.DepthTexture(MAP, MAP) });
  private readonly depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, colorWrite: false });
  private readonly holder = new THREE.Scene();
  private readonly drawn = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly middle = new THREE.Vector3();
  private age = 99;
  /** The map must be drawn once before use, even with no sun: an empty one stops the cab being drawn at all. */
  private ready = false;

  constructor(private readonly cab: THREE.Group) {
    this.target.depthTexture!.compareFunction = THREE.LessEqualCompare; this.target.depthTexture!.minFilter = this.target.depthTexture!.magFilter = THREE.LinearFilter;
    this.holder.overrideMaterial = this.depth; this.holder.matrixWorldAutoUpdate = false; cabLight.sunMap.value = this.target.depthTexture;
  }

  update(renderer: THREE.WebGLRenderer, camera: THREE.Camera, sun: THREE.Vector3, colour: THREE.Color) {
    const { cab } = this; cab.updateWorldMatrix(true, false); camera.updateMatrixWorld();
    cabLight.viewToCab.value.copy(cab.matrixWorld).invert().multiply(camera.matrixWorld);
    cabLight.sunIn.value.copy(colour);
    cab.getWorldQuaternion(this.turn).invert(); cabLight.sunFrom.value.copy(sun).applyQuaternion(this.turn);
    if (this.ready && (colour.r <= 0.001 || (++this.age < 20 && this.drawn.distanceToSquared(cabLight.sunFrom.value) < 1e-5))) return;
    this.ready = true; this.age = 0; this.drawn.copy(cabLight.sunFrom.value);
    this.camera.position.copy(cab.localToWorld(this.middle.set(0, 2.4, 1.5))); const at = this.middle.copy(this.camera.position); this.camera.position.addScaledVector(sun, 4); this.camera.lookAt(at); this.camera.updateMatrixWorld();
    cabLight.cabToSun.value.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).multiply(cab.matrixWorld);
    // Clear parts must not block the light; they are marked noSun.
    cab.updateWorldMatrix(false, true);
    const hidden: THREE.Object3D[] = []; cab.traverse((o) => { if (o.userData.noSun && o.visible) { o.visible = false; hidden.push(o); } });
    const before = renderer.getRenderTarget(), auto = renderer.shadowMap.needsUpdate; renderer.shadowMap.needsUpdate = false;
    this.holder.children = [cab]; renderer.setRenderTarget(this.target); renderer.clear(); renderer.render(this.holder, this.camera); renderer.setRenderTarget(before);
    renderer.shadowMap.needsUpdate = auto; for (const o of hidden) o.visible = true;
  }
}
