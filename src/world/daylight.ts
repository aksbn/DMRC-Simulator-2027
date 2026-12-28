import * as THREE from 'three';
import type { Conditions } from '../sim/weather';

export const HAZE = new THREE.Color('#d6dbdc');

/** Everything the outdoor shaders share. `setClimate` keeps it in step with the clock and weather. */
export const climate = {
  sunDirection: { value: new THREE.Vector3(0.62, 0.62, 0.36).normalize() },
  sunColour: { value: new THREE.Color() },
  skyColour: { value: new THREE.Color() },
  groundColour: { value: new THREE.Color() },
  hazeColour: { value: new THREE.Color() },
  /** Shrinks every haze distance: 1 on a clear day. */
  hazeScale: { value: 1 },
  /** Glow from street lamps near the ground, and from lamps under station roofs. */
  streetGlow: { value: new THREE.Color() },
  roofGlow: { value: new THREE.Color() },
  night: { value: 0 },
  dusk: { value: 0 },
  smog: { value: 0 },
  fog: { value: 0 },
  rain: { value: 0 },
  wet: { value: 0 },
  /** World height of scene height zero: the scene is shifted to keep the train near the origin. */
  sceneLift: { value: 0 },
};

/** How much of the plain sun has been replaced by a real light with shadows. */
export const sunShadow = { value: 0 };

/** Brightness of the open air for things not lit by `daylit`: 1 by day, near 0 at night. */
export let outdoorLight = 1;
/** Colour distant things fade to outdoors. */
export const hazeSeen = new THREE.Color();

const c = (hex: string, k = 1) => new THREE.Color(hex).multiplyScalar(k);
const DAY = { sun: c('#ffe9c6', 3.1), sky: c('#bcd3ea', 1.7), ground: c('#8d8474', 0.75), haze: HAZE.clone().multiplyScalar(1.45) };
const DUSK = { sun: c('#ff8f45', 2.3), sky: c('#8f86a6', 0.95), ground: c('#6d5647', 0.5), haze: c('#f0a878', 0.98) };
const NIGHT = { sun: c('#000000'), sky: c('#2a3552', 0.5), ground: c('#2a2622', 0.5), haze: c('#6a5646', 0.42) };
const GREY = new THREE.Color(), mixed = new THREE.Color();

export function setClimate(w: Conditions) {
  const light = w.daylight, night = 1 - light, dusk = w.dusk * Math.max(light, 0.25), cloud = Math.min(1, w.rain + w.fog * 0.7);
  const blend = (out: THREE.Color, k: 'sun' | 'sky' | 'ground' | 'haze') => out.copy(NIGHT[k]).lerp(DAY[k], light).lerp(DUSK[k], dusk * (1 - 0.6 * cloud));
  blend(climate.sunColour.value, 'sun').multiplyScalar((1 - 0.95 * cloud) * light);
  for (const k of ['sky', 'ground', 'haze'] as const) {
    const out = blend(climate[`${k}Colour`].value, k), grey = 0.3 * out.r + 0.59 * out.g + 0.11 * out.b;
    out.lerp(GREY.setScalar(grey), 0.75 * cloud).multiplyScalar(1 - 0.42 * w.rain * light);
  }
  // Fog scatters the city's lights back at night.
  climate.hazeColour.value.add(mixed.set('#8a7258').multiplyScalar(0.12 * night * w.fog));
  const flash = w.flash * (0.25 + 0.75 * night);
  climate.skyColour.value.add(mixed.set('#cfdcff').multiplyScalar(2.4 * flash)); climate.hazeColour.value.add(mixed.set('#cfdcff').multiplyScalar(0.9 * flash));
  // Smog: the sun a dull orange, the sky the colour of dust.
  const smog = w.smog * (1 - 0.7 * w.fog);
  climate.sunColour.value.multiply(mixed.setRGB(1 - 0.40 * smog, 1 - 0.55 * smog, 1 - 0.70 * smog));
  climate.skyColour.value.lerp(mixed.set('#c9b697').multiplyScalar(1.1 * light + 0.05), 0.7 * smog); climate.hazeColour.value.lerp(mixed.set('#bba88a').multiplyScalar(0.98 * light + 0.1 * night), 0.85 * smog);
  climate.smog.value = smog;
  climate.sunDirection.value.set(...w.sun);
  climate.hazeScale.value = 1 / (1 + 10.5 * w.fog + 1.5 * w.rain + 2.6 * smog);
  const dark = Math.min(1, night + 0.35 * cloud * light);
  climate.streetGlow.value.set('#ffb877').multiplyScalar(0.26 * night);
  climate.roofGlow.value.set('#eef3ff').multiplyScalar(1.25 * dark);
  climate.night.value = night; climate.dusk.value = dusk; climate.fog.value = w.fog; climate.rain.value = w.rain; climate.wet.value = w.wet;
  outdoorLight = light * (1 - 0.4 * w.rain) * (1 - 0.15 * w.fog) * (1 - 0.16 * smog);
  hazeSeen.copy(climate.hazeColour.value).multiplyScalar(0.62);
}

