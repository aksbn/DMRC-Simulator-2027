import * as THREE from 'three';

/** Sunlight falls from the upper left as the train heads south. World axes: x east, y up, z south. */
export const SUN = new THREE.Vector3(0.62, 0.62, 0.36).normalize();
export const HAZE = new THREE.Color('#d6dbdc');

const uniforms = {
  sunDirection: { value: SUN },
  sunColour: { value: new THREE.Color('#ffe9c6').multiplyScalar(3.1) },
  skyColour: { value: new THREE.Color('#bcd3ea').multiplyScalar(1.7) },
  groundColour: { value: new THREE.Color('#8d8474').multiplyScalar(0.75) },
  hazeColour: { value: HAZE.clone().multiplyScalar(1.45) },
};

/**
 * Material lit by its own sun and sky, so daylight never leaks into the tunnels. Vertex colour is the share of
 * open sky the surface sees: 1 in the open, about 0.55 under a station roof, 0.25 beneath the viaduct deck.
 * Works on plain, merged and instanced geometry (instance colour multiplies in as a tint of that light).
 */
export function daylit(o: THREE.MeshStandardMaterialParameters & { hazeDistance?: number }): THREE.MeshStandardMaterial {
  const { hazeDistance = 1500, ...rest } = o;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, ...rest, fog: false });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 sunDirection, sunColour, skyColour, groundColour, hazeColour;`)
      .replace('#include <color_fragment>', '')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        vec3 dayNormal = normalize((vec4(geometryNormal, 0.0) * viewMatrix).xyz);
        vec3 dayBounce = normalize((vec4(reflect(-geometryViewDir, geometryNormal), 0.0) * viewMatrix).xyz);
        vec3 openSky = vColor.rgb;
        #if defined( RE_IndirectDiffuse )
          irradiance = mix(groundColour, skyColour, 0.5 + 0.5 * dayNormal.y) * openSky
            + sunColour * max(dot(dayNormal, sunDirection), 0.0) * openSky * openSky;
          irradiance *= PI * 0.42;
        #endif
        #if defined( RE_IndirectSpecular )
          radiance = mix(groundColour, skyColour, smoothstep(-0.15, 0.25, dayBounce.y)) * openSky * 0.8;
        #endif`)
      .replace('#include <opaque_fragment>', `
        outgoingLight = mix(outgoingLight, hazeColour * 0.62, 1.0 - exp(-pow(length(vViewPosition) / ${hazeDistance.toFixed(1)}, 1.5)));
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `daylit-${hazeDistance}`;
  return m;
}
