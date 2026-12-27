# Yellow Line cab simulator

Drive a metro train from the cab, Kashmere Gate to Central Secretariat, in the browser.

    npm install
    npm run dev      # then open the address it prints
    npm test         # physics, supervision, doors, scoring and a full automatic run
    npm run build

- `src/sim` has no graphics code and is fully testable.
- `src/route/yellowLine.ts` holds the train and line figures. Values marked ESTIMATE have no published source.
- `npm run fetch-route` rebuilds the track geometry from OpenStreetMap.
- `assets/prompts` records the prompts used for ChatGPT-generated art.

Unofficial fan project, not connected with DMRC. Track geometry © OpenStreetMap contributors, ODbL 1.0.
