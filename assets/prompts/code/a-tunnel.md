# Module A: tunnel
Edit only `src/world/tunnel.ts` and `src/world/materials.ts` (materials.ts is shared with station.ts, so keep all existing MAT keys working).
Keep exports: `BORE`, `lampShade(c, point)`, `addTrack(g, from, to, origin, offset?, shade?)`, `buildTunnel(from, to): THREE.Group`.
Pieces are about 60 m long and must join invisibly, so derive repeats from absolute chainage, never from the piece's start.
Match `cab.png`:
- Lining: tunnel-concrete at a natural scale (repeat about 3 m), ring joints every 1.5 m, staggered longitudinal segment joints, bolt pockets,
  subtle per-ring tone changes. Joints as real shallow geometry or dark strips, not a coarse grid.
- Lamps every 12 m on the left as slim tube fittings with a housing, with baked pools of light on wall, walkway and trackbed from `lampShade`
  (retune it: bright near lamps, dim but never black between them; cool white).
- Left walkway with a kerb edge, handrail with posts and a mid rail. Keep everything outside the train envelope: 1.65 m either side, 4.1 m high.
- Cable brackets and 4 to 5 cable runs on the upper left; a pipe on the lower right.
- Track: slab with track-slab texture, central drainage channel, concrete blocks under each fastening with steel baseplates and clips every 0.7 m,
  rails with a proper head, web and foot and a bright polished running surface.
- Rigid overhead conductor rail on the crown with insulated supports every 8 m.
- Occasional details by absolute chainage: hectometre boards (drawn number), blank green exit-direction signs with a simple arrow, a cross-passage door about every 250 m, a phone box.
