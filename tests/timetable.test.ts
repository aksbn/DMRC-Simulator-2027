import { writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import saved from '../src/route/timetable.json';
import { STATIONS } from '../src/route/yellowLine';
import { runLine } from '../src/sim/autopilot';

it('saved running times match the current line and train', () => {
  const legs = runLine().legs.map((t) => Math.round(t));
  if (process.env.SAVE_TIMETABLE) { writeFileSync('src/route/timetable.json', JSON.stringify(legs) + '\n'); return; }
  expect(saved).toHaveLength(STATIONS.length);
  legs.forEach((t, i) => expect(Math.abs(t - saved[i])).toBeLessThanOrEqual(2)); // otherwise run `npm run timetable`
});
