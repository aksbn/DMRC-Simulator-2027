# Yellow Line cab simulator

Drive a metro train from the cab along the whole Delhi Metro Yellow Line, or any part of it, in the browser.
All 37 stations, Samaypur Badli to Millennium City Centre Gurugram, on viaduct and in tunnel.

Needs Node.js 22.12 or newer.

    npm install
    npm run dev      # then open the address it prints
    npm test         # physics, supervision, doors, scoring and a full automatic run
    npm run build

- `src/sim` has no graphics code and is fully testable.
- `src/sim/cab-systems.ts` holds the driver's switches: key, parking brake, RM/CM/ATO, vigilance and lights.
- `src/cab` is the cab, modelled in code after the cab shown in DMRC's film "Know your metro train operator".
  `lighting.ts` gives it light through its windows, mirrored views, sun shadows and signs of wear; `fittings.ts` holds labels, rails and loose items.
- `src/world/livery.ts` is the train's moulded nose and painted markings. Its `MARKS` switch turns the operator's emblem and the builder's name off:
  they are trademarks, so switch them off, or get permission, before publishing this.
- `src/cinematic.ts` is the Cinematic graphics setting (menu, or the \ key): clouds, sun shadows, contact shading, smooth edges and a film grade.
- `src/route/yellowLine.ts` holds the train and line figures. Values marked ESTIMATE have no published source.
- `npm run timetable` updates the saved running times after changing the route or train figures.
- `node scripts/process-textures.mjs` turns the originals in `assets/source` into `public/textures`.
- `src/audio/announcements.ts` decides what is said and when: Hindi then English, with public messages between stations.
- `src/audio/motor.ts` holds the motor pitches measured from footage of Yellow Line Bombardier trains.
- `node scripts/make-announcements.mjs` records the 289 announcement clips with macOS's built-in voices, and their lengths. Apple's licence for those
  voices covers personal use, so replace the clips in `public/audio` before publishing this.
- `node scripts/fetch-cab-assets.mjs` downloads and packs the cab's free materials and props.
- `npm run fetch-route` rebuilds the track geometry from OpenStreetMap.
- `npm run fetch-city` rebuilds the streets, buildings, parks and water beside the open sections from OpenStreetMap. Building heights, and the made-up buildings that fill gaps in the map (key `i`), are estimates.
- `node scripts/fetch-city-assets.mjs` fetches the ground, road, wall and leaf materials.
- `assets/prompts` records the prompts used for ChatGPT's art and 3D code.

Unofficial fan project, not connected with DMRC. Track geometry and city layout © OpenStreetMap contributors, ODbL 1.0.

Open-source graphics used: Three.js, including its sky, shadows and SMAA (MIT); N8AO contact shading (CC0) and the postprocessing library it needs (Zlib).
Cab materials from ambientCG (CC0): Plastic013A, Plastic004, Rubber004, Fabric061, Scratches005, Fingerprints009, SurfaceImperfections003 and 015.
City materials from Poly Haven (CC0): dirt_floor, withered_grass, leafy_grass, concrete_debris, forrest_ground_01, floor_pavement, asphalt_02, asphalt_04, worn_mossy_plasterwall, red_brick_03, painted_plaster_wall, concrete_wall_008. Leaves from ambientCG (CC0): LeafSet013, LeafSet022, LeafSet023.
Cab props from Poly Haven (CC0): clipboard, korean_fire_extinguisher_01, plastic_thermos, small_plastic_torch.
