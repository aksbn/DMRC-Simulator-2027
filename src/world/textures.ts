import * as THREE from 'three';

const loader = new THREE.TextureLoader();
const cache = new Map<string, THREE.Texture>();

/** Loads public/textures/<name>.webp once and shares it. */
export function texture(name: string, { colour = true, repeat = true } = {}): THREE.Texture {
  let t = cache.get(name);
  if (!t) {
    t = loader.load(`${import.meta.env.BASE_URL}textures/${name}.webp`);
    if (colour) t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    cache.set(name, t);
  }
  return t;
}

/** Colour, normal and roughness maps for a tiling surface. */
export const surface = (name: string) => ({
  map: texture(name),
  normalMap: texture(`${name}-normal`, { colour: false }),
  roughnessMap: texture(`${name}-rough`, { colour: false }),
  roughness: 1,
});

/** Scene ambient light rises in the open; this undoes that for fixed parts of the tunnels. */
export const ambientScale = { value: 1 };

/**
 * Standard material whose vertex colours act as baked light. They scale ambient light and reflections
 * only, so the headlight still falls at full strength on dark parts of the tunnel.
 * This version follows the scene's ambient light: use it for the train and cab.
 */
export const baked = (o: THREE.MeshStandardMaterialParameters) => bakedMaterial(o, false);
/** The same, unaffected by daylight: use it for tunnels and underground stations. */
export const bakedFixed = (o: THREE.MeshStandardMaterialParameters) => bakedMaterial(o, true);

function bakedMaterial(o: THREE.MeshStandardMaterialParameters, fixed: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  m.onBeforeCompile = (s) => {
    s.uniforms.ambientScale = fixed ? ambientScale : { value: 1 };
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float ambientScale;')
      .replace('#include <color_fragment>', '')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        #if defined( RE_IndirectDiffuse )
          irradiance *= vColor.rgb / ambientScale;
        #endif
        #if defined( RE_IndirectSpecular )
          radiance *= vColor.rgb / ambientScale;
        #endif`);
  };
  m.customProgramCacheKey = () => 'baked-light';
  return m;
}
