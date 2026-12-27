# Module H: cab details and full-line fixes
Edit only `src/cab/cab.ts`, `src/world/train.ts` and `src/world/passengers.ts`. Small, careful changes; keep all exports and behaviour.
1. cab.ts: add details seen in real Delhi Metro cabs, without covering or moving the screens, buttons or lever and without entering the view through the windscreen:
   - two round analogue pressure gauges, one above the other, on the desk face right of the screens (white dials, black bezels, thin needles, small red and yellow arcs, "bar" markings).
     Live needles: brake cylinder pressure = 3.6 bar x `sim.train.brake` / 1.3, main reservoir about 8 to 9.5 bar with a slow drift. Ease the needles.
   - a black radio control unit with a small green LCD and keypad on the desk top left of centre, with a handset on a coiled cord.
   - a small key with a tag in a switch near the lever, and a CCTV monitor-style blank bezel panel only if there is room.
   - the lever's grip stays as it is.
   Also export nothing new, but let the cab respond to daylight: it already uses scene ambient light, so check nothing is pure black or blown out when ambient is three times brighter.
2. train.ts: the line diagram above the doors must now show all 37 stations legibly as a clean line with ticks, names for interchanges only, and current colours. Fix anything else that assumed 7 stations.
3. passengers.ts: there are now 37 stations, some elevated and with left-side doors. Build each platform's crowd only when first needed (within 500 m), not all in the constructor, and use `otherTrackAt`-independent platform dimensions as now.
   Export `setCrowdLight(brightness: number): void`, which scales the cut-outs' brightness (default 1), for daylight.
