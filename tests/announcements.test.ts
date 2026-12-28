import { existsSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { afterLeaving, allClips, arriving, clipId, duration, MESSAGES, timeToSpeak } from '../src/audio/announcements';
import seconds from '../src/audio/clips.json';
import { motorTones } from '../src/audio/motor';
import { STATIONS } from '../src/route/yellowLine';
import { Autopilot, STEP } from '../src/sim/autopilot';
import { Sim } from '../src/sim/sim';

describe('announcements', () => {
  it('has every Hindi and English clip for all 37 stations', () => {
    expect(STATIONS).toHaveLength(37);
    const lengths = seconds as Record<string, number>;
    for (const name of allClips()) {
      const file = `public/audio/${name}.m4a`;
      expect(existsSync(file), file).toBe(true);
      expect(statSync(file).size, file).toBeGreaterThan(3000);
      expect(lengths[name], name).toBeGreaterThan(0.8);
    }
  });

  it('speaks Hindi before English, with the same message in both', () => {
    STATIONS.slice(1).forEach((s, i) => {
      for (const { lines } of afterLeaving(i + 1, s.chainage - STATIONS[i].chainage)) {
        const hindi = lines.filter((l) => l.name.endsWith('-hi')).map((l) => l.name.slice(0, -3)), english = lines.filter((l) => l.name.endsWith('-en')).map((l) => l.name.slice(0, -3));
        expect(hindi).toEqual(english);
        expect(lines.map((l) => l.name.slice(-3)).join('')).toMatch(/^(-hi)+(-en)+$/);
      }
      expect(arriving(i + 1, false).map((l) => l.name)).toEqual([`${clipId(i + 1)}-here-hi`, `${clipId(i + 1)}-here-en`]);
    });
  });

  it('brings every public message round on a full trip', () => {
    const heard = new Set(STATIONS.slice(1).flatMap((s, i) => afterLeaving(i + 1, s.chainage - STATIONS[i].chainage, i).flatMap((x) => x.lines.map((l) => l.name))));
    for (const m of MESSAGES) expect(heard.has(`msg-${m}-hi`), m).toBe(true);
  });

  it('finishes before the next announcement is due on every leg of an automatic run', () => {
    const sim = new Sim({}), pilot = new Autopilot(sim);
    let left = 0, legs = 0;
    for (let i = 0; i < 4e6 && !sim.finished; i++) {
      pilot.step(STEP); sim.step(STEP);
      for (const e of sim.drainEvents()) {
        if (e.type === 'departed') left = sim.time;
        if (e.type === 'approaching') {
          const metres = STATIONS[e.station].chainage - STATIONS[e.station - 1].chainage, took = sim.time - left;
          expect(timeToSpeak(metres), STATIONS[e.station].name).toBeLessThanOrEqual(took);
          for (let turn = 0; turn < 13; turn++) expect(afterLeaving(e.station, metres, turn).reduce((t, s) => t + s.delay + duration(s.lines), 0), STATIONS[e.station].name).toBeLessThan(took);
          left = sim.time; legs++;
        }
        // The arrival announcement is over about when the doors open.
        if (e.type === 'doors-opening' && e.station > 0) expect(duration(arriving(e.station, false)), STATIONS[e.station].name).toBeLessThan(sim.time - left + 5);
      }
    }
    expect(legs).toBe(36);
  });
});

describe('motor tones', () => {
  it('holds a steady note at low speed, then climbs without a jump', () => {
    expect(motorTones(0).main).toBe(motorTones(5).main);
    expect(Math.abs(motorTones(5.21).main - motorTones(5.19).main)).toBeLessThan(15);
    expect(motorTones(8).main).toBeGreaterThan(motorTones(6).main);
    // Dropping back a step as the inverter changes pattern.
    expect(motorTones(8.3).main).toBeLessThan(motorTones(8.1).main * 0.7);
  });
});
