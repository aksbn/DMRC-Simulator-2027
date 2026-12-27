# Yellow Line cab simulator

Drive a metro train from the cab along the whole Delhi Metro Yellow Line, or any part of it, in the browser.
All 37 stations, Samaypur Badli to Millennium City Centre Gurugram, on viaduct and in tunnel.

    npm install
    npm run dev      # then open the address it prints
    npm test         # physics, supervision, doors, scoring and a full automatic run
    npm run build

- `src/sim` has no graphics code and is fully testable.
- `src/sim/cab-systems.ts` holds the driver's switches: key, parking brake, RM/CM/ATO, vigilance and lights.
- `src/cab` is the cab, built entirely in code after the cab shown in DMRC's film "Know your metro train operator".
- `src/route/yellowLine.ts` holds the train and line figures. Values marked ESTIMATE have no published source.
- `npm run timetable` updates the saved running times after changing the route or train figures.
- `node scripts/process-textures.mjs` turns the originals in `assets/source` into `public/textures`.
- `node scripts/make-announcements.mjs` records the announcements with macOS's built-in voices. Apple's licence for those
  voices covers personal use, so replace the clips in `public/audio` before publishing this.
- `npm run fetch-route` rebuilds the track geometry from OpenStreetMap.
- `assets/prompts` records the prompts used for ChatGPT's art and 3D code.
- Still to come from ChatGPT: `facade-glass`, `facade-tower`, `asphalt` and `ground` in `assets/source/textures`. Until then the city draws simple patterns there.

Unofficial fan project, not connected with DMRC. Track geometry © OpenStreetMap contributors, ODbL 1.0.
