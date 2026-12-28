import * as THREE from 'three';

/*
 * The outdoor materials are stacked in two tall pictures (scripts/fetch-city-assets.mjs) and used as texture arrays, so
 * that ground, roads and walls can each be one draw per block however many materials they mix.
 */
export const LAYER = { dirt: 0, dry: 1, grass: 2, rubble: 3, forest: 4, paver: 5, asphalt: 6, cracked: 7, mossy: 8, brick: 9, plaster: 10, concrete: 11 } as const;
const COUNT = 12;
/** Colours shown until the pictures arrive. */
const PLAIN = ['#a08258', '#8d7a66', '#6f7040', '#86796b', '#6c6844', '#8f877a', '#6d6b6b', '#4c4f50', '#8b867e', '#6f4238', '#b9aeac', '#9c9583'];

function stack(name: string, colour: boolean) {
  const first = new Uint8Array(COUNT * 4), c = new THREE.Color();
  PLAIN.forEach((hex, i) => { c.set(hex); c.convertLinearToSRGB(); first.set(colour ? [c.r * 255, c.g * 255, c.b * 255, 255] : [128, 128, 210, 255], i * 4); });
  const t = new THREE.DataArrayTexture(first, 1, 1, COUNT);
  t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; if (colour) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  if (typeof Image === 'undefined') return t;
  const image = new Image();
  image.onload = () => {
    const w = image.naturalWidth, h = image.naturalHeight, canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    const g = canvas.getContext('2d', { willReadFrequently: true })!; g.drawImage(image, 0, 0);
    t.dispose(); t.image = { data: new Uint8Array(g.getImageData(0, 0, w, h).data.buffer), width: w, height: h / COUNT, depth: COUNT }; t.needsUpdate = true;
  };
  image.src = `${import.meta.env.BASE_URL}textures/${name}.webp`;
  return t;
}

let made: { cityColour: { value: THREE.DataArrayTexture }; cityDetail: { value: THREE.DataArrayTexture } } | undefined;
export const layerUniforms = () => (made ??= { cityColour: { value: stack('city-colour', true) }, cityDetail: { value: stack('city-detail', false) } });

/** Noise and layer lookups shared by the ground and wall shaders. */
export const LAYER_GLSL = `
  uniform mediump sampler2DArray cityColour, cityDetail;
  float cityHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13); }
  float cityNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(cityHash(i), cityHash(i + vec2(1, 0)), f.x), mix(cityHash(i + vec2(0, 1)), cityHash(i + vec2(1, 1)), f.x), f.y);
  }
  float cityCloud(vec2 p) { return cityNoise(p) * 0.55 + cityNoise(p * 2.13 + 7.7) * 0.29 + cityNoise(p * 4.41 + 3.1) * 0.16; }
  /** One material at two sizes, swapped in patches, so that its repeat does not show. */
  vec3 cityLayer(int i, vec2 p, vec2 dx, vec2 dy, float patchy, out vec3 detail) {
    vec2 a = p * 0.25, b = vec2(p.y, -p.x) * 0.171 + 0.37; float k = smoothstep(0.38, 0.62, patchy);
    detail = mix(textureGrad(cityDetail, vec3(a, i), dx * 0.25, dy * 0.25).rgb, textureGrad(cityDetail, vec3(b, i), dx * 0.171, dy * 0.171).rgb, k);
    return mix(textureGrad(cityColour, vec3(a, i), dx * 0.25, dy * 0.25).rgb, textureGrad(cityColour, vec3(b, i), dx * 0.171, dy * 0.171).rgb, k);
  }
`;
