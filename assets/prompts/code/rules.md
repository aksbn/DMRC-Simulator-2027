# Rules for every code module

You are building the visuals of a browser metro simulator (Three.js, TypeScript). Read first: `README.md`,
`src/world/sweep.ts`, `src/world/layout.ts`, `src/world/textures.ts`, `src/world/world.ts`, `src/route/yellowLine.ts`,
`src/sim/sim.ts`, `src/main.ts`, and the approved look in `assets/source/concepts/` (open the images).
Goal: photoreal within a real-time budget, clearly matching the concepts.

- Edit only the files your brief names. Others are being edited at the same time; ignore errors outside your files.
- Keep every exported name and signature the brief lists, because other code calls them.
- Units are metres. Cross-section coordinates are (metres right of track centre, metres above rail level). `trackToWorld(c, right, up)`
  gives world positions, `trackYaw(c)` turns a model that faces -z to face along the track, and `sweep()` extrudes along the curve.
  Groups sit at a local origin and hold vertices relative to it. Follow the existing files.
- Lighting: there are no lamps as real lights. `baked()` materials take light from vertex colours (1 = normal ambient), and
  the scene has an ambient light, an environment map for reflections, and one headlight SpotLight in front of the train.
  Never add lights to the scene unless your brief says so. Objects without vertex colours may use plain MeshStandardMaterial.
- Lamps and lit signs use MeshBasicMaterial with `toneMapped: false` and colour multiplied up to about 1.5 to 3 so bloom catches them.
- Textures come from `surface('<name>')` or `texture('<name>')`: tunnel-concrete, platform-granite, track-slab, station-wall,
  brushed-steel, slat-ceiling, tactile, cab-plastic, cab-laminate, train-floor (tiling); mural-<station-slug>, poster-a/b/c,
  train-front, train-side, passengers (pictures; use `{ repeat: false }`). Some are still being generated: use the names anyway.
  Do not generate images, and do not download anything.
- Budget: merge static parts by material with `mergeGeometries` from `three/examples/jsm/utils/BufferGeometryUtils.js`, use InstancedMesh for
  repeats, share materials and textures at module level, and allocate nothing per frame. Building one tunnel piece must take under about 6 ms.
- No logos or brand names. Station names come from STATIONS and are drawn on canvas with "Kohinoor Devanagari", "Noto Sans Devanagari" first.
- Avoid z-fighting (offset by at least 5 mm) and visible gaps between pieces. Faces must point the right way.
- No new packages. No git commands. Finish by running `npx tsc --noEmit` and `npm test`, fix problems in your own files,
  and report in a few lines what you built and anything you could not verify.
