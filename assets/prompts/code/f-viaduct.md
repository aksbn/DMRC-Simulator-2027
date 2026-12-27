# Module F: viaduct, ramps and elevated stations
Create `src/world/viaduct.ts` and `src/world/elevated-station.ts`; edit nothing else.
The line now runs all 37 Yellow Line stations. `structureAt(c)` and `elevationAt(c)` in `src/route/track.ts` say where the rails are: ground is y = 0, viaduct rail level is
about +12 m, ramps cross from +4 m to -6.4 m, tunnels are below that. Read `VIADUCT`, `otherTrackAt` and `PLATFORM` in `src/world/layout.ts`.
```ts
// viaduct.ts
export function buildViaduct(from: number, to: number): THREE.Group; // piece of about 60 m
export function buildRamp(from: number, to: number): THREE.Group;    // any height between +4 and -6.4 m; the end that meets a bored tunnel gets a portal wall
export function addOpenTrack(g: THREE.Group, from: number, to: number, origin: THREE.Vector3, offset: number, shade: (c: number, p: ProfilePoint) => number): void;
// elevated-station.ts
export function buildElevatedStation(index: number): THREE.Group;     // for STATIONS[index].elevated
```
Light everything here with `daylit()` from `src/world/daylight.ts`: vertex colour is the share of open sky the surface sees (1 open, about 0.5 to 0.6 under a station roof, 0.25 under the deck). Never use `baked` materials,
because those are for tunnels. In the last 25 m of a ramp before a tunnel, darken gradually. Colours are lit much more strongly than in the tunnel, so keep base colours natural. Look closely at `viaduct-cab.png`,
`viaduct-street.png` and `elevated-station.png` in `assets/source/concepts/`.
Real Delhi Metro viaducts, seen in cab footage, have: two tracks on raised concrete plinths with a cable trough and debris between; white vertical-bar steel railings with square posts on low concrete parapets both sides, with a narrow
walkway; slim round or square grey masts on the outer edges every ~42 m carrying hinged cantilevers with insulators, contact wire at 4.7 m, sagging catenary with droppers; small grey equipment cabinets; kilometre plates; cream concrete box girder
on single round-headed piers every 28 m, expansion joints over each pier.
- Everything stays outside 1.65 m either side of both track centres and below the wires. Our track is offset 0, the other is `VIADUCT.otherTrack` to the right. Repeats derive from absolute chainage. Pieces join invisibly to each other, to stations and to tunnels
  (the bored tunnel for the opposite track is not modelled, so at the portal the second track disappears into its own dark opening at `VIADUCT.otherTrack`, easing outwards to 6.4 m if needed).
- `buildTunnel` in `src/world/tunnel.ts` has an overhead conductor rail at 4.28 m. Blend the contact wire down to it on the ramp.
- Ramp: above ground a solid earth-filled approach between concrete retaining walls; below ground an open trough with walls up to 1.1 m above ground and a railing on top. The portal: a concrete head wall with an opening matching `BORE` from tunnel.ts.
- Elevated station: same platform height, edge, width, columns-clear rules, stop marker (keep the same position and look as in `src/world/station.ts`), tactile strip and yellow line as underground. Side platforms have a platform on each outer side (mirror about the centre
  between the two tracks); the island one (Haiderpur Badli Mor) has the second track at `otherTrackAt(s)` and needs its deck to widen smoothly within the station piece and buildViaduct to agree at the joints: ease the opposite track between
  the two offsets over the 120 m either side of that station. Export a helper for that offset.
- Curved steel roof with skylight strips on slender Y-shaped or arched steel frames, open at the sides above a parapet with glazed panels; hanging bilingual name signs and names on the outer walls; train information displays; stairs down; benches; bins; lights; accent colour from the station; station concourse box below the deck.
- Per 60 m viaduct piece: build under 6 ms and stay under about 60k triangles. Merge by material and instance repeats, as tunnel.ts does.
