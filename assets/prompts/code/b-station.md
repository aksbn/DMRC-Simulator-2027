# Module B: stations and signals
Edit only `src/world/station.ts` and create `src/world/signals.ts`.
Keep export `buildStation(index): THREE.Group`. Use the existing geometry decisions (which side, island or side platform, second track, bores in the end walls).
Create in signals.ts: `export class Signals { readonly group: THREE.Group; update(sim: Sim): void }`, whose group holds world coordinates.
Match `station.png`, except that an island platform has the second track on its far side, as the current code does.
- Platform: granite with thin tile joints every 1.2 m and a mild sheen, a yellow painted line, a 0.6 m tactile strip, a platform edge nosing and a dark under-platform recess.
- Round brushed-steel columns with a joint ring and granite plinth down the middle; slatted ceiling with two continuous rows of linear lights and a
  services zone over each track; steel benches between columns; bins; a few ceiling speakers and dome cameras; wall panels with the yellow band.
- Hanging bilingual name signs and names on the wall across the track (keep the current text drawing and improve its layout), plus a two-line train
  information display drawn on canvas reading "Central Secretariat" and its Hindi name.
- Each station has its own character: `STATIONS[i].accent` on signs and column bands, the mural `mural-<slug>` as large framed panels (about 6 by 3 m
  or the picture's own proportions) on the wall across the track, and posters a, b and c in lit frames. slug = name in lower case with hyphens.
- A stair and escalator block with glass balustrades rising through the ceiling in the middle third of the platform, with the ceiling opened or neatly boxed around it.
- Stop marker board "8" near the driver's eye line at the stopping point (keep position), and end walls as now with a dark finish and platform-end gate.
- Baked shade: bright on the platform (about 1.2 to 1.6 under lights), falling to about 0.45 in the trackbed, softly darker in corners.
- Signals: at each station's starting signal position (chainage + LINE.signalOffset + 1.5, on the left at 2.6 m height, outside the train envelope), a
  two-aspect colour light signal: red while `sim.station` is that station or an earlier one that is still being served, green once the train is released
  from it. Use only `sim.station` and `sim.serving`.