/**
 * Material lit by its own sun and sky, so daylight never leaks into the tunnels. Vertex colour is the share of
 * open sky the surface sees: 1 in the open, about 0.55 under a station roof, 0.25 beneath the viaduct deck.
 * Works on plain, merged and instanced geometry (instance colour multiplies in as a tint of that light).
 */
export function daylit(o: THREE.MeshStandardMaterialParameters & { hazeDistance?: number; /** Polish: how strongly the top mirrors the scene in the cinematic look. */ gloss?: number }): THREE.MeshStandardMaterial {
  const { hazeDistance = 1500, gloss = 0, ...rest } = o;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, ...rest, fog: false });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, climate, { sunShadow });
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 sunDirection, sunColour, skyColour, groundColour, hazeColour, streetGlow, roofGlow;
        uniform float hazeScale, night, wet, sceneLift, sunShadow, smog;`)
      .replace('#include <color_fragment>', '')
      // Rain darkens upward faces that see the sky and leaves them shining.
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float dayUp = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz).y * (gl_FrontFacing ? 1.0 : -1.0);
        float dayWet = wet * smoothstep(0.25, 0.9, dayUp) * smoothstep(0.62, 0.85, vColor.r);
        // Written to the picture's alpha, where the cinematic pass reads it as how strongly to mirror the scene.
        float dayGloss = max(dayWet * 0.25, ${gloss.toFixed(2)} * (0.6 + 0.4 * wet) * smoothstep(0.9, 0.98, dayUp));
        diffuseColor.rgb *= 1.0 - 0.48 * max(dayWet, 0.35 * wet * smoothstep(0.62, 0.85, vColor.r));
        roughnessFactor = mix(roughnessFactor, 0.34, dayWet * 0.8);`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        vec3 dayNormal = normalize((vec4(geometryNormal, 0.0) * viewMatrix).xyz);
        vec3 dayBounce = normalize((vec4(reflect(-geometryViewDir, geometryNormal), 0.0) * viewMatrix).xyz);
        vec3 openSky = vColor.rgb;
        float dayHeight = cameraPosition.y + (vec4(-vViewPosition, 0.0) * viewMatrix).y + sceneLift;
        #if defined( RE_IndirectDiffuse )
          irradiance = mix(groundColour, skyColour, 0.5 + 0.5 * dayNormal.y) * openSky
            + sunColour * max(dot(dayNormal, sunDirection), 0.0) * openSky * openSky * (1.0 - sunShadow)
            + streetGlow * exp(-max(dayHeight, 0.0) / 6.5) * (0.65 + 0.35 * abs(dayNormal.y))
            + roofGlow * smoothstep(0.8, 0.62, openSky.r) * smoothstep(9.6, 11.2, dayHeight) * (0.7 + 0.3 * dayNormal.y);
          irradiance *= PI * 0.42;
        #endif
        #if defined( RE_IndirectSpecular )
          radiance = mix(groundColour, skyColour, smoothstep(-0.15, 0.25, dayBounce.y)) * openSky * mix(0.8, 0.30, dayWet)
            + streetGlow * 0.5 * dayWet * exp(-max(dayHeight, 0.0) / 6.5);
        #endif`)
      .replace('#include <opaque_fragment>', `
        outgoingLight = mix(outgoingLight, hazeColour * 0.62, 1.0 - exp(-pow(length(vViewPosition) / (${hazeDistance.toFixed(1)} * hazeScale) * (1.0 + 0.8 * smog * exp(-max(dayHeight, 0.0) / 10.0)), 1.5)));
        #include <opaque_fragment>
        #ifdef OPAQUE
          gl_FragColor.a = 1.0 - 0.9 * clamp(dayGloss, 0.0, 1.0);
        #endif`);
  };
  m.customProgramCacheKey = () => `daylit-${hazeDistance}-${gloss}`;
  return m;
}
