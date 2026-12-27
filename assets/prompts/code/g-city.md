# Module G: city, roads and sky
Create `src/world/city.ts`; edit nothing else.
```ts
export class City {
  readonly group: THREE.Group;                         // world coordinates
  /** Streams scenery near chainage `s`; `all` builds everything at once. `dt` moves the traffic. */
  update(s: number, dt: number, all?: boolean): void;
}
export class Sky {
  readonly group: THREE.Group;                         // centred on the camera by the caller, scene coordinates
  setChainage(c: number): void;                        // blends the horizon strip between Delhi and Gurugram
}
```
The elevated sections are found with `structureAt(c)` from `src/route/track.ts` (chainage 0 to about 9,200 and 32,000 to 47,800 m). Ground is y = 0, rails are about 12 m up, single piers stand under the deck centre (about 2 m right of our track).
Our train runs south (+z); x is east. Look closely at `viaduct-street.png` and `viaduct-cab.png` in `assets/source/concepts/`.
- Light with `daylit()` from `src/world/daylight.ts` (vertex colour is the share of open sky; pass a `hazeDistance` near 900 to 1500). Sky and horizon strips are MeshBasicMaterial with `fog: false`, `toneMapped: true`, colours up to about 1.6, no depth write, drawn first. The
  horizon must melt into `HAZE`. Skyline strips use `skyline-delhi` (north) and `skyline-gurugram` (south, chainage above 40,000), on a ring about 1,400 m out, far below the clip distance of 2,500 m.
- A dual carriageway follows the line beneath the viaduct, with the piers in its raised planted median: three lanes each way, lane markings, kerbs, footpaths, street lights, trees, bus shelters without writing. India drives on the LEFT. Leave the road out near ramps
  (from +4 m down) and end it cleanly, with the ground continuing.
- Traffic: instanced low-poly but well-shaped vehicles: hatchbacks, SUVs, green-and-yellow auto-rickshaws, buses, motorbikes, in mixed colours, moving along the curve at 25 to 55 km/h in the correct direction, keeping spacing. No brands. About 120 within 600 m.
- Buildings both sides in 2 or 3 rows set back from the road, instanced or merged boxes with world-scaled `facade-*` textures (each tile is 4 bays by 4 floors, about 14 m wide by 12.8 m high), flat roofs with parapets, black water tanks, stair rooms and a few rooftop plants.
  North of chainage 9,200: mostly flats, market and brick, 3 to 5 floors, dense, some setbacks. Chainage 32,000 to 40,500: greener, sparse low buildings and farmhouse walls, many trees (Chhatarpur to Arjan Garh). Above 42,000: Gurugram, glass and tower facades 8 to 30 floors, wider gaps.
  Building faces follow the road direction, nothing overlaps the road or the station boxes (allow 16 m either side of the line, 24 m at stations), and roofs near the line stay varied: many are around or below eye level, since the driver sees over them.
- Trees: crossed or yaw-facing cut-outs from `tree-neem`, `tree-ashoka`, `tree-gulmohar` (`{ repeat: false }`, alphaTest about 0.4, trunk base at the bottom edge), 6 to 13 m tall, tinted slightly, hundreds per kilometre, instanced; plus lower hedge clumps in the median.
- Ground plane with `ground` texture out to the horizon, `asphalt` for roads, side streets every 150 to 250 m between buildings.
- Around ramps and portals: ground with an opening over the trough so nothing covers the track, grass banks, boundary walls and trees.
- Deterministic from chainage (seeded), streamed in blocks of about 120 m, 700 m ahead and 300 m behind, at most one block built per update after the first, each under about 8 ms. Budget for everything visible: about 60 draw calls and 700k triangles.
- `group` is hidden when no elevated or ramp section lies within 700 m.
