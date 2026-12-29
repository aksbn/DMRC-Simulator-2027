# Yellow Line cab simulator

Drive a metro train from the cab along the whole Delhi Metro Yellow Line, or any part of it, in the browser.
All 37 stations, Samaypur Badli to Millennium City Centre Gurugram, on viaduct and in tunnel.

**Play it: https://aksbn.github.io/DMRC-Simulator-2027-V1.0.1/**

This `source` branch holds the code. The `main` branch holds the finished game that the website serves; build it with
`npx vite build --base ./` and copy `dist` over it.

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
- `src/sim/crowd.ts`, `platform-map.ts` and `boarding.ts` decide what passengers do: where they may walk, queues, getting on and off, seats.
  `src/world/passengers.ts` and `people.ts` draw them. `src/world/platform-plan.ts` holds the station sizes that both the scenery and the passengers use.
- `src/sim/road-traffic.ts` drives the vehicles: distances, lanes, signals, bus stops and side streets. `src/world/city/streets.ts` works out the road
  from the map, `vehicles.ts` and `shape.ts` model each vehicle in code, and `traffic.ts` draws them. Vehicle designs and number plates are made up.
- `src/world/running-gear.ts` models the wheels, bogies and underfloor equipment, and the dust on the lower body. `node scripts/fetch-gear-assets.mjs` fetches and packs their surfaces: ambientCG Metal021, Rust004 and Metal041B (CC0).
- `src/world/platform-gates.ts` builds the half-height gates at six stations and the pink signs of the women's coach. `src/world/sparks.ts` draws sparks at the wire. `PANTO_COACHES` in `src/world/train.ts` lists the coaches with a pantograph.
- `node scripts/make-driver.mjs` dresses the train operator seen through the front windows, from two of the packed people. `src/sim/driver-moves.ts` decides what he does and `src/world/driver.ts` acts it out.
- `node scripts/fetch-people.mjs` downloads the original people (about 655 MB), restyles and packs them into `public/models/people`.
- `npm run timetable` updates the saved running times after changing the route or train figures.
- `node scripts/process-textures.mjs` turns the originals in `assets/source` into `public/textures`.
- `src/audio/announcements.ts` decides what is said and when: Hindi then English, with public messages between stations.
- `src/audio/door-buzzer.ts` holds the door warning's pitches and rhythm, measured from a rider's film. The sound itself is made in code; no recording is included.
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
People and their movements are adapted from Microsoft Rocketbox (MIT, see `public/models/people/LICENSE-Rocketbox.md`).
Cab materials from ambientCG (CC0): Plastic013A, Plastic004, Rubber004, Fabric061, Scratches005, Fingerprints009, SurfaceImperfections003 and 015.
Wheel, bogie and underfloor surfaces from ambientCG (CC0): Metal021, Rust004, Metal041B.
City materials from Poly Haven (CC0): dirt_floor, withered_grass, leafy_grass, concrete_debris, forrest_ground_01, floor_pavement, asphalt_02, asphalt_04, worn_mossy_plasterwall, red_brick_03, painted_plaster_wall, concrete_wall_008. Leaves from ambientCG (CC0): LeafSet013, LeafSet022, LeafSet023.
Cab props from Poly Haven (CC0): clipboard, korean_fire_extinguisher_01, plastic_thermos, small_plastic_torch.
